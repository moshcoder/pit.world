import { describe, expect, it } from 'bun:test'
import { chmodSync, mkdirSync, mkdtempSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { decorate, isCrawlerFile, joinFooter, liveCerts, namesFromSitemap, proxiedName, proxyRequest, rewriteCookie, rewriteUrls, sweepCerts, Targets, unrewriteUrl, type Certs } from '../src/proxy.ts'
import { footerMarkup } from '../src/footer.ts'

describe('certificate sweep', () => {
  const sitemap = `<?xml version="1.0"?><urlset>
  <url><loc>https://pit.moshcode.sh/pit</loc></url>
  <url><loc>https://pit.moshcode.sh/n/streaming</loc></url>
  <url><loc>https://pit.moshcode.sh/n/live.streaming</loc></url>
  <url><loc>https://pit.moshcode.sh/n/family.ancestry</loc></url>
  <url><loc>https://pit.moshcode.sh/n/kathleen.ettinger</loc></url>
  <url><loc>https://pit.moshcode.sh/n/www.x</loc></url>
  <url><loc>https://pit.moshcode.sh/n/live.streaming</loc></url>
</urlset>`

  it('reads label.ending names from the registry sitemap, not bare endings or junk', () => {
    expect(namesFromSitemap(sitemap).sort()).toEqual(['family.ancestry', 'kathleen.ettinger', 'live.streaming'])
  })

  function fakeCerts(have: string[], refuse: string[] = []) {
    const issued: string[] = []
    const certs: Certs = {
      has: (h) => have.includes(h),
      issue: (h) => {
        if (refuse.includes(h)) return false
        issued.push(h)
        return true
      },
    }
    return { certs, issued }
  }

  it('asks for a certificate for every reachable name that has none, before any visit', async () => {
    const { certs, issued } = fakeCerts(['family.ancestry.pit.world'])
    const r = await sweepCerts({
      certs,
      sitemap: async () => sitemap,
      // kathleen.ettinger points at another Moshpit name, which the relay cannot reach.
      reachable: async (n) => n !== 'kathleen.ettinger',
    })
    expect(issued).toEqual(['live.streaming.pit.world'])
    expect(r).toEqual({ names: 3, missing: ['live.streaming.pit.world'], asked: ['live.streaming.pit.world'] })
  })

  it('reports a name it could not ask for (cap or recently asked) as missing', async () => {
    const { certs } = fakeCerts([], ['live.streaming.pit.world'])
    const r = await sweepCerts({ certs, sitemap: async () => sitemap, reachable: async () => true })
    expect(r.missing).toContain('live.streaming.pit.world')
    expect(r.asked).not.toContain('live.streaming.pit.world')
  })

  it('skips a name whose reachability check throws', async () => {
    const { certs, issued } = fakeCerts([])
    await sweepCerts({ certs, sitemap: async () => sitemap, reachable: async () => { throw new Error('dns') } })
    expect(issued).toEqual([])
  })
})

describe('<name>.pit.world', () => {
  it('maps hosts to Moshpit names, and leaves pit.world itself alone', () => {
    expect(proxiedName('family.ancestry.pit.world')).toBe('family.ancestry')
    expect(proxiedName('Seo.Rank.pit.world:443')).toBe('seo.rank')
    expect(proxiedName('a.b.c.pit.world')).toBe('a.b.c')
    expect(proxiedName('alt.2600.pit.world')).toBe('alt.2600')
    for (const host of ['pit.world', 'www.pit.world', 'hacker.pit.world', 'www.x.y.pit.world', 'evil.com', 'x.y.pit.world.evil.com', '-bad.x.pit.world', '', null]) expect(proxiedName(host)).toBeNull()
  })

  it('rewrites links to the name, and only to the name', () => {
    const p = 'family.ancestry.pit.world'
    expect(rewriteUrls('<a href="https://family.ancestry/t/1">', 'family.ancestry', p)).toBe(`<a href="https://${p}/t/1">`)
    expect(rewriteUrls('http://family.ancestry:443/x //family.ancestry', 'family.ancestry', p)).toBe(`https://${p}/x //${p}`)
    for (const keep of ['https://family.ancestry.pit.world/', 'https://pit.moshcode.sh/n/family.ancestry', 'https://family.ancestryx/', 'https://my.family.ancestry/'])
      expect(rewriteUrls(keep, 'family.ancestry', p)).toBe(keep.replace('https://family.ancestry.pit.world/', `https://${p}/`))
    expect(unrewriteUrl(`https://${p}/signin`, 'family.ancestry', p)).toBe('https://family.ancestry/signin')
    expect(unrewriteUrl('https://evil.example/', 'family.ancestry', p)).toBe('https://evil.example/')
  })

  it('pins cookies to the proxied host', () => {
    expect(rewriteCookie('fa_session=abc; Path=/; Domain=family.ancestry; HttpOnly; Secure')).toBe('fa_session=abc; Path=/; HttpOnly; Secure')
    expect(rewriteCookie('a=1; domain=.pit.world')).toBe('a=1')
  })

  it('adds the stylesheet and the join-Moshpit footer to every page, escaped', () => {
    const html = decorate('<html><head><title>x</title></head><body><p>hi</p></body></html>', 'family.ancestry', 'family.ancestry.pit.world')
    expect(html).toMatch(/<link rel="stylesheet" href="\/\.pit\/proxy\.css(?:\?v=[^"]+)?">\n<\/head>/)
    expect(html.indexOf('class="pit-foot"')).toBeLessThan(html.indexOf('</body>'))
    expect(html).toContain('https://dns.moshcode.sh/dns-query')
    expect(html).toContain('https://pit.world/connect')
    // The steps sit in a popover behind one button, not in the page.
    expect(html).toContain('popovertarget="pit-foot-howto">How do I use this?</button>')
    expect(html).toContain('id="pit-foot-howto" class="pit-foot-modal" popover')
    expect(html).toContain('>Publish here</a>')
    expect(html).not.toContain('<script')
    expect(decorate('bare', 'a.b', 'a.b.pit.world')).toContain('class="pit-foot"')
    expect(joinFooter('x<y.z')).not.toContain('x<y')
    // A site that prints the global footer itself is left alone.
    const own = '<html><body><nav class="pit-foot" data-pit-footer></nav></body></html>'
    expect(decorate(own, 'a.b', 'a.b.pit.world').match(/data-pit-footer/g)?.length).toBe(1)
    const profullstack = '<html><body><footer data-pfs-footer="0.6.15"></footer></body></html>'
    expect(decorate(profullstack, 'a.b', 'a.b.pit.world')).not.toContain('class="pit-foot"')
  })

  it('starts the footer links with Pricing on a proxied host in pricing-hosts.json, and on no other', () => {
    const page = '<html><head><title>x</title></head><body><p>hi</p></body></html>'
    // ghost.writer.pit.world is listed: the proxied page links that host's own /pricing, like /snippets/footer.html does.
    const listed = decorate(page, 'ghost.writer', 'ghost.writer.pit.world')
    expect(listed).toContain('<span class="pit-foot-links"><a href="https://ghost.writer.pit.world/pricing">Pricing</a><a href="https://pit.world/">Search</a>')
    expect(listed.match(/>Pricing<\/a>/g)?.length).toBe(1)
    expect(listed).toContain('data-pit-footer')
    expect(joinFooter('ghost.writer')).toBe(footerMarkup({ name: 'ghost.writer', moshpit: true, host: 'ghost.writer.pit.world' }))
    // The link is the only thing added to the footer a host that is not listed gets.
    expect(joinFooter('ghost.writer').replace('<a href="https://ghost.writer.pit.world/pricing">Pricing</a>', '')).toBe(footerMarkup({ name: 'ghost.writer', moshpit: true, host: 'not-listed.example' }))
    // family.ancestry.pit.world is not listed, and b1dz.com.pit.world is not the listed b1dz.com.
    for (const name of ['family.ancestry', 'a.b', 'b1dz.com']) {
      expect(decorate(page, name, `${name}.pit.world`)).not.toContain('Pricing')
      expect(joinFooter(name)).not.toContain('/pricing')
    }
    // A site that prints the footer itself still keeps just its own copy.
    const own = '<html><body><nav class="pit-foot" data-pit-footer></nav></body></html>'
    expect(decorate(own, 'ghost.writer', 'ghost.writer.pit.world')).not.toContain('Pricing')
  })
})

