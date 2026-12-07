import {Hono} from 'hono'
import {readFile} from 'node:fs/promises'
import {Fault, isKey, uuid, VERSION} from './core.ts'
import {entities} from './model.ts'
import type {Db} from './db.ts'
import {call, describe, type Ctx} from './tools.ts'
import {rpc} from './rpc.ts'
import {openIndex, openListing, listingPage, listingsPage} from './listing.ts'

const STATIC: Record<string, string> = {
  'help.html': 'text/html; charset=utf-8', 'style.css': 'text/css', 'app.js': 'text/javascript', 'sw.js': 'text/javascript',
  'manifest.webmanifest': 'application/manifest+json', 'icon.svg': 'image/svg+xml', 'icon-192.png': 'image/png', 'icon-512.png': 'image/png',
  'propman-cli.tgz': 'application/gzip', 'install.sh': 'text/plain; charset=utf-8', 'llms.txt': 'text/plain; charset=utf-8',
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
    c.header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https: data:; connect-src 'self' https://nichedb.dev; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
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
  app.get('/listings', async c => c.html(listingsPage(o.origin, await db.listings(), await footer())))
  app.get('/listings/:id', async c => {
    const raw = c.req.param('id'), json = raw.endsWith('.json') || !(c.req.header('accept') ?? '').includes('text/html')
    let row; try { row = await db.listing(uuid(raw.replace(/\.json$/, ''))) } catch (e) { if (e instanceof Fault && e.status < 500) { e.status = 404; e.message = 'No such listing.' } throw e }
    if (!json) return c.html(listingPage(o.origin, row, await footer()))
    c.header('Access-Control-Allow-Origin', '*'); c.header('Cache-Control', 'public, max-age=300')
    return c.json(openListing(o.origin, row))
  })

  app.get('/', async c => {
    const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8')
    c.header('Cache-Control', 'no-cache')
    return c.html(html.replace('<!--footer-->', await footer()))
  })
  for (const [name, type] of Object.entries(STATIC)) app.get('/' + name, async c => {
    try {
      const file = await readFile(new URL('../web/' + name, import.meta.url))
      c.header('Content-Type', type); c.header('Cache-Control', 'no-cache')
      return c.body(file as any)
    } catch { return c.json({error: 'Not found.'}, 404) }
  })
  app.get('/robots.txt', c => c.text(`User-agent: *\nAllow: /\nSitemap: ${o.origin}/sitemap.xml\n`))
  app.get('/sitemap.xml', async c => {
    const urls = ['/', '/listings', '/help.html', ...(await db.listings()).map(r => '/listings/' + r.id)]
    c.header('Content-Type', 'application/xml')
    return c.body(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${o.origin}${u}</loc></url>`).join('')}</urlset>`)
  })
  app.notFound(c => c.json({error: 'Not found.'}, 404))
  return app
}
