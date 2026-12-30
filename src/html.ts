/**
 * Server-rendered pages. Every page works with JavaScript off (Tor Browser on
 * "Safest" included); /app.js only adds keyboard shortcuts.
 */
import type { Listing } from './listings.js'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { BANGS } from './bangs.js'
import type { CrawlStatus } from './crawl-status.js'
import { KIND_LABELS, type SubmitKind, SUBMIT_MAX } from './submit-kinds.js'
import { LINKS, MOSHPIT_ROOT_SHA256, type NetworkStats, type Resolution } from './moshpit.js'
import type { Promo } from './promoted.js'
import { BUILD_USD, HOSTING_USD, MONTHLY_FIRST_YEAR_USD, YEARLY_SAVE_PCT, YEARLY_USD } from './build-invoice.js'
import { ringFooter, ringFooterCssUrl, ringFooterOptions, setRingFooterOptions } from './ring-footer.js'
import { proxyUrl, ringBar, ringSites, RSS_RING, siteHref, type RingSite } from './ring.js'
import { LABELS, type Provider, type SearchResult } from './search.js'
import type { LookupCard } from './lookups.js'
import { ALL_LANGUAGES, BROWSER_DEFAULT, DEFAULT_LANGUAGE, LANGUAGES, languageOf } from './language.js'
import { MEDIA_SOURCES, thumbSrc, VERTICALS, type Media, type MediaResult, type Vertical } from './verticals.js'
import { voteBox, type VoteView } from './vote-html.js'
import { nichedbRecord, resultPath, type SharedResult } from './shares.js'
import { embedFor, type Player } from './players.js'
import { GAMES_SOURCE, GAME_SHELVES, featuredGame, gamePath, gameShelf, gameSlug, type GameSite } from './game-sites.js'
import { DOWNVOTE_KARMA, FOLD_SCORE, GAME_BADGES, KARMA, LEVELS, type Comment, type GameStats } from './game-community.js'
import { badgeSnippet, FEATURED_USD, type Submission } from './game-submissions.js'
import type { Profile, Top } from '@profullstack/leaderboard'
import { pacificGameDate } from './games.js'

export const SITE = 'https://pit.world'

const listFormat = new Intl.ListFormat('en', { type: 'conjunction' })

// Each asset URL carries a hash of its content, so a deploy that changes the CSS or
// JS reaches returning visitors on their next page load instead of an hour later
// (browser cache) or never (the service worker keeps whatever it stored first).
const asset = (name: string) => {
  const body = readFileSync(new URL(`../public/${name}`, import.meta.url))
  return `/${name}?v=${createHash('sha256').update(body).digest('hex').slice(0, 10)}`
}
// The footer's own links; the ring nav and copyright come from @profullstack/footer.
// Its house links already carry "Find a pro" (pit.world/pro) and Profullstack's
// "Privacy", so ours must not repeat those labels.
setRingFooterOptions(
  ringFooterOptions([
    { label: 'Account', href: '/account' },
    { label: 'Settings', href: '/settings' },
    { label: 'Search privacy', href: '/privacy' },
    { label: 'Connect to Moshpit', href: '/connect' },
    { label: 'Start building', href: '/start' },
    { label: 'Build an app', href: '/build' },
    { label: 'Promoter program', href: '/promote' },
    { label: 'Claim your listing', href: '/b' },
    { label: 'Why pit.world', href: '/why' },
    { label: 'How it works', href: '/about' },
    { label: 'API · CLI · MCP', href: '/about#api' },
    { label: 'Web ring', href: '/ring' },
    { label: 'Directory', href: '/directory' },
    { label: 'Submit your site', href: '/submit' },
    { label: 'Crawler status', href: '/status' },
    { label: 'pitbot crawler', href: '/bot' },
    { label: 'Moshpit registry', href: LINKS.registry },
  ]),
)

const STYLE_URL = asset('style.css')
const APP_URL = asset('app.js')

const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
export const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]!)

const fmt = (n: number) => n.toLocaleString('en-US')

/**
 * crawlproof analytics and ads, on pit.world's own pages only: the *.pit.world relay
 * (proxy.ts) serves other people's sites and never gets either. Analytics never runs on
 * search results, whose URL is the query. The ad does (one line after the third result,
 * Anthony 2026-10-29), because it is a cross-origin sandboxed iframe sent with an
 * origin-only referrer: the ad sees pit.world's origin and nothing else, never the query.
 * CRAWLPROOF_AD_SLOT=off turns ads off.
 */
const TRACKER_SITE = '81a8a3cd-8d5b-4c5f-bb29-c21a1bbb6a05'
/** Search Console and Bing Webmaster ownership tags: the token each one hands out when the site is added. */
const GOOGLE_VERIFICATION = (process.env.PIT_GOOGLE_SITE_VERIFICATION ?? '').trim()
const BING_VERIFICATION = (process.env.PIT_BING_SITE_VERIFICATION ?? '').trim()
export const AD_SLOT = process.env.CRAWLPROOF_AD_SLOT ?? '782907b4-bf27-44bf-b202-df196c4b207e'
/**
 * Sponsored listings at the top of results (Anthony 2026-11-02: "we need more sponsored
 * listings (ie: our ads network) at top of page"): CRAWLPROOF_TOP_ADS text_link units,
 * default 3, 0 for none. Each is its own sandboxed frame, so each is its own auction (on
 * 2026-11-02 thirty fills of this slot came from 29 campaigns, so three rarely repeat),
 * and like the line below, none of them is told the query. Never on the home page.
 */
export const TOP_ADS = Math.max(0, Math.min(6, Number(process.env.CRAWLPROOF_TOP_ADS ?? 3) || 0))
const adFrame = (pos: number) =>
  `<iframe src="https://crawlproof.com/api/ads/frame?slot=${encodeURIComponent(AD_SLOT)}&amp;format=text_link&amp;pos=${pos}" title="Sponsored listing ${pos}" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" scrolling="no"></iframe>`
// Votes on a sponsored slot are cast from pit.world's side of the frame (the ad itself is
// cross-origin and sandboxed): they record how useful that slot's ads are on that page type,
// a quality signal kept for later. Paid slots are never reordered by votes.
const slotVote = (page: string | undefined, slot: string, view: VoteView | undefined) =>
  page ? voteBox('ad', `${page}:${slot}`, view, 'this sponsored listing') : ''
export const sponsoredTop = (page?: string, view?: VoteView) =>
  AD_SLOT === 'off' || TOP_ADS === 0
    ? ''
    : `<section class="sponsored-top" aria-label="Sponsored"><p class="sponsored-label">Sponsored</p>${Array.from({ length: TOP_ADS }, (_, i) => (page ? `<div class="ad-slot">${adFrame(i + 1)}${slotVote(page, `top-${i + 1}`, view)}</div>` : adFrame(i + 1))).join('')}</section>`
/** One low-profile text_link line; never on the home page, never against the footer. */
export const adUnit = (page?: string, view?: VoteView) =>
  AD_SLOT === 'off' ? '' : `<div class="ad-unit${page ? ' ad-slot' : ''}"><iframe src="https://crawlproof.com/api/ads/frame?slot=${encodeURIComponent(AD_SLOT)}&amp;format=text_link" title="Advertisement" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" sandbox="allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation" scrolling="no"></iframe>${slotVote(page, 'inline', view)}</div>`

function ago(ms: number): string {
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 90) return 'just now'
  if (s < 5400) return `${Math.round(s / 60)}m ago`
  if (s < 129600) return `${Math.round(s / 3600)}h ago`
  return `${Math.round(s / 86400)}d ago`
}

// A wink: nobody's watching, and we're in on it.
const LOGO = `<svg class="mark" viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="15" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9 18.5c2.5 5.5 11.5 5.5 14 0" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><path d="M9 12.6h5" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/><circle cx="20.5" cy="12.5" r="2.2" fill="currentColor"/></svg>`

function layout(options: { title: string; description: string; path: string; body: string; bodyClass?: string; noindex?: boolean; track?: boolean; head?: string }): string {
  const url = `${SITE}${options.path}`
  const imageAlt = 'pit.world private web search and Moshpit name lookup'
  const site = options.path === '/' && !options.noindex ? {
    '@context': 'https://schema.org', '@type': 'WebSite', '@id': SITE + '/#website',
    name: 'pit.world', url, description: options.description, inLanguage: 'en',
    potentialAction: {
      '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: SITE + '/search?q={search_term_string}' },
      'query-input': 'required name=search_term_string',
    },
  } : null
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(options.title)}</title>
<meta name="description" content="${esc(options.description)}">
<meta name="referrer" content="no-referrer">
<meta name="color-scheme" content="dark light">
<meta name="theme-color" content="#050505">
${options.noindex ? '<meta name="robots" content="noindex">' : `<link rel="canonical" href="${esc(url)}"><meta name="robots" content="index,follow,max-image-preview:large">`}
<meta property="og:type" content="website">
<meta property="og:site_name" content="pit.world">
<meta property="og:title" content="${esc(options.title)}">
<meta property="og:description" content="${esc(options.description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${SITE}/og.png">
<meta property="og:locale" content="en_US">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="${imageAlt}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(options.title)}">
<meta name="twitter:description" content="${esc(options.description)}">
<meta name="twitter:image" content="${SITE}/og.png">
<meta name="twitter:image:alt" content="${imageAlt}">
${site ? `<script type="application/ld+json">${JSON.stringify(site).replaceAll('<', '\\u003c')}</script>` : ''}
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="apple-mobile-web-app-title" content="pit.world">
<meta name="pwamart-verification" content="19278327af99806655813c4a">
${GOOGLE_VERIFICATION ? `<meta name="google-site-verification" content="${esc(GOOGLE_VERIFICATION)}">\n` : ''}${BING_VERIFICATION ? `<meta name="msvalidate.01" content="${esc(BING_VERIFICATION)}">\n` : ''}<link rel="search" type="application/opensearchdescription+xml" title="pit.world" href="/opensearch.xml">
<link rel="alternate" type="application/atom+xml" title="New on pit.world" href="/b/feed.xml">
${options.head ?? ''}<link rel="stylesheet" href="${ringFooterCssUrl()}">
<link rel="stylesheet" href="${STYLE_URL}">
<script src="${APP_URL}" defer></script>
${options.track === false ? '' : `<script data-site="${TRACKER_SITE}" src="https://crawlproof.com/stats.js" async></script>`}
<script type="module" data-webmcp src="/pf-webmcp.js" data-search-api="/api/search?q={query}&amp;n={limit}" data-pages="{&quot;directory&quot;:&quot;/directory&quot;,&quot;mcp_servers&quot;:&quot;/mcps&quot;,&quot;about&quot;:&quot;/about&quot;,&quot;why&quot;:&quot;/why&quot;,&quot;blog&quot;:&quot;/b&quot;}"></script>
</head>
<body class="${options.bodyClass ?? ''}">
${ringBar('pit.world', false)}
${options.body}
${ringFooter()}
</body>
</html>`
}

function searchForm(query = '', autofocus = false, vertical: Vertical = 'web', pinned?: string): string {
  return `<form class="search" action="/search" method="get" role="search">
  <input name="q" type="search" value="${esc(query)}" placeholder="Search privately, or try chovy.hacker" aria-label="Search" autocomplete="off" spellcheck="false"${autofocus ? ' autofocus' : ''} maxlength="512" required>${vertical === 'web' ? '' : `\n  <input type="hidden" name="t" value="${vertical}">`}
  ${pinned ? `<input type="hidden" name="lang" value="${esc(pinned)}">` : ''}
  <button type="submit" aria-label="Search">Search</button>
</form>`
}

function networkPanel(stats: NetworkStats | null): string {
  const numbers = stats
    ? `<div class="stats">
    <div><b>${fmt(stats.endings)}</b><span>endings claimed</span></div>
    <div><b>${fmt(stats.events)}</b><span>registry events, all public</span></div>
    <div><b>$0</b><span>to search, forever</span></div>
  </div>`
    : ''
  const recent = stats?.recent.length
    ? `<h3>Just claimed</h3><ul class="chips">${stats.recent
        .map((e) => `<li><a href="${LINKS.registry}/n/${esc(e.tld)}">.${esc(e.tld)}</a><small>${esc(ago(e.at))}</small></li>`)
        .join('')}</ul>`
    : ''
  const sale = stats?.forSale.length
    ? `<h3>Endings for sale right now</h3><ul class="chips">${stats.forSale
        .map((t) => `<li><a href="${LINKS.claim}">.${esc(t.tld)}</a><small>$${esc(t.price)}</small></li>`)
        .join('')}</ul>`
    : ''
  return `<section id="moshpit" class="network">
  <p class="kicker">The Moshpit network</p>
  <h2>The internet ICANN didn't sell you.</h2>
  <p class="why"><a href="/why">Why we built it: ICANN doesn't scale for the agentic web →</a> · <a href="/directory">Browse the pit.world Directory →</a></p>
  <p class="lede">Moshpit is a namespace that lives beside the old one. Anyone can claim an ending like <code>.hacker</code>, <code>.eggs</code> or <code>.pit</code>, put names under it, and point them anywhere. The registry is open and append-only, its log is public, and it signs real certificates, so <code>https://chovy.hacker</code> is a working site for everyone on the network. pit.world searches both worlds.</p>
  ${numbers}
  <div class="steps">
    <div><span>1</span><h4>Get on the network</h4><pre><code>${esc(LINKS.install)}
${esc(LINKS.enable)}</code></pre><p>Or point your browser's secure DNS at <code>${esc(LINKS.doh)}</code>, no install at all.</p><p><a class="btn" href="/connect">Step by step, for every device →</a></p></div>
    <div><span>2</span><h4>Claim an ending</h4><p>Pick one nobody has, and it is yours: every name under it, forever, in a log anyone can audit.</p><p><a class="btn" href="${LINKS.claim}">Claim an ending →</a></p></div>
    <div><span>3</span><h4>Search it here</h4><p>Type a Moshpit name into pit.world and it resolves through the registry, next to your web results.</p></div>
  </div>
  ${recent}
  ${sale}
  <p class="links"><a href="${LINKS.registry}">Registry</a> · <a href="${LINKS.moshcode}">moshcode</a> · <a href="${LINKS.moshcoding}">moshcoding.com</a> · <a href="${LINKS.source}">Source</a></p>
</section>`
}

/** Where a signup came from, and where to send the reader back to. Both built from a normalized hostname. */
export type NewsletterOrigin = { source?: string | null; pit?: boolean }

export function newsletterForm(origin: NewsletterOrigin = {}): string {
  const pit = origin.pit ?? true
  const site = origin.source && origin.source !== 'pit.world' ? `\n    <input type="hidden" name="site" value="${esc(origin.source)}">` : ''
  const intro = pit
    ? `<p class="kicker">The pit.world newsletter</p>
  <h2>What's new on pit.world and the Moshpit network.</h2>
  <p class="lede">About once a month. You confirm by email before anything is sent, and every issue has a one-click unsubscribe. Your address is the only thing pit.world will ever keep, and only if you click the link.</p>`
    : `<p class="kicker">The Profullstack newsletter</p>
  <h2>What's new across the Profullstack sites.</h2>
  <p class="lede">About once a month. You confirm by email before anything is sent, and every issue has a one-click unsubscribe. We keep your address and the site you signed up on, nothing else.</p>`
  return `<section id="newsletter" class="newsletter">
  ${intro}
  <form class="subscribe" action="/subscribe" method="post">
    <input name="email" type="email" placeholder="you@example.com" aria-label="Email address" autocomplete="email" maxlength="254" required>${site}
    <input class="hp" name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button type="submit">Subscribe</button>
  </form>
</section>`
}

function businessDirectoryHome(businesses: Listing[], view?: VoteView): string {
  const cards = businesses.map(l => `<article class="business-preview${l.sponsoredUntil ? ' sponsored' : ''}">
    <p class="small">${l.sponsoredUntil ? 'Featured · Paid placement' : l.claimed ? 'Verified owner' : 'Listed by pit.world · Unclaimed'}</p>
    <h3><a href="/b/${encodeURIComponent(l.domain)}">${esc(l.name || l.domain)}</a></h3>
    <p class="small">${esc([l.category.replaceAll('-',' '),l.city,l.region].filter(Boolean).join(' · '))}</p>
    <p>${esc(l.description.slice(0,160))}${l.description.length > 160 ? '…' : ''}</p>
    <a href="/b/${encodeURIComponent(l.domain)}">View business →</a>${voteBox('listing', l.domain, view, l.name || l.domain)}</article>`).join('')
  return `<section class="home-businesses" aria-labelledby="businesses-title"><p class="kicker">The local business directory</p><div class="business-heading"><div><h2 id="businesses-title">Good businesses. Easy to find.</h2><p>Find builders, shops and independent pros by service and location.</p></div><a href="/pros">Browse all businesses →</a></div>
  <form class="business-search" action="/pros" method="get"><label>What do you need?<input name="q" maxlength="120" placeholder="Contractor, coffee, accountant…"></label><label>Where?<input name="near" maxlength="120" placeholder="City or region"></label><button class="btn">Find businesses</button></form>
  <div class="business-previews">${cards || '<p>Own a business? <a href="/b">Claim your free listing</a> and help people find you.</p>'}</div>
  <p class="business-offer"><span>Your searchable listing is free.</span> <a href="/featured">Get featured · $19/month through CoinPay →</a></p></section>`
}

export function homePage(stats: NetworkStats | null, options: { newsletter?: boolean; businesses?: Listing[]; votes?: VoteView } = {}): string {
  return layout({
    title: 'pit.world · Private web search and Moshpit names',
    description: 'Search the web and resolve Moshpit names with pit.world. No search logs, cookies or account required. Browse apps, games and local restaurant deals.',
    path: '/',
    bodyClass: 'home',
    body: `<main>
  <header class="hero">
    <a class="brand big" href="/">${LOGO}<span>pit<i>.</i>world</span></a>
    <p class="pitch"><a href="/why">ICANN doesn't scale for the agentic web.</a> <a href="#moshpit">Meet pit.world.</a></p>
    <p class="tag">Search like nobody's watching. Because nobody is.</p>
    ${searchForm('', true)}
    <p class="under-search"><a href="/directory">Browse the pit.world Directory →</a> <span>every *.pit.world site, by category</span></p>
    <p class="under-search"><a href="/games">Play our games →</a> <span>a daily trivia round and every game on pit.world</span></p>
    <p class="under-search"><a href="https://happy.hour.pit.world/">Happy hours worldwide →</a> <span>Find restaurant deals and buffets or <a href="https://happy.hour.pit.world/leaderboard?ref=332CYD12" rel="sponsored">join the diner leaderboard by invite</a>.</span></p>
    <ol class="howto" aria-label="How pit.world works">
      <li><span>1</span> <b>Search the web</b>: Google, Bing, Brave and more, at once</li>
      <li><span>2</span> <b>Vote ▲ ▼</b> to move results for everyone</li>
      <li><span>3</span> <b>Open Moshpit names</b> like <a href="/search?q=deadman.switch">deadman.switch</a></li>
    </ol>
    <ul class="promises">
      <li><b>No logs</b> of what you search</li>
      <li><b>No cookies</b> to search, ever</li>
      <li><b>No profile</b> to sell</li>
      <li><b>No JavaScript</b> required</li>
    </ul>
    <p class="default"><a href="/about#default">Make pit.world your default search →</a></p>
    <p class="default"><a href="/connect">Connect to the Moshpit network →</a></p>
    <p class="default"><a href="/build">Build an app: $${BUILD_USD} + $${HOSTING_USD}/mo, or $${YEARLY_USD} a year with the build free →</a></p>
  </header>
  ${businessDirectoryHome(options.businesses ?? [], options.votes)}
  ${networkPanel(stats)}
  ${options.newsletter ? newsletterForm() : ''}
</main>`,
  })
}

/** An `isbn:` or `vin:` search answered: nichedb's facts, escaped, and a link to the whole record there. */
export function lookupCard(card: LookupCard, imageSrc?: string): string {
  const label = card.kind === 'isbn' ? 'Book' : 'Vehicle'
  const more = card.kind === 'isbn' ? 'Sellers and details on NicheDB' : 'Full report on NicheDB'
  return `<aside class="card lookup">
  <p class="kicker">${label}</p>
  ${imageSrc ? `<img class="thumb" src="${esc(imageSrc)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}
  <h2>${esc(card.title)}</h2>
  ${card.invalid ? `<p>${esc(card.invalid)}</p>` : card.lines.map((l) => `<p>${esc(l)}</p>`).join('')}
  <p class="row"><a href="${esc(card.url)}" rel="noreferrer noopener">${more}</a></p>
</aside>`
}

/** On the All tab: our newsgroups that answer the search, with a link to the Groups tab for the rest. */
/** Where to take part from a newsgroup row: a group opens its Start a thread form, a thread its reply box. Sign-in comes back to the same place. */
export function groupAction(m: Media): { href: string; label: string } | null {
  try {
    const u = new URL(m.url)
    if (!u.hostname.startsWith('social.') || !u.hostname.endsWith('.pit.world')) return null
    if (u.pathname.startsWith('/g/')) return { href: `${u.origin}${u.pathname}?compose=1#compose`, label: 'Start a thread' }
    if (u.pathname.startsWith('/t/')) return { href: `${u.origin}${u.pathname}#reply`, label: 'Reply' }
  } catch {}
  return null
}

export function groupsCard(groups: Media[], query: string): string {
  if (!groups.length) return ''
  const rows = groups
    .slice(0, 3)
    .map((g) => {
      const act = groupAction(g)
      return `<li><a href="${esc(g.url)}">${esc(g.title)}</a>${g.description ? ` <span class="muted">${esc(g.description)}</span>` : ''}${g.extra ? ` <small class="muted">${esc(g.extra)}</small>` : ''}${act ? ` <a href="${esc(act.href)}"><small>${esc(act.label)}</small></a>` : ''}</li>`
    })
    .join('')
  return `<aside class="card groups">
  <p class="kicker">Newsgroups</p>
  <ul>${rows}</ul>
  <p class="row"><a href="/search?q=${esc(encodeURIComponent(query))}&amp;t=groups">More groups and threads</a></p>
</aside>`
}

