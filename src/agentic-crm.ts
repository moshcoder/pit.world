/** The PIT edge terminates TLS. The CRM itself runs on c0mpute Apps. */
export const AGENTIC_CRM_HOST = 'agentic.crm.pit.world'
const gateway = 'http://127.0.0.1:7777/a/bb8249b225e031c1eed3'
const requestHeaders = [
  'accept', 'authorization', 'content-type', 'cookie', 'origin',
  'mcp-protocol-version', 'mcp-session-id', 'last-event-id',
  'sec-fetch-site', 'sec-fetch-mode', 'sec-fetch-dest',
]

export async function agenticCrmRequest(
  request: Request, protocol: string, ip: string, fetchImpl: typeof fetch = fetch,
): Promise<Response> {
  const { pathname, search } = new URL(request.url)
  if (protocol !== 'https') return Response.redirect(`https://${AGENTIC_CRM_HOST}${pathname}${search}`, 301)

  const headers = new Headers({
    'accept-encoding': 'identity',
    'x-forwarded-host': AGENTIC_CRM_HOST,
    'x-forwarded-proto': 'https',
    'x-forwarded-for': ip,
    'x-real-ip': ip,
  })
  for (const key of requestHeaders) {
    const value = request.headers.get(key)
    if (value !== null) headers.set(key, value)
  }
  try {
    // threatcrush-disable-next-line js-ssrf-outbound-request  fixed local gateway and signed app ID, with path/query appended
    const response = await fetchImpl(gateway + pathname + search, {
      method: request.method, headers, body: request.body, redirect: 'manual',
      signal: AbortSignal.timeout(20_000),
    })
    const output = new Headers(response.headers)
    output.delete('connection')
    output.delete('transfer-encoding')
    output.delete('content-length')
    output.delete('content-encoding')
    return new Response(response.body, { status: response.status, headers: output })
  } catch {
    return new Response('CRM gateway unavailable', { status: 502, headers: { 'cache-control': 'no-store' } })
  }
}
