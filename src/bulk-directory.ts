/**
 * pit.world/directory/submit: paste a list of domains and each one is validated, scanned, enriched
 * and filed in the directory with no human review, through @profullstack/bulk-submit (the engine
 * behind the bulk submit pages across the fleet; Unraid Community Apps' Validate, Scan, Submit flow).
 *
 * This file is pit.world's side of that contract:
 *  - the adapter: the directory's leaf categories (plus Adult), "already listed?", and filing a
 *    finished record into directory_sites (source `bulk`) with its screenshot, favicon and long
 *    description;
 *  - screenshots and favicons are written to PIT_DATA_DIR/directory-shots and served at
 *    /directory/shots/<file>, never kept as data: URLs (the CSP allows images from 'self' only);
 *  - an adult site (the scan's detector, or the model's own pick) is filed under Adult and nowhere
 *    else, and is never pinged to IndexNow or handed to the crawler;
 *  - caps: 50 a day per IP for anonymous callers, 1,000 a day per signed-in member, admins unlimited;
 *  - AI is c0mpute first through @profullstack/ai-providers, with the paid fallback the server's env
 *    provides (house rule). This is a background queue, not a waiting user, so c0mpute gets two
 *    minutes before the fallback is asked.
 */
import { Database } from 'bun:sqlite'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createBulkSubmit, createDefaultAi, createPageFetcher, sqliteStore, type BulkSubmit, type BulkSubmitOptions, type ListingRecord, type SiteAdapter, type Store } from '@profullstack/bulk-submit'
import { ADULT, isAdultPath, siteHost, type DirectorySites } from './directory-sites.js'
import { BULK_SOURCE, CATEGORIES, GUIDED_HOLD_MINUTES, siteHref } from './directory.js'

/** Domains a day: anonymous callers per IP, signed-in members per account. Admins have no cap. */
export const BULK_CAPS = { anonymous: 50, member: 1000 } as const

/** Accounts with this prefix are never counted against a cap (src/server.ts gives it to admins). */
export const UNLIMITED_PREFIX = 'admin:'

/** The 4B house models that answer on c0mpute today (the 7B/9B defaults have no live node). */
export const BULK_C0MPUTE_MODELS = ['huihui_ai/qwen3.5-abliterated:4b', 'qwen3:4b', 'gemma3:4b']

/** Every leaf the model may file a site under: "category/sub" paths from CATEGORIES, then Adult. New Arrivals is not a choice. */
export function directoryCategories(): string[] {
  return [...CATEGORIES.filter((c) => c.slug !== 'new').flatMap((c) => c.subs.map((s) => `${c.slug}/${s.slug}`)), ADULT.slug]
}

const MIME_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/x-icon': 'ico',
  'image/vnd.microsoft.icon': 'ico',
}

/** A served file name for a host's image: "<host>[-og].<ext>". Null for a host or type we do not store. */
export function shotName(origin: string, kind: 'screenshot' | 'screenshot-og' | 'favicon', mime: string): string | null {
  const host = siteHost(origin)
  const ext = MIME_EXT[mime.split(';')[0]!.trim().toLowerCase()]
  if (!host || !ext) return null
  return `${host}${kind === 'screenshot-og' ? '-og' : kind === 'favicon' ? '-icon' : ''}.${ext}`
}

/** Is this a file name /directory/shots serves? */
export const SHOT_FILE = /^[a-z0-9.-]+\.(png|jpg|webp|gif|ico)$/

export const shotType = (file: string) => Object.entries(MIME_EXT).find(([, ext]) => file.endsWith(`.${ext}`))?.[0] ?? 'application/octet-stream'

export type AdapterDeps = {
  sites: DirectorySites
  /** Is this host listed anywhere in the directory (live *.pit.world hosts included)? Defaults to sites.has. */
  known?: (host: string) => boolean
  /** Where screenshots and favicons are written; served at /directory/shots. */
  shotsDir: string
  /** The public origin, for listing URLs. */
  site?: string
  /** A site was filed outside Adult: queue it for the crawler and IndexNow. */
  published?: (siteUrl: string, listingUrl: string) => void
  /** Reads a favicon into bytes (SSRF-checked); null when it cannot. Tests pass their own. */
  fetchIcon?: (url: string) => Promise<{ bytes: Uint8Array; mime: string } | null>
}

/** Fetch a small image, checking every hop against private addresses. */
export function iconFetcher(fetchImpl: typeof fetch = fetch, maxBytes = 200_000): (url: string) => Promise<{ bytes: Uint8Array; mime: string } | null> {
  const guard = createPageFetcher({ robots: false })
  return async (start) => {
    try {
      let url = start
      for (let hop = 0; hop < 4; hop++) {
        await guard.check(url)
        // threatcrush-disable-next-line js-ssrf-outbound-request  every hop is checked against private and reserved addresses first
        const res = await fetchImpl(url, { redirect: 'manual', signal: AbortSignal.timeout(8000), headers: { accept: 'image/*' } })
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          url = new URL(res.headers.get('location')!, url).href
          continue
        }
        if (!res.ok) return null
        const mime = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase()
        if (!MIME_EXT[mime]) return null
        const bytes = new Uint8Array(await res.arrayBuffer())
        return bytes.length && bytes.length <= maxBytes ? { bytes, mime } : null
      }
      return null
    } catch {
      return null
    }
  }
}