function moshpitCard(resolution: Resolution): string {
  const live = resolution.nameRegistered
  // A name with a server opens for everyone through our relay (<name>.pit.world): that is the link we lead with,
  // because most people searching have no Moshpit DNS. The bare name is for those who do.
  const served = live && Boolean(resolution.target)
  const web = proxyUrl(resolution.name)
  return `<aside class="card mosh">
  <p class="kicker">Moshpit name</p>
  <h2><a href="${esc(served ? web : `https://${resolution.name}/`)}" rel="noreferrer noopener">${esc(resolution.name)}</a></h2>
  ${served ? `<p class="url"><a href="${esc(web)}" rel="noreferrer noopener">${esc(web.replace(/\/$/, ''))}</a></p>` : ''}
  <p>${live ? `Registered on the Moshpit network${resolution.target ? `, pointing at <code>${esc(resolution.target)}</code>` : ''}.${served ? ' Opens in any browser through pit.world, no setup needed.' : ''}` : 'Not registered yet: it could be yours.'}</p>
  <p class="row">${served ? `<a class="btn" href="${esc(web)}" rel="noreferrer noopener">Open ${esc(resolution.name)}</a> <a href="https://${esc(resolution.name)}/" rel="noreferrer noopener">On Moshpit DNS</a> · ` : ''}<a${served ? '' : ' class="btn"'} href="${esc(resolution.page)}">${live ? 'Registry page' : 'Claim it'}</a>
  <a href="/connect">How to open Moshpit names →</a></p>
</aside>`
}

/** All · Images · Videos · Music · Live · Shopping · News · Books · Podcasts · Blogs · Places · Scholar · MCPs · Social: the same query in another index. */
function tabs(query: string, active: Vertical, pinned?: string): string {
  return `<nav class="tabs" aria-label="Search type">${VERTICALS.map((v) => {
    const href = `/search?q=${encodeURIComponent(query)}${v.id === 'web' ? '' : `&t=${v.id}`}${pinned ? `&lang=${encodeURIComponent(pinned)}` : ''}`
    return v.id === active ? `<a href="${href}" aria-current="page">${v.label}</a>` : `<a href="${href}">${v.label}</a>`
  }).join('')}<a href="/settings">Settings</a></nav>`
}

/** What the language setting did to this page. Silent when it changed nothing. */
function languageNote(query: string, vertical: Vertical, lang: string, result: { hidden?: number; allLanguages?: boolean } | null): string {
  const name = languageOf(lang)?.label
  if (!result || !name) return ''
  if (result.allLanguages) return `<p class="via">Nothing in ${esc(name)} for this search, so these are in any language. <a href="/settings">Settings</a></p>`
  if (!result.hidden) return ''
  const all = `/search?q=${encodeURIComponent(query)}${vertical === 'web' ? '' : `&t=${vertical}`}&lang=${ALL_LANGUAGES}`
  return `<p class="via">Showing ${esc(name)}. ${fmt(result.hidden)} in other languages hidden. <a href="${all}">Show all languages</a> · <a href="/settings">Settings</a></p>`
}

/** Our own ring sites a search is about, above every outside result (featured.ts). */
function featuredBox(sites: RingSite[] | undefined, view?: VoteView): string {
  if (!sites?.length) return ''
  return `<section class="promo featured" aria-label="Featured on pit.world">
  <p class="kicker">Featured on pit.world</p>
  <ul>${sites
    .map(
      (s) => `<li>
    <a href="${esc(siteHref(s, false))}"><span class="from">${esc(s.name.replace(/\.pit\.world$/, ''))}</span><b>${esc(s.about.split(/(?<=[.:!?])\s/)[0]!.replace(/[.:]$/, ''))}</b><small>${esc(s.about)}</small></a>
    ${voteBox('featured', featuredTarget(s), view, s.name)}
  </li>`,
    )
    .join('')}</ul>
</section>`
}

/** The host a featured ring site is voted under. */
export const featuredTarget = (s: RingSite) => new URL(siteHref(s, false)).hostname

/** PairUX channels and nixamp streams, ours, ahead of everything else. */
function promoStrip(promos: Promo[], vertical: Vertical, view?: VoteView): string {
  if (!promos.length) return ''
  const label = vertical === 'live' ? 'Live on PairUX and nixamp' : vertical === 'music' ? 'Listen on nixamp' : 'Watch on PairUX and nixamp'
  return `<section class="promo" aria-label="${label}">
  <p class="kicker">${label}</p>
  <ul>${promos
    .map(
      (p) => `<li${p.live ? ' class="live"' : ''}>
    <a href="${esc(p.url)}" rel="noreferrer noopener"><span class="from">${p.source === 'pairux' ? 'PairUX' : 'nixamp'}</span>${p.live ? '<span class="dot">LIVE</span>' : ''}<b>${esc(p.title)}</b>${p.line ? `<small>${esc(p.line)}</small>` : ''}</a>
    ${voteBox('promo', p.url, view, p.title)}
  </li>`,
    )
    .join('')}</ul>
</section>`
}

/** What every listing can offer, on every tab: Summarize and Listen when c0mpute is on, a picture from its own page when its index sent none. */
export type RowTools = { summaries?: boolean; listen?: boolean; pageImage?: (url: string) => string }

function thumb(m: Media, tools: RowTools = {}, cls = 'thumb'): string {
  const src = thumbSrc(m.thumbnail)
  if (src) return `<img class="${cls}" src="${esc(src)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
  return tools.pageImage ? pageThumb(m.url, tools, cls) : `<span class="${cls} none" aria-hidden="true"></span>`
}

function pageThumb(url: string, tools: RowTools, cls = 'thumb'): string {
  return `<img class="${cls} page-image" src="${esc(tools.pageImage!(url))}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
}

/** The small picture beside a row of words. Beside the title link for the mouse; a screen reader already has the title. */
export function sideThumb(m: Pick<Media, 'url' | 'thumbnail'> & { title?: string; host?: string }, tools: RowTools, rel = 'noreferrer noopener'): string {
  if (!thumbSrc(m.thumbnail) && !tools.pageImage) return ''
  return `<a class="hit-thumb" href="${esc(m.url)}" rel="${rel}" tabindex="-1" aria-hidden="true">${thumb(m as Media, tools)}</a>`
}

/** Summarize and Listen: hidden until app.js shows them (they need script), and only when the server has c0mpute. */
export function rowActions(m: { url: string; title: string; host: string }, tools: RowTools, listenLabel = 'Listen'): string {
  if (!tools.summaries && !tools.listen) return ''
  return `<div class="summary-row">${tools.summaries ? `<button type="button" class="summarize" data-url="${esc(m.url)}" hidden>Summarize</button>` : ''}${tools.listen ? `<button type="button" class="listen" data-url="${esc(m.url)}" data-title="${esc(m.title)}" data-host="${esc(m.host)}" hidden>${listenLabel}</button>` : ''}<p class="summary" hidden aria-live="polite"></p></div>`
}

/** A row that already has "Listen here" for its song or show gets "Read aloud", so the two do not read the same. */
const mediaActions = (m: Media, tools: RowTools) => rowActions(m, tools, m.player && (m.player.kind !== 'embed' || m.player.shape === 'audio') ? 'Read aloud' : 'Listen')

/** "★ 4.6 (1,234)", or nothing. */
function stars(m: Media): string {
  if (m.rating === undefined) return ''
  return `★ ${m.rating.toFixed(1)}${m.reviews ? ` (${m.reviews.toLocaleString('en-US')})` : ''}`
}

/** The small line under a title: where it is from and the facts that tell results apart. */
function metaLine(m: Media): string {
  return esc([m.host, m.channel, m.author, m.address, m.date, m.extra, stars(m)].filter(Boolean).join(' · '))
}

/**
 * Play / Listen / Read here: a button that app.js turns into the player, in place, only when pressed. Hidden
 * without script. It says who the player comes from, since that site sees the visitor once it loads.
 */
export function playButton(p: Player | undefined | null): string {
  if (!p) return ''
  const label = p.kind === 'episodes' ? 'Play episodes' : p.kind === 'audio' || p.shape === 'audio' ? 'Listen here' : p.shape === 'book' ? 'Read here' : 'Play here'
  const data =
    p.kind === 'embed'
      ? `data-kind="embed" data-shape="${p.shape}" data-src="${esc(p.src)}"`
      : p.kind === 'audio'
        ? `data-kind="audio" data-src="/audio?u=${esc(encodeURIComponent(p.src))}"`
        : `data-kind="episodes" data-show="${esc(p.show)}"`
  const note = p.kind === 'embed' ? `from ${esc(p.host)}, which sees your IP once it loads` : 'streamed through pit.world'
  return `<div class="play-row" hidden><button type="button" class="play" ${data}>${label}</button> <small class="play-note">${note}</small></div>`
}

function mediaList(vertical: Exclude<Vertical, 'web'>, hits: Media[], view?: VoteView, tools: RowTools = {}): string {
  const vote = (m: Media) => voteBox('result', m.url, view, m.title)
  if (vertical === 'images') {
    return `<ul class="images">${hits
      .map((m) => `<li><a href="${esc(m.url)}" rel="noreferrer noopener" title="${esc(m.title)}">${thumb(m, tools)}<span>${esc(m.host)}</span></a>${mediaActions(m, tools)}${vote(m)}</li>`)
      .join('')}</ul>`
  }
  if (vertical === 'social') {
    return `<ol class="hits">${hits
      .map(
        (m) => `<li>
      ${sideThumb(m, tools, 'noreferrer noopener nofollow')}<a class="title" href="${esc(m.url)}" rel="noreferrer noopener nofollow">${esc(m.title)}</a>
      <div class="url">${metaLine(m)}</div>
      ${m.description ? `<p>${esc(m.description)}</p>` : ''}
      <div class="url"><a href="${esc(m.url)}" rel="noreferrer noopener nofollow">Reply on ${esc(m.host)}</a></div>
      ${mediaActions(m, tools)}
      ${vote(m)}
    </li>`,
      )
      .join('')}</ol>`
  }
  if (vertical === 'groups') {
    // Same rows as the other word tabs (blogs, podcasts): name, what it is about, how busy, a link to read.
    return `<p class="muted">Our own newsgroups, one hierarchy per Moshpit name: plain text, real threads, newest activity first. Reading needs no account; posting and replying take one CoinPay sign-in that works in every group.</p>
<ol class="hits">${hits
      .map((m) => {
        const act = groupAction(m)
        return `<li>
      <a class="title" href="${esc(m.url)}">${esc(m.title)}</a>
      <div class="url">${metaLine(m)}</div>
      ${m.description ? `<p>${esc(m.description)}</p>` : ''}
      <div class="url"><a href="${esc(m.url)}">Read</a>${act ? ` · <a href="${esc(act.href)}">${esc(act.label)}</a>` : ''}</div>
      ${mediaActions(m, tools)}
      ${vote(m)}
    </li>`
      })
      .join('')}</ol>`
  }
  if (vertical === 'games') {
    return `<p class="muted">Our games on pit.world, the ones your search matches first. <a href="/games">All games</a></p>
<ol class="hits">${hits
      .map(
        (m) => `<li>
      <a class="title" href="${esc(m.url)}">${esc(m.title)}</a>
      <div class="url">${esc(m.host)}${m.extra ? `<span class="src">${esc(m.extra)}</span>` : ''}</div>
      ${m.description ? `<p>${esc(m.description)}</p>` : ''}
      <div class="url"><a href="${esc(m.url)}">Play</a></div>
      ${mediaActions(m, tools)}
      ${vote(m)}
    </li>`,
      )
      .join('')}</ol>
${gamesSubscribeForm()}`
  }
  if (vertical === 'mcps') {
    return `<p class="muted">Each answered MCP's handshake when pitbot asked. Not reviewed: the words below are the operators' own, so read a server before you connect an agent to it. <a href="/mcps">All servers</a></p>
<ol class="hits">${hits
      .map(
        (m) => `<li>
      ${sideThumb(m, tools, 'noreferrer noopener nofollow')}<a class="title" href="${esc(m.url)}" rel="noreferrer noopener nofollow">${esc(m.title)}</a>
      <div class="url"><code>${esc(m.endpoint ?? '')}</code></div>
      ${m.description ? `<p>${esc(m.description)}</p>` : ''}
      <div class="url">${esc(m.extra ?? '')}</div>
      <pre><code>${esc(mcpAddLine(m.title, m.endpoint ?? ''))}</code></pre>
      ${mediaActions(m, tools)}
      ${vote(m)}
    </li>`,
      )
      .join('')}</ol>`
  }
  if (vertical === 'shopping') {
    return `<ul class="shop">${hits
      .map(
        (m) => `<li><a href="${esc(m.url)}" rel="noreferrer noopener">${thumb(m, tools)}<b>${esc(m.title)}</b>${m.price ? `<span class="price">${esc(m.price)}</span>` : ''}<small>${esc([m.host, stars(m)].filter(Boolean).join(' · '))}</small></a>${mediaActions(m, tools)}${vote(m)}</li>`,
      )
      .join('')}</ul>`
  }
  if (vertical === 'books') {
    return `<ol class="books">${hits
      .map(
        (m) => `<li><a href="${esc(m.url)}" rel="noreferrer noopener">${thumb(m, tools)}</a>
    <div><a class="title" href="${esc(m.url)}" rel="noreferrer noopener">${esc(m.title)}</a>
    <div class="url">${esc([m.author, m.date, m.extra].filter(Boolean).join(' · '))}</div>${m.player ? `<div class="url">Public domain: free to read</div>` : ''}${playButton(m.player)}${mediaActions(m, tools)}${vote(m)}</div></li>`,
      )
      .join('')}</ol>`
  }
  if (vertical !== 'videos' && vertical !== 'live' && vertical !== 'news') {
    // Music, podcasts, blogs, places, scholar: mostly words, with a small picture beside them.
    return `<ol class="hits">${hits
      .map(
        (m) => `<li>
      ${sideThumb(m, tools)}<a class="title" href="${esc(m.url)}" rel="noreferrer noopener">${esc(m.title)}</a>
      <div class="url">${metaLine(m)}</div>
      ${m.description ? `<p>${esc(m.description)}</p>` : ''}
      ${mediaActions(m, tools)}
      ${playButton(m.player)}
      ${vote(m)}
    </li>`,
      )
      .join('')}</ol>`
  }
  return `<ol class="videos">${hits
    .map(
      (m) => `<li><a href="${esc(m.url)}" rel="noreferrer noopener">${thumb(m, tools)}${m.duration ? `<span class="dur">${esc(m.duration)}</span>` : ''}</a>
    <div><a class="title" href="${esc(m.url)}" rel="noreferrer noopener">${esc(m.title)}</a>
    <div class="url">${esc([m.host, m.channel, m.date].filter(Boolean).join(' · '))}</div>
    ${m.description ? `<p>${esc(m.description)}</p>` : ''}${mediaActions(m, tools)}${playButton(m.player)}${vote(m)}</div></li>`,
    )
    .join('')}</ol>`
}

/** Blogs: the blogs that write about the search, on rssamplifier.com, above their posts. */
function blogSites(sites: Media[] | undefined, view?: VoteView): string {
  if (!sites?.length) return ''
  return `<section class="promo" aria-label="Blogs on RSS Amplifier">
  <p class="kicker">Blogs on RSS Amplifier</p>
  <ul>${sites
    .map(
      (s) => `<li>
    <a href="${esc(s.url)}" rel="noreferrer noopener"><span class="from">rssamplifier</span><b>${esc(s.title)}</b>${s.description ? `<small class="clamp">${esc(s.description)}</small>` : ''}</a>
    ${voteBox('blog', s.url, view, s.title)}
  </li>`,
    )
    .join('')}</ul>
</section>`
}

/** Says who answered, and that they never saw the visitor. */
function viaLine(label: string, result: MediaResult): string {
  const from = `${label} from ${MEDIA_SOURCES[result.provider]}, fetched by pit.world`
  switch (result.provider) {
    case 'serper':
      return `${from}. Thumbnails are loaded through pit.world too, so Google and YouTube never see your IP address, browser or cookies.`
    case 'openlibrary':
      return `${from}. Covers are loaded through pit.world too, so Open Library never sees your IP address, browser or cookies.`
    default:
      return `${from}, so the directory sees our server and the words, never your IP address, browser or cookies.`
  }
}

export function mediaPage(options: { query: string; vertical: Exclude<Vertical, 'web'>; result: MediaResult | null; promos: Promo[]; error: string | null; featured?: RingSite[]; backfill?: RingSite; votes?: VoteView; speech?: boolean; tools?: RowTools; lang?: string; pinned?: string }): string {
  const { query, vertical, result, promos, error, votes: view } = options
  const lang = options.lang ?? DEFAULT_LANGUAGE
  const hits = result?.hits ?? []
  const label = VERTICALS.find((v) => v.id === vertical)!.label
  const body = `<header class="bar">
  <a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>
  ${searchForm(query, false, vertical, options.pinned)}
</header>
${tabs(query, vertical, options.pinned)}
<main class="results ${vertical}" data-q="${esc(query)}"${options.speech ? ' data-speech="1"' : ''}>
  ${featuredBox(options.featured, view)}
  ${promoStrip(promos, vertical, view)}
  ${error ? `<p class="notice">${esc(error)}</p>` : ''}
  ${blogSites(result?.sites, view)}
  ${hits.length ? sponsoredTop(vertical, view) : ''}
  ${hits.length ? mediaList(vertical, hits, view, options.tools) : ''}
  ${hits.length ? adUnit(vertical, view) : ''}
  ${featuredBox(options.backfill ? [options.backfill] : undefined, view)}
  ${!error && hits.length === 0 ? `<p class="notice">No ${label.toLowerCase()} found. Try other words.</p>` : ''}
  ${languageNote(query, vertical, lang, result)}
  ${result ? `<p class="via">${viaLine(label, result)}</p>` : ''}
</main>`
  return layout({ title: `${query} · ${label} · pit.world`, description: `Private ${label.toLowerCase()} results for ${query}`, path: '/search', body, bodyClass: 'serp', noindex: true, track: false })
}

/** A result's Share link: the signed hop to its own pit.world page (src/shares.ts). */
function shareLink(href: string, title: string): string {
  return `<a class="share" href="${esc(href)}" rel="nofollow" title="A page for this result: share it, vote on it" aria-label="Share ${esc(title)}">Share</a>`
}

/** Web results before the one ad line: in the content, never at the top, never by the footer. */
const AD_AFTER = 3

function hitItem(h: SearchResult['hits'][number], tools: RowTools = {}, view?: VoteView, share?: (h: SearchResult['hits'][number]) => string): string {
  return `<li${h.featured ? ' class="featured-hit"' : ''}>
      ${sideThumb(h, tools)}<a class="title" href="${esc(h.url)}" rel="noreferrer noopener">${esc(h.title)}</a>
      <div class="url">${esc(h.host)}${h.featured ? '<span class="src featured" title="A W3BS network site, featured on pit.world. Not an ad.">Featured</span>' : ''}${(h.sources ?? []).map((src) => `<span class="src">${esc(LABELS[src] ?? src)}</span>`).join('')}</div>
      ${h.description ? `<p>${esc(h.description)}</p>` : ''}
      ${rowActions(h, tools)}
      ${playButton(embedFor(h.url))}
      <div class="hit-actions">${voteBox('result', h.url, view, h.title)}${share ? shareLink(share(h), h.title) : ''}</div>
    </li>`
}

export function resultsPage(options: { query: string; lang?: string; pinned?: string; result: (SearchResult & { hidden?: number; allLanguages?: boolean }) | null; resolution: Resolution | null; error: string | null; card?: string; featured?: RingSite[]; backfill?: RingSite; summaries?: boolean; listen?: boolean; pageImage?: (url: string) => string; votes?: VoteView; share?: (h: SearchResult['hits'][number]) => string }): string {
  const { query, result, resolution, error, votes: view } = options
  const item = (h: SearchResult['hits'][number]) => hitItem(h, { ...(options.summaries ? { summaries: true } : {}), ...(options.listen ? { listen: true } : {}), ...(options.pageImage ? { pageImage: options.pageImage } : {}) }, view, options.share)
  const hits = result?.hits ?? []
  const domain = !resolution?.registered && /^[a-z0-9.-]+\.[a-z]{2,}$/i.test(query) ? query.toLowerCase() : null
  const body = `<header class="bar">
  <a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>
  ${searchForm(query, false, 'web', options.pinned)}
</header>
${tabs(query, 'web', options.pinned)}
<main class="results" data-q="${esc(query)}"${options.listen ? ' data-speech="1"' : ''}>
  ${resolution?.registered ? moshpitCard(resolution) : ''}
  ${featuredBox(options.featured, view)}
  ${options.card ?? ''}
  ${domain ? `<p class="go">Go straight to <a href="https://${esc(domain)}/" rel="noreferrer noopener">${esc(domain)}</a>${options.card ? '' : ` · <a href="/b/${encodeURIComponent(domain)}">business listing</a>`}</p>` : ''}
  ${error ? `<p class="notice">${esc(error)}</p>` : ''}
  ${hits.length ? sponsoredTop('web', view) : ''}
  <ol class="hits">
    ${hits.slice(0, AD_AFTER).map(item).join('')}
  </ol>
  ${hits.length ? adUnit('web', view) : ''}
  ${hits.length > AD_AFTER ? `<ol class="hits" start="${AD_AFTER + 1}">${hits.slice(AD_AFTER).map(item).join('')}</ol>` : ''}
  ${featuredBox(options.backfill ? [options.backfill] : undefined, view)}
  ${!error && hits.length === 0 ? '<p class="notice">Nothing found. Try other words, or a bang like <code>!ddg</code>.</p>' : ''}
  <p class="elsewhere">Try this search on <a href="/search?q=${encodeURIComponent(`${query} !ddg`)}">DuckDuckGo</a>, <a href="/search?q=${encodeURIComponent(`${query} !b`)}">Brave</a> or <a href="/search?q=${encodeURIComponent(`${query} !g`)}">Google</a>, without a referrer.</p>
  ${result?.provider ? `<p class="via">Results from the ${listFormat.format(result.provider.split('+').map((p) => LABELS[p as Provider] ?? p))} ${result.provider.includes('+') ? 'indexes' : 'index'}, fetched by pit.world and merged. Your IP address, browser and cookies were not sent.</p>` : ''}
</main>`
  return layout({ title: `${query} · pit.world`, description: `Private search results for ${query}`, path: '/search', body, bodyClass: 'serp', noindex: true, track: false })
}

/** A shared result's own page: what it is, its ▲ ▼ (votes here nudge it on every search), and a link to pass on. */
export function sharedResultPage(r: SharedResult, view?: VoteView, listing?: string | null): string {
  const here = `https://pit.world${resultPath(r.slug)}`
  return layout({
    title: `${r.title} · pit.world`,
    description: r.description || `${r.title}, on ${r.host}: a result shared from pit.world.`,
    path: resultPath(r.slug),
    bodyClass: 'doc shared-result',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<p class="kicker">A shared result</p>
<h1><a href="${esc(r.url)}" rel="noreferrer noopener">${esc(r.title)}</a></h1>
<p class="url">${esc(r.host)} · <a href="${esc(r.url)}" rel="noreferrer noopener">${esc(r.url)}</a></p>
${r.description ? `<p class="lede">${esc(r.description)}</p>` : ''}
<div class="shared-vote"><p>Useful? Your vote here moves this result up or down on every pit.world search it turns up in.</p>${voteBox('result', r.url, view, r.title)}</div>
<h2 id="share">Share it</h2>
<div class="share-copy"><input type="text" readonly value="${esc(here)}" aria-label="Link to this page"><button type="button" class="copy" data-copy="${esc(here)}" hidden>Copy link</button></div>
<h2 id="more">More</h2>
<ul>
${r.indexed ? `<li><a href="${esc(nichedbRecord(r.url))}" rel="noopener">Its open record on nichedb.dev</a>: what pitbot read on this page</li>` : ''}
<li><a href="/search?q=${encodeURIComponent(`site:${r.host}`)}">More from ${esc(r.host)}</a></li>
${listing ? `<li><a href="/b/${encodeURIComponent(listing)}">${esc(listing)} in the pit.world directory</a></li>` : ''}
<li><a href="/about#votes">How votes work</a> · <a href="/privacy#votes">What a vote keeps</a></li>
</ul>
</main>`,
  })
}

/** The official explanation behind the home page's "ICANN doesn't scale for the agentic web": why pit.world exists. */
export function whyPage(): string {
  return layout({
    title: "Why we built pit.world: ICANN doesn't scale for the agentic web",
    description: "The official explanation: why the ICANN namespace can't keep up with software that names things on its own, what the Moshpit network does instead, and why its front door is a search engine that doesn't watch you.",
    path: '/why',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<p class="kicker">Why pit.world exists</p>
<h1>ICANN doesn't scale for the agentic web.</h1>
<p class="lede">The way the internet hands out names was built for people and companies buying a few domains each, by hand, renewed once a year. Software is starting to build, ship and run things on its own, and it needs names faster and cheaper than that system was ever meant to give out. So we built a namespace beside the old one, and a search engine that covers both. This page is the reasoning.</p>
${adUnit()}

<h2 id="permission">The old namespace is a permission slip</h2>
<ul>
<li><b>Endings are rationed.</b> A new top-level ending like <code>.shop</code> goes through an ICANN application round. The fee alone is six figures, rounds open about once a decade, and the answer takes years. Nobody gets <code>.hacker</code> because they want it.</li>
<li><b>Names are rented, not owned.</b> Every name under those endings goes through a registrar, a yearly renewal and a card on file. Miss a renewal and your address belongs to whoever grabs it next.</li>
<li><b>One list, one gatekeeper.</b> The root of the namespace changes on one organization's schedule. Everyone else waits.</li>
</ul>
<p>None of that is a flaw in DNS the protocol. DNS is fine; we use it. The problem is the permission model sitting on top of it.</p>

<h2 id="agents">Agents need names on demand</h2>
<p>An AI agent that spins up a service needs an address for it now: not after a checkout, a registrar account and a renewal reminder. Multiply that by every agent spinning up services every day, each one needing a stable name that other machines can find and trust, and a system where every name is a purchase a human approves stops working. That is what "doesn't scale" means here.</p>

<h2 id="moshpit">What the Moshpit network does instead</h2>
<ul>
<li><b>Anyone can claim an ending.</b> <code>.hacker</code>, <code>.eggs</code>, <code>.pit</code>: pick one nobody has and it is yours, along with every name under it. The owner mints names instantly and points them anywhere.</li>
<li><b>The registry is open and append-only.</b> Every ending claimed and every name minted goes into a log that is only ever added to, so anyone can audit who holds what.</li>
<li><b>Real HTTPS.</b> The registry signs certificates, so <code>https://chovy.hacker</code> is a working site for everyone on the network.</li>
<li><b>Plain DNS underneath.</b> Your device sends one suffix to the Moshpit resolver and keeps its own for everything else. Nothing exotic, nothing that takes over your network. <a href="/connect">Connect any device →</a></li>
</ul>

<h2 id="beside">Beside the old internet, not on top of it</h2>
<p>Moshpit refuses to sell a real ICANN ending, so a Moshpit name never collides with one. And the old web wins by default: if a name already works on the regular internet, nothing on our side redirects it, because a resolver that quietly rerouted a working domain would be indistinguishable from a hijack. We launch new things on Moshpit and announce them on the old web. Both keep working.</p>

<h2 id="search">Why the front door is a search engine</h2>
<p>A new namespace is useless if nobody can find what is on it. pit.world searches both worlds from one box: the regular web, and Moshpit names resolved through the registry next to your results. You don't even need Moshpit DNS to visit: every live name also opens through our relay at <code>&lt;name&gt;.pit.world</code>.</p>

<h2 id="private">Why it doesn't watch you</h2>
<p>Same reason we built it at all. Search on the old web pays for itself by watching you. pit.world keeps <b>no logs</b> of what you search, sets <b>no cookies</b> to search, builds <b>no profile</b> to sell, and needs <b>no JavaScript</b>. We charge a cover at the door instead, a few dollars a month for businesses and builders who want in, so you are never the product. Charging money is the privacy feature. <a href="/privacy">What pit.world keeps, exactly →</a></p>

<h2 id="next">Get in</h2>
<ul>
<li><a href="/">Search with pit.world</a>, and <a href="/about#default">make it your default</a>.</li>
<li><a href="/connect">Connect to the Moshpit network</a>, on any device.</li>
<li><a href="${LINKS.claim}">Claim an ending</a> on the registry.</li>
<li><a href="${LINKS.source}">Read the source</a>. All of it is open.</li>
</ul>
</main>`,
  })
}

