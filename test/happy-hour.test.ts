import { expect, test } from 'bun:test'
import { HAPPY_HOUR_HOST, happyHourRequest } from '../src/happy-hour.js'

test('serves Happy Hour reports and assets from the fixed gateway without visitor credentials', async () => {
  for (const path of ['/crawler', '/status', '/dashboard.css', '/healthz', '/robots.txt', '/sitemap.xml', '/llms.txt', '/og.png', '/og-leaderboard.png']) {
    const req = new Request(`https://${HAPPY_HOUR_HOST}${path}?x=1`, { headers: { cookie: 'session=private' } })
    const fetcher = async (url: string | URL | Request, options?: RequestInit) => {
      expect(String(url)).toBe('http://127.0.0.1:7777/a/ca9fd765ba8013448cce' + path + '?x=1')
      expect(new Headers(options?.headers).has('cookie')).toBe(false)
      return new Response('report', { status: 503 })
    }
    const res = await happyHourRequest(req, 'https', fetcher as typeof fetch)
    expect(res.status).toBe(503)
    expect(await res.text()).toBe('report')
  }
})

test('redirects to HTTPS and rejects unlisted routes and writes', async () => {
  const url = 'http://' + HAPPY_HOUR_HOST + '/status?x=1'
  const redirect = await happyHourRequest(new Request(url), 'http')
  expect(redirect.headers.get('location')).toBe(url.replace('http:', 'https:'))
  expect((await happyHourRequest(new Request(url, { method: 'POST' }), 'https')).status).toBe(405)
  expect((await happyHourRequest(new Request('https://' + HAPPY_HOUR_HOST + '/admin'), 'https')).status).toBe(404)
})

test('passes only the Happy Hour session on allowed JSON writes, and blocks cross-site writes', async () => {
  const root = 'https://' + HAPPY_HOUR_HOST
  const save = (origin: string, body = '{}') => new Request(root + '/api/v1/save', {
    method: 'POST', headers: { cookie: 'other=1; __Host-hh=opaque; __Host-hh-login=unrelated', origin, 'content-type': 'application/json' }, body,
  })
  const fetcher = async (_url: string | URL | Request, options?: RequestInit) => {
    expect(new Headers(options?.headers).get('cookie')).toBe('__Host-hh=opaque')
    expect(await new Response(options?.body).text()).toBe('{}')
    return new Response('{}', { headers: { 'set-cookie': 'other=bad' } })
  }
  const result = await happyHourRequest(save(root), 'https', fetcher as typeof fetch)
  expect(result.status).toBe(200)
  expect(result.headers.has('set-cookie')).toBe(false)
  expect((await happyHourRequest(save('https://elsewhere.test'), 'https')).status).toBe(403)
  expect((await happyHourRequest(save(root, 'x'.repeat(65537)), 'https')).status).toBe(413)
  expect((await happyHourRequest(new Request(root + '/mcp'), 'https')).headers.get('allow')).toBe('POST')
})

test('passes the scoped login cookie and preserves callback redirects', async () => {
  const fetcher = async (_url: string | URL | Request, _options?: RequestInit) => new Response(null, { status: 303, headers: { location: '/leaderboard', 'set-cookie': '__Host-hh=abc; Path=/; HttpOnly; Secure' } })
  const res = await happyHourRequest(new Request('https://' + HAPPY_HOUR_HOST + '/auth/callback'), 'https', fetcher as typeof fetch)
  expect(res.status).toBe(303)
  expect(res.headers.get('location')).toBe('/leaderboard')
  expect(res.headers.get('set-cookie')).toContain('__Host-hh=abc')
})

test('accepts public restaurant submissions without forwarding private credentials', async () => {
  const origin = 'https://' + HAPPY_HOUR_HOST
  const req = new Request(origin + '/api/v1/submit', { method: 'POST', headers: {
    'content-type': 'application/json', origin, cookie: '__Host-hh=not-needed', authorization: 'Bearer unrelated',
  }, body: JSON.stringify({url: 'https://restaurant.example/menu'}) })
  const fetcher = async (url: string | URL | Request, init?: RequestInit) => {
    expect(String(url)).toEndWith('/api/v1/submit')
    const headers = new Headers(init?.headers)
    expect(headers.has('cookie')).toBe(false)
    expect(headers.has('authorization')).toBe(false)
    expect(headers.get('origin')).toBe(origin)
    return new Response('{}', {status: 202})
  }
  expect((await happyHourRequest(req, 'https', fetcher as typeof fetch)).status).toBe(202)
})

test('keeps the account cookie scoped to private deal alert settings', async () => {
  const origin = 'https://' + HAPPY_HOUR_HOST
  for (const [path, method, privateRoute] of [['alerts', 'GET', true], ['alerts/update', 'POST', true], ['alerts/stop', 'POST', false]] as const) {
    const req = new Request(origin + '/api/v1/' + path, {
      method, headers: { origin, cookie: 'unrelated=bad; __Host-hh=session', 'content-type': 'application/json' },
      body: method === 'POST' ? '{}' : undefined,
    })
    const fetcher = async (url: string | URL | Request, options?: RequestInit) => {
      expect(String(url)).toEndWith('/api/v1/' + path)
      expect(new Headers(options?.headers).get('cookie')).toBe(privateRoute ? '__Host-hh=session' : null)
      return new Response('{}')
    }
    expect((await happyHourRequest(req, 'https', fetcher as typeof fetch)).status).toBe(200)
  }
})

