/**
 * WebSockets through the <name>.pit.world relay (src/proxy.ts).
 *
 * Bun's server hands us WebSocket messages, not the raw socket, so the relay is a
 * WebSocket client on the other side: it connects to the name's address with the name
 * as SNI and Host, trusting only the Moshpit root (as proxyRequest does), asks for the
 * same path with Upgrade: websocket, and accepts the visitor only once the site has
 * switched. From then on every message, ping and close crosses in both directions.
 *
 * A c0mpute app behind a Moshpit name is reached this way: relay -> c0mpute edge ->
 * c0mpute gateway -> the holder running the app (c0mpute issue #753).
 *
 * The visitor's own Sec-WebSocket-Key, -Version and -Extensions stay here: this hop
 * ends the visitor's WebSocket and starts its own (no compression on either leg).
 * Sec-WebSocket-Protocol is passed on, and the one the site picks is answered.
 */
import { createHash, randomBytes } from 'node:crypto'
import { connect as tlsConnect, type TLSSocket } from 'node:tls'
import type { ServerWebSocket, WebSocketHandler } from 'bun'
import type { MoshpitAccess } from './listings.js'
import { defaultTargets, PROXY_SUFFIX, Targets, unrewriteUrl } from './proxy.js'

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11'
/** Headers that belong to this hop, or that this hop sets itself. */
const SKIP = new Set(['connection', 'keep-alive', 'proxy-connection', 'transfer-encoding', 'upgrade', 'te', 'trailer', 'proxy-authorization', 'proxy-authenticate', 'host', 'content-length', 'accept-encoding', 'sec-websocket-key', 'sec-websocket-version', 'sec-websocket-extensions', 'x-real-ip'])
/** Largest response head read from the site before switching. */
const MAX_HEAD = 16 * 1024
/** Largest single message relayed (either way). */
export const MAX_MESSAGE = 16 * 1024 * 1024

export type RelaySocketData = { upstream: TLSSocket; rest: Buffer; frames?: Frames; closed?: boolean }

export function isWebSocketUpgrade(request: Request): boolean {
  return request.method === 'GET' && (request.headers.get('upgrade') ?? '').toLowerCase() === 'websocket'
}

/** One WebSocket frame header plus payload, built by a client (masked) or a server (not). */
export function encodeFrame(opcode: number, payload: Uint8Array, mask: boolean): Buffer {
  const len = payload.length
  const ext = len < 126 ? 0 : len < 65536 ? 2 : 8
  const head = Buffer.alloc(2 + ext + (mask ? 4 : 0))
  head[0] = 0x80 | opcode
  head[1] = (mask ? 0x80 : 0) | (ext === 0 ? len : ext === 2 ? 126 : 127)
  if (ext === 2) head.writeUInt16BE(len, 2)
  if (ext === 8) head.writeBigUInt64BE(BigInt(len), 2)
  const body = Buffer.from(payload)
  if (mask) {
    const key = randomBytes(4)
    key.copy(head, 2 + ext)
    for (let i = 0; i < body.length; i++) body[i] = body[i]! ^ key[i & 3]!
  }
  return Buffer.concat([head, body])
}

export type Frame = { opcode: number; payload: Buffer }

/** Reads whole messages (continuations joined) and control frames off a byte stream. */
export class Frames {
  private buf: Buffer<ArrayBufferLike> = Buffer.alloc(0)
  private parts: Buffer[] = []
  private partOp = 0
  private partLen = 0

  push(chunk: Buffer): Frame[] {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk
    const out: Frame[] = []
    for (;;) {
      if (this.buf.length < 2) break
      const b0 = this.buf[0]!
      const b1 = this.buf[1]!
      const fin = (b0 & 0x80) !== 0
      const opcode = b0 & 0x0f
      const masked = (b1 & 0x80) !== 0
      let len = b1 & 0x7f
      let at = 2
      if (len === 126) {
        if (this.buf.length < 4) break
        len = this.buf.readUInt16BE(2)
        at = 4
      } else if (len === 127) {
        if (this.buf.length < 10) break
        const big = this.buf.readBigUInt64BE(2)
        if (big > BigInt(MAX_MESSAGE)) throw new Error('frame too large')
        len = Number(big)
        at = 10
      }
      if (len > MAX_MESSAGE) throw new Error('frame too large')
      const keyAt = at
      if (masked) at += 4
      if (this.buf.length < at + len) break
      const payload = Buffer.from(this.buf.subarray(at, at + len))
      if (masked) for (let i = 0; i < payload.length; i++) payload[i] = payload[i]! ^ this.buf[keyAt + (i & 3)]!
      this.buf = this.buf.subarray(at + len)
      if (opcode >= 0x8) {
        out.push({ opcode, payload })
        continue
      }
      if (opcode !== 0) {
        this.partOp = opcode
        this.parts = []
        this.partLen = 0
      }
      this.parts.push(payload)
      this.partLen += payload.length
      if (this.partLen > MAX_MESSAGE) throw new Error('message too large')
      if (fin) {
        out.push({ opcode: this.partOp, payload: Buffer.concat(this.parts) })
        this.parts = []
        this.partLen = 0
      }
    }
    return out
  }
}

