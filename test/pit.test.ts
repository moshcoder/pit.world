import { describe, expect, it } from 'bun:test'
import { X509Certificate } from 'node:crypto'
import { parseBang } from '../src/bangs.ts'
import { main } from '../src/cli.ts'
import { PitClient } from '../src/client.ts'
import { esc } from '../src/html.ts'
import { looksLikeName, MOSHPIT_ROOT_SHA256, Registry } from '../src/moshpit.ts'
import { RateLimiter } from '../src/ratelimit.ts'
import {
  Cache,
  clearBench,
  cleanHits,
  mergeResults,
  parseBrave,
  parseCeramic,
  parseDataForSeo,
  parseSearxng,
  parseSerper,
  parseTavily,
  search,
  SearchUnavailable,
} from '../src/search.ts'
import { pick } from '../src/promoted.ts'
import { neighbors, randomSite, RING, siteHref } from '../src/ring.ts'
import { createApp } from '../src/server.ts'
import { initialState, onKey } from '../src/tui.ts'

/** A fake upstream: Serper, the registry, and a record of every request made to the outside. */
function upstream(options: { serperFails?: boolean; serperBroke?: boolean } = {}) {
  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = []
  const fetchImpl = (async (input: any, init: any = {}) => {
    const url = String(input)
    const headers: Record<string, string> = {}
    new Headers(init.headers ?? {}).forEach((value, key) => (headers[key] = value))
    calls.push({ url, headers, body: String(init.body ?? '') })
    const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'content-type': 'application/json' } })
    if (url.startsWith('https://google.serper.dev')) {
      if (options.serperFails) return json({ message: 'nope' }, 500)
      if (options.serperBroke) return json({ message: 'Not enough credits', statusCode: 400 }, 400)
      if (url.endsWith('/images'))
        return json({
          images: [
            { title: 'A cat', link: 'https://cats.example/page', domain: 'cats.example', thumbnailUrl: 'https://encrypted-tbn0.gstatic.com/images?q=tbn:abc' },
            { title: 'Tracker', link: 'https://x.example/', thumbnailUrl: 'https://tracker.example/pixel.gif' },
          ],
        })
      if (url.endsWith('/videos'))
        return json({
          videos: [{ title: 'Cat video', link: 'https://www.youtube.com/watch?v=x', source: 'YouTube', channel: 'Cats', duration: '3:01', imageUrl: 'https://i.ytimg.com/vi/x/hq.jpg' }],
        })
      if (url.endsWith('/shopping'))
        return json({
          shopping: [
            { title: 'Cat bed', source: 'Pet Shop', link: 'https://shop.example/cat-bed', price: '$29.99', rating: 4.6, ratingCount: 1234, imageUrl: 'https://encrypted-tbn1.gstatic.com/shopping?q=tbn:bed' },
            { title: 'Pixel', source: 'Tracker', link: 'https://x.example/', price: '$1', imageUrl: 'https://tracker.example/pixel.gif' },
          ],
        })
      if (url.endsWith('/news'))
        return json({ news: [{ title: 'Cats win', link: 'https://news.example/cats', snippet: 'A big day for cats', date: '2 hours ago', source: 'Cat Times', imageUrl: 'https://encrypted-tbn2.gstatic.com/images?q=tbn:news' }] })
      if (url.endsWith('/places'))
        return json({
          places: [
            { title: 'Cat Cafe', address: '1 Main St, Springfield', latitude: 40.1, longitude: -75.2, rating: 4.8, ratingCount: 210, category: 'Cafe' },
            { title: 'Cat Club', address: '2 Main St', website: 'https://catclub.example/', category: 'Night club' },
          ],
        })
      if (url.endsWith('/scholar'))
        return json({ organic: [{ title: 'On cats', link: 'https://journal.example/cats', publicationInfo: 'A Smith - Journal of Cats, 2019', snippet: 'We study cats.', year: 2019, citedBy: 120 }] })
      return json({
        organic: [
          { title: 'Moshpit <b>network</b>', link: 'https://moshcode.sh/', snippet: 'An internet beside the internet' },
          { title: 'Evil', link: 'javascript:alert(1)', snippet: 'must not render' },
          { title: 'Dup', link: 'https://moshcode.sh/', snippet: 'duplicate' },
        ],
      })
    }
    if (url.startsWith('https://api.linkup.so')) return json({ results: [{ name: 'From Linkup', url: 'https://linkup.example/', content: 'fallback' }] })
    if (url.startsWith('https://api.perplexity.ai')) return json({ results: [{ title: 'From Perplexity', url: 'https://perplexity.example/', snippet: 'last resort' }] })
    if (url.includes('/api/moshpit/resolve')) {
      const name = new URL(url).searchParams.get('name')
      if (name === 'chovy.hacker') return json({ name, registered: true, name_registered: true, target: 'dev.profullstack.com', mode: 'clearnet' })
      // The ending is claimed, the name under it is not.
      if (name === 'free.eggs') return json({ name, registered: true, name_registered: false })
      return json({ name, registered: false })
    }
    if (url.includes('/api/moshpit/tlds')) return json({ total: 17609, tlds: [] })
    if (url.includes('/api/moshpit/log')) {
      const since = new URL(url).searchParams.get('since')
      return since ? json({ entries: [{ seq: 1, tld: 'eggs', action: 'register', at: Date.now() - 60_000 }] }) : json({ total: 19547, entries: [] })
    }
    if (url.startsWith('https://pairux.com/api/live')) return json({ data: [{ join_code: 'abc123', subject: 'Cat stream', is_live: true, viewer_count: 4, channel_name: 'Chovy TV' }] })
    if (url.startsWith('https://pairux.com/api/channels/directory'))
      return json({ data: [{ handle: 'chovy', name: 'Chovy TV', is_live: false, subscriber_count: 12, description: 'Cats and code' }] })
    if (url.startsWith('https://nixamp.com/api/directory'))
      return json({ streams: [{ name: 'server1', url: 'https://server1.chovy.nixamp.com:4321/view/k', playing: true, nowPlaying: 'Cat radio', tracks: 5719, channels: ['CNN'] }] })
    if (url.startsWith('https://api.openalex.org/works'))
      return json({
        results: [
          {
            id: 'https://openalex.org/W1',
            display_name: 'Cats in history',
            publication_year: 2001,
            cited_by_count: 383,
            doi: 'https://doi.org/10.1/cats',
            primary_location: { landing_page_url: 'https://journal.example/w1', source: { display_name: 'Journal of Cats' } },
            authorships: [{ author: { display_name: 'Ann Lee' } }, { author: { display_name: 'Bo Chen' } }],
            abstract_inverted_index: { Cats: [0], are: [1], studied: [2], 'here.': [3] },
          },
        ],
      })
    if (url.startsWith('https://openlibrary.org/search.json'))
      return json({
        docs: [
          { key: '/works/OL50563W', title: 'Jazz', author_name: ['Toni Morrison'], first_publish_year: 1992, cover_i: 9317239, edition_count: 35 },
          { key: 'javascript:alert(1)', title: 'Evil' },
        ],
      })
    if (url.startsWith('https://p0dcasters.com/api/search'))
      return json({
        query: 'cats',
        shows: [
          {
            title: 'Cat Talk',
            host: 'podigee.io',
            author: 'Chovy',
            description: 'A show about cats',
            image: 'https://images.podigee-cdn.net/cat.jpg',
            category: 'pets',
            episodes: 41,
            cadence: 'weekly',
            newestAt: '2026-10-25T18:30:00.000Z',
            page: 'https://p0dcasters.com/podcast/cat-talk',
          },
        ],
      })
    if (url.startsWith('https://rssamplifier.com/api/search')) {
      const kind = new URL(url).searchParams.get('kind')
      const post = { title: kind === 'news' ? 'Cat news from a newsroom' : 'Cats &amp; me', url: `https://blog.example/${kind}/cats`, summary: 'Cats &#39;n&#39; more', publishedAt: '2026-08-16T23:17:51.366Z', blog: 'Cat Blog' }
      return json({
        query: 'cats',
        kind,
        blogs: [{ slug: 'cat-blog', title: 'Cat Blog &amp; Friends', description: 'All cats', page: 'https://rssamplifier.com/cat-blog' }],
        // The same post twice: a feed listed under two slugs.
        posts: [post, { ...post }],
      })
    }
    if (url.startsWith('https://covers.openlibrary.org/')) return new Response(null, { status: 302, headers: { location: 'https://archive.org/download/m_covers_0009/x.zip/0009317239-M.jpg' } })
    if (url.startsWith('https://archive.org/download/m_covers_0009/'))
      return new Response(null, { status: 302, headers: { location: 'https://ia803200.us.archive.org/view_archive.php?archive=/x.zip&file=0009317239-M.jpg' } })
    if (url.startsWith('https://archive.org/download/evil')) return new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/latest/meta-data' } })
    if (url.startsWith('https://ia803200.us.archive.org/')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } })
    if (url.startsWith('https://i.ytimg.com/')) return new Response(new Uint8Array([0xff, 0xd8, 0xff]), { headers: { 'content-type': 'image/jpeg' } })
    if (url.includes('/api/moshpit/market')) return json({ tlds: [{ tld: 'stations', price_usd: 2, for_sale: true }] })
    return json({}, 404)
  }) as typeof fetch
  return { calls, fetchImpl }
}

