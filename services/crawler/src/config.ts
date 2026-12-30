/**
 * Everything the crawler reads from its environment, in one place.
 *
 * The defaults are sized for one modest box (dev2 shares its RAM with a
 * fleet): scale out by starting more `pit-crawler worker` processes against
 * the same Redis, on this box or any other, not by raising one process's
 * concurrency until it falls over. Render workers scale with Obscura
 * servers, one page at a time each.
 */

export const VERSION = '0.1.0'
export const BOT = 'pitbot'
export const USER_AGENT = `Mozilla/5.0 (compatible; ${BOT}/${VERSION}; +https://pit.world/bot)`

/**
 * The fleet crawler rule (Anthony, 2026-11-08): "crawlers should timeout after 10 seconds for
 * fetch, 30 for browser ... We don't want broken slow shit. Flag to recheck later in a month."
 *
 * One plain GET of a third-party address (page, robots.txt, sitemap, card read): 10 s for all
 * of it, DNS, every redirect hop and the body. Calls to our own services (nichedb, Obscura's
 * MCP transport, rssamplifier OPML) keep their own budgets.
 */
export const CRAWL_FETCH_TIMEOUT_MS = 10_000
/** One browser render through Obscura: navigation to `load`, a short settle, the read back. */
export const CRAWL_RENDER_TIMEOUT_MS = 30_000
/** The bounded settle after `load`, for scripts that paint just after it. Never networkidle. */
export const CRAWL_RENDER_SETTLE_MS = 1_500
/** A host or page that timed out, would not connect or answered 5xx is left alone this long, then read once more. */
export const CRAWL_RECHECK_MS = 30 * 86_400_000

export type Role = 'site' | 'page' | 'render' | 'publish'

export type Config = {
  redisUrl: string
  /** Pages read per site per crawl cycle. */
  maxPages: number
  /** Link hops from the home page or a sitemap entry. */
  maxDepth: number
  /** Pages fetched at once by one process (each from a different site, by the host lease). */
  concurrency: number
  /** Gap between two requests to one site, unless robots.txt asks for more (capped at maxDelayMs). */
  hostDelayMs: number
  maxDelayMs: number
  /** A site is read again this often; its seen-set and page count expire with it. */
  recrawlDays: number
  /** Obscura MCP endpoints, one render at a time each. Empty: no rendering, static HTML only. */
  obscuraUrls: string[]
  obscuraToken: string
  /** Where records go. Without a key they wait in the Redis outbox (bounded). */
  nichedbUrl: string
  nichedbKey: string
  /**
   * Send every page read to nichedb /c/sites. Off on dev2 since 2026-11-08: those rows were
   * 10-15 GB a day in nichedb's items table (410 GB) and filled the box. The local index
   * still gets every page; MCP records and seeds still use the key.
   */
  publishPages: boolean
  /**
   * With publishPages off, still send the pages that carry products (JSON-LD
   * Product, or kind product) to nichedb's product graph only
   * (/api/v1/products/records): offers, no /c/sites rows. CRAWL_PUBLISH_PRODUCTS=0 stops it.
   */
  publishProducts: boolean
  /** Re-read known product pages once a day for their prices (CRAWL_REPRICE=0 stops it). */
  reprice: boolean
  /** A product page is due again when its price was read longer ago than this. */
  repriceHours: number
  /** Directory for the page archive (src/archive.ts); empty = no archive. Only the publish role writes it. */
  archiveDir: string
  /** How long a site's seen-set outlives its last new page (sliding). */
  seenTtlMs: number
  /** Site starts wait while more page jobs than this are queued: backpressure for big seeds. */
  maxPageBacklog: number
  /** Follow links to other sites and crawl those too, up to maxSites. */
  discover: boolean
  maxSites: number
  /** Postgres for the site frontier (pit.world's own Supabase). Unset: in memory, for tests. */
  databaseUrl: string
  /** Past this many waiting site jobs, newly scheduled sites are parked compactly and fed in as the queue drains. */
  siteQueueHigh: number
  /** Site starts at once in a site-role process. Mostly waiting on politeness gaps, not CPU. */
  siteConcurrency: number
  /** Postgres connections per process for the site frontier (the pitcrawl role is capped). */
  databasePool: number
  /** Records waiting for nichedb beyond this are dropped oldest first. */
  outboxMax: number
  /** Page reads pause while more records than this wait to be published: crawl at the pace the index absorbs. */
  outboxHigh: number
  roles: Role[]
  healthPort: number
  healthHost: string
  /** The local search mirror (SQLite FTS5) the publish role writes and /api/v1/search reads. */
  indexPath: string
  /**
   * Postgres for the search mirror instead of the SQLite file (src/pg-index-store.ts): any
   * number of publishing processes write it at once. Unset: SQLite at indexPath.
   */
  indexDatabaseUrl: string
  /**
   * Bytes the mirror may use. Over it, the publish role drops its oldest pages (they
   * stay on nichedb, and come back on a recrawl). Unbounded it reached 207 GB in 2.7
   * days and filled dev2's root filesystem, taking every other Redis on the box with
   * it; 0 turns the budget off, which only a box with its own disk for this should do.
   */
  indexMaxBytes: number
  /**
   * Postgres index only: free bytes the disk under the database must keep (CRAWL_INDEX_MIN_FREE_BYTES,
   * 0 = no floor), measured at CRAWL_INDEX_DISK_PATH (default /, the database must be on the
   * same host). With CRAWL_INDEX_MAX_BYTES=0 the index keeps every page until the disk runs short.
   */
  indexMinFreeBytes: number
  indexDiskPath: string
  /** Where likely directories are handed over (SubmitFleet's public submit API). CRAWL_LEADS_URL; empty turns it off. */
  leadsUrl: string
  /** How often the publish role checks the mirror against its budget. */
  indexTrimMs: number
  userAgent: string
}

