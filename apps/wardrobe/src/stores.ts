import {Fault} from './core.ts'

/**
 * The three stores a wardrobe can link to. A pasted link is reduced to the store's own plain product
 * address (no tracking, no one else's affiliate tag), and the buy link is built from that on the way out.
 */
export type StoreId = 'amazon' | 'walmart' | 'target' | 'ebay'
export type Parsed = {store: StoreId; url: string; ref: string}
export type Affiliates = {amazonTag?: string; walmartLink?: string; targetLink?: string; ebayCampaign?: string}

export const STORES: Record<StoreId, {name: string; home: string; search: (q: string) => string}> = {
  amazon: {name: 'Amazon', home: 'https://www.amazon.com/', search: q => `https://www.amazon.com/s?k=${encodeURIComponent(q)}&i=fashion`},
  walmart: {name: 'Walmart', home: 'https://www.walmart.com/', search: q => `https://www.walmart.com/search?q=${encodeURIComponent(q)}&cat_id=5438`},
  target: {name: 'Target', home: 'https://www.target.com/', search: q => `https://www.target.com/s?searchTerm=${encodeURIComponent(q)}&category=5xtd3`},
  ebay: {name: 'eBay', home: 'https://www.ebay.com/', search: q => `https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(q)}&_sacat=11450`},
}

const AMAZON = /^(?:www\.|smile\.|m\.)?amazon\.(com|ca|co\.uk|de|fr|it|es|nl|se|pl|com\.au|co\.jp|in|com\.mx|com\.br|sg|ae)$/
const SHORT = new Set(['a.co', 'amzn.to', 'amzn.com', 'walmrt.us', 'ebay.us'])
const NOT_PRODUCT = 'That link is not a product page. Open the item itself at Amazon, Walmart, Target or eBay and paste the link from the address bar (or use Share in the store app).'

/** A store's short link (a.co, amzn.to, walmrt.us): it has to be followed to learn the product. */
export function isShort(input: string) { try { return SHORT.has(new URL(input.trim()).hostname.toLowerCase()) } catch { return false } }

/** Reduce a product link to the store and its canonical address. Throws a Fault the person can act on. */
export function parseLink(input: unknown): Parsed {
  if (typeof input !== 'string' || !input.trim()) throw new Fault(400, 'Paste the link of a product at Amazon, Walmart, Target or eBay.')
  let raw = input.trim()
  // Store apps share "Check this out! https://…": take the link out of the sentence.
  const found = raw.match(/https?:\/\/[^\s<>"']+/i)
  if (found) raw = found[0]; else if (/^[\w.-]+\.[a-z]{2,}\//i.test(raw)) raw = 'https://' + raw
  let u: URL
  try { u = new URL(raw) } catch { throw new Fault(400, 'That is not a link. Paste the full address of the product page, starting with https://.') }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Fault(400, 'Paste a link that starts with https://.')
  const host = u.hostname.toLowerCase()
  const am = host.match(AMAZON)
  if (am) {
    const asin = u.pathname.match(/\/(?:dp|gp\/product|gp\/aw\/d|product|d)\/([A-Z0-9]{10})(?:[/?]|$)/i)?.[1].toUpperCase()
    if (!asin) throw new Fault(400, NOT_PRODUCT)
    return {store: 'amazon', ref: asin, url: `https://www.amazon.${am[1]}/dp/${asin}`}
  }
  if (host === 'walmart.com' || host === 'www.walmart.com') {
    const m = u.pathname.match(/^\/ip\/(?:([^/]+)\/)?(\d{4,})\/?$/)
    if (!m) throw new Fault(400, NOT_PRODUCT)
    return {store: 'walmart', ref: m[2], url: `https://www.walmart.com/ip/${m[1] ? m[1].replace(/[^\w.~%-]/g, '') + '/' : ''}${m[2]}`}
  }
  if (host === 'target.com' || host === 'www.target.com') {
    const m = u.pathname.match(/^\/p\/([^/]*)\/-\/A-(\d{5,})\/?$/)
    if (!m) throw new Fault(400, NOT_PRODUCT)
    return {store: 'target', ref: m[2], url: `https://www.target.com/p/${m[1].replace(/[^\w.~%-]/g, '') || '-'}/-/A-${m[2]}`}
  }
  if (host === 'ebay.com' || host === 'www.ebay.com' || host === 'm.ebay.com') {
    const m = u.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,14})\/?$/)
    if (!m) throw new Fault(400, NOT_PRODUCT)
    return {store: 'ebay', ref: m[1], url: `https://www.ebay.com/itm/${m[1]}`}
  }
  if (SHORT.has(host)) throw new Fault(400, 'That short link could not be followed. Open it, then paste the full product link from the address bar.')
  throw new Fault(400, 'Wardrobe links to Amazon, Walmart, Target and eBay for now. Paste a product link from one of those four.')
}

