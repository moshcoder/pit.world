import { describe, expect, it } from 'bun:test'
import { RateLimiter } from '../src/ratelimit.js'
import { fetchRead, readableText, type Read } from '../src/summarize.js'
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

describe('the page and its footer', () => {
  it('serves the footer stylesheet it links (the host is its own app)', async () => {
    const { get } = app(ok)
    const page = await (await get('/')).text()
    const href = /<link rel="stylesheet" href="([^"]+)"/.exec(page)?.[1] ?? ''
    expect(href.startsWith('/pfs-footer.css')).toBe(true)
    const css = await get(href)
    expect(css.status).toBe(200)
    expect(css.headers.get('content-type')).toContain('text/css')
  })

  it('shows the whole readable page, one paragraph per line, over the <p>-only article', async () => {
    const readable = ['Overall', '55/100', 'RSI(14) · 53.5', ...Array.from({ length: 30 }, (_, i) => `Row ${i} of the report with enough words to count.`)].join('\n')
    const { get } = app(async () => ({ text: ARTICLE, state: 'ok', title: 'Report', article: ARTICLE, readable }))
    const html = await (await get('/?url=example.com/report')).text()
    expect(html).toContain('<p>Overall</p>')
    expect(html).toContain('<p>55/100</p>')
    expect(html).toContain('<p>RSI(14) · 53.5</p>')
    const json = (await (await get('/?url=example.com/report&format=json')).json()) as { text: string }
    expect(json.text).toBe(readable)
  })
})

describe('readableText', () => {
  it('keeps headings, items and table rows on their own lines and drops the chrome', () => {
    const html = `<html><head><title>T</title><style>.x{}</style></head><body>
<nav><a href="/">Home</a></nav><header>Site header</header>
<main><h1>WCC &mdash; WESCO</h1><div class="k">Overall</div><div class="v">55/100</div>
<ul><li>Catalyst &amp; one</li><li>Catalyst two</li></ul>
<table><tr><th>RSI(14)</th><td>53.5</td></tr><tr><th>MACD</th><td>-7.938</td></tr></table>
<p>Prose with&nbsp;a&#160;space &#x27;quoted&#x27;.</p><p>Prose with&nbsp;a&#160;space &#x27;quoted&#x27;.</p>
<script>var secret = 1</script></main><footer>Footer links</footer></body></html>`
    expect(readableText(html).split('\n')).toEqual([
      'WCC — WESCO',
      'Overall',
      '55/100',
      'Catalyst & one',
      'Catalyst two',
      'RSI(14) · 53.5',
      'MACD · -7.938',
      "Prose with a space 'quoted'.",
    ])
  })
})
