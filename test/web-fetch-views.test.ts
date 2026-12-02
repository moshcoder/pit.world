import { describe, expect, it } from 'bun:test'
import { RateLimiter } from '../src/ratelimit.js'
import type { Read } from '../src/summarize.js'
import { createWebFetch, gatewayScreenshotter, liveBrowserUrl, WEB_FETCH_HOST, type Screenshotter } from '../src/web-fetch.js'

const ARTICLE = 'The quick brown fox jumps over the lazy dog. '.repeat(10)
const ok = async (): Promise<Read> => ({ text: ARTICLE, state: 'ok', title: 'Fox', article: ARTICLE })
const JPEG = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])

function shotApp(screenshot: Screenshotter | null, shotLimiter?: RateLimiter) {
  const reads: string[] = []
  const web = createWebFetch({ read: async (u) => (reads.push(u), ok()), screenshot, shotLimiter })
  const get = (path: string) => web.fetch(new Request(`https://${WEB_FETCH_HOST}${path}`), { ip: '203.0.113.9' })
  return { get, reads }
}

describe('web.fetch tabbed browser views', () => {
  it('every page carries the tab strip, the address bar and the three views', async () => {
    const { get } = shotApp(null)
    const html = await (await get('/?url=example.com')).text()
    expect(html).toContain('id="tabs"')
    expect(html).toContain('webfetch.tabs')
    expect(html).toContain('data-url="https://example.com/"')
    for (const v of ['Reader', 'Screenshot', 'Live browser']) expect(html).toContain(`>${v}</a>`)
  })

  it('the screenshot view reads nothing and points at /shot', async () => {
    const { get, reads } = shotApp(async () => ({ ok: true, mime: 'image/jpeg', image: JPEG }))
    const html = await (await get('/?url=example.com&view=shot')).text()
    expect(html).toContain('src="/shot?url=https%3A%2F%2Fexample.com%2F"')
    expect(reads).toEqual([])
  })

  it('/shot returns the image and caches it', async () => {
    let calls = 0
    const { get } = shotApp(async () => (calls++, { ok: true, mime: 'image/jpeg', image: JPEG }))
    const first = await get('/shot?url=example.com')
    expect(first.status).toBe(200)
    expect(first.headers.get('content-type')).toBe('image/jpeg')
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(JPEG)
    await get('/shot?url=example.com')
    expect(calls).toBe(1)
    await get('/shot?url=example.com&full=1')
    expect(calls).toBe(2)
  })

  it('/shot says why it failed, and when it is not configured', async () => {
    expect((await shotApp(async () => ({ ok: false, error: 'navigation failed' })).get('/shot?url=example.com')).status).toBe(502)
    expect((await shotApp(null).get('/shot?url=example.com')).status).toBe(503)
    expect((await shotApp(null).get('/shot?url=javascript:alert(1)')).status).toBe(400)
  })

  it('/shot is rate limited per visitor', async () => {
    const { get } = shotApp(async () => ({ ok: true, mime: 'image/jpeg', image: JPEG }), new RateLimiter(1, 0.0001))
    expect((await get('/shot?url=a1.example.com')).status).toBe(200)
    expect((await get('/shot?url=a2.example.com')).status).toBe(429)
  })

  it('the live view hands the address to c0mpute.com/browse', async () => {
    const { get, reads } = shotApp(null)
    const html = await (await get('/?url=profullstack.com&view=live')).text()
    expect(html).toContain('href="https://c0mpute.com/browse?u=https%3A%2F%2Fprofullstack.com%2F"')
    expect(liveBrowserUrl('https://a.example/x?y=1')).toBe('https://c0mpute.com/browse?u=https%3A%2F%2Fa.example%2Fx%3Fy%3D1')
    expect(reads).toEqual([])
  })

  it('gatewayScreenshotter posts to /v1/screenshot and retries once', async () => {
    const sent: Array<{ url: string; auth: string; body: Record<string, unknown> }> = []
    let n = 0
    const fake = (async (url: string, init: RequestInit) => {
      sent.push({ url, auth: (init.headers as Record<string, string>).authorization!, body: JSON.parse(String(init.body)) })
      return n++ === 0
        ? Response.json({ ok: false, error: 'navigation failed (net::ERR_NETWORK_CHANGED)' })
        : Response.json({ ok: true, mime: 'image/jpeg', image_base64: Buffer.from(JPEG).toString('base64'), title: 'Ex' })
    }) as unknown as typeof fetch
    const shot = await gatewayScreenshotter('http://127.0.0.1:8818/', 'tok', fake)('https://example.com/', { fullPage: true })
    expect(shot.ok).toBe(true)
    expect(sent).toHaveLength(2)
    expect(sent[0]).toMatchObject({ url: 'http://127.0.0.1:8818/v1/screenshot', auth: 'Bearer tok', body: { url: 'https://example.com/', full_page: true } })
  })
})