function app(options: { serperFails?: boolean; limiter?: RateLimiter; keys?: Record<string, string> } = {}) {
  const up = upstream(options)
  const instance = createApp({
    keys: options.keys ?? { serper: 'SERPER-KEY', linkup: 'LINKUP-KEY' },
    registry: new Registry('https://registry.test', up.fetchImpl),
    fetch: up.fetchImpl,
    ...(options.limiter ? { limiter: options.limiter } : {}),
  })
  const request = (path: string, ip = '203.0.113.7') => instance.request(path, {}, { ip })
  return { ...up, request }
}

describe('search core', () => {
  it('keeps only http(s) links, once each', () => {
    expect(cleanHits([{ url: 'javascript:alert(1)' }, { url: 'https://a.example/x', title: '' }, { url: 'https://a.example/x' }])).toEqual([
      { url: 'https://a.example/x', title: 'a.example', description: '', host: 'a.example' },
    ])
    expect(parseSerper({ organic: [{ link: 'data:text/html,hi' }] })).toEqual([])
  })

  it('drops a link whose host was lost (Brave cloaked /go/v1 redirects through SearXNG)', () => {
    const real = { url: 'https://hqterm.sh/', title: 'hqterm', content: 'terminal sessions' }
    expect(
      parseSearxng({
        results: [
          { url: 'http:///go/v1/AX4_3TsQkmZ-awYp7AHX', title: 'cloaked, no host' },
          { url: 'http://go/v1/AZtUHVCQSdmsav73gAFA', title: 'cloaked, path taken for the host' },
          { url: 'https:///search?q=x', title: 'no host' },
          { url: 'http://', title: 'nothing' },
          real,
          { url: 'http://[2001:db8::1]/x', title: 'v6' },
        ],
      }).map((h) => h.url),
    ).toEqual(['https://hqterm.sh/', 'http://[2001:db8::1]/x'])
  })

  it('sends the provider the words and the key, nothing about the visitor', async () => {
    const { calls, fetchImpl } = upstream()
    await search('moshpit network', { serper: 'K' }, { fetch: fetchImpl })
    expect(calls).toHaveLength(1)
    expect(JSON.parse(calls[0]!.body)).toEqual({ q: 'moshpit network', num: 10 })
    expect(Object.keys(calls[0]!.headers).sort()).toEqual(['content-type', 'x-api-key'])
  })

  it('asks every engine at once and fuses the answers', async () => {
    const { calls, fetchImpl } = upstream()
    const result = await search('x', { serper: 'K', linkup: 'L', perplexity: 'P' }, { fetch: fetchImpl })
    expect(result.provider).toBe('serper+linkup')
    expect(result.hits.map((h) => h.url)).toEqual(['https://moshcode.sh/', 'https://linkup.example/'])
    // Perplexity is the paid last resort: not asked while the free engines answer.
    expect(calls.map((c) => new URL(c.url).hostname).sort()).toEqual(['api.linkup.so', 'google.serper.dev'])
    // Each engine is asked for its top 10, whatever the page shows.
    expect(JSON.parse(calls.find((c) => c.url.includes('serper'))!.body).num).toBe(10)
  })

  it('serves the engines that answered, and does not cache when one merely failed', async () => {
    const { fetchImpl } = upstream({ serperFails: true })
    const cache = new Cache()
    const first = await search('x', { serper: 'K', linkup: 'L' }, { fetch: fetchImpl, cache })
    expect(first.provider).toBe('linkup')
    expect(first.failures[0]).toEqual({ provider: 'serper', error: 'HTTP 500' })
    expect(cache.get('10:x')).toBeNull()
  })

  it('benches an engine that is out of credits, and caches without it', async () => {
    clearBench()
    const { calls, fetchImpl } = upstream({ serperBroke: true })
    const cache = new Cache()
    const first = await search('x', { serper: 'K', linkup: 'L' }, { fetch: fetchImpl, cache })
    expect(first.failures[0]).toEqual({ provider: 'serper', error: 'HTTP 400 out of credits', credits: true })
    expect((await search('X', { serper: 'K', linkup: 'L' }, { fetch: fetchImpl, cache })).cached).toBe(true)
    await search('y', { serper: 'K', linkup: 'L' }, { fetch: fetchImpl, cache })
    // Serper was asked once, then left alone.
    expect(calls.filter((c) => c.url.includes('serper'))).toHaveLength(1)
    clearBench()
  })

  it('falls back to Perplexity only when every free engine failed', async () => {
    const { fetchImpl } = upstream({ serperFails: true })
    const result = await search('x', { serper: 'K', perplexity: 'P' }, { fetch: fetchImpl })
    expect(result.provider).toBe('perplexity')
    expect(result.hits[0]).toMatchObject({ url: 'https://perplexity.example/', sources: ['perplexity'] })
  })

  it('parses Brave, Tavily, Ceramic and SearXNG', () => {
    expect(parseBrave({ web: { results: [{ url: 'https://b.example/', title: 'B', description: 'the <strong>word</strong>' }] } })[0]).toMatchObject({ description: 'the word' })
    expect(parseTavily({ results: [{ url: 'https://t.example/', title: 'T', content: 'tc' }] })[0]).toMatchObject({ title: 'T', description: 'tc' })
    expect(parseCeramic({ result: { results: [{ url: 'https://c.example/', title: 'C', description: '  a\n b ' }] } })[0]).toMatchObject({ description: 'a b' })
    expect(parseSearxng({ results: [{ url: 'javascript:x', title: 'bad' }, { url: 'https://s.example/', title: 'S', content: 'sc' }] })).toEqual([
      { url: 'https://s.example/', title: 'S', description: 'sc', host: 's.example' },
    ])
  })

  it('says so when nothing is configured', async () => {
    await expect(search('x', {})).rejects.toBeInstanceOf(SearchUnavailable)
  })
})

describe('bangs and names', () => {
  it('finds a bang anywhere, and leaves unknown ones as words', () => {
    expect(parseBang('!gh hqtui')?.url).toBe('https://github.com/search?q=hqtui')
    expect(parseBang('rust lifetimes !so')?.url).toBe('https://stackoverflow.com/search?q=rust%20lifetimes')
    expect(parseBang('!pit chovy.hacker')?.url).toBe('https://pit.moshcode.sh/n/chovy.hacker')
    expect(parseBang('this is !important')).toBeNull()
  })

  it('recognises dotted names, not sentences', () => {
    expect(looksLikeName('chovy.hacker')).toBe(true)
    expect(looksLikeName('seo.rank.')).toBe(true)
    expect(looksLikeName('what is moshpit')).toBe(false)
    expect(looksLikeName('localhost')).toBe(false)
  })
})

describe('why pit.world exists', () => {
  it('says it is a search engine in three steps, right under the search box', async () => {
    const { request } = app()
    const home = await (await request('/')).text()
    const box = home.indexOf('<form class="search"')
    const steps = home.indexOf('<ol class="howto"')
    expect(box).toBeGreaterThan(-1)
    expect(steps).toBeGreaterThan(box)
    expect(steps).toBeLessThan(home.indexOf('<ul class="promises">'))
    expect(home).toContain('<b>Search the web</b>')
    expect(home).toContain('<a href="/search?q=deadman.switch">deadman.switch</a>')
  })

  it('links diners to Happy Hour and keeps referral codes out of search and social metadata', async () => {
    const { request } = app()
    const home = await (await request('/')).text()
    const head = home.split('</head>')[0]!
    expect(home).toContain('href="https://happy.hour.pit.world/"')
    expect(home).toContain('href="https://happy.hour.pit.world/leaderboard?ref=332CYD12" rel="sponsored"')
    expect(head).not.toContain('332CYD12')
    expect(head).toContain('<meta name="twitter:image" content="https://pit.world/og.png">')
    expect(head).toContain('<meta property="og:image:width" content="1200">')
    const site = JSON.parse(head.split('<script type="application/ld+json">')[1]!.split('</script>')[0]!)
    expect(site['@type']).toBe('WebSite')
    expect(site.url).toBe('https://pit.world/')
    expect(await (await request('/llms.txt')).text()).toContain('https://happy.hour.pit.world/leaderboard')
  })

  it('links the home page ICANN line to the official explanation, and serves it', async () => {
    const { request } = app()
    const home = await (await request('/')).text()
    expect(home).toContain(`<a href="/why">ICANN doesn't scale for the agentic web.</a>`)
    expect(home).toContain('href="/why">Why we built it')
    const res = await request('/why')
    expect(res.status).toBe(200)
    const why = await res.text()
    expect(why).toContain("<h1>ICANN doesn't scale for the agentic web.</h1>")
    expect(why).toContain('href="/connect"')
    expect(await (await request('/sitemaps/pages.xml')).text()).toContain('https://pit.world/why')
  })
})

