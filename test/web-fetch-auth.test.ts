import { describe, expect, it } from 'bun:test'
import type { BridgeClient } from '@profullstack/bridges'
import { RateLimiter } from '../src/ratelimit.js'
import type { Read } from '../src/summarize.js'
import { createWebFetch, readSession, sessionValue, WEB_FETCH_HOST } from '../src/web-fetch.js'
import { webFetchCommand } from '../src/web-fetch-cli.js'

const ARTICLE = 'The quick brown fox jumps over the lazy dog. '.repeat(10)
const ok = async (): Promise<Read> => ({ text: ARTICLE, state: 'ok', title: 'Fox', article: ARTICLE })
const TOKEN = 'pw_' + 'a'.repeat(30)
const KEY = 'test-bridge-key-0123456789'

const fakeBridge = {
  begin: async ({ returnTo }: { returnTo?: string }) => ({ url: `https://pit.world/bridge/authorize?r=${encodeURIComponent(returnTo ?? '/')}`, cookie: 'state123', maxAge: 600 }),
  complete: async (_url: string, state: string | undefined) =>
    state === 'state123'
      ? { ok: true as const, user: { sub: 'did:key:z6Mkalice', name: 'Alice' }, returnTo: '/?url=https%3A%2F%2Fexample.com%2F' }
      : { ok: false as const, error: 'bad_state', returnTo: '/', prompt: null },
} as unknown as BridgeClient

function make(extra: Parameters<typeof createWebFetch>[0] = {}) {
  const web = createWebFetch({ read: ok, bridgeKey: KEY, bridge: fakeBridge, resolveBearer: (t) => (t === TOKEN ? { sub: 'did:key:z6Mkbob', name: 'Bob' } : null), ...extra })
  const get = (path: string, headers: Record<string, string> = {}, ip = '203.0.113.9') =>
    web.fetch(new Request(`https://${WEB_FETCH_HOST}${path}`, { headers }), { ip })
  const post = (path: string, headers: Record<string, string> = {}) =>
    web.fetch(new Request(`https://${WEB_FETCH_HOST}${path}`, { method: 'POST', headers }), { ip: '203.0.113.9' })
  return { get, post }
}

describe('web.fetch CoinPay sign-in', () => {
  it('a signed-out page offers CoinPay sign-in that comes back to the same page', async () => {
    const html = await (await make().get('/?url=example.com')).text()
    expect(html).toContain('href="/signin?next=%2F%3Furl%3Dexample.com">Sign in with CoinPay</a>')
  })

  it('/signin starts the bridge (OAuth 2.1 at pit.world) and keeps the state in a cookie', async () => {
    const res = await make().get('/signin?next=%2F%3Furl%3Dexample.com')
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toStartWith('https://pit.world/bridge/authorize')
    expect(res.headers.get('set-cookie')).toContain('web_fetch_bridge=state123')
    // An off-site next is not followed.
    const evil = await make().get('/signin?next=https%3A%2F%2Fevil.example%2F')
    expect(evil.headers.get('location')).toContain(encodeURIComponent('/'))
    expect(evil.headers.get('location')).not.toContain('evil.example')
  })

  it('the callback sets a signed session and the page shows who is signed in', async () => {
    const { get } = make()
    const cb = await get('/auth/bridge/callback?code=x&state=y', { cookie: 'web_fetch_bridge=state123' })
    expect(cb.status).toBe(302)
    expect(cb.headers.get('location')).toBe('/?url=https%3A%2F%2Fexample.com%2F')
    const session = /web_fetch_session=([^;]+)/.exec(cb.headers.get('set-cookie') ?? '')?.[1]
    expect(session).toBeTruthy()
    const html = await (await get('/?url=example.com', { cookie: `web_fetch_session=${session}` })).text()
    expect(html).toContain('>Alice</span>')
    expect(html).toContain('action="/signout"')
  })

  it('a failed callback signs nobody in', async () => {
    const cb = await make().get('/auth/bridge/callback?code=x', { cookie: 'web_fetch_bridge=wrong' })
    expect(cb.headers.get('location')).toBe('/?signin=bad_state')
    expect(cb.headers.get('set-cookie') ?? '').not.toContain('web_fetch_session=ey')
  })

  it('a forged or expired session is ignored', () => {
    const secret = 'secret'
    const good = sessionValue({ sub: 'did:x', name: 'X' }, secret, 1_000)
    expect(readSession(good, secret, 2_000)?.sub).toBe('did:x')
    expect(readSession(good, 'other', 2_000)).toBeNull()
    expect(readSession(good, secret, 1_000 + 31 * 86_400_000)).toBeNull()
    expect(readSession(good.replace(/^./, 'A'), secret, 2_000)).toBeNull()
  })

  it('/whoami answers for a pit login token', async () => {
    const { get } = make()
    expect(await (await get('/whoami', { authorization: `Bearer ${TOKEN}` })).json()).toMatchObject({ signed_in: true, name: 'Bob', limits: 'account' })
    expect(await (await get('/whoami')).json()).toMatchObject({ signed_in: false, limits: 'anonymous' })
  })

  it('signed in, limits are per account and larger than the anonymous ones', async () => {
    const { get } = make({ limiter: new RateLimiter(1, 0.0001) })
    expect((await get('/?url=a.example.com&format=json')).status).toBe(200)
    expect((await get('/?url=a.example.com&format=json')).status).toBe(429)
    for (let i = 0; i < 5; i++) expect((await get('/?url=a.example.com&format=json', { authorization: `Bearer ${TOKEN}` })).status).toBe(200)
  })

  it('sign-out needs a same-origin POST', async () => {
    const { post } = make()
    expect((await post('/signout')).status).toBe(403)
    const res = await post('/signout', { origin: `https://${WEB_FETCH_HOST}` })
    expect(res.status).toBe(303)
    expect(res.headers.get('set-cookie')).toContain('web_fetch_session=; Path=/; Max-Age=0')
  })

  it('without a bridge key there is no sign-in link and /signin says so', async () => {
    const web = createWebFetch({ read: ok })
    const html = await (await web.fetch(new Request(`https://${WEB_FETCH_HOST}/?url=example.com`), { ip: '1.1.1.1' })).text()
    expect(html).not.toContain('Sign in with CoinPay')
    expect((await web.fetch(new Request(`https://${WEB_FETCH_HOST}/signin`), { ip: '1.1.1.1' })).status).toBe(503)
  })
})