export const amazonTag = (v: unknown) => typeof v === 'string' && /^[a-z0-9][a-z0-9-]{1,40}-2\d$/i.test(v.trim()) ? v.trim().toLowerCase() : null
/** An affiliate network deep-link pattern such as https://goto.walmart.com/c/123/456/9383?u={url}. */
/** An eBay Partner Network campaign id. */
export const ebayCampaign = (v: unknown) => typeof v === 'string' && /^\d{6,12}$/.test(v.trim()) ? v.trim() : undefined
export const linkTemplate = (v: unknown) => typeof v === 'string' && /^https:\/\/[^\s{}]+\{url\}[^\s{}]*$/.test(v.trim()) ? v.trim() : undefined

/** The address a shopper is sent to, and whether someone earns from it. */
export function buyLink(store: string, url: string, a: Affiliates): {href: string; affiliate: boolean} {
  if (store === 'amazon' && a.amazonTag && /^https:\/\/www\.amazon\.com\//.test(url)) {
    const u = new URL(url); u.searchParams.set('tag', a.amazonTag)
    return {href: u.href, affiliate: true}
  }
  if (store === 'ebay' && a.ebayCampaign && url.startsWith('https://www.ebay.com/')) {
    const u = new URL(url)
    for (const [k, v] of Object.entries({mkcid: '1', mkrid: '711-53200-19255-0', siteid: '0', campid: a.ebayCampaign, toolid: '10001', mkevt: '1'})) u.searchParams.set(k, v)
    return {href: u.href, affiliate: true}
  }
  const tpl = store === 'walmart' ? a.walmartLink : store === 'target' ? a.targetLink : undefined
  if (tpl) return {href: tpl.replace('{url}', encodeURIComponent(url)), affiliate: true}
  return {href: url, affiliate: false}
}

export const searchLinks = (q: string, a: Affiliates) => (Object.keys(STORES) as StoreId[]).map(id => ({store: id, name: STORES[id].name, ...buyLink(id, STORES[id].search(q), a)}))

// ---------------------------------------------------------------- link details

export type Details = {title?: string; image?: string; price?: number; currency?: string; brand?: string}
const UA = 'WardrobeLinkPreview/0.1 (+https://wardrobe.pit.world/help.html#links)'
const decode = (s: string) => s.replace(/&(amp|lt|gt|quot|#39|#x27|apos|nbsp);/g, (_, e) => ({amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", '#x27': "'", apos: "'", nbsp: ' '}[e as string]!)).replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n))).replace(/\s+/g, ' ').trim()
const meta = (html: string, name: string) => {
  const tag = html.match(new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, 'i'))?.[0]
  const v = tag?.match(/content=(?:"([^"]*)"|'([^']*)')/i)
  return v ? decode(v[1] ?? v[2] ?? '') : undefined
}
export const cleanPrice = (v: unknown) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[^\d.]/g, '')) : NaN
  return Number.isFinite(n) && n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : undefined
}
export const cleanImage = (v: unknown) => {
  if (typeof v !== 'string' || v.length > 2000) return undefined
  try { const u = new URL(v.startsWith('//') ? 'https:' + v : v); return u.protocol === 'https:' ? u.href : undefined } catch { return undefined }
}
const tidyTitle = (t: string) => decode(t).replace(/^Amazon\.com\s*[:|]\s*/i, '').replace(/\s*[:|-]\s*(Amazon\.com|Walmart\.com|Target)\s*.*$/i, '').replace(/\s*[:|]\s*(Clothing, Shoes & Jewelry|Clothing|Shoes|Handbags)\s*.*$/i, '').slice(0, 200)

