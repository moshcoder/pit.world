import {Hono} from 'hono'
import {readFile} from 'node:fs/promises'
import {Fault, isKey, uuid, VERSION} from './core.ts'
import {entities} from './model.ts'
import type {Db} from './db.ts'
import {call, describe, type Ctx} from './tools.ts'
import {rpc} from './rpc.ts'
import {openIndex, openListing} from './listing.ts'
import * as homes from './homes.ts'
import {searchPage, homePage, metrosPage, hubPage, shell} from './homes-pages.ts'
import {SeoIndex, OFFERS, STATE_NAMES, offerOfPath, cityPath, statePath, homePath, faq, faqLd, breadcrumbs, sitemapIndex, urlset, SITEMAP_HOMES, indexNow, indexNowKey, type Offer} from './seo.ts'
import {fairRent, cached} from './market.ts'
import {esc, slug} from './core.ts'
import {METROS} from './metros.ts'
import {area} from './neighborhood.ts'
import {latestApps, downloadBody} from './download.ts'
import {createRequire} from 'node:module'
const leaflet = (f: string) => createRequire(import.meta.url).resolve('leaflet/dist/' + f)

const STATIC: Record<string, string> = {
  'help.html': 'text/html; charset=utf-8', 'style.css': 'text/css', 'app.js': 'text/javascript', 'sw.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json', 'icon.svg': 'image/svg+xml', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
  'propman-cli.tgz': 'application/gzip', 'homes.js': 'text/javascript', 'install.sh': 'text/plain; charset=utf-8', 'llms.txt': 'text/plain; charset=utf-8',
}

export type Options = {origin: string; ai?: Ctx['ai']; footer?: () => Promise<string>; seo?: SeoIndex; warm?: boolean}