describe('the registry going down is not the names going away', () => {
  const tmp = () => join(mkdtempSync(join(tmpdir(), 'pit-targets-')), 'relay-targets.json')
  // A registry we can switch off: resolve() answers null when it is down, like Registry.resolve on a 503 or a timeout.
  const registry = (names: Record<string, string>) => {
    const r = { up: true, asked: 0, access: { rootPem: '', resolve: async (name: string) => (r.asked++, r.up ? { nameRegistered: name in names, target: names[name] ?? null } : null) } }
    return r
  }

  it('serves the last good address while the registry does not answer, and says "try again" for a name it never saw', async () => {
    let clock = 0
    const reg = registry({ 'built.indie': '23.95.228.174' })
    const targets = new Targets(undefined, async () => [], () => clock)
    expect(await targets.get('built.indie', reg.access)).toEqual({ state: 'live', target: { address: '23.95.228.174' } })
    reg.up = false
    clock += 61_000
    expect(await targets.get('built.indie', reg.access)).toEqual({ state: 'live', target: { address: '23.95.228.174' }, stale: true })
    expect(await targets.get('never.seen', reg.access)).toEqual({ state: 'unreachable' })
    // Failures are not cached: the registry is asked again on the next request.
    const before = reg.asked
    await targets.get('never.seen', reg.access)
    expect(reg.asked).toBe(before + 1)
  })

  it('only the registry saying "not registered" is a 404, and it forgets the old address', async () => {
    let clock = 0
    const names: Record<string, string> = { 'gone.name': '23.95.228.174' }
    const reg = registry(names)
    const targets = new Targets(undefined, async () => [], () => clock)
    expect((await targets.get('gone.name', reg.access)).state).toBe('live')
    delete names['gone.name']
    clock += 61_000
    expect(await targets.get('gone.name', reg.access)).toEqual({ state: 'missing' })
    reg.up = false
    clock += 61_000
    expect(await targets.get('gone.name', reg.access)).toEqual({ state: 'unreachable' })
  })

  it('keeps the addresses on disk, so a relay restarted mid-outage still serves them', async () => {
    const file = tmp()
    const reg = registry({ 'seo.rank': 'seo.example' })
    await new Targets(file, async () => [{ address: '23.95.228.174' }]).get('seo.rank', reg.access)
    reg.up = false
    expect(await new Targets(file).get('seo.rank', reg.access)).toEqual({ state: 'live', target: { address: '23.95.228.174' }, stale: true })
    // The target host's own DNS failing is an outage too.
    reg.up = true
    expect(await new Targets(file, async () => { throw new Error('SERVFAIL') }).get('seo.rank', reg.access)).toMatchObject({ state: 'live', stale: true })
  })

  it('the relay answers 503 "try again" while the registry is down, not "not on Moshpit"', async () => {
    const reg = registry({})
    reg.up = false
    const certs: Certs = { has: () => true, issue: () => false }
    const res = await proxyRequest(new Request('https://never.seen.pit.world/'), 'never.seen', '1.2.3.4', 'https', { access: reg.access, certs, targets: new Targets() })
    expect(res.status).toBe(503)
    expect(res.headers.get('retry-after')).toBe('30')
    expect(await res.text()).not.toContain('is not on Moshpit')
    reg.up = true
    const missing = await proxyRequest(new Request('https://never.seen.pit.world/'), 'never.seen', '1.2.3.4', 'https', { access: reg.access, certs, targets: new Targets() })
    expect(missing.status).toBe(404)
  })
})