describe('crawlproof analytics and ads', () => {
  it('tracks pit.world pages and shows ads, with the CSP to match', async () => {
    const { request } = app()
    const res = await request('/')
    const html = await res.text()
    expect(html).toContain('<script data-site="81a8a3cd-8d5b-4c5f-bb29-c21a1bbb6a05" src="https://crawlproof.com/stats.js" async></script>')
    // No ad on the home page; inner pages carry one low-profile text_link line.
    expect(html).not.toContain('crawlproof.com/api/ads')
    const about = await (await request('/about')).text()
    expect(about).toContain('https://crawlproof.com/api/ads/frame?slot=782907b4-bf27-44bf-b202-df196c4b207e&amp;format=text_link')
    // No ads in or against the footer (fleet rule); the footer links the Profullstack ring.
    const footer = html.slice(html.indexOf('<footer'))
    expect(footer).not.toContain('crawlproof.com/api/ads')
    expect(footer).toContain('https://rssamplifier.com/ring/profullstack/next?from=https%3A%2F%2Fpit.world%2F')
    const csp = res.headers.get('content-security-policy')!
    expect(csp).toContain("script-src 'self' https://crawlproof.com 'sha256-")
    expect(csp).toContain("connect-src 'self' https://pit.world https://crawlproof.com;")
    expect(csp).toContain('frame-src https://crawlproof.com https://www.youtube-nocookie.com https://player.vimeo.com https://archive.org https://open.spotify.com https://w.soundcloud.com;')
    expect(csp).toContain("media-src 'self';")
    expect(csp).toContain("frame-ancestors 'none'")
    // The universal footer's built.indie and PwaMart icons are cross-origin images; CSP must let them
    // load. The PwaMart link is also pit.world's PwaMart ownership proof.
    expect(footer).toContain('href="https://pwamart.com/for?site=https://pit.world/"')
    expect(footer).toContain('href="https://built.indie.pit.world/for?site=https://pit.world/"')
    expect(footer).toContain('src="https://pwamart.com/icon.svg"')
    // Launch-directory icons come from our own host: no visitor's address reaches a favicon service or a directory.
    for (const [, src] of footer.matchAll(/<img\b[^>]*\ssrc="([^"]+)"/g))
      expect(src!.startsWith('/pfs-icon/') || csp.includes(` ${new URL(src!).origin}`)).toBe(true)
    expect(footer.match(/class="pfs-footer__dir-ico" src="\/pfs-icon\/[0-9a-f]{16}"/g)!.length).toBeGreaterThan(400)
    expect(footer).toContain('href="https://twelve.tools" rel="noopener"')
    expect(csp).toContain("img-src 'self' data: https://built.indie.pit.world https://pwamart.com https://profullstack.com https://logicsrc.com;")
  })

  it('runs no analytics on search results, and no ad ever sees the query', async () => {
    const { request } = app()
    const html = await (await request('/search?q=moshpit+network')).text()
    expect(html).not.toContain('crawlproof.com/stats.js')
    const frames = html.match(/<iframe [^>]*>/g) ?? []
    // Three sponsored listings at the top, one line after the third result.
    expect(frames).toHaveLength(4)
    for (const frame of frames) {
      expect(frame).toContain('https://crawlproof.com/api/ads/frame?slot=')
      expect(frame).toContain('format=text_link')
      expect(frame).toContain('sandbox=')
      expect(frame).not.toMatch(/moshpit|network/i)
    }
  })

  it('backfills a search that matches none of our sites with one Featured site, never an ad', async () => {
    const { request } = app()
    const html = await (await request('/search?q=' + encodeURIComponent('zzqx unrelated words'))).text()
    expect(html.match(/class="promo featured"/g)?.length).toBe(1)
    expect(html.indexOf('class="ad-unit"')).toBeLessThan(html.indexOf('class="promo featured"'))
  })
})

describe('bug fixes (sweep 2026-10-17)', () => {
  it('lets the search form follow a bang to another site', async () => {
    const { request } = app()
    expect((await request('/')).headers.get('content-security-policy')).toContain("form-action 'self' https:")
  })

  it('says a free name under a claimed ending is free, on the page and in the CLI', async () => {
    const { request } = app()
    const html = await (await request('/search?q=free.eggs')).text()
    expect(html).toContain('Not registered yet')
    expect(html).not.toContain('Registered on the Moshpit network')
    const lines: string[] = []
    const client = new PitClient('https://pit.world', ((url: any) => request(new URL(String(url)).pathname + new URL(String(url)).search)) as typeof fetch)
    await main(['resolve', 'free.eggs'], { log: (t) => lines.push(t), error: (t) => lines.push(t) }, client)
    expect(lines.join('')).toContain('is not registered')
  })

  it('never cuts a query inside an emoji (was a 500)', async () => {
    const { request } = app()
    const res = await request('/search?q=' + 'a'.repeat(511) + encodeURIComponent('🤘'))
    expect(res.status).toBe(200)
  })

  it("answers a cache hit with the caller's own words, and does not say it was cached", async () => {
    const { request } = app()
    await request('/api/search?q=' + encodeURIComponent('Secret Phrase'))
    const second = await (await request('/api/search?q=' + encodeURIComponent('secret PHRASE'), '198.51.100.20')).json()
    expect(second.query).toBe('secret PHRASE')
    expect(second).not.toHaveProperty('cached')
  })

  it('serves robots.txt as text, unknown API paths as JSON, and clamps n', async () => {
    const { request } = app()
    expect((await request('/robots.txt')).headers.get('content-type')).toContain('text/plain')
    const missing = await request('/api/nope')
    expect(missing.status).toBe(404)
    expect(await missing.json()).toEqual({ error: 'not found' })
    expect((await (await request('/api/search?q=x&n=0')).json()).results.length).toBeGreaterThan(0)
  })

  it('keeps -n on a bare-words search', async () => {
    let asked = ''
    const client = { search: async (_q: string, n: number) => ((asked = String(n)), { query: _q, provider: 'serper', results: [], moshpit: null }) } as unknown as PitClient
    await main(['hello', 'world', '-n', '2'], { log: () => {}, error: () => {} }, client)
    expect(asked).toBe('2')
  })
})

