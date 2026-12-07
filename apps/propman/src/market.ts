import {Fault, slug} from './core.ts'

/**
 * Public market data, read from nichedb.dev's `housing` and `listings`
 * collections (keyless). Nothing here is ours: every row keeps its source and
 * links back to nichedb, which names the licence.
 */
const NICHEDB = 'https://nichedb.dev/api/v1'
const KIND: Record<string, string> = {sale: 'property-sale', listing: 'property-listing', permit: 'building-permit', statistic: 'housing-statistic'}
export const MARKET_KINDS = Object.keys(KIND)
export const MARKET_USES = ['residential', 'commercial', 'industrial', 'land', 'mixed']

const cache = new Map<string, {at: number; value: any}>()
// nichedb allows an anonymous caller 600 requests an hour. Page views spend at most this many, so a crawler
// walking every home page cannot use up the allowance the listing index needs; past it, cached copies or nothing.
// With a key (data plan: 120,000 an hour) the budget is far higher; anonymous it stays under the 600 limit.
const BUDGET = Number(process.env.NICHEDB_BUDGET_PER_HOUR ?? (process.env.NICHEDB_API_KEY ? 20000 : 380))
const spent = {hour: -1, n: 0}
export function spend(url: string) {
  if (!url.startsWith('https://nichedb.dev/')) return true
  const h = Math.floor(Date.now() / 36e5)
  if (spent.hour !== h) { spent.hour = h; spent.n = 0 }
  if (spent.n >= BUDGET) return false
  spent.n++; return true
}
const inflight = new Map<string, Promise<any>>()
/** Fetch JSON with a cache; concurrent calls for the same URL share one request. */
export function cached(url: string, ms: number, timeout = 8000): Promise<any> {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < ms) return Promise.resolve(hit.value)
  let p = inflight.get(url)
  if (!p) { p = fetchCached(url, ms, timeout).finally(() => inflight.delete(url)); inflight.set(url, p) }
  return p
}
async function fetchCached(url: string, ms: number, timeout: number) {
  const hit = cache.get(url)
  if (hit && Date.now() - hit.at < ms) return hit.value
  if (!spend(url)) { if (hit) return hit.value; throw new Fault(503, 'Public data is busy right now. Try again in a few minutes.') }
  let r: Response
  try { r = await fetch(url, {signal: AbortSignal.timeout(timeout), headers: {accept: 'application/json', 'user-agent': 'propman/0.1 (+https://property.pit.world)', ...(process.env.NICHEDB_API_KEY && url.startsWith('https://nichedb.dev/') ? {authorization: 'Bearer ' + process.env.NICHEDB_API_KEY} : {})}}) }
  catch { if (hit) return hit.value; throw new Fault(502, 'The public data source did not answer in time. Try again, or narrow the search.') }
  const value: any = await r.json().catch(() => null)
  // Rate-limited or failing: the last good copy beats an empty page.
  if (!r.ok || !value || value.error) { if (hit) return hit.value; throw new Fault(502, 'The public data source is busy. Try again in a moment.') }
  if (cache.size > 300) cache.delete(cache.keys().next().value!)
  cache.set(url, {at: Date.now(), value})
  return value
}

/** US street address to coordinates, from the Census Bureau's keyless geocoder. Null when it finds nothing. */
export async function geocode(address: string): Promise<{lat: number; lon: number; matched: string; city?: string; region?: string; postal_code?: string} | null> {
  if (typeof address !== 'string' || address.trim().length < 6 || address.length > 300) throw new Fault(400, 'Give a full street address, e.g. "1101 Pine Dr, Felton, CA 95018".')
  const url = 'https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?benchmark=Public_AR_Current&format=json&address=' + encodeURIComponent(address.trim())
  let body: any
  try { body = await cached(url, 864e5, 6000) } catch { return null }
  const m = body?.result?.addressMatches?.[0]
  if (!m?.coordinates) return null
  const c = m.addressComponents ?? {}
  return {lat: Math.round(m.coordinates.y * 1e6) / 1e6, lon: Math.round(m.coordinates.x * 1e6) / 1e6, matched: m.matchedAddress, city: c.city, region: c.state, postal_code: c.zip}
}