/** Settings live in this browser: no cookie, no account. Saving needs script; `&lang=` on a search works without it. */
export function settingsPage(browser = DEFAULT_LANGUAGE): string {
  return layout({
    title: 'Settings · pit.world',
    description: 'Choose the language of your pit.world results.',
    path: '/settings',
    noindex: true,
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose settings">
<h1>Settings</h1>
<h2><label for="language">Language of results</label></h2>
<select id="language" name="language">
<option value="${BROWSER_DEFAULT}" selected>Same as my browser (${esc(languageOf(browser)?.label ?? 'English')})</option>
${LANGUAGES.map((l) => `<option value="${l.code}"${l.code === 'ar' ? ' dir="rtl"' : ''}>${esc(l.label)}</option>`).join('\n')}
<option value="${ALL_LANGUAGES}">All languages</option>
</select>
<span class="saved" role="status" hidden>Saved</span>
<p class="muted">Results follow your browser's language until you pick one here. Your pick is kept in this browser only: no cookie, no account, nothing on our side. pit.world's own pages stay in English. Without JavaScript, add <code>&amp;lang=fr</code> to a search.</p>
<p class="muted">Web, News, Blogs, Podcasts, Videos, Live and Social results are read for their language. Books and Scholar ask their source. Images, Shopping, Places and MCPs are not filtered.</p>
</main>`,
  })
}

export function privacyPage(): string {
  return layout({
    title: 'Privacy · pit.world',
    description: 'What pit.world keeps about you: nothing that is yours.',
    path: '/privacy',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>Privacy, plainly</h1>
<p>pit.world is built so that there is nothing to hand over. Not a policy promise: the system has nowhere to put it.</p>
<h2>What we never keep</h2>
<ul>
<li><b>Your searches.</b> The web server does not write access logs for pit.world, and the application logs no queries. The one exception is a search you vote on, below.</li>
<li><b>Your IP address.</b> It is not stored anywhere. Rate limiting uses a keyed hash of it, held in memory, under a random key that is thrown away every hour, so the counters cannot be turned back into addresses or linked across hours.</li>
<li id="share"><b>Shared results.</b> Share under a result keeps that one result (its address, title and snippet, and the day it was first shared) so it has a public page of its own to pass on and vote on, listed in our sitemap for search engines. Nothing is kept until you click Share, and never the search it came from or who clicked.</li>
<li id="votes"><b>Votes, and forms you send.</b> Anonymous ▲ ▼ votes are tied to a salted, hashed fingerprint of your device (things like your screen size, graphics card, installed fonts, timezone and languages, hashed together with a secret key), used only to stop one device voting many times or flooding our forms. We never store the fingerprint itself, only that hash, and it is not linked to anything you search. A vote on a result also keeps a keyed hash of the search it was cast on, so the vote can nudge that search's order; the words themselves are not stored with a vote cast signed out. The words of a search you vote on, signed in or out, are also added to a daily count of that phrase, which is how <a href="/api/voted-searches">voted searches</a> and trending topics are worked out. That count holds the phrase, the day and a number, and nothing that links it to you, your device or your account. Phrases that look like an email address, a link or a long number are skipped, a phrase is published only after three separate votes, and counts are deleted after 90 days. A search you do not vote on is not kept. A vote cast while signed in also records your account and the words you searched, so your vote history can show them and the vote can earn points; Undo deletes both. Votes cast signed out are not linked to any account. Sign-ups, listing claims, quote requests, submissions and free result summaries sent with JavaScript on are limited by the same hash, held in memory and gone on restart; without JavaScript they are limited by address as above.</li>
<li><b>Cookies, to search.</b> Searching sets none and reads none. The only cookie pit.world ever sets is the sign-in one, and only after you press Sign in (below).</li>
<li><b>Your searches, to anyone else.</b> Search results pages load nothing from a third party.</li>
</ul>
<h2 id="analytics">Analytics and ads, outside search</h2>
<p>pit.world's other pages (this one, the home page, the docs) load <a href="https://crawlproof.com">crawlproof</a>'s page-view counter and show a crawlproof ad in a sandboxed frame. The counter reports the page address and keeps a random visitor id in your browser's local storage (not a cookie); it never runs on search results, so it never sees a query. Search results show crawlproof ads from our own ad network: a few sponsored listings at the top, marked Sponsored, and one line after the third result. Each is its own sandboxed frame and is told only that it is on pit.world, never what you searched for. Boxes marked "Featured on pit.world", and results with a Featured badge (sites on the W3BS network, listed at w3bs.org/net), are our own network, not ads, and nobody pays for them. Fonts and every other script still come from pit.world.</p>
<h2>What happens to a search</h2>
<ol>
<li>Your browser sends the words to pit.world over HTTPS.</li>
<li>pit.world asks several indexes at once (Google through Serper, Bing through DataForSEO, Brave, Tavily, Ceramic, Exa, Linkup, our own SearXNG, which asks Bing, Brave, Mojeek, Startpage and Yahoo, and <a href="/bot">our own index</a>, kept at nichedb.dev), takes the top results from each and merges them. Perplexity is asked only when all of those fail. The providers receive the words from our server: not your IP, browser, cookies or referrer.</li>
<li>The tabs above the results work the same way. Shopping reads the open <a href="https://nichedb.dev/products">product graph</a> first (what shops state on their own product pages, read by <a href="/bot">our crawler</a> and joined across shops by barcode or part number), then the rest of our own index. Images, Videos, Live, Music, News, Places and Scholar ask Google through Serper. When Google does not answer, Music asks the <a href="https://performance-partners.apple.com/search-api">iTunes Search API</a>, Places asks <a href="https://nominatim.openstreetmap.org/">OpenStreetMap's Nominatim</a> (© OpenStreetMap contributors), News asks our own <a href="https://rssamplifier.com/">rssamplifier.com</a> and the <a href="https://www.gdeltproject.org/">GDELT Project</a>, Images asks <a href="https://commons.wikimedia.org/">Wikimedia Commons</a>, Videos and Live ask PeerTube's <a href="https://sepiasearch.org/">Sepia Search</a> (Videos also the <a href="https://archive.org/">Internet Archive</a>), and Scholar asks <a href="https://openalex.org/">OpenAlex</a>; Books asks <a href="https://openlibrary.org/">Open Library</a>; Podcasts asks our own <a href="https://p0dcasters.com/">p0dcasters.com</a>; Blogs asks our own <a href="https://rssamplifier.com/">rssamplifier.com</a>. Pictures and book covers are fetched by pit.world and handed to you, so none of them sees your IP address either.</li>
<li>Type <code>isbn:9780140328721</code> or <code>vin:1HGCM82633A004352</code> to look one up: a book or vehicle card from <a href="https://nichedb.dev">NicheDB</a> above the usual results. pit.world asks NicheDB for you.</li>
<li>The Social tab reads any network pitbot can recognise: Bluesky, Hacker News, fediverse servers, AT Protocol servers and tsbb boards, plus forum threads in our own index. pit.world asks them, so they see our address and not yours. Your search words do reach those networks. Reply links open the post on its own network, and we post nothing.</li>
<li>To avoid paying twice for a popular search, identical searches are answered from memory for up to ten minutes. That cache holds the words and the results, nothing about who asked, never touches disk, and empties on restart.</li>
<li>Result links go straight to the site, with no redirect through us and <code>no-referrer</code>, so the site does not learn what you searched for.</li>
<li><b>Summarize</b> under a result asks <a href="https://c0mpute.com/">c0mpute</a>, a peer network of inference nodes, for two or three sentences about that page. pit.world reads the page itself first, through <a href="https://tronbrowser.dev/">TronBrowser</a>'s page reader (the same one c0mpute's chat uses for web search), which is sent the page address only. The node is then sent the page's text and address only: never your search words, your IP address or your account. Summaries are kept by page address so the next person gets the same one instantly. Without an account you get a few an hour; signed in, more; with the <a href="/pass">$1 weekly pass</a>, up to 1,000 a week. The pass keeps only a count of summaries per account and time, never which pages.</li>
<li id="language"><b>Language.</b> Results follow the language your browser asks for with every request, used for that search and not kept. If you pick one in <a href="/settings">Settings</a>, it stays in your browser (local storage, not a cookie) and travels with each search as <code>lang=</code>. pit.world keeps no record of either.</li>
<li id="pictures"><b>Pictures beside results.</b> When a result comes without a picture, pit.world reads the top of that page itself for the picture it names for link previews, keeps only the address of that picture for a day, and loads it through its own proxy. The site sees our server, never your IP address, your browser or your search.</li>
<li id="players"><b>Play here, Listen here, Read here</b> under a video, song, podcast or book plays it on the results page. Nothing loads until you press the button. Videos, Spotify, SoundCloud and Internet Archive books then load in the site's own player (YouTube through youtube-nocookie.com, Vimeo with do-not-track), and that site sees your IP address and pit.world as the page you came from, never your search. Song previews and podcast episodes are streamed through pit.world, so the publisher sees our server, not you.</li>
<li id="speech"><b>Listen and Transcript</b> are written by <a href="https://c0mpute.com/">c0mpute</a>'s speech workers. Listen sends a page's text (its summary, or the start of the page pit.world read) to be read aloud; Transcript sends a podcast episode's audio, which pit.world fetches itself, to be written down. Neither is sent your search or who you are. Both are kept by page or episode address only, so the next person to ask gets them instantly; nothing records who asked. The pass counts uses per account and time, the same way it counts summaries.</li>
</ol>
<h2>Moshpit names</h2>
<p>When a search looks like a name (<code>chovy.hacker</code>), pit.world also asks the public Moshpit registry whether it exists. That lookup is the name only, from our server.</p>
<h2>Bangs</h2>
<p><code>!gh hqtui</code> sends you to GitHub's own search. From that moment you are on their site, under their privacy policy; pit.world only redirects you there without a referrer.</p>
<h2 id="newsletter">The newsletter, only if you ask</h2>
<p>The newsletter is the one thing pit.world keeps, and only after you ask twice. When you sign up, pit.world stores your address beside a fingerprint of a one-time link and emails you that link. Nothing else about you: no IP address, no browser, no referrer. Click it and your address joins the list; don't, and both are deleted within 48 hours. Issues are sent by our newsletter tool through our email provider, and every one has a one-click unsubscribe that takes you off for good.</p>
<h2 id="listings">Business listings: what we count</h2>
<p>For businesses pit.world is featuring in a promotion (like a local roundup), pit.world counts visits to their listing page, clicks on the link to their website, taps on their phone number and quote requests, so it can tell each business honestly what the listing did for them. Search is never counted. A visit is stored as a type, a time, the listing, which of our posts linked you there (if one did) and the site you came from (its name only, never the full address). To count distinct visitors in a day, pit.world keeps a hash of your IP address and browser under a random key that is deleted when that day ends: nothing that can be turned back into an address, and nothing that links two days. No cookie is set, and nothing from a third party is loaded. The phone-tap count comes from a few lines of pit.world's own script on the listing page.</p>
<h2 id="accounts">Your account, only if you sign in</h2>
<p>Business owners may buy featured placement for $19 per month. We keep the invoice email, listing domain, renewal preference, provider invoice identifiers and paid-through date for billing. CoinPay processes the payments through pay.agent. Paid listings are labeled; these billing records are not used to track searches.</p>
<p>The <a href="/build">build page</a> is running an A/B test of two versions of itself. To show you the same version each time, it sets one cookie, <code>pit_build_ab</code>, for the <code>/build</code> pages only: a random id, kept 180 days. pit.world records which version you saw and whether you sent an idea or asked for an invoice, against that random id and the time. Not your idea, email, address or browser: the idea and email go only to the invoice and the builder, as the page says. Search never sees the cookie.</p>
<p>One pit.world account signs you in on every <code>social.&lt;name&gt;.pit.world</code> feed and <code>bbs.&lt;name&gt;.pit.world</code> board, so you never make an account per site. You sign in with CoinPay (OAuth 2.1). We keep your CoinPay id, the name and email CoinPay gives us, a session cookie for <code>pit.world</code> only, and the list of pit.world sites you signed in to, which you can see and clear on <a href="/account">your account page</a>. A site gets your CoinPay id and name, nothing else. Search never reads the cookie. Delete the account from the same page and it is gone; what you posted on a board or feed stays there until you delete it on that site.</p>
<h2>Source</h2>
<p>The code that does all of this is public: <a href="https://github.com/moshcoder/pit.world">github.com/moshcoder/pit.world</a>.</p>
</main>`,
  })
}

/** pitbot's live status: is the crawler running, what is waiting, how fast it goes, what it just read. */
export function statusPage(st: CrawlStatus): string {
  const label: Record<string, string> = { healthy: 'Healthy', idle: 'Idle', degraded: 'Degraded', stalled: 'Stalled', offline: 'Offline' }
  const stat = (name: string, value: string, note: string) => `<div class="stat"><span class="stat-label">${esc(name)}</span><b>${esc(value)}</b><small>${esc(note)}</small></div>`
  // A fresh index is megabytes and a full one is tens of gigabytes, and "0.0 GB" reads as
  // broken rather than as small, so each gets its own unit.
  const gbytes = (bytes: number) =>
    bytes < 1024 ** 2 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : bytes < 1024 ** 3 ? `${Math.round(bytes / 1024 ** 2)} MB` : `${(bytes / 1024 ** 3).toFixed(bytes < 10 * 1024 ** 3 ? 1 : 0)} GB`
  const ago = (iso: string) => {
    const s = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 1000))
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`
  }
  const eta = (hours: number | null) => (hours === null ? '' : hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : hours < 48 ? `${hours} h` : `${Math.round(hours / 24)} days`)
  const max = Math.max(1, ...st.hourly.map((x) => x.pages + x.failed))
  const bars = st.hourly
    .map((x, i) => {
      const ok = Math.round((x.pages / max) * 60)
      const bad = Math.round((x.failed / max) * 60)
      return `<g><title>${esc(new Date(x.at).toISOString().slice(11, 16))} UTC: ${fmt(x.pages)} read, ${fmt(x.failed)} failed</title><rect class="bar-ok" x="${i * 10}" y="${64 - ok}" width="8" height="${ok}"/><rect class="bar-bad" x="${i * 10}" y="${64 - ok - bad}" width="8" height="${bad}"/></g>`
    })
    .join('')
  const chart = st.hourly.length
    ? `<figure class="crawl-chart"><svg viewBox="0 0 ${st.hourly.length * 10} 66" preserveAspectRatio="none" role="img" aria-label="Pages read per hour, last 24 hours">${bars}</svg><figcaption>Pages read per hour, last 24 hours (UTC). Failures stacked on top.</figcaption></figure>`
    : ''
  const jobs = st.jobs.length
    ? `<table class="crawl-jobs"><thead><tr><th>Job</th><th>State</th><th>Waiting</th><th>Last hour</th><th>Errors (1h)</th><th>Clears in</th></tr></thead><tbody>${st.jobs
        .map(
          (j) =>
            `<tr><td><b>${esc(j.label)}</b><br><small>${esc(j.what)}${j.note ? `<br>${esc(j.note)}` : ''}</small></td><td><span class="state state-${j.state}">${esc(j.state)}</span></td><td>${fmt(j.backlog)}</td><td>${fmt(j.ratePerHour)}</td><td>${fmt(j.errorsLastHour)}</td><td>${esc(eta(j.clearsInHours))}</td></tr>`,
        )
        .join('')}</tbody></table>`
    : ''
  const log = st.log.length
    ? `<ol class="crawl-log">${st.log
        .map((e) => {
          const what = e.url
            ? `<a href="${esc(e.url)}" rel="noopener noreferrer nofollow">${esc(e.title || e.url)}</a>`
            : esc(e.site ?? '')
          const record = e.url && (e.kind === 'page' || e.kind === 'render') ? ` <a class="rec" href="https://nichedb.dev/c/sites/${esc(e.url.replace(/^https?:\/\//, ''))}" rel="noopener">record</a>` : ''
          return `<li class="ev-${esc(e.kind)}"><time datetime="${esc(e.at)}">${esc(e.at.slice(11, 19))}</time> <span class="kind">${esc(e.kind)}</span> ${e.url && e.site ? `<span class="site">${esc(e.site)}</span> ` : ''}${what}${record}${e.note ? ` <small>${esc(e.note)}</small>` : ''}</li>`
        })
        .join('')}</ol>`
    : '<p class="meta">Nothing logged yet.</p>'
  const set = st.settings
  return layout({
    title: 'Crawler status: pitbot',
    description: "Live status of pitbot, the crawler behind pit.world's own index: pages read in the last hour and day, what is waiting, and what it just read.",
    path: '/status',
    bodyClass: 'doc',
    head: '<meta http-equiv="refresh" content="15">',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose crawl-status">
<h1>Crawler status</h1>
<p>Live view of <a href="/bot">pitbot</a>, the crawler that builds pit.world's own index: up to ${fmt(set?.maxPages ?? 1000)} pages per site, published as open records to <a href="https://nichedb.dev/c/sites">nichedb.dev/c/sites</a> and searched next to the other engines. This page refreshes every 15 seconds; the same numbers are at <a href="/api/status">/api/status</a>.</p>
<p class="crawl-health crawl-health-${st.health}"><strong>${label[st.health]}</strong> ${esc(st.summary)}</p>
${
  st.reachable
    ? `<div class="stat-grid">