const num = (value: string | undefined, fallback: number, min = 0): number => {
  const n = Number(value)
  return Number.isFinite(n) && n >= min ? n : fallback
}

export function configFromEnv(env: Record<string, string | undefined> = process.env): Config {
  const roles = (env.CRAWL_ROLES ?? 'site,page,render,publish')
    .split(',')
    .map((r) => r.trim())
    .filter((r): r is Role => ['site', 'page', 'render', 'publish'].includes(r))
  return {
    redisUrl: env.CRAWL_REDIS_URL ?? env.REDIS_URL ?? 'redis://127.0.0.1:6396',
    maxPages: num(env.CRAWL_MAX_PAGES, 1000, 1),
    maxDepth: num(env.CRAWL_MAX_DEPTH, 6, 0),
    concurrency: num(env.CRAWL_CONCURRENCY, 16, 1),
    hostDelayMs: num(env.CRAWL_HOST_DELAY_MS, 1500, 0),
    maxDelayMs: num(env.CRAWL_MAX_DELAY_MS, 30_000, 0),
    recrawlDays: num(env.CRAWL_RECRAWL_DAYS, 30, 1),
    obscuraUrls: (env.OBSCURA_MCP_URLS ?? env.OBSCURA_MCP_URL ?? '')
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean),
    obscuraToken: env.OBSCURA_MCP_TOKEN ?? '',
    nichedbUrl: (env.NICHEDB_URL ?? 'https://nichedb.dev').replace(/\/+$/, ''),
    nichedbKey: env.NICHEDB_API_KEY ?? '',
    publishPages: env.CRAWL_PUBLISH_PAGES !== '0',
    publishProducts: env.CRAWL_PUBLISH_PRODUCTS !== '0',
    reprice: env.CRAWL_REPRICE !== '0',
    repriceHours: num(env.CRAWL_REPRICE_HOURS, 20, 1),
    archiveDir: env.CRAWL_ARCHIVE_DIR ?? '',
    discover: env.CRAWL_DISCOVER === '1',
    // 1M filled Redis on 2026-11-08 and discovery stopped dead; the frontier is in
    // Postgres now, at ~100 B of disk a site.
    maxSites: num(env.CRAWL_MAX_SITES, 100_000_000, 1),
    databaseUrl: env.CRAWL_DATABASE_URL ?? '',
    siteQueueHigh: num(env.CRAWL_SITE_QUEUE_HIGH, 50_000, 1),
    siteConcurrency: num(env.CRAWL_SITE_CONCURRENCY, Math.max(2, Math.ceil(num(env.CRAWL_CONCURRENCY, 16, 1) / 4)), 1),
    // 8 a process held 70 idle connections across 11 processes and the 12th could not
    // connect, so its site starts hung (2026-11-08). Each process needs only a few.
    databasePool: num(env.CRAWL_DATABASE_POOL, 3, 1),
    seenTtlMs: num(env.CRAWL_SEEN_TTL_HOURS, 72, 1) * 3_600_000,
    maxPageBacklog: num(env.CRAWL_MAX_PAGE_BACKLOG, 50_000, 1),
    outboxMax: num(env.CRAWL_OUTBOX_MAX, 200_000, 1),
    outboxHigh: num(env.CRAWL_OUTBOX_HIGH, 20_000, 1),
    roles: roles.length ? roles : ['site', 'page', 'render', 'publish'],
    healthPort: num(env.CRAWL_HEALTH_PORT, 8797, 0),
    // Loopback on a host; 0.0.0.0 inside a container, whose port is published on the host's loopback.
    healthHost: env.CRAWL_HEALTH_HOST ?? '127.0.0.1',
    // Only the publish role writes or serves the index. Any other process that opened the
    // SQLite file kept a dead copy on disk: dev2's site/page/render crawler held a frozen 60 GB
    // index.db for weeks after the index moved to Postgres on vienna (2026-12-02).
    indexPath: roles.includes('publish') || !roles.length ? (env.CRAWL_INDEX_PATH ?? './data/index.db') : ':memory:',
    indexDatabaseUrl: env.CRAWL_INDEX_DATABASE_URL ?? '',
    indexMaxBytes: num(env.CRAWL_INDEX_MAX_BYTES, 60 * 1024 ** 3, 0),
    indexMinFreeBytes: num(env.CRAWL_INDEX_MIN_FREE_BYTES, 0, 0),
    indexDiskPath: env.CRAWL_INDEX_DISK_PATH ?? '/',
    leadsUrl: env.CRAWL_LEADS_URL ?? 'https://submitfleet.pwa.pit.world/api/v1/submit',
    indexTrimMs: num(env.CRAWL_INDEX_TRIM_MS, 300_000, 1_000),
    userAgent: env.CRAWL_USER_AGENT ?? USER_AGENT,
  }
}
