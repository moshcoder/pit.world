/** Happy Hour's directory and clients share one signed c0mpute application. */
export const HAPPY_HOUR_HOST = 'happy.hour.pit.world'
const gateway = 'http://127.0.0.1:7777/a/ca9fd765ba8013448cce'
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

export async function happyHourRequest(
  request: Request, protocol: string, fetchImpl: typeof fetch = fetch,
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
    // threatcrush-disable-next-line js-ssrf-outbound-request  fixed loopback gateway, signed app ID and allowlisted paths
    const upstream = await fetchImpl(gateway + pathname + search, {
      method: request.method, redirect: 'manual', signal: AbortSignal.timeout(15_000), headers, body,
    })
    const out = new Headers(upstream.headers)
    for (const key of ['connection', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie']) out.delete(key)
    if (['/auth/login', '/auth/callback', '/api/v1/logout'].includes(pathname)) {
      for (const cookie of upstream.headers.getSetCookie()) {
        if (/^__Host-hh(?:-login)?=/.test(cookie)) out.append('set-cookie', cookie)
      }
    }
    return new Response(upstream.body, { status: upstream.status, headers: out })
  } catch {
    return new Response('Happy Hour is temporarily unavailable', { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}
