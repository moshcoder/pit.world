import {test, before} from 'node:test'
import assert from 'node:assert/strict'
import {PGlite} from '@electric-sql/pglite'
import {Db} from '../src/db.ts'
import {build} from '../src/app.ts'
import {stats} from '../src/market.ts'

// The real SQL against a real Postgres, in process. Rows go through JSON like they do over the c0mpute gateway.
const pg = new PGlite()
const db = new Db(async (query, params = []) => JSON.parse(JSON.stringify((await pg.query(query, params)).rows)))
const origin = 'https://property.test'
const app = build(db, {origin, ai: async () => ({text: 'Bright two-bedroom house in Felton\n\nA quiet home with two bedrooms.', provider: 'test'}), footer: async () => '<footer>ring</footer>'})

// nichedb and the geocoder are stubbed: the tests never touch the network.
const realFetch = globalThis.fetch
globalThis.fetch = (async (input: any, init?: any) => {
  const u = String(input instanceof Request ? input.url : input)
  if (u.startsWith('https://tile.openstreetmap.org/')) return new Response(u.includes('/17/0/0.png') ? 'nope' : new Uint8Array([137, 80, 78, 71]), {status: u.includes('/17/0/0.png') ? 403 : 200})
  if (u.startsWith('https://nichedb.dev/api/v1/transit/bay-area/BALB')) return new Response(JSON.stringify({station: {id: 'BALB', name: 'Balboa Park'}, arrivals: [
    {line: 'Blue-N', color: '#0099CC', toward: 'Dublin', at: new Date(Date.now() + 120000).toISOString(), delaySeconds: 70},
    {line: 'Red-S', color: '#FF0000', toward: 'Millbrae', at: new Date(Date.now() - 600000).toISOString(), delaySeconds: 0},
    {line: 'Green-S', color: '#339933', toward: null, at: new Date(Date.now() + 300000).toISOString(), delaySeconds: 0}], schedule: {weekday: [{line: 'Blue-N', first: '04:51', last: '23:55'}, {line: 'Green-S', toward: 'Daly City', first: '05:19', last: '19:59'}]}}))
  if (u.startsWith('https://nichedb.dev/') || u.startsWith('https://geocoding.geo.census.gov/')) return new Response(JSON.stringify(u.includes('/items/') ? {error: 'not found'} : {items: []}), {status: u.includes('/items/') ? 404 : 200, headers: {'content-type': 'application/json'}})
  return realFetch(input, init)
}) as typeof fetch

let key = ''
const req = (path: string, init: {method?: string; body?: unknown; key?: string | null; accept?: string} = {}) => app.fetch(new Request(origin + path, {
  method: init.method ?? (init.body === undefined ? 'GET' : 'POST'),
  headers: {...(init.body === undefined ? {} : {'content-type': 'application/json'}), ...(init.key === null ? {} : {authorization: 'Bearer ' + (init.key ?? key)}), ...(init.accept ? {accept: init.accept} : {})},
  body: init.body === undefined ? undefined : JSON.stringify(init.body),
}))
const tool = async (name: string, args: unknown = {}, k?: string | null) => { const r = await req('/api/v1/tools/' + name, {body: args, key: k}); return {status: r.status, ...(await r.json() as any)} }
const mcp = async (method: string, params?: unknown, k?: string | null) => (await (await req('/mcp', {body: {jsonrpc: '2.0', id: 1, method, params}, key: k})).json() as any)

before(async () => {
  await db.init(); await db.init() // a second boot must be harmless
  const r = await req('/api/v1/workspaces', {body: {name: 'Felton Rentals'}, key: null})
  assert.equal(r.status, 201)
  key = (await r.json() as any).key
  assert.match(key, /^pm_[\w-]{43}$/)
})

