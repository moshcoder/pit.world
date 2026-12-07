import {slug, sha} from './core.ts'
import {fromNiche, fromOwn, type Home} from './homes.ts'

/**
 * Search-engine and answer-engine surface: an index of every active listing (rebuilt in the background),
 * the city and state pages built from it with figures an answer engine can quote, sitemaps, and IndexNow.
 */
export const OFFERS = {'for-sale': {path: 'homes-for-sale', label: 'Homes for sale', noun: 'homes for sale', tag: 'for-sale'}, 'for-rent': {path: 'rentals', label: 'Rentals', noun: 'rentals', tag: 'rental'}} as const
export type Offer = keyof typeof OFFERS
export const offerOfPath = (p: string) => (Object.keys(OFFERS) as Offer[]).find(k => OFFERS[k].path === p)

export const STATE_NAMES: Record<string, string> = {AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming'}

/** The page of one home: id plus a readable address, so the URL itself says what the page is. */
export function homePath(h: Pick<Home, 'id' | 'address' | 'city' | 'region' | 'zip' | 'type' | 'precise'>) {
  const words = slug([h.precise ? h.address : (h.type ?? 'home'), h.city, h.region, h.zip].filter(Boolean).join(' ')).slice(0, 90)
  return `/homes/${h.id}${words ? '/' + words : ''}`
}
export const cityPath = (offer: Offer, state: string, city: string) => `/${OFFERS[offer].path}/${state.toLowerCase()}/${slug(city)}`
export const statePath = (offer: Offer, state: string) => `/${OFFERS[offer].path}/${state.toLowerCase()}`

type Entry = {id: string; path: string; offer: Offer; city: string; state: string; zip?: string; price?: number; beds?: number; sqft?: number; type?: string; updated?: string}
export type CityStats = {offer: Offer; city: string; state: string; count: number; median?: number; low?: number; high?: number; perSqft?: number; byBeds: Record<string, {count: number; median: number}>; zips: [string, number][]; types: [string, number][]; newest?: string}

const median = (v: number[]) => { if (!v.length) return undefined; const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2 }
const pct = (v: number[], p: number) => { if (!v.length) return undefined; const s = [...v].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))] }

export class SeoIndex {
  entries: Entry[] = []
  /** Every active home by id, and per offer, so pages are served without calling nichedb. */
  homes = new Map<string, Home>()
  byOffer: Record<Offer, Home[]> = {'for-sale': [], 'for-rent': []}
  builtAt = 0
  building: Promise<void> | null = null
  /** The last build stopped early (nichedb down or rate-limited): try again soon. */
  incomplete = false
  pausedAt?: number
  /** True once one full read of every listing has finished; until then list() returns null. */
  complete = false
  private pending: {cursor: Record<string, string>; done: Record<string, boolean>; entries: Entry[]; homes: Map<string, Home>} | null = null
  known = new Set<string>()
  own: () => Promise<any[]>
  onNew: (paths: string[]) => void
  api: string
  constructor(own: () => Promise<any[]> = async () => [], onNew: (paths: string[]) => void = () => {}, api = 'https://nichedb.dev/api/v1') {
    this.own = own; this.onNew = onNew; this.api = api
  }