export function build(db: Db, o: Options) {
  const app = new Hono()
  const footer = async () => { try { return (await o.footer?.()) ?? '' } catch { return '' } }
  // Workspace lookups are cached briefly so a page load is not one extra query per request.
  const seen = new Map<string, {at: number; ws: any}>()
  const workspace = async (header: string | undefined) => {
    const key = header?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!key) return null
    if (!isKey(key)) throw new Fault(401, 'That is not a workspace key. Keys start with pm_.')
    const hit = seen.get(key)
    if (hit && Date.now() - hit.at < 60_000) return hit.ws
    const ws = await db.workspace(key)
    if (!ws) throw new Fault(401, 'No workspace has that key.')
    if (seen.size > 5000) seen.clear()
    seen.set(key, {at: Date.now(), ws})
    return ws
  }
  const ctx = async (c: any): Promise<Ctx> => ({db, origin: o.origin, ai: o.ai, ws: await workspace(c.req.header('authorization'))})
  const body = async (c: any) => {
    if (!c.req.header('content-type')?.toLowerCase().startsWith('application/json')) throw new Fault(415, 'Send application/json.')
    try { const v = await c.req.json(); if (!v || typeof v !== 'object' || Array.isArray(v)) throw 0; return v } catch { throw new Fault(400, 'Send a JSON object.') }
  }
  // New workspaces are free and need no account, so creation is rate limited per address.
  const made = new Map<string, number[]>()
  const allowCreate = (ip: string) => {
    const now = Date.now(), recent = (made.get(ip) ?? []).filter(t => now - t < 864e5)
    if (recent.length >= 10) return false
    if (made.size > 20000) made.clear()
    made.set(ip, [...recent, now]); return true
  }

  app.onError((e, c) => {
    if (!(e instanceof Fault)) console.error('request failed', c.req.method, c.req.path, e)
    return c.json({error: e instanceof Fault ? e.message : 'That did not work on our side. Try again in a moment.'}, (e instanceof Fault ? e.status : 500) as any)
  })
  app.use('*', async (c, next) => {
    c.header('Referrer-Policy', 'no-referrer'); c.header('X-Content-Type-Options', 'nosniff')
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self' https://nichedb.dev; frame-src https://crawlproof.com; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://pit.world")
    if (c.req.path.startsWith('/api/') || c.req.path === '/mcp') c.header('Cache-Control', 'no-store')
    await next()
  })

  app.get('/healthz', c => c.json({ok: true, version: VERSION}))

  // API. Every action is a tool; the record routes below are the same tools under REST names.
  app.post('/api/v1/workspaces', async c => {
    const ip = c.req.header('x-forwarded-for')?.split(',')[0].trim() || 'unknown'
    if (!allowCreate(ip)) throw new Fault(429, 'Too many new workspaces from this address today. Use one you already made, or try tomorrow.')
    const w = await db.createWorkspace((await body(c)).name)
    return c.json({...w, note: 'Keep this key. It is the only way into the workspace and it is not shown again.'}, 201)
  })
  app.get('/api/v1', c => c.json({name: 'Property Manager API', version: VERSION, docs: o.origin + '/help.html', mcp: o.origin + '/mcp', tools: o.origin + '/api/v1/tools', records: Object.keys(entities)}))
  app.get('/api/v1/tools', c => c.json({tools: describe()}))
  app.post('/api/v1/tools/:name', async c => c.json({result: await call(await ctx(c), c.req.param('name'), await body(c))}))
  app.get('/api/v1/summary', async c => c.json(await call(await ctx(c), 'summary', {})))
  for (const [name, e] of Object.entries(entities)) {
    app.get(`/api/v1/${name}`, async c => c.json(await call(await ctx(c), `list_${name}`, c.req.query())))
    app.post(`/api/v1/${name}`, async c => c.json(await call(await ctx(c), `add_${e.one}`, await body(c)), 201))
    app.get(`/api/v1/${name}/:id`, async c => { const x = await ctx(c); if (!x.ws) throw new Fault(401, 'This needs your workspace key.'); return c.json(await db.get(x.ws.id, name, c.req.param('id'))) })
    app.patch(`/api/v1/${name}/:id`, async c => c.json(await call(await ctx(c), `update_${e.one}`, {...(await body(c)), id: c.req.param('id')})))
    app.delete(`/api/v1/${name}/:id`, async c => c.json(await call(await ctx(c), 'delete_record', {type: e.one, id: c.req.param('id')})))
  }

  // MCP (streamable HTTP, stateless).
  app.post('/mcp', async c => {
    let msg; try { msg = await c.req.json() } catch { return c.json({jsonrpc: '2.0', id: null, error: {code: -32700, message: 'Parse error'}}, 400) }
    let x: Ctx
    try { x = await ctx(c) } catch (e) { return c.json({jsonrpc: '2.0', id: msg?.id ?? null, error: {code: -32001, message: e instanceof Fault ? e.message : 'Unauthorized'}}, 401) }
    const result = await rpc(msg, x)
    return result ? c.json(result) : c.body(null, 202)
  })
  app.get('/mcp', c => c.body(null, 405))

  // Public listings: an OpenListing index, one document per listing, and pages people can read.
  app.get('/.well-known/openlisting.json', async c => { c.header('Cache-Control', 'public, max-age=300'); c.header('Access-Control-Allow-Origin', '*'); return c.json(openIndex(o.origin, await db.listings())) })
  const own = () => db.listings()
  const ownOne = (id: string) => db.listing(id)
  // Every active listing, indexed in the background for the city pages, sitemaps and IndexNow.
  const idx = o.seo ?? new SeoIndex(own, o.warm ? paths => { indexNow(o.origin, paths) } : undefined)
  if (o.warm) { setTimeout(() => idx.ready().then(() => indexNow(o.origin, ['/listings', '/rentals', '/homes-for-sale', '/metros', ...idx.states('for-rent').map(([s]) => statePath('for-rent', s)), ...idx.states('for-sale').map(([s]) => statePath('for-sale', s))])).catch(() => {}), 2000); setInterval(() => idx.ready().catch(() => {}), 30 * 6e4) }
  const indexed = (status: string) => idx.list(status), known = (id: string) => idx.homes.get(id)
  const searchHomes = async (c: any) => {
    const query = c.req.query(), r = await homes.search(query, own, indexed)
    c.header('Cache-Control', 'public, max-age=120')
    // Filtered or free-text searches are for people; the city pages are what search engines should index.
    const filtered = Object.keys(query).some(k => k !== 'status' && query[k] !== '')
    const city = r.where.city && r.where.state && (r.query.status === 'for-sale' || r.query.status === 'for-rent') ? idx.stats(r.query.status as Offer, r.where.state, r.where.city) : null
    return c.html(searchPage(r, await footer(), o.origin, {noindex: filtered || !r.homes.length, canonical: city ? o.origin + cityPath(r.query.status as Offer, city.state, city.city) : undefined}))
  }
  const soon = () => Promise.race([idx.ready(), new Promise(ok => setTimeout(ok, 20000))])
  const notFound = async (c: any, title: string, text: string) => c.html(shell({title: `${title} · Property Manager`, description: text, noindex: true, footer: await footer(),
    body: `<main class="home-main"><h1>${esc(title)}</h1><p class="lede">${esc(text)}</p><p><a class="button" href="/rentals">Browse rentals</a> <a class="button quiet" href="/homes-for-sale">Homes for sale</a> <a class="button quiet" href="/metros">Largest metros</a></p></main>`}), 404)
  const money = (v?: number) => v == null ? '' : '$' + Math.round(v).toLocaleString('en-US')
  for (const offer of Object.keys(OFFERS) as Offer[]) {
    const O = OFFERS[offer], other: Offer = offer === 'for-rent' ? 'for-sale' : 'for-rent'
    app.get('/' + O.path, async c => {
      await soon()
      c.header('Cache-Control', 'public, max-age=600')
      return c.html(hubPage({offer, states: idx.states(offer), cities: idx.cities(offer).slice(0, 90), total: idx.entries.filter(e => e.offer === offer).length}, await footer(), o.origin))
    })
    app.get(`/${O.path}/:state`, async c => {
      const st = c.req.param('state').toUpperCase()
      if (!STATE_NAMES[st]) return notFound(c, 'No such state', 'Use a two-letter state code, like /rentals/ca.')
      await soon()
      const cities = idx.cities(offer, st)
      if (!cities.length) return notFound(c, `No ${O.noun} in ${STATE_NAMES[st]} yet`, 'Coverage grows area by area.')
      c.header('Cache-Control', 'public, max-age=600')
      return c.html(hubPage({offer, state: st, states: idx.states(offer), cities, total: cities.reduce((n, x) => n + x.count, 0)}, await footer(), o.origin))
    })
    app.get(`/${O.path}/:state/:city`, async c => {
      const st = c.req.param('state').toUpperCase(), citySlug = slug(c.req.param('city'))
      if (!STATE_NAMES[st]) return notFound(c, 'No such state', 'Use a two-letter state code.')
      idx.ready().catch(() => {}) // figures appear once the first build finishes; the listings never wait for it
      const s = idx.stats(offer, st, citySlug)
      const cityName = s?.city ?? citySlug.replace(/-/g, ' ').replace(/\b[a-z]/g, x => x.toUpperCase())
      const r = await homes.search({...c.req.query(), q: `${cityName}, ${st}`, status: offer}, own, indexed)
      if (!s && !r.count) return notFound(c, `No ${O.noun} in ${cityName}, ${st} right now`, `Nothing is listed in ${cityName} at the moment. Coverage grows area by area.`)
      const located = r.homes.find(h => h.lat != null && h.lon != null)
      const [rent, rate] = await Promise.all([offer === 'for-rent' && located ? fairRent(located.lat, located.lon, st).catch(() => null) : null, offer === 'for-sale' ? homes.mortgageRate() : null])
      const qa = s ? faq(s, {fairRent: rent, mortgage: rate?.rate}) : []
      const where = `${cityName}, ${st}`, count = s?.count ?? r.count, path = cityPath(offer, st, cityName)
      const per = offer === 'for-rent' ? '/mo' : ''
      const facts: [string, string | undefined][] = [
        [O.label, count.toLocaleString('en-US')], [offer === 'for-rent' ? 'Median rent' : 'Median price', s?.median ? money(s.median) + per : undefined],
        ['Typical range', s?.low && s?.high ? `${money(s.low)} to ${money(s.high)}${per}` : undefined], ['Median price per sq ft', offer === 'for-sale' && s?.perSqft ? money(s.perSqft) : undefined],
        ['HUD rent, 2 bd', rent?.rents?.twoBedroom ? money(rent.rents.twoBedroom) + '/mo' : undefined], ['30-year rate', rate ? rate.rate + '%' : undefined],
        ['Most listings in', s?.zips[0] ? `ZIP ${s.zips[0][0]}` : undefined]]
      const intro = `<section class="market" aria-label="Market figures"><p class="muted small">${esc(where)} market, from ${count.toLocaleString('en-US')} current listings. Updated ${new Date(idx.builtAt || Date.now()).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}.</p><dl>${facts.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v!)}</dd></div>`).join('')}</dl></section>`
      const nearby = idx.cities(offer, st).filter(x => slug(x.city) !== citySlug).slice(0, 18)
      const otherStats = idx.stats(other, st, citySlug)
      const after = (qa.length ? `<section class="faq"><h2>${esc(O.label)} in ${esc(where)}: questions and answers</h2>${qa.map(f => `<details open><summary><b>${esc(f.q)}</b></summary><p>${esc(f.a)}</p></details>`).join('')}</section>` : '')
        + `<section class="related"><h2>More near ${esc(cityName)}</h2><p class="chips">${otherStats ? `<a class="chip" href="${cityPath(other, st, cityName)}">${esc(OFFERS[other].label)} in ${esc(cityName)} (${otherStats.count})</a>` : ''}<a class="chip" href="${statePath(offer, st)}">${esc(O.label)} in ${esc(STATE_NAMES[st])}</a>${nearby.map(x => `<a class="chip" href="${cityPath(offer, st, x.city)}">${esc(x.city)} (${x.count})</a>`).join('')}</p></section>`
      const crumbs: [string, string][] = [['Property Manager', '/listings'], [O.label, '/' + O.path], [STATE_NAMES[st], statePath(offer, st)], [cityName, path]]
      c.header('Cache-Control', 'public, max-age=300')
      return c.html(searchPage(r, await footer(), o.origin, {
        title: `${O.label} in ${where}: ${count.toLocaleString('en-US')} listings${s?.median ? `, median ${money(s.median)}${per}` : ''}`,
        h1: `${O.label} in ${where}`, description: (qa.slice(0, 2).map(f => f.a).join(' ') || `${count} ${O.noun} in ${where} with photos, prices and a map.`).slice(0, 300),
        canonical: o.origin + path, base: path, intro, after, noindex: !r.homes.length, ad: true,
        ld: [breadcrumbs(o.origin, crumbs), ...(qa.length ? [faqLd(qa)] : [])]}))
    })
  }
  app.get('/listings', searchHomes)
  // Commercial: space for lease (the default) and commercial property for sale, across every source.
  for (const [path, status] of [['/commercial', 'for-rent'], ['/commercial/for-sale', 'for-sale']] as const) app.get(path, async c => {
    const query = c.req.query(), r = await homes.search({...query, type: 'commercial', status}, own, indexed)
    const lease = status === 'for-rent', place = r.where.city ? ` in ${r.query.q}` : r.query.q ? ` near ${r.query.q}` : ''
    const h1 = (lease ? 'Commercial space for lease' : 'Commercial property for sale') + place
    const q = r.query.q ? '?q=' + encodeURIComponent(r.query.q) : ''
    const toggle = `<p class="chips"><a class="chip"${lease ? ' aria-current="page"' : ''} href="/commercial${q}">For lease</a><a class="chip"${lease ? '' : ' aria-current="page"'} href="/commercial/for-sale${q}">For sale</a></p>`
    const intro = `${toggle}<form class="row" action="${path}" method="get"><label class="sr-only" for="cq">City, state or ZIP</label><input id="cq" name="q" placeholder="City, state or ZIP" value="${esc(r.query.q ?? '')}"><button type="submit">Search</button></form>`
    c.header('Cache-Control', 'public, max-age=120')
    return c.html(searchPage(r, await footer(), o.origin, {
      h1, title: `${h1} · Property Manager`, active: 'commercial', intro, base: path + q,
      description: `${r.count} ${lease ? 'retail, office and other commercial spaces for lease' : 'commercial properties for sale'}${place}, with monthly rates or prices, size and photos, on a map.`,
      canonical: o.origin + path + q, noindex: !!r.query.q || !r.homes.length,
    }))
  })
  app.get('/homes', searchHomes)
  // Desktop, phone, CLI, MCP and PWA in one place. Installers come from the newest propman-v* GitHub release.
  app.get('/download', async c => {
    const rel = await latestApps()
    c.header('Cache-Control', 'public, max-age=300')
    c.header('Vary', 'User-Agent')
    return c.html(shell({title: 'Download Property Manager: desktop, Android, CLI and MCP', description: 'Property Manager for Windows, macOS, Linux and Android, plus the propman command line tool, the MCP endpoint for AI agents and the installable web app. Free, no account.',
      body: downloadBody(rel, o.origin, c.req.header('user-agent')), footer: await footer(), active: 'download', canonical: o.origin + '/download'}))
  })
  app.get('/metros', async c => { c.header('Cache-Control', 'public, max-age=3600'); return c.html(metrosPage(await footer(), o.origin)) })
  for (const [suffix, status] of [['', 'for-sale'], ['/rent', 'for-rent'], ['/sold', 'sold']] as const) app.get('/metros/:slug' + suffix, async c => {
    const r = await homes.search({...c.req.query(), metro: c.req.param('slug'), status}, own, indexed)
    c.header('Cache-Control', 'public, max-age=120')
    return c.html(searchPage(r, await footer(), o.origin))
  })
  app.get('/homes/:id/:slug?', async c => {
    const h = await homes.get(c.req.param('id'), ownOne, known)
    // One address per home: the id plus a readable slug. Any other spelling redirects there.
    const canonical = homePath(h)
    if (new URL(c.req.url).pathname !== canonical) return c.redirect(canonical + (new URL(c.req.url).search), 301)
    c.header('Cache-Control', 'public, max-age=300')
    const pool = idx.list(h.status === 'pending' ? 'for-sale' : h.status) ?? undefined
    const both = [...(idx.list('for-sale') ?? []), ...(idx.list('for-rent') ?? [])]
    const [x, around] = await Promise.all([homes.extras(h, pool), area(h, both).catch(() => null)])
    return c.html(homePage(h, {...x, area: around}, await footer(), o.origin))
  })
  app.get('/api/v1/homes', async c => c.json(await homes.search(c.req.query(), own, indexed)))
  app.get('/api/v1/homes/:id', async c => { const h = await homes.get(c.req.param('id'), ownOne, known); return c.json({home: h, ...(await homes.extras(h, idx.list(h.status === 'pending' ? 'for-sale' : h.status) ?? undefined))}) })
  // A published unit's OpenListing document; people opening the link in a browser get its home page.
  app.get('/listings/:id', async c => {
    const raw = c.req.param('id'), json = raw.endsWith('.json') || !(c.req.header('accept') ?? '').includes('text/html')
    const id = raw.replace(/\.json$/, '')
    if (!json) { uuid(id); return c.redirect(homePath(homes.fromOwn(await db.listing(id.toLowerCase()))), 301) }
    let row; try { row = await db.listing(uuid(id)) } catch (e) { if (e instanceof Fault && e.status < 500) { e.status = 404; e.message = 'No such listing.' } throw e }
    c.header('Access-Control-Allow-Origin', '*'); c.header('Cache-Control', 'public, max-age=300')
    return c.json(openListing(o.origin, row))
  })
  for (const f of ['leaflet.js', 'leaflet.css']) app.get('/vendor/' + f, async c => {
    c.header('Content-Type', f.endsWith('.js') ? 'text/javascript' : 'text/css'); c.header('Cache-Control', 'public, max-age=604800, immutable')
    return c.body(await readFile(leaflet(f)) as any)
  })

  app.get('/', async c => {
    const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
    c.header('Cache-Control', 'no-cache')
    return c.html(html.replace('<!--footer-->', await footer()))
  })
  for (const [name, type] of Object.entries(STATIC)) app.get('/' + name, async c => {
    try {
      const file = await readFile(new URL('../web/' + name, import.meta.url))
      c.header('Content-Type', type)
      // Reuse the cached copy at once and refresh it in the background: a visit then needs one round trip to the app, not seven.
      c.header('Cache-Control', name === 'sw.js' || name === 'manifest.webmanifest' ? 'no-cache' : 'public, max-age=300, stale-while-revalidate=604800')
      return c.body(file as any)
    } catch { return c.json({error: 'Not found.'}, 404) }
  })
  // Map tiles, fetched from OpenStreetMap by this server and cached, as OSM's tile policy asks of an app:
  // an identifying User-Agent, a cache, and browsers never hot-linking (they were getting 403s).
  const tiles = new Map<string, Uint8Array>(), loading = new Map<string, Promise<Uint8Array | null>>()
  app.get('/tiles/:z/:x/:y', async c => {
    const z = Number(c.req.param('z')), x = Number(c.req.param('x')), y = Number(c.req.param('y').replace(/\.png$/, ''))
    if (![z, x, y].every(Number.isInteger) || z < 0 || z > 19 || x < 0 || y < 0 || x >= 2 ** z || y >= 2 ** z) return c.json({error: 'No such tile.'}, 404)
    const key = `${z}/${x}/${y}`
    let png = tiles.get(key)
    if (png) { tiles.delete(key); tiles.set(key, png) }
    else {
      if (!loading.has(key)) loading.set(key, (async () => {
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            const r = await fetch(`https://tile.openstreetmap.org/${key}.png`, {signal: AbortSignal.timeout(8000), headers: {'user-agent': 'PropertyManager/0.1 (+https://property.pit.world; map tiles for listing pages)', referer: o.origin + '/'}})
            if (r.ok) return new Uint8Array(await r.arrayBuffer())
            if (r.status < 500) return null
          } catch {}
        }
        return null
      })().finally(() => loading.delete(key)))
      png = (await loading.get(key)) ?? undefined
      if (!png) { c.header('Cache-Control', 'no-store'); return c.json({error: 'The map tile could not be fetched.'}, 502) }
      tiles.set(key, png)
      if (tiles.size > 3000) tiles.delete(tiles.keys().next().value!)
    }
    c.header('Content-Type', 'image/png'); c.header('Cache-Control', 'public, max-age=604800, stale-while-revalidate=2592000')
    return c.body(png as any)
  })
  // Live departures for a station, from nichedb's agency feeds; one upstream request per station every 20 s.
  const TRANSIT_CITIES = new Set(['bay-area', 'nyc', 'boston', 'chicago', 'london', 'toronto', 'philadelphia'])
  app.get('/api/v1/transit/:city/:station', async c => {
    const city = c.req.param('city'), station = c.req.param('station')
    if (!TRANSIT_CITIES.has(city) || !/^[A-Za-z0-9_.:-]{1,40}$/.test(station)) return c.json({error: 'No such station.'}, 404)
    const body = await cached(`https://nichedb.dev/api/v1/transit/${city}/${encodeURIComponent(station)}`, 20000, 6000)
    if (!body?.station) return c.json({error: 'No such station.'}, 404)
    c.header('Cache-Control', 'public, max-age=20')
    // The live endpoint has no timetable; the station's record in the transit collection does (cached a day).
    let schedule = body.schedule ?? null
    const place = body.station.place
    if (!schedule && place && typeof place.lat === 'number') {
      const near = await cached(`https://nichedb.dev/api/v1/items?collection=transit&kind=transit-station&lat=${place.lat}&long=${place.lon}&radius=0.3&sort=distance&limit=5`, 864e5, 6000).catch(() => null)
      const rec = (near?.items ?? []).find((i: any) => i.data?.stationId === body.station.id) ?? near?.items?.[0]
      try { schedule = typeof rec?.data?.schedule === 'string' ? JSON.parse(rec.data.schedule) : rec?.data?.schedule ?? null } catch { schedule = null }
    }
    body.schedule = schedule
    const now = Date.now()
    // Some real-time trips carry no destination: use that line's direction from the published timetable.
    const toward = new Map<string, string>()
    for (const day of Object.values(body.schedule ?? {}) as any[]) for (const x of day ?? []) if (x?.line && x.toward && !toward.has(x.line)) toward.set(x.line, x.toward)
    return c.json({station: {id: body.station.id, name: body.station.name}, at: new Date(now).toISOString(),
      arrivals: (body.arrivals ?? []).filter((a: any) => Date.parse(a.at) > now - 30000).slice(0, 12).map((a: any) => ({line: a.line, color: a.color, toward: a.toward ?? toward.get(a.line) ?? null, at: a.at, delaySeconds: a.delaySeconds ?? 0})),
      schedule: body.schedule ?? null,
      alerts: (body.alerts ?? []).slice(0, 3).map((x: any) => ({header: String(x.header ?? x.title ?? x.text ?? '').slice(0, 200), effect: x.effect ?? null})).filter((x: any) => x.header)})
  })
  app.get('/favicon.ico', c => c.redirect('/icon.svg', 301))
  app.get('/robots.txt', c => c.text(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /mcp\nDisallow: /tiles/\nDisallow: /*?*min=\nDisallow: /*?*max=\nDisallow: /*?*sort=\n\nSitemap: ${o.origin}/sitemap.xml\n`))
  const xml = (c: any, body: string) => { c.header('Content-Type', 'application/xml'); c.header('Cache-Control', 'public, max-age=3600'); return c.body(body) }
  app.get('/sitemap.xml', async c => { await soon(); return xml(c, sitemapIndex(o.origin, idx)) })
  app.get('/sitemaps/pages.xml', async c => {
    await soon()
    const pages = ['/listings', '/rentals', '/homes-for-sale', '/listings?status=sold', '/commercial', '/commercial/for-sale', '/metros', '/help.html', '/download', '/',
      ...METROS.flatMap(m => [`/metros/${m.slug}`, `/metros/${m.slug}/rent`, `/metros/${m.slug}/sold`]),
      ...(Object.keys(OFFERS) as Offer[]).flatMap(of => [...idx.states(of).map(([s]) => statePath(of, s)), ...idx.cities(of).map(x => cityPath(of, x.state, x.city))])]
    return xml(c, urlset(o.origin, pages.map(path => ({path, lastmod: new Date(idx.builtAt || Date.now()).toISOString()}))))
  })
  app.get('/sitemaps/:file', async c => {
    const n = Number(c.req.param('file').match(/^homes-(\d+)\.xml$/)?.[1])
    if (!n) return c.json({error: 'Not found.'}, 404)
    await soon()
    const part = idx.entries.slice((n - 1) * SITEMAP_HOMES, n * SITEMAP_HOMES)
    if (!part.length) return c.json({error: 'Not found.'}, 404)
    return xml(c, urlset(o.origin, part.map(e => ({path: e.path, lastmod: e.updated}))))
  })
  app.get('/:key{[0-9a-f]{32}\\.txt}', c => c.req.param('key') === indexNowKey(o.origin) + '.txt' ? c.text(indexNowKey(o.origin)) : c.json({error: 'Not found.'}, 404))
  app.notFound(c => c.json({error: 'Not found.'}, 404))
  return app
}
