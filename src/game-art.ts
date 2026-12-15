/**
 * Logos and screenshots for pit.world/games, backfilled for every listed game.
 *
 * A screenshot comes from the c0mpute screenshot worker (the same gateway web.fetch uses); when it
 * cannot take one, the game page's own og:image stands in. A logo is the page's best icon, taken for
 * games on their own sites only (ours all share pit.world's). Both are stored under PIT_DATA_DIR and
 * served from pit.world at /games/art/<file>, because the CSP only lets images load from 'self'.
 * SVG is never stored: served from our origin it could run script.
 *
 * Games played on pit.world are shot at /games/shot/<slug>, a noindex copy of the game page the
 * crawl gate leaves open, so the worker's headless browser is not asked to buy a crawl pass.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bestIcon, extractMetadata } from '@profullstack/bulk-submit'
import { SHOT_FILE, shotType } from './bulk-directory.js'
import type { GameSite } from './game-sites.js'
import type { Screenshotter } from './web-fetch.js'

/** `from` says where the shot came from; a pit.world game only ever shows a real screenshot. */
export type Art = { shot?: string; from?: 'screenshot' | 'og'; logo?: string; at: number; error?: string }

/** The shot to show for a game: for games played on pit.world only a real screenshot (its og:image is the site banner). */
const usableShot = (g: Pick<GameSite, 'host'>, a: Art | undefined) => (a?.shot && (g.host !== 'pit.world' || a.from === 'screenshot') ? a.shot : undefined)
type Image = { bytes: Uint8Array; mime: string }
type PageFetcherLike = { page(url: string): Promise<{ url: string; status: number; text: string }> }

const EXT: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/x-icon': 'ico', 'image/vnd.microsoft.icon': 'ico' }
const DAY = 86_400_000

/** A stable file-name stem for a game: its host and path, lowercased, safe for SHOT_FILE. */
export function artKey(g: Pick<GameSite, 'url'>): string {
  const u = new URL(g.url)
  return `${u.hostname}${u.pathname}`.toLowerCase().replace(/[^a-z0-9.]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90)
}

/**
 * Where the screenshot worker loads a game: our arcade games through the bare, autostarted
 * /games/shot/<slug> page. Null for a pit.world game without one (the Daily Round: starting it
 * would record a play), which keeps its drawn cover.
 */
export function shotTarget(g: Pick<GameSite, 'url' | 'host' | 'slug'>, site = 'https://pit.world'): string | null {
  if (g.host !== 'pit.world') return g.url
  return g.slug ? `${site.replace(/\/+$/, '')}/games/shot/${g.slug}` : null
}

/** bulk-submit's TronBrowser screenshot provider as a Screenshotter (a desktop-size PNG of the page). */
export function tronbrowserShooter(provider: { shoot(url: string, size: 'desktop' | 'og'): Promise<{ bytes: Uint8Array; mime: string }> }): Screenshotter {
  return async (url) => {
    try {
      const s = await provider.shoot(url, 'desktop')
      return { ok: true, mime: s.mime, image: s.bytes }
    } catch (e) {
      return { ok: false, error: `tronbrowser: ${(e as Error).message}` }
    }
  }
}

export class GameArt {
  private manifest: Record<string, Art> = {}
  private running: Promise<unknown> | null = null

  constructor(
    readonly dir: string,
    private deps: {
      /** Screenshot providers, tried in order. */
      screenshot: Screenshotter[] | null
      fetcher: PageFetcherLike
      /** Reads an image into bytes, SSRF-checked; null when it cannot (bulk-directory iconFetcher). */
      image: (url: string, maxBytes: number) => Promise<Image | null>
      site?: string
      now?: () => number
    },
  ) {
    mkdirSync(dir, { recursive: true })
    try {
      this.manifest = JSON.parse(readFileSync(join(dir, 'art.json'), 'utf8')) as Record<string, Art>
      // Entries from before `from` was recorded may hold pit.world's site banner as a shot: take them again.
      for (const [url, a] of Object.entries(this.manifest)) if (a.shot && !a.from) delete this.manifest[url]
    } catch {
      this.manifest = {}
    }
  }

  private now() {
    return this.deps.now?.() ?? Date.now()
  }

  get(url: string): Art | undefined {
    return this.manifest[url]
  }

  /** A stored file's path, or null for a name we do not serve. */
  path(file: string): string | null {
    return SHOT_FILE.test(file) && existsSync(join(this.dir, file)) ? join(this.dir, file) : null
  }
  type = shotType