test('accepts a bounded photo only on the feedback endpoint', async () => {
  const origin = 'https://' + HAPPY_HOUR_HOST
  const send = (size: number) => happyHourRequest(new Request(origin + '/api/v1/feedback/update', {
    method: 'POST', headers: { origin, cookie: '__Host-hh=diner; other=no', 'content-type': 'application/json' },
    body: JSON.stringify({ photo: 'a'.repeat(size) }),
  }), 'https', (async (_, options) => {
    expect(new Headers(options?.headers).get('cookie')).toBe('__Host-hh=diner')
    return new Response('{}')
  }) as typeof fetch)
  expect((await send(96000)).status).toBe(200)
  expect((await send(524288)).status).toBe(413)
})

test('gateway restarts preserve only fresh anonymous pages and never mask failed health or replay writes', async () => {
  const { PublicCopies } = await import('../src/happy-hour.js')
  let now = 100
  const copies = new PublicCopies(() => now)
  const site = 'https://' + HAPPY_HOUR_HOST
  const warm = async (url: string | URL | Request, init?: RequestInit) => {
    if (new Headers(init?.headers).has('cookie')) throw Error('unexpected cookie')
    const body = String(url).endsWith('/') ? '<article class="venue x">' : 'Top diners ' + String(url).split('?').pop()
    return new Response('<html><body>' + body + '</body></html>', {headers:{'content-type':'text/html','set-cookie':'c0mpute_app_aff=peer'}})
  }
  await copies.refresh(warm as typeof fetch)
  let attempts = 0
  const down = async (_url: string | URL | Request): Promise<Response> => { attempts++; throw Error('gateway offline') }
  const unavailable = async (_url: string | URL | Request) => new Response('down', {status:503})
  const read = (path: string, method='GET', fetcher: typeof fetch = down as typeof fetch) =>
    happyHourRequest(new Request(site + path, { method, headers:{'content-type':'application/json'} }), 'https', fetcher, copies)
  const home = await read('/')
  expect(home.status).toBe(200)
  expect(home.headers.has('set-cookie')).toBe(false)
  expect(await home.text()).toContain('Showing a saved page')
  expect(await (await read('/leaderboard?period=week','GET',unavailable as typeof fetch)).text()).toContain('period=week')
  expect((await read('/leaderboard','HEAD')).body).toBeNull()
  for (const path of ['/healthz','/api/v1/me','/auth/callback','/?near=94102','/leaderboard?ref=private']) {
    expect((await read(path)).status).toBe(502)
  }
  const before = attempts
  expect((await read('/api/v1/save','POST')).status).toBe(502)
  expect(attempts - before).toBe(1)
  await copies.refresh(unavailable as typeof fetch)
  expect((await read('/leaderboard')).status).toBe(200)
  now += 360_000
  expect((await read('/leaderboard')).status).toBe(502)
})

test('Happy Hour goes to the listed gateways first, moves on when one fails and rests it', async () => {
  const { Routes, parseGateways } = await import('../src/happy-hour.js')
  expect(parseGateways('http://10.0.0.1:7777/, https://evil.example, http://10.0.0.2:7777')).toEqual(['http://10.0.0.1:7777', 'http://10.0.0.2:7777', 'http://127.0.0.1:7777'])
  expect(parseGateways('')).toEqual(['http://127.0.0.1:7777'])
  let now = 1000
  const seen: string[] = []
  const via = new Routes(['http://a:1', 'http://b:1'], () => now)
  const get = (answers: Record<string, () => Response>) => (async (url: string) => {
    const at = new URL(url).hostname
    seen.push(at)
    return answers[at]!()
  }) as unknown as typeof fetch
  const ok = () => new Response('ok'), down = () => new Response('', { status: 503 })
  const lost = () => { throw new Error('The operation timed out') }
  const no = () => { throw Object.assign(new Error('Unable to connect'), { code: 'ConnectionRefused' }) }
  expect((await via.fetch('/', { method: 'GET' }, 9000, get({ a: ok, b: ok }))).status).toBe(200)
  expect((await via.fetch('/', { method: 'GET' }, 9000, get({ a: down, b: ok }))).status).toBe(200)
  expect(seen).toEqual(['a', 'a', 'b'])
  await via.fetch('/', { method: 'GET' }, 9000, get({ a: ok, b: ok }))
  expect(seen.at(-1)).toBe('b')
  now += 16_000
  await via.fetch('/', { method: 'GET' }, 9000, get({ a: ok, b: ok }))
  expect(seen.at(-1)).toBe('a')
  // A write that may have arrived is never repeated. One that was refused is.
  await expect(via.fetch('/mcp', { method: 'POST' }, 9000, get({ a: lost, b: ok }))).rejects.toThrow('timed out')
  now += 16_000
  expect((await via.fetch('/mcp', { method: 'POST' }, 9000, get({ a: no, b: ok }))).status).toBe(200)
  now += 16_000
  expect((await via.fetch('/', { method: 'GET' }, 9000, get({ a: down, b: down }))).status).toBe(503)
})
