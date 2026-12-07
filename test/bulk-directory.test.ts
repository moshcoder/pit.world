/**
 * pit.world/directory/submit: @profullstack/bulk-submit mounted on the directory. No network: the
 * fetcher, screenshotter and AI are fakes, so these run the real engine (validate, scan, enrich,
 * publish) against pages we write here.
 */
import { describe, expect, it } from 'bun:test'
import { Database } from 'bun:sqlite'
import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { sqliteStore } from '@profullstack/bulk-submit'
import { Accounts } from '../src/accounts.ts'
import { BULK_CAPS, createDirectoryBulk, cspSafeGuided, cspSafeWidget, directoryBadge, directoryCategories, filePath, guidedScript, shotName, uncappedAdmins } from '../src/bulk-directory.ts'
import * as guidedUi from '@profullstack/bulk-submit/guided'
import { SHARE_SCRIPT } from '@profullstack/bulk-submit/share'
import { CATEGORIES, Directory } from '../src/directory.ts'
import { DirectorySites } from '../src/directory-sites.ts'
import { Listings } from '../src/listings.ts'
import { createApp } from '../src/server.ts'

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])
const ICO = new Uint8Array([0, 0, 1, 0, 1, 0])

const page = (title: string, description: string, body: string) =>
  `<!doctype html><html lang="en"><head><title>${title}</title><meta name="description" content="${description}"><link rel="icon" href="/favicon.png"></head><body><h1>${title}</h1><p>${body}</p></body></html>`

const PAGES: Record<string, string> = {
  'https://goodtool.dev/': page('GoodTool', 'A command line tool for renaming files in bulk', 'GoodTool renames thousands of files with one pattern. '.repeat(20)),
  'https://velvet-studio.com/': page('Velvet Studio xxx porn videos', 'Adult videos and nude models', 'porn xxx nude erotic '.repeat(20)),
  'https://listed-already.com/': page('Listed', 'Already here', 'words '.repeat(50)),
  'https://cookbook.blog/': page('The Cookbook Blog', 'Recipes for weeknight dinners', 'Simple recipes with five ingredients or fewer. '.repeat(20)),
}

const fetcher = {
  async check(url: string) {
    return new URL(url)
  },
  async page(url: string) {
    const text = PAGES[url]
    if (!text) throw Object.assign(new Error(`404 from ${url}`), { code: 'status', status: 404 })
    return { url, status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, text, via: 'test' }
  },
  async json() {
    return null
  },
}

const screenshot = {
  async capture() {
    return { desktop: { bytes: PNG, mime: 'image/png', width: 1280, height: 900, via: 'test' }, errors: [] }
  },
}

/** The model: files by keyword, as a real one would from the page facts it is sent. */
const ai = {
  calls: 0,
  async generateObject(req: any) {
    this.calls++
    const facts = JSON.parse(req.user)
    const text = `${facts.title} ${facts.description}`.toLowerCase()
    const category = /recipe/.test(text) ? 'recreation/food' : /porn|adult/.test(text) ? 'adult' : 'computers/software'
    const object = req.schema({
      short: `${facts.title}: ${facts.description}.`,
      long: `${facts.title} is a site about ${facts.description}. It is described here from its own homepage — written by a test.`,
      category,
      tags: ['test', 'Example Tag'],
      quality: 80,
      spam: false,
      reason: 'a real site',
    })
    return { object, provider: 'c0mpute', model: 'test-4b' }
  },
}

function world() {
  const listings = new Listings(':memory:')
  const sites = new DirectorySites(listings.db, Date.now, 0)
  sites.add({ name: 'Listed', url: 'https://listed-already.com/', description: 'Already here', path: 'computers/software', source: 'saasrow' })
  const directory = new Directory({ hosts: () => ['seo.rank.pit.world'], sites })
  const shotsDir = mkdtempSync(join(tmpdir(), 'pit-shots-'))
  const published: Array<[string, string]> = []
  const bulk = createDirectoryBulk({
    sites,
    known: (host) => directory.knows(host),
    shotsDir,
    dbPath: ':memory:',
    fetcher: fetcher as any,
    screenshot,
    ai,
    reputation: false,
    pollMs: 20,
    fetchIcon: async () => ({ bytes: ICO, mime: 'image/x-icon' }),
    published: (siteUrl, listingUrl) => published.push([siteUrl, listingUrl]),
  })
  return { listings, sites, directory, shotsDir, published, bulk }
}