/** Where a finished record is filed: Adult for any adult signal, else the model's leaf (New Arrivals if it is somehow not one). */
export function filePath(record: Pick<ListingRecord, 'adult' | 'category'>, categories = directoryCategories()): string {
  if (record.adult || isAdultPath(record.category)) return ADULT.slug
  return categories.includes(record.category) ? record.category : 'new/unfiled'
}

export function directoryAdapter(deps: AdapterDeps): SiteAdapter {
  const site = (deps.site ?? 'https://pit.world').replace(/\/+$/, '')
  const categories = directoryCategories()
  const fetchIcon = deps.fetchIcon ?? iconFetcher()
  mkdirSync(deps.shotsDir, { recursive: true })
  const write = (name: string, bytes: Uint8Array) => {
    writeFileSync(join(deps.shotsDir, name), bytes)
    return `/directory/shots/${name}`
  }
  return {
    name: 'the pit.world Directory',
    categories: () => categories,
    exists(origin) {
      const host = siteHost(origin)
      if (!host) return false
      return deps.known ? deps.known(host) : deps.sites.has(host)
    },
    saveImage({ origin, kind, bytes, mime }) {
      const name = shotName(origin, kind, mime)
      return name ? write(name, bytes) : null
    },
    async upsert(record) {
      const path = filePath(record, categories)
      const adult = isAdultPath(path)
      let icon = ''
      if (record.favicon) {
        const got = await fetchIcon(record.favicon)
        const name = got && shotName(record.origin, 'favicon', got.mime)
        if (got && name) icon = write(name, got.bytes)
      }
      const shot = record.screenshots?.desktop?.url ?? ''
      const result = deps.sites.add({
        name: record.name,
        url: record.url,
        description: record.shortDescription,
        tags: record.tags,
        path,
        source: BULK_SOURCE,
        shot: shot.startsWith('/directory/shots/') ? shot : '',
        icon,
        details: record.longDescription,
      })
      if (result === 'invalid') throw new Error(`the directory refused ${record.url}`)
      const host = siteHost(record.url)!
      const listing = adult ? `${site}/directory/adult` : `${site}${siteHref(host)}`
      if (!adult) deps.published?.(record.url, listing)
      return { url: listing }
    },
    // Adult sites are filed under Adult rather than refused; noindex sites are refused (they asked).
    policy: { adult: 'flag', minQuality: 35, noindex: 'reject' },
  }
}

/** The store, except that admin accounts never use up an allowance. */
export function uncappedAdmins(store: Store): Store {
  return {
    get kind() {
      return store.kind
    },
    init: () => store.init(),
    createBatch: (batch, items) => store.createBatch(batch, items),
    getBatch: (id) => store.getBatch(id),
    listItems: (id) => store.listItems(id),
    getItem: (id) => store.getItem(id),
    claim: (opts) => store.claim(opts),
    updateItem: (id, patch) => store.updateItem(id, patch),
    countItems: async (opts) => (opts.account?.startsWith(UNLIMITED_PREFIX) ? 0 : store.countItems(opts)),
    pending: () => store.pending(),
  }
}

export type DirectoryBulkOptions = AdapterDeps & {
  /** The engine's own database (batches and items); listings stay in listings.db. */
  dbPath: string
  env?: Record<string, string | undefined>
} & Partial<Pick<BulkSubmitOptions, 'fetcher' | 'screenshot' | 'ai' | 'reputation' | 'store' | 'now' | 'onEvent' | 'concurrency' | 'backoffMs' | 'pollMs'>>

