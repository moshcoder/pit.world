import { afterAll, describe, expect, it } from 'bun:test'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync } from 'node:fs'
import { createServer } from 'node:https'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { Duplex } from 'node:stream'
import { encodeFrame, Frames, proxyWebSocket, relayWebSocket } from '../src/proxy-ws.ts'
import type { Targets } from '../src/proxy.ts'

// A TLS "site" for the Moshpit name chat.app (self-signed, standing in for the Moshpit root), speaking WebSocket:
// it echoes messages, answers "bye" with close 1012, and refuses /nope with a 404.
const dir = mkdtempSync(join(tmpdir(), 'pit-ws-'))
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', join(dir, 'k.pem'), '-out', join(dir, 'c.pem'), '-days', '1', '-subj', '/CN=chat.app', '-addext', 'subjectAltName=DNS:chat.app'], { stdio: 'ignore' })
const cert = readFileSync(join(dir, 'c.pem'), 'utf8')
const seen: Array<{ sni: string; host?: string; path?: string; origin?: string; xfh?: string }> = []
const sockets: Duplex[] = []
const site = createServer({ key: readFileSync(join(dir, 'k.pem')), cert }, (_req, res) => { res.writeHead(426); res.end() })
site.on('upgrade', (req, socket: Duplex & { servername?: string }) => {
  sockets.push(socket)
  seen.push({ sni: String(socket.servername), host: req.headers.host, path: req.url, origin: req.headers.origin, xfh: String(req.headers['x-forwarded-host']) })
  if (req.url === '/nope') { socket.end('HTTP/1.1 404 Not Found\r\ncontent-type: text/plain\r\ncontent-length: 7\r\n\r\nno room'); return }
  const accept = createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64')
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: chat\r\n\r\n`)
  const frames = new Frames()
  socket.on('data', (d: Buffer) => {
    for (const f of frames.push(d)) {
      if (f.opcode === 0x1 && f.payload.toString() === 'bye') {
        const p = Buffer.alloc(2 + 15)
        p.writeUInt16BE(1012, 0)
        p.write('app redeploying', 2)
        socket.write(encodeFrame(0x8, p, false))
      } else if (f.opcode === 0x1 || f.opcode === 0x2) socket.write(encodeFrame(f.opcode, f.payload, false))
      else if (f.opcode === 0x8) socket.end()
    }
  })
})
await new Promise<void>((r) => site.listen(0, '127.0.0.1', () => r()))
const port = (site.address() as AddressInfo).port
const targets = { get: async () => ({ state: 'live', target: { address: '127.0.0.1' } }) } as unknown as Targets
const deps = { access: { rootPem: cert, resolve: async () => null } as any, targets, port }

const relay = Bun.serve({
  port: 0,
  hostname: '127.0.0.1',
  websocket: relayWebSocket,
  fetch(request, srv) {
    return proxyWebSocket(request, srv, 'chat.app', '203.0.113.7', deps)
  },
})

afterAll(() => {
  relay.stop(true)
  for (const s of sockets) s.destroy()
  site.close()
})

const open = (path: string) => new WebSocket(`ws://127.0.0.1:${relay.port}${path}`, { headers: { origin: 'https://chat.app.pit.world' }, protocols: ['chat'] } as any)
const next = (ws: WebSocket) => new Promise<string | ArrayBuffer>((resolve, reject) => {
  ws.onmessage = (e) => resolve(e.data)
  ws.onclose = (e) => reject(new Error(`closed ${e.code}`))
})

describe('WebSockets through the relay', () => {
  it('relays messages both ways to the name, with the name as SNI and Host and Origin mapped back', async () => {
    const ws = open('/room?x=1')
    ws.binaryType = 'arraybuffer'
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    expect(ws.protocol).toBe('chat')
    ws.send('hello')
    expect(await next(ws)).toBe('hello')
    ws.send(new Uint8Array([1, 2, 3]))
    expect([...new Uint8Array((await next(ws)) as ArrayBuffer)]).toEqual([1, 2, 3])
    const big = 'x'.repeat(70_000)
    ws.send(big)
    expect(await next(ws)).toBe(big)
    expect(seen.at(-1)).toEqual({ sni: 'chat.app', host: 'chat.app', path: '/room?x=1', origin: 'https://chat.app', xfh: 'chat.app.pit.world' })
    ws.close()
  })

  it("passes the site's close code to the visitor", async () => {
    const ws = open('/room')
    await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
    const closed = new Promise<{ code: number; reason: string }>((r) => { ws.onclose = (e) => r({ code: e.code, reason: e.reason }) })
    ws.send('bye')
    expect(await closed).toEqual({ code: 1012, reason: 'app redeploying' })
  })

  it('answers with the site\'s status when it does not switch', async () => {
    const fake = { upgrade: () => { throw new Error('must not upgrade') } }
    const res = await proxyWebSocket(new Request('http://x/nope', { headers: { upgrade: 'websocket', connection: 'upgrade' } }), fake, 'chat.app', '203.0.113.7', deps)
    expect(res?.status).toBe(404)
    expect(await res?.text()).toBe('no room')
  })
})
