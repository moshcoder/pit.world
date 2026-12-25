/**
 * The pit.world web ring: sites that carry the same thin bar (or three links), so a visitor can walk
 * from one to the next.
 *
 * Two kinds of member. The core sites below, pit.world and the Moshpit sites it was started with; and
 * every business listing claimed on pit.world, which joins the ring the moment it is claimed (its owner
 * can opt out from the edit page). Ring order is core first, then listings in the order they joined.
 *
 * pit.world is the source of truth. Member sites read /api/ring and draw the bar themselves
 * (server-side, so it works with JavaScript off and needs no CSP exception); /ring/next, /ring/prev and
 * /ring/random are plain redirects for a site that would rather paste three static links.
 *
 * A Moshpit name only opens for a visitor on Moshpit DNS. Everyone else gets the whole site through
 * pit.world's proxy, https://<name>.pit.world/ (src/proxy.ts).
 *
 * The same ring is mirrored to rssamplifier.com as an OpenWebring ring of feeds (ring-sync.ts).
 */
// Its own escaper, so html.ts can import this module without a cycle.
const ESC: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const esc = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, (c) => ESC[c]!)

export const proxyUrl = (name: string) => `https://${name}.pit.world/`
export const RING_HOME = 'https://pit.world/ring'
/** The mirror of this ring on rssamplifier.com, where members' feeds are read. */
export const RSS_RING = 'https://rssamplifier.com/ring/pit-world'

export type RingSite = {
  /** The hostname, which is also the site's id in the ring. */
  name: string
  /** One line on what it is. */
  about: string
  /** True for a Moshpit name, which needs Moshpit DNS (or the pit.world proxy) to open. */
  moshpit: boolean
  /** True when the site is in the ring because its listing was claimed on pit.world. */
  listing?: boolean
  /** Its RSS/Atom feed, when it has one. */
  feed?: string
  /** Phrases people search for it by, beyond its name and about line (search promo boxes, featured.ts). */
  keywords?: string[]
}

/** A claimed listing, as the ring sees it (Listings.ringMembers()). */
export type ListingMember = { domain: string; name: string; description: string; moshpitOnly: boolean; feed: string }