describe('the web app', () => {
  it('serves the home page with live network numbers, and no cookie', async () => {
    const { request } = app()
    const res = await request('/')
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(html).toContain('17,609')
    expect(html).toContain('.eggs')
    expect(html).toContain('.stations')
    expect(res.headers.get('set-cookie')).toBeNull()
    expect(res.headers.get('referrer-policy')).toBe('no-referrer')
    expect(res.headers.get('content-security-policy')).toContain("script-src 'self'")
  })

  it('renders results escaped, without the javascript: link, plus the Moshpit card', async () => {
    const { request } = app()
    const html = await (await request('/search?q=chovy.hacker')).text()
    expect(html).toContain('Moshpit &lt;b&gt;network&lt;/b&gt;')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('dev.profullstack.com')
    expect(html).toContain('rel="noreferrer noopener"')
    expect(html).toContain('<meta name="robots" content="noindex">')
  })

  it('redirects bangs without touching a provider', async () => {
    const { request, calls } = app()
    const res = await request('/search?q=' + encodeURIComponent('!w moshing'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://en.wikipedia.org/w/index.php?search=moshing')
    expect(calls).toHaveLength(0)
  })

  it('sends a w3bs:// URI to the w3bs.org resolver instead of searching it', async () => {
    const { request, calls } = app()
    const res = await request('/search?q=' + encodeURIComponent('w3bs://chovy.hacker'))
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://w3bs.org/browse?q=w3bs%3A%2F%2Fchovy.hacker')
    expect(calls).toHaveLength(0)
  })

  it('rate limits per visitor, and answers 429 with Retry-After', async () => {
    const { request } = app({ limiter: new RateLimiter(2, 0) })
    expect((await request('/api/search?q=a')).status).toBe(200)
    expect((await request('/api/search?q=b')).status).toBe(200)
    const third = await request('/api/search?q=c')
    expect(third.status).toBe(429)
    expect(third.headers.get('retry-after')).toBe('30')
    expect((await request('/api/search?q=d', '198.51.100.9')).status).toBe(200)
  })

  it('serves the JSON API, OpenSearch and suggestions', async () => {
    const { request } = app()
    const api = await (await request('/api/search?q=moshpit&n=5')).json()
    // "moshpit" is one of pit.world's own ring keywords, so pit.world leads, featured.
    expect(api).toMatchObject({ query: 'moshpit', provider: 'serper+linkup', results: [{ url: 'https://pit.world/', featured: true }, { url: 'https://moshcode.sh/' }, { url: 'https://linkup.example/' }] })
    expect(await (await request('/api/resolve?name=chovy.hacker')).json()).toMatchObject({ registered: true, target: 'dev.profullstack.com' })
    expect((await request('/api/resolve?name=not a name')).status).toBe(400)
    expect(await (await request('/opensearch.xml')).text()).toContain('https://pit.world/search?q={searchTerms}')
    expect(await (await request('/suggest?q=rust%20!g')).json()).toEqual(['rust !g', ['rust !g', 'rust !gh']])
  })

  it('degrades to a friendly page when every provider is down', async () => {
    const { request } = app({ keys: {} })
    const res = await request('/search?q=anything')
    expect(res.status).toBe(503)
    expect(await res.text()).toContain('unavailable for a moment')
  })

  it('is an installable PWA whose worker never stores a search', async () => {
    const { request } = app()
    const home = await (await request('/')).text()
    expect(home).toContain('<link rel="manifest" href="/manifest.webmanifest">')
    const manifest = await request('/manifest.webmanifest')
    expect(manifest.headers.get('content-type')).toBe('application/manifest+json')
    const json = await manifest.json()
    expect(json).toMatchObject({ start_url: '/', display: 'standalone', share_target: { action: '/search', params: { text: 'q' } } })
    for (const icon of json.icons) expect((await request(icon.src)).status).toBe(200)
    const sw = await request('/sw.js')
    expect(sw.headers.get('cache-control')).toBe('no-cache')
    const code = await sw.text()
    expect(code).not.toContain("'/search'")
    expect(code).not.toContain('/api/')
    expect(await (await request('/offline')).text()).toContain("You're offline")
  })

  it('links CSS and JS by content hash, so a deploy is never hidden behind a cache', async () => {
    const { request } = app()
    const home = await (await request('/')).text()
    const css = home.match(/href="(\/style\.css\?v=[0-9a-f]{10})"/)?.[1]
    const js = home.match(/src="(\/app\.js\?v=[0-9a-f]{10})"/)?.[1]
    expect(css).toBeDefined()
    expect(js).toBeDefined()
    const sheet = await request(css!)
    expect(sheet.headers.get('content-type')).toBe('text/css; charset=utf-8')
    expect(await sheet.text()).toContain('.newsletter')
    expect((await request(js!)).status).toBe(200)
    expect(await (await request('/sw.js')).text()).not.toContain("'pit-shell-v1'")
  })

  it('explains every way onto the Moshpit network, linked from the home page', async () => {
    const { request } = app()
    expect(await (await request('/')).text()).toContain('href="/connect"')
    const html = await (await request('/connect')).text()
    for (const id of ['moshcode', 'tron', 'browser', 'apple', 'windows', 'android', 'ca', 'check', 'undo']) expect(html).toContain(`id="${id}"`)
    expect(html).toContain('https://dns.moshcode.sh/dns-query')
    expect(html).toContain(MOSHPIT_ROOT_SHA256)
    expect(await (await request('/sitemaps/pages.xml')).text()).toContain('https://pit.world/connect')
  })

  it('serves the Moshpit root it documents, and an Apple profile carrying it', async () => {
    const { request } = app()
    const pem = await (await request('/moshpit-root-ca.crt')).text()
    const cert = new X509Certificate(pem)
    expect(cert.fingerprint256).toBe(MOSHPIT_ROOT_SHA256)
    expect(cert.subject).toContain('CN=Moshpit Root CA')
    const profile = await request('/moshpit.mobileconfig')
    expect(profile.headers.get('content-type')).toBe('application/x-apple-aspen-config')
    const xml = await profile.text()
    expect(xml).toContain('<string>https://dns.moshcode.sh/dns-query</string>')
    const der = pem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '')
    expect(xml).toContain(`<data>${der}</data>`)
  })

  it('escapes everything it echoes', () => {
    expect(esc('<script>"\'&')).toBe('&lt;script&gt;&quot;&#39;&amp;')
  })
})

describe('categories: images, videos, music, live', () => {
  it('shows the tabs on every results page and keeps the tab on a new search', async () => {
    const { request } = app()
    const web = await (await request('/search?q=cats')).text()
    expect(web).toContain('<nav class="tabs"')
    expect(web).toContain('href="/search?q=cats&t=images"')
    const images = await (await request('/search?q=cats&t=images')).text()
    expect(images).toContain('<a href="/search?q=cats&t=images" aria-current="page">Images</a>')
    expect(images).toContain('<input type="hidden" name="t" value="images">')
  })

  it('shows images with thumbnails loaded through pit.world, never straight from Google', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=images')).text()
    expect(calls.some((c) => c.url === 'https://google.serper.dev/images')).toBe(true)
    expect(html).toContain('src="/img?u=https%3A%2F%2Fencrypted-tbn0.gstatic.com%2Fimages%3Fq%3Dtbn%3Aabc"')
    // A thumbnail host outside the allowlist gets no <img> at all.
    expect(html).not.toContain('tracker.example/pixel')
    // Nothing loads from another origin, except the footer's built.indie and pwamart icons (OpenIcon SVGs on
    // logicsrc.com, ours), and the one sandboxed crawlproof ad frame, which is told only that it is on pit.world.
    expect(html).not.toMatch(/src="https:\/\/(?!built\.indie\.pit\.world\/|pwamart\.com\/|logicsrc\.com\/openicon\/|profullstack\.com\/assets\/logo\.svg|crawlproof\.com\/api\/ads\/frame\?)/)
  })

  it('puts PairUX first, then nixamp, above live results', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=live')).text()
    expect(calls.find((c) => c.url === 'https://google.serper.dev/videos')?.body).toContain('cats live stream')
    const pairux = html.indexOf('pairux.com/l/abc123')
    const nixamp = html.indexOf('server1.chovy.nixamp.com')
    const web = html.indexOf('youtube.com/watch')
    expect(pairux).toBeGreaterThan(0)
    expect(pairux).toBeLessThan(nixamp)
    expect(nixamp).toBeLessThan(web)
    expect(html).toContain('https://pairux.com/@chovy')
  })

  it('keeps room for nixamp however many PairUX channels there are', () => {
    const channels = Array.from({ length: 60 }, (_, i) => ({ source: 'pairux' as const, title: `Channel ${i}`, url: `https://pairux.com/@c${i}`, line: '', live: false }))
    const stream = { source: 'nixamp' as const, title: 'server1', url: 'https://server1.chovy.nixamp.com:4321/view/k', line: '5,719 on demand', live: false }
    const live = pick([...channels, stream], 'coding', 'live')
    expect(live.at(-1)).toEqual(stream)
    expect(live[0]!.source).toBe('pairux')
    expect(pick([...channels, stream], 'coding', 'videos')).toEqual([stream])
  })

  it('keeps music to music sites and to nixamp', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=music')).text()
    expect(calls.find((c) => c.url === 'https://google.serper.dev/search')?.body).toContain('site:bandcamp.com')
    expect(html).toContain('Listen on nixamp')
    expect(html).not.toContain('pairux.com/l/abc123')
  })

  it('serves the same through the API', async () => {
    const { request } = app()
    const json: any = await (await request('/api/search?q=cats&t=videos')).json()
    expect(json.type).toBe('videos')
    expect(json.results[0]).toMatchObject({ url: 'https://www.youtube.com/watch?v=x', duration: '3:01' })
    expect(json.promoted[0].url).toContain('pairux.com')
  })

  it('proxies only allowlisted thumbnail hosts', async () => {
    const { request } = app()
    const ok = await request(`/img?u=${encodeURIComponent('https://i.ytimg.com/vi/x/hq.jpg')}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/jpeg')
    for (const bad of ['https://tracker.example/x.png', 'http://i.ytimg.com/vi/x.jpg', 'https://127.0.0.1/x', 'https://i.ytimg.com:8443/x', 'nope']) {
      expect((await request(`/img?u=${encodeURIComponent(bad)}`)).status).toBe(400)
    }
  })

  it('treats an unknown tab as All', async () => {
    const { request } = app()
    const html = await (await request('/search?q=cats&t=evil')).text()
    expect(html).toContain('aria-current="page">All</a>')
  })
})

describe('categories: shopping, news, books, podcasts, blogs, places, scholar', () => {
  /** Nothing on the page loads from another origin but the footer icons and the one sandboxed ad frame. */
  const noCrossOrigin = (html: string) =>
    expect(html).not.toMatch(/src="https:\/\/(?!built\.indie\.pit\.world\/|pwamart\.com\/|logicsrc\.com\/openicon\/|profullstack\.com\/assets\/logo\.svg|crawlproof\.com\/api\/ads\/frame\?)/)
  /** Which outside hosts a search reached, and that none of them heard about the visitor. */
  const outside = (calls: Array<{ url: string; headers: Record<string, string> }>) => {
    for (const call of calls) {
      expect(call.headers['x-forwarded-for']).toBeUndefined()
      expect(JSON.stringify(call.headers)).not.toContain('203.0.113.7')
    }
    return calls.map((c) => new URL(c.url).hostname)
  }

  it('lists every tab, in order, after the old ones', async () => {
    const { request } = app()
    const html = await (await request('/search?q=cats')).text()
    const nav = html.match(/<nav class="tabs"[\s\S]*?<\/nav>/)![0]
    const labels = [...nav.matchAll(/>([A-Za-z]+)<\/a>/g)].map((m) => m[1])
    expect(labels).toEqual(['All', 'Groups', 'Games', 'Images', 'Videos', 'Music', 'Live', 'Shopping', 'News', 'Books', 'Podcasts', 'Blogs', 'Places', 'Scholar', 'MCPs', 'Social', 'Settings'])
    for (const t of ['shopping', 'news', 'books', 'podcasts', 'blogs', 'places', 'scholar']) expect(nav).toContain(`href="/search?q=cats&t=${t}"`)
  })

  it('shows products from Google Shopping with prices, pictures through /img only', async () => {
    const { request, calls } = app()
    const res = await request('/search?q=cats&t=shopping')
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(calls.find((c) => c.url === 'https://google.serper.dev/shopping')?.body).toContain('"q":"cats"')
    expect(html).toContain('<a href="/search?q=cats&t=shopping" aria-current="page">Shopping</a>')
    expect(html).toContain('$29.99')
    expect(html).toContain('★ 4.6 (1,234)')
    expect(html).toContain('src="/img?u=https%3A%2F%2Fencrypted-tbn1.gstatic.com%2Fshopping%3Fq%3Dtbn%3Abed"')
    expect(html).not.toContain('tracker.example/pixel')
    noCrossOrigin(html)
  })

  it('shows news from Google, and from rssamplifier newsrooms when Google fails', async () => {
    const google = app()
    const html = await (await google.request('/search?q=cats&t=news')).text()
    expect(html).toContain('https://news.example/cats')
    expect(html).toContain('Cat Times')
    expect(html).toContain('News from the Google index')
    noCrossOrigin(html)
    const fallback = app({ serperFails: true })
    const res = await fallback.request('/search?q=cats&t=news')
    const backup = await res.text()
    expect(res.status).toBe(200)
    expect(fallback.calls.some((c) => c.url.startsWith('https://rssamplifier.com/api/search?') && c.url.includes('kind=news'))).toBe(true)
    expect(backup).toContain('Cat news from a newsroom')
    expect(backup).toContain('News from the RSS Amplifier directory')
    // No Google key at all: News still works, from our own directory.
    const nokey = app({ keys: { linkup: 'LINKUP-KEY' } })
    expect(await (await nokey.request('/search?q=cats&t=news')).text()).toContain('Cat news from a newsroom')
  })

  it('shows books from Open Library, with covers through /img', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=books')).text()
    expect(outside(calls).filter((h) => h === 'openlibrary.org')).toHaveLength(1)
    expect(html).toContain('href="https://openlibrary.org/works/OL50563W"')
    expect(html).toContain('Toni Morrison · 1992 · 35 editions')
    expect(html).toContain('src="/img?u=https%3A%2F%2Fcovers.openlibrary.org%2Fb%2Fid%2F9317239-M.jpg"')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('Covers are loaded through pit.world too')
    noCrossOrigin(html)
  })

  it('follows a cover through its redirects, every hop on the allowlist, and refuses a hop off it', async () => {
    const { request } = app()
    const ok = await request(`/img?u=${encodeURIComponent('https://covers.openlibrary.org/b/id/9317239-M.jpg')}`)
    expect(ok.status).toBe(200)
    expect(ok.headers.get('content-type')).toBe('image/jpeg')
    const evil = await request(`/img?u=${encodeURIComponent('https://archive.org/download/evil')}`)
    expect(evil.status).toBe(502)
  })

  it('shows podcasts from p0dcasters, its picture through /img, never straight from the host', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=podcasts')).text()
    expect(outside(calls)).toContain('p0dcasters.com')
    expect(html).toContain('href="https://p0dcasters.com/podcast/cat-talk"')
    expect(html).toContain('41 episodes · weekly')
    expect(html).not.toContain('src="https://images.podigee-cdn')
    expect(html).toContain(`src="/img?u=${encodeURIComponent('https://images.podigee-cdn.net/cat.jpg')}&amp;s=`)
    expect(html).toContain('Podcasts from the p0dcasters.com directory')
    noCrossOrigin(html)
  })

  it('shows blog posts from rssamplifier, once each, entities decoded once', async () => {
    const { request, calls } = app()
    const html = await (await request('/search?q=cats&t=blogs')).text()
    expect(calls.some((c) => c.url.startsWith('https://rssamplifier.com/api/search?') && c.url.includes('kind=blogs'))).toBe(true)
    expect(html.match(/class="title" href="https:\/\/blog\.example\/blogs\/cats"/g)).toHaveLength(1)
    expect(html).toContain('Cats &amp; me')
    expect(html).not.toContain('&amp;amp;')
    expect(html).toContain('Cats &#39;n&#39; more')
    expect(html).toContain('Blogs on RSS Amplifier')
    expect(html).toContain('href="https://rssamplifier.com/cat-blog"')
    noCrossOrigin(html)
  })

  it('shows places linked to their site or to OpenStreetMap, never Google Maps', async () => {
    const { request } = app()
    const html = await (await request('/search?q=cats&t=places')).text()
    expect(html).toContain('https://www.openstreetmap.org/?mlat=40.1&amp;mlon=-75.2#map=17/40.1/-75.2')
    expect(html).toContain('href="https://catclub.example/"')
    expect(html).toContain('1 Main St, Springfield')
    expect(html).not.toContain('google.com/maps')
  })

  it('shows scholar results with where and when they were published', async () => {
    const { request } = app()
    const html = await (await request('/search?q=cats&t=scholar')).text()
    expect(html).toContain('href="https://journal.example/cats"')
    expect(html).toContain('A Smith - Journal of Cats, 2019 · 2019 · Cited by 120')
  })

  it('asks OpenAlex for scholar results when Google fails', async () => {
    const { request, calls } = app({ serperFails: true })
    const res = await request('/search?q=cats&t=scholar')
    const html = await res.text()
    expect(res.status).toBe(200)
    expect(calls.some((c) => c.url.startsWith('https://api.openalex.org/works?') && c.url.includes('search=cats'))).toBe(true)
    expect(html).toContain('href="https://doi.org/10.1/cats"')
    expect(html).toContain('Ann Lee, Bo Chen - Journal of Cats · 2001 · Cited by 383')
    expect(html).toContain('<p>Cats are studied here.</p>')
    expect(html).toContain('Scholar from OpenAlex')
  })

  it('serves every new tab through the API too', async () => {
    const { request } = app()
    for (const t of ['shopping', 'news', 'books', 'podcasts', 'blogs', 'places', 'scholar']) {
      const res = await request(`/api/search?q=cats&t=${t}`)
      const json: any = await res.json()
      expect(res.status).toBe(200)
      expect(json.type).toBe(t)
      expect(json.results.length).toBeGreaterThan(0)
    }
  })

  it('says Google-only tabs are unavailable without a Google key, and keeps the free ones working', async () => {
    const { request } = app({ keys: { linkup: 'LINKUP-KEY' } })
    for (const t of ['places']) {
      const res = await request(`/search?q=cats&t=${t}`)
      expect(res.status).toBe(503)
      expect(await res.text()).toContain('unavailable for a moment')
    }
    // Shopping reads the open product graph, which needs no key.
    for (const t of ['shopping', 'books', 'podcasts', 'blogs', 'news', 'scholar']) expect((await request(`/search?q=cats&t=${t}`)).status).toBe(200)
  })

  it('offers no PairUX or nixamp strip outside Videos, Music and Live', async () => {
    const { request } = app()
    for (const t of ['shopping', 'news', 'books', 'podcasts', 'blogs', 'places', 'scholar']) {
      expect(await (await request(`/search?q=cats&t=${t}`)).text()).not.toContain('nixamp.com')
    }
  })
})