const tagOf = (tags: string[], prefix: string) => tags.find(t => t.startsWith(prefix + ':'))?.slice(prefix.length + 1)

/** One nichedb item, cut down to what a landlord reads. Absent stays absent. */
function row(i: any) {
  const d = i.data ?? {}, place = d.place ?? {}, tags: string[] = i.tags ?? []
  const pick = (...v: unknown[]) => v.find(x => x !== undefined && x !== null && x !== '')
  return {
    kind: Object.keys(KIND).find(k => KIND[k] === i.kind) ?? i.kind,
    title: i.title,
    summary: typeof i.summary === 'string' ? i.summary.slice(0, 320) : undefined,
    price: pick(d.price, d.salePrice, d.amount),
    currency: pick(d.currency, d.price !== undefined ? 'USD' : undefined),
    date: pick(d.soldOn, d.saleDate, d.issuedOn, (i.published_at ?? '').slice(0, 10)),
    use: pick(d.use, tagOf(tags, 'use')),
    property_type: pick(d.propertyType, tagOf(tags, 'property-type')),
    bedrooms: pick(d.bedrooms, d.beds), bathrooms: pick(d.bathrooms, d.baths), floor_area: pick(d.squareFeet, d.sqft, d.livingArea, d.floorArea),
    address: pick(place.address, d.address), city: pick(place.city, d.city, tagOf(tags, 'city')), region: pick(place.state, d.state, tagOf(tags, 'state')), postal_code: pick(place.postcode, d.postalCode, d.zip, tagOf(tags, 'zip')),
    status: tagOf(tags, 'status'),
    distance_km: typeof i.distance === 'number' ? Math.round(i.distance * 10) / 10 : undefined,
    image: i.image_url ?? undefined,
    source: i.source, url: i.url, record: `https://nichedb.dev/c/${i.collection}/${i.id}`,
  }
}

export type MarketQuery = {q?: unknown; kind?: unknown; use?: unknown; near?: unknown; lat?: unknown; lon?: unknown; city?: unknown; region?: unknown; radius_km?: unknown; limit?: unknown}

/**
 * Search public sales, listings, permits and statistics. With a place it looks
 * within radius_km first, and falls back to the same city, then the same
 * state, because not every public record carries coordinates.
 */