${stat('Sites', fmt(st.totals.sites), set?.maxSites && st.totals.sites >= set.maxSites ? `known: the limit, new sites not followed` : `known to the crawler${st.totals.sitesParked ? `, ${fmt(st.totals.sitesParked)} parked to start` : ''}`)}
${stat('Pages read', fmt(st.totals.pagesIndexed), `${fmt(st.totals.pagesRendered)} through a browser`)}
${stat('Read (1h)', fmt(st.lastHour.pages), `${fmt(st.lastHour.rendered)} rendered`)}
${stat('Read (24h)', fmt(st.lastDay.pages), `${fmt(st.lastDay.sitesStarted)} sites started`)}
${stat('Searchable', fmt(st.totals.searchable), 'pages in the index pit.world searches')}
${st.index ? stat('Index size', gbytes(st.index.bytes), st.index.maxBytes ? `of a ${gbytes(st.index.maxBytes)} budget; oldest pages make room` : 'no budget set') : ''}
${stat('Images', fmt(st.totals.images), 'found on those pages, by reference')}
${stat('Videos', fmt(st.totals.videos), 'embedded or linked, by reference')}
${stat('MCP servers', fmt(st.totals.mcps), 'found on the web, each proved by a live handshake')}
${stat('Published', fmt(st.totals.published), `${fmt(st.lastHour.published)} in the last hour`)}
${stat('Waiting to publish', fmt(st.totals.outbox), set?.publishing ? 'records for nichedb' : 'for the local index; nichedb publishing is off')}
${stat('Failed (24h)', fmt(st.lastDay.failed), `${fmt(st.totals.failed)} all time`)}
</div>
${chart}
<h2>Jobs</h2>
${jobs}
<h2>Live log</h2>
${log}
<p class="meta">${set ? `${fmt(set.concurrency)} pages at once per worker, ${fmt(set.hostDelayMs / 1000)} s between requests to one site, ${fmt(set.renderers)} browsers, ${fmt(set.maxDepth)} link hops, every site re-read each ${fmt(set.recrawlDays)} days${set.discover ? ', following links to new sites' : ''}. ` : ''}Generated ${esc(ago(st.generatedAt))}.</p>`
    : ''
}
</main>`,
  })
}

export type SubmitOutcome = {
  accepted: Array<{ url: string; kind: SubmitKind }>
  rejected: Array<{ url: string; error: string }>
  queued: number
  truncated: boolean
  error: string | null
}

const submitHeader = () => `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>`

/** pit.world/submit: sites, pages, feeds, sitemaps and OPML into our own index, up to a thousand at once. */
export function submitPage(options: { error?: string } = {}): string {
  return layout({
    title: 'Submit your site to pit.world',
    description: "Add sites, pages, RSS feeds, sitemaps or an OPML file to pit.world's own search index: up to a thousand at once, free.",
    path: '/submit',
    bodyClass: 'doc',
    body: `${submitHeader()}
<main class="prose submit">
<h1>Submit your site</h1>
<p>Put your site in pit.world's own index, the one <a href="/bot">pitbot</a> builds and pit.world searches next to the other engines. Free, no account. Paste one address or up to ${fmt(SUBMIT_MAX)}, one per line, of any kind:</p>
<ul class="kinds">
<li><b>Site</b> <code>example.com</code>: its home page, robots.txt and sitemaps, then up to a thousand pages.</li>
<li><b>Page</b> <code>example.com/post/42</code>: read right away.</li>
<li><b>Feed</b> RSS, Atom or JSON Feed: every item is read, and the feed is listed on <a href="https://rssamplifier.com">RSS Amplifier</a> too.</li>
<li><b>Sitemap</b> <code>example.com/sitemap.xml</code>, or a sitemap index: every page it lists.</li>
<li><b>OPML</b>: every site behind every feed in it.</li>
</ul>
${options.error ? `<p class="notice">${esc(options.error)}</p>` : ''}
<form class="submit-form" method="post" action="/submit" enctype="multipart/form-data">
<label for="submit-input">Addresses, one per line</label>
<textarea id="submit-input" name="input" rows="12" spellcheck="false" autocomplete="off" placeholder="example.com
https://example.com/feed.xml
https://example.com/sitemap.xml
https://example.com/a-page"></textarea>
<label for="submit-file">Or a file: a list (.txt, .csv), an OPML file, or a sitemap you saved</label>
<input id="submit-file" name="file" type="file" accept=".txt,.csv,.opml,.xml,text/plain,text/x-opml,application/xml">
<button type="submit">Submit to the index</button>
</form>
<p class="meta">Everything is read in the crawler's queue: the list is answered at once, the reading takes minutes to hours, and <a href="/status">the crawler's status page</a> shows it working. pitbot obeys robots.txt; to keep a site out, see <a href="/bot">pitbot</a>. Submitting does not buy a ranking. To be on top, sponsored listings are sold through <a href="https://ad.network.pit.world">ad.network</a> and marked Sponsored.</p>
<h2 id="api">From a script or an agent</h2>
<pre><code>curl -X POST https://pit.world/api/submit -H 'content-type: application/json' \
  -d '{"urls": ["example.com", "https://example.com/feed.xml"]}'
pit submit example.com https://example.com/sitemap.xml</code></pre>
<p>The MCP server (<code>pit mcp</code>) has a <code>submit_urls</code> tool. The reply follows the shared submit contract: <code>accepted</code>, <code>rejected</code> with a reason each, <code>queued</code>.</p>
</main>`,
  })
}

export function submitResultPage(o: SubmitOutcome): string {
  const counts = new Map<SubmitKind, number>()
  for (const a of o.accepted) counts.set(a.kind, (counts.get(a.kind) ?? 0) + 1)
  const summary = [...counts.entries()].map(([k, n]) => `${fmt(n)} ${KIND_LABELS[k].toLowerCase()}${n === 1 ? '' : 's'}`).join(', ')
  const rows = o.accepted
    .slice(0, 200)
    .map((a) => `<tr><td><span class="kind kind-${a.kind}">${KIND_LABELS[a.kind]}</span></td><td>${esc(a.url)}</td></tr>`)
    .join('')
  const rejected = o.rejected
    .slice(0, 200)
    .map((r) => `<li><code>${esc(r.url)}</code> <small>${esc(explainSubmitError(r.error))}</small></li>`)
    .join('')
  return layout({
    title: 'Submitted · pit.world',
    description: 'Your addresses are in the crawl queue.',
    path: '/submit',
    bodyClass: 'doc',
    noindex: true,
    body: `${submitHeader()}
<main class="prose submit">
<h1>${o.error ? 'Not submitted' : 'Submitted'}</h1>
${
  o.error
    ? `<p class="notice">${esc(o.error)}</p>`
    : `<p class="crawl-health crawl-health-healthy"><strong>${fmt(o.queued)} queued.</strong> ${esc(summary)}${o.truncated ? `. Only the first ${fmt(SUBMIT_MAX)} were taken; send the rest as another list` : ''}.</p>
<p>The crawler reads each one, works out for certain what it is (a link that turns out to be a feed is treated as a feed), and queues its pages ahead of the backlog. Watch it on <a href="/status">the status page</a>; pages become searchable as they are read.</p>`
}
${rows ? `<table class="crawl-jobs submit-list"><thead><tr><th>Looks like</th><th>Address</th></tr></thead><tbody>${rows}</tbody></table>${o.accepted.length > 200 ? `<p class="meta">and ${fmt(o.accepted.length - 200)} more.</p>` : ''}` : ''}
${rejected ? `<h2>Not taken</h2><ul class="rejected">${rejected}</ul>` : ''}
<p><a href="/submit">Submit more</a></p>
</main>`,
  })
}

const SUBMIT_ERRORS: Record<string, string> = {
  'invalid-url': 'not a web address',
  'blocked-host': 'a private or internal address, which pitbot never reads',
}
const explainSubmitError = (code: string) => SUBMIT_ERRORS[code] ?? code

/** pitbot: who reads your site for pit.world's own index, and how to say no. */
/** The line that connects one. A server's name is the operator's text, so only its safe characters reach a command. */
function mcpAddLine(name: string, endpoint: string): string {
  const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'server'
  return `claude mcp add --transport http ${slug} ${endpoint}`
}

export type FoundMcp = { mcp: string; name: string; description?: string; auth?: string; descriptor?: boolean; foundOn?: string; seenAt?: string; tools?: Array<{ name: string; description?: string | null }> }

/** The MCP servers pitbot found and proved. Everything in a row was written by whoever runs that server: it is escaped and shown as what it is. */
export function mcpsPage(o: { query: string; items: FoundMcp[]; total: number; error?: string | null }): string {
  const row = (m: FoundMcp) => {
    const tools = m.tools ?? []
    const found = m.foundOn && /^https:\/\//.test(m.foundOn) ? `<a href="${esc(m.foundOn)}" rel="noreferrer noopener nofollow">where we found it</a>` : ''
    return `<li><h2>${esc(m.name)}</h2>
<p><code>${esc(m.mcp)}</code></p>
${m.description ? `<p>${esc(m.description)}</p>` : ''}
<p class="muted">${m.auth === 'required' ? 'Needs sign-in' : `${tools.length.toLocaleString('en-US')} ${tools.length === 1 ? 'tool' : 'tools'}`}${m.descriptor ? ' · publishes its own descriptor' : ''}${found ? ` · ${found}` : ''}</p>
${tools.length ? `<details><summary>Tools</summary><ul>${tools.slice(0, 50).map((t) => `<li><code>${esc(t.name)}</code>${t.description ? ` ${esc(t.description)}` : ''}</li>`).join('')}</ul></details>` : ''}
<pre><code>${esc(mcpAddLine(m.name, m.mcp))}</code></pre></li>`
  }
  const form = `<form method="get" action="/mcps" role="search"><input type="search" name="q" value="${esc(o.query)}" placeholder="Search by name or tool" aria-label="Search MCP servers"> <button type="submit">Search</button></form>`
  return layout({
    title: o.query ? `${o.query}: MCP servers` : 'MCP servers found on the web',
    description: `MCP servers pitbot found while reading the web, each proved by a live handshake. ${o.total.toLocaleString('en-US')} so far.`,
    path: '/mcps',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>MCP servers</h1>
<p>${o.total.toLocaleString('en-US')} servers <a href="/bot">pitbot</a> found on the open web. Each one answered MCP's own handshake when we asked; we only ever list its tools and never call one. They are not reviewed: names and descriptions are the operators' own words, so read a server before you connect an agent to it. The same list is at <a href="/api/mcps">/api/mcps</a> and in <a href="https://nichedb.dev/c/mcp">nichedb's MCP collection</a>.</p>
${form}
${o.error ? `<p>${esc(o.error)}</p>` : o.items.length ? `<ol class="plain">${o.items.map(row).join('')}</ol>` : `<p>${o.query ? 'No server matches that yet.' : 'None found yet: the crawl adds them as it reads.'}</p>`}
</main>`,
  })
}

export function botPage(): string {
  return layout({
    title: 'pitbot: the pit.world crawler',
    description: 'pitbot reads up to a thousand pages per site for pit.world\'s own search index. It obeys robots.txt, noindex and nofollow, and waits between requests.',
    path: '/bot',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>pitbot, the pit.world crawler</h1>
<p>pitbot reads pages for pit.world's own search index. What it reads is published as open <a href="https://logicsrc.com/opensite">OpenSite</a> records at <a href="https://nichedb.dev/c/sites">nichedb.dev/c/sites</a>, one per page, and pit.world searches them alongside the other indexes it asks.</p>
<h2>How it behaves</h2>
<ul>
<li>It identifies itself: <code>Mozilla/5.0 (compatible; pitbot/0.1; +https://pit.world/bot)</code>.</li>
<li>It obeys <code>robots.txt</code>: a group for <code>pitbot</code> if you write one, else <code>*</code>, and <code>Crawl-delay</code> up to 30 seconds.</li>
<li>It obeys <code>&lt;meta name="robots" content="noindex"&gt;</code> and <code>nofollow</code>, and does not follow <code>rel="nofollow"</code>, <code>sponsored</code> or <code>ugc</code> links.</li>
<li>It sends one request at a time to a site, with a pause between them, and reads at most a thousand pages per site per month.</li>
<li>Pages that are an empty shell until JavaScript runs are read once more in a headless browser, so the index sees what a visitor sees.</li>
<li>It reads only public pages: no forms, no logins, no carts.</li>
</ul>
<h2>Keep it out</h2>
<pre><code>User-agent: pitbot
Disallow: /</code></pre>
<p>A page already in the index is dropped on its next read. To ask for anything else, write to <a href="mailto:riotcoder@profullstack.com">riotcoder@profullstack.com</a>.</p>
<h2 id="training">Search yes, AI training no</h2>
<p>pit.world also offers its index as a <a href="/api#corpus">training corpus</a>. Reading a page for search is not permission to train on it, so a page is left out of the corpus (and stays in search) when you say so in any of the usual ways:</p>
<ul>
<li><code>X-Robots-Tag: noai</code> or <code>&lt;meta name="robots" content="noai"&gt;</code>;</li>
<li>TDMRep: <code>tdm-reservation: 1</code> as a header or meta tag, or in <code>/.well-known/tdmrep.json</code>;</li>
<li>robots.txt rules for AI-training crawlers (GPTBot, Google-Extended, CCBot, ClaudeBot and others) on that path.</li>
</ul>
<p>The full rules: <a href="/api#corpus-policy">training opt-outs</a>.</p>
</main>`,
  })
}