test('a workspace key is required, and only its own records are visible', async () => {
  assert.equal((await tool('summary', {}, null)).status, 401)
  assert.equal((await tool('summary', {}, 'pm_' + 'x'.repeat(43))).status, 401)
  const other = (await (await req('/api/v1/workspaces', {body: {name: 'Someone else'}, key: null})).json() as any).key
  const p = (await tool('add_property', {name: 'Theirs'}, other)).result
  assert.equal((await req('/api/v1/properties/' + p.id)).status, 404)
  assert.equal((await tool('add_unit', {property_id: p.id, label: 'A'})).status, 404, 'cannot attach a unit to another workspace\'s property')
  assert.deepEqual((await tool('list_properties')).result, [])
})

test('the landlord path: property, unit, tenant, lease, rent, payment, expense', async () => {
  const p = (await tool('add_property', {name: 'Pine Dr house', city: 'Felton', region: 'CA', postal_code: '95018', purchase_price: 850000, year_built: 1962})).result
  assert.equal(p.use, 'residential'); assert.equal(p.purchase_price, 850000)
  const u = (await tool('add_unit', {property_id: p.id, label: 'Main house', bedrooms: 2, bathrooms: 1.5, floor_area: 1100, market_rent: 3200})).result
  assert.equal(u.status, 'vacant'); assert.equal(u.bathrooms, 1.5)
  const t = (await tool('add_tenant', {name: 'Sam Rivera', email: 'sam@example.com'})).result
  const l = (await tool('add_lease', {unit_id: u.id, tenant_id: t.id, start_date: '2026-01-01', rent: 3200, deposit: 3200})).result
  assert.equal(l.status, 'active'); assert.equal(l.due_day, 1); assert.equal(l.start_date, '2026-01-01')
  assert.equal((await db.get((await db.workspace(key)).id, 'units', u.id)).status, 'occupied')
  assert.equal((await tool('add_lease', {unit_id: u.id, tenant_id: t.id, start_date: '2026-02-01', rent: 1})).status, 409, 'one active lease per unit')

  const posted = (await tool('post_rent', {period: '2026-03'})).result
  assert.deepEqual([posted.charged, posted.total], [1, 3200])
  assert.equal((await tool('post_rent', {period: '2026-03'})).result.charged, 0, 'posting twice charges once')
  await tool('record_payment', {lease_id: l.id, amount: 3000, date: '2026-03-03', memo: 'check 1042'})
  await tool('add_charge', {lease_id: l.id, amount: 75, category: 'late-fee'})
  await tool('add_expense', {property_id: p.id, amount: 420.5, category: 'repairs', memo: 'water heater valve'})
  const [roll] = (await tool('rent_roll')).result
  assert.equal(roll.balance, 275); assert.equal(roll.tenant, 'Sam Rivera'); assert.equal(roll.property, 'Pine Dr house')
  const s = (await tool('summary')).result
  assert.deepEqual([s.properties, s.units, s.occupied, s.occupancy, s.monthly_rent, s.owed_to_you], [1, 1, 1, 100, 3200, 275])
  assert.equal(s.expenses_this_year, 420.5)
  assert.equal((await tool('list_ledger', {lease_id: l.id})).result.length, 3)

  const ended = (await tool('end_lease', {lease_id: l.id, end_date: '2026-06-30'})).result
  assert.deepEqual([ended.status, ended.end_date], ['ended', '2026-06-30'])
  assert.equal((await tool('list_units', {status: 'vacant'})).result.length, 1)
})

test('bad input is refused with a message that says what to send', async () => {
  const r = await tool('add_property', {})
  assert.equal(r.status, 400); assert.match(r.error, /needs name/)
  assert.match((await tool('add_property', {name: 'x', use: 'castle'})).error, /must be one of: residential, commercial/)
  assert.match((await tool('add_property', {name: 'x', colour: 'red'})).error, /does not take "colour"/)
  assert.match((await tool('record_payment', {lease_id: 'nope', amount: 5})).error, /UUID/)
  assert.equal((await tool('post_rent', {period: '2026-13'})).status, 400)
  assert.equal((await tool('no_such_tool')).status, 404)
})