describe('CLI and TUI', () => {
  const client = () => {
    const { request } = app()
    return new PitClient('https://pit.test', (async (input: any) => request(String(input).replace('https://pit.test', ''))) as typeof fetch)
  }

  it('searches and resolves through the API', async () => {
    const lines: string[] = []
    const out = { log: (t: string) => lines.push(t), error: (t: string) => lines.push(`ERR ${t}`) }
    expect(await main(['search', 'chovy.hacker'], out, client())).toBe(0)
    expect(lines.join('\n')).toContain('◉ Moshpit: chovy.hacker → dev.profullstack.com')
    expect(lines.join('\n')).toContain('https://moshcode.sh/')
    lines.length = 0
    expect(await main(['resolve', 'chovy.hacker', '--json'], out, client())).toBe(0)
    expect(JSON.parse(lines[0]!)).toMatchObject({ registered: true })
    lines.length = 0
    expect(await main(['network'], out, client())).toBe(0)
    expect(lines[0]).toContain('17,609 endings')
  })

  it('handles keys: type, search, move, open, quit', () => {
    const state = initialState()
    for (const ch of 'hi') expect(onKey(state, { name: ch, key: ch, char: ch })).toBeNull()
    expect(state.query).toBe('hi')
    expect(onKey(state, { name: 'enter', key: 'enter' })).toBe('search')
    state.result = { query: 'hi', provider: 'serper', cached: false, moshpit: null, results: [{ url: 'https://a/', title: 'a', description: '', host: 'a' }, { url: 'https://b/', title: 'b', description: '', host: 'b' }] }
    expect(onKey(state, { name: 'down', key: 'down' })).toBeNull()
    expect(state.typing).toBe(false)
    onKey(state, { name: 'down', key: 'down' })
    expect(state.selected).toBe(1)
    expect(onKey(state, { name: 'enter', key: 'enter' })).toBe('open')
    expect(onKey(state, { name: 'q', key: 'q', char: 'q' })).toBe('quit')
    expect(onKey(state, { name: 'c', key: 'ctrl+c' })).toBe('quit')
  })
})