export function aboutPage(): string {
  const bangRows = BANGS.map((b) => `<tr><td><code>!${esc(b.aliases?.[0])}</code>${(b.aliases ?? []).slice(1).map((a) => ` <code>!${esc(a)}</code>`).join('')}</td><td>${esc(b.name)}</td></tr>`).join('')
  return layout({
    title: 'How pit.world works: default search, bangs, API, CLI, MCP',
    description: 'Make pit.world your default search engine, use bangs, and search from your terminal, your scripts or your AI agent.',
    path: '/about',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>How pit.world works</h1>
<p>A private front end to the web's search indexes, and a search engine for the Moshpit network. One search box, no account, and nothing that tracks what you search.</p>
${adUnit()}

<h2 id="default">Make it your default</h2>
<ul>
<li><b>Firefox:</b> right-click the address bar on this page and choose <i>Add "pit.world"</i>, then pick it in Settings → Search.</li>
<li><b>Chrome, Brave, Edge, Vivaldi:</b> Settings → Search engine → Manage → Add, with the URL <code>https://pit.world/search?q=%s</code>.</li>
<li><b>Safari:</b> use an extension that sets a custom engine, with the same URL.</li>
<li><b>Anything else:</b> pit.world publishes an <a href="/opensearch.xml">OpenSearch description</a>, and suggestions at <code>/suggest?q=</code>.</li>
</ul>

<h2 id="bangs">Bangs</h2>
<p>Put a bang anywhere in a search to go straight to another site's search, without a referrer: <code>!gh hqtui</code>, <code>rust lifetimes !so</code>.</p>
<table class="bangs">${bangRows}</table>

<h2 id="moshpit">Moshpit names</h2>
<p>Search a name like <code>chovy.hacker</code> and pit.world asks the Moshpit registry about it. To open Moshpit names in your browser, get on the network: <code>${esc(LINKS.install)}</code> then <code>${esc(LINKS.enable)}</code>, or set your browser's secure DNS to <code>${esc(LINKS.doh)}</code>. Every method, step by step: <a href="/connect">Connect to Moshpit</a>.</p>

<h2 id="votes">Votes: ▲ ▼ on every listing</h2>
<p>Every result, on every tab, has a ▲ and a ▼, and so do the featured box, the sponsored slots, PairUX and nixamp picks, blogs and business listings. No account: one vote per device and listing (per search, for results). Voting again the other way changes it; pressing the same arrow again takes it back.</p>
<p><b>How a vote moves a result.</b> Each result gets a score from its votes on <i>that search</i>, and another from votes on its site across all searches (counting each device once per site). A score is a Bayesian average that starts every item at five up and five down, so a handful of votes barely moves it:</p>
<pre><code>score  = (up + 5) / (up + down + 10) − 0.5          between −0.5 and +0.5
places = 6 × score(on this search) + 2 × score(its site) − 3 × blocked(its site)
moved  = places, capped at 3 either way</code></pre>
<p id="reader-use"><b>Sites people actually read move up.</b> When someone uses Summarize or Listen on a result, its site earns a little standing, on every search and in the /pros directory. One person counts once per site per day, it adds at most two places, it fades by half every 14 days, and it is not a vote. We keep no record of who or which page: only a count per site, and a keyed hash for a day so nobody counts twice.</p>
<p id="reader-health"><b>Sites that turn our page reader away move down by themselves.</b> Summarize and Listen read the page itself. When a site answers that read with a bot wall or a refusal (401, 403, 429, 451, 503, or no text), pit.world counts it against the site at once, on every search: <i>blocked</i> is the share of recent reads it refused, with one good read as a prior, so a single refusal moves its results about one and a half places down and a site that always refuses moves the full three. It is not a vote and shows in nobody's tally; your own ▲ still counts against it. Only the site's refusal counts: our reader being down, a timeout or c0mpute not answering never does. Refusals fade with a half-life of 14 days, and every good read pulls a site back up. <code>curl 'https://pit.world/api/reader-health?domain=imdb.com'</code></p>
<p>Results are then re-ordered by <i>(position − places moved)</i>, ties kept in the engines' order. Ten up-votes and nothing else move a result about one and a half places; no amount of votes moves it more than three, so votes can neither bury a good page nor float a bad one to the top. The featured network site that leads some searches keeps its place. Business listings on <a href="/pros">/pros</a> move by the same rule, but only among unpaid listings: paid placements and campaign picks keep their slots.</p>
<p><b>Sponsored and featured slots are never re-ordered by votes.</b> Their votes are recorded as a quality signal (how useful a slot's ads are on each page type), for deciding what to show later.</p>
<p><b>One device, one vote.</b> Voting needs JavaScript: the page reads a fingerprint of your device (graphics card, screen, fonts, timezone, languages and similar) with <a href="https://github.com/profullstack/browser-fingerprint">@profullstack/browser-fingerprint</a>, from pit.world's own server. pit.world keeps only a salted hash of it and uses that only to stop one device voting many times; see <a href="/privacy#votes">privacy</a>. Votes are throttled hard (a dozen a minute per device, fewer per hour and day, and a ceiling per network), and browsers that look automated are refused.</p>
<pre><code>curl 'https://pit.world/api/votes?kind=result&amp;target=https://developer.mozilla.org/en-US/docs/Web/JavaScript&amp;q=learn+javascript'
curl 'https://pit.world/api/votes/top?kind=listing'
pit votes result https://developer.mozilla.org/en-US/docs/Web/JavaScript --q "learn javascript"
pit votes top listing</code></pre>
<p>Reading tallies needs nothing. Casting a vote needs the browser's fingerprint token, so the API, CLI and MCP server read votes but do not cast them.</p>
<p id="vote-history"><b>Signed in, your votes are yours.</b> Vote while signed in and <a href="/account/votes">/account/votes</a> lists them, with the words you searched when you voted and Undo on each, from any device. Each distinct thing you vote on earns a point, up to 25 a day; a vote taken back the same day takes its point back. Points are for paying the people who improve the ranking, through CoinPay; payouts start once the rate per point is set, and each one is approved by hand.</p>

<h2 id="api">API, CLI, TUI and MCP</h2>
<p>Everything the page does is an API, and the same API is a command, a terminal app and an MCP server for your agents.</p>
<pre><code># API (JSON, no key)
curl 'https://pit.world/api/search?q=moshpit+network'
curl 'https://pit.world/api/resolve?name=chovy.hacker'
curl 'https://pit.world/api/network'

# CLI and TUI
bun add -g pitworld          # or: npm i -g pitworld (needs bun on PATH)
pit search "private search engines"
pit resolve chovy.hacker
pit                          # the TUI

# MCP, for Claude Code and other agents
claude mcp add pit -- pit mcp</code></pre>
<p>The API is rate limited per visitor, like the page. It answers <code>429</code> with <code>Retry-After</code> when you go over. Every endpoint, and the <a href="/api#corpus">training corpus</a> of pit.world's own index: <a href="/api">API docs</a>.</p>
</main>`,
  })
}

export function connectPage(): string {
  const doh = esc(LINKS.doh)
  return layout({
    title: 'Connect to the Moshpit network · pit.world',
    description: 'Open Moshpit names like chovy.hacker on Linux, macOS, Windows, iPhone, iPad and Android: every method, step by step.',
    path: '/connect',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<p class="kicker">The Moshpit network</p>
<h1>Connect to Moshpit</h1>
<p class="lede">Searching Moshpit names works on pit.world with nothing installed. To <i>open</i> them, so that <code>https://chovy.hacker</code> loads like any site, your device needs two things:</p>
<ol>
<li><b>A resolver that knows Moshpit names.</b> Ordinary DNS has never heard of <code>.hacker</code>. Moshpit's resolver at <code>${doh}</code> answers Moshpit names <i>and</i> every normal domain, so it can be your only DNS.</li>
<li><b>Trust in the Moshpit Root CA.</b> The registry signs a real certificate for every name, under its own root. Until your device trusts that root, Moshpit sites open with a certificate warning.</li>
</ol>
<p>Pick the method that fits your device. Each one says which of the two it covers.</p>

<table class="methods">
<tr><th>Method</th><th>For</th><th>Names</th><th>HTTPS</th></tr>
<tr><td><a href="#moshcode">moshcode</a></td><td>Linux, whole machine</td><td>✓</td><td>✓ automatic</td></tr>
<tr><td><a href="#tron">TronBrowser</a></td><td>Linux, one browser</td><td>✓</td><td>✓ automatic</td></tr>
<tr><td><a href="#browser">Browser secure DNS</a></td><td>Chrome, Edge, Brave, Firefox on any OS</td><td>✓</td><td><a href="#ca">install the root</a></td></tr>
<tr><td><a href="#apple">Apple profile</a></td><td>iPhone, iPad, Mac</td><td>✓</td><td>✓ one extra switch</td></tr>
<tr><td><a href="#windows">Windows DNS</a></td><td>Windows 11, whole machine</td><td>✓</td><td><a href="#ca">install the root</a></td></tr>
<tr><td><a href="#android">Android</a></td><td>Android phones and tablets</td><td>✓ in the browser</td><td><a href="#ca">install the root</a></td></tr>
</table>

<h2 id="moshcode">1. moshcode (Linux, the whole machine)</h2>
<p>The most complete setup: every app on the machine resolves Moshpit names, a local proxy handles HTTPS, and the root is trusted for you. Ordinary domains keep resolving the way they did before.</p>
<ol>
<li>Install moshcode:<pre><code>${esc(LINKS.install)}</code></pre></li>
<li>Turn on Moshpit names. It asks for your password once, because it changes system DNS routing and the trust store. Run it as yourself; do not put <code>sudo</code> in front:<pre><code>${esc(LINKS.enable)}</code></pre></li>
<li>Check it:<pre><code>moshcode dns status
curl -I https://chovy.hacker</code></pre></li>
<li>Already installed? Update first, then enable again:<pre><code>moshcode update
${esc(LINKS.enable)}</code></pre></li>
</ol>
<p>Undo everything with <code>moshcode dns disable</code>. To trust the root without changing DNS, use <code>moshcode dns ca</code>.</p>

<h2 id="tron">2. TronBrowser (Linux, one browser)</h2>
<p>A privacy browser that carries the Moshpit root and a one-click switch. Nothing on the rest of the machine changes.</p>
<ol>
<li>Install it:<pre><code>${esc(LINKS.tronInstall)}</code></pre></li>
<li>Start it with <code>tron</code>.</li>
<li>Open the sidebar and click <b>🤘 Pit</b>. Moshpit names now open in TronBrowser, and normal sites still go direct.</li>
<li>Visit <code>https://chovy.hacker</code> to check.</li>
</ol>
<p>The Pit and Tor are exclusive: turning one on turns the other off, so Tor lookups never leak. Already installed? Run <code>tron upgrade</code> first. More at <a href="${esc(LINKS.tron)}">tronbrowser.dev</a>.</p>

<h2 id="browser">3. Browser secure DNS (any OS, nothing to install)</h2>
<p>Point your browser's DNS-over-HTTPS setting at Moshpit. Only that browser changes. Then <a href="#ca">install the root</a> so Moshpit sites open without a warning.</p>
<h3>Chrome, Edge, Brave, Vivaldi, Opera (desktop and Android)</h3>
<ol>
<li>Open <b>Settings → Privacy and security → Security</b>. (Edge: <b>Settings → Privacy, search, and services → Security</b>.)</li>
<li>Turn on <b>Use secure DNS</b>.</li>
<li>Choose <b>With: Custom</b> (or <b>Add custom DNS service provider</b>).</li>
<li>Enter:<pre><code>${doh}</code></pre></li>
</ol>
<h3>Firefox (desktop)</h3>
<ol>
<li>Open <b>Settings → Privacy &amp; Security</b> and scroll to <b>DNS over HTTPS</b>.</li>
<li>Choose <b>Max Protection</b>.</li>
<li>Under <b>Choose provider</b>, pick <b>Custom</b> and enter:<pre><code>${doh}</code></pre></li>
</ol>
<h3>Firefox (Android)</h3>
<ol>
<li>Open <b>Settings → DNS over HTTPS</b>.</li>
<li>Choose <b>Max Protection</b>, then <b>Custom</b>, and enter the same address.</li>
</ol>

<h2 id="apple">4. Apple profile (iPhone, iPad, Mac)</h2>
<p>One download sets the Moshpit resolver for the whole device and carries the root certificate with it.</p>
<h3>iPhone and iPad</h3>
<ol>
<li>Open this page in <b>Safari</b> and tap <a href="/moshpit.mobileconfig">Download the Moshpit profile</a>. Tap <b>Allow</b>.</li>
<li>Open <b>Settings</b>. Tap <b>Profile Downloaded</b> near the top (or <b>General → VPN &amp; Device Management</b>), then <b>Install</b> and enter your passcode. It says "Not Verified" because the profile is not signed; the contents are what this page describes.</li>
<li>Turn on the root: <b>Settings → General → About → Certificate Trust Settings</b>, switch on <b>Moshpit Root CA</b>. iOS asks for this extra step for every root you add yourself.</li>
<li>Check it in <b>Settings → General → VPN &amp; Device Management → DNS</b>: Moshpit should be selected. Then open <code>https://chovy.hacker</code> in Safari.</li>
</ol>
<h3>Mac</h3>
<ol>
<li>Download <a href="/moshpit.mobileconfig">the Moshpit profile</a>.</li>
<li>Open <b>System Settings → General → Device Management</b> (older macOS: <b>Privacy &amp; Security → Profiles</b>), double-click <b>Moshpit network</b> and choose <b>Install</b>.</li>
<li>If Safari or Chrome still warns, open <b>Keychain Access</b>, find <b>Moshpit Root CA</b> under <b>System</b>, open <b>Trust</b> and set <b>When using this certificate</b> to <b>Always Trust</b>.</li>
</ol>
<p>Remove it any time from the same Device Management screen.</p>

<h2 id="windows">5. Windows 11 (the whole machine)</h2>
<ol>
<li>Open <b>Settings → Network &amp; internet</b>, then <b>Wi-Fi</b> or <b>Ethernet</b>, then your connection's <b>Hardware properties</b>.</li>
<li>Next to <b>DNS server assignment</b>, click <b>Edit</b> and choose <b>Manual</b>.</li>
<li>Turn on <b>IPv4</b>. Set <b>Preferred DNS</b> to <code>23.95.228.174</code>.</li>
<li>Set <b>DNS over HTTPS</b> to <b>On (manual template)</b> and enter:<pre><code>${doh}</code></pre></li>
<li>Leave <b>Fallback to plaintext</b> off, and <b>Save</b>.</li>
<li><a href="#ca">Install the root</a>.</li>
</ol>
<p>Undo by setting DNS server assignment back to <b>Automatic (DHCP)</b>.</p>

<h2 id="android">6. Android</h2>
<p>Android's system-wide <b>Private DNS</b> setting speaks DNS-over-TLS, which Moshpit does not offer yet. Use your browser's secure DNS instead, which covers browsing:</p>
<ol>
<li>In Chrome or Firefox, follow the <a href="#browser">browser steps</a> above.</li>
<li>Download <a href="/moshpit-root-ca.crt">the Moshpit root</a>.</li>
<li>Open <b>Settings → Security &amp; privacy → More security settings → Encryption &amp; credentials → Install a certificate → CA certificate</b> (the words differ a little between phone makers; search Settings for "CA certificate"), tap <b>Install anyway</b> and pick the file.</li>
<li>Chrome trusts certificates installed this way. Firefox needs one more switch: <b>Settings → About Firefox</b>, tap the logo five times, then go back to <b>Settings → Secret Settings</b> and turn on <b>Use third party CA certificates</b>.</li>
</ol>

<h2 id="ca">Trust the Moshpit Root CA</h2>
<p>Download it here, <a href="/moshpit-root-ca.crt">moshpit-root-ca.crt</a>, or from the registry at <a href="${esc(LINKS.ca)}">${esc(LINKS.ca)}</a>. Check the fingerprint before you trust it:</p>
<pre><code>openssl x509 -in moshpit-root-ca.crt -noout -subject -fingerprint -sha256</code></pre>
<p>It must say <code>CN = Moshpit Root CA, O = Moshpit</code> and SHA-256 <code class="fp">${MOSHPIT_ROOT_SHA256}</code>.</p>
<p><b>What you are trusting.</b> A root you install can vouch for any name. The registry refuses to sign names under real top-level domains and publishes every certificate it issues, but that is a promise kept by the signer, not something your device can enforce. Install it only on devices where you want Moshpit, and remove it the same way if you change your mind.</p>
<h3>Debian, Ubuntu</h3>
<pre><code>sudo cp moshpit-root-ca.crt /usr/local/share/ca-certificates/
sudo update-ca-certificates</code></pre>
<h3>Fedora, RHEL, Arch</h3>
<pre><code>sudo cp moshpit-root-ca.crt /etc/pki/ca-trust/source/anchors/
sudo update-ca-trust</code></pre>
<p>On Arch the folder is <code>/etc/ca-certificates/trust-source/anchors/</code>; the command is the same.</p>
<h3>Chrome and Chromium on Linux</h3>
<p>They read their own store, not the system one:</p>
<pre><code>certutil -d sql:$HOME/.pki/nssdb -A -t C,, -n "Moshpit Root CA" -i moshpit-root-ca.crt</code></pre>
<h3>macOS</h3>
<pre><code>sudo security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain moshpit-root-ca.crt</code></pre>
<h3>Windows</h3>
<p>In an administrator PowerShell or Command Prompt:</p>
<pre><code>certutil -addstore -f Root moshpit-root-ca.crt</code></pre>
<p>Or double-click the file, choose <b>Install Certificate → Local Machine</b>, then <b>Place all certificates in the following store → Trusted Root Certification Authorities</b>.</p>
<h3>Firefox (any desktop)</h3>
<ol>
<li><b>Settings → Privacy &amp; Security → Certificates → View Certificates → Authorities → Import</b>.</li>
<li>Pick the file and tick <b>Trust this CA to identify websites</b>.</li>
</ol>

<h2 id="check">Check that it works</h2>
<ol>
<li>Search <a href="/search?q=chovy.hacker">chovy.hacker</a> on pit.world: the Moshpit card shows where the name points.</li>
<li>Open <a href="https://chovy.hacker/" rel="noreferrer noopener">https://chovy.hacker</a>. It should load with a padlock and no warning.</li>
<li>Still a warning? The resolver works but the root is not trusted yet: see <a href="#ca">Trust the Moshpit Root CA</a>. "Site can't be reached"? The resolver is not in use: re-check your method's steps, and close and reopen the browser.</li>
</ol>

<h2 id="undo">Undo</h2>
<ul>
<li><b>moshcode:</b> <code>moshcode dns disable</code>.</li>
<li><b>TronBrowser:</b> click <b>🤘 Pit</b> again.</li>
<li><b>Browsers:</b> set secure DNS back to your previous provider or off.</li>
<li><b>Apple:</b> remove the <b>Moshpit network</b> profile in Device Management.</li>
<li><b>Windows:</b> DNS server assignment back to <b>Automatic (DHCP)</b>; remove the root in <code>certmgr.msc</code> → Trusted Root Certification Authorities.</li>
<li><b>Root on Linux:</b> delete the file you copied and run the same update command; for Chrome, <code>certutil -d sql:$HOME/.pki/nssdb -D -n "Moshpit Root CA"</code>.</li>
</ul>

<h2 id="next">Next</h2>
<p>On the network? <a href="${LINKS.claim}">Claim an ending</a> and put your own names on it, or browse what is already there in the <a href="${LINKS.registry}">registry</a>.</p>
</main>`,
  })
}

export type NewsletterKind = 'form' | 'check' | 'invalid' | 'undeliverable' | 'failed' | 'limited' | 'confirmed' | 'expired'

/**
 * The page after a signup or a confirmation click (and GET /subscribe, the form on its own). One page per
 * outcome, never one that says who is on the list. A signup from another Profullstack property gets a plain
 * Profullstack page with a link back to that site, and none of pit.world's own chrome.
 */
export function newsletterPage(kind: NewsletterKind, origin: NewsletterOrigin = {}): string {
  const pit = origin.pit ?? true
  const name = pit ? 'pit.world' : 'Profullstack'
  const copy = {
    form: [`The ${name} newsletter`, 'About once a month. Confirm by email, unsubscribe in one click.'],
    check: ['Check your inbox', 'A confirmation link is on its way to that address. Click it within 48 hours to join; otherwise the address is forgotten. Nothing there in a few minutes? Look in spam, or try again.'],
    invalid: ["That doesn't look like an email address", 'Check it and try again.'],
    undeliverable: ["That domain can't receive email", 'There is no mail server for it. Check the spelling after the @.'],
    failed: ["We couldn't send the confirmation", 'Our email provider did not take the message. Please try again in a few minutes.'],
    limited: ['Slow down a little', 'Too many requests from your connection. Try again in a minute.'],
    confirmed: ["You're on the list", 'Thanks. The next issue comes to your inbox, and each one has a one-click unsubscribe.'],
    expired: ['That link has expired', 'Confirmation links work once, for 48 hours. Sign up again and use the new link.'],
  }[kind]
  const retry = kind === 'form' || kind === 'invalid' || kind === 'undeliverable' || kind === 'failed' || kind === 'expired'
  const gamesOptIn = origin.source === GAMES_SOURCE
  const backHref = gamesOptIn ? 'https://pit.world/games' : origin.source && origin.source !== 'pit.world' ? `https://${origin.source}/` : pit ? '/' : 'https://profullstack.com/'
  const backLabel = gamesOptIn ? 'Back to pit.world games' : origin.source && origin.source !== 'pit.world' ? `Back to ${origin.source}` : pit ? 'Back to search' : 'Back to Profullstack'
  const form = retry ? newsletterForm(origin).replace(/<p class="kicker">[\s\S]*?<\/p>\s*<h2>[\s\S]*?<\/h2>\s*<p class="lede">[\s\S]*?<\/p>/, '') : ''
  const status = kind === 'check' || kind === 'confirmed' ? ' role="status"' : ''
  const main = `<main class="prose">
<h1${status}>${esc(copy[0])}</h1>
<p>${esc(copy[1])}</p>
${form}<p><a class="btn" href="${esc(backHref)}">${esc(backLabel)}</a></p>
</main>`
  if (!pit) return plainPage({ title: `${copy[0]} · Profullstack`, body: main })
  return layout({
    title: `${copy[0]} · pit.world`,
    description: 'The pit.world newsletter.',
    path: '/subscribe',
    bodyClass: 'doc',
    noindex: true,
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
${main}`,
  })
}

/** A bare page for visitors from other Profullstack sites: pit.world's stylesheet, none of its chrome or wording. */
function plainPage(o: { title: string; body: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title>
<meta name="referrer" content="no-referrer">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark light">
<link rel="stylesheet" href="${STYLE_URL}">
</head>
<body class="doc">
${o.body}
</body>
</html>`
}

/** Live apps the same agents built (demo builds by our team, 2026-10); variant B of /build shows them above the idea box. */
export const BUILD_EXAMPLES: ReadonlyArray<{ name: string; url: string; what: string }> = [
  { name: 'Court Booking', url: 'https://court-booking-6.preshy-2.dev.chovy.com/', what: 'A week grid where tennis club members book four courts themselves, cancel their own slots, and staff print the day for the gate.' },
  { name: 'Hale Street Dental intake', url: 'https://hale-street-dental-intake-13.preshy-2.dev.chovy.com/', what: 'A multi-step form new patients fill in on their phone before the first visit. Progress saves by magic link; staff print the answers.' },
  { name: 'Verity Wines', url: 'https://verity-wines-10.preshy-2.dev.chovy.com/', what: 'A trade catalogue where restaurants sign in, filter wines by region and stock, and send an order the importer confirms.' },
]

export type BuildPageOptions = {
  invoicing?: boolean
  error?: string
  values?: Record<string, string>
  guard?: string
  /** The A/B variant (src/build-ab.ts). A is the page as it was; B keeps the idea on pit.world. */
  variant?: 'a' | 'b'
  /** Print the 1x1 image that tells the test a real browser rendered the page. */
  pixel?: boolean
}

const BUILD_PIXEL = '<img class="ab-pixel" src="/build/seen.gif" alt="" width="1" height="1" decoding="async">'

function buildInvoiceForm(o: BuildPageOptions, opts: { hiddenIdea?: string; button?: string } = {}): string {
  const v = o.values ?? {}
  return `${o.error ? `<p class="note error" role="alert">${esc(o.error)}</p>` : ''}
<form class="idea" action="/build/invoice" method="post">
  ${opts.hiddenIdea !== undefined ? `<input type="hidden" name="idea" value="${esc(opts.hiddenIdea)}">` : `<label for="inv-idea">What should it do?</label>
  <textarea id="inv-idea" name="idea" rows="4" maxlength="2000" required>${esc(v.idea ?? '')}</textarea>`}
  <label for="inv-email">Email for the invoices</label>
  <input id="inv-email" name="email" type="email" required maxlength="254" autocomplete="email" value="${esc(v.email ?? '')}">
  <label for="inv-name">Your name <span class="small">(optional)</span></label>
  <input id="inv-name" name="name" maxlength="80" autocomplete="name" value="${esc(v.name ?? '')}">
  ${planPicker(v.plan === 'monthly' ? 'monthly' : 'yearly')}
  ${o.guard ?? '<input class="hp" name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">'}
  <button class="btn" type="submit">${opts.button ?? 'Send me the invoice →'}</button>
  <p class="small">Your idea and email go to pay.agent (for the invoices) and to the builder. Nothing is kept on pit.world.</p>
</form>`
}

const POPULAR_BADGES = `<span class="plan-badges"><span class="badge badge-popular">Most popular</span><span class="badge badge-save">Save ${YEARLY_SAVE_PCT}%</span></span>`

/** The plan choice inside the invoice form: yearly first and picked by default. */
function planPicker(picked: 'monthly' | 'yearly'): string {
  const on = (p: string) => (p === picked ? ' checked' : '')
  return `<fieldset class="plan-pick">
  <legend>Plan</legend>
  <label class="plan-option plan-best"><input type="radio" name="plan" value="yearly"${on('yearly')}>
    <span><b>Yearly: $${YEARLY_USD} now</b>${POPULAR_BADGES}<br><span class="small">The build is free, and the first year online. Then $${YEARLY_USD} a year.</span></span></label>
  <label class="plan-option"><input type="radio" name="plan" value="monthly"${on('monthly')}>
    <span><b>Monthly: $${BUILD_USD} now</b><br><span class="small">The build and the first 30 days. Then $${HOSTING_USD} a month from day 31.</span></span></label>
</fieldset>`
}

const BUILD_PRICES = `<div class="plans">
  <div class="plan">
    <p class="plan-name">Monthly</p>
    <p class="plan-price"><b>$${BUILD_USD}</b><span>to build it, with the first 30 days online</span></p>
    <p class="plan-then">then <b>$${HOSTING_USD} a month</b> to keep it online</p>
    <p>One small app: pages, a database, sign-in and payments where it needs them, on your own subdomain. Stop paying and it is paused, not deleted.</p>
  </div>
  <div class="plan plan-best">
    ${POPULAR_BADGES}
    <p class="plan-name">Yearly, paid up front</p>
    <p class="plan-price"><b>$${YEARLY_USD}</b><span>a year</span></p>
    <p class="plan-then"><b>The build is free</b>, plus a full year online. <s>$${MONTHLY_FIRST_YEAR_USD}</s> on the monthly plan.</p>
    <p>The same app and hosting, one payment a year. Then $${YEARLY_USD} a year; stop and it is paused, not deleted.</p>
  </div>
</div>`

const BUILD_DETAILS = `<h2>What you get</h2>
<ul>
<li><b>A real app, not a mock-up.</b> It is not called finished until it can be shown working.</li>
<li><b>You approve the launch.</b> Nothing goes live without your yes.</li>
<li><b>You own the code.</b> Export it from chovy.com and take it anywhere.</li>
<li><b>An open stack.</b> MIT-licensed packages pulled out of 170 products that run on them, with a CLI, a terminal app and an MCP server where it makes sense.</li>
</ul>

<h2 id="specs">What the hosting runs on</h2>
<table class="methods"><tbody>
<tr><th scope="row">Your app</th><td>One app, running as its own always-on Node.js process (current Node, v22 or newer), restarted automatically if it crashes.</td></tr>
<tr><th scope="row">Memory</th><td>Up to 1 GB of RAM for your app. It is slowed down above 768 MB and restarted if it goes past 1 GB, so a leak in one app cannot take down the others.</td></tr>
<tr><th scope="row">Storage</th><td>1 GB, for the code, uploads and the database.</td></tr>
<tr><th scope="row">Database</th><td>SQLite, built into Node and stored with your app. No separate database server.</td></tr>
<tr><th scope="row">Bandwidth</th><td>5 GB of traffic a month.</td></tr>
<tr><th scope="row">Address</th><td>A chovy.com subdomain with HTTPS (Let's Encrypt), on IPv4 and IPv6. Your own domain is not included on this plan.</td></tr>
<tr><th scope="row">Version history</th><td>30 days.</td></tr>
<tr><th scope="row">People</th><td>One account. No collaborators and no staging copy on this plan.</td></tr>
<tr><th scope="row">Host totals</th><td>The current shared host has 16 vCPU, 31 GiB of RAM and a 314 GB system disk, in a data center in Vienna, Austria (checked 2026-11-02). Those are machine totals shared with every app on it, not resources reserved for you; the host may change.</td></tr>
<tr><th scope="row">Your account</th><td>Your own Linux user on the shared Profullstack dev server, where your app lives. Send us your SSH public key and you can log in to it. No root or sudo; you can also change the app through chovy.com.</td></tr>
<tr><th scope="row">Upgrade</th><td>Need root? Move up to a private VPS or a dedicated server with full root access. Email <a href="mailto:riotcoder@profullstack.com">riotcoder@profullstack.com</a> for a quote.</td></tr>
<tr><th scope="row">Late payment</th><td>The app stays up for 7 days after the date it is paid through. After that it is paused, never deleted.</td></tr>
</tbody></table>
<p>This plan does not include root access, guaranteed CPU, backups, an uptime SLA or a custom domain. More apps, bandwidth, storage, your own domain, collaborators and staging come with the monthly plans on <a href="https://chovy.com">chovy.com</a>.</p>

<h2>Questions</h2>
<h3>Do I need to know how to code?</h3>
<p>No. Describe what you want the way you would to a friend. The agents ask when something is unclear.</p>
<h3>What does "small app" mean?</h3>
<p>One focused product: a booking page, a shop for a few items, a directory, a tool for your team. Bigger builds are possible on chovy.com and priced there.</p>
<h3>What does the $${BUILD_USD} cover?</h3>
<p>The build, and the first 30 days online. The $${HOSTING_USD} a month starts on day 31.</p>
<h3>Why is the build free on the yearly plan?</h3>
<p>Pay $${YEARLY_USD} for a year of hosting up front and we build the app for nothing. That is $${MONTHLY_FIRST_YEAR_USD - YEARLY_USD} less than the monthly plan's first year ($${BUILD_USD} plus 11 months at $${HOSTING_USD}). After the first year it is $${YEARLY_USD} a year.</p>
<h3>What happens if I stop paying?</h3>
<p>On either plan the app is paused, not deleted. Pay again and it comes back as it was.</p>
<h3>Who builds it?</h3>
<p><a href="https://chovy.com">Chovy</a>, an AI product team by Profullstack, Inc., the people behind pit.world.</p>`

const BUILD_TITLE = `We build it. We host it. $${BUILD_USD} + $${HOSTING_USD}/mo, or $${YEARLY_USD} a year · pit.world`
const BUILD_DESCRIPTION = `Describe the app in plain words. An AI product team plans it, builds it on the open source Profullstack stack and shows you it working. $${BUILD_USD} to build, including the first 30 days, then $${HOSTING_USD} a month. Or pay $${YEARLY_USD} for a year up front and the build is free. Paid in crypto through CoinPay.`
const BUILD_PRICE_LINE = `$${BUILD_USD} to build, including the first 30 days, then $${HOSTING_USD} a month to keep it online. Or pay $${YEARLY_USD} for a year up front and the build is free.`
const buildBar = () => `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>`

export function buildPage(o: BuildPageOptions = {}): string {
  if (o.variant === 'b') return buildPageB(o)
  return layout({
    title: BUILD_TITLE,
    description: BUILD_DESCRIPTION,
    path: '/build',
    bodyClass: 'doc',
    body: `${buildBar()}
<main class="prose build">
<p class="kicker">Build an app</p>
<h1>We build it. We host it.</h1>
<p class="lede">Describe the app in plain words. An AI product team writes a plan you can argue with, builds it on the open source <a href="${LINKS.stack}">Profullstack stack</a>, and shows you it working before anything launches. ${BUILD_PRICE_LINE} Paid in crypto through <a href="https://coinpayportal.com">CoinPay</a>.</p>

<form class="idea" action="/build/go" method="get">
  <label for="idea">What should it do?</label>
  <textarea id="idea" name="idea" rows="5" maxlength="2000" required placeholder="A booking page for my barbershop: customers pick a barber and a time, pay a deposit, and get a text reminder the day before."></textarea>
  <button class="btn" type="submit">Start building →</button>
  <p class="small">You continue on chovy.com, where the agents work and you pay at checkout. Your idea is sent there, not kept here.</p>
</form>
${o.pixel ? BUILD_PIXEL : ''}
${BUILD_PRICES}
<p>Either plan is paid in crypto through <a href="https://coinpayportal.com">CoinPay</a>. No card, no account with a payment company.</p>
${o.invoicing ? `
<h2 id="invoice">Rather pay by invoice?</h2>
<p>We send your invoices through <a href="https://pay.agent.pit.world/">pay.agent</a>. Yearly: one invoice for $${YEARLY_USD} now, which CoinPay sends again each year by itself. Monthly: $${BUILD_USD} now, and $${HOSTING_USD} a month from day 31. A person on our team starts your build when the first one is paid.</p>
${buildInvoiceForm(o)}` : ''}

${BUILD_DETAILS}
</main>`,
  })
}

/** Variant B: proof first (three live apps), and the idea stays on pit.world. No account, no other domain. */
function buildPageB(o: BuildPageOptions): string {
  return layout({
    title: BUILD_TITLE,
    description: BUILD_DESCRIPTION,
    path: '/build',
    bodyClass: 'doc',
    body: `${buildBar()}
<main class="prose build">
<p class="kicker">Build an app</p>
<h1>Describe your app. We build it and host it.</h1>
<p class="lede">AI agents build it on the open source <a href="${LINKS.stack}">Profullstack stack</a> and show it to you working before it launches. $${BUILD_USD} includes the build and the first 30 days online, then $${HOSTING_USD} a month. Or $${YEARLY_USD} for the year and the build is free. No account to make.</p>

<h2 id="examples">Apps these agents built</h2>
<ul class="examples">
${BUILD_EXAMPLES.map((e) => `<li><a href="${esc(e.url)}" rel="noopener" target="_blank"><b>${esc(e.name)}</b></a> <span class="small">live</span><br>${esc(e.what)}</li>`).join('\n')}
</ul>
<p class="small">Demo builds our team had the agents make. Open them: they are running, not screenshots.</p>

<form class="idea" action="/build/plan" method="post">
  <label for="idea">What should yours do?</label>
  <textarea id="idea" name="idea" rows="5" maxlength="2000" required placeholder="A booking page for my barbershop: customers pick a barber and a time, pay a deposit, and get a text reminder the day before."></textarea>
  <button class="btn" type="submit">See what you get →</button>
  <p class="small">Next you see exactly what you get for your idea. Nothing to pay and no account on this step.</p>
</form>
${o.pixel ? BUILD_PIXEL : ''}
${BUILD_PRICES}
<p>Paid in crypto through <a href="https://coinpayportal.com">CoinPay</a> (USDC and other coins). No card yet.</p>

${BUILD_DETAILS}
</main>`,
  })
}

/** Variant B, step 2: the idea back, what you get, the plan, and one email for the invoice. Still on pit.world. */
export function buildPlanPage(o: BuildPageOptions & { idea: string }): string {
  const idea = o.idea
  const first = idea.split('\n')[0]!.slice(0, 160)
  return layout({
    title: 'Your app, built and hosted · pit.world',
    description: 'What the build covers for your idea, the plan, and the invoice by email.',
    path: '/build/plan',
    bodyClass: 'doc',
    noindex: true,
    body: `${buildBar()}
<main class="prose build">
<p class="kicker">Step 2 of 2</p>
<h1>Here is what you get</h1>
<blockquote class="idea-quote"><p>${esc(first)}${first.length < idea.length ? '…' : ''}</p></blockquote>
<ol>
<li><b>A plan first.</b> The agents write up the pages, the data and the sign-in your app needs, and ask you about anything unclear.</li>
<li><b>The build.</b> Pages, a database, sign-in and payments where it needs them, on the open source Profullstack stack.</li>
<li><b>Shown working.</b> You get a preview link to click through before anything launches.</li>
<li><b>Launch on your yes.</b> Online at your own chovy.com subdomain with HTTPS, the first 30 days included.</li>
<li><b>Hosting:</b> $${HOSTING_USD} a month from day 31, or nothing more until next year on the yearly plan. Stop paying and it is paused, not deleted.</li>
</ol>
${BUILD_PRICES}
<h2 id="invoice">Pick a plan, get the invoice</h2>
<p>We email the invoice through <a href="https://pay.agent.pit.world/">pay.agent</a>: $${YEARLY_USD} now on the yearly plan (the build is free), or $${BUILD_USD} now and $${HOSTING_USD} a month from day 31. Pay in crypto through CoinPay. A person on our team starts your build when the first invoice is paid and writes to you at this address.</p>
${buildInvoiceForm(o, { hiddenIdea: idea, button: 'Email me the invoice →' })}
<p class="small">Rather sign up and talk to the agents yourself? <a href="/build/go?idea=${esc(encodeURIComponent(idea))}">Continue on chovy.com</a>.</p>
${o.pixel ? BUILD_PIXEL : ''}
</main>`,
  })
}

/** /start, the ring bar's "Start building here…": from nothing to your own sites on a Moshpit server. */
export function startPage(): string {
  const pay = `${LINKS.payAgent}?amount=5&amp;note=${encodeURIComponent('Moshpit server, 1 month')}`
  return layout({
    title: 'Moshpit static site hosting on a shared server, $5 a month · pit.world',
    description: 'Host static sites on a shared Moshpit Linux server for $5 a month. SSH access uses a separate account without root; see current host totals and limits.',
    path: '/start',
    bodyClass: 'doc',
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose build">
<p class="kicker">Start building here</p>
<h1>Static sites on a shared Moshpit server. $5 a month.</h1>
<p class="lede">This is one hosting account on a shared, managed Linux server, not a dedicated VPS. Each Moshpit name points to your site files and opens at its own name, or at <code>name.pit.world</code> for everyone else.</p>

<div class="prices">
  <div><b>$5</b><span>a month, per hosting account</span><p>Unlimited site names; disk, traffic and machine capacity are shared. Stop paying and the account is paused, not deleted.</p></div>
  <div><b>Crypto</b><span>no card</span><p>Pay through <a href="${LINKS.payAgent}">pay.agent</a> on Moshpit, or <a href="${LINKS.payClearnet}">CoinPay</a> on the clearnet.</p></div>
</div>

<h2>What the $5 plan includes</h2>
<table class="methods"><tbody>
<tr><th scope="row">Access</th><td>A separate Unix account with SSH public-key login. It has no root or sudo access and is not a virtual machine.</td></tr>
<tr><th scope="row">Host totals</th><td>The current shared host has 6 vCPU, 19 GiB of RAM and a 193 GB system disk (checked 2026-11-02). Those are machine totals shared with the operating system and all accounts, not resources reserved for one customer; the host may change.</td></tr>
<tr><th scope="row">Sites and resources</th><td>There is no site-count limit. No per-account CPU, memory, storage or bandwidth allowance is published. “Unlimited” means the number of site names, not unlimited disk or traffic.</td></tr>
<tr><th scope="row">What runs</th><td>HTTPS serves static site files. A <code>deploy.sh</code> can generate those files during a deployment in the shared build queue. An always-on app process, database, mail server or system service is not included.</td></tr>
</tbody></table>
<p>This plan does not include a dedicated server, a VM, root access, guaranteed CPU or memory, or an uptime SLA. Need root? A private VPS or a dedicated server with full root access is available as an upgrade; email <a href="mailto:riotcoder@profullstack.com">riotcoder@profullstack.com</a> for a quote.</p>

<h2>Usage and terms</h2>
<p><a href="https://profullstack.com/terms">Profullstack's Terms of Service</a> are the general company terms. They do not yet describe Moshpit-specific prohibited uses, per-account quotas or an abuse-handling process. This page describes the technical service that is currently set up. If you need to run something beyond static sites, contact <a href="mailto:riotcoder@profullstack.com">riotcoder@profullstack.com</a> before ordering.</p>

<h2>Who runs it?</h2>
<p>Moshpit hosting is operated by Profullstack, Inc. See the <a href="https://profullstack.com/teams">named team</a>, <a href="https://profullstack.com/case-studies">case studies</a> and <a href="https://github.com/moshcoder/pit.world">pit.world source code</a>. The $5 price covers hosting; <a href="https://profullstack.com/pricing">engineering services</a> are separate.</p>

<h2>1. Get on Moshpit</h2>
<p>Install moshcode, the command line for the network:</p>
<pre><code>${esc(LINKS.install)}</code></pre>
<p>To open Moshpit names directly in your browser, follow <a href="/connect">Connect to Moshpit</a>. You can skip it: every name also works at <code>name.pit.world</code>.</p>

<h2>2. Claim a name</h2>
<p>Pick a name on <a href="${LINKS.claim}">${esc(LINKS.claim.replace('https://', ''))}</a>, under an ending someone already runs or one of your own (<code>shop.yourname</code>, <code>blog.yourname</code>). One server serves every name you point at it.</p>

<h2>3. Build the site</h2>
<p>A folder of files: hand-written HTML, or what a static site generator or a frontend build puts out. The open source <a href="${LINKS.stack}">Profullstack stack</a> gives you auth, payments and a database ready-made. Rather not build it yourself? <a href="/build">Have AI agents build it</a> from $${BUILD_USD}, or free with $${YEARLY_USD} of hosting for the year.</p>

<h2>4. Deploy it to a Moshpit server</h2>
<ol>
<li><b>Pay $5 for the month.</b> On Moshpit DNS, use <a href="${pay}">pay.agent/profullstack</a>; on the clearnet, pay through <a href="${LINKS.payClearnet}">coinpayportal.com</a>. In the note, put the names you want served, the username you want, and your SSH public key (<code>cat ~/.ssh/id_ed25519.pub</code>). Have a credit code? Redeem it on <a href="/account">your account</a> and use the month there instead: same order, no payment.</li>
<li><b>We set up your account</b> on the Moshpit server and point each name at it, with its certificate. You get a reply when it is ready.</li>
<li><b>Deploy from your machine</b>, from the folder with your site in it:
<pre><code>moshcode deploy shop.yourname --user yourname</code></pre>
It uploads the folder and prints where it is live: <code>https://shop.yourname/</code> on Moshpit DNS and <code>https://shop.yourname.pit.world/</code> everywhere else. Deploy again whenever you change something. Already have moshcode? <code>moshcode upgrade self</code> first.</li>
<li><b>Need a build step?</b> Put your output in <code>public/</code> and a <code>deploy.sh</code> beside it: it runs on the server after each upload, in the queue that keeps builds three at a time.</li>
<li><b>Add more.</b> Claim another name, ask us to add it, deploy. No extra charge. See one live: <a href="https://demo.indie.pit.world/">demo.indie</a>.</li>
</ol>

<h2>5. Join the ring</h2>
<p><a href="/b">Claim your site's listing</a> and it joins the <a href="/ring">pit.world ring</a>, so visitors walk to you from every other member.</p>
</main>`,
  })
}

/** A plain document page (header bar + prose column), for modules that render their own pages. */
const VOTE_NOTES: Record<'needs-js' | 'stale' | 'bot' | 'limited' | 'bad-vote', string> = {
  'needs-js': 'Voting needs JavaScript. pit.world counts one vote per device, and it tells devices apart by a salted, hashed fingerprint that a script reads; without it, a vote could be anyone, as many times as they like. Everything else on pit.world works without JavaScript.',
  stale: 'That page was open a while. Reload it and vote again.',
  bot: 'That vote looked automated, so it was not counted.',
  limited: 'That is a lot of votes in a short time. Give it a few minutes.',
  'bad-vote': 'That vote could not be read.',
}

/** The answer to a ▲ ▼ that could not be counted (the no-JavaScript fallback of every vote form). */
export function votePage(reason: keyof typeof VOTE_NOTES, back: string): string {
  return docPage({
    title: 'Vote not counted · pit.world',
    description: 'Why a vote was not counted.',
    path: '/vote',
    noindex: true,
    body: `<h1>Vote not counted</h1>
<p>${esc(VOTE_NOTES[reason] ?? VOTE_NOTES['bad-vote'])}</p>
<p><a class="btn" href="${esc(back)}">Back</a> <a href="/about#votes">How votes work</a> · <a href="/privacy#votes">What a vote keeps</a></p>`,
  })
}

export function docPage(options: { title: string; description: string; path: string; body: string; noindex?: boolean; query?: string; head?: string; bodyClass?: string; mainClass?: string }): string {
  return layout({
    title: options.title,
    description: options.description,
    path: options.path,
    bodyClass: options.bodyClass ? `doc ${options.bodyClass}` : 'doc',
    ...(options.noindex ? { noindex: true } : {}),
    ...(options.head ? { head: options.head } : {}),
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm(options.query ?? '')}</header>
<main class="${options.mainClass ?? 'prose'}">
${options.body}
</main>`,
  })
}

export function errorPage(): string {
  return layout({
    title: 'Something went wrong · pit.world',
    description: 'pit.world hit an error.',
    path: '/',
    bodyClass: 'doc',
    noindex: true,
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>Something went wrong</h1>
<p>pit.world hit an error answering that. Nothing about your request was logged. Try again, or try other words.</p>
</main>`,
  })
}

/** A Share link that did not check out, or a /result nobody has shared. */
export function shareMissingPage(heading: string, message: string): string {
  return layout({
    title: `${heading} · pit.world`,
    description: message,
    path: '/',
    bodyClass: 'doc',
    noindex: true,
    body: `<header class="bar"><a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>${searchForm()}</header>
<main class="prose">
<h1>${esc(heading)}</h1>
<p>${esc(message)}</p>
</main>`,
  })
}

export function offlinePage(): string {
  return layout({
    title: 'Offline · pit.world',
    description: 'pit.world needs the network to search.',
    path: '/offline',
    bodyClass: 'doc',
    noindex: true,
    body: `<main class="prose">
<a class="brand" href="/">${LOGO}<span>pit<i>.</i>world</span></a>
<h1>You're offline</h1>
<p>pit.world searches live, so it needs the network. Nothing about your searches is stored on this device, so there is nothing to show until you are back online.</p>
<p><a class="btn" href="/">Try again</a></p>
</main>`,
  })
}

/**
 * An Apple configuration profile: Moshpit's DoH resolver for the whole device, plus the
 * registry's root. Unsigned, so iOS and macOS show it as "Not Verified".
 */
export function mobileConfig(rootPem: string): string {
  const der = rootPem.replace(/-----(BEGIN|END) CERTIFICATE-----/g, '').replace(/\s+/g, '')
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>PayloadContent</key>
  <array>
    <dict>
      <key>PayloadType</key><string>com.apple.dnsSettings.managed</string>
      <key>PayloadIdentifier</key><string>world.pit.moshpit.dns</string>
      <key>PayloadUUID</key><string>6B0C2F43-4E0A-4C6B-9A63-2D7A5F1E9C01</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadDisplayName</key><string>Moshpit DNS</string>
      <key>DNSSettings</key>
      <dict>
        <key>DNSProtocol</key><string>HTTPS</string>
        <key>ServerURL</key><string>${esc(LINKS.doh)}</string>
      </dict>
    </dict>
    <dict>
      <key>PayloadType</key><string>com.apple.security.root</string>
      <key>PayloadIdentifier</key><string>world.pit.moshpit.root</string>
      <key>PayloadUUID</key><string>0E4D8B57-1F2C-4A39-8D61-7C3B9E2A5F02</string>
      <key>PayloadVersion</key><integer>1</integer>
      <key>PayloadDisplayName</key><string>Moshpit Root CA</string>
      <key>PayloadCertificateFileName</key><string>moshpit-root-ca.crt</string>
      <key>PayloadContent</key><data>${der}</data>
    </dict>
  </array>
  <key>PayloadDisplayName</key><string>Moshpit network</string>
  <key>PayloadDescription</key><string>Opens Moshpit names like chovy.hacker on this device: Moshpit's resolver (${esc(LINKS.doh)}) for DNS, and the Moshpit Root CA for HTTPS. See https://pit.world/connect</string>
  <key>PayloadOrganization</key><string>pit.world</string>
  <key>PayloadIdentifier</key><string>world.pit.moshpit</string>
  <key>PayloadType</key><string>Configuration</string>
  <key>PayloadUUID</key><string>A3F1C9D2-5B7E-4E80-B6D4-1C2E3F4A5B03</string>
  <key>PayloadVersion</key><integer>1</integer>
  <key>PayloadRemovalDisallowed</key><false/>
</dict>
</plist>
`
}

export function openSearchXml(): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/" xmlns:moz="http://www.mozilla.org/2006/browser/search/">
  <ShortName>pit.world</ShortName>
  <Description>Private search, and the Moshpit network</Description>
  <InputEncoding>UTF-8</InputEncoding>
  <Image width="16" height="16" type="image/svg+xml">${SITE}/favicon.svg</Image>
  <Url type="text/html" method="get" template="${SITE}/search?q={searchTerms}"/>
  <Url type="application/x-suggestions+json" method="get" template="${SITE}/suggest?q={searchTerms}"/>
  <Url type="application/opensearchdescription+xml" rel="self" template="${SITE}/opensearch.xml"/>
  <moz:SearchForm>${SITE}/</moz:SearchForm>
</OpenSearchDescription>`
}

export function ringPage(options: { mirror?: { ok: boolean; at: number; missing: string[] } | null } = {}): string {
  const sites = ringSites()
  const rows = sites
    .map(
      (s) =>
        `<li><h3><a href="${esc(siteHref(s, false))}">${esc(s.name)}</a></h3><p>${esc(s.about)}</p>${s.listing ? `<p class="muted"><a href="/b/${encodeURIComponent(s.name)}">Listing on pit.world</a>${s.feed ? ` · <a href="${esc(s.feed)}" rel="noreferrer noopener">feed</a>` : ''}</p>` : ''}${s.moshpit ? `<p class="muted">A Moshpit name. On Moshpit DNS: <a href="${esc(siteHref(s, true))}">${esc(siteHref(s, true))}</a>. Everyone else: through pit.world, as linked above.</p>` : ''}</li>`,
    )
    .join('')
  return docPage({
    title: 'The pit.world ring: a web ring of claimed sites and the Moshpit network',
    description: 'A web ring of every business and site claimed on pit.world, plus the Moshpit network sites it started with. Walk from one to the next, Moshpit DNS or not.',
    path: '/ring',
    body: `<h1>The pit.world ring</h1>
<p class="lede">${sites.length} sites, linked the old way: each member carries the same links, to the one before it, the one after it, and a random one. It is for *.pit.world sites only: pit.world's own subdomains and Moshpit names, which pit.world relays at <code>&lt;name&gt;.pit.world</code>. A Moshpit site that claims its listing joins automatically, so this is also the quickest way to look around the sites on pit.world.</p>
<p class="row"><a class="btn" href="/ring/random">Visit a random site</a> <a href="/directory">Every *.pit.world site, by category</a> <a href="/pros">Browse the pro directory</a> <a href="${RSS_RING}" rel="noreferrer noopener">The ring's feeds on rssamplifier.com</a></p>
<ul class="ring-list">${rows}</ul>
<h2>No Moshpit DNS? Still works.</h2>
<p>A name like <code>seo.rank</code> only opens for a visitor on Moshpit DNS. When a member site cannot tell that you are, the bar links to <code>https://&lt;name&gt;.pit.world/</code> instead: the whole site, relayed by pit.world on an ordinary address that opens in any browser. <a href="/connect">Get on Moshpit DNS</a> and the links go straight to the site.</p>
<h2>Join</h2>
<p>Own a Moshpit name or a *.pit.world site? <a href="/b">Claim its listing</a>: claiming is joining. Businesses on their own .com are welcome in the <a href="/pros">pro directory</a>, not in the ring. The verified page gives you the links to paste; owners can leave the ring from the edit page. Members with an RSS or Atom feed on their homepage (<code>&lt;link rel="alternate"&gt;</code>) are mirrored to <a href="${RSS_RING}" rel="noreferrer noopener">rssamplifier.com/ring/pit-world</a>, which reads their posts${options.mirror ? ` (last synced ${esc(new Date(options.mirror.at).toISOString().slice(0, 16).replace('T', ' '))} UTC)` : ''}.</p>
<ul>
<li><code>GET https://pit.world/api/ring</code>: the members as JSON, with a direct and a pit.world URL for each. Draw the bar from it.</li>
<li>Or paste links, no code at all: <code>https://pit.world/ring/prev?from=&lt;your site&gt;</code>, <code>/ring/next?from=…</code> and <code>/ring/random?from=…</code>. Add <code>&amp;direct=1</code> when your visitors are on Moshpit DNS.</li>
<li>Every member's feed in one file: <a href="/ring/opml">/ring/opml</a>. From the terminal: <code>pit ring</code>.</li>
</ul>`,
  })
}

/**
 * The daily-game opt-in: one short game a day by email, confirmed first (newsletter source games.pit.world).
 * Plain HTML that posts to /subscribe, so it works with JavaScript off; public/games.js upgrades it in place.
 */
export function gamesSubscribeForm(id = 'daily-game-email'): string {
  return `<section class="newsletter games-subscribe" id="${esc(id)}">
  <p class="kicker">The daily game by email</p>
  <h2>One short game a day, in your inbox.</h2>
  <p class="lede">We send a confirmation link first; nothing else arrives until you click it. Every game email has a one-click unsubscribe.</p>
  <form class="subscribe" action="/subscribe" method="post" data-games-subscribe>
    <input name="email" type="email" placeholder="you@example.com" aria-label="Email address" autocomplete="email" maxlength="254" required>
    <input type="hidden" name="site" value="${GAMES_SOURCE}">
    <input class="hp" name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">
    <button type="submit">Send me the daily game</button>
  </form>
  <p class="muted" data-games-subscribe-status role="status" aria-live="polite"></p>
</section>`
}

/** A game's cover: CSS-drawn art (style-src is 'self', so a class per colour, no inline styles). */
function gameCover(g: GameSite, size = ''): string {
  const hue = g.hue ?? [...g.name].reduce((n, c) => n + c.charCodeAt(0), 0) % 8
  const glyph = g.glyph ?? g.name.split(/\s+/).map((w) => w[0] ?? '').join('').slice(0, 3).toUpperCase()
  const art = g.shot ? `<img class="game-shot" src="${esc(g.shot)}" alt="" loading="lazy" decoding="async">` : `<b>${esc(glyph)}</b>`
  const logo = g.logo ? `<img class="game-logo" src="${esc(g.logo)}" alt="" loading="lazy" decoding="async">` : ''
  return `<span class="game-cover hue-${hue}${g.shot ? ' has-shot' : ''}${size ? ` ${size}` : ''}" aria-hidden="true">${art}${logo}</span>`
}

const playLabel = (g: GameSite) => (g.host === 'pit.world' ? 'Play' : `Play on ${g.host}`)

export type GameCardStats = { rating: number | null; ratings: number; upvotes: number; comments: number }
export type GamesHubData = {
  stats?: Map<string, GameCardStats>
  /** Slugs, most active this week first. */
  trending?: string[]
  /** Slugs, best rated first (with enough ratings). */
  topRated?: string[]
  /** This week's karma leaders. */
  topPlayers?: Array<{ name: string; url: string; value: number; badges: Array<{ emoji: string; label: string }> }>
}

const starsText = (r: number | null) => (r === null ? '' : '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r)))
function statsLine(s: GameCardStats | undefined): string {
  if (!s) return ''
  const bits = [s.rating !== null ? `<span title="${s.ratings} ratings">★ ${s.rating.toFixed(1)}</span>` : '', s.upvotes ? `<span title="upvotes">▲ ${s.upvotes}</span>` : '', s.comments ? `<span title="comments">💬 ${s.comments}</span>` : '']
  const shown = bits.filter(Boolean)
  return shown.length ? `<span class="game-stats">${shown.join('')}</span>` : '<span class="game-stats game-stats-new">New: be the first to rate it</span>'
}

/** One game card on a shelf: cover, kind, name, one line, stats; it opens the game's page. */
function gameCard(g: GameSite, stats?: GameCardStats): string {
  return `<li class="game-card${g.featured ? ' is-featured' : ''}"><a class="game-card-link" href="${esc(gamePath(g))}">${gameCover(g)}${g.featured ? '<span class="ribbon">Featured</span>' : ''}<span class="game-card-text"><span class="game-kind">${esc(g.kind)}</span><span class="game-name">${esc(g.name)}</span><span class="game-about">${esc(g.about)}</span>${statsLine(stats)}<span class="game-host">${esc(g.host === 'pit.world' ? 'Plays here · no account' : g.host)}</span></span></a></li>`
}

/** A ranked row (Trending, Top rated): rank, thumbnail, name, kind and stats. */
function rankRow(g: GameSite, i: number, stats?: GameCardStats): string {
  return `<li class="rank-row"><a href="${esc(gamePath(g))}"><span class="rank-n">${i + 1}</span>${gameCover(g, 'thumb')}<span class="rank-text"><b>${esc(g.name)}</b><span>${esc(g.kind)} · ${esc(g.host)}</span></span>${statsLine(stats)}</a></li>`
}

/**
 * pit.world/games: every game (ours, and makers' approved ones), laid out like a game portal: today's
 * pick, search, featured, trending, shelves by kind, the karma board, popular searches, makers and
 * the daily-game opt-in.
 */
export function gamesPage(sites: GameSite[], day = pacificGameDate(), data: GamesHubData = {}): string {
  const featured = sites.filter((g) => g.featured)
  // Featured games take Today's pick every other day; on the rest it rotates through everything.
  const pick = featured.length && Number(day.slice(-2)) % 2 === 0 ? featuredGame(featured, day) : featuredGame(sites, day)
  const order = (list: GameSite[]) => [...list.filter((g) => g.featured), ...list.filter((g) => !g.featured)]
  const shelves = GAME_SHELVES.map((s) => ({ ...s, games: order(sites.filter((g) => gameShelf(g) === s.id)) })).filter((s) => s.games.length)
  const here = sites.filter((g) => g.host === 'pit.world').length
  const stack = sites.filter((g) => g !== pick).slice(0, 3)
  const searches = [...new Set(sites.flatMap((g) => g.keywords ?? []))].filter((k) => k.length < 18).slice(0, 12)
  const bySlug = new Map(sites.map((g) => [gameSlug(g), g]))
  const stat = (g: GameSite) => data.stats?.get(gameSlug(g))
  const listOf = (slugs: string[] | undefined) => (slugs ?? []).map((s) => bySlug.get(s)).filter((g): g is GameSite => Boolean(g)).slice(0, 5)
  const trending = listOf(data.trending)
  const topRated = listOf(data.topRated)
  const hero = pick
    ? `<section class="games-hero" aria-label="Today's pick">
  <a class="games-hero-art" href="${esc(gamePath(pick))}" tabindex="-1">${gameCover(pick, 'xl')}</a>
  <div class="games-hero-text">
    <p class="kicker">${pick.featured ? 'Featured · ' : ''}Today's pick on pit.world</p>
    <h2><a href="${esc(gamePath(pick))}">${esc(pick.name)}</a></h2>
    <p class="game-meta">${esc(pick.kind)} · ${esc(pick.host)}${stat(pick)?.rating != null ? ` · ★ ${stat(pick)!.rating!.toFixed(1)}` : ''}</p>
    <p class="lede">${esc(pick.about)}</p>
    <p class="games-actions"><a class="btn btn-lg" href="${esc(pick.url)}">${esc(playLabel(pick))}</a> <a class="btn-ghost" href="${esc(gamePath(pick))}#community">Rate and review</a></p>
  </div>
</section>`
    : ''
  const ranked = (id: string, title: string, about: string, list: GameSite[]) =>
    list.length ? `<section class="games-ranked" id="${id}"><header><h2>${title}</h2><p>${about}</p></header><ol class="rank-list">${list.map((g, i) => rankRow(g, i, stat(g))).join('')}</ol></section>` : ''
  const players = data.topPlayers?.length
    ? `<section class="games-karma">
  <header><h2>Top players this week</h2><p><a href="/games/leaderboard">Full leaderboard →</a></p></header>
  <ol class="karma-mini">${data.topPlayers.map((p, i) => `<li><span class="rank-n">${i + 1}</span><a href="${esc(p.url)}">${esc(p.name)}</a><span class="karma-badges">${p.badges.slice(0, 4).map((b) => `<span title="${esc(b.label)}">${esc(b.emoji)}</span>`).join('')}</span><b>${p.value.toLocaleString('en-US')} karma</b></li>`).join('')}</ol>
</section>`
    : `<section class="games-karma"><header><h2>Earn karma</h2><p><a href="/games/karma">How karma works →</a></p></header><p>Sign in, rate the games you play, write reviews and get upvoted. Karma, levels and badges put you on the <a href="/games/leaderboard">leaderboard</a>.</p></section>`
  return docPage({
    title: 'Free browser games on pit.world: play, rate, review and earn karma',
    description: `${sites.length} free browser games on pit.world: the Daily Round of trivia, quick arcade games, daily puzzles and makers' games. Rate, review, earn karma and badges, climb the leaderboard.`,
    path: '/games',
    bodyClass: 'games-hub',
    mainClass: 'games-wrap',
    head: '<script type="module" src="/games.js"></script>',
    body: `${hero}
<section class="games-intro">
  <div>
    <p class="games-pill"><span class="dot"></span><b>${sites.length}</b> free games · <b>${here}</b> play right here · <a href="/games/daily">Today's round →</a></p>
    <h1>Free browser games<span>Find one. Play it.</span></h1>
    <p class="lede">Play in your browser. No download, no account to play. Sign in to rate, review, earn karma and climb the board.</p>
    <form class="search games-search" action="/search" method="get" role="search">
      <input name="q" type="search" placeholder="Search games, kinds, keywords" aria-label="Search games" autocomplete="off" maxlength="200" required>
      <input type="hidden" name="t" value="games">
      <button type="submit">Search</button>
    </form>
    <p class="games-actions"><a class="btn" href="/games/random">Surprise me</a> <a class="btn-ghost" href="#games-${shelves[0]?.id ?? 'puzzles'}">Browse all games</a> <a class="btn-ghost" href="/games/leaderboard">Leaderboard</a> <a class="btn-ghost" href="/games/submit">Submit a game</a></p>
  </div>
  <div class="games-stack" aria-hidden="true">${stack.map((g, i) => `<a class="tilt tilt-${i}" href="${esc(gamePath(g))}" tabindex="-1" title="${esc(g.name)}">${gameCover(g, 'lg')}</a>`).join('')}</div>
</section>
<nav class="games-tiles" aria-label="Game shelves">
${featured.length ? '  <a class="games-tile tile-featured" href="#games-featured"><b>Featured</b><span>' + featured.length + ' games</span></a>\n' : ''}${shelves.map((s) => `  <a class="games-tile tile-${s.id}" href="#games-${s.id}"><b>${esc(s.name)}</b><span>${s.games.length} games</span></a>`).join('\n')}
  <a class="games-tile tile-random" href="/games/random"><b>Surprise me</b><span>a random game</span></a>
</nav>
${featured.length ? `<section class="games-shelf games-featured" id="games-featured"><header><h2>Featured</h2><p>Makers' games, featured for life. <a href="/games/submit">Feature yours →</a></p></header><ul class="games-grid">${featured.map((g) => gameCard(g, stat(g))).join('')}</ul></section>` : ''}
<div class="games-columns">
${ranked('games-trending', 'Trending this week', 'Most upvoted, rated and talked about in the last 7 days.', trending)}
${ranked('games-top', 'Top rated', 'Best average rating from signed-in players.', topRated)}
${players}
</div>
${shelves
  .map(
    (s) => `<section class="games-shelf" id="games-${s.id}">
  <header><h2>${esc(s.name)}</h2><p>${esc(s.about)}</p></header>
  <ul class="games-grid">${s.games.map((g) => gameCard(g, stat(g))).join('')}</ul>
</section>`,
  )
  .join('\n')}
${searches.length ? `<section class="games-searches"><h2>Popular searches</h2><ul class="games-pills">${searches.map((k) => `<li><a href="/search?q=${encodeURIComponent(k)}&amp;t=games">${esc(k)}</a></li>`).join('')}</ul></section>` : ''}
<section class="games-maker">
  <div><p class="kicker">For makers</p><h2>Made a browser game?</h2><p>List it free with our badge on your page, or feature it for life for $${FEATURED_USD}. Paste its address, we fill in the rest, a person reviews it, and you earn karma.</p></div>
  <p><a class="btn btn-lg" href="/games/submit">Submit a game</a></p>
</section>
<div class="games-signup">${gamesSubscribeForm()}</div>
<p class="muted games-foot">Search for a game from any results page with the <a href="/search?q=games&amp;t=games">Games tab</a>. More browser games from other makers: <a href="https://pwamart.com/games" rel="noreferrer noopener">pwamart.com/games</a>.</p>`,
  })
}

// ---------------------------------------------------------------- the community on each game's page

export type CommunityMember = { sub: string; name: string; karma: number; level: string }
export type CommunityView = {
  stats: GameStats
  mine: { stars: number | null; upvoted: boolean }
  thread: Comment[]
  me: CommunityMember | null
  reviewers: Array<{ sub: string; name: string; karma: number; level: string; score: number }>
  notice?: string
  error?: string
  /** Badges just earned, for the toast. */
  earned?: Array<{ emoji: string; label: string }>
}

const playerHref = (sub: string) => `/games/players/${encodeURIComponent(sub)}`
const signinHref = (path: string) => `/signin?next=${encodeURIComponent(path)}`

function commentItem(c: Comment, path: string, me: CommunityMember | null, slug: string): string {
  const vote = (value: number, label: string, pressed: boolean) =>
    `<form method="post" action="/games/comments/${esc(c.id)}/vote" class="gc-vote"><input type="hidden" name="value" value="${pressed ? 0 : value}"><input type="hidden" name="back" value="${esc(path)}"><button type="submit" aria-pressed="${pressed}" aria-label="${label}" title="${label}"${!me || me.sub === c.sub ? ' disabled' : ''}>${value > 0 ? '▲' : '▼'}</button></form>`
  const body = c.removed ? '<p class="gc-body muted">[removed by its author]</p>' : `<p class="gc-body">${esc(c.body)}</p>`
  const actions = c.removed
    ? ''
    : `<div class="gc-actions">${vote(1, 'Upvote', c.mine > 0)}<span class="gc-score" title="${c.up} up, ${c.down} down">${c.score}</span>${vote(-1, me && me.karma < DOWNVOTE_KARMA ? `Downvoting opens at ${DOWNVOTE_KARMA} karma` : 'Downvote', c.mine < 0)}${
        me
          ? `<details class="gc-reply"><summary>Reply</summary><form method="post" action="/games/${esc(slug)}/comments" class="gc-form"><input type="hidden" name="parentId" value="${esc(c.id)}"><textarea name="body" rows="3" maxlength="2000" required aria-label="Your reply"></textarea><button type="submit" class="btn-ghost">Reply</button></form></details>`
          : `<a class="gc-link" href="${esc(signinHref(`${path}#c-${c.id}`))}">Sign in to reply</a>`
      }${me?.sub === c.sub ? `<form method="post" action="/games/comments/${esc(c.id)}/remove" class="gc-vote"><input type="hidden" name="back" value="${esc(path)}"><button type="submit" class="gc-link">Remove</button></form>` : ''}</div>`
  const inner = `<div class="gc-meta"><a href="${esc(playerHref(c.sub))}">${esc(c.name)}</a> <span class="gc-level">${esc(c.authorLevel)}</span> <span class="muted">${c.authorKarma.toLocaleString('en-US')} karma · ${esc(ago(c.createdAt))}</span></div>${body}${actions}`
  const replies = c.replies.length ? `<ol class="gc-thread">${c.replies.map((r) => commentItem(r, path, me, slug)).join('')}</ol>` : ''
  return `<li class="gc-comment${c.folded ? ' is-folded' : ''}" id="c-${esc(c.id)}">${c.folded ? `<details><summary>Folded: scored ${c.score}. Show it</summary>${inner}</details>` : inner}${replies}</li>`
}

/** Ratings, upvotes, reviews and comments for one game, shown on its page. */
export function gameCommunitySection(game: GameSite, path: string, v: CommunityView): string {
  const slug = gameSlug(game)
  const s = v.stats
  const take = v.me
    ? `<div class="gc-take">
  <form method="post" action="/games/${esc(slug)}/rate" class="gc-rate">
    <fieldset class="stars-input"><legend>Your rating${v.mine.stars ? `: ${v.mine.stars} of 5` : ''}</legend>${[5, 4, 3, 2, 1].map((n) => `<input type="radio" id="star-${n}" name="stars" value="${n}"${v.mine.stars === n ? ' checked' : ''} required><label for="star-${n}" title="${n} star${n > 1 ? 's' : ''}">★</label>`).join('')}</fieldset>
    <button type="submit" class="btn-ghost">${v.mine.stars ? 'Change rating' : 'Rate it'}</button>
  </form>
  <form method="post" action="/games/${esc(slug)}/upvote" class="gc-up"><input type="hidden" name="on" value="${v.mine.upvoted ? 0 : 1}"><button type="submit" class="gc-upvote${v.mine.upvoted ? ' is-on' : ''}" aria-pressed="${v.mine.upvoted}">▲ ${v.mine.upvoted ? 'Upvoted' : 'Upvote'}</button></form>
  <p class="gc-me">Signed in as <a href="${esc(playerHref(v.me.sub))}">${esc(v.me.name)}</a> · <b>${v.me.karma.toLocaleString('en-US')} karma</b> · ${esc(v.me.level)}</p>
</div>`
    : `<div class="gc-take gc-signin"><p><b>Rate it, upvote it, review it.</b> Every rating and review earns karma, badges and a place on the <a href="/games/leaderboard">leaderboard</a>.</p><p><a class="btn" href="${esc(signinHref(`${path}#community`))}">Sign in with CoinPay</a> <span class="muted">or from a terminal: <code>pit login</code>, then <code>pit games rate ${esc(slug)} 5</code></span></p></div>`
  const toast = v.earned?.length ? `<p class="gc-toast" role="status">New badge${v.earned.length > 1 ? 's' : ''}: ${v.earned.map((b) => `${esc(b.emoji)} ${esc(b.label)}`).join(', ')}</p>` : ''
  return `<section class="game-community" id="community">
<div class="gc-summary">
  <div class="gc-big"><b>${s.rating !== null ? s.rating.toFixed(1) : '–'}</b><span class="gc-stars" aria-label="${s.rating ?? 0} out of 5">${s.rating !== null ? starsText(s.rating) : '☆☆☆☆☆'}</span><span>${s.ratings} rating${s.ratings === 1 ? '' : 's'}</span></div>
  <div class="gc-big"><b>▲ ${s.upvotes}</b><span>upvote${s.upvotes === 1 ? '' : 's'}</span></div>
  <div class="gc-big"><b>${s.comments}</b><span>comment${s.comments === 1 ? '' : 's'}</span></div>
</div>
${toast}${v.notice ? `<p class="notice" role="status">${esc(v.notice)}</p>` : ''}${v.error ? `<p class="notice notice-error" role="alert">${esc(v.error)}</p>` : ''}
${take}
<div class="gc-layout">
<div>
<h2 id="comments">Reviews and comments</h2>
${v.me ? `<form method="post" action="/games/${esc(slug)}/comments" class="gc-form gc-new"><label for="gc-body">Write a review <span class="muted">(${KARMA.review} karma for your first review of a game, 40 characters or more)</span></label><textarea id="gc-body" name="body" rows="4" maxlength="2000" required placeholder="What is it like to play? What should a new player know?"></textarea><button type="submit" class="btn">Post</button></form>` : ''}
${v.thread.length ? `<ol class="gc-thread gc-root">${v.thread.map((c) => commentItem(c, path, v.me, slug)).join('')}</ol>` : `<p class="muted">No reviews yet. ${v.me ? 'Be the first: it earns the First review badge.' : `<a href="${esc(signinHref(`${path}#community`))}">Sign in</a> and be the first.`}</p>`}
</div>
<aside class="gc-aside">
${v.reviewers.length ? `<h3>Top reviewers</h3><ol class="karma-mini">${v.reviewers.map((r) => `<li><a href="${esc(playerHref(r.sub))}">${esc(r.name)}</a><span class="gc-level">${esc(r.level)}</span><b>${r.score >= 0 ? '+' : ''}${r.score}</b></li>`).join('')}</ol>` : ''}
<h3>Karma</h3>
<ul class="karma-rules"><li>Rate a game <b>+${KARMA.rate}</b></li><li>Upvote a game <b>+${KARMA.upvote}</b></li><li>First review of a game <b>+${KARMA.review}</b></li><li>Comment or reply <b>+${KARMA.reply}</b></li><li>Your comment upvoted <b>+${KARMA.commentUpvoted}</b></li><li>Your game listed <b>+${KARMA.gameApproved}</b></li></ul>
<p><a href="/games/karma">How karma works</a> · <a href="/games/leaderboard">Leaderboard</a></p>
</aside>
</div>
</section>`
}

/** pit.world/games/<slug> for a game played on its own site (and every approved maker's game). */
export function gameLandingPage(game: GameSite, others: GameSite[], community: string): string {
  const path = gamePath(game)
  const more = others.filter((g) => g.url !== game.url).slice(0, 4)
  return docPage({
    title: `${game.name}: play, rate and review · pit.world games`,
    description: `${game.about} Play it free, read reviews, rate it and earn karma on pit.world games.`,
    path,
    bodyClass: 'games-hub',
    mainClass: 'games-wrap',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; ${esc(game.name)}</p>
<section class="games-hero game-landing">
  <a class="games-hero-art" href="${esc(game.url)}" tabindex="-1">${gameCover(game, 'xl')}</a>
  <div class="games-hero-text">
    <p class="kicker">${game.featured ? 'Featured · ' : ''}${esc(game.kind)}</p>
    <h1>${esc(game.name)}</h1>
    <p class="game-meta">${esc(game.host)}</p>
    <p class="lede">${esc(game.about)}</p>
    <p class="games-actions"><a class="btn btn-lg" href="${esc(game.url)}" rel="noopener">${esc(playLabel(game))}</a> <a class="btn-ghost" href="#community">Rate and review</a></p>
  </div>
</section>
${community}
${more.length ? `<section class="games-shelf"><header><h2>More games</h2><p><a href="/games">All games →</a></p></header><ul class="games-grid">${more.map((g) => gameCard(g)).join('')}</ul></section>` : ''}`,
  })
}

// ---------------------------------------------------------------- leaderboard, players, karma

export function gameLeaderboardPage(top: Top, view: { board: string; period: string; me?: { name: string; rank: number | null; display: string } | null }): string {
  const boards = top.sides.flatMap((s) => s.boards)
  const periodName: Record<string, string> = { week: 'This week', month: 'This month', all: 'All time', day: 'Today' }
  const tab = (href: string, label: string, on: boolean) => `<a href="${esc(href)}"${on ? ' aria-current="page" class="is-on"' : ''}>${esc(label)}</a>`
  return docPage({
    title: `${top.board.label} · pit.world games leaderboard`,
    description: 'The pit.world games leaderboard: karma, reviews, ratings, upvotes and streaks, by week, month and all time. Earn badges and climb it.',
    path: '/games/leaderboard',
    bodyClass: 'games-hub',
    mainClass: 'games-wrap',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; Leaderboard</p>
<h1>Leaderboard</h1>
<p class="lede">Karma comes from rating, reviewing and being upvoted. <a href="/games/karma">How karma works →</a></p>
<nav class="lb-tabs" aria-label="Boards">${boards.map((b) => tab(`/games/leaderboard?board=${b.id}&period=${view.period}`, b.label, b.id === top.board.id)).join('')}</nav>
<nav class="lb-tabs lb-periods" aria-label="Period">${top.periods.map((p) => tab(`/games/leaderboard?board=${top.board.id}&period=${p}`, periodName[p] ?? p, p === top.period)).join('')}</nav>
${view.me ? `<p class="gc-me">You: <b>${view.me.rank ? `#${view.me.rank}` : 'not ranked yet'}</b> · ${esc(view.me.display)}</p>` : ''}
${top.rows.length ? `<ol class="lb-table">${top.rows.map((r) => `<li><span class="rank-n">${r.rank ?? '–'}</span><a href="${esc(playerHref(r.id))}">${esc(r.name)}</a><span class="karma-badges">${r.badges.slice(0, 6).map((b) => `<span title="${esc(b.label)}">${esc(b.emoji)}</span>`).join('')}</span>${r.streak > 1 ? `<span class="lb-streak" title="${r.streak}-day streak">🔥 ${r.streak}</span>` : '<span></span>'}<b>${esc(r.display)}</b></li>`).join('')}</ol>` : '<p class="muted">Nobody on this board yet. Sign in, rate a game and you are on it.</p>'}
<p><a href="/games">Back to the games</a></p>`,
  })
}

export function gamePlayerPage(p: { sub: string; name: string; karma: number; level: { name: string; min: number; next: { name: string; min: number } | null }; profile: Profile | null; recent: Array<{ slug: string; id: string; body: string; createdAt: number }> }, gameName: (slug: string) => string, isMe: boolean): string {
  const earned = new Map((p.profile?.badges ?? []).map((b) => [b.id, b]))
  const ranks = p.profile?.ranks ?? {}
  const rank = (board: string) => ranks[board]?.week ?? ranks[board]?.all
  return docPage({
    title: `${p.name} · pit.world games`,
    description: `${p.name}: ${p.karma} karma, ${p.level.name} on pit.world games.`,
    path: playerHref(p.sub),
    noindex: true,
    bodyClass: 'games-hub',
    mainClass: 'games-wrap games-player',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; <a href="/games/leaderboard">Players</a> &gt; ${esc(p.name)}</p>
<h1>${esc(p.name)}${isMe ? ' <span class="muted">(you)</span>' : ''}</h1>
<div class="gc-summary">
  <div class="gc-big"><b>${p.karma.toLocaleString('en-US')}</b><span>karma</span></div>
  <div class="gc-big"><b>${esc(p.level.name)}</b><span>level</span></div>
  <div class="gc-big"><b>${p.profile?.streak ?? 0}</b><span>day streak (best ${p.profile?.bestStreak ?? 0})</span></div>
  <div class="gc-big"><b>${rank('karma') ? `#${rank('karma')}` : '–'}</b><span>karma rank</span></div>
</div>
${p.level.next ? `<p class="level-progress"><label for="lvl">${p.level.next.min - p.karma} karma to ${esc(p.level.next.name)}</label><progress id="lvl" max="${p.level.next.min - p.level.min}" value="${Math.max(0, p.karma - p.level.min)}"></progress></p>` : '<p>Top level reached: Hall of Fame.</p>'}
<h2>Badges</h2>
<ul class="badge-grid">${GAME_BADGES.map((b) => `<li class="${earned.has(b.id) ? 'is-earned' : 'is-locked'}"><span class="badge-emoji">${esc(b.emoji ?? '🏅')}</span><b>${esc(b.label ?? b.id)}</b><span>${esc(b.describe ?? '')}</span></li>`).join('')}</ul>
<h2>Recent comments</h2>
${p.recent.length ? `<ul class="games-more">${p.recent.map((r) => `<li><a href="/games/${esc(r.slug)}#c-${esc(r.id)}">${esc(gameName(r.slug))}</a> <span class="muted">${esc(ago(r.createdAt))}</span><br>${esc(r.body.slice(0, 200))}${r.body.length > 200 ? '…' : ''}</li>`).join('')}</ul>` : '<p class="muted">No comments yet.</p>'}`,
  })
}

export function gameKarmaPage(): string {
  const rows: Array<[string, number]> = [
    ['Rate a game (once per game)', KARMA.rate],
    ['Upvote a game (once per game)', KARMA.upvote],
    ['Your first review of a game (40 characters or more)', KARMA.review],
    ['A comment or reply', KARMA.reply],
    ['Someone upvotes your comment', KARMA.commentUpvoted],
    ['Someone downvotes your comment', KARMA.commentDownvoted],
    ['A game you submitted is listed', KARMA.gameApproved],
    ['You feature a game', KARMA.featured],
  ]
  return docPage({
    title: 'Karma, levels and badges · pit.world games',
    description: 'How karma works on pit.world games: what earns it, the levels from Newcomer to Hall of Fame, and every badge.',
    path: '/games/karma',
    bodyClass: 'games-hub',
    mainClass: 'games-wrap games-submit-wrap',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; Karma</p>
<h1>Karma</h1>
<p class="lede">Karma is your standing on pit.world games. You earn it by playing your part: rating, reviewing, and writing things other players upvote. It ranks you on the <a href="/games/leaderboard">leaderboard</a>, raises your level and unlocks badges.</p>
<h2>What earns it</h2>
<table class="karma-table"><tbody>${rows.map(([what, n]) => `<tr><td>${esc(what)}</td><td><b>${n > 0 ? '+' : ''}${n}</b></td></tr>`).join('')}</tbody></table>
<p class="muted">Karma from your own posts is capped at 30 a day; votes from other players are not. Undoing and redoing a rating or upvote never earns twice.</p>
<h2>Levels</h2>
<ol class="karma-levels">${LEVELS.map((l) => `<li><b>${esc(l.name)}</b> <span class="muted">${l.min}+ karma</span></li>`).join('')}</ol>
<h2>What karma unlocks</h2>
<ul><li>Downvoting comments opens at ${DOWNVOTE_KARMA} karma (upvoting is open to everyone signed in).</li><li>Your level shows beside your name on every comment.</li><li>Comments that fall to ${FOLD_SCORE} are folded away.</li></ul>
<h2>Badges</h2>
<ul class="badge-grid">${GAME_BADGES.map((b) => `<li class="is-earned"><span class="badge-emoji">${esc(b.emoji ?? '🏅')}</span><b>${esc(b.label ?? b.id)}</b><span>${esc(b.describe ?? '')}</span></li>`).join('')}</ul>
<p><a class="btn" href="/games">Play and earn</a> <a class="btn-ghost" href="/games/leaderboard">Leaderboard</a></p>`,
  })
}

// ---------------------------------------------------------------- submitting and owning games

export type GameSubmitView = {
  values?: { url?: string; name?: string; about?: string; kind?: string; email?: string; tier?: string }
  errors?: Record<string, string>
  notice?: string
  prefilled?: 'ai' | 'page'
  /** Who is signed in; null shows the sign-in step instead of the form. */
  me?: { name: string } | null
}

/** pit.world/games/submit: a signed-in account submits a browser game, free with our badge or featured for $9. */
export function gameSubmitPage(kinds: readonly string[], view: GameSubmitView = {}): string {
  const v = view.values ?? {}
  const e = view.errors ?? {}
  const err = (k: string) => (e[k] ? `<p class="field-error" id="err-${k}">${esc(e[k])}</p>` : '')
  const aria = (k: string) => (e[k] ? ` aria-invalid="true" aria-describedby="err-${k}"` : '')
  const tier = v.tier === 'featured' ? 'featured' : 'free'
  const form = view.me
    ? `<form class="game-submit" method="post" action="/games/submit" data-game-submit novalidate>
  <p class="gc-me">Submitting as <b>${esc(view.me.name)}</b>. Your game, its karma and its badge go on this account.</p>
  <label for="gs-url">Where it plays</label>
  <div class="game-submit-row">
    <input id="gs-url" name="url" type="url" inputmode="url" placeholder="https://yourgame.example" value="${esc(v.url ?? '')}" maxlength="500" required${aria('url')}>
    <button type="submit" name="intent" value="prefill" class="btn-ghost" data-prefill formnovalidate>Fill in from the page</button>
  </div>
  ${err('url')}
  <p class="muted" data-prefill-status role="status" aria-live="polite">${view.prefilled === 'ai' ? 'Filled in from the page with AI. Check it over.' : view.prefilled === 'page' ? 'Filled in from the page. Check it over.' : ''}</p>
  <label for="gs-name">Name</label>
  <input id="gs-name" name="name" type="text" value="${esc(v.name ?? '')}" maxlength="80" required${aria('name')}>
  ${err('name')}
  <label for="gs-about">One line about it</label>
  <textarea id="gs-about" name="about" rows="3" maxlength="280" required${aria('about')}>${esc(v.about ?? '')}</textarea>
  ${err('about')}
  <label for="gs-kind">Kind</label>
  <select id="gs-kind" name="kind" required${aria('kind')}><option value="">Pick one</option>${kinds.map((k) => `<option${k === v.kind ? ' selected' : ''}>${esc(k)}</option>`).join('')}</select>
  ${err('kind')}
  <fieldset class="tier-pick"${aria('tier')}><legend>How to list it</legend>
    <label class="tier"><input type="radio" name="tier" value="free"${tier === 'free' ? ' checked' : ''}><span><b>Free</b> Put our badge on your game's page, linking back to its pit.world page. We check it before review and daily after; take it down and the listing goes.</span></label>
    <label class="tier"><input type="radio" name="tier" value="featured"${tier === 'featured' ? ' checked' : ''}><span><b>Featured, $${FEATURED_USD} once, for life</b> No badge needed. A Featured ribbon, the Featured shelf, turns as Today's pick, and +${KARMA.featured} karma. Paid by CoinPay invoice.</span></label>
  </fieldset>
  ${err('tier')}
  <label for="gs-email">Your email <span class="muted">(required, never shown)</span></label>
  <input id="gs-email" name="email" type="email" autocomplete="email" value="${esc(v.email ?? '')}" maxlength="254" required${aria('email')}>
  ${err('email')}
  <input class="hp" name="website" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">
  <p><button type="submit" name="intent" value="submit" class="btn btn-lg">Submit the game</button></p>
</form>`
    : `<div class="gc-take gc-signin"><p><b>Sign in to submit a game.</b> Your game, the karma it earns (+${KARMA.gameApproved} when it is listed) and its badge belong to your pit.world account.</p><p><a class="btn btn-lg" href="${esc(signinHref('/games/submit'))}">Sign in with CoinPay</a> <span class="muted">or from a terminal: <code>pit login</code></span></p></div>`
  return docPage({
    title: 'Submit a browser game to pit.world/games',
    description: `Made a browser game? List it on pit.world/games free with our badge, or featured for life for $${FEATURED_USD}. Paste its address, we fill in the rest, a person reviews it.`,
    path: '/games/submit',
    bodyClass: 'games-hub',
    mainClass: 'games-wrap games-submit-wrap',
    head: '<script type="module" src="/games-submit.js"></script>',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; Submit a game</p>
<h1>Submit a browser game</h1>
<p class="lede">Paste the address where it plays and we read the page to fill in the rest; change anything before you send it. We email you a link to confirm, then the game waits for its badge (free) or its $${FEATURED_USD} (featured), then a person reviews it. Track it all on <a href="/games/mine">My games</a>.</p>
${view.notice ? `<p class="notice" role="status">${esc(view.notice)}</p>` : ''}
${form}
<p class="muted">We use the email only to confirm the submission and to tell you how it goes. Games must play in a browser at a public https address. From a script, signed in with <code>pit login</code>: <code>POST /api/games/submit</code> with <code>url</code>, <code>name</code>, <code>about</code>, <code>kind</code>, <code>email</code> and <code>tier</code>; <code>GET /api/games/prefill?url=…</code> suggests the fields.</p>`,
  })
}

/** After a submission, and after its confirmation link. */
export function gameSubmitDonePage(state: 'sent' | 'confirmed' | 'expired', name?: string): string {
  const copy = {
    sent: ['Check your email', `We sent a confirmation link${name ? ` for ${esc(name)}` : ''}. Click it within 48 hours; then add the badge or pay the featured listing from <a href="/games/mine">My games</a>.`],
    confirmed: ['Email confirmed', `${name ? esc(name) : 'Your game'} is confirmed. Next: add the badge or pay the featured listing on <a href="/games/mine">My games</a>, and a person reviews it.`],
    expired: ['That link has expired', 'Confirmation links work once and last 48 hours. Submit the game again and we send a new one.'],
  }[state]
  return docPage({
    title: `${copy[0]} · pit.world games`,
    description: 'Submitting a game to pit.world/games.',
    path: '/games/submit',
    noindex: true,
    bodyClass: 'games-hub',
    mainClass: 'games-wrap games-submit-wrap',
    body: `<h1>${copy[0]}</h1>
<p class="lede">${copy[1]}</p>
<p class="games-actions"><a class="btn" href="/games/mine">My games</a> <a class="btn-ghost" href="/games">Back to the games</a></p>`,
  })
}

const STATUS_LABEL: Record<string, string> = {
  unconfirmed: 'Confirm your email',
  waiting: 'Waiting for the badge or payment',
  pending: 'In review',
  approved: 'Listed',
  rejected: 'Not accepted',
  unlisted: 'Unlisted: badge missing',
}

/** pit.world/games/mine: the signed-in account's games, their badges and the featured upgrade. */
export function myGamesPage(rows: Submission[], view: { notice?: string; error?: string; checkout: boolean; site?: string }): string {
  const site = view.site ?? SITE
  const item = (s: Submission) => {
    const needsBadge = !s.featured && s.status !== 'rejected'
    const badge = needsBadge
      ? `<details class="mine-badge"${s.status === 'waiting' || s.status === 'unlisted' ? ' open' : ''}><summary>Your badge${s.badge_at ? ` · seen ${esc(ago(s.badge_at))}` : ' · not seen yet'}</summary>
  <p>Paste this into ${esc(s.url)}'s HTML (not added by script), then check it:</p>
  <p class="badge-preview"><img src="/games/badge/${esc(s.slug)}.svg" alt="" width="180" height="40"></p>
  <textarea readonly rows="3" aria-label="Badge HTML">${esc(badgeSnippet(s.slug, s.name, site))}</textarea>
  <form method="post" action="/games/mine/${esc(s.id)}/badge"><button type="submit" class="btn-ghost"${s.status === 'unconfirmed' ? ' disabled' : ''}>Check my badge</button></form>
</details>`
      : ''
    const feature =
      !s.featured && s.status !== 'rejected' && s.status !== 'unconfirmed'
        ? `<form method="post" action="/games/mine/${esc(s.id)}/feature" class="mine-feature"><button type="submit" class="btn"${view.checkout ? '' : ' disabled'}>Feature it for life: $${FEATURED_USD}</button>${view.checkout ? '' : ' <span class="muted">Checkout is unavailable right now.</span>'}</form>`
        : ''
    return `<li class="mine-item status-${esc(s.status)}">
  <div class="mine-head"><b>${s.status === 'approved' ? `<a href="/games/${esc(s.slug)}">${esc(s.name)}</a>` : esc(s.name)}</b>${s.featured ? ' <span class="ribbon-inline">Featured</span>' : ''} <span class="status-pill">${esc(STATUS_LABEL[s.status] ?? s.status)}</span></div>
  <p class="muted">${esc(s.url)} · ${esc(s.kind)} · ${s.tier === 'featured' ? `featured ($${FEATURED_USD})` : 'free with badge'}${s.badge_misses ? ` · badge missed ${s.badge_misses} check${s.badge_misses > 1 ? 's' : ''}` : ''}</p>
  ${badge}${feature}
</li>`
  }
  return docPage({
    title: 'My games · pit.world games',
    description: 'Your submitted games on pit.world: status, badge and featured listing.',
    path: '/games/mine',
    noindex: true,
    bodyClass: 'games-hub',
    mainClass: 'games-wrap games-submit-wrap',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; My games</p>
<h1>My games</h1>
${view.notice ? `<p class="notice" role="status">${esc(view.notice)}</p>` : ''}${view.error ? `<p class="notice notice-error" role="alert">${esc(view.error)}</p>` : ''}
${rows.length ? `<ul class="mine-list">${rows.map(item).join('')}</ul>` : '<p class="muted">No games yet.</p>'}
<p class="games-actions"><a class="btn" href="/games/submit">Submit a game</a> <a class="btn-ghost" href="/games">Back to the games</a></p>`,
  })
}

/** The badge makers put on their game pages: a small SVG (our own, static, no script). */
export function gameBadgeSvg(name: string): string {
  const x = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
  const label = name.length > 22 ? `${name.slice(0, 21)}…` : name
  return `<svg xmlns="http://www.w3.org/2000/svg" width="180" height="40" viewBox="0 0 180 40" role="img" aria-label="${x(name)} on pit.world games"><rect width="180" height="40" rx="9" fill="#0c0917"/><rect x="1" y="1" width="178" height="38" rx="8" fill="none" stroke="#a6ff1a" stroke-opacity=".6"/><circle cx="20" cy="20" r="10" fill="none" stroke="#a6ff1a" stroke-width="2"/><path d="M14 22c2 4 10 4 12 0" fill="none" stroke="#a6ff1a" stroke-width="2" stroke-linecap="round"/><circle cx="23.5" cy="16.5" r="1.6" fill="#a6ff1a"/><path d="M14.5 16.5h3.5" stroke="#a6ff1a" stroke-width="2" stroke-linecap="round"/><text x="38" y="17" fill="#a29bbd" font-family="ui-monospace,Menlo,monospace" font-size="9">PLAY ON PIT.WORLD</text><text x="38" y="30" fill="#f1eefb" font-family="system-ui,sans-serif" font-size="12" font-weight="700">${x(label)}</text></svg>`
}

/**
 * pit.world/games/shot/<slug>: what the screenshot worker loads for a cover. The game alone, already
 * started (game-kit.js autostarts on data-autostart), no site chrome, noindex.
 */
export function gameShotPage(game: GameSite): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="dark">
<title>${esc(game.name)} · pit.world games</title>
<link rel="stylesheet" href="${STYLE_URL}">
<script type="module" src="/game-${esc(game.slug)}.js"></script>
</head>
<body class="game-shot-page" data-autostart>
<main>
<p class="kicker">${esc(game.kind)} · pit.world</p>
<h1>${esc(game.name)}</h1>
<section class="games-play arcade" data-game="${esc(game.slug)}">
  <p data-game-status role="status">Loading…</p>
  <div class="games-content" data-game-area></div>
  <p class="muted" data-game-best hidden></p>
</section>
</main>
</body>
</html>`
}

/** pit.world/games/<slug>: one arcade game (public/game-<slug>.js on public/game-kit.js), its best score, the community and the opt-in. */
export function gamePlayPage(game: GameSite, others: GameSite[], community = ''): string {
  const more = others.filter((g) => g.url !== game.url).slice(0, 4)
  return docPage({
    title: `${game.name}: a free daily game · pit.world games`,
    description: `${game.about} Free, no account to play. Rate it, review it and earn karma.`,
    path: `/games/${game.slug}`,
    bodyClass: 'games-hub',
    mainClass: 'games-wrap',
    head: `<script type="module" src="/game-${esc(game.slug)}.js"></script><script type="module" src="/games.js"></script>`,
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; ${esc(game.name)}</p>
<h1>${esc(game.name)}</h1>
<p class="lede">${esc(game.about)}</p>
<section class="games-play arcade" data-game="${esc(game.slug)}" id="play">
  <p class="muted">${esc(game.kind)} · today's puzzle is the same for everyone. ${esc(game.howTo ?? '')}</p>
  <p data-game-status role="status" aria-live="polite">Loading…</p>
  <div class="games-content" data-game-area><noscript><p>Turn on JavaScript to play. You can still get the daily game by email below.</p></noscript></div>
  <p class="muted" data-game-best></p>
</section>
${community}
${gamesSubscribeForm()}
${more.length ? `<section class="games-shelf"><header><h2>More games</h2><p><a href="/games">All games →</a></p></header><ul class="games-grid">${more.map((g) => gameCard(g)).join('')}</ul></section>` : ''}`,
  })
}

