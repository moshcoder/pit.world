import {Hono} from 'hono'
import {readFile} from 'node:fs/promises'
import {Fault, isKey, uuid, VERSION} from './core.ts'
import {entities} from './model.ts'
import type {Db} from './db.ts'
import {call, describe, type Ctx} from './tools.ts'
import {rpc} from './rpc.ts'
import {openIndex, openListing} from './listing.ts'
import * as homes from './homes.ts'
import {searchPage, homePage, metrosPage} from './homes-pages.ts'
import {METROS} from './metros.ts'
import {createRequire} from 'node:module'
const leaflet = (f: string) => createRequire(import.meta.url).resolve('leaflet/dist/' + f)

const STATIC: Record<string, string> = {
  'help.html': 'text/html; charset=utf-8', 'style.css': 'text/css', 'app.js': 'text/javascript', 'sw.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json', 'icon.svg': 'image/svg+xml', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
  'propman-cli.tgz': 'application/gzip', 'homes.js': 'text/javascript', 'install.sh': 'text/plain; charset=utf-8', 'llms.txt': 'text/plain; charset=utf-8',
}

export type Options = {origin: string; ai?: Ctx['ai']; footer?: () => Promise<string>}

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
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self' https://nichedb.dev; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' https://pit.world")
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
  const searchHomes = async (c: any) => {
    const r = await homes.search(c.req.query(), own)
    c.header('Cache-Control', 'public, max-age=120')
    return c.html(searchPage(r, await footer(), o.origin))
  }
  app.get('/listings', searchHomes)
  app.get('/homes', searchHomes)
  app.get('/metros', async c => { c.header('Cache-Control', 'public, max-age=3600'); return c.html(metrosPage(await footer(), o.origin)) })
  for (const [suffix, status] of [['', 'for-sale'], ['/rent', 'for-rent'], ['/sold', 'sold']] as const) app.get('/metros/:slug' + suffix, async c => {
    const r = await homes.search({...c.req.query(), metro: c.req.param('slug'), status}, own)
    c.header('Cache-Control', 'public, max-age=120')
    return c.html(searchPage(r, await footer(), o.origin))
  })
  app.get('/homes/:id', async c => {
    const h = await homes.get(c.req.param('id'), ownOne)
    c.header('Cache-Control', 'public, max-age=300')
    return c.html(homePage(h, await homes.extras(h), await footer(), o.origin))
  })
  app.get('/api/v1/homes', async c => c.json(await homes.search(c.req.query(), own)))
  app.get('/api/v1/homes/:id', async c => { const h = await homes.get(c.req.param('id'), ownOne); return c.json({home: h, ...(await homes.extras(h))}) })
  // A published unit's OpenListing document; people opening the link in a browser get its home page.
  app.get('/listings/:id', async c => {
    const raw = c.req.param('id'), json = raw.endsWith('.json') || !(c.req.header('accept') ?? '').includes('text/html')
    const id = raw.replace(/\.json$/, '')
    if (!json) { uuid(id); return c.redirect('/homes/p' + id.toLowerCase(), 301) }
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
  app.get('/favicon.ico', c => c.redirect('/icon.svg', 301))
  app.get('/robots.txt', c => c.text(`User-agent: *\nAllow: /\nSitemap: ${o.origin}/sitemap.xml\n`))
  app.get('/sitemap.xml', async c => {
    const forSale = await homes.search({status: 'for-sale', limit: 200}, own).catch(() => ({homes: []}))
    const urls = ['/', '/listings', '/listings?status=for-rent', '/listings?status=sold', '/help.html', '/metros', ...METROS.flatMap(m => [`/metros/${m.slug}`, `/metros/${m.slug}/rent`, `/metros/${m.slug}/sold`]), ...forSale.homes.map((h: any) => '/homes/' + h.id)]
    c.header('Content-Type', 'application/xml')
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${o.origin}${u}</loc></url>`).join('')}</urlset>`)
  })
  app.notFound(c => c.json({error: 'Not found.'}, 404))
  return app
}
