import {parseLink, type Parsed, type StoreId} from './stores.ts'

/**
 * Real products, photos and prices from the stores, through the licensed product-data APIs of Traject Data:
 * Rainforest (Amazon), BlueCart (Walmart), RedCircle (Target) and Countdown (eBay). Each store works on its
 * own key; a store without a key is simply not searched. Every request costs a credit, so answers are kept
 * (in memory and in the database) and there is a daily ceiling.
 */
export type Product = {store: StoreId; url: string; title: string; image?: string; price?: number; currency: string; brand?: string}
export type Keys = Partial<Record<StoreId, string>>
export type Store = {get: (key: string, maxAgeHours: number) => Promise<string | null>; set: (key: string, body: string) => Promise<void>}

const API: Record<StoreId, {url: string; name: string; extra: Record<string, string>}> = {
  amazon: {url: 'https://api.rainforestapi.com/request', name: 'Rainforest', extra: {amazon_domain: 'amazon.com'}},
  walmart: {url: 'https://api.bluecartapi.com/request', name: 'BlueCart', extra: {}},
  target: {url: 'https://api.redcircleapi.com/request', name: 'RedCircle', extra: {}},
  ebay: {url: 'https://api.countdownapi.com/request', name: 'Countdown', extra: {ebay_domain: 'ebay.com'}},
}
const text = (v: unknown, max: number) => typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined
/** A price is a number in some answers and {value, currency} in others. */
const amount = (v: any) => { const n = Number(v && typeof v === 'object' ? v.value : v); return Number.isFinite(n) && n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : undefined }
const picture = (v: any) => { const s = typeof v === 'string' ? v : v?.link; try { const u = new URL(s); return u.protocol === 'https:' ? u.href : undefined } catch { return undefined } }
const currency = (v: unknown) => typeof v === 'string' && /^[A-Z]{3}$/.test(v) ? v : 'USD'

/** One search result as the store's API gives it, reduced to what a wardrobe keeps. Null when it is not a product we can link. */
export function fromSearch(store: StoreId, r: any): Product | null {
  const p = store === 'walmart' || store === 'target' ? r?.product : r, offer = store === 'walmart' || store === 'target' ? r?.offers?.primary : r
  let link: Parsed
  // Amazon's sponsored results link through a click tracker, so the product address is built from the ASIN it also gives.
  const address = store === 'amazon' && typeof r?.asin === 'string' && /^[A-Z0-9]{10}$/i.test(r.asin) ? `https://www.amazon.com/dp/${r.asin}` : p?.link
  try { link = parseLink(address) } catch { return null }
  const title = text(p?.title, 200)
  if (link.store !== store || !title) return null
  return {store, url: link.url, title, image: picture(p?.main_image ?? p?.image), price: amount(offer?.price), currency: currency(offer?.price?.currency ?? offer?.currency), brand: text(p?.brand, 80)}
}
export function fromProduct(p: Parsed, d: any): Product | null {
  const x = d?.product, title = text(x?.title, 200)
  if (!title) return null
  const buy = x.buybox_winner ?? d.offer ?? d.top_picks?.[0]?.offer
  return {store: p.store, url: p.url, title, image: picture(x.main_image ?? x.primary_image), price: amount(buy?.price), currency: currency(buy?.price?.currency ?? buy?.currency), brand: text(x.brand, 80)}
}

export class Catalog {
  private memory = new Map<string, {at: number; v: any}>()
  private flying = new Map<string, Promise<any>>()
  private spent = {day: '', n: 0}
  keys: Keys; store?: Store; daily: number
  constructor(keys: Keys, store?: Store, daily = 400) { this.keys = Object.fromEntries(Object.entries(keys).filter(([, v]) => v)) as Keys; this.store = store; this.daily = daily }
  has(store: string): store is StoreId { return Boolean(this.keys[store as StoreId]) }
  stores() { return Object.keys(this.keys) as StoreId[] }

  private async ask(store: StoreId, params: Record<string, string>) {
    const day = new Date().toISOString().slice(0, 10)
    if (this.spent.day !== day) this.spent = {day, n: 0}
    if (this.spent.n >= this.daily) { console.error('catalog: daily ceiling reached'); return null }
    this.spent.n++
    const r = await fetch(API[store].url + '?' + new URLSearchParams({api_key: this.keys[store]!, ...API[store].extra, ...params}), {signal: AbortSignal.timeout(60000)})
    const d: any = await r.json().catch(() => null)
    if (!r.ok || !d?.request_info?.success) { console.error(`catalog: ${API[store].name} answered ${r.status}: ${String(d?.request_info?.message ?? '').slice(0, 160)}`); return null }
    return d
  }
  /** Answer from memory or the database, else ask once (two callers share one request). `wait` bounds how long this caller waits; the request itself carries on and is kept. Undefined means "not ready yet". */
  private async kept<T>(key: string, hours: number, wait: number, make: () => Promise<T | null>): Promise<T | null | undefined> {
    const hit = this.memory.get(key)
    if (hit && Date.now() - hit.at < hours * 36e5) return hit.v
    let job = this.flying.get(key)
    if (!job) {
      job = (async () => {
        const saved = await this.store?.get(key, hours).catch(() => null)
        let v: T | null = saved ? JSON.parse(saved) : null
        if (!saved) { v = await make().catch(e => { console.error('catalog failed', String(e).replace(/api_key=[^&\s]+/g, 'api_key=…')); return null }); if (v) await this.store?.set(key, JSON.stringify(v)).catch(() => {}) }
        // A miss is remembered for a few minutes only, so a store's bad moment is retried.
        if (this.memory.size > 4000) this.memory.clear()
        this.memory.set(key, {at: v ? Date.now() : Date.now() - (hours * 36e5 - 3e5), v})
        return v
      })().finally(() => this.flying.delete(key))
      this.flying.set(key, job)
    }
    return Promise.race([job, new Promise<undefined>(ok => setTimeout(() => ok(undefined), wait))])
  }
  /** Products matching words at one store. Null: the store gave nothing. Undefined: still asking, try again shortly. */
  search(store: StoreId, q: string, wait = 10000): Promise<Product[] | null | undefined> {
    const words = q.trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120)
    return this.kept(`${store}:s:${words}`, 24, wait, async () => {
      const d = await this.ask(store, {type: 'search', search_term: words})
      const list = (d?.search_results ?? []).map((r: any) => fromSearch(store, r)).filter(Boolean).slice(0, 12)
      return list.length ? list : null
    })
  }
  /** One product by its link. */
  product(p: Parsed, wait = 9000): Promise<Product | null | undefined> {
    const by: Record<StoreId, Record<string, string>> = {amazon: {asin: p.ref}, walmart: {item_id: p.ref}, target: {tcin: p.ref}, ebay: {url: p.url}}
    if (p.store === 'amazon' && !p.url.startsWith('https://www.amazon.com/')) return Promise.resolve(null)
    return this.kept(`${p.store}:p:${p.ref}`, 24, wait, async () => fromProduct(p, await this.ask(p.store, {type: 'product', ...by[p.store]})))
  }
}