  /** Each game with the served URLs of its art, where there is any. */
  decorate<T extends GameSite>(sites: T[]): Array<T & { shot?: string; logo?: string }> {
    return sites.map((g) => {
      const a = this.manifest[g.url]
      const shot = usableShot(g, a)
      return { ...g, ...(shot ? { shot: `/games/art/${shot}` } : {}), ...(a?.logo ? { logo: `/games/art/${a.logo}` } : {}) }
    })
  }

  private save(name: string, img: Image): string | null {
    const ext = EXT[img.mime]
    if (!ext) return null
    const file = `${name}.${ext}`
    if (!SHOT_FILE.test(file)) return null
    writeFileSync(join(this.dir, `${file}.tmp`), img.bytes)
    renameSync(join(this.dir, `${file}.tmp`), join(this.dir, file))
    return file
  }

  private persist() {
    writeFileSync(join(this.dir, 'art.json.tmp'), JSON.stringify(this.manifest, null, 1))
    renameSync(join(this.dir, 'art.json.tmp'), join(this.dir, 'art.json'))
  }

  /** Take one game's screenshot and logo now. Keeps any earlier file a new attempt could not replace. */
  async capture(g: GameSite): Promise<Art> {
    const key = artKey(g)
    const before = this.manifest[g.url]
    const kept = usableShot(g, before)
    const art: Art = { at: this.now(), ...(kept ? { shot: kept, ...(before?.from ? { from: before.from } : {}) } : {}), ...(before?.logo ? { logo: before.logo } : {}) }
    const errors: string[] = []
    let shotDone = false
    const target = shotTarget(g, this.deps.site)
    // Each screenshot provider in turn (c0mpute's worker, then TronBrowser) until one answers.
    for (const shoot of target ? this.deps.screenshot ?? [] : []) {
      const r = await shoot(target!, { fullPage: false }).catch((e: Error) => ({ ok: false as const, error: e.message }))
      if (r.ok) {
        const file = this.save(`${key}-shot`, { bytes: r.image, mime: r.mime })
        if (file) {
          art.shot = file
          art.from = 'screenshot'
          shotDone = true
          break
        }
      } else errors.push(`screenshot: ${r.error}`)
    }
    // The game's own page: its icon for a logo, its og:image when no screenshot came (own-site games only).
    if (g.host !== 'pit.world') {
      try {
        const page = await this.deps.fetcher.page(g.url)
        const meta = extractMetadata(page.text, page.url) as { image?: string | null; icons?: Array<{ url: string; rel?: string; sizes?: string; type?: string }> }
        if (!shotDone && meta.image) {
          const img = await this.deps.image(meta.image, 2_000_000)
          const file = img && this.save(`${key}-shot`, img)
          if (file) (art.shot = file), (art.from = 'og'), (shotDone = true)
        }
        const icons = (meta.icons ?? []).filter((i) => !/\.svg(\?|$)/i.test(i.url) && !/svg/i.test(i.type ?? ''))
        const best = bestIcon(icons, [], new URL(page.url).origin) as { url: string } | null
        const img = best && (await this.deps.image(best.url, 300_000))
        const file = img && this.save(`${key}-logo`, img)
        if (file) art.logo = file
        else errors.push('logo: no usable icon')
      } catch (e) {
        errors.push(`page: ${(e as Error).message}`)
      }
    }
    if (!shotDone && !art.shot && target) errors.push('no screenshot')
    if (errors.length) art.error = errors.join('; ').slice(0, 300)
    this.manifest[g.url] = art
    this.persist()
    return art
  }

  /**
   * Backfill every game missing art, or whose art is older than maxAgeDays (force: all of them).
   * One run at a time; games are taken one after another so the worker is not flooded.
   */
  backfill(sites: GameSite[], options: { force?: boolean; maxAgeDays?: number } = {}): Promise<{ captured: number; failed: number; skipped: number }> {
    if (this.running) return this.running as Promise<{ captured: number; failed: number; skipped: number }>
    const run = (async () => {
      const stale = this.now() - (options.maxAgeDays ?? 7) * DAY
      let captured = 0
      let failed = 0
      let skipped = 0
      for (const g of sites) {
        const a = this.manifest[g.url]
        const complete = a && (usableShot(g, a) || !shotTarget(g)) && (a.logo || g.host === 'pit.world')
        if (!options.force && complete && a.at > stale) {
          skipped++
          continue
        }
        // A failure is retried after a day, not on every run.
        if (!options.force && a?.error && !complete && a.at > this.now() - DAY) {
          skipped++
          continue
        }
        const art = await this.capture(g).catch(() => null)
        if (art?.shot) captured++
        else failed++
      }
      return { captured, failed, skipped }
    })()
    this.running = run.finally(() => {
      this.running = null
    })
    return run
  }
}