export async function search(a: MarketQuery) {
  const kind = a.kind === undefined || a.kind === '' ? undefined : String(a.kind)
  if (kind && !KIND[kind]) throw new Fault(400, `kind must be one of: ${MARKET_KINDS.join(', ')}.`)
  const use = a.use === undefined || a.use === '' ? undefined : String(a.use)
  if (use && !MARKET_USES.includes(use)) throw new Fault(400, `use must be one of: ${MARKET_USES.join(', ')}.`)
  const limit = Math.min(Math.max(Number(a.limit) || 20, 1), 50)
  const radius = Math.min(Math.max(Number(a.radius_km) || 10, 0.2), 200)
  let lat = a.lat === undefined || a.lat === '' ? undefined : Number(a.lat), lon = a.lon === undefined || a.lon === '' ? undefined : Number(a.lon)
  let city = a.city ? String(a.city) : undefined, region = a.region ? String(a.region) : undefined
  let matched: string | undefined
  if (a.near) {
    const g = await geocode(String(a.near))
    if (!g) throw new Fault(404, 'Could not place that address (the lookup covers US street addresses). Pass city and region instead.')
    lat = g.lat; lon = g.lon; city ??= g.city; region ??= g.region; matched = g.matched
  }
  if ((lat !== undefined && !(lat >= -90 && lat <= 90)) || (lon !== undefined && !(lon >= -180 && lon <= 180))) throw new Fault(400, 'lat and lon must be coordinates.')
  const base = new URLSearchParams({collection: 'housing', limit: String(limit)})
  if (kind) base.set('kind', KIND[kind])
  const tags = (...extra: (string | undefined)[]) => [use && 'use:' + use, ...extra].filter(Boolean).join(',')
  const run = async (path: string, p: URLSearchParams, t: string) => {
    if (t) p.set('tags', t)
    const body = await cached(`${NICHEDB}/${path}?${p}`, 6e5)
    if (body.error) throw new Fault(502, 'The public data source could not run that search: ' + String(body.error).slice(0, 160))
    return (body.items ?? []).map(row)
  }

  if (typeof a.q === 'string' && a.q.trim()) {
    const p = new URLSearchParams(base); p.set('q', a.q.trim().slice(0, 120))
    return {scope: 'text', results: await run('search', p, tags(city && 'city:' + slug(city), region && 'state:' + slug(region)))}
  }
  const tries: {scope: string; path: string; p: URLSearchParams; t: string}[] = []
  if (lat !== undefined && lon !== undefined) {
    const p = new URLSearchParams(base); p.set('lat', String(lat)); p.set('long', String(lon)); p.set('radius', String(radius)); p.set('sort', 'distance')
    tries.push({scope: `within ${radius} km`, path: 'items', p, t: tags()})
  }
  if (city) tries.push({scope: 'same city', path: 'items', p: new URLSearchParams(base), t: tags('city:' + slug(city))})
  if (region) tries.push({scope: 'same state', path: 'items', p: new URLSearchParams(base), t: tags('state:' + slug(region))})
  if (!tries.length) tries.push({scope: 'latest', path: 'items', p: new URLSearchParams(base), t: tags()})
  let last: unknown
  for (const t of tries) {
    try {
      const results = await run(t.path, t.p, t.t)
      if (results.length) return {scope: t.scope, matched, results}
    } catch (e) { last = e }
  }
  if (last && tries.length === 1) throw last
  return {scope: 'none', matched, results: [], note: 'No public records matched. nichedb.dev/c/housing lists the places covered so far.'}
}

const BEDS = ['studio', 'oneBedroom', 'twoBedroom', 'threeBedroom', 'fourBedroom']
/**
 * HUD's Fair Market Rent for the metro area or county nearest a point (US only), from nichedb.
 * It is a payment standard (40th percentile gross rent), not what one home rents for.
 */
export async function fairRent(lat?: number | null, lon?: number | null, region?: string | null, bedrooms?: number | null) {
  const p = new URLSearchParams({collection: 'housing', kind: 'housing-statistic', tags: ['rent', region && 'state:' + slug(region)].filter(Boolean).join(','), limit: '1'})
  if (lat == null || lon == null) return null
  p.set('lat', String(lat)); p.set('long', String(lon)); p.set('radius', '150'); p.set('sort', 'distance')
  let body: any
  try { body = await cached(`${NICHEDB}/items?${p}`, 864e5) } catch { return null }
  const d = body?.items?.[0]?.data
  if (!d?.rents) return null
  const key = bedrooms == null ? undefined : BEDS[Math.min(Math.max(Math.round(bedrooms), 0), 4)]
  return {area: d.place?.area ?? d.measure?.area, year: d.fiscalYear ?? d.measure?.period, rents: d.rents, for_bedrooms: key ? d.rents[key] : undefined,
    note: 'HUD Fair Market Rent: the 40th percentile gross rent (rent plus utilities) for the whole area. A benchmark, not what one home rents for.', source: d.dataset ?? 'HUD Fair Market Rents', record: `https://nichedb.dev/c/housing/${body.items[0].id}`}
}

/** Median and range of the prices in a result set, per currency. Never mixes currencies. */
export function stats(results: any[]) {
  const by: Record<string, number[]> = {}
  for (const r of results) if (typeof r.price === 'number' && r.price > 0 && r.currency) (by[r.currency] ??= []).push(r.price)
  return Object.entries(by).map(([currency, v]) => {
    v.sort((x, y) => x - y)
    const mid = v.length >> 1
    return {currency, count: v.length, median: v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2, low: v[0], high: v[v.length - 1]}
  })
}