test('commercial property, maintenance tickets, and delete cascades', async () => {
  const p = (await tool('add_property', {name: 'Mill St offices', use: 'commercial', kind: 'commercial', city: 'Santa Cruz', region: 'CA'})).result
  const u = (await tool('add_unit', {property_id: p.id, label: 'Suite 200', floor_area: 2400, market_rent: 6000})).result
  const t = (await tool('add_tenant', {name: 'Dana Ko', company: 'Koastal Design LLC'})).result
  const l = (await tool('add_lease', {unit_id: u.id, tenant_id: t.id, start_date: '2026-01-01', end_date: '2030-12-31', rent: 6000, lease_type: 'nnn'})).result
  assert.equal(l.lease_type, 'nnn')
  const k = (await tool('add_ticket', {property_id: p.id, unit_id: u.id, title: 'HVAC not cooling', priority: 'urgent'})).result
  assert.equal(k.status, 'open')
  assert.equal((await tool('summary')).result.urgent_tickets, 1)
  const done = (await tool('update_ticket', {id: k.id, status: 'done', cost: 380, vendor: 'Coast Air'})).result
  assert.deepEqual([done.status, done.cost], ['done', 380])
  assert.match((await tool('update_unit', {id: u.id, property_id: p.id})).error, /does not take|cannot be changed/)
  assert.equal((await tool('delete_record', {type: 'property', id: p.id})).status, 200)
  assert.equal((await tool('list_leases', {unit_id: u.id})).result.length, 0)
  assert.equal((await tool('list_tickets')).result.length, 0)
})

test('publishing a unit serves an OpenListing document without the street address or tenant', async () => {
  const p = (await tool('add_property', {name: 'Listing test', address: '12 Secret Lane', city: 'Felton', region: 'CA', postal_code: '95018', lat: 37.05, lon: -122.07})).result
  const u = (await tool('add_unit', {property_id: p.id, label: 'Cottage', bedrooms: 1, bathrooms: 1, floor_area: 640, market_rent: 2450})).result
  assert.equal((await tool('workspace', {contact: 'javascript:alert(1)'})).status, 400)
  await tool('workspace', {contact: 'mailto:rentals@example.com'})
  const pub = (await tool('publish_listing', {unit_id: u.id, description: 'Quiet <b>cottage</b> under redwoods.'})).result
  assert.equal(pub.url, `${origin}/listings/${u.id}`)
  const doc = await (await req('/listings/' + u.id, {key: null})).json() as any
  assert.deepEqual([doc.type, doc.version, doc.id], ['logicsrc.openlisting', '0.1', pub.url])
  assert.deepEqual(doc.offer, {type: 'rent', status: 'available', price: {amount: '2450.00', currency: 'USD', per: 'month'}})
  assert.deepEqual(doc.location, {locality: 'Felton', region: 'CA', country: 'US', postal_code: '95018', precision: 'postal_code'})
  assert.equal(doc.subject.property.bedrooms, 1); assert.equal(doc.seller.name, 'Felton Rentals')
  assert.ok(!JSON.stringify(doc).includes('Secret Lane'))
  const moved = await req('/listings/' + u.id, {key: null, accept: 'text/html'})
  assert.equal(moved.status, 301); assert.equal(moved.headers.get('location'), `/homes/p${u.id}/house-felton-ca-95018`, 'one hop to the address URL, never the street')
  const bare = await req('/homes/p' + u.id, {key: null, accept: 'text/html'})
  assert.equal(bare.status, 301); assert.equal(bare.headers.get('location'), `/homes/p${u.id}/house-felton-ca-95018`)
  const html = await (await req(`/homes/p${u.id}/house-felton-ca-95018`, {key: null, accept: 'text/html'})).text()
  assert.ok(html.includes(`<link rel="canonical" href="${origin}/homes/p${u.id}/house-felton-ca-95018">`) && html.includes('"@type":"RealEstateListing"') && html.includes('"@type":"BreadcrumbList"'))
  assert.ok(html.includes('Quiet &lt;b&gt;cottage&lt;/b&gt;') && !html.includes('<b>cottage') && !html.includes('Secret Lane') && html.includes('<footer>ring</footer>'))
  const index = await (await req('/.well-known/openlisting.json', {key: null})).json() as any
  assert.equal(index.type, 'logicsrc.openlisting.index')
  assert.deepEqual(index.listings.map((l: any) => [l.id, l.offer, l.status]), [[pub.url, 'rent', 'available']])
  const search = await (await req('/listings?status=for-rent&q=Felton%2C%20CA', {key: null})).text()
  assert.ok(search.includes('$2,450/mo') && search.includes(`/homes/p${u.id}/house-felton-ca-95018`) && !search.includes('Secret Lane'), 'own rental is in the rent search')
  const api = await (await req('/api/v1/homes?status=for-rent&q=95018', {key: null})).json() as any
  assert.deepEqual(api.homes.map((h: any) => [h.id, h.price, h.zip, h.address]), [['p' + u.id, 2450, '95018', undefined]])
  assert.equal((await req('/listings?status=nope', {key: null})).status, 400)

  assert.equal((await tool('close_listing', {unit_id: u.id})).result.status, 'closed')
  const closed = await (await req('/listings/' + u.id + '.json', {key: null})).json() as any
  assert.equal(closed.offer.status, 'closed'); assert.ok(closed.offer.closed_at)
  assert.equal((await tool('public_listings', {}, null)).result.length, 0)
  assert.equal((await req('/listings/not-a-listing', {key: null})).status, 404)
  assert.equal((await req('/homes/x123', {key: null, accept: 'text/html'})).status, 404)

  const advice = (await tool('marketing_advice', {unit_id: u.id, goal: 'top-rent'})).result
  assert.equal(advice.written_by, 'test'); assert.ok(advice.checklist.some((c: string) => /Fair housing/.test(c)))
  assert.equal((await tool('marketing_advice', {unit_id: u.id, goal: 'cheap'})).status, 400)
  const draft = (await tool('draft_listing', {unit_id: u.id})).result
  assert.deepEqual([draft.title, draft.saved, draft.written_by], ['Bright two-bedroom house in Felton', false, 'test'])
})

