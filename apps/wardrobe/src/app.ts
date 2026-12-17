import {Hono} from 'hono'
import {readFile} from 'node:fs/promises'
import {createRequire} from 'node:module'
import {timingSafeEqual} from 'node:crypto'
import {Fault, isKey, isUuid, sha, uid, VERSION, NAME} from './core.ts'
import {Social} from './social.ts'
import {Accounts, isSession, type Config} from './auth.ts'
import type {Db} from './db.ts'
import {call, describe, affiliates, compare, searchWords, matchProducts, type Ctx} from './tools.ts'
import {rpc} from './rpc.ts'
import {buyLink, STORES, type Affiliates, type StoreId} from './stores.ts'
import * as pages from './pages.ts'

const require = createRequire(import.meta.url)
const STATIC: Record<string, string> = {
  'style.css': 'text/css; charset=utf-8', 'app.js': 'text/javascript; charset=utf-8', 'site.js': 'text/javascript; charset=utf-8', 'sw.js': 'text/javascript; charset=utf-8',
  'manifest.webmanifest': 'application/manifest+json', 'icon.svg': 'image/svg+xml', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
  'wardrobe-cli.tgz': 'application/gzip', 'llms.txt': 'text/plain; charset=utf-8',
}
// The house stylesheets, served from the installed packages so pages need no build step.
const VENDOR: Record<string, Record<string, string>> = {
  css: Object.fromEntries(['profullstack.css', 'tokens.css', 'widgets.css', 'platform.css'].map(f => [f, '@profullstack/css/css/' + f])),
  modern: Object.fromEntries(['modern.css', 'functions.css'].map(f => [f, '@profullstack/modern-css/' + f])),
}

export type Options = {origin: string; house?: Affiliates; adminKey?: string; ai?: Ctx['ai']; similar?: Ctx['similar']; catalog?: Ctx['catalog']; accounts?: Config; houseHandles?: string[]; keepMs?: number; footer?: () => Promise<string>}

