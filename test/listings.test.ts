import { describe, expect, it } from 'bun:test'
import { main } from '../src/cli.ts'
import { PitClient } from '../src/client.ts'
import { cleanLinks, isPublicAddress, Listings, normalizeDomain, readMeta, type Verifier } from '../src/listings.ts'
import { looksLikeName } from '../src/moshpit.ts'
import { createApp } from '../src/server.ts'
import { ensurePublicDirectorySeeds, PUBLIC_DIRECTORY_SEEDS } from '../src/directory-seeds.ts'

function fakeVerifier(state: { txt?: Record<string, string[]>; pages?: Record<string, string> } = {}): Verifier & { state: typeof state } {
  return {
    state,
    async txt(host) {
      return state.txt?.[host] ?? []
    },
    async homepage(domain) {
      return state.pages?.[domain] ?? null
    },
  }
}

function harness(pages: Record<string, string> = {}) {
  const verifier = fakeVerifier({ txt: {}, pages: { 'acme-bakery.com': '<html><head><title>Acme Bakery | Fresh bread</title><meta name="description" content="Sourdough &amp; pastries in Oakland."></head></html>', ...pages } })
  const listings = new Listings(':memory:', verifier)
  const app = createApp({ keys: {}, listings })
  const request = (path: string, init: RequestInit = {}, ip = '203.0.113.9') => app.request(path, init, { ip })
  const form = (path: string, fields: Record<string, string>) => request(path, { method: 'POST', body: new URLSearchParams(fields) })
  return { verifier, listings, app, request, form }
}

async function claimByDns(h: ReturnType<typeof harness>, domain: string) {
  const start = h.listings.startClaim(domain)!
  h.verifier.state.txt![start.txtHost] = [start.token]
  const result = await h.listings.verify(start.claimId)
  if (!result.ok) throw new Error('claim failed')
  return result.editKey
}

