import {esc} from './core.ts'

/**
 * The /download page: desktop installers and the Android app from the newest published
 * propman-v* GitHub release, plus the CLI, MCP and PWA. The release list is cached; when
 * GitHub cannot be reached the page still renders, linking to the releases page.
 */
const REPO = 'moshcoder/pit.world'
export const RELEASES = `https://github.com/${REPO}/releases`
type Asset = {name: string; size: number; url: string}
export type AppRelease = {tag: string; version: string; url: string; published: string; assets: Asset[]}

let cache: {at: number; rel: AppRelease | null} = {at: 0, rel: null}
export async function latestApps(fetcher: typeof fetch = fetch): Promise<AppRelease | null> {
  if (Date.now() - cache.at < 6e5) return cache.rel
  try {
    const r = await fetcher(`https://api.github.com/repos/${REPO}/releases?per_page=40`, {signal: AbortSignal.timeout(5000), headers: {accept: 'application/vnd.github+json', 'user-agent': 'PropertyManager (+https://property.pit.world/download)'}})
    if (!r.ok) throw Error(`GitHub answered ${r.status}`)
    const list = (await r.json()) as any[]
    const hit = list.filter(x => !x.draft && !x.prerelease && /^propman-v\d/.test(x.tag_name) && x.assets?.length).sort((a, b) => Date.parse(b.published_at) - Date.parse(a.published_at))[0]
    cache = {at: Date.now(), rel: hit ? {tag: hit.tag_name, version: hit.tag_name.replace(/^propman-v/, ''), url: hit.html_url, published: hit.published_at, assets: hit.assets.map((a: any) => ({name: a.name, size: a.size, url: a.browser_download_url}))} : null}
  } catch (e) {
    console.error('download: release lookup failed', e instanceof Error ? e.message : e)
    cache = {at: Date.now() - 5e5, rel: cache.rel} // retry in about two minutes, keep what we had
  }
  return cache.rel
}
export const resetCache = () => { cache = {at: 0, rel: null} }

const KINDS: [RegExp, string, string, string][] = [
  [/\.exe$/i, 'windows', 'Windows', 'Installer for Windows 10 and 11 (64-bit). Installs for your user, no admin needed.'],
  [/\.dmg$/i, 'mac', 'macOS', 'Universal disk image for Apple silicon and Intel Macs. Not notarized yet: the first time, right-click the app and choose Open.'],
  [/\.AppImage$/i, 'linux', 'Linux (AppImage)', 'Runs on any 64-bit distribution: chmod +x, then run it.'],
  [/\.deb$/i, 'linux', 'Linux (.deb)', 'For Debian and Ubuntu: sudo apt install ./PropertyManager-….deb'],
  [/\.apk$/i, 'android', 'Android', 'Install directly on your phone (allow installs from your browser when asked). The Play Store listing is coming.'],
]

export function platformOf(ua = '') {
  if (/android/i.test(ua)) return 'android'
  if (/iphone|ipad|ipod/i.test(ua)) return 'ios'
  if (/windows/i.test(ua)) return 'windows'
  if (/mac os x|macintosh/i.test(ua)) return 'mac'
  if (/linux|x11|cros/i.test(ua)) return 'linux'
  return ''
}

const mb = (n: number) => (n / 1048576).toFixed(n > 1048576 * 10 ? 0 : 1) + ' MB'

export function downloadBody(rel: AppRelease | null, origin: string, ua = '') {
  const mine = platformOf(ua)
  const rows = KINDS.map(([re, os, label, note]) => ({os, label, note, a: rel?.assets.find(x => re.test(x.name))}))
  const card = (r: typeof rows[number]) => `<div class="card dl${r.os === mine ? ' mine' : ''}"><h3>${esc(r.label)}${r.os === mine ? ' <span class="muted small">(this device)</span>' : ''}</h3><p class="muted small">${esc(r.note)}</p>${r.a
    ? `<p><a class="button" href="${esc(r.a.url)}" rel="nofollow">Download ${esc(r.a.name.replace(/^PropertyManager-[\d.]+-/, '').replace(/^linux-/, ''))}</a> <span class="muted small">${mb(r.a.size)}</span></p>`
    : `<p><a class="button quiet" href="${RELEASES}">See releases</a> <span class="muted small">Build on its way.</span></p>`}</div>`
  const desktop = rows.filter(r => r.os !== 'android'), android = rows.find(r => r.os === 'android')!
  const order = (a: typeof rows[number], b: typeof rows[number]) => Number(b.os === mine) - Number(a.os === mine)
  return `<main class="home-main download">
<h1>Get Property Manager</h1>
<p class="lede">One workspace, every surface: the web app, a desktop app, a phone app, the <code>propman</code> command line and AI agents over MCP. They all use the same workspace key and the same tools, so nothing drifts.${rel ? ` Current apps: version ${esc(rel.version)}, released ${new Date(rel.published).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'})}.` : ''}</p>

<h2 id="desktop">Desktop</h2>
<p>The app in a window of its own, with rent-due and urgent-repair notifications, your workspace key kept in the system keychain, <code>propman://</code> links, and the <code>propman</code> command line tool built in (File, Install command line tool).</p>
<div class="grid dl-grid">${desktop.sort(order).map(card).join('')}</div>

<h2 id="mobile">Phone</h2>
<p>Search homes for sale, for rent and recently sold with filters and a map, open a home's photos and payment calculator, and run your rentals: summary, rent roll, record a payment, repair tickets, and a reminder on each lease's due day.</p>
<div class="grid dl-grid">${card(android)}<div class="card dl${mine === 'ios' ? ' mine' : ''}"><h3>iPhone and iPad</h3><p class="muted small">The App Store version is on its way. Until then, add the web app to your Home Screen: open <a href="/">${esc(new URL(origin).host)}</a> in Safari, tap Share, then Add to Home Screen.</p></div></div>

<h2 id="pwa">Web app (no install)</h2>
<p>Open <a href="/">${esc(origin.replace(/^https:\/\//, ''))}</a> in any browser. To install it, use your browser's Install app or Add to Home Screen. It opens offline, and it is the same app the desktop window shows.</p>

<h2 id="cli">Command line and terminal dashboard</h2>
<pre>npm i -g ${esc(origin)}/propman-cli.tgz    # needs Node 22.6 or newer; the desktop app includes it
propman setup        # paste your key, or press Enter to make a workspace
propman summary
propman tui          # live dashboard</pre>

<h2 id="mcp">AI agents (MCP)</h2>
<pre>claude mcp add --transport http propman ${esc(origin)}/mcp --header "Authorization: Bearer pm_YOUR_KEY"</pre>
<p class="muted">Any MCP client works: the endpoint is <code>${esc(origin)}/mcp</code> with your workspace key as a Bearer token. For stdio-only clients run <code>propman mcp</code>. Without a key, agents can still search homes and public records. More in the <a href="/help.html#mcp">guide</a>.</p>

<p class="muted small">Every build is published on <a href="${esc(rel?.url ?? RELEASES)}">GitHub Releases</a>, built from the open source code in <a href="https://github.com/${REPO}/tree/main/apps/propman">apps/propman</a>.</p>
</main>`
}
