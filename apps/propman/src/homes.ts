import {Fault, slug} from './core.ts'
import {cached, fairRent} from './market.ts'
import {metro as findMetro, bbox, inBox, type Metro} from './metros.ts'

/**
 * Homes: one shape over three sources.
 *  - Listings on the open market, read from nichedb.dev (MLS listings a broker's site publishes, with
 *    the listing agent and MLS named as the listing rules require).
 *  - Recorded sales from county and city open-data portals, read from nichedb.dev.
 *  - Units landlords publish here (location to ZIP only, never a street address).
 */
const API = 'https://nichedb.dev/api/v1'
export const STATUSES = ['for-sale', 'for-rent', 'sold'] as const
export type Status = typeof STATUSES[number]
export const TYPES = ['house', 'condo', 'townhouse', 'multi-family', 'apartment', 'land', 'commercial', 'industrial'] as const
/** Amenity facets, read from a listing's Property Details. A home whose details are unknown matches none. */
type F = Record<string, any>
const any = (l: unknown, re?: RegExp) => Array.isArray(l) && l.some(v => typeof v === 'string' && (!re || re.test(v)))
export const FEATURES = {
  ac: {label: 'Air conditioning', test: (f: F) => any(f.cooling)},
  pool: {label: 'Pool', test: (f: F) => any(f.pool, /^(?!.*(association|community)).*$/i)},
  garage: {label: 'Garage', test: (f: F) => (f.garageCount ?? 0) > 0 || any(f.parking, /garage/i)},
  fireplace: {label: 'Fireplace', test: (f: F) => (f.fireplacesCount ?? 0) > 0 || any(f.fireplace)},
  laundry: {label: 'In-home laundry', test: (f: F) => any(f.laundry, /inside|in unit|individual|laundry room|in garage|in kitchen|level|closet|washer|dryer/i)},
  view: {label: 'View', test: (f: F) => any(f.view, /^(?!neighborhood$).+/i)},
  'single-story': {label: 'Single story', test: (f: F) => f.storiesCount === 1},
} as const
export type Feature = keyof typeof FEATURES
export const FEATURE_KEYS = Object.keys(FEATURES) as Feature[]
export const SORTS = ['newest', 'price-low', 'price-high', 'sqft'] as const

export type Home = {
  id: string; status: Status | 'pending' | 'off-market'; price?: number; currency: string; per?: 'month'
  beds?: number; baths?: number; sqft?: number; lotSqft?: number; yearBuilt?: number; type?: string; use?: string
  address?: string; city?: string; region?: string; zip?: string; lat?: number; lon?: number; precise: boolean
  photos: string[]; description?: string; daysOnMarket?: number; listedAt?: string; soldOn?: string; hoa?: number
  openHouses: {start: string; end: string}[]; attribution?: string; source: string; sourceUrl?: string; record?: string
  note?: string; units?: number; previousPrice?: number; seller?: string; contact?: string
  /** The listing's Property Details block, as the broker's feed gives it. */
  details?: {title: string; items: {key: string; label: string; value: string}[]}[]
  /** Normalised amenities for filters (cooling, pool, garageCount, storiesCount...). */
  features?: Record<string, any>
}

const n = (v: unknown) => { const x = typeof v === 'string' && v.trim() !== '' ? Number(v) : v; return typeof x === 'number' && Number.isFinite(x) ? x : undefined }
const s = (v: unknown) => typeof v === 'string' && v.trim() && v !== 'null' ? v.trim() : undefined
const title = (v?: string) => v ? v.toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(Ne|Nw|Se|Sw|Po)\b/g, x => x.toUpperCase()) : v