describe('listings: parsing', () => {
  it('normalizes domains and refuses what is not one', () => {
    expect(normalizeDomain('https://www.Acme-Bakery.com/menu?x=1')).toBe('acme-bakery.com')
    expect(normalizeDomain('seo.rank')).toBe('seo.rank')
    for (const bad of ['', 'localhost', '127.0.0.1', '::1', 'a', 'exa mple.com', '-bad.com', 42]) expect(normalizeDomain(bad)).toBeNull()
  })

  it('reads the title and description a homepage gives itself', () => {
    expect(readMeta('<title>Acme</title><meta property="og:site_name" content="Acme Bakery"><meta name="description" content="Bread &amp; more">')).toEqual({ name: 'Acme Bakery', description: 'Bread & more' })
  })

  it('only ever fetches public addresses', () => {
    for (const a of ['10.0.0.1', '127.0.0.1', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1']) expect(isPublicAddress(a)).toBe(false)
    for (const a of ['23.95.228.174', '8.8.8.8', '2606:4700::1111']) expect(isPublicAddress(a)).toBe(true)
  })

  it('keeps at most five http(s) links', () => {
    expect(cleanLinks(['javascript:alert(1)', 'https://a.example/', 'https://a.example/', 'ftp://x', 'http://b.example/x'])).toEqual(['https://a.example/', 'http://b.example/x'])
    expect(cleanLinks(Array.from({ length: 9 }, (_, i) => `https://s${i}.example/`))).toHaveLength(5)
  })
})

describe('listings: claim and edit', () => {
  it('shows an unclaimed listing from the homepage, not indexed, with a claim button', async () => {
    const h = harness()
    const html = await (await h.request('/b/acme-bakery.com')).text()
    expect(html).toContain('Acme Bakery | Fresh bread')
    expect(html).toContain('Sourdough &amp; pastries in Oakland.')
    expect(html).toContain('action="/b/acme-bakery.com/claim"')
    expect(html).toContain('<meta name="robots" content="noindex">')
  })

  it('ignores claim and verify posts that fill the hidden honeypot', async () => {
    const h = harness()
    const html = await (await h.request('/b/acme-bakery.com')).text()
    expect(html).toContain('name="website"')
    const bot = await h.form('/b/acme-bakery.com/claim', { website: 'https://spam.example' })
    expect(bot.status).toBe(303)
    expect(bot.headers.get('location')).toBe('/b/acme-bakery.com')
    const claimPath = (await h.form('/b/acme-bakery.com/claim', {})).headers.get('location')!
    expect(await (await h.request(claimPath)).text()).toContain('name="website"')
    const verifyBot = await h.form('/b/acme-bakery.com/verify', { claim: claimPath.split('/').pop()!, website: 'x' })
    expect(verifyBot.status).toBe(303)
  })

  it('claims by DNS TXT record, then edits with the key shown once', async () => {
    const h = harness()
    const claim = await h.form('/b/acme-bakery.com/claim', {})
    expect(claim.status).toBe(303)
    const claimPath = claim.headers.get('location')!
    const page = await (await h.request(claimPath)).text()
    const token = /pit-verify=[0-9a-f]{32}/.exec(page)![0]
    const claimId = claimPath.split('/').pop()!
    // Not there yet.
    expect((await h.form('/b/acme-bakery.com/verify', { claim: claimId })).status).toBe(400)
    h.verifier.state.txt!['_pit-verify.acme-bakery.com'] = [token]
    const ok = await h.form('/b/acme-bakery.com/verify', { claim: claimId })
    const okHtml = await ok.text()
    expect(ok.status).toBe(200)
    const key = /pitk_[A-Za-z0-9_-]+/.exec(okHtml)![0]

    expect((await h.form('/b/acme-bakery.com/edit', { key: 'pitk_wrong', name: 'Hacked' })).status).toBe(403)
    const saved = await h.form('/b/acme-bakery.com/edit', { key, name: 'Acme Bakery', hours: 'Tue–Sun 7–3', links: 'https://instagram.com/acme javascript:alert(1)', moshpit: 'acme.bakery' })
    expect(saved.status).toBe(200)
    const listing = await (await h.request('/api/listing?domain=acme-bakery.com')).json()
    expect(listing).toMatchObject({ claimed: true, name: 'Acme Bakery', hours: 'Tue–Sun 7–3', links: ['https://instagram.com/acme'], moshpit: 'acme.bakery' })
  })

  it('claims by a meta tag on the homepage', async () => {
    const h = harness()
    const start = h.listings.startClaim('acme-bakery.com')!
    h.verifier.state.pages!['acme-bakery.com'] = `<html><head>${start.meta}</head></html>`
    const result = await h.listings.verify(start.claimId)
    expect(result).toMatchObject({ ok: true, method: 'meta' })
  })

  it('a new claim replaces the old edit key, and claimed text is never overwritten by the homepage', async () => {
    const h = harness()
    const first = await claimByDns(h, 'acme-bakery.com')
    h.listings.edit('acme-bakery.com', first, { name: 'Owner Name' }, looksLikeName)
    const second = await claimByDns(h, 'acme-bakery.com')
    expect(h.listings.authorized('acme-bakery.com', first)).toBe(false)
    expect(h.listings.authorized('acme-bakery.com', second)).toBe(true)
    expect((await h.listings.get('acme-bakery.com'))!.name).toBe('Owner Name')
  })

  it('escapes whatever an owner writes', async () => {
    const h = harness()
    const key = await claimByDns(h, 'acme-bakery.com')
    h.listings.edit('acme-bakery.com', key, { name: '<script>alert(1)</script>', description: '"><img src=x onerror=alert(1)>' }, looksLikeName)
    const html = await (await h.request('/b/acme-bakery.com')).text()
    expect(html).not.toContain('<script>alert(1)')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;')
  })

  it('shows a claimed listing beside search results for its domain', async () => {
    const h = harness()
    const key = await claimByDns(h, 'acme-bakery.com')
    h.listings.edit('acme-bakery.com', key, { name: 'Acme Bakery', description: 'Bread.' }, looksLikeName)
    const html = await (await h.request('/search?q=acme-bakery.com')).text()
    expect(html).toContain('class="card listing"')
    expect(html).toContain('✓ verified owner')
  })

  it('claim and verify work from the CLI against the API', async () => {
    const h = harness()
    const client = new PitClient('https://pit.world', ((url: any, init: any) => h.app.request(new URL(String(url)).pathname + new URL(String(url)).search, init, { ip: '192.0.2.44' })) as typeof fetch)
    const lines: string[] = []
    const out = { log: (t: string) => lines.push(t), error: (t: string) => lines.push(t) }
    expect(await main(['claim', 'acme-bakery.com'], out, client)).toBe(0)
    const text = lines.join('\n')
    const claimId = /pit verify (\S+)/.exec(text)![1]!
    const token = /pit-verify=[0-9a-f]{32}/.exec(text)![0]
    h.verifier.state.txt!['_pit-verify.acme-bakery.com'] = [token]
    lines.length = 0
    expect(await main(['verify', claimId], out, client)).toBe(0)
    expect(lines.join('\n')).toMatch(/pitk_/)
    lines.length = 0
    await main(['listing', 'acme-bakery.com'], out, client)
    expect(lines.join('\n')).toContain('claimed by the owner')
  })
})

describe('listings: listed by pit.world (seeded)', () => {
  const BROWSER = { 'user-agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 Safari/605.1.15' }
  const seedAcme = (h: ReturnType<typeof harness>, extra: Partial<Parameters<Listings['seed']>[0]> = {}) =>
    h.listings.seed({ domain: 'acme-builders.com', name: 'Acme Builders, Inc.', description: 'Custom homes in Los Gatos.', phone: '(408) 555-0100', category: 'construction', area: 'Los Gatos and the South Bay', city: 'Los Gatos', region: 'CA', country: 'USA', services: ['Custom homes', 'Remodels'], license: 'CSLB #123456 (B - General Building)', licenseCheckedAt: Date.UTC(2026, 9, 17), ...extra })

  it('shows in /pros, marked unclaimed, indexable, with a claim button and the license', async () => {
    const h = harness()
    expect(seedAcme(h)).toMatchObject({ seeded: true, claimed: false, quotes: false, ring: false, listed: true })
    const pros = await (await h.request('/pros/construction')).text()
    expect(pros).toContain('Acme Builders, Inc.')
    expect(pros).toContain('unclaimed')
    expect(pros).toContain('Yours? Claim it')
    const page = await (await h.request('/b/acme-builders.com', { headers: BROWSER })).text()
    expect(page).not.toContain('noindex')
    expect(page).toContain('listed by pit.world · unclaimed')
    expect(page).toContain('Is this your business? Claim it')
    expect(page).toContain('action="/b/acme-builders.com/claim"')
    expect(page).toContain('CSLB #123456 (B - General Building) · active when pit.world checked on 2026-10-17')
    expect(page).toContain('(408) 555-0100')
    expect(page).not.toContain('id="quote"')
    expect(await (await h.request('/sitemaps/listings-1.xml')).text()).toContain('/b/acme-builders.com')
  })

  it('carries share links on the listing page, plain links that work without JavaScript', async () => {
    const h = harness()
    seedAcme(h)
    const page = await (await h.request('/b/acme-builders.com', { headers: BROWSER })).text()
    expect(page).toContain('<link rel="stylesheet" href="/share.css">')
    expect(page).toContain('class="pf-share" data-url="https://pit.world/b/acme-builders.com"')
    const text = encodeURIComponent('Acme Builders, Inc., found on pit.world https://pit.world/b/acme-builders.com')
    expect(page).toContain(`href="https://social.w3bs.org/intent/compose?text=${text}"`)
    expect(page).toContain(`href="https://bsky.app/intent/compose?text=${text}"`)
    expect(page).toContain('href="https://x.com/intent/post?text=')
  })

  it('adds Trial Stack AI from its public site without inventing a location or license', async () => {
    const h = harness()
    expect(ensurePublicDirectorySeeds(h.listings)).toBe(PUBLIC_DIRECTORY_SEEDS.length)
    expect(ensurePublicDirectorySeeds(h.listings)).toBe(0)
    const listing = h.listings.toPublic('trialstack.davidts.ai')!
    expect(listing).toMatchObject({ name: 'Trial Stack AI', category: 'software', seeded: true, country: '', license: '' })
    expect(listing.description).toContain('Tracks 200+ AI x Bio companies')
    const page = await (await h.request('/b/trialstack.davidts.ai')).text()
    expect(page).toContain('public company directories')
    expect(page).not.toContain('active when pit.world checked')
    const directory = await (await h.request('/pros/software')).text()
    expect(directory).toContain('Trial Stack AI')
  })

  it('searches imported listings through the trigram index, kept in step on insert, update and delete', () => {
    const h = harness()
    const src = (n: number) => `https://nichedb.dev/i/${n}`
    expect(
      h.listings.importListings([
        { domain: 'starparty.org', name: 'San Jose Astronomy Club', topics: ['Astronomy', 'Telescopes'], sourceUrl: src(1) },
        { domain: 'bakery.example', name: 'Hoagie Park Bakery', topics: ['Bread'], sourceUrl: src(2) },
        { domain: 'ai.example', name: 'AI Tools Co', topics: ['Software'], sourceUrl: src(3) },
      ]),
    ).toBe(3)
    const count = (q: string) => h.listings.directory({ q }).total
    const index = (q: string) => (h.listings.db.query('SELECT count(*) AS n FROM listings_fts WHERE listings_fts MATCH ?').get(q) as { n: number }).n
    expect(index('"astronomy"')).toBe(1)
    expect(count('astronomy club')).toBe(1)
    expect(count('ASTRONOMY')).toBe(1)
    expect(count('stronom')).toBe(1) // any part of a word, like the LIKE scan it replaces
    expect(count('astronomy bread')).toBe(0)
    expect(count('ai')).toBe(1) // under 3 characters: the scan still answers
    expect(count('it\'s "quoted"')).toBe(0) // quotes in a word never break the MATCH query
    h.listings.db.run("UPDATE listings SET name = 'Hoagie Park Telescope Bakery' WHERE domain = 'bakery.example'")
    expect(count('telescope')).toBe(2)
    expect(count('hoagie park')).toBe(1)
    h.listings.db.run("DELETE FROM listings WHERE domain = 'starparty.org'")
    expect(count('astronomy')).toBe(0)
    expect(index('"astronomy"')).toBe(0)
    expect(h.listings.db.query("INSERT INTO listings_fts(listings_fts) VALUES('integrity-check')").run().changes).toBeGreaterThanOrEqual(0)
  })

  it('backfills the full-text index in the background without losing edits made meanwhile', async () => {
    const { mkdtempSync } = await import('node:fs')
    const { tmpdir } = await import('node:os')
    const file = `${mkdtempSync(`${tmpdir()}/pit-fts-`)}/listings.db`
    const rows = Array.from({ length: 60 }, (_, i) => ({ domain: `site${i}.example`, name: `Site ${i} plumbing`, sourceUrl: `https://nichedb.dev/i/${i + 1}` }))
    const first = new Listings(file, fakeVerifier())
    first.importListings(rows)
    // An existing database from before the index: no index yet, so the next start backfills it.
    for (const sql of ['DROP TRIGGER listings_fts_ai', 'DROP TRIGGER listings_fts_ad', 'DROP TRIGGER listings_fts_au', 'DROP TABLE listings_fts', 'DROP TABLE listings_fts_state']) first.db.run(sql)
    first.db.close()
    const l = new Listings(file, fakeVerifier(), Date.now, { ftsSyncRows: 0 })
    // Before the first chunk: an edit, a delete and an insert, inside and past the backlog.
    l.db.run("UPDATE listings SET name = 'Site 3 roofing' WHERE domain = 'site3.example'")
    l.db.run("DELETE FROM listings WHERE domain = 'site5.example'")
    l.importListings([{ domain: 'late.example', name: 'Late plumbing', sourceUrl: 'https://nichedb.dev/i/999' }])
    expect(l.directory({ q: 'plumbing' }).total).toBe(59) // still answered, by scan
    await new Promise((r) => setTimeout(r, 600))
    expect((l.db.query("SELECT v FROM listings_fts_state WHERE k = 'cursor'").get() as { v: number }).v).toBe(60)
    const index = (q: string) => (l.db.query('SELECT count(*) AS n FROM listings_fts WHERE listings_fts MATCH ?').get(q) as { n: number }).n
    expect(index('"plumbing"')).toBe(59)
    expect(index('"roofing"')).toBe(1)
    expect(l.directory({ q: 'plumbing' }).total).toBe(59)
    expect(l.directory({ q: 'roofing' }).total).toBe(1)
    l.db.run("INSERT INTO listings_fts(listings_fts) VALUES('integrity-check')")
    l.db.close()
  })

  it('stores only attributed web research for an existing listed domain', async () => {
    const h = harness()
    seedAcme(h)
    expect(h.listings.enrichWebResearch('acme-builders.com', { topics: ['Construction', 'wordpress'], sourceUrl: 'https://example.com/i/123' })).toBe(false)
    expect(h.listings.enrichWebResearch('another-builder.com', { topics: ['Construction'], sourceUrl: 'https://nichedb.dev/i/123' })).toBe(false)
    expect(h.listings.enrichWebResearch('acme-builders.com', { topics: ['Construction', 'wordpress', 'Construction'], sourceUrl: 'https://nichedb.dev/i/123' })).toBe(true)
    const listing = h.listings.toPublic('acme-builders.com')!
    expect(listing.researchTopics).toEqual(['Construction', 'wordpress'])
    expect(listing.researchUrl).toBe('https://nichedb.dev/i/123')
    expect(listing.researchedAt).toBeTruthy()
    expect(h.listings.directory({ q: 'wordpress' }).total).toBe(1)
    const page = await (await h.request('/b/acme-builders.com')).text()
    expect(page).toContain('Public web topics')
    expect(page).toContain('NicheDB / OutreachGraph source')
  })

  it('keeps what pit.world wrote instead of the homepage, never sends quotes, and stays out of the ring and the claims feed', async () => {
    const h = harness({ 'acme-builders.com': '<title>Home | Template</title>' })
    seedAcme(h)
    expect((await h.listings.get('acme-builders.com'))!.name).toBe('Acme Builders, Inc.')
    expect(await h.listings.requestQuote('acme-builders.com', { name: 'A', email: 'a@example.com', message: 'Please quote me a kitchen.' })).toBe('unavailable')
    expect(h.listings.ringMembers().map((m) => m.domain)).not.toContain('acme-builders.com')
    expect(await (await h.request('/b/feed.xml')).text()).not.toContain('acme-builders.com')
  })

  it('puts featured listings first, then claimed ones, then the rest', async () => {
    const h = harness()
    seedAcme(h)
    h.listings.seed({ domain: 'first-builders.com', name: 'First Builders', category: 'construction', featured: 10 })
    const key = await claimByDns(h, 'acme-bakery.com')
    h.listings.edit('acme-bakery.com', key, { category: 'construction' }, looksLikeName)
    expect(h.listings.directory({ category: 'construction' }).listings.map((l) => l.domain)).toEqual(['first-builders.com', 'acme-bakery.com', 'acme-builders.com'])
    expect(h.listings.categoryCounts().construction).toBe(3)
  })

  it('counts views from people, not crawlers or scripts', async () => {
    const h = harness()
    seedAcme(h)
    await h.request('/b/acme-builders.com', { headers: BROWSER })
    await h.request('/b/acme-builders.com', { headers: BROWSER })
    await h.request('/b/acme-builders.com', { headers: { 'user-agent': 'Googlebot/2.1 (+http://www.google.com/bot.html)' } })
    await h.request('/b/acme-builders.com', { headers: { 'user-agent': 'curl/8.5.0' } })
    await h.request('/b/acme-builders.com')
    expect((await h.listings.get('acme-builders.com', { fetchMeta: false }))!.views).toBe(2)
    // A bare unclaimed page is not counted (nothing to report to anyone).
    await h.request('/b/acme-bakery.com', { headers: BROWSER })
    expect((await h.listings.get('acme-bakery.com', { fetchMeta: false }))!.views).toBe(0)
  })

  it('the owner claims it and takes over; pit.world can never write to it again; the owner can leave the directory', async () => {
    const h = harness()
    seedAcme(h)
    await h.request('/b/acme-builders.com', { headers: BROWSER })
    const key = await claimByDns(h, 'acme-builders.com')
    const claimed = (await h.listings.get('acme-builders.com'))!
    expect(claimed).toMatchObject({ claimed: true, seeded: false, name: 'Acme Builders, Inc.', views: 1 })
    expect(h.listings.seed({ domain: 'acme-builders.com', name: 'Overwritten' })).toBeNull()
    expect(h.listings.unseed('acme-builders.com')).toBe(false)
    h.listings.edit('acme-builders.com', key, { listed: false }, looksLikeName)
    expect(h.listings.directory().listings.map((l) => l.domain)).not.toContain('acme-builders.com')
    expect((await h.request('/b/acme-builders.com')).status).toBe(200)
  })

  it('unseed removes it; seed refuses a listing without a name, and never stores an email', async () => {
    const h = harness()
    seedAcme(h)
    expect(h.listings.unseed('acme-builders.com')).toBe(true)
    expect(h.listings.directory().total).toBe(0)
    expect(h.listings.seed({ domain: 'acme-builders.com', name: '' })).toBeNull()
    const l = h.listings.seed({ domain: 'acme-builders.com', name: 'Acme', contactEmail: 'owner@acme-builders.com' } as any)!
    expect(JSON.stringify(l)).not.toContain('owner@')
  })

  it('seeds from a JSON file with the admin command and reports views', async () => {
    const { admin } = await import('../src/admin.ts')
    const { writeFileSync, mkdtempSync } = await import('node:fs')
    const dir = mkdtempSync(`${process.env.TMPDIR ?? '/tmp'}/pit-admin-`)
    writeFileSync(`${dir}/seed.json`, JSON.stringify([{ domain: 'acme-builders.com', name: 'Acme Builders', category: 'construction' }]))
    const h = harness()
    const lines: string[] = []
    const out = { log: (t: string) => lines.push(t), error: (t: string) => lines.push(t) }
    expect(await admin(['seed', `${dir}/seed.json`], h.listings, out)).toBe(0)
    expect(lines[0]).toContain('seeded  acme-builders.com')
    lines.length = 0
    expect(await admin(['views'], h.listings, out)).toBe(0)
    expect(JSON.parse(lines[0]!)).toEqual([{ domain: 'acme-builders.com', name: 'Acme Builders', claimed: false, views: 0, url: 'https://pit.world/b/acme-builders.com' }])
  })
})

describe('listings: website link', () => {
  it('links the site on its own domain when it only answers on www or http', async () => {
    const h = harness()
    h.listings.seed({ domain: 'old-builders.com', name: 'Old Builders', links: ['http://www.old-builders.com/', 'https://houzz.com/pro/old'] })
    const page = await (await h.request('/b/old-builders.com')).text()
    // The page links /go, which redirects to the site's own www/http address and nowhere else.
    expect(page).toContain('href="/b/old-builders.com/go"')
    expect(page).not.toContain('href="https://old-builders.com/"')
    expect(page).toContain('houzz.com/pro/old')
    const go = await h.request('/b/old-builders.com/go?to=https://evil.example/')
    expect(go.status).toBe(302)
    expect(go.headers.get('location')).toBe('http://www.old-builders.com/')
    expect((await h.request('/b/not-listed.example/go')).status).toBe(404)
  })
})

describe('listings: OpenProfile', () => {
  it('serves a directory listing as an OpenProfile.md, Kind organization, found from the page', async () => {
    const { parseOpenProfile, kindOf, web, identityValue, topics } = await import('@profullstack/openprofile')
    const h = harness()
    h.listings.seed({ domain: 'acme-builders.com', name: 'Acme Builders, Inc.', description: 'Custom homes in Los Gatos.', phone: '(408) 555-0100', category: 'construction', area: 'Los Gatos and the South Bay', city: 'Los Gatos', region: 'CA', country: 'USA', services: ['Custom homes', 'Remodels'], license: 'CSLB #123456 (B - General Building)', licenseCheckedAt: Date.UTC(2026, 9, 17) })
    const page = await h.request('/b/acme-builders.com')
    expect(page.headers.get('link')).toBe('</b/acme-builders.com/openprofile.md>; rel="openprofile"; type="text/markdown"')
    expect(await page.text()).toContain('<link rel="openprofile" type="text/markdown" href="/b/acme-builders.com/openprofile.md">')

    const res = await h.request('/b/acme-builders.com/openprofile.md')
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toContain('text/markdown')
    const doc = parseOpenProfile(await res.text())
    expect(doc.name).toBe('Acme Builders, Inc.')
    expect(kindOf(doc)).toBe('organization')
    expect(web(doc)).toBe('https://acme-builders.com/')
    expect(doc.headline).toBe('Custom homes in Los Gatos.')
    expect(identityValue(doc, 'Location')).toBe('Los Gatos, CA, USA')
    expect(identityValue(doc, 'Phone')).toBe('(408) 555-0100')
    expect(identityValue(doc, 'Status')).toContain('unclaimed')
    expect(identityValue(doc, 'License')).toContain('2026-10-17')
    expect(topics(doc)).toContain('construction & remodeling')
    expect(h.listings.toPublic('acme-builders.com')!.views).toBe(0)

    const api = (await (await h.request('/api/pros')).json()) as { results: Array<{ openprofile: string }> }
    expect(api.results[0]!.openprofile).toBe('https://pit.world/b/acme-builders.com/openprofile.md')
  })

  it('has none for a bare unclaimed page', async () => {
    const h = harness()
    expect((await h.request('/b/acme-bakery.com/openprofile.md')).status).toBe(404)
    const page = await h.request('/b/acme-bakery.com')
    expect(page.headers.get('link')).toBeNull()
    expect(await page.text()).not.toContain('rel="openprofile"')
  })
})