  /** Read every active listing (rentals and homes for sale) from nichedb, plus units published here. */
  async build(maxPages = 250) {
    const run = this.pending ??= {cursor: {} as Record<string, string>, done: {} as Record<string, boolean>, entries: [] as Entry[], homes: new Map<string, Home>()}
    const next = run.entries, homes = run.homes
    let complete = true
    const keep = (h: Home, offer: Offer) => { if (!homes.has(h.id)) next.push(this.entry(h, offer)); homes.set(h.id, {...h, photos: h.photos.slice(0, 40)}) }
    for (const offer of Object.keys(OFFERS) as Offer[]) {
      if (run.done[offer]) continue
      let before = run.cursor[offer] ?? ''
      for (let i = 0; i < maxPages; i++) {
        const p = new URLSearchParams({collection: 'housing', kind: 'property-listing', tags: `${OFFERS[offer].tag},status:active`, limit: '100'})
        if (before) p.set('before', before)
        let items: any[] = []
        try {
          const r = await fetch(`${this.api}/items?${p}`, {signal: AbortSignal.timeout(20000), headers: {'user-agent': 'PropertyManager/0.1 (+https://property.pit.world)', ...(process.env.NICHEDB_API_KEY ? {authorization: 'Bearer ' + process.env.NICHEDB_API_KEY} : {})}})
          const body: any = await r.json()
          if (!r.ok || body?.error || !Array.isArray(body?.items)) { complete = false; console.error('seo index: nichedb refused', r.status, String(body?.error ?? '').slice(0, 120)); break }
          items = body.items
        } catch { complete = false; break }
        for (const it of items) {
          const h = fromNiche(it)
          if (h && (h.status === offer || (h.status === 'pending' && offer === 'for-sale'))) keep(h, offer)
        }
        if (items.length < 100) { run.done[offer] = true; break }
        before = String(items.at(-1).id); run.cursor[offer] = before
        await new Promise(ok => setTimeout(ok, 150))
      }
    }
    if (!complete) { this.incomplete = true; this.pausedAt = Date.now(); this.builtAt = this.builtAt || 1; console.error('seo index: paused at', next.length, 'listings; resuming soon'); return }
    this.pending = null
    try { for (const r of await this.own()) { const h = fromOwn(r); if (h.status === 'for-sale' || h.status === 'for-rent') keep(h, h.status) } } catch {}
    const fresh = next.filter(e => e.city && e.state)
    const added = this.builtAt ? fresh.filter(e => !this.known.has(e.id)).map(e => e.path) : []
    // A failed read (nichedb down or rate-limited) never replaces a good index with an empty one.
    this.incomplete = false
    // A full read that comes back far smaller than the last one is suspect: keep the previous index.
    if (this.entries.length && fresh.length < this.entries.length * 0.5) { console.error('seo index: keeping the previous index', this.entries.length, 'over', fresh.length); this.builtAt = Date.now(); return }
    this.entries = fresh; this.known = new Set(fresh.map(e => e.id)); this.builtAt = Date.now()
    this.homes = homes; this.complete = true
    this.byOffer = {'for-sale': [...homes.values()].filter(h => h.status === 'for-sale' || h.status === 'pending'), 'for-rent': [...homes.values()].filter(h => h.status === 'for-rent')}
    if (added.length) this.onNew(added)
  }
  private entry(h: Home, offer: Offer): Entry {
    return {id: h.id, path: homePath(h), offer, city: h.city!, state: (h.region ?? '').toUpperCase(), zip: h.zip?.slice(0, 5), price: h.price, beds: h.beds, sqft: h.sqft, type: h.type, updated: h.listedAt}
  }
  /** Build now if never built; otherwise refresh in the background when older than maxAge. */
  /** The active homes for an offer, or null before the first build. */
  list(status: string) { return this.complete && (status === 'for-sale' || status === 'for-rent') ? this.byOffer[status as Offer] : null }
  async ready(maxAge = 2 * 36e5) {
    if (!this.builtAt) { this.building ??= this.build().finally(() => { this.building = null }); await this.building; return }
    if ((Date.now() - this.builtAt > maxAge || (this.incomplete && Date.now() - (this.pausedAt ?? 0) > 10 * 6e4)) && !this.building) this.building = this.build().catch(() => {}).finally(() => { this.building = null })
  }

  stats(offer: Offer, state: string, citySlug: string): CityStats | null {
    const list = this.entries.filter(e => e.offer === offer && e.state === state.toUpperCase() && slug(e.city) === citySlug)
    if (!list.length) return null
    const prices = list.map(e => e.price).filter((v): v is number => typeof v === 'number' && v > 0)
    const perSqft = list.filter(e => e.price && e.sqft && e.sqft > 150).map(e => e.price! / e.sqft!)
    const byBeds: CityStats['byBeds'] = {}
    for (const b of [0, 1, 2, 3, 4]) {
      const v = list.filter(e => (b === 4 ? (e.beds ?? -1) >= 4 : e.beds === b) && e.price).map(e => e.price!)
      if (v.length >= 2) byBeds[b === 4 ? '4+' : String(b)] = {count: v.length, median: median(v)!}
    }
    const count = (k: 'zip' | 'type') => Object.entries(list.reduce((m: Record<string, number>, e) => { const v = e[k]; if (v) m[v] = (m[v] ?? 0) + 1; return m }, {})).sort((a, b) => b[1] - a[1])
    return {offer, city: list[0].city, state: state.toUpperCase(), count: list.length, median: median(prices), low: pct(prices, .1), high: pct(prices, .9), perSqft: median(perSqft), byBeds, zips: count('zip').slice(0, 8), types: count('type').slice(0, 5),
      newest: list.map(e => e.updated).filter(Boolean).sort().at(-1)}
  }
  /** Cities with listings, biggest first; optionally one state. */
  cities(offer: Offer, state?: string, min = 1) {
    const m = new Map<string, {city: string; state: string; count: number}>()
    for (const e of this.entries) {
      if (e.offer !== offer || (state && e.state !== state.toUpperCase())) continue
      const k = e.state + '|' + slug(e.city)
      const c = m.get(k) ?? {city: e.city, state: e.state, count: 0}
      c.count++; m.set(k, c)
    }
    return [...m.values()].filter(c => c.count >= min).sort((a, b) => b.count - a.count)
  }
  states(offer: Offer) {
    const m = new Map<string, number>()
    for (const e of this.entries) if (e.offer === offer) m.set(e.state, (m.get(e.state) ?? 0) + 1)
    return [...m.entries()].filter(([s]) => STATE_NAMES[s]).sort((a, b) => b[1] - a[1])
  }
}