describe('a visitor who disconnects mid-upload', () => {
  it('answers 502 and does not crash the process on the aborted request body', async () => {
    const access = { rootPem: '', resolve: async (name: string) => ({ nameRegistered: true, target: `${name}.example` }) }
    const certs: Certs = { has: () => true, issue: () => false }
    const targets = new Targets(undefined, async () => [{ address: '192.0.2.1' }]) // TEST-NET-1: never answers, so the body error lands first
    // Bun errors a request body this way when the client hangs up before sending all of it.
    const body = new ReadableStream({
      start(c) {
        c.enqueue(new TextEncoder().encode('partial'))
        setTimeout(() => c.error(new DOMException('The connection was closed.', 'AbortError')), 5)
      },
    })
    const req = new Request('https://up.load.pit.world/form', { method: 'POST', body, duplex: 'half' } as RequestInit)
    const res = await proxyRequest(req, 'up.load', '1.2.3.4', 'https', { access, certs, targets })
    expect(res.status).toBe(502)
    await new Promise((r) => setTimeout(r, 50))
  })
})

describe('one flooded name cannot take the relay down for every other name', () => {
  it('answers 503 at once past the per-name cap, leaves other names alone, and gives slots back', async () => {
    const access = { rootPem: '', resolve: async (name: string) => ({ nameRegistered: true, target: `${name}.example` }) }
    const certs: Certs = { has: () => true, issue: () => false }
    // TEST-NET-1 never answers, so these stay open; 127.0.0.1:443 refuses at once here, so those finish fast.
    const slow = new Targets(undefined, async () => [{ address: '192.0.2.1' }])
    const deps = { access, certs, targets: slow, maxInflight: 2 }
    for (let i = 0; i < 2; i++) void proxyRequest(new Request('https://built.indie.pit.world/'), 'built.indie', '1.2.3.4', 'https', deps)
    await new Promise((r) => setTimeout(r, 20))
    const t0 = Date.now()
    const busy = await proxyRequest(new Request('https://built.indie.pit.world/x'), 'built.indie', '1.2.3.4', 'https', deps)
    expect(busy.status).toBe(503)
    expect(busy.headers.get('retry-after')).toBe('10')
    expect(Date.now() - t0).toBeLessThan(500)
    // Another name is not counted against built.indie's cap: it is let through (still waiting on its upstream).
    const other = proxyRequest(new Request('https://ghost.writer.pit.world/'), 'ghost.writer', '1.2.3.4', 'https', deps)
    expect(await Promise.race([other.then((r) => r.status), new Promise((r) => setTimeout(() => r('pending'), 100))])).toBe('pending')
    // Finished requests give their slot back: three failed uploads in a row under a cap of 2 are all 502, never 503.
    const upload = () => {
      const body = new ReadableStream({
        start(c) {
          c.enqueue(new TextEncoder().encode('partial'))
          setTimeout(() => c.error(new DOMException('The connection was closed.', 'AbortError')), 5)
        },
      })
      return proxyRequest(new Request('https://up.load.pit.world/form', { method: 'POST', body, duplex: 'half' } as RequestInit), 'up.load', '1.2.3.4', 'https', deps)
    }
    for (let i = 0; i < 3; i++) expect((await upload()).status).toBe(502)
  }, 10_000)
})