describe('Google + Bing', () => {
  const serper = { organic: [{ title: 'Both', link: 'https://both.example/', snippet: 'g' }, { title: 'Google only', link: 'https://g.example/', snippet: 'g' }] }
  const bing = {
    status_code: 20000,
    tasks: [{ status_code: 20000, result: [{ items: [
      { type: 'organic', title: 'Bing only', url: 'https://b.example/', description: 'b' },
      { type: 'organic', title: 'Both', url: 'https://www.both.example', description: 'a longer snippet from bing' },
      { type: 'paid', title: 'Ad', url: 'https://ad.example/' },
    ] }] }],
  }
  const fake = (options: { bingDelay?: number; bingFails?: boolean } = {}) =>
    (async (input: any, init: any = {}) => {
      const url = String(input)
      if (url.startsWith('https://google.serper.dev')) return Response.json(serper)
      if (url.startsWith('https://api.dataforseo.com')) {
        expect(new Headers(init.headers).get('authorization')).toBe(`Basic ${Buffer.from('login:pw').toString('base64')}`)
        if (options.bingDelay) await new Promise((r) => setTimeout(r, options.bingDelay))
        return options.bingFails ? Response.json({ status_code: 40100, tasks: [{ status_code: 40100 }] }) : Response.json(bing)
      }
      return Response.json({ results: [{ name: 'L', url: 'https://linkup.example/' }] })
    }) as typeof fetch

  it('parses DataForSEO organic results only', () => {
    expect(parseDataForSeo(bing).map((h) => h.url)).toEqual(['https://b.example/', 'https://www.both.example'])
  })

  it('merges both engines, puts agreement first, and tags the source', async () => {
    const result = await search('q', { serper: 'K', bing: 'login:pw' }, { fetch: fake() })
    expect(result.provider).toBe('serper+bing')
    expect(result.hits[0]).toMatchObject({ title: 'Both', sources: ['serper', 'bing'], description: 'a longer snippet from bing' })
    expect(result.hits.map((h) => h.title).sort()).toEqual(['Bing only', 'Both', 'Google only'])
  })

  it('serves Google alone when Bing fails, and does not cache the partial page', async () => {
    const cache = new Cache()
    const result = await search('q', { serper: 'K', bing: 'login:pw' }, { fetch: fake({ bingFails: true }), cache })
    expect(result.provider).toBe('serper')
    expect(result.failures[0]).toMatchObject({ provider: 'bing' })
    expect(cache.get('10:q')).toBeNull()
  })

  it('does not wait long for a slow Bing', async () => {
    const started = Date.now()
    const result = await search('q', { serper: 'K', bing: 'login:pw' }, { fetch: fake({ bingDelay: 6_000 }) })
    expect(result.provider).toBe('serper')
    expect(Date.now() - started).toBeLessThan(4_000)
  }, 10_000)

  it('dedupes across www and trailing slashes', () => {
    const merged = mergeResults(
      [
        { provider: 'serper', hits: [{ url: 'https://www.a.example/x/', title: 'A', description: '', host: 'a.example' }] },
        { provider: 'bing', hits: [{ url: 'https://a.example/x', title: 'A', description: 'more', host: 'a.example' }] },
      ],
      10,
    )
    expect(merged).toHaveLength(1)
    expect(merged[0]!.sources).toEqual(['serper', 'bing'])
  })
})

