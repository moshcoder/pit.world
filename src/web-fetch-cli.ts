/**
 * `pit fetch | shot | live`: web.fetch.pit.world from the terminal.
 *
 * Signed in with `pit login` (CoinPay, OAuth 2.1 + PKCE), the saved pit.world
 * token goes along as a bearer and the limits are per account; signed out,
 * the same calls work at the anonymous limits.
 */
import { spawn } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { liveBrowserUrl, normalizeTarget } from './web-fetch-url.js'

type Out = { log(text: string): void; error(text: string): void }

export const WEB_FETCH_URL = process.env.WEB_FETCH_URL ?? 'https://web.fetch.pit.world'

type Deps = {
  json: boolean
  out: Out
  /** The pit.world base the CLI talks to: the saved token is only sent when it was issued there. */
  pitBase: string
  fetch?: typeof fetch
  token?: () => { base: string; token: string } | null
  open?: (url: string) => void
  write?: (file: string, data: Uint8Array) => void
}

function flag(words: string[], name: string): string | undefined {
  const i = words.indexOf(name)
  return i === -1 ? undefined : words[i + 1]
}

function openInBrowser(url: string, out: Out): void {
  const argv = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '""', url] : ['xdg-open', url]
  spawn(argv[0]!, argv.slice(1), { detached: true, stdio: 'ignore' }).on('error', () => out.log(url)).unref()
}

export async function webFetchCommand(command: 'fetch' | 'shot' | 'live', words: string[], deps: Deps): Promise<number> {
  const { out, json } = deps
  const fetchImpl = deps.fetch ?? fetch
  const positional = words.filter((w, i) => !w.startsWith('-') && words[i - 1] !== '-o' && words[i - 1] !== '--out')
  const target = normalizeTarget(positional[0])
  if (!target) {
    out.error(`usage: pit ${command} URL${command === 'shot' ? ' [--full] [-o FILE]' : command === 'fetch' ? ' [--text] [--json]' : ''}`)
    return 64
  }

  if (command === 'live') {
    const url = liveBrowserUrl(target)
    if (json) out.log(JSON.stringify({ url }))
    else {
      out.log(`Opening a live TronBrowser on c0mpute for ${target}`)
      out.log(`(sign in to c0mpute and confirm there; $0.30/hour from your c0mpute balance)\n${url}`)
      ;(deps.open ?? ((u) => openInBrowser(u, out)))(url)
    }
    return 0
  }

  const saved = (deps.token ?? (() => null))()
  const headers: Record<string, string> = {}
  if (saved && saved.base === deps.pitBase) headers.authorization = `Bearer ${saved.token}`

  if (command === 'fetch') {
    const format = json ? 'json' : 'text'
    const res = await fetchImpl(`${WEB_FETCH_URL}/?url=${encodeURIComponent(target)}&format=${format}`, { headers, signal: AbortSignal.timeout(30_000) })
    const body = await res.text()
    if (json) out.log(body)
    else if (res.ok) out.log(body)
    else out.error(body.replace(/^error:\s*/, '') || `HTTP ${res.status}`)
    return res.ok ? 0 : 1
  }

  // shot
  const full = words.includes('--full')
  const res = await fetchImpl(`${WEB_FETCH_URL}/shot?url=${encodeURIComponent(target)}${full ? '&full=1' : ''}`, { headers, signal: AbortSignal.timeout(120_000) })
  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { error?: string }
    out.error(err.error ?? `HTTP ${res.status}`)
    return 1
  }
  const image = new Uint8Array(await res.arrayBuffer())
  const file = flag(words, '-o') ?? flag(words, '--out') ?? `${new URL(target).hostname}.jpg`
  ;(deps.write ?? writeFileSync)(file, image)
  if (json) out.log(JSON.stringify({ url: target, file, bytes: image.length, type: res.headers.get('content-type') }))
  else out.log(`${file}  ${image.length} bytes  ${target}`)
  return 0
}