describe('robots.txt and sitemaps through the relay', () => {
  it('knows which files list URLs that must name the fetched host', () => {
    for (const p of ['/robots.txt', '/sitemap.xml', '/sitemap-1.xml', '/sitemaps/pages.xml']) expect(isCrawlerFile(p)).toBe(true)
    for (const p of ['/', '/feed.xml', '/robots.txt/x', '/a/sitemap.xml', '/sitemaps/../x.xml/y']) expect(isCrawlerFile(p)).toBe(false)
  })

  it('rewrites a Moshpit sitemap and robots line to the host the crawler asked', () => {
    const xml = '<urlset><url><loc>https://seo.rank/</loc></url><url><loc>https://seo.rank/about</loc></url><url><loc>https://other.site/</loc></url></urlset>'
    expect(rewriteUrls(xml, 'seo.rank', 'seo.rank.pit.world')).toBe('<urlset><url><loc>https://seo.rank.pit.world/</loc></url><url><loc>https://seo.rank.pit.world/about</loc></url><url><loc>https://other.site/</loc></url></urlset>')
    expect(rewriteUrls('Sitemap: https://chovy.hacker/sitemap.xml\n', 'chovy.hacker', 'chovy.hacker.w3bs.org')).toBe('Sitemap: https://chovy.hacker.w3bs.org/sitemap.xml\n')
    // A site that already prints its .pit.world URLs is left as it is.
    expect(rewriteUrls('<loc>https://built.indie.pit.world/</loc>', 'built.indie', 'built.indie.pit.world')).toBe('<loc>https://built.indie.pit.world/</loc>')
  })
})