export function createDirectoryBulk(options: DirectoryBulkOptions): BulkSubmit {
  const env = options.env ?? process.env
  const models = (env.PIT_BULK_C0MPUTE_MODELS ?? '').split(',').map((m) => m.trim()).filter(Boolean)
  const timeoutMs = Number(env.PIT_BULK_C0MPUTE_TIMEOUT_MS) || 120_000
  const ai =
    options.ai ??
    createDefaultAi({
      env,
      // The app's C0MPUTE_MODEL is the summarizer's choice; the bulk queue asks the models that answer.
      c0mpute: { models: models.length ? models : BULK_C0MPUTE_MODELS, timeoutMs, stallMs: Math.min(timeoutMs, 90_000) },
    })
  const store = options.store ?? uncappedAdmins(sqliteStore(new Database(options.dbPath, { create: true })))
  return createBulkSubmit({
    adapter: directoryAdapter(options),
    store,
    ai,
    // pit.world queues its own IndexNow pings (src/indexnow.ts) for the listing page, adult ones never.
    indexNow: false,
    limits: { maxPerSubmit: 1000, perAccountPerDay: BULK_CAPS.member, perIpPerDay: BULK_CAPS.anonymous, anonymous: true },
    // The guided flow: a held listing waits for its submitter up to 30 minutes, then publishes itself.
    review: { holdMs: GUIDED_HOLD_MS },
    badge: directoryBadge(options.site),
    ...(options.fetcher ? { fetcher: options.fetcher } : {}),
    ...(options.screenshot !== undefined ? { screenshot: options.screenshot } : {}),
    ...(options.reputation !== undefined ? { reputation: options.reputation } : {}),
    ...(options.now ? { now: options.now } : {}),
    ...(options.onEvent ? { onEvent: options.onEvent } : {}),
    ...(options.concurrency ? { concurrency: options.concurrency } : {}),
    ...(options.backoffMs ? { backoffMs: options.backoffMs } : {}),
    ...(options.pollMs ? { pollMs: options.pollMs } : {}),
  })
}

/** @profullstack/bulk-submit's widget without its inline <style> and <script>: pit.world's CSP allows neither. */
export function cspSafeWidget(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>\s*/i, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/i, '<script src="/directory/submit.js"></script>')
    .replace(/\sstyle="[^"]*"/g, ' class="visually-hidden"')
}

/** pit.world's colors for the widget (its CSS custom properties), after the package's own rules. */
export const SUBMIT_THEME = `
.bulk-submit{--bs-accent:var(--accent);--bs-pass:var(--accent);--bs-fail:var(--danger);--bs-flag:#e0a526;--bs-bg:transparent;--bs-fg:var(--text);--bs-muted:var(--muted);--bs-border:var(--line);--bs-font:var(--sans);--bs-mono:var(--mono);max-width:none;padding:0}
.bulk-submit button{color:var(--accent-ink)}
.bulk-submit textarea{background:var(--panel)}
`

/**
 * The guided flow (one site: Website, Screenshot, Review, Badge, Live) on pit.world/directory/submit/guided.
 * Same engine, same adapter and caps as the paste page; `review: true` holds the listing for its submitter.
 */
export const GUIDED_HOLD_MS = GUIDED_HOLD_MINUTES * 60_000

/** The badge: a link back to the listing, optional. A site's own homepage is read; nothing is required to be listed. */
export function directoryBadge(site = 'https://pit.world') {
  const base = site.replace(/\/+$/, '')
  return {
    url: `${base}/directory`,
    label: 'Listed on the pit.world Directory',
    html: (record: Pick<ListingRecord, 'origin'> | null) => {
      const host = record ? siteHost(record.origin) : null
      const href = host ? `${base}${siteHref(host)}` : `${base}/directory`
      return `<a href="${href}" target="_blank" rel="noopener">Listed on the pit.world Directory</a>`
    },
    required: false,
    dofollow: false,
  }
}

/** The statement in the package's script that injects the share script inline (the CSP refuses it); replaced by a call. */
const INLINE_SHARE = "const sc=document.createElement('script');sc.textContent=root.querySelector('template.gs-share-js').content.textContent;if(root.dataset.nonce)sc.nonce=root.dataset.nonce;box.append(sc)"

/** /directory/submit/guided.js: the guided script, with the share script as a function it calls instead of an inline <script>. */
export function guidedScript(guided: string, share: string): string {
  if (!guided.includes(INLINE_SHARE)) throw new Error('bulk-submit guided script changed: update INLINE_SHARE in src/bulk-directory.ts')
  const init = share.trim().replace(/\(\);?$/, '')
  return `const pfShareInit=${init};\n${guided.replace(INLINE_SHARE, 'pfShareInit()')}`
}

/** The guided widget without its inline <style>, <script> or share <template>: pit.world's CSP allows none of them. */
export function cspSafeGuided(html: string): string {
  return html
    .replace(/<style[^>]*>[\s\S]*?<\/style>\s*/i, '')
    .replace(/<template class="gs-share-js">[\s\S]*?<\/template>/i, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/i, '<script src="/directory/submit/guided.js"></script>')
}

/** pit.world's colors for the guided widget. */
export const GUIDED_THEME = `
.guided-submit{--bs-accent:var(--accent);--bs-pass:var(--accent);--bs-fail:var(--danger);--bs-bg:transparent;--bs-fg:var(--text);--bs-muted:var(--muted);--bs-border:var(--line);--bs-font:var(--sans);--bs-mono:var(--mono);max-width:none;padding:0}
.guided-submit button{color:var(--accent-ink)}
.guided-submit button.gs-ghost{color:var(--text)}
.guided-submit input[type=text],.guided-submit select,.guided-submit textarea{background:var(--panel)}
.pf-share{--sh-accent:var(--accent);--sh-border:var(--line)}
`