describe('bulk submit: the adapter', () => {
  it('offers the model every leaf category and Adult, never New Arrivals', () => {
    const cats = directoryCategories()
    const leaves = CATEGORIES.filter((c) => c.slug !== 'new').flatMap((c) => c.subs.map((s) => `${c.slug}/${s.slug}`))
    expect(cats).toEqual([...leaves, 'adult'])
    expect(cats).toContain('computers/software')
    expect(cats.some((c) => c.startsWith('new/'))).toBe(false)
  })

  it('files anything adult under Adult only, and an unknown pick under New Arrivals', () => {
    expect(filePath({ adult: true, category: 'computers/software' })).toBe('adult')
    expect(filePath({ adult: false, category: 'adult' })).toBe('adult')
    expect(filePath({ adult: false, category: 'recreation/food' })).toBe('recreation/food')
    expect(filePath({ adult: false, category: 'made/up' })).toBe('new/unfiled')
  })

  it('names stored images by host, and only image types it serves', () => {
    expect(shotName('https://www.Example.com', 'screenshot', 'image/png')).toBe('example.com.png')
    expect(shotName('https://example.com', 'screenshot-og', 'image/jpeg')).toBe('example.com-og.jpg')
    expect(shotName('https://example.com', 'favicon', 'image/x-icon')).toBe('example.com-icon.ico')
    expect(shotName('https://example.com', 'favicon', 'image/svg+xml')).toBeNull()
    expect(shotName('not a host', 'screenshot', 'image/png')).toBeNull()
  })

  it('strips the inline style and script the CSP would block', () => {
    const html = cspSafeWidget('<style>.x{}</style><section><label style="position:absolute">D</label><script>alert(1)</script></section>')
    expect(html).not.toContain('<style')
    expect(html).not.toContain('style=')
    expect(html).not.toContain('alert(1)')
    expect(html).toContain('<script src="/directory/submit.js"></script>')
  })
})

describe('bulk submit: the pipeline', () => {
  it('validates, scans, describes, screenshots and files each domain on its own', async () => {
    const { sites, shotsDir, published, bulk } = world()
    const r = await bulk.submit('goodtool.dev\nhttps://cookbook.blog/path, velvet-studio.com listed-already.com nosuch.site', { ip: '203.0.113.9' })
    expect(r.accepted).toBe(5)
    await bulk.drain({ timeoutMs: 20_000 })
    const status = (await bulk.status(r.batchId))!
    const by = Object.fromEntries(status.items.map((i) => [i.origin, i]))
    expect(status.finished).toBe(true)

    // A normal site: filed in the model's subcategory, with its screenshot, favicon and long description served from pit.world.
    expect(by['https://goodtool.dev']!.state).toBe('done')
    expect(by['https://goodtool.dev']!.url).toBe('https://pit.world/directory/site/goodtool.dev')
    const tool = sites.get('goodtool.dev')!
    expect(tool).toMatchObject({ path: 'computers/software', source: 'bulk', shot: '/directory/shots/goodtool.dev.png', icon: '/directory/shots/goodtool.dev-icon.ico' })
    expect(tool.about).toContain('GoodTool')
    expect(tool.details).toContain('renaming files')
    expect(tool.details).not.toContain('—')
    expect(tool.tags).toEqual(['test', 'example-tag'])
    expect(readFileSync(join(shotsDir, 'goodtool.dev.png'))).toEqual(Buffer.from(PNG))
    expect(existsSync(join(shotsDir, 'goodtool.dev-icon.ico'))).toBe(true)
    expect(sites.get('cookbook.blog')!.path).toBe('recreation/food')

    // Adult: filed under Adult and nowhere else; never handed to the crawler or IndexNow.
    expect(by['https://velvet-studio.com']!.state).toBe('done')
    expect(sites.get('velvet-studio.com')!.path).toBe('adult')
    expect(sites.all().some((s) => s.host === 'velvet-studio.com')).toBe(false)
    expect(published.map(([u]) => u).sort()).toEqual(['https://cookbook.blog/', 'https://goodtool.dev/'])
    expect(published.find(([u]) => u === 'https://goodtool.dev/')![1]).toBe('https://pit.world/directory/site/goodtool.dev')

    // Already listed, and a site that does not answer: rejected with the reason.
    expect(by['https://listed-already.com']!.state).toBe('rejected')
    expect(by['https://listed-already.com']!.reason).toContain('already listed')
    expect(by['https://nosuch.site']!.state).toBe('rejected')
    expect(by['https://nosuch.site']!.reason).toContain('HTTP 404')
    await bulk.stop()
  })

  it('caps anonymous callers at 50 a day per IP and members at 1,000; admins have no cap', async () => {
    const store = uncappedAdmins(sqliteStore(new Database(':memory:')))
    const { sites, shotsDir } = world()
    const bulk = createDirectoryBulk({ sites, shotsDir, dbPath: ':memory:', store, fetcher: fetcher as any, screenshot: false, ai, reputation: false })
    const many = (n: number, tag: string) => Array.from({ length: n }, (_, i) => `site${i}-${tag}.com`).join('\n')
    const anon = await bulk.submit(many(60, 'a'), { ip: '198.51.100.1' })
    expect(anon.accepted).toBe(BULK_CAPS.anonymous)
    expect(anon.truncated).toBe(10)
    await expect(bulk.submit('one-more.com', { ip: '198.51.100.1' })).rejects.toThrow(/daily limit of 50/)
    // Another address has its own allowance.
    expect((await bulk.submit('other-ip.com', { ip: '198.51.100.2' })).accepted).toBe(1)
    expect(bulk.limits.perAccountPerDay).toBe(BULK_CAPS.member)
    const admin = await bulk.submit(many(1000, 'b'), { account: 'admin:did:key:x' })
    expect(admin.accepted).toBe(1000)
    expect((await bulk.submit(many(1000, 'c'), { account: 'admin:did:key:x' })).accepted).toBe(1000)
    await bulk.stop()
  })
})