function typeOf(raw: string | undefined, use?: string) {
  const t = (raw ?? '').toLowerCase()
  if (/condo|co-?op|apartment unit/.test(t)) return 'condo'
  if (/town/.test(t)) return 'townhouse'
  if (/two|three|four|multi|2-4|duplex|triplex|rental|walk ?up|elevator/.test(t)) return 'multi-family'
  if (/land|vacant|lot\b/.test(t)) return 'land'
  if (use === 'commercial' || /commerc|office|retail|store|hotel|garage|warehouse/.test(t)) return 'commercial'
  if (use === 'industrial' || /industr|manufactur/.test(t)) return 'industrial'
  if (/apartment/.test(t)) return 'apartment'
  if (/house|family|residential|dwelling|single/.test(t)) return 'house'
  return raw ? raw.toLowerCase() : undefined
}

/**
 * Ruuster's summary cards (most Bay Area listings, 2026-12-14) say only "Residential", so nichedb has no
 * property type and a House or Condo filter dropped ~86% of homes for sale. Infer it from the record:
 * a unit number in the address is a condo; anything else stays untyped until nichedb has its real type
 * (it fetches each untyped listing's detail once). A lot size says nothing: MLS townhouses and many
 * condos carry one, and guessing "house" from it filed townhouses under House.
 */
