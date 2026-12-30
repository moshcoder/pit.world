/** Happy Hour's directory and clients share one signed c0mpute application. */
export const HAPPY_HOUR_HOST = 'happy.hour.pit.world'
const app = '/a/ca9fd765ba8013448cce'
// Any c0mpute gateway can serve the app. HAPPY_HOUR_GATEWAYS lists them in order
// of preference, the machine that runs the app first. The gateway on this machine
// reaches the app over the shared network, which drops out under load, so it is
// always the last resort.
const local = 'http://127.0.0.1:7777'
export function parseGateways(text = process.env.HAPPY_HOUR_GATEWAYS ?? ''): string[] {
  const listed = text.split(',').map(x => x.trim().replace(/\/+$/, '')).filter(x => /^http:\/\/[a-z0-9.:-]+$/i.test(x))
  return [...new Set([...listed, local])]
}
const refused = /ECONNREFUSED|ConnectionRefused|EHOSTUNREACH|ENETUNREACH/

export class Routes {
  private restUntil = new Map<string, number>()
  constructor(readonly gateways = parseGateways(), private now = Date.now) {}
  /** Rested gateways go last instead of out: a request always has somewhere to go. */
  order() {
    const resting = (g: string) => (this.restUntil.get(g) ?? 0) > this.now()
    return [...this.gateways.filter(g => !resting(g)), ...this.gateways.filter(resting)]
  }
  /** Reads move on after a failure or a 5xx. A write is sent again only if it never arrived. */
  async fetch(path: string, init: RequestInit, totalMs: number, get: typeof fetch = fetch): Promise<Response> {
    const end = this.now() + totalMs
    const order = this.order()
    const read = !init.method || init.method === 'GET' || init.method === 'HEAD'
    let last: Response | undefined, error: unknown
    for (const [i, gateway] of order.entries()) {
      const left = end - this.now()
      if (left < 250) break
      const ms = read && i < order.length - 1 ? Math.min(left, Math.max(2500, totalMs * 0.45)) : left
      try {
        // threatcrush-disable-next-line js-ssrf-outbound-request  configured gateways, signed app ID and allowlisted paths
        const response = await get(gateway + app + path, { ...init, signal: AbortSignal.timeout(ms) })
        if (response.status < 500) { this.restUntil.delete(gateway); void last?.body?.cancel().catch(() => {}); return response }
        this.restUntil.set(gateway, this.now() + 15_000)
        void last?.body?.cancel().catch(() => {})
        last = response
        if (!read) return response
      } catch (e) {
        this.restUntil.set(gateway, this.now() + 15_000)
        error = e
        if (!read && !refused.test(String((e as { code?: string }).code ?? '') + ' ' + String(e))) break
      }
    }
    if (last) return last
    throw error ?? new Error('No gateway answered')
  }
}
const routes = new Routes()
const reads = new Set([
  '/', '/robots.txt', '/sitemap.xml', '/llms.txt', '/og.png', '/og-leaderboard.png',
  '/crawler', '/crawler/', '/status', '/status/', '/healthz', '/leaderboard', '/apps',
  '/modern.css', '/functions.css', '/dashboard.css', '/dashboard.js', '/dm-sans.woff2', '/fraunces.woff2',
  '/community.js', '/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png',
  '/happy-hour.mjs', '/openapi.json', '/auth/login', '/auth/callback',
  '/api/v1/feedback', '/api/v1/photo', '/api/v1/alerts', '/api/v1/restaurants', '/api/v1/leaderboard', '/api/v1/me',
])
const writes = new Set(['/api/v1/feedback/update', '/api/v1/alerts/update', '/api/v1/alerts/stop', '/api/v1/submit', '/mcp', '/api/v1/session', '/api/v1/save', '/api/v1/join', '/api/v1/logout'])
const privatePaths = new Set(['/api/v1/feedback', '/api/v1/feedback/update', '/api/v1/alerts', '/api/v1/alerts/update', '/api/v1/me', '/api/v1/save', '/api/v1/join', '/api/v1/logout'])
const cap = 64 * 1024

