// The Property Manager API, the same one the web app, CLI and MCP use.
// Public home search: GET /api/v1/homes, /api/v1/homes/<id>. Landlord tools: POST /api/v1/tools/<name>
// with the workspace key as a Bearer token.
export const ORIGIN = 'https://property.pit.world'

export type Status = 'for-sale' | 'for-rent' | 'sold'
export type Home = {
  id: string; status: Status | 'pending' | 'off-market'; price?: number; currency: string; per?: 'month'
  beds?: number; baths?: number; sqft?: number; lotSqft?: number; yearBuilt?: number; type?: string; use?: string
  address?: string; city?: string; region?: string; zip?: string; lat?: number; lon?: number; precise: boolean
  photos: string[]; description?: string; daysOnMarket?: number; listedAt?: string; soldOn?: string; hoa?: number
  openHouses: {start: string; end: string}[]; attribution?: string; source: string; sourceUrl?: string
  note?: string; units?: number; seller?: string; contact?: string
}
export type SearchQuery = {q?: string; status: Status; min?: number; max?: number; beds?: number; baths?: number; type?: string; sort?: string; page?: number}
export type SearchResult = {count: number; page: number; pages: number; more: boolean; homes: Home[]; where?: {city?: string; state?: string}}
export type Rate = {rate: number; week: string; source: string}
export type RentBenchmark = {area: string; year: number; for_bedrooms?: number; rents: Record<string, number>}
export type HomeDetail = {home: Home; rate: Rate | null; rent: RentBenchmark | null; sold: Home[]; similar: Home[]}

export class ApiError extends Error { constructor(message: string, public status: number) { super(message) } }

async function request<T>(path: string, init: RequestInit = {}, timeoutMs = 25000): Promise<T> {
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), timeoutMs)
  let r: Response
  try { r = await fetch(ORIGIN + path, {...init, signal: ctl.signal, headers: {accept: 'application/json', ...(init.headers ?? {})}}) }
  catch { throw new ApiError('Could not reach property.pit.world. Check your connection and try again.', 0) }
  finally { clearTimeout(t) }
  const body: any = await r.json().catch(() => ({}))
  if (!r.ok) throw new ApiError(body.error ?? `The server answered HTTP ${r.status}.`, r.status)
  return body as T
}

export function searchHomes(q: SearchQuery) {
  const p = new URLSearchParams()
  for (const [k, v] of Object.entries(q)) if (v !== undefined && v !== '' && v !== null) p.set(k, String(v))
  p.set('limit', '60')
  return request<SearchResult>('/api/v1/homes?' + p)
}

export const getHome = (id: string) => request<HomeDetail>('/api/v1/homes/' + encodeURIComponent(id))

export async function tool<T = any>(name: string, args: Record<string, unknown>, key: string): Promise<T> {
  const r = await request<{result: T}>('/api/v1/tools/' + name, {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + key}, body: JSON.stringify(args)}, 60000)
  return r.result
}

export const createWorkspace = (name: string) => request<{key: string; name: string; id: string}>('/api/v1/workspaces', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({name})})

export const isKey = (k: string) => /^pm_[\w-]{43}$/.test(k)

/** Monthly cost of a purchase, the same formula as the server's homes.payment(). */
export function payment(price: number, rate: number, o: {down?: number; years?: number; taxRate?: number; insRate?: number; hoa?: number} = {}) {
  const down = o.down ?? 0.2, years = o.years ?? 30, loan = price * (1 - down), r = rate / 100 / 12, k = years * 12
  const pi = r ? loan * r / (1 - (1 + r) ** -k) : loan / k
  const tax = price * (o.taxRate ?? 0.011) / 12, ins = price * (o.insRate ?? 0.0035) / 12, hoa = o.hoa ?? 0
  return {total: Math.round(pi + tax + ins + hoa), principalInterest: Math.round(pi), tax: Math.round(tax), insurance: Math.round(ins), hoa: Math.round(hoa), loan: Math.round(loan), down: Math.round(price * down)}
}

export const usd = (v?: number | null) => v == null ? '' : '$' + Math.round(v).toLocaleString('en-US')
export const priceText = (h: Home) => h.price == null ? 'Price on request' : usd(h.price) + (h.per ? '/mo' : '')
export const homeLine1 = (h: Home) => h.address ?? `${h.type ? h.type[0].toUpperCase() + h.type.slice(1) : 'Home'} in ${h.city ?? h.region ?? ''}`
export const homeLine2 = (h: Home) => [h.city, [h.region, h.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
export const facts = (h: Home) => [h.beds != null && (h.beds === 0 ? 'Studio' : `${h.beds} bd`), h.baths != null && `${h.baths} ba`, h.sqft != null && `${h.sqft.toLocaleString('en-US')} sqft`].filter(Boolean).join(' · ')
