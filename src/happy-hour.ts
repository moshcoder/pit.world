/** Public, read-only reports served by the Happy Hour crawler on c0mpute. */
export const HAPPY_HOUR_HOST = 'happy.hour.pit.world'
const gateway = 'http://127.0.0.1:7777/a/ca9fd765ba8013448cce'
const routes = new Set([
  '/', '/crawler', '/crawler/', '/status', '/status/', '/healthz',
  '/modern.css', '/functions.css', '/dashboard.css', '/dashboard.js', '/dm-sans.woff2', '/fraunces.woff2',
])

export async function happyHourRequest(
  request: Request, protocol: string, fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const { pathname, search } = new URL(request.url)
  if (protocol !== 'https') return Response.redirect(`https://${HAPPY_HOUR_HOST}${pathname}${search}`, 301)
  if (!routes.has(pathname)) return new Response('Page not found', { status: 404 })
  if (!['GET', 'HEAD'].includes(request.method)) {
    return new Response('Method not allowed', { status: 405, headers: { allow: 'GET, HEAD' } })
  }
  try {
    // threatcrush-disable-next-line js-ssrf-outbound-request  fixed loopback gateway, signed app ID and allowlisted report paths
    const upstream = await fetchImpl(gateway + pathname + search, {
      method: request.method, redirect: 'manual', signal: AbortSignal.timeout(15_000),
      headers: { 'accept-encoding': 'identity', 'x-forwarded-host': HAPPY_HOUR_HOST, 'x-forwarded-proto': 'https' },
    })
    const headers = new Headers(upstream.headers)
    for (const key of ['connection', 'transfer-encoding', 'content-encoding', 'content-length', 'set-cookie']) {
      headers.delete(key)
    }
    return new Response(upstream.body, { status: upstream.status, headers })
  } catch {
    return new Response('Happy Hour is temporarily unavailable', { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}