/** A close frame's payload: code and reason. */
function closePayload(code?: number, reason?: string): Buffer {
  if (!code) return Buffer.alloc(0)
  const r = Buffer.from(String(reason ?? '').slice(0, 120))
  const b = Buffer.alloc(2 + r.length)
  b.writeUInt16BE(code, 0)
  r.copy(b, 2)
  return b
}

/** Codes an endpoint may send in a close frame (RFC 6455 7.4). */
const sendable = (code: number) => (code >= 1000 && code <= 1014 && code !== 1004 && code !== 1005 && code !== 1006) || (code >= 3000 && code <= 4999)

type Upstream = { status: number; head: string; rest: Buffer; socket: TLSSocket }

/** Connect to the site and send the upgrade; resolve with its answer head. */
function openUpstream(address: string, port: number, name: string, ca: string, path: string, headers: Record<string, string>, key: string): Promise<Upstream> {
  return new Promise((resolve, reject) => {
    // threatcrush-disable-next-line js-ssrf-outbound-request  the address is the registry target's, checked public by Targets; TLS must chain to the Moshpit root for this name
    const socket = tlsConnect({ host: address, port, servername: name, ca: ca || undefined, ALPNProtocols: ['http/1.1'] })
    let buf = Buffer.alloc(0)
    const timer = setTimeout(() => { socket.destroy(); reject(new Error('timeout')) }, 30_000)
    const fail = (e: Error) => { clearTimeout(timer); socket.destroy(); reject(e) }
    socket.once('error', fail)
    socket.once('secureConnect', () => {
      let req = `GET ${path} HTTP/1.1\r\nHost: ${name}\r\nConnection: Upgrade\r\nUpgrade: websocket\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: ${key}\r\n`
      for (const [k, v] of Object.entries(headers)) req += `${k}: ${v}\r\n`
      socket.write(`${req}\r\n`)
    })
    const onData = (chunk: Buffer) => {
      buf = Buffer.concat([buf, chunk])
      const end = buf.indexOf('\r\n\r\n')
      if (end < 0) {
        if (buf.length > MAX_HEAD) fail(new Error('response head too large'))
        return
      }
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', fail)
      socket.pause()
      const head = buf.subarray(0, end).toString('latin1')
      const status = Number(head.split(' ')[1]) || 502
      resolve({ status, head, rest: buf.subarray(end + 4), socket })
    }
    socket.on('data', onData)
  })
}

function headerOf(head: string, name: string): string | null {
  for (const line of head.split('\r\n').slice(1)) {
    const i = line.indexOf(':')
    if (i > 0 && line.slice(0, i).trim().toLowerCase() === name) return line.slice(i + 1).trim()
  }
  return null
}

export type WsDeps = { access: MoshpitAccess; targets?: Targets; port?: number }
export type Upgrader = { upgrade(request: Request, options: { headers?: Record<string, string>; data: RelaySocketData }): boolean }

/**
 * A WebSocket to <name>.pit.world. Resolves undefined once the visitor is upgraded
 * (Bun answers the 101), or with a Response when the site would not switch.
 */