/** Read what a product page says about itself (schema.org Product, Open Graph). Exported for the tests. */
export function readDetails(html: string): Details | null {
  const title0 = html.match(/<title[^>]*>([^<]{0,300})/i)?.[1] ?? ''
  if (/robot or human|captcha|access (to this page has been )?denied|are you a human|something went wrong|page not found|sorry! something/i.test(title0) || /px-captcha|api-services-support@amazon\.com/i.test(html.slice(0, 20000))) return null
  const d: Details = {}
  for (const block of html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    let v: any; try { v = JSON.parse(block[1]) } catch { continue }
    const nodes: any[] = [v].flat().flatMap(x => x?.['@graph'] ?? x)
    const p = nodes.find(x => [x?.['@type']].flat().some(t => t === 'Product' || t === 'ProductGroup'))
    if (!p) continue
    const offer = [p.offers].flat()[0] ?? {}, img = [p.image].flat()[0]
    d.title ??= typeof p.name === 'string' ? tidyTitle(p.name) : undefined
    d.image ??= cleanImage(typeof img === 'string' ? img : img?.url)
    d.price ??= cleanPrice(offer.price ?? offer.lowPrice ?? [offer.priceSpecification].flat()[0]?.price)
    d.currency ??= typeof offer.priceCurrency === 'string' && /^[A-Z]{3}$/.test(offer.priceCurrency) ? offer.priceCurrency : undefined
    d.brand ??= typeof p.brand === 'string' ? p.brand.slice(0, 80) : typeof p.brand?.name === 'string' ? p.brand.name.slice(0, 80) : undefined
  }
  const og = meta(html, 'og:title') ?? meta(html, 'twitter:title')
  d.title ??= og ? tidyTitle(og) : title0 ? tidyTitle(title0) : undefined
  d.image ??= cleanImage(meta(html, 'og:image') ?? meta(html, 'twitter:image'))
  d.price ??= cleanPrice(meta(html, 'product:price:amount') ?? meta(html, 'og:price:amount'))
  d.currency ??= meta(html, 'product:price:currency') ?? meta(html, 'og:price:currency')
  d.brand ??= meta(html, 'product:brand') ?? meta(html, 'og:brand')
  if (!d.title && !d.image) return null
  return d
}

const seen = new Map<string, {at: number; d: Details | null}>()
async function get(url: string, init: RequestInit = {}) {
  return fetch(url, {...init, signal: AbortSignal.timeout(7000), headers: {'user-agent': UA, accept: 'text/html,application/xhtml+xml', 'accept-language': 'en-US,en;q=0.9'}})
}

/** Follow a store's short link to the product it names. Every hop must stay on a store we link to. */
export async function expand(input: string): Promise<Parsed> {
  let url = input.match(/https?:\/\/[^\s<>"']+/i)?.[0] ?? input.trim()
  for (let hop = 0; hop < 5; hop++) {
    if (!isShort(url)) return parseLink(url)
    let next: string | null = null
    try { next = (await get(url.replace(/^http:/, 'https:'), {redirect: 'manual'})).headers.get('location') } catch { /* fall through */ }
    if (!next) break
    url = new URL(next, url).href
    const host = new URL(url).hostname.toLowerCase()
    if (!SHORT.has(host) && !AMAZON.test(host) && !/^(www\.)?(walmart|target|ebay)\.com$/.test(host)) break
  }
  throw new Fault(400, 'That short link could not be followed. Open it, then paste the full product link from the address bar.')
}

/**
 * One ordinary request for the product page, to save typing the name and price. Stores often refuse
 * automated readers; then this returns null and the person types the details or uses the browser button.
 */
export async function lookup(p: Parsed): Promise<Details | null> {
  if (p.store === 'ebay') return null // eBay's robots.txt asks automated readers to stay off item pages
  const hit = seen.get(p.url)
  if (hit && Date.now() - hit.at < 36e5) return hit.d
  let d: Details | null = null
  try {
    const r = await get(p.url, {redirect: 'follow'})
    if (r.ok && /html/i.test(r.headers.get('content-type') ?? '') && new URL(r.url || p.url).hostname.endsWith(new URL(p.url).hostname.replace(/^www\./, ''))) {
      d = readDetails((await r.text()).slice(0, 2_500_000))
    }
  } catch { /* the store did not answer: the person fills it in */ }
  if (seen.size > 5000) seen.clear()
  seen.set(p.url, {at: Date.now(), d})
  return d
}