/** The core of the ring, always first, in this order. */
export const RING: RingSite[] = [
  { name: 'pit.world', keywords: ['private search', 'search engine', 'moshpit'], about: 'Private search and the front door of the Moshpit network.', moshpit: false, feed: 'https://pit.world/b/feed.xml' },
  { name: 'seo.rank', keywords: ['seo audit', 'seo checker', 'on-page seo'], about: 'Free, open-source on-page SEO audit. API, CLI and MCP.', moshpit: true },
  { name: 'family.ancestry', keywords: ['family tree', 'genealogy', 'gedcom', 'ancestry'], about: 'Your family tree, on your own name. Import GEDCOM, share by link.', moshpit: true },
  { name: 'pay.agent', keywords: ['crypto payments', 'payment link', 'get paid', 'venmo'], about: 'Get paid in crypto with one link. Sign in with CoinPay; people and agents pay you by name.', moshpit: true },
  { name: 'built.indie', keywords: ['launch', 'indie hackers', 'product hunt', 'upvote'], about: 'Launch your indie product with one URL. We fetch the rest; people upvote; you get a badge.', moshpit: true, feed: 'https://built.indie.pit.world/feed.xml' },
  { name: 'deadman.switch', keywords: ["dead man's switch", 'dead mans switch', 'crypto inheritance'], about: "A dead man's switch for your crypto. Seal where the keys are; if you stop checking in, your people get it.", moshpit: true },
  { name: 'watch.wallet', keywords: ['wallet alerts', 'wallet tracker', 'whale alert', 'price alert'], about: 'Know the second your wallet moves: any address on Bitcoin, Ethereum, Base, Polygon or Solana, or a price.', moshpit: true },
  { name: 'resident.alerts', keywords: ['911', 'police scanner', 'police radio', 'crime map', 'incidents'], about: 'Live 911 incidents near you on a map, push alerts for your places, and the police radio for your county.', moshpit: true },
  { name: 'search.peptides', keywords: ['peptides', 'peptide vendors', 'bpc-157'], about: 'Every research-peptide vendor and listing: price per mg, independent lab results, how to reach them.', moshpit: true },
  { name: 'auto.hacker', keywords: ['pentest', 'penetration test', 'security scan', 'vulnerability scan'], about: 'Authorized, non-destructive website pentests \u2014 for sites you have proven you own. Web, API, CLI, MCP, TUI.', moshpit: true },
  { name: 'ad.network.pit.world', keywords: ['advertising', 'ad network', 'crypto ads', 'monetize'], about: 'Run ads, or earn from your site, in crypto. Paste a link and a budget, or one tag and a wallet.', moshpit: false },
  { name: 'group.call.pit.world', about: 'A party line for people and AI agents. Make a room, get a four-digit code, everyone dials one number.', moshpit: false, keywords: ['conference call', 'group call', 'party line', 'dial in', 'phone call'] },
  { name: 'offtherecord.podcast', about: 'Off The Record: a Silicon Valley veteran programmer on fleet engineering, agentic coding bots and building a new internet.', moshpit: true, feed: 'https://offtherecord.podcast.pit.world/feed.xml', keywords: ['off the record', 'otr', 'podcast', 'interview', 'agentic coding'] },
  { name: 'live.streaming', about: 'Radio and TV stations, live now: AI-composed music, tracks shared by listeners, and more.', moshpit: true, keywords: ['radio', 'live tv', 'stations', 'stream'] },
  { name: 'pics.collage', about: 'Make photo collages on your phone: grids, freestyle, stickers, text and backgrounds. Free, no account, works offline.', moshpit: true, keywords: ['collage', 'photo grid', 'photo editor'] },
  { name: 'my.ip', about: 'Your public IPv4 and IPv6 in one answer, as text or JSON. curl -L my.ip.pit.world', moshpit: true, keywords: ['my ip', 'what is my ip', 'ip address', 'ipv6', 'ipv4'] },
  { name: 'auctions.pit.world', about: 'Art Auctions House: a public gallery for art and artists. Add a photo of your piece and the story behind it.', moshpit: false, keywords: ['auction', 'auctions', 'art auction', 'art auctions', 'art gallery', 'sell art'] },
  { name: 'mums.flower', about: "Flowers for moms: remember her birthday and Mother's Day, learn what flowers mean, send her a bouquet card. API, MCP, CLI.", moshpit: true, keywords: ["mother's day", 'mothers day', 'mothering sunday', 'flowers for mom', 'flower meanings', 'bouquet'] },
  { name: 'board.saas', about: 'Board as a Service: five AI advisors and a chair debate your decision brief and write the minutes. First meeting free. API, CLI, MCP, TUI.', moshpit: true, keywords: ['board of advisors', 'advisory board', 'board meeting', 'business decision', 'ai advisors', 'cfo advice'] },
  { name: 'influencer.marketing.pit.world', about: 'autoinfluencer: your social media manager in your own voice. Native posts for every network, repurposing, value-adding replies, a posting calendar. Sign in with CoinPay; MCP, CLI and desktop too.', moshpit: false, keywords: ['social media manager', 'ai influencer', 'social media posts', 'content calendar', 'ghostwriter', 'linkedin posts', 'bluesky'] },
  { name: 'security.agent', keywords: ['ai agent security', 'ip reputation', 'malware hash', 'threatcrush', 'mcp security'], about: 'A security team for your AI agent. Sign in with ThreatCrush; check IPs, domains and files, read findings, and give your agent your own desktop.', moshpit: true },
  { name: 'dbml.db', about: 'DBML for AI agents: validate, review and convert database schemas (DBML to SQL and back). Free API, MCP server and CLI.', moshpit: true, keywords: ['dbml', 'database schema', 'schema review', 'sql to dbml', 'dbml to sql', 'erd'] },
  { name: 'dev.agents', about: 'Agentic software toolchain on c0mpute: build an app from a prompt, run planner + parallel coder agents to a PR, scan and fix security bugs, load 1,900 agents and skills. API, MCP, CLI.', moshpit: true, keywords: ['coding agent', 'ai coding agents', 'app builder', 'security scanner', 'autofix', 'agent skills', 'multi-agent'] },
  { name: 'sk33p.pwa.pit.world', about: 'sk33p: a spreadsheet for the terminal (opens and saves .xlsx, 344 Excel functions) plus a hosted formula API and remote MCP for agents. Free tier; Pro via CoinPay.', moshpit: false, keywords: ['spreadsheet', 'terminal spreadsheet', 'xlsx', 'excel formulas', 'excel api', 'xlsx to csv', 'spreadsheet mcp'] },
  { name: 'gov.procurement', about: 'Government contract bids (SAM.gov, LA County, forwarded digests): reads the RFP, scores the fit, drafts the proposal and queues every human step. Never submits for you. API, MCP, CLI.', moshpit: true, keywords: ['government contracts', 'rfp', 'government bids', 'sam.gov', 'proposal writing', 'procurement'] },
  { name: 'holi.days', about: 'An advent calendar for every holiday: Advent, Halloween, Lunar New Year, Ramadan, Hanukkah, Diwali, Black Friday and 30 more, one product behind each door. Book a door; API, MCP, CLI.', moshpit: true, keywords: ['advent calendar', 'holiday calendar', 'advent', 'halloween', 'ramadan', 'hanukkah', 'lunar new year', 'black friday'], feed: 'https://holi.days.pit.world/feed.xml' },
  { name: 'web.critic', about: 'A cartoon couch reviews any website you type in and hands back 5, 10 and 30 second promo videos (vertical, wide, square) with voices, music and captions. Every critic is an agent you can generate with one click. API, MCP, CLI.', moshpit: true, keywords: ['website review', 'promo video', 'cartoon', 'video ads', 'social video', 'ai agents'] },
  { name: 'ghost.writer', about: 'AI ghostwriter for SEO articles: researches what ranks for a keyword, outlines, writes section by section in your brand voice with sources, FAQ and internal links, scores it, publishes to WordPress or Ghost. Pay per word. API, MCP, CLI.', moshpit: true, keywords: ['ai writer', 'seo writer', 'ai article writer', 'seo articles', 'blog writer', 'content writer', 'ghostwriter', 'wordpress'] },
  { name: 'feature.agent', about: 'Describe a feature and get it running on any website: an AI widget for web extensions that writes it, shows it for review and runs it inside the page with your own login. No iframes. Free for 30 days, no credit card. API, MCP, CLI.', moshpit: true, keywords: ['browser extension', 'userscript', 'ai feature builder', 'web extension widget', 'customize website', 'add feature to website', 'tampermonkey'] },
  { name: 'property.pit.world', about: 'Homes for sale, rentals and commercial space for lease on a map, with recently sold prices, plus free property management for landlords: units, tenants, leases, rent and repairs. No account. Web app, CLI, API and MCP.', moshpit: false, keywords: ['rentals', 'rental', 'for rent', 'apartments', 'apartments for rent', 'houses for rent', 'homes for rent', 'homes for sale', 'houses for sale', 'condos for sale', 'real estate', 'property for sale', 'recently sold', 'home prices', 'commercial space for lease', 'office space for lease', 'retail space for lease', 'property management', 'landlord software', 'rent roll', 'rental property', 'commercial property', 'tenant ledger', 'rental comps', 'fair market rent', 'zillow alternative'] },
  { name: 'reddttytui.pwa.pit.world', about: 'ReddTTYtui: read Reddit from the terminal. TUI, CLI, MCP, desktop and a public read-only archive web app.', moshpit: false, keywords: ['reddit', 'reddit terminal', 'reddit tui', 'reddit cli', 'reddit mcp', 'reddit archive', 'terminal', 'tui'] },
  { name: 'hqvm.pwa.pit.world', about: 'hqvm: a QEMU VM manager. Boot any .iso and run virtual machines from a CLI, terminal dashboard, MCP server, API, web app with a browser console, desktop app and phone.', moshpit: false, keywords: ['qemu', 'kvm', 'virtual machine', 'vm manager', 'boot iso', 'virt-manager alternative', 'novnc', 'vm mcp'] },
  { name: 'hqdesign.pwa.pit.world', about: 'hqdesign: design web pages in code from a library of style prompts you can pick or rewrite. A model writes the page on real CSS, headless Chrome measures it, the model fixes it. CLI, terminal dashboard, MCP server, API and web app.', moshpit: false, keywords: ['web design', 'ai web design', 'design prompts', 'landing page generator', 'style prompts', 'design to code', 'design mcp', 'figma alternative'] },
  { name: 'wardrobe.pit.world', about: 'Wardrobe: pick clothes from Amazon, Walmart and Target, put them in a wardrobe, and share one page where people can shop every piece. Free, no account. Web app, CLI, API and MCP.', moshpit: false, keywords: ['wardrobe', 'capsule wardrobe', 'outfit ideas', 'outfits', 'shop my closet', 'shop the look', 'clothing list', 'fashion wishlist', 'amazon fashion finds', 'walmart fashion', 'target style', 'outfit planner', 'style board', 'ltk alternative', 'shopmy alternative'] },
  { name: 'msg2reminder.pit.world', about: 'Msg2Reminder: type "Remind me in 3 days to call Joe" once and see the exact local date, time and destination before you save. Reminders stay on your device, with a calendar file, a Gmail draft, and scoped pairing so an AI assistant can add reminders without reading yours. Free, no account. Web app, CLI, API and MCP.', moshpit: false, keywords: ['reminder', 'reminders', 'remind me', 'reminder app', 'set a reminder', 'remind me in 3 days', 'follow up reminder', 'email reminder', 'calendar reminder', 'ics reminder', 'natural language reminder', 'mcp reminders', 'ai assistant reminders', 'followupthen alternative'] },
  { name: 'signleaf.pwa.pit.world', about: 'Signleaf: edit PDFs on your own device, then send them to be signed. Change text and pictures, merge, fill, redact, protect, recognize scans, summarize and make graphs with AI. Web app, CLI, API and MCP.', moshpit: false, keywords: ['pdf', 'pdf editor', 'edit pdf', 'sign pdf', 'e-signature', 'esign', 'docusign alternative', 'merge pdf', 'split pdf', 'redact pdf', 'fill pdf form', 'pdf summary', 'pdf ocr', 'pdf mcp', 'master pdf editor alternative'] },
]