describe('/build', () => {
  it('hands the idea to chovy.com on the Starter plan, credited to pit.world, linked from home', async () => {
    const { request } = app()
    // Variant A (the page as it was): Start building goes through /build/go, which hands off to chovy.com.
    const html = await (await request('/build?variant=a')).text()
    expect(html).toContain('action="/build/go"')
    expect(html).toContain('<b>$9</b>')
    expect(html).toContain('<b>$2 a month</b>')
    expect(html).not.toContain('$49')
    // The yearly plan: $20, the build free, flagged most popular with the saving against $9 + 11 x $2.
    expect(html).toContain('<b>$20</b>')
    expect(html).toContain('<span class="badge badge-popular">Most popular</span>')
    expect(html).toContain('<span class="badge badge-save">Save 35%</span>')
    expect(html).toContain('<s>$31</s> on the monthly plan')
    expect(html).toContain('<b>The build is free</b>')
    const home = await (await request('/')).text()
    expect(home).toContain('href="/build"')
    expect(home).toContain('Build an app: $9 + $2/mo, or $20 a year with the build free')
    expect(await (await request('/sitemaps/pages.xml')).text()).toContain('https://pit.world/build')
    expect(html).toContain('We build it. We host it.')
    expect(html).toContain('$9 to build, including the first 30 days, then $2 a month to keep it online. Or pay $20 for a year up front and the build is free.')
    expect(html).toContain('<title>We build it. We host it. $9 + $2/mo, or $20 a year · pit.world</title>')
    expect(html).not.toContain('action="/build/invoice"')
    expect(html).toContain('id="specs"')
    expect(html).toContain('Up to 1 GB of RAM')
    expect(html).toContain('5 GB of traffic a month')
    expect(html).toContain('16 vCPU, 31 GiB of RAM')
    expect(html).not.toContain('The code and the domain are yours')
    expect(html).toContain('Your own Linux user on the shared Profullstack dev server')
    expect(html).toContain('private VPS or a dedicated server with full root access')
  })

  it('bills by pay.agent invoice: monthly $9 now + $2 from day 31, or yearly $20 once a year; the builder hears, the buyer lands on the invoice', async () => {
    const sent: any[] = []
    const mails: any[] = []
    const payAgent = (async (url: string | URL, init: RequestInit = {}) => {
      expect(String(url)).toBe('https://pa.test/api/v1/invoices')
      expect(new Headers(init.headers).get('authorization')).toBe('Bearer pa_test')
      const body = JSON.parse(String(init.body))
      sent.push(body)
      const id = `inv-${sent.length}`
      return new Response(JSON.stringify({ id, number: `INV-00${sent.length}`, url: `https://pa.test/i/${id}` }), { status: 201 })
    }) as typeof fetch
    const instance = createApp({
      keys: {},
      buildInvoicing: { payAgentUrl: 'https://pa.test/', key: 'pa_test', fetch: payAgent, notifyTo: 'builder@example.com', mailer: async (m) => void mails.push(m), guard: { minAgeMs: 0 } },
    })
    // A person renders /build first, so every post carries the form guard's token from that page.
    const token = async () => /name="fg_token" value="([^"]+)"/.exec(await (await instance.request('/build?variant=a', {}, { ip: '203.0.113.9' })).text())![1]!
    const raw = (form: Record<string, string>, ip = '203.0.113.9') =>
      instance.request('/build/invoice', { method: 'POST', body: new URLSearchParams(form).toString(), headers: { 'content-type': 'application/x-www-form-urlencoded' } }, { ip })
    const post = async (form: Record<string, string>, ip = '203.0.113.9') => raw({ fg_token: await token(), ...form }, ip)

    const page = await instance.request('/build?variant=a', {}, { ip: '203.0.113.9' })
    expect(page.headers.get('cache-control')).toBe('no-store')
    const html = await page.text()
    expect(html).toContain('action="/build/invoice"')
    expect(html).toContain('<div aria-hidden="true" class="hp"><label>Website<input type="text" name="website"')
    // The plan picker: yearly first and picked by default.
    expect(html).toContain('<input type="radio" name="plan" value="yearly" checked>')
    expect(html).toContain('<input type="radio" name="plan" value="monthly">')

    // The INV-043/044 case: a bot that POSTs without ever rendering the page has no token. No invoice, no email.
    const direct = await raw({ idea: 'A booking page for my barbershop with reminders', email: 'bot@example.com', name: 'Bot' }, '203.0.113.20')
    expect(direct.status).toBe(302)
    expect(direct.headers.get('location')).toBe('/build')
    const forged = await raw({ fg_token: 'x.y.z', idea: 'A booking page for my barbershop with reminders', email: 'bot@example.com' }, '203.0.113.21')
    expect(forged.headers.get('location')).toBe('/build')
    expect(sent).toHaveLength(0)
    expect(mails).toHaveLength(0)
    const bad = await post({ idea: 'A booking page for my shop', email: 'nope' })
    expect(bad.status).toBe(400)
    expect(await bad.text()).toContain('A booking page for my shop')
    expect(sent).toHaveLength(0)

    const bot = await post({ idea: "Hello, I'm interested in scheduling a brief consultation", email: 'x+y@example.com', name: 'Anna', website: 'https://spam.example' })
    expect(bot.status).toBe(302)
    expect(bot.headers.get('location')).toBe('/build')
    expect(sent).toHaveLength(0)
    expect(mails).toHaveLength(0)

    // Stock contact-form spam (2026-10-28): no honeypot hit, but no app either, so no invoice and no email.
    const spam = await post({ idea: 'Hello, I have a few questions about pricing, availability, and the general process of working with you. Please let me know what details you need from me to proceed. Thanks!', email: 'someone+abc@gmail.com', name: 'Samuel' }, '203.0.113.10')
    expect(spam.status).toBe(302)
    expect(spam.headers.get('location')).toBe('/build')
    expect(sent).toHaveLength(0)
    expect(mails).toHaveLength(0)
    const seo = await post({ idea: 'We offer guest post and backlinks packages for your site', email: 'a@b.example', name: 'S' }, '203.0.113.11')
    expect(seo.headers.get('location')).toBe('/build')
    expect(sent).toHaveLength(0)

    // Monthly, and what a page cached from before the plans sends (no plan field): $9 now, $2 monthly from day 31.
    const ok = await post({ idea: 'A booking page for my barbershop\nwith reminders', email: 'Pat@Example.com', name: 'Pat' })
    expect(ok.status).toBe(302)
    expect(ok.headers.get('location')).toBe('https://pa.test/i/inv-1')
    expect(sent[0]).toMatchObject({ to_email: 'pat@example.com', to_name: 'Pat', amount_usd: 9, description: 'App build, including the first 30 days online: A booking page for my barbershop' })
    expect(sent[0].recurrence).toBeUndefined()
    expect(sent[1]).toMatchObject({ amount_usd: 2, recurrence: 'monthly' })
    expect(new Date(sent[1].due_date).getTime() - new Date(sent[0].due_date).getTime()).toBe(30 * 86_400_000)
    expect(mails[0]).toMatchObject({ to: 'builder@example.com', replyTo: 'pat@example.com' })
    expect(mails[0].text).toContain('https://pa.test/i/inv-2')
    expect(mails[0].text).toContain('Plan: monthly')

    // Yearly: one $20 invoice due now that CoinPay repeats every year; the build is free.
    const yearly = await post({ idea: 'A directory of local bakeries with opening hours', email: 'sam@example.com', name: 'Sam', plan: 'yearly' }, '203.0.113.30')
    expect(yearly.status).toBe(302)
    expect(yearly.headers.get('location')).toBe('https://pa.test/i/inv-3')
    expect(sent).toHaveLength(3)
    expect(sent[2]).toMatchObject({ to_email: 'sam@example.com', amount_usd: 20, recurrence: 'yearly', description: 'App build (free with the year) and the first year online, then $20 a year: A directory of local bakeries with opening hours' })
    expect(sent[2].due_date).toBe(sent[0].due_date)
    expect(mails[1].text).toContain('Plan: yearly, $20 a year, build free.')
    expect(mails[1].subject).toContain('(yearly)')
  })
})