test('MCP: handshake, tool list, a keyed call, and a refusal without a key', async () => {
  const init = await mcp('initialize', {protocolVersion: '2025-06-18'}, null)
  assert.equal(init.result.protocolVersion, '2025-06-18'); assert.equal(init.result.serverInfo.name, 'propman')
  const names = (await mcp('tools/list', undefined, null)).result.tools.map((t: any) => t.name)
  for (const n of ['summary', 'add_property', 'list_units', 'update_lease', 'post_rent', 'publish_listing', 'market_search', 'property_comps']) assert.ok(names.includes(n), n)
  const ok = await mcp('tools/call', {name: 'summary', arguments: {}})
  assert.equal(JSON.parse(ok.result.content[0].text).properties, 2)
  const no = await mcp('tools/call', {name: 'summary', arguments: {}}, null)
  assert.ok(no.result.isError); assert.match(no.result.content[0].text, /workspace key/)
  assert.equal((await req('/mcp', {body: {jsonrpc: '2.0', method: 'notifications/initialized'}, key: null})).status, 202)
})

test('REST record routes mirror the tools', async () => {
  const made = await req('/api/v1/tenants', {body: {name: 'Rest Tenant'}})
  assert.equal(made.status, 201)
  const t = await made.json() as any
  assert.equal(((await (await req('/api/v1/tenants/' + t.id, {method: 'PATCH', body: {phone: '831-555-0100'}})).json()) as any).phone, '831-555-0100')
  assert.ok(((await (await req('/api/v1/tenants')).json()) as any[]).some(x => x.id === t.id))
  assert.equal((await req('/api/v1/tenants/' + t.id, {method: 'DELETE'})).status, 200)
  assert.equal((await req('/api/v1/tenants/' + t.id)).status, 404)
  assert.equal((await req('/healthz', {key: null})).status, 200)
})

test('map tiles come through this server, cached, and bad coordinates are refused', async () => {
  const r = await req('/tiles/12/655/1586.png', {key: null})
  assert.equal(r.status, 200); assert.equal(r.headers.get('content-type'), 'image/png'); assert.match(r.headers.get('cache-control')!, /max-age=604800/)
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [137, 80, 78, 71])
  assert.equal((await req('/tiles/12/4096/1.png', {key: null})).status, 404)
  assert.equal((await req('/tiles/20/1/1.png', {key: null})).status, 404)
  assert.equal((await req('/tiles/17/0/0.png', {key: null})).status, 502)
})