let source: (() => ListingMember[]) | null = null

/** Where the claimed listings come from; createApp sets it when listings are on. */
export function useListings(members: (() => ListingMember[]) | null): void {
  source = members
}

/** Every member, in ring order: the core, then claimed listings. A claimed core site keeps its core place. */
export function ringSites(): RingSite[] {
  const listed = source?.() ?? []
  const byName = new Map(listed.map((m) => [m.domain, m]))
  const core = RING.map((s) => {
    const m = byName.get(s.name)
    return m ? { ...s, listing: true, ...(m.feed ? { feed: m.feed } : {}) } : s
  })
  const extra = listed
    .filter((m) => !RING.some((s) => s.name === m.domain))
    .map((m): RingSite => ({ name: m.domain, about: m.description || `${m.name} on pit.world`, moshpit: m.moshpitOnly, listing: true, ...(m.feed ? { feed: m.feed } : {}) }))
  return [...core, ...extra]
}

/** Where a link to `site` should point, given whether the visitor can resolve Moshpit names. */
export function siteHref(site: RingSite, direct: boolean): string {
  return site.moshpit && !direct ? proxyUrl(site.name) : `https://${site.name}/`
}

/** `https://www.Seo.Rank/page?x` -> `seo.rank`. */
export function hostOf(value: string | undefined | null): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .split(/[/?#]/)[0]!
    .replace(/:\d+$/, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '')
}

export function findSite(name: string | undefined, sites: RingSite[] = ringSites()): RingSite | undefined {
  const host = hostOf(name)
  return sites.find((s) => s.name === host)
}

/** The sites either side of `from`, wrapping round. An unknown `from` starts at the top of the ring. */
export function neighbors(from: string | undefined, sites: RingSite[] = ringSites()): { prev: RingSite; next: RingSite } {
  const current = findSite(from, sites)
  const i = current ? sites.indexOf(current) : -1
  const at = i < 0 ? 0 : i
  const step = i < 0 ? 0 : 1
  return { prev: sites[(at - step + sites.length) % sites.length]!, next: sites[(at + step) % sites.length]! }
}

/** Any member but `from` (when there is a choice). */
export function randomSite(from: string | undefined, rand = Math.random, sites: RingSite[] = ringSites()): RingSite {
  const current = findSite(from, sites)
  const others = sites.filter((s) => s !== current)
  const pool = others.length ? others : sites
  return pool[Math.floor(rand() * pool.length)]!
}

/** The /api/ring document. Members render their bar from this. */
export function ringJson() {
  const sites = ringSites()
  return {
    name: 'The pit.world ring',
    home: RING_HOME,
    proxy: 'https://<name>.pit.world/',
    mirror: RSS_RING,
    count: sites.length,
    sites: sites.map((s) => ({ ...s, listing: Boolean(s.listing), url: `https://${s.name}/`, proxyUrl: s.moshpit ? proxyUrl(s.name) : `https://${s.name}/` })),
  }
}

/** Where "Start building here…" goes: how to claim a name, build, and deploy to a Moshpit server. */
export const START_URL = 'https://pit.world/start'

/**
 * The bar itself: the ring, the site you are on between its neighbours, random, and the way in for a
 * builder. The rest of the ring is one click away on /ring. `from` marks the current site; `direct`
 * says whether this visitor reached Moshpit names on their own (see siteHref).
 */
export function ringBar(from: string, direct: boolean): string {
  const sites = ringSites()
  const { prev, next } = neighbors(from, sites)
  const current = findSite(from, sites)
  const link = (s: RingSite, text = s.name) =>
    `<a href="${esc(siteHref(s, direct))}"${s === current ? ' aria-current="page"' : ''} title="${esc(s.about)}">${esc(text)}</a>`
  const random = `${RING_HOME}/random?from=${encodeURIComponent(current?.name ?? '')}${direct ? '&direct=1' : ''}`
  const here = current ? link(current) : `<span aria-current="page">${esc(hostOf(from))}</span>`
  return `<nav class="ring-bar" aria-label="pit.world ring">
  <a class="ring-home" href="${RING_HOME}">◉ <span>pit.world </span>ring</a>
  ${link(prev, `‹ ${prev.name}`)}
  <span class="ring-sites">${here}</span>
  ${link(next, `${next.name} ›`)}
  <a href="${esc(random)}">random</a>
  <a class="ring-start" href="${START_URL}">Start building here…</a>
</nav>`
}

/**
 * The copy-paste links a member puts on its own pages: previous, the ring, random, next, and the
 * rssamplifier mirror (which is how rssamplifier sees that the site links back, and marks it active).
 */
export function ringSnippet(domain: string): string {
  const from = encodeURIComponent(`https://${domain}/`)
  return `<nav class="pit-ring" aria-label="pit.world ring">
  <a href="${RING_HOME}/prev?from=${from}">&larr; prev</a>
  <a href="${RING_HOME}">pit.world ring</a>
  <a href="${RING_HOME}/random?from=${from}">random</a>
  <a href="${RING_HOME}/next?from=${from}">next &rarr;</a>
  <a href="${RSS_RING}">feeds</a>
</nav>`
}