export function guessType(d: any): string | undefined {
  if (n(d.bedrooms) == null && n(d.squareFeet) == null) return undefined
  const street = String(s(d.address) ?? '').split(',')[0]
  if (/(#\s*\w|\b(unit|apt|apartment|ste|suite)\s*\w)/i.test(street)) return 'condo'
  return undefined
}

/**
 * Some MLS feeds (SFAR via Ruuster, 2026-12-07) publish commercial LEASES with no isRental flag and a
 * monthly rate as the price: 209 Ocean Ave showed as a $1,700 house for sale. A listing is a lease when
 * its own text says so, or when a "sale" price is too low to buy any building.
 */
const LEASE_TEXT = /\b(for lease|to lease|for rent|lease rate|available for lease|per month|\/mo(nth)?\b|monthly rent|nnn lease|gross lease|sublease)/i
const COMMERCIAL_TEXT = /\b(retail|office|commercial|storefront|store front|restaurant|warehouse|industrial|medical) (space|suite|unit|premises|building|property|opportunity|condo)|\bground[- ]floor retail\b/i
const MIN_SALE_PRICE = 15000
/** "approximately 417 square feet" in a listing's text: the space on offer, when smaller than the building. */
export function statedArea(text?: string) {
  const m = text?.match(/(?:approximately|approx\.?|about|~|±)\s*([\d,]{3,7})\s*(?:\+\/-\s*)?(?:square feet|sq\.? ?ft\.?|sf)\b/i)
  const n = m ? Number(m[1].replace(/,/g, '')) : NaN
  return Number.isFinite(n) && n > 0 ? n : undefined
}
export function looksLikeLease(d: any, text?: string) {
  if (d.isRental === true || d.isRental === 'true') return true
  if (LEASE_TEXT.test(String(d.listingType ?? '')) || /lease/i.test(String(d.propertyType ?? ''))) return true
  if (text && /\b(to lease|for lease|available for lease|lease rate|sublease)\b/i.test(text)) return true
  const price = n(d.price), type = String(d.propertyType ?? '').toLowerCase()
  return price !== undefined && price > 0 && price < MIN_SALE_PRICE && !/land|lot\b|parking/.test(type)
}

/** A nichedb housing item as a Home. Unknown stays undefined; nothing is guessed. */
export function fromNiche(i: any): Home | null {
  const d = i?.data ?? {}
  if (i.kind === 'property-listing') {
    const st = (s(d.mlsStatus) ?? s(d.status) ?? '').toLowerCase()
    const text = s(i.summary) ?? s(d.description)
    const rental = looksLikeLease(d, text)
    // Text alone never makes a listing with bedrooms commercial: "a loft/office space" is a home office (46 Laura St, 2026-12-07).
    const commercial = /commercial/i.test(String(d.propertyType)) || (rental && !!text && !(Number(d.bedrooms) > 0) && COMMERCIAL_TEXT.test(text))
    const area = commercial && rental ? statedArea(text) : undefined
    // A listing that left its source without a sale (nichedb keeps it, marked off market) is not for sale any more.
    const unseen = (n(d.daysOnMarket) != null || d.provider === 'ruuster' || d.mlsId != null) && typeof i.updated_at === 'string' && Date.now() - Date.parse(i.updated_at) > 14 * 864e5
    const gone = unseen || d.discontinued === true || d.discontinued === 'true' || /off.?market|withdrawn|expired|cancel/.test(st)
    const status: Home['status'] = gone ? 'off-market' : /sold|closed/.test(st) ? 'sold' : /pending|contingent|under contract/.test(st) ? 'pending' : rental ? 'for-rent' : 'for-sale'
    let open: any[] = d.openHouses; if (typeof open === 'string') try { open = JSON.parse(open) } catch { open = [] }
    let attr = d.attribution; if (typeof attr === 'string') try { attr = JSON.parse(attr) } catch { attr = undefined }
    const credit = attr ? [attr.agent && `Listed by ${attr.agent}`, attr.office ?? attr.brokerage, attr.mls].filter(Boolean).join(' · ') : undefined
    return {
      id: 'n' + i.id, status, price: n(d.price), currency: s(d.currency) ?? 'USD', per: rental ? 'month' : undefined,
      beds: n(d.bedrooms), baths: n(d.bathrooms), sqft: area && (!n(d.squareFeet) || area < n(d.squareFeet)!) ? area : n(d.squareFeet), lotSqft: n(d.lotSizeSquareFeet) ?? (n(d.lotSizeAcres) ? Math.round(n(d.lotSizeAcres)! * 43560) : undefined),
      yearBuilt: n(d.yearBuilt), type: commercial ? 'commercial' : typeOf(s(d.propertyType)) ?? guessType(d), use: commercial ? 'commercial' : 'residential',
      address: s(d.address)?.split(',')[0], city: s(d.city), region: s(d.state), zip: s(d.postalCode), lat: n(d.latitude), lon: n(d.longitude), precise: true,
      photos: (Array.isArray(d.photos) ? d.photos : [i.image_url]).filter((p: unknown) => typeof p === 'string' && p.startsWith('https://')),
      description: s(i.summary), daysOnMarket: n(d.daysOnMarket), listedAt: s(i.published_at), hoa: n(d.associationFee), previousPrice: n(d.previousPrice),
      openHouses: (Array.isArray(open) ? open : []).filter(o => o?.startsAt && Date.parse(o.endsAt ?? o.startsAt) > Date.now()).map(o => ({start: o.startsAt, end: o.endsAt ?? o.startsAt})),
      details: Array.isArray(d.propertyDetails) ? d.propertyDetails.filter((x: any) => x && typeof x.title === 'string' && Array.isArray(x.items)) : undefined,
      features: d.features && typeof d.features === 'object' && !Array.isArray(d.features) ? d.features : undefined,
      attribution: credit, source: i.source, sourceUrl: s(i.url), record: `https://nichedb.dev/c/housing/${i.id}`,
    }
  }
  if (i.kind === 'property-sale') {
    const p = d.place ?? {}
    if (p.country && p.country !== 'US') return null
    return {
      id: 'n' + i.id, status: 'sold', price: n(d.price), currency: s(d.currency) ?? 'USD', soldOn: s(d.soldOn) ?? s(i.published_at)?.slice(0, 10),
      sqft: n(d.grossSquareFeet) ?? n(d.livingArea), lotSqft: n(d.landSquareFeet), yearBuilt: n(d.yearBuilt), units: n(d.totalUnits) ?? n(d.residentialUnits),
      type: typeOf(s(d.propertyType) ?? s(d.buildingClass), s(d.use)), use: s(d.use),
      address: title(s(p.address)), city: title(s(p.city)), region: s(p.state), zip: s(p.postcode), lat: n(p.lat), lon: n(p.lon), precise: true,
      photos: [], openHouses: [], source: i.source, sourceUrl: s(i.url), record: `https://nichedb.dev/c/housing/${i.id}`,
      note: s(d.nonUseCode) ? `Recorded as a non-market transfer (${s(d.nonUseCode)}), so the price may not reflect the market.` : s(d.source),
    }
  }
  return null
}

/** A unit published here, as a Home. Location stops at the ZIP code. */
export function fromOwn(r: any): Home {
  return {
    id: 'p' + r.id, status: r.status === 'available' ? (r.offer_type === 'sale' ? 'for-sale' : 'for-rent') : r.status === 'pending' ? 'pending' : 'sold',
    price: n(r.price), currency: 'USD', per: r.offer_type === 'sale' ? undefined : 'month', beds: n(r.bedrooms), baths: n(r.bathrooms), sqft: n(r.floor_area),
    yearBuilt: n(r.year_built), type: r.use === 'commercial' ? 'commercial' : typeOf(r.kind), use: r.use, city: r.city, region: r.region, zip: r.postal_code, precise: false,
    photos: [], description: r.description || undefined, listedAt: r.updated_at, openHouses: [], source: 'property-manager', seller: r.seller, contact: r.contact ?? undefined,
    attribution: `Listed by ${r.seller} (landlord) on Property Manager`, note: r.title || undefined,
  }
}

export type Query = {page?: number; metro?: string; q?: string; status?: string; min?: number; max?: number; beds?: number; baths?: number; type?: string; sort?: string; limit?: number; has?: Feature[]}

/** "ac,pool", ["ac", "pool"] or one key -> checked amenity keys. */
function features(v: unknown): Feature[] | undefined {
  if (v === undefined || v === null || v === '') return undefined
  const list = (Array.isArray(v) ? v : String(v).split(',')).map(x => String(x).trim()).filter(Boolean)
  for (const k of list) if (!(FEATURE_KEYS as string[]).includes(k)) throw new Fault(400, `has must be a list of: ${FEATURE_KEYS.join(', ')}.`)
  return list.length ? [...new Set(list)] as Feature[] : undefined
}

/** Read loose input (a form, a query string, tool arguments) into a checked Query. */
export function parseQuery(raw: Record<string, unknown>): Required<Pick<Query, 'status' | 'sort'>> & Query {
  const num = (k: string, max: number) => { const v = raw[k]; if (v === undefined || v === '' || v === null) return undefined; const x = Number(v); if (!Number.isFinite(x) || x < 0 || x > max) throw new Fault(400, `${k} must be a number from 0 to ${max}.`); return x }
  const pick = <T extends readonly string[]>(k: string, list: T, dflt?: T[number]) => { const v = raw[k]; if (v === undefined || v === '' || v === null) return dflt; if (!list.includes(String(v))) throw new Fault(400, `${k} must be one of: ${list.join(', ')}.`); return String(v) as T[number] }
  const q = typeof raw.q === 'string' ? raw.q.trim().slice(0, 120) : undefined
  const m = raw.metro === undefined || raw.metro === '' ? undefined : findMetro(raw.metro)
  if (raw.metro !== undefined && raw.metro !== '' && !m) throw new Fault(404, 'No such metro area. See /metros for the list.')
  return {metro: m?.slug, q: m ? undefined : q || undefined, status: pick('status', STATUSES, 'for-sale')!, sort: pick('sort', SORTS, 'newest')!, type: pick('type', TYPES), has: features(raw.has), min: num('min', 1e10), max: num('max', 1e10), beds: num('beds', 20), baths: num('baths', 20), limit: num('limit', 200), page: num('page', 100)}
}

const STATES: Record<string, string> = {alabama: 'al', alaska: 'ak', arizona: 'az', arkansas: 'ar', california: 'ca', colorado: 'co', connecticut: 'ct', delaware: 'de', florida: 'fl', georgia: 'ga', hawaii: 'hi', idaho: 'id', illinois: 'il', indiana: 'in', iowa: 'ia', kansas: 'ks', kentucky: 'ky', louisiana: 'la', maine: 'me', maryland: 'md', massachusetts: 'ma', michigan: 'mi', minnesota: 'mn', mississippi: 'ms', missouri: 'mo', montana: 'mt', nebraska: 'ne', nevada: 'nv', 'new hampshire': 'nh', 'new jersey': 'nj', 'new mexico': 'nm', 'new york': 'ny', 'north carolina': 'nc', 'north dakota': 'nd', ohio: 'oh', oklahoma: 'ok', oregon: 'or', pennsylvania: 'pa', 'rhode island': 'ri', 'south carolina': 'sc', 'south dakota': 'sd', tennessee: 'tn', texas: 'tx', utah: 'ut', vermont: 'vt', virginia: 'va', washington: 'wa', 'west virginia': 'wv', wisconsin: 'wi', wyoming: 'wy', 'district of columbia': 'dc'}
/** "San Jose, CA", "95129", "Connecticut", "Felton" -> what to filter on. */
export function place(q?: string) {
  if (!q) return {}
  const t = q.toLowerCase().replace(/\s+/g, ' ').trim()
  const zip = t.match(/\b(\d{5})(?:-\d{4})?\s*$/)?.[1]
  if (zip && /^\d{5}/.test(t)) return {zip}
  if (STATES[t]) return {state: STATES[t]}
  if (/^[a-z]{2}$/.test(t) && Object.values(STATES).includes(t)) return {state: t}
  const parts = t.split(',').map(x => x.trim()).filter(Boolean)
  const last = parts.at(-1)!.replace(/\s*\d{5}.*$/, '')
  const state = parts.length > 1 ? (STATES[last] ?? (/^[a-z]{2}$/.test(last) ? last : undefined)) : undefined
  const head = parts.length > 1 && state ? parts.at(-2)! : parts[0]
  if (/^\d+\s+\S/.test(parts[0])) return {text: q, state, zip}
  return {city: slug(head), state, zip}
}

async function page(params: URLSearchParams, pages: number) {
  const out: any[] = []
  let before: string | undefined
  for (let i = 0; i < pages; i++) {
    const p = new URLSearchParams(params); p.set('limit', '100'); if (before) p.set('before', before)
    const body = await cached(`${API}/items?${p}`, 6e5, 9000)
    const items = body.items ?? []
    out.push(...items)
    if (items.length < 100) break
    before = String(items.at(-1).id)
  }
  return out
}

/** Search homes. Own listings are passed in so this module never touches the database. */
export async function search(raw: Record<string, unknown>, own: () => Promise<any[]> = async () => [], indexed: (status: string) => Home[] | null = () => null) {
  const q = parseQuery(raw), where = place(q.q), m: Metro | undefined = q.metro ? findMetro(q.metro) : undefined
  const tags = ['housing', where.state && 'state:' + where.state, where.city && 'city:' + where.city]
  let items: any[] = [], more = false
  const fromIndex = q.status === 'sold' ? null : indexed(q.status)
  const kind = q.status === 'sold' ? 'property-sale' : 'property-listing'
  const offer = q.status === 'for-rent' ? ['rental', 'status:active'] : q.status === 'for-sale' ? ['for-sale', 'status:active'] : []
  if (fromIndex) {
    // Served from the app's own index of active listings: no call to nichedb per page view.
  } else if (m) {
    // A metro is a box around its centre, newest first, paged.
    const p = new URLSearchParams({collection: 'housing', kind, bbox: bbox(m), tags: ['housing', ...offer, q.status === 'sold' && 'us', q.type === 'commercial' && q.status === 'sold' && 'use:commercial'].filter(Boolean).join(',')})
    const pages = q.status === 'sold' ? 2 : 4
    items = await page(p, pages)
    more = items.length >= pages * 100
  } else if (where.text) {
    const p = new URLSearchParams({collection: 'housing', kind, q: where.text, limit: '50'})
    items = (await cached(`${API}/search?${p}`, 6e5)).items ?? []
  } else {
    const p = new URLSearchParams({collection: 'housing', kind})
    const t = [...tags, ...offer, q.status === 'sold' && 'us', q.status === 'sold' && where.zip && 'zip:' + where.zip, q.type === 'commercial' && q.status === 'sold' && 'use:commercial'].filter(Boolean)
    p.set('tags', t.join(','))
    const pages = q.status === 'sold' ? 2 : 4
    items = await page(p, pages)
    more = items.length >= pages * 100
  }
  let homes = fromIndex ? [...fromIndex] : items.map(fromNiche).filter(Boolean) as Home[]
  if (fromIndex && where.text) { const street = where.text.split(',')[0].trim().toLowerCase(); homes = homes.filter(h => (h.address ?? '').toLowerCase().includes(street)) }
  if (q.status !== 'sold' && !fromIndex) {
    try { homes = [...(await own()).map(fromOwn).filter(h => !m || (h.region && m.states.includes(h.region.toUpperCase()))), ...homes] } catch { /* the database may be failing over; market listings still show */ }
  }
  const total = homes.length
  homes = homes.filter(h => {
    if (q.status === 'sold' ? h.status !== 'sold' : !(h.status === q.status || (h.status === 'pending' && q.status === 'for-sale'))) return false
    if (m && h.precise && !inBox(m, h.lat, h.lon)) return false
    if (m && !h.precise && !(h.region && m.states.includes(h.region.toUpperCase()))) return false
    if (where.zip && h.zip && h.zip.slice(0, 5) !== where.zip) return false
    if (where.zip && !h.zip) return false
    if (where.city && h.city && slug(h.city) !== where.city) return false
    if (where.state && h.region && h.region.toLowerCase() !== where.state) return false
    if (q.min !== undefined && !(h.price! >= q.min)) return false
    if (q.max !== undefined && !(h.price! <= q.max)) return false
    if (q.beds !== undefined && !(h.beds! >= q.beds)) return false
    if (q.baths !== undefined && !(h.baths! >= q.baths)) return false
    if (q.type && h.type !== q.type && !(q.type === 'commercial' && h.use === 'commercial')) return false
    return true
  })
  // Facet counts over everything the other filters kept, so each chip says what checking it leaves.
  const known = homes.filter(h => h.features)
  const facets = {known: known.length, counts: Object.fromEntries(FEATURE_KEYS.map(k => [k, known.filter(h => FEATURES[k].test(h.features!) && (q.has ?? []).every(o => FEATURES[o].test(h.features!))).length])) as Record<Feature, number>}
  if (q.has?.length) homes = homes.filter(h => h.features && q.has!.every(k => FEATURES[k].test(h.features!)))
  const by: Record<string, (a: Home, b: Home) => number> = {
    'newest': (a, b) => Date.parse(b.soldOn ?? b.listedAt ?? '0') - Date.parse(a.soldOn ?? a.listedAt ?? '0'),
    'price-low': (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity),
    'price-high': (a, b) => (b.price ?? -1) - (a.price ?? -1),
    'sqft': (a, b) => (b.sqft ?? -1) - (a.sqft ?? -1),
  }
  homes.sort(by[q.sort])
  const per = q.limit ?? 60, pg = Math.max(1, Math.floor(q.page ?? 1)), pages = Math.max(1, Math.ceil(homes.length / per))
  const shown = homes.slice((pg - 1) * per, pg * per)
  const pinned = shown.filter(h => h.precise && h.lat != null && h.lon != null)
  return {query: q, metro: m, where, page: pg, pages, count: homes.length, more, scanned: total, facets, homes: shown, center: pinned.length ? {lat: pinned.reduce((s, h) => s + h.lat!, 0) / pinned.length, lon: pinned.reduce((s, h) => s + h.lon!, 0) / pinned.length} : null}
}

/** One home by id: nN for a nichedb record, pUUID for a unit published here. */
export async function get(id: string, own: (uuid: string) => Promise<any>, indexed?: (id: string) => Home | undefined) {
  const known = indexed?.(id)
  if (known) return known
  if (/^p[\da-f-]{36}$/i.test(id)) return fromOwn(await own(id.slice(1)))
  if (!/^n\d{1,15}$/.test(id)) throw new Fault(404, 'No such home.')
  let body: any
  try { body = await cached(`${API}/items/${id.slice(1)}`, 6e5) } catch (e) { if (e instanceof Fault && e.status === 502) throw new Fault(404, 'No such home.'); throw e }
  const h = body?.item && body.item.collection === 'housing' ? fromNiche(body.item) : null
  if (!h) throw new Fault(404, 'No such home.')
  return h
}

/** The latest US 30-year fixed rate (Freddie Mac survey, via nichedb). */
export async function mortgageRate() {
  try {
    const body = await cached(`${API}/items?collection=housing&kind=housing-statistic&tags=mortgage,30-year&limit=1`, 36e5)
    const m = body.items?.[0]?.data?.measure
    return typeof m?.value === 'number' ? {rate: m.value, week: m.period, source: 'Freddie Mac Primary Mortgage Market Survey'} : null
  } catch { return null }
}

/** Monthly cost of buying at a price: principal and interest, tax, insurance and HOA. Estimates, labelled as such. */
export function payment(price: number, rate: number, o: {down?: number; years?: number; taxRate?: number; insRate?: number; hoa?: number} = {}) {
  const down = o.down ?? 0.2, years = o.years ?? 30, loan = price * (1 - down), r = rate / 100 / 12, k = years * 12
  const pi = r ? loan * r / (1 - (1 + r) ** -k) : loan / k
  const tax = price * (o.taxRate ?? 0.011) / 12, ins = price * (o.insRate ?? 0.0035) / 12, hoa = o.hoa ?? 0
  return {total: Math.round(pi + tax + ins + hoa), principalInterest: Math.round(pi), tax: Math.round(tax), insurance: Math.round(ins), hoa: Math.round(hoa), loan: Math.round(loan), down: Math.round(price * down)}
}

/** What goes around a home's page: nearby sales, similar homes, the rent benchmark, the mortgage rate. Each part fails alone. */
export async function extras(h: Home, pool?: Home[]) {
  const near = async (kind: string, radius: number) => {
    if (h.lat == null || h.lon == null) return []
    const p = new URLSearchParams({collection: 'housing', kind, lat: String(h.lat), long: String(h.lon), radius: String(radius), sort: 'distance', limit: '12'})
    // A distance search over every sale can take seconds: the page waits 2.5 s at most, and the lookup
    // finishes in the background so the next view of this area has it from the cache.
    const lookup = cached(`${API}/items?${p}`, 864e5, 20000).then(b => ((b.items ?? []).map(fromNiche).filter((x: Home | null) => x && x.id !== h.id)) as Home[]).catch(() => [] as Home[])
    return Promise.race([lookup, new Promise<Home[]>(ok => setTimeout(() => ok([]), 2500))])
  }
  const [rate, rent, sold, similar] = await Promise.all([
    mortgageRate(),
    h.use === 'commercial' ? null : fairRent(h.lat, h.lon, h.region, h.beds).catch(() => null),
    near('property-sale', 3),
    h.status === 'sold' ? Promise.resolve([]) : pool && h.lat != null && h.lon != null
      // Nearby homes from the app's own index, nearest first, within about 15 km.
      ? Promise.resolve(pool.filter(x => x.id !== h.id && x.lat != null && x.lon != null).map(x => ({x, d: (x.lat! - h.lat!) ** 2 + ((x.lon! - h.lon!) * Math.cos(h.lat! * Math.PI / 180)) ** 2})).filter(e => e.d < 0.0185).sort((a, b) => a.d - b.d).slice(0, 12).map(e => e.x))
      : near('property-listing', 15),
  ])
  return {rate, rent, sold: sold.slice(0, 8), similar: similar.filter(x => x.status !== 'sold' && x.status !== 'off-market').slice(0, 6)}
}