describe('pit fetch | shot | live', () => {
  const capture = () => {
    const logs: string[] = []
    const errors: string[] = []
    return { out: { log: (t: string) => logs.push(t), error: (t: string) => errors.push(t) }, logs, errors }
  }

  it('fetch sends the pit login token only to the pit.world it was issued by', async () => {
    const seen: Array<{ url: string; auth?: string }> = []
    const fake = (async (url: string, init?: RequestInit) => {
      seen.push({ url, auth: (init?.headers as Record<string, string>)?.authorization })
      return new Response('page text')
    }) as unknown as typeof fetch
    const { out, logs } = capture()
    const token = () => ({ base: 'https://pit.world', token: TOKEN })
    expect(await webFetchCommand('fetch', ['example.com'], { json: false, out, pitBase: 'https://pit.world', fetch: fake, token })).toBe(0)
    expect(logs).toEqual(['page text'])
    expect(seen[0]!.url).toBe('https://web.fetch.pit.world/?url=https%3A%2F%2Fexample.com%2F&format=text')
    expect(seen[0]!.auth).toBe(`Bearer ${TOKEN}`)
    await webFetchCommand('fetch', ['example.com'], { json: false, out, pitBase: 'https://other.example', fetch: fake, token })
    expect(seen[1]!.auth).toBeUndefined()
  })

  it('shot writes the JPEG to -o', async () => {
    const jpeg = Uint8Array.from([0xff, 0xd8, 0xff, 1])
    const fake = (async (url: string) => {
      expect(url).toBe('https://web.fetch.pit.world/shot?url=https%3A%2F%2Fexample.com%2F&full=1')
      return new Response(jpeg, { headers: { 'content-type': 'image/jpeg' } })
    }) as unknown as typeof fetch
    const written: Array<[string, Uint8Array]> = []
    const { out } = capture()
    expect(await webFetchCommand('shot', ['example.com', '--full', '-o', 'x.jpg'], { json: false, out, pitBase: 'https://pit.world', fetch: fake, write: (f, d) => written.push([f, d]) })).toBe(0)
    expect(written[0]![0]).toBe('x.jpg')
    expect(written[0]![1]).toEqual(jpeg)
  })

  it('live opens c0mpute.com/browse with the address', async () => {
    const opened: string[] = []
    const { out } = capture()
    expect(await webFetchCommand('live', ['profullstack.com'], { json: false, out, pitBase: 'https://pit.world', open: (u) => opened.push(u) })).toBe(0)
    expect(opened).toEqual(['https://c0mpute.com/browse?u=https%3A%2F%2Fprofullstack.com%2F'])
  })

  it('a missing URL prints usage', async () => {
    const { out, errors } = capture()
    expect(await webFetchCommand('shot', [], { json: false, out, pitBase: 'https://pit.world' })).toBe(64)
    expect(errors[0]).toContain('usage: pit shot URL')
  })
})
