/**
 * Make a bbs.<name>.pit.world board look like its site, and name it "Community" there.
 *
 * Reads https://<name>.pit.world/brand.json (written by @profullstack/waitlist 0.11+: the look's
 * colours, light or dark, the closest tsbb skin, an icon) and sets the board's skin, theme, accent,
 * logo, tagline and navigation. Idempotent: prints `changed` only when a setting moved, so the
 * runner restarts the container (tsbb caches settings per process) only then. A name without a
 * brand.json is left alone.
 *
 *   docker exec -e PIT_NAME=comp.os pit-bbs-comp.os bun /app/data/pit-theme.ts
 */
const ROOT = process.env.TSBB_CHECKOUT_DIR ?? '/app'
const { one, run, now } = await import(`${ROOT}/packages/db/src/client.ts`)

const name = String(process.env.PIT_NAME ?? '')
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error('PIT_NAME must be a Moshpit name')

type Brand = { title?: string; tagline?: string; url?: string; scheme?: string; primary?: string | null; skin?: string; icon?: string; look?: string; ab?: { experiment?: string; arms?: unknown[] } | null }
let brand: Brand | null = null
try {
  const r = await fetch(`https://${name}.pit.world/brand.json`, { signal: AbortSignal.timeout(15000), headers: { 'user-agent': 'pit-bbs-theme (+https://pit.world)' } })
  if (r.ok) brand = (await r.json()) as Brand
} catch {}
if (!brand) {
  console.log(`${name}: no brand.json, left as is`)
  process.exit(0)
}

const SKINS = new Set(['modern', 'classic', 'terminal', 'paper'])
const hex = (v: unknown) => (typeof v === 'string' && /^#[0-9a-f]{3,8}$/i.test(v) ? v : null)
const https = (v: unknown) => (typeof v === 'string' && /^https:\/\/[^\s"<>]+$/.test(v) ? v : null)
const title = String(brand.title || name).slice(0, 60)
const site = https(brand.url) ?? `https://${name}.pit.world/`

const want: Record<string, unknown> = {
  'board.name': `${title} Community`,
  'board.skin': SKINS.has(String(brand.skin)) ? brand.skin : 'modern',
  'board.theme': brand.scheme === 'light' ? 'light' : 'dark',
  'board.navLinks': [`${title} | ${site}`, 'Community | {forums}', `Social | https://social.${name}.pit.world/`, 'Your pit.world account | https://pit.world/account | button'].join('\n'),
}
// tsbb 0.18+: the site's own @profullstack/css look, and its look A/B test (shared through the
// wl-unit cookie on the site host, so the board shows a visitor the same arm as the site).
// An older board ignores both keys and keeps the skin + accent below.
if (typeof brand.look === 'string' && /^[a-z0-9-]{1,32}$/.test(brand.look)) want['board.look'] = brand.look
if (brand.ab && typeof brand.ab.experiment === 'string' && Array.isArray(brand.ab.arms)) {
  want['board.lookAb'] = JSON.stringify({ experiment: brand.ab.experiment, arms: brand.ab.arms.filter((a) => typeof a === 'string').slice(0, 12) })
}
if (hex(brand.primary)) want['board.accent'] = brand.primary
if (https(brand.icon)) want['board.logoUrl'] = brand.icon
if (brand.tagline) want['board.tagline'] = String(brand.tagline).slice(0, 120)

let changed = 0
for (const [key, value] of Object.entries(want)) {
  const json = JSON.stringify(value)
  const row = await one<{ value: string }>('SELECT value FROM settings WHERE key = ?', [key])
  if (row?.value === json) continue
  await run('INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at', [key, json, now()])
  changed++
}
console.log(changed ? `${name}: changed ${changed} setting(s)` : `${name}: unchanged`)
process.exit(0)