// Generate only fixed, anonymous public pages. Never save visitor responses,
// arbitrary query strings, health reports, sessions, API calls or writes.
const pages = ['/', '/leaderboard', '/leaderboard?period=all', '/leaderboard?period=week', '/leaderboard?period=month']
const assets = ['/modern.css', '/dashboard.css', '/functions.css', '/dashboard.js', '/community.js', '/dm-sans.woff2', '/fraunces.woff2']
const lifetime = 6 * 60_000
export class PublicCopies {
  private copies = new Map<string, { at: number, bytes: Uint8Array<ArrayBuffer>, headers: Headers }>()
  constructor(private now = Date.now) {}
  async refresh(get: typeof fetch = fetch, via = routes) {
    for (const path of [...pages, ...assets]) {
      if (assets.includes(path) && this.age(path) < 240_000) continue
      try {
        const headers = {'accept-encoding':'identity', 'x-forwarded-host':HAPPY_HOUR_HOST, 'x-forwarded-proto':'https'}
        const res = await via.fetch(path, {headers, redirect:'manual'}, 12_000, get)
        const type = res.headers.get('content-type') ?? ''
        if (res.status !== 200 || !res.body || res.headers.getSetCookie().some(c => !c.startsWith('c0mpute_app_aff='))) continue
        const reader = res.body.getReader()
        const bytes = new Uint8Array(512 * 1024)
        let size = 0
        for (;;) {
          const {value, done} = await reader.read()
          if (done) break
          if (size + value.length > bytes.length) { await reader.cancel(); size = 0; break }
          bytes.set(value, size)
          size += value.length
        }
        if (!size) continue
        let copy = bytes.slice(0, size)
        if (pages.includes(path)) {
          const text = new TextDecoder().decode(copy)
          if (!type.startsWith('text/html') || !text.includes('<body>') || !text.includes('</html>') ||
              !text.includes(path === '/' ? '<article class="venue ' : 'Top diners') ||
              text.includes('Rankings are temporarily unavailable')) continue
          copy = new TextEncoder().encode(text.replace('<body>', '<body><p role="status">Live updates interrupted. Showing a saved page. Reload to try again.</p>'))
        } else if (!/^(text\/css|text\/javascript|application\/javascript|font\/woff2)/i.test(type)) continue
        const out = new Headers({'content-type':type, 'cache-control':'no-store', 'x-content-type-options':'nosniff'})
        const policy = res.headers.get('content-security-policy')
        if (policy) out.set('content-security-policy', policy)
        this.copies.set(path, {at:this.now(), bytes:copy, headers:out})
      } catch { /* keep the previous copy until its original expiry */ }
    }
  }
  age(key: string) {
    const entry = this.copies.get(key)
    return entry ? this.now() - entry.at : Infinity
  }
  read(key: string, method: string) {
    const entry = this.copies.get(key)
    if (!entry || this.age(key) >= lifetime || !['GET','HEAD'].includes(method)) return
    const headers = new Headers(entry.headers)
    headers.set('x-happy-hour-snapshot', new Date(entry.at).toISOString())
    return new Response(method === 'HEAD' ? null : entry.bytes, {headers})
  }
}

const copies = new PublicCopies()
export function startHappyHourCopies() {
  const run = async () => {
    await copies.refresh()
    setTimeout(run, 60_000).unref()
  }
  void run()
}

export async function happyHourRequest(
  request: Request, protocol: string, fetchImpl: typeof fetch = fetch, backup = copies, via = routes,
): Promise<Response> {
  const { pathname, search } = new URL(request.url)
  if (protocol !== 'https') return Response.redirect(`https://${HAPPY_HOUR_HOST}${pathname}${search}`, 301)
  const post = writes.has(pathname)
  if (!post && !reads.has(pathname)) return new Response('Page not found', { status: 404 })
  if (post ? request.method !== 'POST' : !['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { allow: post ? 'POST' : 'GET, HEAD' } })
  }
  const headers = new Headers({ 'accept-encoding': 'identity', 'x-forwarded-host': HAPPY_HOUR_HOST, 'x-forwarded-proto': 'https' })
  const origin = request.headers.get('origin')
  if (post && origin && origin !== 'https://' + HAPPY_HOUR_HOST) return new Response('Forbidden', { status: 403 })
  if (origin) headers.set('origin', origin)
  if (privatePaths.has(pathname) || pathname === '/auth/callback') {
    const name = pathname === '/auth/callback' ? '__Host-hh-login' : '__Host-hh'
    const cookie = request.headers.get('cookie')?.split(';').map(c => c.trim()).find(c => c.startsWith(name + '='))
    if (cookie) headers.set('cookie', cookie)
    const auth = request.headers.get('authorization')
    if (auth && privatePaths.has(pathname)) headers.set('authorization', auth)
  }
  const key = assets.includes(pathname) ? pathname : pathname + search
  const fallback = () => backup.read(key, request.method)
  try {
    let body: Uint8Array<ArrayBuffer> | undefined
    if (post) {
      const type = request.headers.get('content-type') || ''
      if (type.split(';')[0]?.trim().toLowerCase() !== 'application/json') return new Response('JSON required', { status: 415 })
      for (const key of ['content-type', 'accept', 'mcp-protocol-version']) {
        const value = request.headers.get(key)
        if (value) headers.set(key, value)
      }
      const reader = request.body?.getReader()
      const limit = pathname === '/api/v1/feedback/update' ? 512 * 1024 : cap
      const bytes = new Uint8Array(limit)
      let size = 0
      while (reader) {
        const { value, done } = await reader.read()
        if (done) break
        if (size + value.length > limit) {
          void reader.cancel()
          return new Response('Request too large', { status: 413 })
        }
        bytes.set(value, size)
        size += value.length
      }
      body = bytes.subarray(0, size)
    }
    const upstream = await via.fetch(pathname + search, { method: request.method, redirect: 'manual', headers, body },
      backup.age(key) < lifetime ? 8000 : 20_000, fetchImpl)
    if (upstream.status >= 500) {
      const saved = fallback()
      if (saved) {
        void upstream.body?.cancel().catch(() => {})
        return saved
      }
    }
    const out = new Headers(upstream.headers)
    if (backup.age(key) < lifetime) out.set('x-happy-hour-backup', 'ready')
    for (const key of ['connection', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie']) out.delete(key)
    if (['/auth/login', '/auth/callback', '/api/v1/logout'].includes(pathname)) {
      for (const cookie of upstream.headers.getSetCookie()) {
        if (/^__Host-hh(?:-login)?=/.test(cookie)) out.append('set-cookie', cookie)
      }
    }
    return new Response(upstream.body, { status: upstream.status, headers: out })
  } catch {
    return fallback() ?? new Response('Happy Hour is temporarily unavailable', { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}
