/**
 * Prices we can actually stand behind, for the compare page. Amazon, Walmart, Target and eBay do not let a
 * server read their prices, so these come from two places that do: the open product graph at nichedb.dev
 * (what stores state in their own product pages) and, when the site has developer keys, eBay's Browse API.
 */
export type Seen = {source: 'nichedb' | 'ebay' | 'store'; seller: string; title: string; price: number; currency: string; url: string; image?: string; seen?: string}
export type Ebay = {id: string; secret: string}

const cache = new Map<string, {at: number; v: Seen[]}>()
const https = (v: unknown) => { try { const u = new URL(String(v)); return u.protocol === 'https:' ? u.href : undefined } catch { return undefined } }
const amount = (v: unknown) => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 1e6 ? Math.round(n * 100) / 100 : undefined }

async function niche(q: string): Promise<Seen[]> {
  const r = await fetch(`https://nichedb.dev/api/v1/products?q=${encodeURIComponent(q)}&limit=8`, {signal: AbortSignal.timeout(4000), headers: {accept: 'application/json', ...(process.env['NICHEDB_API_KEY'] ? {authorization: 'Bearer ' + process.env['NICHEDB_API_KEY']} : {})}})
  if (!r.ok) return []
  const out: Seen[] = []
  for (const p of ((await r.json()) as any)?.products ?? []) {
    const o = (p?.offers ?? []).find((x: any) => amount(x?.price) && https(x?.offerUrl) && !/OutOfStock|Discontinued/i.test(x?.availability ?? ''))
    if (!o || typeof p.name !== 'string') continue
    out.push({source: 'nichedb', seller: String(o.seller || o.host || new URL(o.offerUrl).hostname).replace(/^www\./, '').slice(0, 60), title: p.name.slice(0, 160), price: amount(o.price)!, currency: /^[A-Z]{3}$/.test(o.currency) ? o.currency : 'USD',
      url: https(o.offerUrl)!, image: https(p.imageUrl), seen: typeof o.seenAt === 'string' ? o.seenAt.slice(0, 10) : undefined})
  }
  return out
}

let token = {value: '', until: 0}
async function ebay(q: string, c: Ebay): Promise<Seen[]> {
  if (Date.now() > token.until) {
    const r = await fetch('https://api.ebay.com/identity/v1/oauth2/token', {method: 'POST', signal: AbortSignal.timeout(5000), headers: {authorization: 'Basic ' + Buffer.from(`${c.id}:${c.secret}`).toString('base64'), 'content-type': 'application/x-www-form-urlencoded'},
      body: 'grant_type=client_credentials&scope=' + encodeURIComponent('https://api.ebay.com/oauth/api_scope')})
    const t: any = await r.json().catch(() => null)
    if (!r.ok || !t?.access_token) return []
    token = {value: t.access_token, until: Date.now() + (Number(t.expires_in) || 3600) * 900}
  }
  // 11450 is Clothing, Shoes & Accessories.
  const r = await fetch(`https://api.ebay.com/buy/browse/v1/item_summary/search?q=${encodeURIComponent(q)}&limit=5&category_ids=11450`, {signal: AbortSignal.timeout(5000), headers: {authorization: 'Bearer ' + token.value, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US'}})
  if (!r.ok) return []
  return (((await r.json()) as any)?.itemSummaries ?? []).flatMap((i: any) => amount(i?.price?.value) && https(i?.itemWebUrl) ? [{source: 'ebay', seller: 'eBay', title: String(i.title ?? '').slice(0, 160), price: amount(i.price.value)!, currency: i.price.currency || 'USD',
    url: https(i.itemWebUrl)!, image: https(i.image?.imageUrl), seen: new Date().toISOString().slice(0, 10)} as Seen] : [])
}

/** Similar items with a stated price, cheapest first. Never throws: no data is an empty list. */
export async function similar(q: string, keys?: Ebay): Promise<Seen[]> {
  const k = q.toLowerCase()
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < 6 * 36e5) return hit.v
  const [a, b] = await Promise.all([keys ? ebay(q, keys).catch(() => []) : [], niche(q).catch(() => [])])
  const v = [...a, ...b].sort((x, y) => x.price - y.price).slice(0, 10)
  if (cache.size > 3000) cache.clear()
  cache.set(k, {at: Date.now(), v})
  return v
}