describe('liveCerts', () => {
  function disk(opts: { served?: string[]; issued?: number; old?: number; command?: boolean } = {}) {
    const root = mkdtempSync(join(tmpdir(), 'pit-certs-'))
    const served = join(root, 'served')
    const live = join(root, 'live')
    mkdirSync(served)
    mkdirSync(live)
    for (const h of opts.served ?? []) writeFileSync(join(served, `${h}.crt`), 'x')
    for (let i = 0; i < (opts.issued ?? 0); i++) mkdirSync(join(live, `n${i}.x.pit.world`))
    for (let i = 0; i < (opts.old ?? 0); i++) {
      const d = join(live, `old${i}.x.pit.world`)
      mkdirSync(d)
      const t = new Date(Date.now() - 10 * 86_400_000)
      utimesSync(d, t, t)
    }
    const command = join(root, 'pit-proxy-cert')
    if (opts.command !== false) {
      writeFileSync(command, '#!/bin/sh\nexit 0\n')
      chmodSync(command, 0o755)
    }
    return { served, dir: live, command }
  }

  it('answers has() from a snapshot read off the event loop', async () => {
    const certs = liveCerts({ ...disk({ served: ['a.b.pit.world'] }) })
    await certs.refresh!()
    expect(certs.has('a.b.pit.world')).toBe(true)
    expect(certs.has('c.d.pit.world')).toBe(false)
  })

  it('issues once per host per hour, under the weekly cap, counting only this week', async () => {
    const certs = liveCerts({ ...disk({ issued: 1, old: 5 }), weeklyCap: 3 })
    await certs.refresh!()
    expect(certs.issue('a.b.pit.world')).toBe(true)
    expect(certs.issue('a.b.pit.world')).toBe(false)
    expect(certs.issue('c.d.pit.world')).toBe(true)
    // 1 issued this week + 2 asked = the cap; the 5 older ones do not count.
    expect(certs.issue('e.f.pit.world')).toBe(false)
  })

  it('a waiting visitor gets headroom above the cap the sweep stops at', async () => {
    const certs = liveCerts({ ...disk({ issued: 3 }), weeklyCap: 3, visitorCap: 4 })
    await certs.refresh!()
    expect(certs.issue('a.b.pit.world')).toBe(false)
    expect(certs.issue('a.b.pit.world', { visitor: true })).toBe(true)
    expect(certs.issue('c.d.pit.world', { visitor: true })).toBe(false)
  })

  it('asks for nothing without the issuing command, or when the live dir is unreadable', async () => {
    const none = liveCerts({ ...disk({ command: false }) })
    await none.refresh!()
    expect(none.issue('a.b.pit.world')).toBe(false)
    const blind = liveCerts({ ...disk(), dir: '/nonexistent/pit-live' })
    await blind.refresh!()
    expect(blind.issue('a.b.pit.world')).toBe(false)
  })

  it('a sweep refreshes the snapshot first, so a certificate made since is seen', async () => {
    const d = disk()
    const certs = liveCerts({ ...d })
    await certs.refresh!()
    writeFileSync(join(d.served, 'live.streaming.pit.world.crt'), 'x')
    const r = await sweepCerts({
      certs,
      sitemap: async () => '<urlset><url><loc>https://pit.moshcode.sh/n/live.streaming</loc></url></urlset>',
      reachable: async () => true,
    })
    expect(r.missing).toEqual([])
  })
})