test('metro pages: index of 20, buy/rent/sold pages, unknown metro 404', async () => {
  const index = await (await req('/metros', {key: null})).text()
  assert.equal((index.match(/class="rank"/g) ?? []).length, 20)
  assert.ok(index.includes('href="/metros/new-york/rent"'))
  const sold = await req('/metros/new-york/sold', {key: null})
  assert.equal(sold.status, 200)
  const html = await sold.text()
  assert.ok(html.includes('Recently sold in the New York metro') && html.includes('name="metro" value="new-york"'))
  assert.equal((await req('/metros/atlantis', {key: null})).status, 404)
  const api = await (await req('/api/v1/homes?metro=chicago&status=for-rent', {key: null})).json() as any
  assert.equal(api.query.metro, 'chicago')
})

test('SEO surface: robots, sitemaps, IndexNow key, hubs and city 404s', async () => {
  const robots = await (await req('/robots.txt', {key: null})).text()
  assert.ok(robots.includes('Sitemap: https://property.test/sitemap.xml') && robots.includes('Disallow: /api/'))
  assert.match(await (await req('/sitemap.xml', {key: null})).text(), /<sitemapindex/)
  const pages = await (await req('/sitemaps/pages.xml', {key: null})).text()
  assert.ok(pages.includes('/rentals</loc>') && pages.includes('/metros/new-york/rent</loc>'))
  const {indexNowKey} = await import('../src/seo.ts')
  const k = indexNowKey(origin)
  assert.equal(await (await req(`/${k}.txt`, {key: null})).text(), k)
  assert.equal((await req('/0123456789abcdef0123456789abcdef.txt', {key: null})).status, 404)
  assert.equal((await req('/rentals', {key: null})).status, 200)
  assert.equal((await req('/rentals/zz', {key: null})).status, 404)
  assert.equal((await req('/rentals/ca/nowhere-at-all', {key: null})).status, 404)
})

test('live departures: proxied from nichedb, departed trains dropped, bad input refused', async () => {
  const r = await req('/api/v1/transit/bay-area/BALB', {key: null})
  assert.equal(r.status, 200)
  const d = await r.json() as any
  assert.deepEqual([d.station.name, d.arrivals.map((x: any) => x.line), d.schedule.weekday[0].first], ['Balboa Park', ['Blue-N', 'Green-S'], '04:51'])
  assert.equal(d.arrivals[1].toward, 'Daly City', 'a missing destination comes from the timetable')
  assert.equal((await req('/api/v1/transit/atlantis/BALB', {key: null})).status, 404)
  assert.equal((await req('/api/v1/transit/bay-area/x%3Cy', {key: null})).status, 404)
})

test('price statistics never mix currencies', () => {
  assert.deepEqual(stats([{price: 100, currency: 'USD'}, {price: 300, currency: 'USD'}, {price: 50, currency: 'GBP'}, {price: null, currency: 'USD'}]),
    [{currency: 'USD', count: 2, median: 200, low: 100, high: 300}, {currency: 'GBP', count: 1, median: 50, low: 50, high: 50}])
})

test('commercial pages: lease by default, sale on its own path, in the nav and the sitemap', async () => {
  const lease = await req('/commercial', {key: null})
  assert.equal(lease.status, 200)
  const html = await lease.text()
  assert.match(html, /<h1>Commercial space for lease<\/h1>/)
  assert.match(html, /<a href="\/commercial" aria-current="page">Commercial<\/a>/)
  assert.match(html, /<a class="chip" aria-current="page" href="\/commercial">For lease<\/a>/)
  const sale = await (await req('/commercial/for-sale?q=San%20Francisco%2C%20CA', {key: null})).text()
  assert.match(sale, /<h1>Commercial property for sale in San Francisco, CA<\/h1>/)
  assert.match(sale, /href="\/commercial\/for-sale\?q=San%20Francisco%2C%20CA"/)
  assert.match(sale, /noindex/)
})
