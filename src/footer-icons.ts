/**
 * The shared footer's icons and badges (480+ launch directories), served from our own host.
 *
 * The template points them at www.google.com's favicon service and the directories' own hosts. A page
 * that loaded those would hand every searcher's address to them, and /privacy says results pages load
 * nothing from a third party. So the footer links /pfs-icon/<id> instead, and pit.world fetches each
 * picture itself, once a week, with nothing of the visitor in the request.
 *
 * Only addresses that were in a rendered footer have an id: a visitor cannot name a URL to fetch.
 */
import { createHash } from 'node:crypto'

type Icon = { body: Uint8Array<ArrayBuffer>; type: string }
type Entry = { icon: Icon | null; until: number }

const TTL_MS = 7 * 24 * 3_600_000
const FAILED_TTL_MS = 10 * 60_000
const TIMEOUT_MS = 6_000
const MAX_BYTES = 256 * 1024
/** A footer has about 500; several releases' worth, then the oldest go. */
const MAX_ICONS = 4_000

const sources = new Map<string, string>()
const cache = new Map<string, Entry>()
const inflight = new Map<string, Promise<Icon | null>>()

/** Our own path for an outside picture in the footer. */
export function footerIconPath(url: string): string {
  const id = createHash('sha256').update(url).digest('hex').slice(0, 16)
  sources.delete(id)
  sources.set(id, url)
  while (sources.size > MAX_ICONS) {
    const oldest = sources.keys().next().value!
    sources.delete(oldest)
    cache.delete(oldest)
  }
  return `/pfs-icon/${id}`
}

async function load(url: string, fetchImpl: typeof fetch): Promise<Icon | null> {
  try {
    const res = await fetchImpl(url, { headers: { accept: 'image/*' }, signal: AbortSignal.timeout(TIMEOUT_MS) })
    // The favicon service answers 404 WITH a generic globe for a site it does not know: that picture is fine.
    const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
    if (!/^image\/[a-z0-9.+-]+$/.test(type)) return null
    const body = new Uint8Array(await res.arrayBuffer())
    return body.length && body.length <= MAX_BYTES ? { body, type } : null
  } catch {
    return null
  }
}

/** The picture behind an id, or null: unknown id, or its host did not answer with one. */
export async function footerIcon(id: string, fetchImpl: typeof fetch = fetch, now = Date.now()): Promise<Icon | null> {
  const url = sources.get(id)
  if (!url) return null
  const hit = cache.get(id)
  if (hit && now < hit.until) return hit.icon
  let pending = inflight.get(id)
  if (!pending) {
    pending = load(url, fetchImpl).then((fresh) => {
      const icon = fresh ?? hit?.icon ?? null // a failed refresh keeps the last good picture
      cache.set(id, { icon, until: now + (fresh ? TTL_MS : FAILED_TTL_MS) })
      return icon
    }).finally(() => inflight.delete(id))
    inflight.set(id, pending)
  }
  return pending
}

/** GET /pfs-icon/:id, on every host whose pages carry the footer. */
export async function footerIconResponse(id: string, fetchImpl?: typeof fetch): Promise<Response> {
  const icon = await footerIcon(id, fetchImpl)
  if (!icon) return new Response(null, { status: 404, headers: { 'cache-control': 'public, max-age=600' } })
  return new Response(icon.body, {
    headers: {
      'content-type': icon.type,
      'cache-control': 'public, max-age=604800',
      'x-content-type-options': 'nosniff',
      // An SVG opened on its own must not run anything as our origin.
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  })
}