describe('bulk submit: the routes', () => {
  function app() {
    const w = world()
    const accounts = new Accounts(':memory:')
    const me = accounts.signIn({ sub: 'did:key:member', name: 'Member' })
    const token = accounts.createToken(me.id, 'test')
    const crawled: string[] = []
    const server = createApp({
      keys: {},
      crawlerUrl: 'http://crawler.test',
      fetch: (async (input: any, init?: any) => {
        if (String(input).startsWith('http://crawler.test/api/v1/submit')) crawled.push(...JSON.parse(init.body).urls)
        return Response.json({ queued: 1 })
      }) as unknown as typeof fetch,
      directory: w.directory,
      directorySites: w.sites,
      listings: w.listings,
      bulk: w.bulk,
      bulkShotsDir: w.shotsDir,
      accounts: { accounts, site: 'https://pit.world', coinpay: null, bridgeKey: null, admins: [] },
      adminToken: 'admin-token-for-tests',
    })
    const req = (path: string, init: RequestInit = {}) => server.request(path, init, { ip: '203.0.113.9' })
    return { ...w, req, crawled, token }
  }

  it('serves the paste page inside pit.world, with no inline script or style', async () => {
    const { req, bulk } = app()
    const res = await req('/directory/submit')
    expect(res.status).toBe(200)
    const html = await res.text()
    expect(html).toContain('class="bulk-submit"')
    expect(html).toContain('data-action="/api/submit/bulk"')
    expect(html).toContain('<script src="/directory/submit.js"></script>')
    expect(html).toContain('<link rel="stylesheet" href="/directory/submit.css">')
    expect(html.slice(html.indexOf('<section class="bulk-submit"'), html.indexOf('</section>'))).not.toMatch(/<script>|<style/)
    expect(html).toContain('pit directory submit')
    expect((await req('/directory/submit.js')).headers.get('content-type')).toContain('javascript')
    expect(await (await req('/directory/submit.css')).text()).toContain('--bs-accent:var(--accent)')
    // The directory links to it.
    expect(await (await req('/directory')).text()).toContain('href="/directory/submit"')
    await bulk.stop()
  })

  it('takes a paste, files it, and shows the listing with its screenshot', async () => {
    const { req, bulk, sites } = app()
    const res = await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domains: 'goodtool.dev' }) })
    expect(res.status).toBe(202)
    const { batchId, accepted } = (await res.json()) as any
    expect(accepted).toBe(1)
    await bulk.drain({ timeoutMs: 20_000 })
    const status = (await (await req(`/api/submit/bulk/${batchId}`)).json()) as any
    expect(status.items[0]).toMatchObject({ state: 'done', url: 'https://pit.world/directory/site/goodtool.dev', category: 'computers/software', screenshot: '/directory/shots/goodtool.dev.png' })
    expect(sites.get('goodtool.dev')!.path).toBe('computers/software')

    const listing = await (await req('/directory/site/goodtool.dev')).text()
    expect(listing).toContain('src="/directory/shots/goodtool.dev.png"')
    expect(listing).toContain('Computers &amp; Internet</a> &gt; <a href="/directory/computers/software">Software')
    expect(listing).toContain('renaming files')
    const sub = await (await req('/directory/computers/software')).text()
    expect(sub).toContain('href="/directory/site/goodtool.dev"')
    const shot = await req('/directory/shots/goodtool.dev.png')
    expect(shot.status).toBe(200)
    expect(shot.headers.get('content-type')).toBe('image/png')
    expect((await req('/directory/shots/..%2Fetc.png')).status).toBe(404)
    await bulk.stop()
  })

  it('keeps adult listings and their pictures from anonymous visitors', async () => {
    const { req, bulk } = app()
    await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ domains: 'velvet-studio.com' }) })
    await bulk.drain({ timeoutMs: 20_000 })
    expect((await req('/directory/site/velvet-studio.com')).status).toBe(404)
    expect((await req('/directory/shots/velvet-studio.com.png')).status).toBe(404)
    expect(await (await req('/directory/new')).text()).not.toContain('velvet-studio.com')
    await bulk.stop()
  })

  it('refuses a bearer token that is neither an account nor the admin token', async () => {
    const { req, bulk, token } = app()
    const asMember = await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` }, body: JSON.stringify({ domains: 'cookbook.blog' }) })
    expect(asMember.status).toBe(202)
    const bad = await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer nope' }, body: JSON.stringify({ domains: 'goodtool.dev' }) })
    expect(bad.status).toBe(401)
    const admin = await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer admin-token-for-tests' }, body: JSON.stringify({ domains: 'goodtool.dev' }) })
    expect(admin.status).toBe(202)
    await bulk.stop()
  })

  /** Poll a guided submission until its one item reaches `until`. */
  async function waitFor(req: (path: string) => Response | Promise<Response>, batchId: string, until: (item: any) => boolean) {
    for (let i = 0; i < 400; i++) {
      const body = (await (await req(`/api/submit/bulk/${batchId}`)).json()) as any
      if (body.items?.[0] && until(body.items[0])) return body
      await new Promise((r) => setTimeout(r, 25))
    }
    throw new Error('guided submission never got there')
  }

  it('serves the guided page: five steps, no inline script or style, and its own CSS and script', async () => {
    const { req, bulk } = app()
    const res = await req('/directory/submit/guided')
    expect(res.status).toBe(200)
    const html = await res.text()
    const steps = [...html.matchAll(/<li data-step="([a-z]+)"/g)].map((m) => m[1])
    expect(steps).toEqual(['website', 'screenshot', 'review', 'badge', 'live'])
    expect(html).toContain('data-action="/api/submit/bulk"')
    expect(html).toContain('data-site="pit.world"')
    expect(html).toContain('<link rel="stylesheet" href="/directory/submit/guided.css">')
    const section = html.slice(html.indexOf('<section class="guided-submit"'), html.indexOf('</section>'))
    expect(section).toContain('<script src="/directory/submit/guided.js"></script>')
    expect(section).not.toMatch(/<script>|<style|<template/)
    const js = await (await req('/directory/submit/guided.js')).text()
    expect(js).toContain('pfShareInit()')
    expect(js).not.toContain("createElement('script')")
    expect(await (await req('/directory/submit/guided.css')).text()).toContain('.guided-submit{--bs-accent:var(--accent)')
    // The package's own page (inline script, refused by the CSP) sends people to ours.
    const pkg = await req('/api/submit/bulk/guided')
    expect(pkg.status).toBe(301)
    expect(pkg.headers.get('location')).toBe('/directory/submit/guided')
    // The directory offers it first, and bulk next to it.
    const home = await (await req('/directory')).text()
    expect(home).toContain('href="/directory/submit/guided"')
    expect(home).toContain('href="/directory/submit"')
    await bulk.stop()
  })

  it('guided: holds the listing for review, publishes the edits, and the listing carries share links', async () => {
    const { req, bulk, sites } = app()
    const res = await req('/api/submit/bulk', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-host': 'evil.example', 'x-forwarded-proto': 'https' },
      body: JSON.stringify({ url: 'https://goodtool.dev', review: true }),
    })
    expect(res.status).toBe(202)
    const { batchId, statusUrl } = (await res.json()) as any
    // Status links always name pit.world, whatever host the relay forwarded.
    expect(statusUrl).toBe(`https://pit.world/api/submit/bulk/${batchId}`)
    const held = await waitFor(req, batchId, (it) => it.awaiting === 'review')
    expect(held.items[0].review.category).toBe('computers/software')
    expect(held.guided.badge.html).toContain('https://pit.world/directory/site/goodtool.dev')
    expect(held.guided.categories).toContain('recreation/food')
    expect(sites.get('goodtool.dev')).toBeNull()

    const done = await req(`/api/submit/bulk/${batchId}/review`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: 'GoodTool Renamer', category: 'computers/software' }),
    })
    expect(done.status).toBeLessThan(300)
    await waitFor(req, batchId, (it) => it.state === 'done')
    expect(sites.get('goodtool.dev')!.name).toBe('GoodTool Renamer')

    const page = await (await req('/directory/site/goodtool.dev')).text()
    expect(page).toContain('<link rel="stylesheet" href="/share.css">')
    expect(page).toContain('<script src="/share.js" defer></script>')
    expect(page).toContain('class="pf-share"')
    expect(page).toContain('https://social.w3bs.org/intent/compose?text=')
    expect(page).toContain(encodeURIComponent('GoodTool Renamer, found on pit.world https://pit.world/directory/site/goodtool.dev'))
    expect(page).toContain('https://bsky.app/intent/compose?text=')
    expect(page).toContain('https://x.com/intent/post?')
    expect((await req('/share.js')).headers.get('content-type')).toContain('javascript')
    expect(await (await req('/share.css')).text()).toContain('.pf-share')
    await bulk.stop()
  })

  it('guided: a withdrawn submission is never filed', async () => {
    const { req, bulk, sites } = app()
    const res = await req('/api/submit/bulk', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://cookbook.blog', review: true }) })
    const { batchId } = (await res.json()) as any
    await waitFor(req, batchId, (it) => it.awaiting === 'review')
    const gone = await req(`/api/submit/bulk/${batchId}/withdraw`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })
    expect(gone.status).toBeLessThan(300)
    const after = await waitFor(req, batchId, (it) => it.state !== 'queued' || !it.awaiting)
    expect(after.items[0].state).not.toBe('done')
    expect(sites.get('cookbook.blog')).toBeNull()
    await bulk.stop()
  })
})

describe('guided submit: pieces', () => {
  it('turns the inline share script into a call the CSP allows', () => {
    const { GUIDED_SCRIPT } = guidedUi as unknown as { GUIDED_SCRIPT: string }
    const js = guidedScript(GUIDED_SCRIPT, SHARE_SCRIPT)
    expect(js.startsWith('const pfShareInit=(()=>{')).toBe(true)
    expect(js).not.toContain('sc.textContent')
    expect(() => guidedScript('(()=>{})()', SHARE_SCRIPT)).toThrow(/INLINE_SHARE/)
    expect(cspSafeGuided('<style>.a{}</style><section><template class="gs-share-js">x</template><script>go()</script></section>')).toBe('<section><script src="/directory/submit/guided.js"></script></section>')
  })

  it('badges link back to the listing, and are never required', () => {
    const b = directoryBadge('https://pit.world/')
    expect(b.required).toBe(false)
    expect(b.html({ origin: 'https://www.goodtool.dev' })).toBe('<a href="https://pit.world/directory/site/goodtool.dev" target="_blank" rel="noopener">Listed on the pit.world Directory</a>')
    expect(b.html(null)).toContain('href="https://pit.world/directory"')
  })
})