export async function proxyWebSocket(request: Request, server: Upgrader, name: string, ip: string, deps: WsDeps, publicHost?: string): Promise<Response | undefined> {
  const proxyHost = `${name}${PROXY_SUFFIX}`
  const found = await (deps.targets ?? defaultTargets).get(name, deps.access)
  if (found.state !== 'live') return new Response(found.state === 'missing' ? `${name} is not on Moshpit\n` : 'the Moshpit registry is not answering\n', { status: found.state === 'missing' ? 404 : 503 })
  const url = new URL(request.url)
  const headers: Record<string, string> = {}
  request.headers.forEach((value, key) => {
    if (SKIP.has(key) || key.startsWith('x-forwarded-')) return
    headers[key] = key === 'origin' || key === 'referer' ? unrewriteUrl(value, name, proxyHost) : value
  })
  Object.assign(headers, { 'x-forwarded-host': publicHost ?? proxyHost, 'x-forwarded-proto': 'https', 'x-forwarded-for': ip, 'x-real-ip': ip, 'x-moshpit-name': name })
  const key = randomBytes(16).toString('base64')
  let up: Upstream
  try {
    up = await openUpstream(found.target.address, deps.port ?? 443, name, deps.access.rootPem, `${url.pathname}${url.search}`, headers, key)
  } catch {
    return new Response(`${name} did not answer\n`, { status: 502 })
  }
  const accept = createHash('sha1').update(key + GUID).digest('base64')
  if (up.status !== 101 || headerOf(up.head, 'sec-websocket-accept') !== accept) {
    // The site answered without switching (a 404, a 426): pass the status on with what body came with it.
    up.socket.destroy()
    const type = headerOf(up.head, 'content-type') ?? 'text/plain; charset=utf-8'
    return new Response(up.status === 101 ? 'bad WebSocket handshake from the site\n' : new Uint8Array(up.rest.subarray(0, 64 * 1024)), { status: up.status === 101 ? 502 : up.status, headers: { 'content-type': type } })
  }
  const protocol = headerOf(up.head, 'sec-websocket-protocol')
  const ok = server.upgrade(request, { headers: protocol ? { 'sec-websocket-protocol': protocol } : {}, data: { upstream: up.socket, rest: up.rest } })
  if (!ok) {
    up.socket.destroy()
    return new Response('not a WebSocket request\n', { status: 400 })
  }
  return undefined
}

/** Bun.serve's `websocket` handlers for relayed sockets. */
export const relayWebSocket: WebSocketHandler<RelaySocketData> = {
  // Quiet sockets stay open this long; Bun pings the visitor meanwhile.
  idleTimeout: 300,
  maxPayloadLength: MAX_MESSAGE,
  // This hop does not compress: the bytes are relayed as the site sent them.
  perMessageDeflate: false,
  open(ws: ServerWebSocket<RelaySocketData>) {
    const { upstream } = ws.data
    const frames = new Frames()
    ws.data.frames = frames
    const deliver = (chunk: Buffer) => {
      let got: Frame[]
      try {
        got = frames.push(chunk)
      } catch {
        upstream.destroy()
        ws.close(1009, 'message too large')
        return
      }
      for (const f of got) {
        if (f.opcode === 0x1) ws.sendText(f.payload.toString('utf8'))
        else if (f.opcode === 0x2) ws.sendBinary(f.payload)
        else if (f.opcode === 0x9) upstream.write(encodeFrame(0xa, f.payload, true))
        else if (f.opcode === 0x8) {
          const code = f.payload.length >= 2 ? f.payload.readUInt16BE(0) : 0
          ws.data.closed = true
          upstream.write(encodeFrame(0x8, f.payload.subarray(0, 2), true))
          upstream.end()
          if (code && sendable(code)) ws.close(code, f.payload.subarray(2).toString('utf8'))
          else ws.close()
        }
      }
    }
    upstream.on('data', deliver)
    upstream.on('error', () => {})
    upstream.on('close', () => {
      if (ws.data.closed) return
      ws.data.closed = true
      ws.close(1001, 'the site closed the connection')
    })
    if (ws.data.rest.length) deliver(ws.data.rest)
    upstream.resume()
  },
  message(ws: ServerWebSocket<RelaySocketData>, message: string | Buffer) {
    const payload = typeof message === 'string' ? Buffer.from(message, 'utf8') : message
    ws.data.upstream.write(encodeFrame(typeof message === 'string' ? 0x1 : 0x2, payload, true))
  },
  ping(ws: ServerWebSocket<RelaySocketData>, data: Buffer) {
    ws.data.upstream.write(encodeFrame(0x9, data, true))
  },
  close(ws: ServerWebSocket<RelaySocketData>, code: number, reason: string) {
    const { upstream } = ws.data
    if (!ws.data.closed) {
      ws.data.closed = true
      upstream.write(encodeFrame(0x8, closePayload(sendable(code) ? code : 1000, reason), true))
      upstream.end()
    }
    setTimeout(() => upstream.destroy(), 2_000).unref?.()
  },
}
