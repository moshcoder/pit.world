import { describe, expect, it } from 'bun:test'
import { RateLimiter } from '../src/ratelimit.js'
import { fetchRead, type Read } from '../src/summarize.js'
import { createWebFetch, normalizeTarget, WEB_FETCH_HOST } from '../src/web-fetch.js'

const ARTICLE = 'The quick brown fox jumps over the lazy dog. '.repeat(10)

function app(read: (url: string) => Promise<Read>, limiter?: RateLimiter) {
  const calls: string[] = []
  const web = createWebFetch({
    read: async (url) => {
      calls.push(url)
      return read(url)
    },
    limiter,
  })
  const get = (path: string, headers: Record<string, string> = {}) =>
    web.fetch(new Request(`https://${WEB_FETCH_HOST}${path}`, { headers }), { ip: '203.0.113.9' })
  return { get, calls }
}

const ok = async (): Promise<Read> => ({ text: ARTICLE, state: 'ok', title: 'Fox <news>', article: ARTICLE })

describe('normalizeTarget', () => {
  it('reads a bare host as https and keeps a full URL', () => {
    expect(normalizeTarget('example.com/a?b=1')).toBe('https://example.com/a?b=1')
    expect(normalizeTarget('http://example.com/')).toBe('http://example.com/')
  })
  it('refuses what is not a web address', () => {
    for (const bad of ['', 'javascript:alert(1)', 'file:///etc/passwd', 'ftp://example.com/', 'localhost', 'not a url at all']) {
      expect(normalizeTarget(bad)).toBeNull()
    }
  })
})

describe('web.fetch.pit.world', () => {
  it('serves the form on /', async () => {
    const { get, calls } = app(ok)
    const res = await get('/')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('name="url"')
    expect(html).toContain('pit.world')
    expect(calls).toEqual([])
  })

  it('renders the page text, escaped', async () => {
    const { get, calls } = app(ok)
    const res = await get('/?url=example.com/story')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(calls).toEqual(['https://example.com/story'])
    expect(html).toContain('Fox &lt;news&gt;')
    expect(html).toContain('quick brown fox')
    expect(html).not.toContain('Fox <news>')
  })

  it('answers agents in JSON and plain text', async () => {
    const { get } = app(ok)
    const json = (await (await get('/?url=https://example.com/&format=json')).json()) as Record<string, string>
    expect(json).toMatchObject({ url: 'https://example.com/', title: 'Fox <news>', state: 'ok' })
    expect(json.text).toContain('quick brown fox')
    const viaAccept = await get('/?url=https://example.com/', { accept: 'application/json' })
    expect(viaAccept.headers.get('content-type')).toContain('application/json')
    const text = await (await get('/?url=https://example.com/&format=text')).text()
    expect(text.startsWith('The quick brown fox')).toBe(true)
  })

  it('says why a page was not read', async () => {
    const { get } = app(async () => ({ text: '', state: 'private' }))
    const res = await get('/?url=https://intranet.example.com/&format=json')
    expect(res.status).toBe(400)
    expect(((await res.json()) as { error: string }).error).toContain('not public')
    const blocked = app(async () => ({ text: '', state: 'blocked' }))
    expect((await blocked.get('/?url=https://example.com/')).status).toBe(502)
  })

  it('refuses a non-web address without fetching', async () => {
    const { get, calls } = app(ok)
    expect((await get('/?url=javascript:alert(1)')).status).toBe(400)
    expect(calls).toEqual([])
  })

  it('rate limits one visitor', async () => {
    const { get } = app(ok, new RateLimiter(2, 0.0001))
    expect((await get('/?url=example.com')).status).toBe(200)
    expect((await get('/?url=example.com')).status).toBe(200)
    const third = await get('/?url=example.com&format=json')
    expect(third.status).toBe(429)
    expect(third.headers.get('retry-after')).toBe('60')
  })

  it('never reads a private address through the real reader', async () => {
    // The default reader is fetchRead: loopback and metadata addresses are refused before any request.
    let fetched = false
    const spy = (async () => {
      fetched = true
      return new Response('')
    }) as unknown as typeof fetch
    for (const url of ['http://127.0.0.1/', 'http://169.254.169.254/latest/meta-data/']) {
      expect((await fetchRead(url, spy)).state).toBe('private')
    }
    expect(fetched).toBe(false)
  })
})