describe('the Moshpit ring', () => {
  it('walks the ring both ways, wrapping round, and never picks the current site at random', () => {
    expect(neighbors('seo.rank').prev.name).toBe('pit.world')
    expect(neighbors('seo.rank').next.name).toBe('family.ancestry')
    expect(neighbors('family.ancestry').next.name).toBe('pay.agent')
    expect(neighbors('pay.agent').next.name).toBe('built.indie')
    expect(neighbors('built.indie').next.name).toBe('deadman.switch')
    expect(neighbors('deadman.switch').next.name).toBe('watch.wallet')
    expect(neighbors('watch.wallet').next.name).toBe('resident.alerts')
    expect(neighbors('resident.alerts').next.name).toBe('search.peptides')
    expect(neighbors('search.peptides').next.name).toBe('auto.hacker')
    expect(neighbors('auto.hacker').next.name).toBe('ad.network.pit.world')
    expect(neighbors('ad.network.pit.world').next.name).toBe('group.call.pit.world')
    expect(neighbors('group.call.pit.world').next.name).toBe('offtherecord.podcast')
    expect(neighbors('offtherecord.podcast').next.name).toBe('live.streaming')
    expect(neighbors('live.streaming').next.name).toBe('pics.collage')
    expect(neighbors('pics.collage').next.name).toBe('my.ip')
    expect(neighbors('my.ip').next.name).toBe('auctions.pit.world')
    expect(neighbors('auctions.pit.world').next.name).toBe('mums.flower')
    expect(neighbors('mums.flower').next.name).toBe('board.saas')
    expect(neighbors('board.saas').next.name).toBe('influencer.marketing.pit.world')
    expect(neighbors('influencer.marketing.pit.world').next.name).toBe('security.agent')
    expect(neighbors('security.agent').next.name).toBe('dbml.db')
    expect(neighbors('dbml.db').next.name).toBe('dev.agents')
    expect(neighbors('dev.agents').next.name).toBe('sk33p.pwa.pit.world')
    expect(neighbors('sk33p.pwa.pit.world').next.name).toBe('gov.procurement')
    expect(neighbors('gov.procurement').next.name).toBe('holi.days')
    expect(neighbors('holi.days').next.name).toBe('web.critic')
    expect(neighbors('web.critic').next.name).toBe('ghost.writer')
    expect(neighbors('ghost.writer').next.name).toBe('feature.agent')
    expect(neighbors('feature.agent').next.name).toBe('property.pit.world')
    expect(neighbors('property.pit.world').next.name).toBe('reddttytui.pwa.pit.world')
    expect(neighbors('reddttytui.pwa.pit.world').next.name).toBe('hqvm.pwa.pit.world')
    expect(neighbors('hqvm.pwa.pit.world').next.name).toBe('hqdesign.pwa.pit.world')
    expect(neighbors('hqdesign.pwa.pit.world').next.name).toBe('wardrobe.pit.world')
    expect(neighbors('wardrobe.pit.world').next.name).toBe('msg2reminder.pit.world')
    expect(neighbors('msg2reminder.pit.world').next.name).toBe('signleaf.pwa.pit.world')
    expect(neighbors('signleaf.pwa.pit.world').next.name).toBe('pit.world')
    expect(neighbors('pit.world').prev.name).toBe('signleaf.pwa.pit.world')
    expect(neighbors('WWW.SEO.RANK.').next.name).toBe('family.ancestry')
    for (const r of [0, 0.5, 0.99]) expect(randomSite('seo.rank', () => r).name).not.toBe('seo.rank')
  })

  it('links a Moshpit name through pit.world unless the visitor is on Moshpit DNS', () => {
    const seo = RING.find((s) => s.name === 'seo.rank')!
    expect(siteHref(seo, false)).toBe('https://seo.rank.pit.world/')
    expect(siteHref(seo, true)).toBe('https://seo.rank/')
    expect(siteHref(RING.find((s) => s.name === 'pit.world')!, false)).toBe('https://pit.world/')
  })

  it('puts the bar on every page, with pit.world marked current', async () => {
    const { request } = app()
    for (const path of ['/', '/about', '/ring']) {
      const html = await (await request(path)).text()
      expect(html).toContain('<nav class="ring-bar"')
      expect(html).toContain('<a href="https://pit.world/" aria-current="page"')
      expect(html).toContain('href="https://seo.rank.pit.world/"')
      // Only the current site between the arrows: the rest of the ring is on /ring.
      expect(html).toMatch(/<span class="ring-sites"><a href="https:\/\/pit.world\/" aria-current="page"[^>]*>pit.world<\/a><\/span>/)
      expect(html).not.toContain('more</a>')
      expect(html).toContain('<a class="ring-start" href="https://pit.world/start">Start building here…</a>')
    }
  })

  it('serves /start: claim, build, deploy to a $5 Moshpit server paid via pay.agent or CoinPay', async () => {
    const { request } = app()
    const res = await request('/start')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('$5')
    expect(html).toContain('one hosting account on a shared, managed Linux server, not a dedicated VPS')
    expect(html).toContain('A separate Unix account with SSH public-key login')
    expect(html).toContain('no root or sudo access')
    expect(html).toContain('6 vCPU, 19 GiB of RAM and a 193 GB system disk')
    expect(html).toContain('not unlimited disk or traffic')
    expect(html).toContain('An always-on app process, database, mail server or system service is not included')
    expect(html).toContain('Moshpit-specific prohibited uses')
    expect(html).toContain('https://profullstack.com/teams')
    expect(html).toContain('https://github.com/moshcoder/pit.world')
    expect(html).toContain('https://pay.agent/profullstack?amount=5&amp;note=')
    expect(html).toContain('href="https://coinpayportal.com"')
    expect(html).toContain('curl -fsSL https://moshcoding.com/install.sh | sh')
    expect(html).toContain('moshcode deploy shop.yourname --user yourname')
  })

  it('serves the clearnet footer to every ICANN host and the pit.world footer to pit.world and Moshpit names', async () => {
    const { request } = app()
    // Every ICANN host, fleet property or not, gets "<site> is part of the Profullstack network" and no pit.world wording.
    for (const host of ['hqterm.sh', 'queue.vienna.profullstack.com', 'profullstack.com', 'docs.pairux.com', 'example.org']) {
      const res = await request(`/snippets/footer.html?site=${encodeURIComponent(host)}`)
      expect(res.status).toBe(200)
      const clear = await res.text()
      expect(clear).toContain(`<b>${host}</b> is part of the Profullstack network`)
      expect(clear).toContain('data-net-footer')
      expect(clear).toContain('data-pit-footer')
      expect(clear).not.toMatch(/pit\.world|moshpit|moshcode/i)
      expect(clear).not.toContain('<script')
    }
    const https = await (await request('/snippets/footer.html?site=https%3A%2F%2Fhqterm.sh%2F')).text()
    expect(https).toContain('<b>hqterm.sh</b> is part of the Profullstack network')
    // pit.world and its fleet *.pit.world hosts get the pit.world footer, never the clearnet one.
    const res = await request('/snippets/footer.html?site=pit.world')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const pit = await res.text()
    expect(pit).toContain('is part of the pit.world network')
    expect(pit).not.toContain('data-net-footer')
    for (const host of ['ad.network.pit.world', 'family.ancestry.pit.world', 'radio.pit.world']) {
      const body = await (await request(`/snippets/footer.html?site=${host}`)).text()
      expect(body).toContain('data-pit-footer')
      expect(body).toMatch(/is a Moshpit name on pit\.world|is part of the pit\.world network/)
      expect(body).not.toContain('Profullstack network')
    }
    // A Moshpit name, by itself or by its pit.world host, gets the how-to.
    for (const site of ['foo.bar.pit.world', 'https://www.Foo.Bar.pit.world/t/x', 'family.ancestry']) {
      const moshpit = await (await request(`/snippets/footer.html?site=${encodeURIComponent(site)}`)).text()
      expect(moshpit).toMatch(/<b>(foo\.bar|family\.ancestry)<\/b> is a Moshpit name/)
      expect(moshpit).toContain('How do I use this?')
      expect(moshpit).not.toContain('Profullstack network')
    }
    expect((await request('/snippets/footer.html?site=%3Cx%3E')).status).toBe(400)
    expect((await request('/snippets/footer.html')).status).toBe(400)
    expect((await request('/snippets/footer.tmpl?site=a.b.pit.world')).status).toBe(200)
  })

  it('serves /api/ring with direct and gateway URLs, and redirects /ring/next|prev|random', async () => {
    const { request } = app()
    const res = await request('/api/ring')
    expect(res.headers.get('access-control-allow-origin')).toBe('*')
    const body = (await res.json()) as { sites: Array<{ name: string; url: string; proxyUrl: string }> }
    expect(body.sites.find((s) => s.name === 'seo.rank')).toMatchObject({ url: 'https://seo.rank/', proxyUrl: 'https://seo.rank.pit.world/' })
    expect((await request('/ring/next?from=pit.world')).headers.get('location')).toBe('https://seo.rank.pit.world/')
    expect((await request('/ring/next?from=pit.world&direct=1')).headers.get('location')).toBe('https://seo.rank/')
    expect((await request('/ring/prev?from=seo.rank')).headers.get('location')).toBe('https://pit.world/')
    expect((await request('/ring/random?from=seo.rank')).status).toBe(302)
    expect((await request('/ring/sideways')).status).toBe(404)
  })
})

describe('the Moshpit name card leads with a link that opens anywhere', () => {
  it('a served name links through <name>.pit.world, with the bare name for Moshpit DNS', async () => {
    const { resultsPage } = await import('../src/html.ts')
    const page = resultsPage({ query: 'family.tree', result: null, error: null, resolution: { name: 'family.tree', registered: true, nameRegistered: true, target: 'dev2.profullstack.com', mode: 'clearnet', page: 'https://pit.moshcode.sh/n/family.tree' } })
    expect(page).toContain('<h2><a href="https://family.tree.pit.world/"')
    expect(page).toContain('class="btn" href="https://family.tree.pit.world/" rel="noreferrer noopener">Open family.tree</a>')
    expect(page).toContain('href="https://family.tree/" rel="noreferrer noopener">On Moshpit DNS</a>')
    const unclaimed = resultsPage({ query: 'nobody.tree', result: null, error: null, resolution: { name: 'nobody.tree', registered: true, nameRegistered: false, target: null, mode: null, page: 'https://pit.moshcode.sh/n/nobody.tree' } })
    expect(unclaimed).not.toContain('nobody.tree.pit.world')
    expect(unclaimed).toContain('>Claim it</a>')
  })
})

describe('the Profullstack footer', () => {
  it('links its own template CSS, which hides the spam trap, and repeats no label', async () => {
    const { request } = app()
    const html = await (await request('/')).text()
    const href = html.match(/<link rel="stylesheet" href="(\/pfs-footer\.css\?v=[0-9a-f]{10})">/)?.[1]
    expect(href).toBeTruthy()
    const css = await request(href!)
    expect(css.headers.get('content-type')).toContain('text/css')
    const body = await css.text()
    expect(body).toContain('.pfs-footer__hp{')
    expect(body).toContain('.pfs-footer__badge--site img')
    const footer = html.slice(html.indexOf('<footer class="pfs-footer"'))
    // The badge and directory strip is left out: two different launch directories are both called Super Launch.
    const own = footer.replace(/<nav class="pfs-footer__strip"[\s\S]*?<\/nav>/, '')
    const labels = [...own.matchAll(/<a [^>]*>([^<]+)<\/a>/g)].map((m) => m[1])
    expect(labels.filter((l, i) => labels.indexOf(l) !== i)).toEqual([])
  })
})