/** Questions people ask about a city's market, answered only from the figures on the page. */
export function faq(s: CityStats, extra: {fairRent?: any; mortgage?: number} = {}) {
  const where = `${s.city}, ${s.state}`, money = (v?: number) => v == null ? '' : '$' + Math.round(v).toLocaleString('en-US')
  const rent = s.offer === 'for-rent', out: {q: string; a: string}[] = []
  out.push({q: `How many ${OFFERS[s.offer].noun} are there in ${where}?`, a: `${s.count.toLocaleString('en-US')} ${s.count === 1 ? (rent ? 'rental is' : 'home is') : OFFERS[s.offer].noun + ' are'} listed on Property Manager in ${where} right now, from listings published by brokers, property managers and landlords. The count updates every few hours.`})
  if (s.median) out.push({q: rent ? `What is the median rent in ${where}?` : `What is the median asking price for a home in ${where}?`, a: `The median ${rent ? 'asking rent' : 'asking price'} across current listings is ${money(s.median)}${rent ? ' a month' : ''}${s.low && s.high ? `; most fall between ${money(s.low)} and ${money(s.high)}${rent ? ' a month' : ''}` : ''}.`})
  const beds = Object.entries(s.byBeds)
  if (beds.length) out.push({q: rent ? `How much is rent for an apartment in ${where} by bedrooms?` : `How much do homes in ${where} cost by bedrooms?`, a: beds.map(([b, v]) => `${b === '0' ? 'Studio' : b + ' bedroom' + (b === '1' ? '' : 's')}: ${money(v.median)}${rent ? '/month' : ''} median (${v.count} listings)`).join('; ') + '.'})
  if (s.perSqft && !rent) out.push({q: `What is the price per square foot in ${where}?`, a: `The median asking price per square foot is ${money(s.perSqft)} across listings that state their size.`})
  if (rent && extra.fairRent?.rents) out.push({q: `What is the HUD Fair Market Rent in ${where}?`, a: `For ${extra.fairRent.year}, HUD's Fair Market Rent for the ${extra.fairRent.area} area is ${money(extra.fairRent.rents.oneBedroom)} for one bedroom, ${money(extra.fairRent.rents.twoBedroom)} for two and ${money(extra.fairRent.rents.threeBedroom)} for three. It is rent plus utilities at the 40th percentile, used for housing vouchers.`})
  if (!rent && s.median && extra.mortgage) {
    const loan = s.median * .8, r = extra.mortgage / 1200, pi = loan * r / (1 - (1 + r) ** -360)
    out.push({q: `What is the monthly payment on a median-priced home in ${where}?`, a: `About ${money(pi)} a month in principal and interest for a ${money(s.median)} home with 20% down at ${extra.mortgage}% (this week's US 30-year average), before taxes and insurance.`})
  }
  if (s.zips.length > 1) out.push({q: `Which ZIP codes in ${where} have the most ${OFFERS[s.offer].noun}?`, a: s.zips.slice(0, 5).map(([z, n]) => `${z} (${n})`).join(', ') + '.'})
  return out
}

export const ld = (o: unknown) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`
export const breadcrumbs = (origin: string, crumbs: [string, string][]) => ({'@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map(([name, path], i) => ({'@type': 'ListItem', position: i + 1, name, item: origin + path}))})
export const faqLd = (items: {q: string; a: string}[]) => ({'@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: items.map(f => ({'@type': 'Question', name: f.q, acceptedAnswer: {'@type': 'Answer', text: f.a}}))})

/** Sitemap files: one for pages, then homes in files of up to 40,000 URLs. */
export const SITEMAP_HOMES = 40000
export function sitemapIndex(origin: string, idx: SeoIndex) {
  const n = Math.max(1, Math.ceil(idx.entries.length / SITEMAP_HOMES)), now = new Date(idx.builtAt || Date.now()).toISOString()
  return `<?xml version="1.0" encoding="UTF-8"?><sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><sitemap><loc>${origin}/sitemaps/pages.xml</loc><lastmod>${now}</lastmod></sitemap>${Array.from({length: n}, (_, i) => `<sitemap><loc>${origin}/sitemaps/homes-${i + 1}.xml</loc><lastmod>${now}</lastmod></sitemap>`).join('')}</sitemapindex>`
}
export const urlset = (origin: string, urls: {path: string; lastmod?: string}[]) => `<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${urls.map(u => `<url><loc>${origin}${u.path.replace(/&/g, '&amp;')}</loc>${u.lastmod ? `<lastmod>${u.lastmod.slice(0, 10)}</lastmod>` : ''}</url>`).join('')}</urlset>`

/** IndexNow (Bing, Yandex and others): the key is public by design, served at /<key>.txt. */
export const indexNowKey = (origin: string) => sha('indexnow:' + origin).slice(0, 32)
export async function indexNow(origin: string, paths: string[]) {
  const host = new URL(origin).host, key = indexNowKey(origin)
  for (let i = 0; i < paths.length; i += 10000) {
    try {
      const r = await fetch('https://api.indexnow.org/indexnow', {method: 'POST', signal: AbortSignal.timeout(15000), headers: {'content-type': 'application/json; charset=utf-8'},
        body: JSON.stringify({host, key, keyLocation: `${origin}/${key}.txt`, urlList: paths.slice(i, i + 10000).map(p => origin + p)})})
      console.log('indexnow', r.status, Math.min(10000, paths.length - i), 'urls')
    } catch (e) { console.error('indexnow failed', String(e).slice(0, 200)) }
  }
}