/** pit.world/games/daily: today's round, its leaderboard, the community and the opt-in. public/games.js plays it against /api/games. */
export function dailyRoundPage(topic?: string, community = ''): string {
  return docPage({
    title: 'The Daily Round: ten trivia questions a day · pit.world games',
    description: 'Ten original trivia questions, one fresh round a day, and a daily leaderboard. Rate it, review it, earn karma, and get the daily round by email.',
    path: '/games/daily',
    bodyClass: 'games-hub',
    mainClass: 'games-wrap',
    head: '<script type="module" src="/games.js"></script>',
    body: `<p class="dir-crumbs"><a href="/games">Games</a> &gt; The Daily Round</p>
<h1>The Daily Round</h1>
<section class="games-play" data-pf-games data-site="pit.world" id="play">
  <p class="lede" data-game-topic>${topic ? `Today's theme: ${esc(topic)}` : 'Ten questions, a few minutes, a fresh round every day.'}</p>
  <p data-game-status role="status" aria-live="polite">Loading today's round…</p>
  <div class="games-content" data-game-content><noscript><p>Turn on JavaScript to play the daily round. You can still get it by email below.</p></noscript></div>
</section>
<h2>Today's leaderboard</h2>
<ol class="games-board" data-game-leaderboard><li>Loading the board…</li></ol>
${community}
${gamesSubscribeForm()}
<p><a href="/games">All games on pit.world →</a></p>`,
  })
}

/** The ring's feeds as OPML, for a feed reader. */
export function ringOpml(sites: RingSite[]): string {
  const x = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
  return `<?xml version="1.0" encoding="utf-8"?>
<opml version="2.0">
<head><title>The pit.world ring</title><ownerId>https://pit.world/ring</ownerId></head>
<body>
${sites
  .filter((s) => s.feed)
  .map((s) => `<outline type="rss" text="${x(s.name)}" title="${x(s.name)}" xmlUrl="${x(s.feed)}" htmlUrl="${x(`https://${s.name}/`)}"/>`)
  .join('\n')}
</body>
</opml>
`
}

/** /admin/subscribers: newsletter signups per Profullstack property, and the confirmed list (filter with ?site=). */
export function subscribersAdminPage(
  properties: Array<{ source: string; confirmed: number; pending: number }>,
  subscribers: Array<{ email: string; confirmed_at: number; source: string; sources: string[] }>,
  o: { total: number; pending: number; site?: string },
): string {
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10)
  const rows = properties
    .map((p) => `<tr><td><a href="/admin/subscribers?site=${encodeURIComponent(p.source)}">${esc(p.source)}</a></td><td>${p.confirmed}</td><td>${p.pending}</td></tr>`)
    .join('')
  const list = subscribers.map((s) => `<tr><td>${esc(s.email)}</td><td>${day(s.confirmed_at)}</td><td>${esc(s.sources.join(', '))}</td></tr>`).join('')
  const csv = `/api/admin/subscribers.csv${o.site ? `?site=${encodeURIComponent(o.site)}` : ''}`
  return layout({
    title: 'Newsletter subscribers · pit.world admin',
    description: 'Newsletter signups by property.',
    path: '/admin/subscribers',
    bodyClass: 'doc',
    noindex: true,
    track: false,
    body: `<main class="prose">
<h1>Newsletter subscribers</h1>
<p>${o.total} confirmed, ${o.pending} waiting on their confirmation email (48 h). A signup's property is the site whose footer form (or page) it came from. <a href="${csv}">Download CSV</a>${o.site ? ` · <a href="/admin/subscribers">All properties</a>` : ''}</p>
<h2>By property</h2>
<table class="facts"><tr><th>Property</th><th>Confirmed</th><th>Pending</th></tr>${rows || '<tr><td colspan="3">No signups yet.</td></tr>'}</table>
<h2>${o.site ? `Confirmed from ${esc(o.site)}` : 'Confirmed'} (${subscribers.length})</h2>
<table class="facts"><tr><th>Email</th><th>Confirmed</th><th>Properties</th></tr>${list || '<tr><td colspan="3">None.</td></tr>'}</table>
</main>`,
  })
}