export function build(db: Db, o: Options) {
  const app = new Hono(), house = o.house ?? {}, social = new Social(db.run, o.accounts?.house ?? o.houseHandles ?? []), accounts = o.accounts ? new Accounts(db.run, o.accounts, o.origin) : undefined
  const footer = async () => { try { return (await o.footer?.()) ?? '' } catch { return '' } }
  // Closet lookups are cached briefly so the editor is not one extra query per request.
  const seen = new Map<string, {at: number; closet: any}>()
  const closetOf = async (header: string | undefined) => {
    const key = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!key) return null
    if (!isKey(key) && !isSession(key)) throw new Fault(401, 'That is not a closet key or a sign-in token. Sign in again at /closet.')
    const hit = seen.get(key)
    if (hit && Date.now() - hit.at < 30_000) return hit.closet
    const closet = isSession(key) ? await db.closetBySession(key) : await db.closetByKey(key)
    if (!closet) throw new Fault(401, isSession(key) ? 'That sign-in has ended. Sign in again at /closet.' : 'No closet has that key.')
    if (seen.size > 5000) seen.clear()
    seen.set(key, {at: Date.now(), closet})
    return closet
  }
  const ctx = async (c: any): Promise<Ctx> => ({db, social, accounts, origin: o.origin, house, ai: o.ai, similar: o.similar, catalog: o.catalog, closet: await closetOf(c.req.header('authorization'))})
  const body = async (c: any) => {
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) throw new Fault(415, 'Send application/json.')
    try { const v = await c.req.json(); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v } catch { throw new Fault(400, 'Send a JSON object.') }
  }
  const ip = (c: any) => c.req.header('x-pit-ip') || c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
  // Closets are free and need no account, so making them (and asking stores about links) is limited per address.
  const limiter = (max: number, windowMs: number) => {
    const hits = new Map<string, number[]>()
    return (who: string) => {
      const now = Date.now(), recent = (hits.get(who) ?? []).filter(t => now - t < windowMs)
      if (recent.length >= max) return false
      if (hits.size > 20000) hits.clear()
      hits.set(who, [...recent, now]); return true
    }
  }
  const allowCreate = limiter(10, 864e5), allowLookup = limiter(60, 36e5), allowAi = limiter(20, 36e5)
  // A page view or buy click counts once per visitor per hour, so a refresh does not inflate the numbers.
  const counted = new Map<string, number>()
  const fresh = (c: any, what: string) => {
    if (/bot|crawl|spider|preview|slurp|facebookexternalhit|curl|wget|python|headless/i.test(c.req.header('user-agent') ?? '')) return false
    const k = sha(ip(c) + what).slice(0, 24), now = Date.now()
    if (now - (counted.get(k) ?? 0) < 36e5) return false
    if (counted.size > 50000) counted.clear()
    counted.set(k, now); return true
  }

  app.onError((e, c) => {
    if (!(e instanceof Fault)) console.error('request failed', c.req.method, c.req.path, e)
    return c.json({error: e instanceof Fault ? e.message : 'That did not work on our side. Try again in a moment.'}, (e instanceof Fault ? e.status : 500) as any)
  })
  app.use('*', async (c, next) => {
    const embed = c.req.path.startsWith('/embed/')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin'); c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Security-Policy', `default-src 'self'; script-src 'self' https://crawlproof.com; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self' https://crawlproof.com; object-src 'none'; base-uri 'self'; frame-ancestors ${embed ? '*' : "'none'"}; form-action 'self' https://pit.world`)
    if (c.req.path.startsWith('/api/') || c.req.path === '/mcp' || c.req.path.startsWith('/go/')) c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/healthz', c => c.json({ok: true, version: VERSION}))

  // Addresses people type or get sent: a trailing slash, and the usual names for a sign-in page.
  app.use('*', async (c, next) => {
    const path = c.req.path
    if (path.length > 1 && path.endsWith('/') && c.req.method === 'GET') return c.redirect(path.replace(/\/+$/, '') + (new URL(c.req.url).search || ''), 301)
    if (c.req.method === 'GET' && /^\/[A-Za-z-]+$/.test(path) && path !== path.toLowerCase()) return c.redirect(path.toLowerCase() + (new URL(c.req.url).search || ''), 301)
    await next()
  })
  for (const p of ['/login', '/signin', '/sign-in', '/signup', '/sign-up', '/account', '/me']) app.get(p, c => c.redirect('/closet', 302))
  for (const p of ['/leaderboards', '/leaders', '/rank', '/ranking', '/rankings', '/top']) app.get(p, c => c.redirect('/leaderboard', 302))

  // API. Every action is a tool.
  app.post('/api/v1/closets', async c => {
    if (!allowCreate(ip(c))) throw new Fault(429, 'Too many new closets from this address today. Use one you already made, or try tomorrow.')
    const b = await body(c)
    if (accounts) {
      // New closets belong to a CoinPay account: the ticket is what the sign-in handed back, and proves who is asking.
      const t = accounts.open(b.ticket, 'signup')
      if (!t) throw new Fault(401, `Sign in with CoinPay first: open ${o.origin}/closet, or run "wardrobe login".`)
      const made = await db.createCloset(b, t.sub as string).catch(e => { if (e instanceof Fault) throw e; throw new Fault(409, 'That CoinPay account already has a closet. Sign in again.') })
      await social.award(made.id, 'join', 'join')
      return c.json({id: made.id, handle: made.handle, name: made.name, key: await accounts.session(made.id), account: 'coinpay', url: `${o.origin}/u/${made.handle}`}, 201)
    }
    const made = await db.createCloset(b)
    await social.award(made.id, 'join', 'join')
    return c.json({...made, url: `${o.origin}/u/${made.handle}`, note: 'Keep this key. It is the only way into the closet and it is not shown again.'}, 201)
  })

  // Sign in with CoinPay. The browser flow ends by handing the session to the page in the URL fragment, which is never sent to a server.
  const to = (c: any, hash: string) => { c.header('Cache-Control', 'no-store'); c.header('Referrer-Policy', 'no-referrer'); return c.redirect('/closet#' + hash, 302) }
  app.get('/auth/coinpay', c => {
    if (!accounts) return c.redirect('/closet', 302)
    const s = accounts.start(c.req.query('link'))
    c.header('Set-Cookie', s.cookie); c.header('Cache-Control', 'no-store')
    return c.redirect(s.url, 302)
  })
  app.get('/api/v1/coinpay/oauth/callback', async c => {
    if (!accounts) return c.notFound()
    c.header('Set-Cookie', 'wd_oauth=; Path=/api/v1/coinpay/oauth; Max-Age=0; HttpOnly; Secure; SameSite=Lax')
    try {
      const r = await accounts.finish({code: c.req.query('code'), state: c.req.query('state'), error: c.req.query('error')}, c.req.header('cookie'))
      if (r.kind === 'linked') seen.clear()
      return to(c, r.kind === 'session' ? 'session=' + r.token : r.kind === 'signup' ? 'signup=' + r.ticket : 'linked=1')
    } catch (e) {
      if (!(e instanceof Fault)) console.error('oauth callback failed', e)
      return to(c, 'error=' + encodeURIComponent(e instanceof Fault ? e.message : 'The sign-in did not work. Try again.'))
    }
  })
  // The same sign-in for the command line: it shows a code, the person approves it at CoinPay, the CLI asks until it is done.
  app.post('/api/v1/cli/login', async c => {
    if (!accounts) throw new Fault(404, 'CoinPay sign-in is not switched on here. Use a closet key.')
    if (!allowLookup(ip(c))) throw new Fault(429, 'Too many sign-ins from this address. Give it a little while.')
    return c.json(await accounts.deviceStart())
  })
  app.post('/api/v1/cli/token', async c => {
    if (!accounts) throw new Fault(404, 'CoinPay sign-in is not switched on here.')
    const r = await accounts.devicePoll((await body(c)).ticket)
    if (r.kind === 'pending') return c.json({pending: true, slower: r.slower}, 202)
    return c.json(r.kind === 'session' ? {key: r.token, handle: r.handle} : {need_handle: true, ticket: r.ticket})
  })
  app.post('/api/v1/signout', async c => {
    const token = c.req.header('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!accounts || !isSession(token)) throw new Fault(400, 'Nothing to sign out: closet keys do not expire. Remove the key from this device instead.')
    seen.delete(token)
    return c.json(await accounts.signOut(token))
  })
  app.delete('/api/v1/closet', async c => {
    const x = await ctx(c)
    if (!x.closet) throw new Fault(401, 'This needs your closet key.')
    if ((await body(c)).confirm !== x.closet.handle) throw new Fault(400, 'To delete the closet and every wardrobe in it, send {"confirm": "<your handle>"}.')
    seen.clear()
    return c.json(await db.deleteCloset(x.closet.id))
  })
  app.get('/api/v1', c => c.json({name: `${NAME} API`, version: VERSION, docs: o.origin + '/help#api', mcp: o.origin + '/mcp', tools: o.origin + '/api/v1/tools', sign_in: accounts ? 'coinpay' : 'key', create_closet: 'POST /api/v1/closets {"handle": "you", "name": "You"}'}))
  app.get('/api/v1/tools', c => c.json({tools: describe()}))
  app.post('/api/v1/tools/:name', async c => {
    const name = c.req.param('name')
    if ((name === 'preview_link' || name === 'add_item' || name === 'search_products') && !allowLookup(ip(c))) throw new Fault(429, 'That is a lot of links in one hour. Give it a little while.')
    if ((name === 'write_caption' || name === 'draft_wardrobe') && !allowAi(ip(c))) throw new Fault(429, 'That is a lot of AI drafts in one hour. Give it a little while.')
    const x = await ctx(c), result = await call(x, name, await body(c))
    if (name === 'update_closet') seen.clear()
    return c.json({result})
  })
  app.get('/api/v1/explore', async c => c.json(await call(await ctx(c), 'explore', {q: c.req.query('q'), sort: c.req.query('sort')})))
  app.get('/api/v1/wardrobes/:slug', async c => c.json(await call(await ctx(c), 'get_wardrobe', {wardrobe: c.req.param('slug')})))
  app.get('/api/v1/bookmarklet', c => c.json({href: pages.bookmarklet(o.origin)}))
  // Operator: find real products for the idea pieces of any wardrobe (the owner can do the same with match_products).
  app.post('/api/v1/admin/match', async c => {
    const given = Buffer.from(sha(c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '')), want = Buffer.from(sha(o.adminKey ?? ''))
    if (!o.adminKey || !timingSafeEqual(given, want)) throw new Fault(403, 'Not allowed.')
    const w = await db.publicWardrobe(String((await body(c)).slug ?? ''))
    if (!w) throw new Fault(404, 'No public wardrobe with that slug.')
    return c.json(await matchProducts({db, social, accounts, origin: o.origin, house, ai: o.ai, similar: o.similar, catalog: o.catalog, closet: null}, w.closet, w.id))
  })
  app.post('/api/v1/admin/hide', async c => {
    const given = Buffer.from(sha(c.req.header('authorization')?.replace(/^Bearer\s+/i, '') ?? '')), want = Buffer.from(sha(o.adminKey ?? ''))
    if (!o.adminKey || !timingSafeEqual(given, want)) throw new Fault(403, 'Not allowed.')
    const b = await body(c)
    return c.json(await db.hide(b.handle, b.hidden !== false))
  })

  // MCP (streamable HTTP, stateless).
  app.post('/mcp', async c => {
    let msg; try { msg = await c.req.json() } catch { return c.json({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}, 400) }
    let x: Ctx
    try { x = await ctx(c) } catch (e) { return c.json({jsonrpc: '2.0', id: msg?.id ?? null, error: {code: -32001, message: e instanceof Fault ? e.message : 'Unauthorized'}}, 401) }
    const result = await rpc(msg, x)
    return result ? c.json(result) : c.body(null, 202)
  })
  app.get('/mcp', c => c.body(null, 405))

  // A shopper pressed Buy: count it, then send them to the store.
  app.get('/go/:id', async c => {
    const id = c.req.param('id')
    // Crawlers and a second press within the hour are sent on without being counted.
    const offer = c.req.query('o'), search = c.req.query('s')
    // ?o= is the same piece at another store; ?s= opens a search for the piece at a store.
    const counted = fresh(c, 'go' + (offer ?? id + (search ?? '')))
    const hit = !isUuid(id) ? null : offer ? (isUuid(offer) ? await db.clickOffer(id, offer, counted) : null) : await db.click(id, counted)
    if (hit && counted) social.award(hit.closet, 'click', uid()).catch(() => {})
    if (hit && search) {
      if (!(search in STORES)) return c.html(pages.notFoundPage('No such store', 'Compare links go to Amazon, Walmart, Target and eBay.', await footer()), 404)
      c.header('X-Robots-Tag', 'noindex, nofollow')
      return c.redirect(buyLink(search, STORES[search as StoreId].search(searchWords(hit.title)), affiliates(house, hit.amazon_tag)).href, 302)
    }
    if (!hit) return c.html(pages.notFoundPage('That item is gone', 'The wardrobe it was in has been removed or made private.', await footer()), 404)
    c.header('X-Robots-Tag', 'noindex, nofollow')
    return c.redirect(buyLink(hit.store, hit.url, affiliates(house, hit.amazon_tag)).href, 302)
  })

  // Pages.
  // The week's leaderboard and each curator's standing appear on many pages, so they are read at most once a minute.
  const kept = new Map<string, {at: number; v: any}>()
  const briefly = async <T>(key: string, make: () => Promise<T>): Promise<T | undefined> => {
    const hit = kept.get(key)
    if (hit && Date.now() - hit.at < (o.keepMs ?? 60_000)) return hit.v
    const v = await make().catch(() => undefined)
    if (kept.size > 5000) kept.clear()
    if (v !== undefined) kept.set(key, {at: Date.now(), v})
    return v ?? hit?.v
  }
  const board = () => briefly('board', () => social.leaderboard('week'))
  app.get('/', async c => { c.header('Cache-Control', 'public, max-age=120'); return c.html(pages.homePage((await db.explore({limit: 8, sort: 'hot'})), {origin: o.origin, footer: await footer(), board: await board()})) })
  app.get('/explore', async c => {
    const q = (c.req.query('q') ?? '').trim().slice(0, 80), sort = ['hot', 'top', 'newest', 'popular'].includes(c.req.query('sort') ?? '') ? c.req.query('sort')! : 'hot'
    c.header('Cache-Control', 'public, max-age=60')
    return c.html(pages.explorePage(await db.explore({q, sort}), q, sort, {origin: o.origin, footer: await footer(), board: await board()}))
  })
  const wardrobe = async (c: any) => /^[a-z0-9-]{3,60}$/.test(c.req.param('slug')) ? db.publicWardrobe(c.req.param('slug')) : null
  app.get('/w/:slug', async c => {
    const w = await wardrobe(c)
    if (!w) return c.html(pages.notFoundPage('No such wardrobe', 'It may have been deleted or made private by the person who made it.', await footer()), 404)
    if (fresh(c, 'view' + w.id)) db.viewed(w.id)
    const [photos, comments] = await Promise.all([social.photos(w.id), social.comments(w.id)])
    const standing = await briefly('standing:' + w.closet, () => social.standing(w.closet))
    return c.html(pages.wardrobePage({...w, photos, comments, standing}, {origin: o.origin, footer: await footer(), house}))
  })
  app.get('/compare/:id', async c => {
    const id = c.req.param('id')
    if (!isUuid(id)) return c.html(pages.notFoundPage('No such piece', 'That compare link is not complete.', await footer()), 404)
    let d
    // The similar-items lookup is metered, so one address gets a fair share of it and the rest see the listed stores only.
    try { d = await compare({...(await ctx(c)), similar: allowLookup(ip(c)) ? o.similar : undefined}, id) }
    catch (e) { if (e instanceof Fault && e.status === 404) return c.html(pages.notFoundPage('That piece is gone', 'The wardrobe it was in has been removed or made private.', await footer()), 404); throw e }
    c.header('X-Robots-Tag', 'noindex'); c.header('Cache-Control', 'private, max-age=60')
    return c.html(pages.comparePage(d, {origin: o.origin, footer: await footer()}))
  })
  app.get('/embed/:slug', async c => {
    const w = await wardrobe(c)
    if (!w) return c.text('This wardrobe is no longer available.', 404)
    return c.html(pages.embedPage(w, {origin: o.origin}))
  })
  app.get('/u/:handle', async c => {
    const h = c.req.param('handle').replace(/^@/, '').toLowerCase()
    const closet = /^[a-z0-9_]{3,24}$/.test(h) ? await db.publicCloset(h) : null
    if (!closet) return c.html(pages.notFoundPage('No such closet', 'Nobody has that handle.', await footer()), 404)
    return c.html(pages.closetPage({...closet, standing: await social.standing(closet.id)}, {origin: o.origin, footer: await footer()}))
  })
  app.get('/leaderboard', async c => {
    const period = c.req.query('period') === 'all' ? 'all' : 'week'
    c.header('Cache-Control', 'public, max-age=60')
    return c.html(pages.leaderboardPage(await social.leaderboard(period), {origin: o.origin, footer: await footer()}))
  })
  app.get('/photo/:id', async c => {
    const id = c.req.param('id').replace(/\.(jpe?g|png|webp)$/i, '')
    const p = isUuid(id) ? await social.photo(id) : null
    if (!p) return c.notFound()
    return c.body(p.bytes, 200, {'content-type': p.type, 'cache-control': 'public, max-age=31536000, immutable', 'content-security-policy': "default-src 'none'"})
  })
  app.get('/closet', async c => c.html(pages.appPage({footer: await footer()})))
  app.get('/add', async c => c.html(pages.appPage({footer: '', add: true})))
  app.get('/help', async c => { c.header('Cache-Control', 'public, max-age=600'); return c.html(pages.helpPage({origin: o.origin, footer: await footer()})) })
  app.get('/help.html', c => c.redirect('/help', 301))

  app.get('/robots.txt', c => c.text(`User-agent: *\nAllow: /\nDisallow: /go/\nDisallow: /compare/\nDisallow: /api/\nDisallow: /closet\nDisallow: /add\nDisallow: /embed/\n\nSitemap: ${o.origin}/sitemap.xml\n`))
  app.get('/sitemap.xml', async c => {
    const rows = await db.sitemap(), handles = [...new Set(rows.map(r => r.handle))]
    const url = (loc: string, mod?: string) => `<url><loc>${o.origin}${loc}</loc>${mod ? `<lastmod>${new Date(mod).toISOString().slice(0, 10)}</lastmod>` : ''}</url>`
    c.header('Cache-Control', 'public, max-age=900')
    return c.body(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${['/', '/explore', '/leaderboard', '/help'].map(p => url(p)).join('')}${rows.map(r => url('/w/' + r.slug, r.updated_at)).join('')}${handles.map(h => url('/u/' + h)).join('')}</urlset>`, 200, {'content-type': 'application/xml; charset=utf-8'})
  })
  app.get('/vendor/:pkg/:file', async c => {
    const spec = VENDOR[c.req.param('pkg')]?.[c.req.param('file')]
    if (!spec) return c.notFound()
    // The CSS packages only export their entry points, so the sibling files are found next to the entry.
    const entry = require.resolve(c.req.param('pkg') === 'css' ? '@profullstack/css' : '@profullstack/modern-css')
    c.header('Cache-Control', 'public, max-age=86400')
    return c.body(await readFile(new URL(spec.split('/').pop()!, 'file://' + entry)), 200, {'content-type': 'text/css; charset=utf-8'})
  })
  app.get('/:file', async c => {
    const file = c.req.param('file'), type = STATIC[file]
    if (!type) return c.html(pages.notFoundPage('Page not found', 'There is nothing at this address.', await footer()), 404)
    try {
      c.header('Cache-Control', file === 'sw.js' || file === 'app.js' || file === 'site.js' || file === 'style.css' ? 'no-cache' : 'public, max-age=86400')
      return c.body(await readFile(new URL('../web/' + file, import.meta.url)), 200, {'content-type': type})
    } catch { return c.notFound() }
  })
  app.notFound(async c => c.req.path.startsWith('/api/') ? c.json({error: 'No such endpoint. See /api/v1.'}, 404) : c.html(pages.notFoundPage('Page not found', 'There is nothing at this address.', await footer()), 404))
  return app
}
