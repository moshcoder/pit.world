import { AGENTIC_CRM_HOST, agenticCrmRequest } from './agentic-crm.js'
import { HAPPY_HOUR_HOST, happyHourRequest, startHappyHourCopies } from './happy-hour.js'
/**
 * The pit.world web server: pages, the JSON API, OpenSearch.
 *
 * Nothing here writes a log line about a request. Errors are reported without
 * the query attached.
 */
import { VotePhrases } from './vote-phrases'
import { Games, pacificGameDate } from './games.js'
import { GAME_SITES, gamePath, gameSites, gameSlug, RESERVED_SLUGS, type GameSite } from './game-sites.js'
import { displayName, GAME_BADGES, GameCommunity, levelFor, type Comment, type GameStats, type Member } from './game-community.js'
import { FeatureError, FeaturedGames } from './game-featured.js'
import { GameArt, tronbrowserShooter } from './game-art.js'
import { FEATURED_USD, GameSubmissions, prefillGame, SUBMIT_KINDS, type GamePrefill, type SubmissionStatus, type SubmitResult } from './game-submissions.js'
import { handleSubmission, mountSubmit } from './submit-routes.js'
import { featureNetwork, networkPagesFromIndex, W3bsNetwork } from './w3bs-network.js'
import { type CrawlStatus, createCrawlStatus } from './crawl-status.js'
import { footerIconResponse } from './footer-icons.js'
import { FOOTER_IMG_HOSTS, FOOTER_SCRIPT_SRC, ringFooter, ringFooterCss, startRingFooterRefresh } from './ring-footer.js'
import { Hono, type Context } from 'hono'
import { parseBang, BANGS } from './bangs.js'
import { type RowTools, settingsPage, lookupCard, aboutPage, sharedResultPage, shareMissingPage, whyPage, botPage, statusPage, mcpsPage, type FoundMcp, groupsCard, buildPage, buildPlanPage, startPage, connectPage, errorPage, homePage, mediaPage, gamesPage, gamePlayPage, gameShotPage, gameSubmitPage, gameSubmitDonePage, gameLandingPage, gameCommunitySection, gameLeaderboardPage, gamePlayerPage, gameKarmaPage, myGamesPage, gameBadgeSvg, type CommunityMember, type CommunityView, dailyRoundPage, mobileConfig, newsletterPage, offlinePage, subscribersAdminPage, openSearchXml, privacyPage, resultsPage, ringOpml, ringPage } from './html.js'
import { lookupSearchTerms, parseLookup, runLookup } from './lookups.js'
import { adminAuthorized, brandFor, Newsletter, normalizeSource, resendMailer } from './newsletter.js'
import { createFormGuard } from '@profullstack/form-guard'
import { looksLikeSpam, orderByInvoice, OrderError, readOrder, type BuildInvoicing } from './build-invoice.js'
import { AB_COOKIE, AB_COOKIE_MAX_AGE, BuildAb, forcedVariant, formatReport, isBotUa, newVisitorId, refreshPaid, validVisitorId, variantFor, type Step } from './build-ab.js'
import { LINKS, looksLikeName, Registry } from './moshpit.js'
import { RateLimiter } from './ratelimit.js'
import { footerSnippet, snippetFor } from './footer.js'
import { neighbors, randomSite, ringJson, ringSites, siteHref, useListings } from './ring.js'
import { RingSync } from './ring-sync.js'
import { Directory, directoryAdult, directoryAdultJson, directoryCategory, directoryHome, directoryJson, directoryNew, directoryPaths, directorySubcategory, seedDirectory, view as directoryView } from './directory.js'
import { ADULT_SIGN_IN, DirectorySites } from './directory-sites.js'
import { directoryGuidedPage, directorySite, directorySubmitPage } from './directory.js'
import { createDefaultAi, createPageFetcher, tronbrowserScreenshots } from '@profullstack/bulk-submit'
import { BULK_C0MPUTE_MODELS, BULK_CAPS, createDirectoryBulk, iconFetcher, cspSafeGuided, cspSafeWidget, GUIDED_THEME, guidedScript, SHOT_FILE, shotType, SUBMIT_THEME, UNLIMITED_PREFIX } from './bulk-directory.js'
import * as guidedUi from '@profullstack/bulk-submit/guided'
import { SHARE_SCRIPT, SHARE_STYLES } from '@profullstack/bulk-submit/share'
import { SHARE_CSS, SHARE_JS } from './share-row.js'
import type { BulkSubmit } from '@profullstack/bulk-submit'
import { mountHono as mountBulkSubmit } from '@profullstack/bulk-submit/hono'
import { renderWidget, SCRIPT as BULK_SCRIPT, STYLES as BULK_STYLES } from '@profullstack/bulk-submit/ui'
import { join as joinPath } from 'node:path'
import { existsSync as fileExists, readFileSync as readFileBytes } from 'node:fs'
import { describeRun, importSisters, type SisterResult } from './sister-import.js'
import { liveCerts, proxiedName, proxyRequest, registrySweep, Targets } from './proxy.js'
import { isWebSocketUpgrade, proxyWebSocket, relayWebSocket } from './proxy-ws.js'
import { backfillFor, featuredFor } from './featured.js'
import { Promoted } from './promoted.js'
import { listingCard, MAX_PROS_PAGE, PROS_PER_PAGE } from './listings-html.js'
import { CATEGORIES as PRO_CATEGORIES } from './pros.js'
import { classifyBusiness } from './classify.js'
import { IndexNow, indexNowKey, readState, writeState } from './indexnow.js'
import { LISTINGS_PER_SITEMAP, SitemapCache, listingSitemapCount, prosHubPaths, sitemapIndex, urlset } from './sitemap.js'
import { FeaturedBusinesses } from './business-featured.js'
import { mountBusinessFeatured } from './business-featured-routes.js'
import { mountListings } from './listings-routes.js'
import { PageImages } from './page-image.js'
import { ALL_LANGUAGES, browserLanguage, inLanguage, parseLanguage } from './language.js'
import { isIndexable, liveVerifier, Listings } from './listings.js'
import { ensurePublicDirectorySeeds } from './directory-seeds.js'
import { enrichNicheDb } from './nichedb.js'
import { resultPath, Shares } from './shares.js'
import { CATEGORY_RULES_VERSION, importNicheDb } from './nichedb-import.js'
import { enrichOfficialCompanySites } from './official-company-sites.js'
import { readFileSync } from 'node:fs'
import { Accounts, serviceHost } from './accounts.js'
import { COOKIE_PATHS, mountAccounts, parseCookies, type AccountDeps } from './accounts-routes.js'
import { SESSION_COOKIE, type Account } from './accounts.js'
import { PASS_DAYS, PASS_HEADER, PASS_LIMITS, PASS_RESOURCE_PATH, PASS_SUMMARIES, PASS_USD, SummaryPasses } from './summary-pass.js'
import { paymentRequiredHeader } from '@profullstack/x402-gateway'
import { dayRange, nightlyStats } from './admin-stats.js'
import { mountSummaryPass, passSection } from './summary-pass-routes.js'
import { createCrawlGate, type CrawlGate } from './crawl-gate.js'
import { Promotion } from './promotion.js'
import { mountPromotion } from './promotion-routes.js'
import { Promoters } from './promoters.js'
import { mountPromote } from './promoters-routes.js'
import { Rewards } from './rewards.js'
import { mountRewards, rewardsOnSignIn, rewardsSections } from './rewards-routes.js'
import { Boards, forgeApi, serviceRequest } from './services.js'
import { createDailyStitcher, DAILY_STITCHER_HOST } from './daily-stitcher.js'
import { createWebFetch, gatewayScreenshotter, WEB_FETCH_HOST } from './web-fetch.js'
import { Cache, normalizeQuery, search, SearchUnavailable, type Keys, type SearchResult } from './search.js'
import { askGroups, parseVertical, searchMedia, thumbAllowed, type Media, type MediaResult, type Vertical } from './verticals.js'
import { AudioRegistry, embedHosts, FIXED_FRAME_HOSTS, proxyAudio, showEpisodes, showPage } from './players.js'
import { readableText, Speech, SpeechClient } from './speech.js'
import { summaryKey, isPublicPageUrl } from './summarize.js'
import { Summarizer, SummaryStore } from './summarize.js'
import { createThrottle } from '@profullstack/throttle'
import { CorpusBilling, pricingFromEnv } from './corpus.js'
import { corpusSection, mountCorpus } from './corpus-routes.js'
import { Database } from 'bun:sqlite'
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { clientSource, CLIENT_HEADERS } from '@profullstack/browser-fingerprint/source'
import { itemFor, KINDS, Votes, type VoteKind } from './votes.js'
import { ReaderHealth } from './reader-health.js'
import { Engagement } from './engagement.js'
import { VoteRewards } from './vote-rewards.js'
import { playerCss, playerJs } from './player-bundle.js'
import { webmcpJs } from './webmcp-bundle.js'
import { accountOf, mountVoteHistory, voteHistorySection } from './vote-history-routes.js'
import { fingerprintSecret, VisitorGate, type WriteAction } from './visitor.js'
import { itemsOf, type VoteView } from './vote-html.js'
import { AuctionHouse, AUCTION_HOST, AUCTION_HOSTS, createAuctionApp, isAuctionHost } from './auctions.js'
import { AuctionShop } from './auction-shop.js'
import { bridgeSecret } from './accounts.js'
import { createBridgeClient, type BridgeClient } from '@profullstack/bridges'
import { SHOP_CATALOG } from './shop-catalog.js'
import { AD_SLOT, esc, featuredTarget, TOP_ADS, votePage } from './html.js'

export type Deps = {
  keys: Keys
  /** pit-usenet's base address (the social.<name>.pit.world app): the Groups tab and the All tab's newsgroups card. */
  groupsUrl?: string | null
  registry?: Registry
  cache?: Cache
  limiter?: RateLimiter
  fetch?: typeof fetch
  publicDir?: string
  newsletter?: Newsletter
  games?: Games
  /** Submitted browser games: confirmed by email, reviewed, then listed on /games. */
  gameSubmissions?: GameSubmissions
  /** Reads a game's page and suggests the submit form's fields (c0mpute AI first, paid fallback). */
  gamePrefill?: (url: string) => Promise<GamePrefill>
  /** Screenshots and logos for the games (src/game-art.ts). */
  gameArt?: GameArt
  /** Run the game-art backfill and the badge recheck a minute after start and daily (production only). */
  gameArtSchedule?: boolean
  /** Ratings, upvotes, comments, karma, badges and leaderboards on pit.world/games. */
  gameCommunity?: GameCommunity
  /** The $9 lifetime featured listing (pay.agent invoice). */
  featuredGames?: FeaturedGames
  /** Bearer token for /api/admin/*; unset means the admin API is off. */
  adminToken?: string
  /** The W3BS network's sites, featured in results; defaults to the live list from w3bs.org. */
  network?: Pick<W3bsNetwork, 'has'>
  /** The crawler's loopback base for /submit; defaults to CRAWLER_STATUS_URL. */
  crawlerUrl?: string
  /** pitbot's status for /status; defaults to the crawler's loopback /stats (CRAWLER_STATUS_URL). */
  crawlStatus?: () => Promise<CrawlStatus>
  /** PairUX + nixamp listings for the Videos, Music and Live tabs. */
  promoted?: Promoted
  /** Claimable business listings (/b); unset means the feature is off. */
  listings?: Listings
  /** IndexNow pings for changed listings, and the key file it is checked against; unset means off. */
  indexNow?: IndexNow
  /** Mirrors the ring to rssamplifier.com; unset means no mirror. */
  ringSync?: RingSync
  /** The *.pit.world directory (/directory), read from the live certs and edge config; unset means off. */
  directory?: Directory
  /** The filed directory entries (sister imports, Adult), for the staff seeding route; unset means that route is off. */
  directorySites?: DirectorySites
  /** Bulk submissions to the directory (/directory/submit, /api/submit/bulk); unset means off. */
  bulk?: BulkSubmit
  /** Where bulk submit screenshots and favicons are written (served at /directory/shots). */
  bulkShotsDir?: string
  /** The last sister-directory import run, for /api/directory; unset means not reported. */
  sisterImport?: () => { ran_at: string; sources: Array<SisterResult | { source: string; error: string }> } | null
  /** pit.world accounts (sign in with CoinPay, sign-in for *.pit.world sites); unset means off. */
  accounts?: AccountDeps
  /** Promotion campaigns over the listings (needs listings); unset means off. */
  promotion?: Promotion
  /** Promoter/affiliate program (needs accounts); unset means off. */
  promoters?: Promoters
  /** /build by pay.agent invoice; unset means only the chovy.com checkout. */
  featuredBusinesses?: FeaturedBusinesses
  buildInvoicing?: BuildInvoicing
  /** The /build A/B test's store (src/build-ab.ts); unset means an in-memory one. */
  buildAb?: BuildAb
  /** Credit codes (server months) and invites on accounts (needs accounts); unset means off. */
  rewards?: Rewards
  /** Addresses whose visits are ours, excluded from promotion measurement. */
  internalIps?: string[]
  /** The x402 crawl gateway (src/crawl-gate.ts); unset means training crawlers read free. */
  crawlGate?: CrawlGate | null
  /** Result summaries by c0mpute (src/summarize.ts); unset or keyless means the Summarize button is off. */
  summarizer?: Summarizer
  /** Summaries a visitor may start per hour: anonymous per address, signed in per account, and all anonymous visitors together. */
  summaryLimits?: { anon: number; signedIn: number; anonTotal: number }
  /** The $1/week summary pass (src/summary-pass.ts; needs accounts); unset means off. */
  summaryPasses?: SummaryPasses
  /** Public art submissions for auctions.pit.world and art.auctions.pit.world. */
  auctions?: AuctionHouse
  /** The flower shop at auctions.pit.world/shop. */
  auctionShop?: AuctionShop
  /** CoinPay sign-in for auctions.pit.world through the pit.world bridge. */
  auctionAccounts?: { bridge: BridgeClient | null; sessionSecret: string; adminSubs: string[] }
  /** Keys every visitor hash and search hash (src/visitor.ts); a random one per process when unset (tests). */
  fingerprintSecret?: string
  /** Anonymous votes; defaults to a table in the listings database (or memory without one). */
  votes?: Votes
  /** Which sites turn the page reader away (src/reader-health.ts); defaults to the votes database. */
  readerHealth?: ReaderHealth
  /** Points for signed-in votes (src/vote-rewards.ts); defaults to the votes database, no payout rate. */
  voteRewards?: VoteRewards
  /** Audio files /audio may stream (players.ts); a fresh in-memory registry by default. */
  audio?: AudioRegistry
  /** Listen (read aloud) and Transcript through c0mpute's speech workers (src/speech.ts); off without a gateway. */
  speech?: Speech
  /** Free read-alouds and transcript previews a visitor may start per hour. */
  speechLimits?: { listenAnon: number; listenSignedIn: number; transcriptAnon: number; transcriptSignedIn: number; anonTotal: number }
  /** The training corpus's billing (src/corpus.ts); defaults to an in-memory one with the default price and no payments. */
  corpus?: CorpusBilling
  /** DNS for /audio's public-address check; injectable for tests. */
  resolve?: (host: string) => Promise<string[]>
}

/** The visitor's address arrives as a binding from serve() (or a test), never from a header the visitor controls. */
type Env = { Bindings: { ip?: string } }

const SECURITY_HEADERS: Record<string, string> = {
  'content-security-policy':
    `default-src 'none'; script-src 'self' https://crawlproof.com ${FOOTER_SCRIPT_SRC}; style-src 'self'; img-src 'self' data: ${FOOTER_IMG_HOSTS.join(' ')}; connect-src 'self' https://pit.world https://crawlproof.com; frame-src https://crawlproof.com ${FIXED_FRAME_HOSTS.join(' ')}; media-src 'self'; manifest-src 'self'; form-action 'self' https:; base-uri 'none'; frame-ancestors 'none'`,
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
  'permissions-policy': 'interest-cohort=(), browsing-topics=(), camera=(), microphone=(), geolocation=()',
  'cross-origin-opener-policy': 'same-origin',
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
}

export function createApp(deps: Deps) {
  const registry = deps.registry ?? new Registry(undefined, deps.fetch)
  const cache = deps.cache ?? new Cache()
  const limiter = deps.limiter ?? new RateLimiter()
  const promoted = deps.promoted ?? new Promoted(deps.fetch)
  const network = deps.network ?? new W3bsNetwork(deps.fetch).start()
  const crawlStatus = deps.crawlStatus ?? createCrawlStatus(process.env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807')
  const app = new Hono<Env>()
  // A token held by a website (public/widgets.js, client pit-sites) is the account's voice for the result tools
  // and nothing else: any site on *.pit.world can ask for one, so it must not reach the account, tokens or admin.
  const SITE_TOKEN_PATHS = /^\/api\/(vote|votes|summarize|listen|search|fp\/challenge|v1\/me|v1\/oauth\/revoke)(\/|$)/
  app.use('*', async (c, next) => {
    const bearer = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
    if (bearer && deps.accounts?.accounts.siteToken(bearer) && !SITE_TOKEN_PATHS.test(c.req.path)) {
      return c.json({ error: 'This token is for the result tools only (vote, summarize, listen).' }, 403, { 'access-control-allow-origin': '*' })
    }
    await next()
  })

  // Training crawlers buy a day pass before anything else, and ahead of the header
  // middleware below, which would strip the pass and checkout cookies it sets.
  const crawlGate = deps.crawlGate
  if (crawlGate) {
    app.use('*', async (c, next) => {
      if (isAuctionHost(c.req.header('host'))) {
        await next()
        return
      }
      const sold = await crawlGate.handle(c.req.raw)
      if (sold) return sold
      await next()
    })
  }

  app.use('*', async (c, next) => {
    await next()
    // A page with PeerTube players names their instances (x-frame-hosts, never sent on); only those join frame-src.
    const frames = (c.res.headers.get('x-frame-hosts') ?? '').split(' ').filter((h) => /^https:\/\/[a-z0-9.-]+$/i.test(h))
    c.res.headers.delete('x-frame-hosts')
    for (const [name, value] of Object.entries(SECURITY_HEADERS))
      c.header(name, name === 'content-security-policy' && frames.length ? value.replace('frame-src ', `frame-src ${frames.join(' ')} `) : value)
    // Belt and braces: only the sign-in and account routes set a cookie, and only after you press Sign in.
    // The one exception is the auction house's color theme choice (aa_theme), set when a visitor picks it.
    // And the /build A/B test's random id (pit_build_ab), on /build pages only and scoped to them (see /privacy).
    const auctionTheme = isAuctionHost(c.req.header('host')) && (c.req.path.startsWith('/theme/') || ['/signin', '/signout', '/auth/bridge/callback'].includes(c.req.path))
    const abOnly = (c.req.path === '/build' || c.req.path.startsWith('/build/')) && c.res.headers.getSetCookie().every((v) => v.startsWith(`${AB_COOKIE}=`))
    if (!auctionTheme && !abOnly && (!deps.accounts || !COOKIE_PATHS.test(c.req.path))) c.res.headers.delete('set-cookie')
  })

  const auctionApp = deps.auctions ? createAuctionApp(deps.auctions, { ...(deps.auctionShop ? { shop: deps.auctionShop } : {}), ...(deps.adminToken ? { adminToken: deps.adminToken } : {}), ...(deps.auctionAccounts ?? {}) }) : null
  if (auctionApp) {
    app.use('*', async (c, next) => {
      if (isAuctionHost(c.req.header('host'))) return auctionApp.fetch(c.req.raw, c.env)
      await next()
    })
  }

  const limited = (c: Context<Env>) => !limiter.take(c.env?.ip || 'unknown')

  // --- who is writing: browser fingerprints, not addresses (src/visitor.ts) --------
  const fpSecret = deps.fingerprintSecret ?? randomBytes(32).toString('base64url')
  const visitors = new VisitorGate(fpSecret, (ip) => limiter.take(ip || 'unknown'))
  const votes = deps.votes ?? new Votes(deps.listings?.db ?? new Database(':memory:'), fpSecret)
  const readerHealth = deps.readerHealth ?? votes.health ?? new ReaderHealth(votes.db)
  votes.health = readerHealth
  votes.engagement = votes.engagement ?? new Engagement(votes.db, fpSecret)
  /**
   * A person just used Summarize or Listen on a recent result: teach the ranking (src/engagement.ts).
   * Signed-in accounts and fingerprinted browsers only, and never a pass token: an agent buying
   * summaries in bulk says nothing about what people like. Never fails the request it rode in on.
   */
  const noteReaderUse = async (c: Context<Env>, url: string, body?: Record<string, unknown> | null) => {
    try {
      if (c.req.header(PASS_HEADER)) return
      const me = summaryAccount(c)
      if (me) {
        votes.engagement!.record(url, `acct:${me.id}`)
        return
      }
      const v = await visitors.guard.verify({ payload: fpOf(c, body), ip: c.env?.ip || 'unknown', userAgent: c.req.header('user-agent') ?? '' })
      if (v.ok) votes.engagement!.record(url, `fp:${v.visitorKey}`)
    } catch (error) {
      console.warn(`reader use: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  const voteRewards = deps.voteRewards ?? new VoteRewards(votes.db)
  const votePhrases = new VotePhrases(votes.db)
  // Shared results (src/shares.ts): written only when someone clicks Share, in the votes database.
  const shares = new Shares(votes.db, fpSecret)
  // Summarize and Listen both read pages through the summarizer: every read it makes is a reader-health sample.
  deps.summarizer?.observeReads((url, state) => readerHealth.record(url, state))
  deps.listings?.setVoteMoves((domains) => votes.listingMoves(domains))
  const fpOf = (c: Context<Env>, body?: Record<string, unknown> | null): unknown => c.req.header('x-fingerprint') || body?.fp || null
  /** True when an anonymous write is over its limit (or comes from a bot-scored browser). */
  const writeLimited = async (c: Context<Env>, action: WriteAction, body?: Record<string, unknown> | null, fallback?: (ip: string) => boolean) => {
    const gate = fallback ? new VisitorGate(fpSecret, fallback, visitors.guard) : visitors
    const verdict = await gate.write(action, fpOf(c, body), c.env?.ip || '', c.req.header('user-agent') ?? '')
    if (!verdict.ok && verdict.retryAfterMs) c.header('retry-after', String(Math.max(1, Math.ceil(verdict.retryAfterMs / 1000))))
    return !verdict.ok
  }
  /** Tallies for the items a page shows, and where the no-JavaScript vote page links back to. */
  const voteView = (pairs: Array<[VoteKind, string | undefined | null]>, back: string, query?: string): VoteView => ({
    counts: votes.tallies(itemsOf(pairs), { query: query ?? null }),
    back,
  })

  // An affiliate link (/?ref=CODE, no query) lands on /join, a promoter's on /promote. No cookie either way.
  if (deps.rewards && deps.accounts) {
    app.use('/', async (c, next) => {
      const ref = c.req.query('ref')
      if (c.req.method !== 'GET' || !ref || c.req.query('q') || !/^[A-Za-z0-9_-]{4,40}$/.test(ref)) return next()
      return c.redirect(deps.promoters?.byCode(ref) ? `/promote?ref=${encodeURIComponent(ref)}` : `/join?ref=${encodeURIComponent(ref)}`, 302)
    })
  }

  /** Is this address on a site filed under Adult (18+)? Those are shown in /directory/adult to signed-in members and nowhere else. */
  const adultSite = (hostOrUrl: string | null | undefined): boolean => Boolean(hostOrUrl && deps.directory?.isAdult(hostOrUrl))
  /** The signed-in account behind a request: a session cookie, or an account token as a Bearer. Null for an anonymous caller. */
  const member = (c: Context<Env>) => {
    const a = deps.accounts?.accounts
    if (!a) return null
    const bearer = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
    return (bearer ? a.tokenAccount(bearer) : null) ?? a.sessionAccount(parseCookies(c.req.header('cookie'))[SESSION_COOKIE])
  }

  async function runSearch(query: string, limit = 20, lang = ALL_LANGUAGES): Promise<{ result: (SearchResult & { hidden?: number; allLanguages?: boolean }) | null; error: string | null }> {
    try {
      // Our index's network pages are asked alongside the engines (loopback, capped at 1.5 s).
      const fromIndex = networkPagesFromIndex(query, deps.keys.pit, network, deps.fetch)
      const result = await search(query, deps.keys, {
        cache,
        limit,
        ...(deps.fetch ? { fetch: deps.fetch } : {}),
        ...(deps.summarizer ? { onText: (hits) => deps.summarizer!.remember(hits) } : {}),
        ...(lang === ALL_LANGUAGES ? {} : { lang }),
      })
      logFailures(result.failures)
      const preferred = featuredFor(query, 1)[0]
      // Read before our own network pages go in: those are featured whatever language they are in.
      // Sites filed under Adult (18+) live in /directory/adult only: never a search result, for anyone (the cache is shared).
      const shown = inLanguage(result.hits.filter((h) => !adultSite(h.url)), lang, (h) => `${h.title} ${h.description}`)
      return {
        result: { ...featureNetwork({ ...result, hits: shown.rows }, network, (await fromIndex).filter((h) => !adultSite(h.url)), preferred), ...(shown.hidden ? { hidden: shown.hidden } : {}), ...(shown.fellBack ? { allLanguages: true } : {}) },
        error: null,
      }
    } catch (error) {
      // No query in the message or the log.
      if (error instanceof SearchUnavailable) console.warn(`search: ${error.message}`)
      return { result: null, error: error instanceof SearchUnavailable ? 'Web results are unavailable for a moment. Try again shortly, or use a bang like !ddg.' : 'Something went wrong fetching results.' }
    }
  }

  const thumbSignature = (raw: string) => createHmac('sha256', fpSecret).update(`img|${raw}`).digest('base64url').slice(0, 32)
  const signedThumb = (raw: string) => `/img?u=${encodeURIComponent(raw)}&s=${thumbSignature(raw)}`
  // Signed, so /page-image reads only pages pit.world listed and is nobody's open fetcher.
  const pageImageSignature = (page: string) => createHmac('sha256', fpSecret).update(`page-image|${page}`).digest('base64url').slice(0, 32)
  const pageImage = (page: string) => `/page-image?u=${encodeURIComponent(page)}&s=${pageImageSignature(page)}`
  const pageImages = new PageImages({ ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(deps.resolve ? { resolve: deps.resolve } : {}) })
  /** What every listing offers, on every tab and in the /pros directory. */
  const rowTools = (): RowTools => ({ pageImage, ...(deps.summarizer?.enabled ? { summaries: true } : {}), ...(deps.speech?.enabled ? { listen: true } : {}) })
  const safeEqual = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

  async function runMedia(vertical: Exclude<Vertical, 'web'>, query: string, limit?: number, lang = ALL_LANGUAGES): Promise<{ result: MediaResult | null; error: string | null }> {
    try {
      const found = await searchMedia(vertical, query, deps.keys, { cache, lang, groups: deps.groupsUrl ?? null, ...(vertical === 'games' ? { games: currentGameSites() } : {}), ...(limit ? { limit } : {}), ...(deps.fetch ? { fetch: deps.fetch } : {}) })
      const result = { ...found, hits: found.hits.filter((h) => !adultSite(h.url) && !adultSite(h.host)) }
      // Every tab's rows can be summarized and read aloud, so each is a "recent result" (on a cached search too).
      deps.summarizer?.remember(result.hits.map((h) => ({ url: h.url, title: h.title, host: h.host, description: h.description ?? '' })))
      // A shop's or a newsroom's own picture comes from any host, so it needs our signature to pass /img.
      return { result: { ...result, hits: result.hits.map((h) => (/^https:/i.test(h.thumbnail ?? '') && !thumbAllowed(h.thumbnail!) ? { ...h, thumbnail: signedThumb(h.thumbnail!) } : h)) }, error: null }
    } catch (error) {
      // No query in the message, and nothing logged.
      return { result: null, error: error instanceof SearchUnavailable ? 'These results are unavailable for a moment. Try again shortly.' : 'Something went wrong fetching results.' }
    }
  }


  const newsletter = deps.newsletter
  const games = deps.games
  /** Our games: the written list, every *.pit.world site the directory files under Games, and makers' approved games. */
  const gameSubmissions = deps.gameSubmissions
  const gameArt = deps.gameArt
  const community = deps.gameCommunity
  const featuredGames = deps.featuredGames
  const currentGameSites = () => {
    const ours = gameSites(deps.directory ? directoryView(deps.directory).entries : [])
    const seen = new Set(ours.map((g) => g.host))
    const all = [...ours, ...(gameSubmissions?.approved() ?? []).filter((g) => !seen.has(g.host) && (seen.add(g.host), true))]
    return gameArt ? gameArt.decorate(all) : all
  }
  const gameBySlug = (slug: string) => currentGameSites().find((g) => gameSlug(g) === slug)
  // Backfill every game's screenshot and logo a minute after start, then daily; the same daily run
  // checks that every free listing still carries its badge.
  if (deps.gameArtSchedule) {
    const run = () => {
      if (gameArt) void gameArt.backfill(currentGameSites()).then((r) => (r.captured || r.failed) && console.log(`game art: ${r.captured} captured, ${r.failed} failed, ${r.skipped} current`)).catch((e) => console.error('game art backfill failed', e))
      if (gameSubmissions) void gameSubmissions.recheckBadges().then((r) => r.missing && console.log(`game badges: ${r.missing} missing, ${r.unlisted} unlisted of ${r.checked}`)).catch((e) => console.error('game badge check failed', e))
    }
    setTimeout(run, 60_000).unref?.()
    setInterval(run, 24 * 3600 * 1000).unref?.()
  }

  // Who is signed in: a pit.world session (CoinPay OAuth 2.1 in the browser) or a `pit login` bearer token.
  // A player's public id is their pit.world account id, never their CoinPay sub or email.
  const gameMember = (c: Context<Env>): { account: Account; member: Member } | null => {
    if (!deps.accounts) return null
    const a = accountOf(deps.accounts.accounts, c)
    return a ? { account: a, member: { sub: a.id, name: a.name } } : null
  }
  const gameSite = deps.accounts?.site ?? 'https://pit.world'
  /** A form signed in by cookie must come from our own pages; a bearer-token call needs no such check. */
  const gameWriteAllowed = (c: Context<Env>) => {
    if (/^Bearer\s/i.test(c.req.header('authorization') ?? '')) return true
    // No session cookie, no ambient credentials to forge: the request is anonymous and gets "sign in".
    if (!parseCookies(c.req.header('cookie'))[SESSION_COOKIE]) return true
    const fetchSite = c.req.header('sec-fetch-site')
    if (fetchSite) return fetchSite === 'same-origin'
    try {
      return new URL(c.req.header('origin') ?? c.req.header('referer') ?? '').origin === new URL(gameSite).origin
    } catch {
      return false
    }
  }
  const signinTo = (next: string) => `/signin?next=${encodeURIComponent(next)}`
  const meOf = (who: { member: Member } | null): CommunityMember | null => {
    if (!who || !community) return null
    const karma = community.karmaOf(who.member.sub)
    return { sub: who.member.sub, name: displayName(who.member), karma, level: levelFor(karma).name }
  }
  const NOTICES: Record<string, string> = {
    rated: 'Rating saved.',
    upvoted: 'Upvoted.',
    unvoted: 'Upvote taken back.',
    commented: 'Posted.',
    voted: 'Vote counted.',
    removed: 'Comment removed.',
    'badge-ok': 'Badge found. Your game is on its way to review.',
    'badge-listed': 'Badge found. Your game is listed again.',
    sent: 'Submitted. Check your email for the confirmation link.',
  }
  /** The notice and toast after a redirect: fixed messages chosen by code, never text from the URL. */
  const noticeOf = (c: Context<Env>): { notice?: string; earned?: Array<{ emoji: string; label: string }> } => {
    const n = NOTICES[c.req.query('n') ?? '']
    const k = Number(c.req.query('k'))
    const earned = (c.req.query('b') ?? '').split(',').map((id) => GAME_BADGES.find((b) => b.id === id)).filter((b): b is (typeof GAME_BADGES)[number] => Boolean(b)).map((b) => ({ emoji: b.emoji ?? '🏅', label: b.label ?? b.id }))
    return { ...(n ? { notice: Number.isInteger(k) && k > 0 && k < 100 ? `${n} +${k} karma.` : n } : {}), ...(earned.length ? { earned } : {}) }
  }
  const communityHtml = (c: Context<Env>, game: GameSite, extra: Partial<CommunityView> = {}) => {
    if (!community) return ''
    const slug = gameSlug(game)
    const who = gameMember(c)
    return gameCommunitySection(game, gamePath(game), {
      stats: community.stats(slug),
      mine: community.mine(slug, who?.member.sub),
      thread: community.thread(slug, who?.member.sub),
      me: meOf(who),
      reviewers: community.topReviewers(slug),
      ...noticeOf(c),
      ...extra,
    })
  }
  const renderGame = (c: Context<Env>, game: GameSite, extra: Partial<CommunityView> = {}) => {
    const sites = currentGameSites()
    const html = communityHtml(c, game, extra)
    if (game.slug) return gamePlayPage(game, sites, html)
    if (gameSlug(game) === 'daily') return dailyRoundPage(games?.round(pacificGameDate())?.topic, html)
    return gameLandingPage(game, sites, html)
  }
  /** After a form action: back to the game's page (PRG), with a notice code, karma and any new badges. */
  const backTo = (path: string, notice: string, r: { awarded?: number; badges?: Array<{ id: string }> }, anchor = 'community') => {
    const q = new URLSearchParams({ n: notice })
    if (r.awarded) q.set('k', String(r.awarded))
    if (r.badges?.length) q.set('b', r.badges.map((b) => b.id).join(','))
    return `${path}?${q}#${anchor}`
  }
  const slugTaken = (slug: string) => RESERVED_SLUGS.has(slug) || currentGameSites().some((g) => gameSlug(g) === slug)
  const takenHost = (host: string) => currentGameSites().some((g) => g.host === host && g.host !== 'pit.world')
  const submitError: Record<Exclude<SubmitResult, { ok: true }>['reason'], string> = {
    invalid: 'Some fields need another look.',
    duplicate: 'That game is already listed or waiting for review.',
    'too-many': 'Your account already has three games waiting. Confirm, finish or wait for those first.',
    undeliverable: 'That email domain cannot receive mail. Use an address that can.',
    failed: 'We could not send the confirmation email just now. Try again in a minute.',
  }

  // Submit a game: signed in, email required and confirmed, free with our badge or featured for $9.
  // "Fill in from the page" asks c0mpute AI first (paid fallback).
  app.get('/games/submit', (c) => {
    const who = gameMember(c)
    return c.html(gameSubmitPage(SUBMIT_KINDS, { me: who ? { name: displayName(who.member) } : null, ...(gameSubmissions?.enabled === false ? { notice: 'Submissions are paused right now. Try again later.' } : {}), ...(c.req.query('tier') === 'featured' ? { values: { tier: 'featured' } } : {}) }))
  })
  app.post('/games/submit', async (c) => {
    const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>
    const values = Object.fromEntries(['url', 'name', 'about', 'kind', 'email', 'tier'].map((k) => [k, typeof body[k] === 'string' ? (body[k] as string) : ''])) as Record<string, string>
    if (body.website) return c.html(gameSubmitDonePage('sent'))
    if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo('/games/submit'), 303)
    const me = { name: displayName(who.member) }
    if (await writeLimited(c, 'submit', body)) return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values, notice: 'Too many submissions from here. Try again shortly.' }), 429)
    if (body.intent === 'prefill') {
      if (!deps.gamePrefill) return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values, notice: 'Filling in from the page is off right now. Type the details in.' }))
      try {
        const p = await deps.gamePrefill(values.url!)
        return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values: { ...values, url: p.url, name: p.name || values.name, about: p.about || values.about, kind: p.kind || values.kind }, prefilled: p.via }))
      } catch (error) {
        return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values, errors: { url: error instanceof Error ? error.message : 'We could not read that page.' } }), 400)
      }
    }
    if (!gameSubmissions) return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values, notice: 'Submissions are paused right now. Try again later.' }), 503)
    const result = await gameSubmissions.submit(values, who.member, { host: takenHost, slug: slugTaken })
    if (result.ok) return c.html(gameSubmitDonePage('sent', values.name))
    return c.html(gameSubmitPage(SUBMIT_KINDS, { me, values, notice: submitError[result.reason], ...(result.reason === 'invalid' ? { errors: result.errors } : {}) }), result.reason === 'failed' ? 503 : 400)
  })
  app.get('/games/submit/confirm', async (c) => {
    const row = await gameSubmissions?.confirm(c.req.query('t'))
    return c.html(row ? gameSubmitDonePage('confirmed', row.name) : gameSubmitDonePage('expired'), row ? 200 : 404)
  })
  // My games: status, the badge to paste and check, and the $9 featured upgrade.
  const mineView = (c: Context<Env>, who: { member: Member }, extra: { notice?: string; error?: string } = {}) =>
    myGamesPage(gameSubmissions?.mine(who.member.sub) ?? [], { checkout: featuredGames?.enabled ?? false, site: gameSite, ...(NOTICES[c.req.query('n') ?? ''] ? { notice: NOTICES[c.req.query('n')!]! } : {}), ...extra })
  app.get('/games/mine', (c) => {
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo('/games/mine'), 302)
    c.header('cache-control', 'no-store')
    return c.html(mineView(c, who))
  })
  app.post('/games/mine/:id/badge', async (c) => {
    if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo('/games/mine'), 303)
    if (!gameSubmissions) return c.html(mineView(c, who, { error: 'Submissions are paused right now.' }), 503)
    if (await writeLimited(c, 'submit')) return c.html(mineView(c, who, { error: 'Too many checks from here. Try again shortly.' }), 429)
    const before = gameSubmissions.get(c.req.param('id'))
    const r = await gameSubmissions.verifyBadge(c.req.param('id'), who.member.sub)
    if (!r.ok) return c.html(mineView(c, who, { error: r.reason }), 400)
    return c.redirect(`/games/mine?n=${before?.status === 'unlisted' ? 'badge-listed' : 'badge-ok'}`, 303)
  })
  app.post('/games/mine/:id/feature', async (c) => {
    if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo('/games/mine'), 303)
    if (!featuredGames) return c.html(mineView(c, who, { error: 'Checkout is unavailable right now. Try again later.' }), 503)
    try {
      return c.redirect(await featuredGames.buy(c.req.param('id'), who.member.sub), 303)
    } catch (error) {
      return c.html(mineView(c, who, { error: error instanceof FeatureError ? error.message : 'Checkout is unavailable right now.' }), 400)
    }
  })
  app.get('/api/games/prefill', async (c) => {
    c.header('cache-control', 'no-store')
    if (!deps.gamePrefill) return c.json({ error: 'Prefill is off right now.' }, 503)
    if (await writeLimited(c, 'submit')) return c.json({ error: 'Too many requests. Try again shortly.' }, 429)
    try {
      return c.json(await deps.gamePrefill(c.req.query('url') ?? ''))
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'We could not read that page.' }, 400)
    }
  })
  app.post('/api/games/submit', async (c) => {
    c.header('cache-control', 'no-store')
    if (!gameSubmissions) return c.json({ error: 'Submissions are paused.' }, 503)
    if (!gameWriteAllowed(c)) return c.json({ error: 'forbidden' }, 403)
    const who = gameMember(c)
    if (!who) return c.json({ error: 'Sign in first: `pit login`, then send the token as a Bearer header.' }, 401)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (await writeLimited(c, 'submit', body)) return c.json({ error: 'Too many submissions. Try again shortly.' }, 429)
    const result = await gameSubmissions.submit(body, who.member, { host: takenHost, slug: slugTaken })
    if (result.ok) return c.json({ ok: true, id: result.id, slug: result.slug, page: `${gameSite}/games/${result.slug}`, next: 'Click the confirmation link we emailed, then add the badge (free) or pay the featured listing at /games/mine; a person reviews it after that.' }, 202)
    return c.json({ ok: false, reason: result.reason, error: submitError[result.reason], ...(result.reason === 'invalid' ? { errors: result.errors } : {}) }, result.reason === 'failed' ? 503 : 400)
  })
  app.get('/api/admin/game-submissions', (c) => {
    if (!gameSubmissions || !adminAuthorized(c.req.header('authorization'), deps.adminToken)) return c.json({ error: 'unauthorized' }, 401)
    const status = c.req.query('status')
    const ok = ['unconfirmed', 'waiting', 'pending', 'approved', 'rejected', 'unlisted'].includes(status ?? '')
    return c.json({ submissions: gameSubmissions.list(ok ? (status as SubmissionStatus) : undefined) }, 200, { 'cache-control': 'no-store' })
  })
  app.post('/api/admin/game-submissions/:id', async (c) => {
    if (!gameSubmissions || !adminAuthorized(c.req.header('authorization'), deps.adminToken)) return c.json({ error: 'unauthorized' }, 401)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const row = await gameSubmissions.decide(c.req.param('id'), body.decision)
    // A newly listed game gets its screenshot and logo straight away, in the background.
    if (row?.status === 'approved' && gameArt) void gameArt.capture({ url: row.url, host: row.host, name: row.name, about: row.about, kind: row.kind, id: row.slug }).catch(() => {})
    return row ? c.json(row, 200, { 'cache-control': 'no-store' }) : c.json({ error: 'no such confirmed submission, or decision is not approved/rejected' }, 404)
  })

  // pit.world/games: every game, today's pick, featured, trending, top rated and the karma board.
  app.get('/games', async (c) => {
    const sites = currentGameSites()
    if (!community) return c.html(gamesPage(sites))
    const stats = community.allStats(sites.map(gameSlug))
    const trending = [...community.trending(Date.now() - 7 * 86_400_000)].filter(([, n]) => n > 0).sort((a, b) => b[1] - a[1]).map(([s]) => s)
    // A Bayesian average (prior 3.5 over 3 ratings), so one five-star rating does not top the chart.
    const topRated = [...stats.values()].filter((s) => s.ratings > 0 && s.rating !== null).sort((a, b) => (b.rating! * b.ratings + 10.5) / (b.ratings + 3) - (a.rating! * a.ratings + 10.5) / (a.ratings + 3)).map((s) => s.slug)
    const top = await community.lb.top({ board: 'karma', period: 'week', limit: 5 })
    const topPlayers = top.rows.map((r) => ({ name: r.name, url: `/games/players/${encodeURIComponent(r.id)}`, value: r.value, badges: r.badges }))
    return c.html(gamesPage(sites, undefined, { stats, trending, topRated, topPlayers }))
  })
  app.get('/games/', (c) => c.redirect('/games', 301))
  app.get('/games/random', (c) => {
    const sites = currentGameSites()
    c.header('Cache-Control', 'no-store')
    const pick = sites[Math.floor(Math.random() * sites.length)]
    return c.redirect(pick ? gamePath(pick) : '/games', 302)
  })
  app.get('/games/karma', (c) => c.html(gameKarmaPage()))
  app.get('/games/leaderboard', async (c) => {
    if (!community) return c.redirect('/games', 302)
    const board = community.lb.boards.some((b) => b.id === c.req.query('board')) ? c.req.query('board')! : 'karma'
    const period = (['week', 'month', 'all'] as const).find((p) => p === c.req.query('period')) ?? 'week'
    const top = await community.lb.top({ board, period, limit: 50 })
    const who = gameMember(c)
    const mine = who ? await community.lb.standing({ player: who.member.sub, board, period }) : null
    return c.html(gameLeaderboardPage(top, { board, period, me: who ? { name: displayName(who.member), rank: mine?.rank ?? null, display: mine?.display ?? '0' } : null }))
  })
  app.get('/games/players/:id', async (c) => {
    if (!community) return c.redirect('/games', 302)
    const p = await community.player(c.req.param('id'))
    if (!p) return c.html(errorPage(), 404)
    const names = new Map(currentGameSites().map((g) => [gameSlug(g), g.name]))
    return c.html(gamePlayerPage(p, (slug) => names.get(slug) ?? slug, gameMember(c)?.member.sub === p.sub))
  })
  // The badge makers put on their pages: our own static SVG (no script), for any game listed or on its way.
  app.get('/games/badge/:file', (c) => {
    const slug = c.req.param('file').replace(/\.svg$/, '')
    if (!/^[a-z0-9-]{1,80}$/.test(slug) || !c.req.param('file').endsWith('.svg')) return c.notFound()
    const name = gameBySlug(slug)?.name ?? (gameSubmissions?.db.query("SELECT name FROM game_submissions WHERE slug = ? AND status != 'rejected'").get(slug) as { name: string } | null)?.name
    if (!name) return c.notFound()
    return c.body(gameBadgeSvg(name), 200, { 'content-type': 'image/svg+xml; charset=utf-8', 'cache-control': 'public, max-age=86400', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'x-content-type-options': 'nosniff', 'access-control-allow-origin': '*' })
  })
  // Game art (src/game-art.ts): screenshots and logos served from pit.world, so img-src 'self' allows them.
  app.get('/games/art/:file', (c) => {
    const path = gameArt?.path(c.req.param('file'))
    if (!path) return c.notFound()
    return c.body(readFileBytes(path), 200, { 'content-type': gameArt!.type(c.req.param('file')), 'cache-control': 'public, max-age=86400', 'x-content-type-options': 'nosniff' })
  })
  // What the screenshot worker loads for a game played here: the game alone, noindex, open past the crawl gate.
  app.get('/games/shot/:slug', (c) => {
    c.header('x-robots-tag', 'noindex')
    const game = currentGameSites().find((g) => g.slug === c.req.param('slug'))
    return game ? c.html(gameShotPage(game)) : c.notFound()
  })
  app.post('/api/admin/games/art', async (c) => {
    if (!gameArt || !adminAuthorized(c.req.header('authorization'), deps.adminToken)) return c.json({ error: 'unauthorized' }, 401)
    const body = (await c.req.json().catch(() => ({}))) as { force?: unknown; url?: unknown }
    const sites = currentGameSites().filter((g) => typeof body.url !== 'string' || g.url === body.url)
    const result = await gameArt.backfill(sites, { force: body.force === true })
    return c.json({ ...result, games: sites.map((g) => ({ url: g.url, ...gameArt.get(g.url) })) }, 200, { 'cache-control': 'no-store' })
  })

  // Voting on comments and taking them down (forms on every game's page).
  const backPath = (v: unknown) => (typeof v === 'string' && /^\/games\/[a-z0-9-]{1,80}$/.test(v) ? v : '/games')
  app.post('/games/comments/:id/vote', async (c) => {
    const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>
    const back = backPath(body.back)
    if (!community) return c.redirect(back, 303)
    if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo(`${back}#c-${c.req.param('id')}`), 303)
    const game = gameBySlug(back.slice('/games/'.length))
    if (await writeLimited(c, 'game', body)) return game ? c.html(renderGame(c, game, { error: 'Too many votes from here. Try again shortly.' }), 429) : c.redirect(back, 303)
    const r = await community.voteComment(c.req.param('id'), who.member, body.value)
    if (!r.ok) return game ? c.html(renderGame(c, game, { error: r.error }), (r.status ?? 400) as 400) : c.redirect(back, 303)
    return c.redirect(`${back}?n=voted#c-${c.req.param('id')}`, 303)
  })
  app.post('/games/comments/:id/remove', async (c) => {
    const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>
    const back = backPath(body.back)
    if (!community) return c.redirect(back, 303)
    if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
    const who = gameMember(c)
    if (!who) return c.redirect(signinTo(back), 303)
    const r = community.removeComment(c.req.param('id'), who.member)
    const game = gameBySlug(back.slice('/games/'.length))
    if (!r.ok) return game ? c.html(renderGame(c, game, { error: r.error }), (r.status ?? 400) as 400) : c.redirect(back, 303)
    return c.redirect(`${back}?n=removed#comments`, 303)
  })

  // Every game's own page: the arcade games play here, the Daily Round plays here, the rest link out.
  app.get('/games/:slug', (c) => {
    const game = gameBySlug(c.req.param('slug'))
    return game ? c.html(renderGame(c, game)) : c.redirect('/games', 301)
  })
  // Rating, upvoting and commenting from the game's page.
  const gameAction = (name: 'rate' | 'upvote' | 'comments') =>
    app.post(`/games/:slug/${name}`, async (c) => {
      const game = gameBySlug(c.req.param('slug'))
      if (!game || !community) return c.redirect('/games', 303)
      if (!gameWriteAllowed(c)) return c.text('Forbidden', 403)
      const path = gamePath(game)
      const who = gameMember(c)
      if (!who) return c.redirect(signinTo(`${path}#community`), 303)
      const body = (await c.req.parseBody().catch(() => ({}))) as Record<string, unknown>
      if (await writeLimited(c, 'game', body)) return c.html(renderGame(c, game, { error: 'Too many actions from here. Try again shortly.' }), 429)
      const slug = gameSlug(game)
      if (name === 'rate') {
        const r = await community.rate(slug, who.member, body.stars)
        return r.ok ? c.redirect(backTo(path, 'rated', { awarded: r.awarded, badges: r.badges }), 303) : c.html(renderGame(c, game, { error: r.error }), 400)
      }
      if (name === 'upvote') {
        const on = body.on !== '0'
        const r = await community.upvote(slug, who.member, on)
        return r.ok ? c.redirect(backTo(path, on ? 'upvoted' : 'unvoted', { awarded: r.awarded, badges: r.badges }), 303) : c.html(renderGame(c, game, { error: r.error }), 400)
      }
      const r = await community.comment(slug, who.member, { body: body.body, parentId: body.parentId })
      return r.ok ? c.redirect(backTo(path, 'commented', { awarded: r.awarded, badges: r.badges }, `c-${r.comment.id}`), 303) : c.html(renderGame(c, game, { error: r.error }), (r.status ?? 400) as 400)
    })
  gameAction('rate')
  gameAction('upvote')
  gameAction('comments')
  app.get('/games/*', (c) => c.redirect('/games', 301))
  const gameCors = { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }
  app.get('/api/games/round', (c) => {
    if (!games) return c.json({ error: 'Games are unavailable.' }, 503, gameCors)
    const round = games.round(pacificGameDate())
    if (!round) return c.json({ error: 'Today’s round is not ready yet.' }, 404, gameCors)
    return c.json({ date: round.date, topic: round.topic, questions: round.questions.map(({ id, prompt, options }) => ({ id, prompt, options })) }, 200, gameCors)
  })
  app.get('/api/admin/games/round', (c) => {
    if (!games || !adminAuthorized(c.req.header('authorization'), deps.adminToken)) return c.json({ error: 'unauthorized' }, 401)
    const round = games.round(c.req.query('date') ?? pacificGameDate())
    return round ? c.json(round, 200, { 'cache-control': 'no-store' }) : c.json({ error: 'round not found' }, 404)
  })
  app.get('/api/games/leaderboard', (c) => {
    if (!games) return c.json({ error: 'Games are unavailable.' }, 503, gameCors)
    const scores = games.leaderboard(c.req.query('site'))
    return c.json({ date: pacificGameDate(), scores }, 200, gameCors)
  })
  app.post('/api/games/play', async (c) => {
    c.header('access-control-allow-origin', '*')
    if (!games) return c.json({ error: 'Games are unavailable.' }, 503)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (await writeLimited(c, 'game', body)) return c.json({ error: 'Too many game requests. Try again shortly.' }, 429)
    const started = games.start(body.site, body.playerId)
    if (!started) return c.json({ error: 'Today’s round is not ready yet, or the request is invalid.' }, 404)
    return c.json(started, 200, gameCors)
  })
  app.post('/api/games/score', async (c) => {
    c.header('access-control-allow-origin', '*')
    if (!games) return c.json({ error: 'Games are unavailable.' }, 503)
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    if (await writeLimited(c, 'game', body)) return c.json({ error: 'Too many score requests. Try again shortly.' }, 429)
    const result = games.finish(body as never)
    if (!result) return c.json({ error: 'The score could not be saved. Check that all answers are included.' }, 400)
    return c.json({ ...result, message: result.improved ? 'Good run.' : 'Your earlier score still stands.' }, 200, gameCors)
  })
  app.post('/api/admin/games/round', async (c) => {
    if (!games || !adminAuthorized(c.req.header('authorization'), deps.adminToken)) return c.json({ error: 'unauthorized' }, 401)
    const input = await c.req.json().catch(() => null)
    try {
      const result = games.publish(input)
      return c.json(result, result.created ? 201 : 200, { 'cache-control': 'no-store' })
    } catch (error) {
      return c.json({ error: error instanceof Error ? error.message : 'invalid round' }, 400)
    }
  })
  // The games community over JSON, for the CLI (`pit games …`, signed in with `pit login`) and agents.
  // Reads are open; writes need a signed-in account (Bearer pw_… token, or a same-origin session).
  const gameJson = (g: GameSite, stats?: GameStats) => ({
    slug: gameSlug(g), name: g.name, kind: g.kind, about: g.about, host: g.host, play: g.url, page: `${gameSite}${gamePath(g)}`,
    featured: Boolean(g.featured), ...(g.shot ? { screenshot: `${gameSite}${g.shot}` } : {}), ...(stats ? { rating: stats.rating, ratings: stats.ratings, upvotes: stats.upvotes, comments: stats.comments } : {}),
  })
  const apiWriter = async (c: Context<Env>) => {
    if (!community) return { error: c.json({ error: 'The games community is unavailable.' }, 503) }
    if (!gameWriteAllowed(c)) return { error: c.json({ error: 'forbidden' }, 403) }
    const who = gameMember(c)
    if (!who) return { error: c.json({ error: 'Sign in first: run `pit login`, then send the token as a Bearer header.' }, 401) }
    if (await writeLimited(c, 'game')) return { error: c.json({ error: 'Too many actions. Try again shortly.' }, 429) }
    return { who }
  }
  app.get('/api/games', (c) => {
    const sites = currentGameSites()
    const stats = community?.allStats(sites.map(gameSlug))
    return c.json({ games: sites.map((g) => gameJson(g, stats?.get(gameSlug(g)))) }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=60' })
  })
  app.get('/api/games/me', async (c) => {
    c.header('cache-control', 'no-store')
    const who = gameMember(c)
    if (!who || !community) return c.json({ error: 'Sign in first: run `pit login`.' }, 401)
    const p = await community.player(who.member.sub)
    const karma = community.karmaOf(who.member.sub)
    return c.json({ id: who.member.sub, name: displayName(who.member), karma, level: levelFor(karma), badges: p?.profile?.badges ?? [], streak: p?.profile?.streak ?? 0, history: community.karmaHistory(who.member.sub, 20), games: gameSubmissions?.mine(who.member.sub).map((s) => ({ id: s.id, slug: s.slug, name: s.name, status: s.status, tier: s.tier, featured: Boolean(s.featured) })) ?? [] })
  })
  app.get('/api/games/karma/leaderboard', async (c) => {
    if (!community) return c.json({ error: 'The games community is unavailable.' }, 503)
    const board = community.lb.boards.some((b) => b.id === c.req.query('board')) ? c.req.query('board')! : 'karma'
    const period = (['week', 'month', 'all'] as const).find((p) => p === c.req.query('period')) ?? 'week'
    const top = await community.lb.top({ board, period, limit: Math.min(100, Number(c.req.query('limit')) || 25) })
    return c.json({ board: top.board, period: top.period, rows: top.rows.map((r) => ({ rank: r.rank, id: r.id, name: r.name, value: r.value, streak: r.streak, badges: r.badges, profile: `${gameSite}/games/players/${encodeURIComponent(r.id)}` })) }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=30' })
  })
  app.get('/api/games/players/:id', async (c) => {
    const p = await community?.player(c.req.param('id'))
    if (!p) return c.json({ error: 'No such player.' }, 404)
    return c.json({ id: p.sub, name: p.name, karma: p.karma, level: p.level, badges: p.profile?.badges ?? [], streak: p.profile?.streak ?? 0, bestStreak: p.profile?.bestStreak ?? 0, ranks: p.profile?.ranks ?? {}, recent: p.recent }, 200, { 'access-control-allow-origin': '*' })
  })
  app.post('/api/games/comments/:id/vote', async (c) => {
    const w = await apiWriter(c)
    if (w.error) return w.error
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const r = await community!.voteComment(c.req.param('id'), w.who!.member, body.value)
    return r.ok ? c.json(r) : c.json(r, (r.status ?? 400) as 400)
  })
  app.post('/api/games/comments/:id/remove', async (c) => {
    const w = await apiWriter(c)
    if (w.error) return w.error
    const r = community!.removeComment(c.req.param('id'), w.who!.member)
    return r.ok ? c.json(r) : c.json(r, (r.status ?? 400) as 400)
  })
  app.post('/api/games/mine/:id/badge', async (c) => {
    if (!gameSubmissions) return c.json({ error: 'Submissions are paused.' }, 503)
    if (!gameWriteAllowed(c)) return c.json({ error: 'forbidden' }, 403)
    const who = gameMember(c)
    if (!who) return c.json({ error: 'Sign in first: run `pit login`.' }, 401)
    const r = await gameSubmissions.verifyBadge(c.req.param('id'), who.member.sub)
    return c.json({ ok: r.ok, reason: r.reason, status: r.submission?.status ?? null }, r.ok ? 200 : 400)
  })
  app.post('/api/games/mine/:id/feature', async (c) => {
    if (!featuredGames) return c.json({ error: 'Checkout is unavailable right now.' }, 503)
    if (!gameWriteAllowed(c)) return c.json({ error: 'forbidden' }, 403)
    const who = gameMember(c)
    if (!who) return c.json({ error: 'Sign in first: run `pit login`.' }, 401)
    try {
      return c.json({ ok: true, pay: await featuredGames.buy(c.req.param('id'), who.member.sub), usd: FEATURED_USD })
    } catch (error) {
      return c.json({ ok: false, error: error instanceof FeatureError ? error.message : 'Checkout is unavailable right now.' }, 400)
    }
  })
  app.get('/api/games/:slug', (c) => {
    const game = gameBySlug(c.req.param('slug'))
    if (!game) return c.json({ error: 'No such game.' }, 404)
    const slug = gameSlug(game)
    const who = gameMember(c)
    const strip = (list: Comment[]): unknown[] => list.map((x) => ({ id: x.id, parentId: x.parentId, author: { id: x.sub, name: x.name, karma: x.authorKarma, level: x.authorLevel }, body: x.body, removed: x.removed, score: x.score, up: x.up, down: x.down, mine: x.mine, createdAt: new Date(x.createdAt).toISOString(), folded: x.folded, replies: strip(x.replies) }))
    return c.json({ game: gameJson(game, community?.stats(slug)), mine: community?.mine(slug, who?.member.sub) ?? null, comments: community ? strip(community.thread(slug, who?.member.sub)) : [] }, 200, { 'cache-control': 'no-store' })
  })
  app.post('/api/games/:slug/rate', async (c) => {
    const game = gameBySlug(c.req.param('slug'))
    if (!game) return c.json({ error: 'No such game.' }, 404)
    const w = await apiWriter(c)
    if (w.error) return w.error
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const r = await community!.rate(gameSlug(game), w.who!.member, body.stars)
    return r.ok ? c.json(r) : c.json(r, 400)
  })
  app.post('/api/games/:slug/upvote', async (c) => {
    const game = gameBySlug(c.req.param('slug'))
    if (!game) return c.json({ error: 'No such game.' }, 404)
    const w = await apiWriter(c)
    if (w.error) return w.error
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const r = await community!.upvote(gameSlug(game), w.who!.member, body.on !== false)
    return r.ok ? c.json(r) : c.json(r, 400)
  })
  app.post('/api/games/:slug/comments', async (c) => {
    const game = gameBySlug(c.req.param('slug'))
    if (!game) return c.json({ error: 'No such game.' }, 404)
    const w = await apiWriter(c)
    if (w.error) return w.error
    const body = (await c.req.json().catch(() => ({}))) as Record<string, unknown>
    const r = await community!.comment(gameSlug(game), w.who!.member, { body: body.body, parentId: body.parentId })
    return r.ok ? c.json({ ...r, url: `${gameSite}${gamePath(game)}#c-${r.comment.id}` }, 201) : c.json(r, (r.status ?? 400) as 400)
  })
  app.get('/', async (c) => {
    const businesses = deps.listings?.directory({ limit: 6 }).listings ?? []
    return c.html(homePage(await registry.stats(), { newsletter: newsletter?.enabled ?? false, businesses, votes: voteView(businesses.map((l) => ['listing', l.domain]), '/') }))
  })

  // --- newsletter (double opt-in) ------------------------------------------------
  // The one signup endpoint for every Profullstack property: the @profullstack/footer form posts here with a
  // hidden `site` (its hostname), plain HTML, no script. The answer is a page that says to check the inbox
  // and links back to that site.
  const origin = (site: unknown) => {
    const source = normalizeSource(site)
    return { source, pit: brandFor(source).pit }
  }
  app.get('/subscribe', (c) => {
    if (!newsletter?.enabled) return c.notFound()
    return c.html(newsletterPage('form', origin(c.req.query('site'))))
  })
  app.post('/subscribe', async (c) => {
    if (!newsletter?.enabled) return c.notFound()
    const form = await c.req.parseBody().catch(() => ({}) as Record<string, unknown>)
    const from = origin(form.site ?? c.req.query('site'))
    if (await writeLimited(c, 'subscribe', form)) return c.html(newsletterPage('limited', from), 429, { 'retry-after': '30' })
    // The honeypot: a field people never see. A bot that fills it gets the normal answer and nothing else.
    if (typeof form.website === 'string' && form.website !== '') return c.html(newsletterPage('check', from))
    const result = await newsletter.signup(form.email, from.source)
    const page = result === 'sent' || result === 'already' ? 'check' : result
    return c.html(newsletterPage(page, from), page === 'check' ? 200 : page === 'failed' ? 503 : 400)
  })
  // JSON for scripts and other sites' pages (CORS: any origin may post an address; nothing is read back).
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' }
  // Preflight for the result tools on other sites (public/widgets.js): votes, summaries, listen and the token exchange.
  app.options('/api/*', (c) =>
    c.body(null, 204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET, POST, OPTIONS', 'access-control-allow-headers': 'content-type, x-fingerprint, authorization, x-summary-pass', 'access-control-max-age': '86400' }),
  )
  app.options('/api/subscribe', (c) => c.body(null, 204, { ...cors, 'access-control-allow-headers': 'content-type, x-fingerprint' }))
  app.post('/api/subscribe', async (c) => {
    for (const [k, v] of Object.entries(cors)) c.header(k, v)
    if (!newsletter?.enabled) return c.json({ error: 'The newsletter is not open on this instance.' }, 404)
    const body = (await c.req.json().catch(() => ({}))) as { email?: unknown; site?: unknown; fp?: unknown }
    if (await writeLimited(c, 'subscribe', body)) {
      c.header('retry-after', '30')
      return c.json({ error: 'Too many requests. Try again shortly.' }, 429)
    }
    const result = await newsletter.signup(body.email, body.site)
    if (result === 'sent' || result === 'already') return c.json({ ok: true, status: 'check-inbox' })
    const status = { invalid: 400, undeliverable: 400, failed: 503 }[result]
    return c.json({ ok: false, status: result }, status as 400 | 503)
  })
  app.get('/confirm', (c) => {
    if (!newsletter) return c.notFound()
    const done = newsletter.confirm(c.req.query('t'))
    return done ? c.html(newsletterPage('confirmed', origin(done.source))) : c.html(newsletterPage('expired'), 410)
  })
  // Subscribers by property, for an admin: bearer token, or a signed-in pit.world admin account in a browser.
  const subscriberAdmin = (c: Context<Env>) => {
    if (adminAuthorized(c.req.header('authorization'), deps.adminToken)) return true
    const a = deps.accounts
    const me = a ? a.accounts.sessionAccount(parseCookies(c.req.header('cookie'))[SESSION_COOKIE]) : null
    return Boolean(me && (a!.admins ?? []).includes(me.sub))
  }
  // The nightly report's numbers for one UTC day (src/admin-stats.ts): counts only. Default yesterday.
  app.get('/api/admin/stats.json', (c) => {
    if (!subscriberAdmin(c)) return c.json({ error: 'unauthorized' }, 401)
    const day = c.req.query('day') ?? new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
    if (!dayRange(day)) return c.json({ error: 'day must be YYYY-MM-DD' }, 400)
    c.header('cache-control', 'no-store')
    return c.json(
      nightlyStats(
        {
          ...(deps.accounts ? { accounts: deps.accounts.accounts } : {}),
          ...(deps.summarizer ? { summarizer: deps.summarizer } : {}),
          ...(deps.summaryPasses ? { passes: deps.summaryPasses } : {}),
          ...(deps.listings ? { listings: deps.listings } : {}),
          ...(newsletter ? { newsletter } : {}),
          ...(deps.votes ? { votesDb: deps.votes.db } : {}),
        },
        day,
      ),
    )
  })
  app.get('/api/admin/subscribers.json', (c) => {
    if (!newsletter || !subscriberAdmin(c)) return c.json({ error: 'unauthorized' }, 401)
    const source = normalizeSource(c.req.query('site')) ?? undefined
    c.header('cache-control', 'no-store')
    return c.json({ total: newsletter.count(), pending: newsletter.pendingCount(), properties: newsletter.byProperty(), ...(c.req.query('list') !== undefined || source ? { subscribers: newsletter.subscribers(source) } : {}) })
  })
  app.get('/admin/subscribers', (c) => {
    if (!newsletter) return c.notFound()
    if (!subscriberAdmin(c)) return c.html('<!doctype html><title>Sign in</title><p>Sign in as a pit.world admin: <a href="/signin?next=/admin/subscribers">sign in</a>.</p>', 401)
    const source = normalizeSource(c.req.query('site')) ?? undefined
    c.header('cache-control', 'no-store')
    return c.html(subscribersAdminPage(newsletter.byProperty(), newsletter.subscribers(source), { total: newsletter.count(), pending: newsletter.pendingCount(), ...(source ? { site: source } : {}) }))
  })
  app.get('/api/admin/subscribers.csv', (c) => {
    if (!newsletter || !subscriberAdmin(c)) return c.json({ error: 'unauthorized' }, 401)
    return c.body(newsletter.csv(normalizeSource(c.req.query('site')) ?? undefined), 200, { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store' })
  })
  app.get('/privacy', (c) => c.html(privacyPage()))
  app.get('/settings', (c) => c.html(settingsPage(browserLanguage(c.req.header('accept-language')))))
  app.get('/about', (c) => c.html(aboutPage()))
  app.get('/why', (c) => c.html(whyPage()))
  // Share: check the signed result, keep it, and send the reader to its own page.
  app.get('/share', (c) => {
    const slug = shares.save({ u: c.req.query('u'), t: c.req.query('t'), d: c.req.query('d'), i: c.req.query('i'), s: c.req.query('s') })
    if (!slug) return c.html(shareMissingPage('That share link does not check out', 'It is broken or was changed. Search again and use Share under the result.'), 400)
    return c.redirect(resultPath(slug), 303)
  })
  app.get('/result/*', (c) => {
    let slug = ''
    try {
      slug = decodeURIComponent(c.req.path.slice('/result/'.length))
    } catch {}
    const shared = slug ? shares.get(slug) : null
    if (!shared) return c.html(shareMissingPage('Not shared yet', 'Nobody has shared that result. Search for it, then use Share under it.'), 404)
    const back = resultPath(shared.slug)
    const view = voteView([['result', shared.url]], back, '')
    const listing = deps.listings?.toPublic(shared.host) ? shared.host : null
    return c.html(sharedResultPage(shared, view, listing))
  })
  app.get('/bot', (c) => c.html(botPage()))
  // MCP servers pitbot found and proved (services/crawler/src/mcp.ts). Read from the crawler over loopback.
  const foundMcps = async (query: string, limit: number): Promise<{ items: FoundMcp[]; total: number } | null> => {
    try {
      const base = deps.crawlerUrl ?? process.env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807'
      // threatcrush-disable-next-line js-ssrf-outbound-request  fixed loopback address from configuration, never from a request
      const response = await (deps.fetch ?? fetch)(`${base.replace(/\/+$/, '')}/api/v1/mcp?${new URLSearchParams({ q: query, limit: String(limit) })}`, { signal: AbortSignal.timeout(3_000) })
      if (!response.ok) return null
      const body = (await response.json()) as { items?: FoundMcp[]; total?: number }
      return { items: body.items ?? [], total: body.total ?? 0 }
    } catch {
      return null
    }
  }
  app.get('/api/mcps', async (c) => {
    const n = Number(c.req.query('limit'))
    const found = await foundMcps((c.req.query('q') ?? '').slice(0, 200), Number.isFinite(n) && n > 0 ? Math.min(n, 100) : 20)
    if (!found) return c.json({ error: 'The crawler did not answer. Try again shortly.' }, 503)
    return c.json(found)
  })
  app.get('/mcps', async (c) => {
    const query = (c.req.query('q') ?? '').slice(0, 200)
    const found = await foundMcps(query, 50)
    return c.html(mcpsPage({ query, items: found?.items ?? [], total: found?.total ?? 0, error: found ? null : 'The list is unavailable for a moment. Try again shortly.' }), found ? 200 : 503)
  })
  // Sites, pages, feeds, sitemaps and OPML into our own index (src/submit-routes.ts).
  mountSubmit(app, { crawlerUrl: deps.crawlerUrl ?? process.env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807', blocked: adultSite, limited, writeLimited: (c, body) => writeLimited(c, 'submit', body), ...(deps.fetch ? { fetch: deps.fetch } : {}) })
  // pitbot's live status: the crawler is its own service, read over loopback.
  app.get('/status', async (c) => {
    c.header('cache-control', 'no-store')
    return c.html(statusPage(await crawlStatus()))
  })
  app.get('/api/status', async (c) => {
    c.header('cache-control', 'no-store')
    c.header('access-control-allow-origin', '*')
    return c.json(await crawlStatus())
  })
  app.get('/connect', (c) => c.html(connectPage()))
  // The house form guard on the invoice form: a signed token minted with the page (a bot that POSTs
  // without rendering /build has none), a fill-time floor and the honeypot. Rate limiting stays ours.
  const orderGuard = deps.buildInvoicing
    ? createFormGuard({
        secret: deps.buildInvoicing.guard?.secret || deps.buildInvoicing.key,
        binding: 'build-invoice',
        honeypotField: 'website',
        rateLimit: false,
        ...(deps.buildInvoicing.guard?.minAgeMs !== undefined ? { minAgeMs: deps.buildInvoicing.guard.minAgeMs } : {}),
      })
    : null
  const guardHtml = async () => (orderGuard ? orderGuard.hiddenHTML(await orderGuard.issue(), { className: 'hp' }) : undefined)
  // /build is an A/B test (src/build-ab.ts): a random first-party id in a /build-only cookie picks the
  // variant, and every funnel step is a row in pit.world's own store. ?variant=a|b forces one for QA,
  // and those visits (and visits from internal addresses) are recorded as qa, outside the report.
  const buildAb = deps.buildAb ?? new BuildAb()
  const internal = new Set(deps.internalIps ?? [])
  const abOf = (c: Context<Env>) => {
    const raw = parseCookies(c.req.header('cookie'))[AB_COOKIE] ?? ''
    const [kept, keptForced] = raw.split('~')
    const forced = forcedVariant(c.req.query('variant')) ?? forcedVariant(keptForced)
    const id = validVisitorId(kept) ? kept : newVisitorId()
    const value = forced ? `${id}~${forced}` : id
    if (value !== raw) c.header('set-cookie', `${AB_COOKIE}=${value}; Path=/build; Max-Age=${AB_COOKIE_MAX_AGE}; HttpOnly; Secure; SameSite=Lax`, { append: true })
    const ua = c.req.header('user-agent')
    return { id, variant: forced ?? variantFor(id), bot: isBotUa(ua), qa: Boolean(forced) || internal.has(c.env?.ip || '') }
  }
  const step = (v: ReturnType<typeof abOf>, s: Step, ref?: string) => {
    try {
      buildAb.record(v.id, v.variant, s, { bot: v.bot, qa: v.qa, ...(ref ? { ref } : {}) })
    } catch (e) {
      console.error('build ab:', e instanceof Error ? e.message : e)
    }
  }
  app.get('/build', async (c) => {
    c.header('cache-control', 'no-store')
    const v = abOf(c)
    step(v, 'view')
    return c.html(buildPage({ invoicing: Boolean(deps.buildInvoicing), guard: await guardHtml(), variant: v.variant, pixel: true }))
  })
  // The page's 1x1 image: a browser that renders the page, not a script that fetches HTML.
  const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (ch) => ch.charCodeAt(0))
  app.get('/build/seen.gif', (c) => {
    if (validVisitorId((parseCookies(c.req.header('cookie'))[AB_COOKIE] ?? '').split('~')[0])) step(abOf(c), 'seen')
    return c.body(PIXEL, 200, { 'content-type': 'image/gif', 'cache-control': 'no-store' })
  })
  // A's "Start building" (and B's secondary link): counted here, then on to chovy.com with the variant in ref.
  app.get('/build/go', (c) => {
    const idea = (c.req.query('idea') ?? '').trim()
    if (!idea) return c.redirect('/build')
    const v = abOf(c)
    step(v, 'idea')
    step(v, 'handoff')
    const to = new URL(LINKS.chovyStart)
    to.searchParams.set('idea', idea.slice(0, 2000))
    to.searchParams.set('plan', 'starter')
    to.searchParams.set('ref', `pitworld-${v.variant}`)
    return c.redirect(to.href, 302)
  })
  // B's step 2, on pit.world: the idea back, what you get, the plan, one email for the invoice.
  app.post('/build/plan', async (c) => {
    const form = (await c.req.parseBody()) as Record<string, string>
    const idea = String(form.idea ?? '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, ' ').trim().slice(0, 2000)
    if (!idea) return c.redirect('/build')
    const v = abOf(c)
    step(v, 'idea')
    if (!deps.buildInvoicing) return c.redirect(`/build/go?idea=${encodeURIComponent(idea)}`)
    c.header('cache-control', 'no-store')
    return c.html(buildPlanPage({ idea, invoicing: true, guard: await guardHtml(), pixel: true }))
  })
  // /build by invoice: yearly = one $20 invoice repeating yearly; monthly = $9 now + $2 a month from day 31. The buyer lands on the one due now.
  const orderLimit = new RateLimiter(3, 0.2)
  app.post('/build/invoice', async (c) => {
    const cfg = deps.buildInvoicing
    if (!cfg || !orderGuard) return c.redirect('/build')
    const form = (await c.req.parseBody()) as Record<string, string>
    const v = abOf(c)
    const again = async (error: string, status: 400 | 429 | 502) => {
      const guard = await guardHtml()
      // B's buyers came from step 2, so they get step 2 back with their idea still in it.
      return v.variant === 'b' && String(form.idea ?? '').trim()
        ? c.html(buildPlanPage({ idea: String(form.idea).trim().slice(0, 2000), invoicing: true, error, values: form, guard }), status)
        : c.html(buildPage({ invoicing: true, error, values: form, guard, variant: v.variant }), status)
    }
    if (await writeLimited(c, 'order', form, (ip) => orderLimit.take(ip || 'unknown'))) return again('Too many orders from you just now. Try again in a few minutes.', 429)
    // No token, a forged one or a filled honeypot: told it worked (back to /build), no invoice, no email.
    // A stale page or a too-fast submit is a person often enough to get the form back instead.
    const verdict = await orderGuard.check({ fields: form, ip: c.env?.ip || null })
    if (verdict.action === 'drop') {
      console.log('build order: dropped by form guard:', verdict.reason)
      return c.redirect('/build')
    }
    if (verdict.action === 'retry') return again('That page had been open a while. Please send it again.', 400)
    try {
      const order = readOrder(form)
      // Stock contact-form spam is answered like the honeypot: back to /build, no invoice, no email.
      if (looksLikeSpam(order)) {
        console.log('build order: spam ignored from', order.email)
        return c.redirect('/build')
      }
      const { build } = await orderByInvoice(cfg, order)
      step(v, 'checkout', build.id)
      return c.redirect(build.url)
    } catch (e) {
      return again(e instanceof Error ? e.message : String(e), e instanceof OrderError && !e.message.startsWith('pay.agent') ? 400 : 502)
    }
  })
  // The test's numbers (admin): visitors and each funnel step per variant, with a significance note.
  app.get('/api/admin/build-ab.json', async (c) => {
    if (!subscriberAdmin(c)) return c.json({ error: 'unauthorized' }, 401)
    if (deps.buildInvoicing && c.req.query('refresh') !== '0') await refreshPaid(buildAb, deps.buildInvoicing.payAgentUrl, deps.buildInvoicing.fetch).catch(() => 0)
    const days = Number(c.req.query('days'))
    const report = buildAb.report(Number.isFinite(days) && days > 0 ? Date.now() - days * 86_400_000 : 0)
    c.header('cache-control', 'no-store')
    return c.json({ ...report, text: formatReport(report) })
  })
  app.get('/start', (c) => c.html(startPage()))
  // /promote and its sub-routes are mounted by mountPromote when accounts are on.

  // The global footer every fleet site fetches server-side and prints last in <body> (footer.ts).
  app.get('/snippets/:file{footer\\.(html|tmpl)}', (c) => {
    const html = snippetFor(c.req.query('site'))
    if (html === null) return c.text('?site=<your host> is required', 400)
    // Sites with the shared Profullstack footer get no second network footer.
    // Other Moshpit sites get the pit.world one; clearnet members get the neutral one.
    return c.body(html, 200, { 'content-type': 'text/html; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=3600' })
  })

  // --- the pit.world ring ----------------------------------------------------------
  useListings(deps.listings ? () => deps.listings!.ringMembers() : null)
  app.get('/ring', (c) => c.html(ringPage({ mirror: deps.ringSync?.last ?? null })))
  if (deps.directory) {
    const dir = deps.directory
    // Without `c` the view is an anonymous visitor's: no Adult category in it at all.
    const current = (c?: Context<Env>) => {
      dir.touch()
      return directoryView(dir, Date.now(), { member: c ? Boolean(member(c)) : false })
    }
    const ADULT_PATH = '/directory/adult'
    const signIn = `/signin?next=${encodeURIComponent(ADULT_PATH)}`
    /** Every adult response: never indexed, never cached for someone else. */
    const adultHeaders = (c: Context<Env>) => {
      c.header('x-robots-tag', 'noindex, nofollow')
      c.header('cache-control', 'private, no-store')
    }
    app.get('/directory', (c) => {
      const v = current(c)
      // A member's front page carries the Adult (18+) entry, so it is theirs alone.
      if (v.adult) c.header('cache-control', 'private, no-store')
      return c.html(directoryHome(v, c.req.query('q') ?? ''))
    })
    app.get('/directory/new', (c) => c.html(directoryNew(current())))
    // Bulk submit (src/bulk-directory.ts): the paste page, its CSS and script (the CSP allows no inline ones), the API.
    const bulk = deps.bulk
    if (bulk) {
      const widget = cspSafeWidget(
        renderWidget({
          action: '/api/submit/bulk',
          title: 'Submit sites to the directory',
          intro: 'Paste one domain or a thousand (one per line, or separated by commas or spaces; JSON, CSV and OPML work too). Each one is validated, scanned, described, screenshotted and filed in the right category on its own. Nothing waits for a person.',
          button: 'Validate, Scan, Submit',
        }),
      )
      app.get('/directory/submit', (c) => c.html(directorySubmitPage(widget, BULK_CAPS)))
      app.get('/directory/submit.css', (c) => c.body(`${BULK_STYLES}\n${SUBMIT_THEME}`, 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
      app.get('/directory/submit.js', (c) => c.body(BULK_SCRIPT, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
      // The guided flow for one site (Website, Screenshot, Review, Badge, Live): same engine and caps, held for review.
      const guided = cspSafeGuided(
        guidedUi.renderGuidedWidget({
          action: '/api/submit/bulk',
          site: 'pit.world',
          badge: Boolean(bulk.badge),
          title: 'Submit your site',
          intro: 'Paste your URL. pit.world checks it, takes a screenshot and writes the listing; you review it and it goes live in the directory.',
        }),
      )
      // The package ships these two but its types do not declare them.
      const { GUIDED_SCRIPT, GUIDED_STYLES } = guidedUi as unknown as { GUIDED_SCRIPT: string; GUIDED_STYLES: string }
      const guidedJs = guidedScript(GUIDED_SCRIPT, SHARE_SCRIPT)
      app.get('/directory/submit/guided', (c) => c.html(directoryGuidedPage(guided, BULK_CAPS)))
      app.get('/directory/submit/guided.css', (c) => c.body(`${GUIDED_STYLES}\n${SHARE_STYLES}\n${GUIDED_THEME}`, 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
      app.get('/directory/submit/guided.js', (c) => c.body(guidedJs, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
      // The package's own guided page carries inline style and script, which the CSP refuses: send people to ours.
      app.get('/api/submit/bulk/guided', (c) => c.redirect('/directory/submit/guided', 301))
      // Who is submitting: an admin (no cap), a signed-in member (an account's cap) or anyone (an IP's cap).
      const contexts = new WeakMap<Request, Context<Env>>()
      app.use('/api/submit/bulk', async (c, next) => {
        if (c.req.method === 'POST' && limited(c)) {
          c.header('retry-after', '30')
          return c.json({ error: 'rate_limited', detail: 'Too many requests. Try again shortly.' }, 429)
        }
        contexts.set(c.req.raw, c)
        await next()
      })
      // `guided` is a handler option the package's types do not list yet.
      const bulkRoutes: Parameters<typeof mountBulkSubmit>[2] & { guided?: false } = {
        basePath: '/api/submit/bulk',
        page: false,
        guided: false,
        // Behind the relay the forwarded host is not ours to trust: status URLs always name pit.world.
        publicOrigin: deps.accounts?.site ?? process.env.PIT_SITE ?? 'https://pit.world',
        identify: (req) => {
          const c = contexts.get(req)
          const ip = c?.env?.ip ?? null
          if (!c) return { account: null, ip }
          const bearer = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
          const me = member(c)
          if (subscriberAdmin(c)) return { account: `${UNLIMITED_PREFIX}${me?.sub ?? 'token'}`, ip }
          if (me) return { account: `acct:${me.sub}`, ip }
          if (bearer) return null
          return { account: null, ip }
        },
      }
      mountBulkSubmit(app, bulk, bulkRoutes)
    }
    // Screenshots and favicons the bulk flow stored, by file name only.
    if (deps.bulkShotsDir) {
      const dirPath = deps.bulkShotsDir
      app.get('/directory/shots/:file', (c) => {
        const file = c.req.param('file')
        const host = file.replace(/(-og|-icon)?\.[a-z]+$/, '')
        if (!SHOT_FILE.test(file) || !fileExists(joinPath(dirPath, file))) return c.notFound()
        // An adult site's pictures are a member's alone, like the rest of the category.
        if (dir.isAdult(host)) {
          adultHeaders(c)
          if (!member(c)) return c.notFound()
        } else c.header('cache-control', 'public, max-age=86400')
        return c.body(readFileBytes(joinPath(dirPath, file)), 200, { 'content-type': shotType(file) })
      })
    }
    app.get('/directory/site/:host', (c) => {
      const page = directorySite(current(c), c.req.param('host'))
      if (!page) return c.notFound()
      if (page.adult) adultHeaders(c)
      return c.html(page.html)
    })
    // The Adult (18+) category: signed-in members only. Anyone else is sent to sign in and comes back here.
    const adultPage = (c: Context<Env>) => {
      adultHeaders(c)
      const html = directoryAdult(current(c), c.req.query('q') ?? '', Number(c.req.query('page')) || 1)
      return html ? c.html(html) : c.redirect(signIn, 302)
    }
    app.get(ADULT_PATH, adultPage)
    app.get(`${ADULT_PATH}/*`, adultPage)
    app.get('/directory/:cat', (c) => {
      const html = directoryCategory(current(), c.req.param('cat'))
      return html ? c.html(html) : c.notFound()
    })
    app.get('/directory/:cat/:sub', (c) => {
      const html = directorySubcategory(current(), c.req.param('cat'), c.req.param('sub'), Number(c.req.query('page')) || 1)
      return html ? c.html(html) : c.notFound()
    })
    app.get('/api/directory', (c) => {
      // Adult entries are listed only on an explicit category=adult from a signed-in account (session or account token).
      if ((c.req.query('category') ?? '').trim().toLowerCase() === 'adult') {
        adultHeaders(c)
        const v = current(c)
        if (!v.adult) return c.json({ error: 'sign-in-required', message: ADULT_SIGN_IN, signin: `https://pit.world${signIn}` }, 401)
        return c.json(directoryAdultJson(v))
      }
      const run = deps.sisterImport?.() ?? null
      // The import report without its adult tally: that count is nobody's business but a member's.
      const imported = run ? { ran_at: run.ran_at, sources: run.sources.map((r) => ('error' in r ? r : (({ adult: _adult, ...rest }) => rest)(r))) } : null
      return c.json({ ...directoryJson(current()), ...(imported ? { import: imported } : {}) }, 200, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' })
    })
    // A site filed under Adult has no business listing page: /b/<host> and the listing API send a
    // visitor to sign in, and a member to the category, the one place it is shown.
    const listingGate = async (c: Context<Env>, next: () => Promise<void>) => {
      let domain = c.req.param('domain') ?? c.req.query('domain') ?? ''
      if (!domain && c.req.method === 'POST' && /json/i.test(c.req.header('content-type') ?? '')) {
        const body = (await c.req.json().catch(() => null)) as { domain?: unknown } | null
        if (typeof body?.domain === 'string') domain = body.domain
      }
      if (!domain || !dir.isAdult(domain)) return next()
      adultHeaders(c)
      const signedIn = Boolean(member(c))
      if (c.req.path.startsWith('/api/')) return signedIn ? c.json({ error: 'adult-category', message: 'Adult (18+) sites are listed only in the Adult category.', url: `https://pit.world${ADULT_PATH}` }, 403) : c.json({ error: 'sign-in-required', message: ADULT_SIGN_IN, signin: `https://pit.world${signIn}` }, 401)
      return c.redirect(signedIn ? ADULT_PATH : signIn, 302)
    }
    app.use('/b/:domain', listingGate)
    app.use('/b/:domain/*', listingGate)
    app.use('/api/listing', listingGate)
    app.use('/api/listing/*', listingGate)
    // Staff: file sites in bulk. POST a JSON array of {name, url, description, tags}; ?category=adult files them under Adult (18+).
    if (deps.directorySites) {
      const sites = deps.directorySites
      app.post('/api/admin/directory/seed', async (c) => {
        c.header('cache-control', 'no-store')
        if (!subscriberAdmin(c)) return c.json({ error: 'unauthorized' }, 401)
        const body = await c.req.json().catch(() => null)
        const rows = Array.isArray(body) ? body : Array.isArray(body?.entries) ? body.entries : null
        const category = c.req.query('category') ?? (Array.isArray(body) ? '' : String(body?.category ?? ''))
        if (!rows || rows.length > 2000) return c.json({ error: 'send a JSON array of {name, url, description, tags} (at most 2000)' }, 400)
        const report = seedDirectory(sites, rows, category)
        return report ? c.json(report) : c.json({ error: 'category must be adult or a directory path like computers/software' }, 400)
      })
    }
  }
  app.get('/api/ring', (c) =>
    // Member sites fetch this server-side; the CORS header lets a browser-only site use it too.
    c.json(ringJson(), 200, { 'access-control-allow-origin': '*', 'cache-control': 'public, max-age=300' }),
  )
  app.get('/ring/opml', (c) => c.body(ringOpml(ringSites()), 200, { 'content-type': 'text/x-opml; charset=utf-8', 'cache-control': 'public, max-age=900' }))
  app.get('/ring/:to{next|prev|previous|random}', (c) => {
    // ?from= is the house shape; ?host=, ?url= and ?via= are what other rings send; the Referer is the last resort.
    const from = c.req.query('from') ?? c.req.query('host') ?? c.req.query('url') ?? c.req.query('via') ?? c.req.header('referer')
    const to = c.req.param('to')
    const site = to === 'random' ? randomSite(from) : neighbors(from)[to === 'next' ? 'next' : 'prev']
    c.header('cache-control', 'no-store')
    return c.redirect(siteHref(site, c.req.query('direct') === '1'), 302)
  })
  // Remote MCP (Streamable HTTP, stateless, no sign-in): the read-only `pit mcp` tools
  // (search, summarize, corpus, listings, Moshpit lookups) for chat apps such as
  // c0mpute.com/chat, which turns it on by default. Writes and promo tools are not offered.
  app.post('/mcp', async (c) => {
    if (limited(c)) return c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'rate limited, try again in a minute' }, id: null }, 429)
    const [{ createMcpServer }, { WebStandardStreamableHTTPServerTransport }] = await Promise.all([
      import('./mcp.js'),
      import('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'),
    ])
    const server = createMcpServer(undefined, { public: true })
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
    await server.connect(transport)
    try {
      const res = await transport.handleRequest(c.req.raw)
      res.headers.set('access-control-allow-origin', '*')
      return res
    } finally {
      void transport.close().catch(() => {})
      void server.close().catch(() => {})
    }
  })
  app.on(['GET', 'DELETE'], '/mcp', (c) =>
    c.json({ jsonrpc: '2.0', error: { code: -32000, message: 'pit.world MCP is stateless: POST JSON-RPC to https://pit.world/mcp' }, id: null }, 405, { allow: 'POST' }),
  )
  app.get('/offline', (c) => c.html(offlinePage()))
  app.get('/health', (c) => c.json({ ok: true, providers: Object.keys(deps.keys).filter((k) => deps.keys[k as keyof Keys]) }))
  // pwamart.com store listing: ownership proof for https://pit.world
  app.get('/.well-known/pwamart.txt', (c) => c.body('19278327af99806655813c4a\n', 200, { 'content-type': 'text/plain; charset=utf-8' }))
  app.get('/robots.txt', (c) =>
    c.body('User-agent: *\nDisallow: /search\nDisallow: /share\nDisallow: /api/\nDisallow: /directory/adult\nAllow: /\nSitemap: https://pit.world/sitemap.xml\n', 200, { 'content-type': 'text/plain; charset=utf-8' }),
  )
  // /sitemap.xml is an index; the listings get as many child sitemaps as they need (src/sitemap.ts).
  const sitemaps = new SitemapCache()
  const xmlBody = (c: Context<Env>, body: string) => c.body(body, 200, { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=900' })
  const sitePagePaths = () => ['/', '/games', ...currentGameSites().map(gamePath), '/games/leaderboard', '/games/karma', '/games/submit', '/connect', '/start', '/build', '/api', '/mcps', ...(deps.promoters ? ['/promote'] : []), '/ring', ...(deps.directory ? directoryPaths(directoryView(deps.directory)) : []), '/b', '/featured', '/why', '/about', '/privacy', '/submit', '/status', '/bot']
  const listingMaps = () => (deps.listings ? Number(sitemaps.get('count', () => String(listingSitemapCount(deps.listings!.sitemapCount())))) : 0)
  app.get('/sitemap.xml', (c) =>
    xmlBody(c, sitemaps.get('index', () => {
      const now = Date.now()
      const maps = [
        { loc: '/sitemaps/pages.xml' },
        ...(deps.listings ? [{ loc: '/sitemaps/pros.xml' }] : []),
        ...Array.from({ length: listingMaps() }, (_, i) => {
          const page = deps.listings!.sitemapPage(i * LISTINGS_PER_SITEMAP, LISTINGS_PER_SITEMAP)
          return { loc: `/sitemaps/listings-${i + 1}.xml`, lastmod: Math.min(now, Math.max(0, ...page.map((e) => e.lastmod))) }
        }),
        ...(shares.slugs().length ? [{ loc: '/sitemaps/results.xml' }] : []),
      ]
      return sitemapIndex(maps)
    })),
  )
  app.get('/sitemaps/pages.xml', (c) => xmlBody(c, sitemaps.get('pages', () => urlset(sitePagePaths().map((loc) => ({ loc }))))))
  app.get('/sitemaps/results.xml', (c) => xmlBody(c, sitemaps.get('results', () => urlset(shares.slugs().map((slug) => ({ loc: resultPath(slug) }))))))
  app.get('/sitemaps/pros.xml', (c) =>
    deps.listings
      ? xmlBody(c, sitemaps.get('pros', () => urlset(prosHubPaths(deps.listings!.indexableCategoryCounts(), PROS_PER_PAGE, MAX_PROS_PAGE, PRO_CATEGORIES.map((cat) => cat.slug)).map((loc) => ({ loc })))))
      : c.notFound(),
  )
  app.get('/sitemaps/:file{listings-[0-9]+\\.xml}', (c) => {
    const n = Number(/(\d+)/.exec(c.req.param('file'))?.[1] ?? 0)
    if (!deps.listings || n < 1 || n > listingMaps()) return c.notFound()
    return xmlBody(c, sitemaps.get(`listings-${n}`, () =>
      urlset(deps.listings!.sitemapPage((n - 1) * LISTINGS_PER_SITEMAP, LISTINGS_PER_SITEMAP).map((e) => ({ loc: `/b/${encodeURIComponent(e.domain)}`, lastmod: e.lastmod })))))
  })
  // The IndexNow key file: how Bing and Yandex check that our pings come from pit.world.
  if (deps.indexNow) {
    const key = deps.indexNow.key
    app.get(deps.indexNow.keyPath, (c) => c.body(`${key}\n`, 200, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=86400' }))
  }
  app.get('/llms.txt', (c) =>
    c.body(
      `# pit.world

> Private web search, the Moshpit network's front door, and an open training corpus of pit.world's own crawl index.

- [API docs](https://pit.world/api): JSON, CORS open, no key for search.
- [Search API](https://pit.world/api#search): GET /api/search?q=
- [Happy Hour](https://happy.hour.pit.world/): Restaurant deals, happy hours and buffets in 104 metro areas worldwide. [Public diner leaderboard](https://happy.hour.pit.world/leaderboard).
- [Training corpus](https://pit.world/api#corpus): GET /api/corpus?q=saas,business,crypto&limit=100&cursor= (full page text, keyset paging; commas = any of the terms). Free preview 20 pages a day, then $1 per 1,000 pages by x402 (per request or credit pack) or CoinPay invoice. GET /api/corpus/stats is free.
- [Training opt-outs](https://pit.world/api#corpus-policy): pages with noai (X-Robots-Tag or meta robots), TDMRep reservations, or robots.txt rules against AI-training crawlers are never in the corpus.
- [pitbot](https://pit.world/bot): the crawler, and how to keep it out.
- MCP: \`claude mcp add pit -- pit mcp\` (tools: search, corpus, summarize, submit_urls, submit_domains, batch_status, moshpit_resolve, ...)
- Remote MCP (no sign-in, read-only tools): \`https://pit.world/mcp\` (Streamable HTTP), e.g. \`claude mcp add --transport http pit https://pit.world/mcp\`
`,
      200,
      { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'public, max-age=3600' },
    ),
  )
  app.get('/opensearch.xml', (c) => c.body(openSearchXml(), 200, { 'content-type': 'application/opensearchdescription+xml; charset=utf-8' }))

  // Suggestions cost nothing and call nobody: bangs, and a Moshpit name as typed.
  app.get('/suggest', (c) => {
    const q = normalizeQuery(c.req.query('q') ?? '')
    const out: string[] = []
    const last = q.split(' ').pop() ?? ''
    if (last.startsWith('!')) for (const bang of BANGS) for (const alias of bang.aliases ?? []) if (`!${alias}`.startsWith(last.toLowerCase())) out.push(`${q.slice(0, q.length - last.length)}!${alias}`)
    return c.json([q, out.slice(0, 8)], 200, { 'cache-control': 'no-store' })
  })

  app.get('/search', async (c) => {
    const query = normalizeQuery(c.req.query('q') ?? '')
    if (!query) return c.redirect('/', 302)
    const bang = parseBang(query)
    if (bang) return c.redirect(bang.url, 302)
    // A browser searches a typed w3bs://chovy.hacker because it cannot load the scheme; open it.
    if (/^w3bs:\/\//i.test(query)) return c.redirect(`https://w3bs.org/browse?q=${encodeURIComponent(query)}`, 302)
    if (limited(c)) {
      c.header('retry-after', '30')
      return c.html(resultsPage({ query, result: null, resolution: null, error: 'Too many searches from your connection just now. Give it half a minute.' }), 429)
    }
    const vertical = parseVertical(c.req.query('t'))
    c.header('cache-control', 'no-store')
    // An explicit ?lang= (a setting, or Show all languages) wins, and only that is carried on links: the browser's says it again itself.
    const lang = parseLanguage(c.req.query('lang'), browserLanguage(c.req.header('accept-language')))
    const pinned = c.req.query('lang') === lang ? lang : undefined
    const back = `/search?q=${encodeURIComponent(query)}${vertical === 'web' ? '' : `&t=${vertical}`}${pinned ? `&lang=${pinned}` : ''}`
    if (vertical !== 'web') {
      const [{ result, error }, promos] = await Promise.all([runMedia(vertical, query, undefined, lang), promoted.for(query, vertical)])
      if (result) result.hits = votes.rerank(result.hits, query)
      const mediaFeatured = featuredFor(query)
      const mediaBackfill = mediaFeatured.length ? undefined : backfillFor(query)
      const view = voteView(
        [
          ...(result?.hits ?? []).map((m): [VoteKind, string] => ['result', m.url]),
          ...promos.map((p): [VoteKind, string] => ['promo', p.url]),
          ...(result?.sites ?? []).map((s): [VoteKind, string] => ['blog', s.url]),
          ...[...mediaFeatured, ...(mediaBackfill ? [mediaBackfill] : [])].map((s): [VoteKind, string] => ['featured', featuredTarget(s)]),
          ...adPairs(vertical),
        ],
        back,
        query,
      )
      const frameHosts = embedHosts(result?.hits.map((h) => h.player) ?? [])
      if (frameHosts.length) c.header('x-frame-hosts', frameHosts.join(' '))
      return c.html(mediaPage({ query, vertical, result, promos, error, featured: mediaFeatured, votes: view, speech: !!deps.speech?.enabled, tools: rowTools(), lang, ...(pinned ? { pinned } : {}), ...(mediaBackfill ? { backfill: mediaBackfill } : {}) }), result || promos.length ? 200 : 503)
    }
    const lookup = parseLookup(query)
    const lookupDone = lookup ? runLookup(lookup, { ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(process.env.NICHEDB_API_KEY ? { key: process.env.NICHEDB_API_KEY } : {}) }) : null
    // Our own newsgroups answer alongside the web: a short card above the results when any match (never an error).
    const groupsDone = deps.groupsUrl ? askGroups(deps.fetch ?? fetch, deps.groupsUrl, query, 3, 2_500).then((r) => r.groups).catch(() => [] as Media[]) : Promise.resolve([] as Media[])
    const [{ result, error }, resolution] = await Promise.all([runSearch(lookup ? lookupSearchTerms(lookup) : query, 20, lang), looksLikeName(query) ? registry.resolve(query) : Promise.resolve(null)])
    // Votes nudge the order a bounded number of places; the featured network site leading the results keeps its place.
    if (result) result.hits = votes.rerank(result.hits, query, (h) => Boolean(h.featured))
    const claimed = deps.listings?.claimedOnly(query)
    // The site leading the results already says "Featured": the box above them does not repeat it.
    const leadHost = result?.hits[0]?.featured ? result.hits[0].host : null
    const featured = featuredFor(query).filter((s) => !leadHost || new URL(siteHref(s, false)).hostname !== leadHost)
    const backfill = featured.length || leadHost ? undefined : backfillFor(query)
    const view = voteView(
      [
        ...(result?.hits ?? []).map((h): [VoteKind, string] => ['result', h.url]),
        ...[...featured, ...(backfill ? [backfill] : [])].map((s): [VoteKind, string] => ['featured', featuredTarget(s)]),
        ...(claimed ? [['listing', claimed.domain] as [VoteKind, string]] : []),
        ...adPairs('web'),
      ],
      back,
      query,
    )
    const answered = lookupDone ? await lookupDone : null
    const groupsHtml = groupsCard(await groupsDone, query)
    const lookupHtml = answered ? lookupCard(answered, answered.image ? (thumbAllowed(answered.image) ? `/img?u=${encodeURIComponent(answered.image)}` : signedThumb(answered.image)) : undefined) : ''
    return c.html(resultsPage({ query, lang, ...(pinned ? { pinned } : {}), result, resolution, error, featured, votes: view, share: (h) => shares.href(h), summaries: !!deps.summarizer?.enabled, listen: !!deps.speech?.enabled, pageImage, ...(backfill ? { backfill } : {}), ...(claimed || lookupHtml || groupsHtml ? { card: `${lookupHtml}${groupsHtml}${claimed ? listingCard(claimed, view) : ''}` } : {}) }), result || resolution || claimed || answered || featured.length || groupsHtml ? 200 : 503)
  })

  // --- votes -------------------------------------------------------------------
  // The fingerprint script, from our own origin (script-src 'self'): @profullstack/browser-fingerprint's client.
  // Cross-origin too: public/widgets.js imports it from pit.world on other sites' pages.
  app.get('/fp.js', (c) => c.body(clientSource(), 200, { ...CLIENT_HEADERS, 'access-control-allow-origin': '*' }))
  // A short-lived token the browser must hold before a vote counts; bound to the visitor's network.
  const challengeLimit = new RateLimiter(60, 30)
  app.get('/api/fp/challenge', async (c) => {
    c.header('cache-control', 'no-store')
    c.header('access-control-allow-origin', '*')
    if (!challengeLimit.take(c.env?.ip || 'unknown')) return c.json({ error: 'rate limited' }, 429, { 'retry-after': '30' })
    return c.json({ token: await visitors.challenge(c.env?.ip || '') })
  })
  type VoteBody = { kind?: unknown; target?: unknown; value?: unknown; v?: unknown; q?: unknown; toggle?: unknown; fp?: unknown; back?: unknown }
  async function castVote(c: Context<Env>, body: VoteBody) {
    const target = itemFor(body.kind, body.target)
    const value = Math.trunc(Number(body.value ?? body.v ?? NaN))
    if (!target || ![-1, 0, 1].includes(value)) return { status: 400 as const, json: { ok: false, error: 'bad-vote', message: 'kind must be one of ' + KINDS.join(', ') + '; value 1, -1 or 0.' } }
    const gate = await visitors.vote(fpOf(c, body as Record<string, unknown>), c.env?.ip || '', c.req.header('user-agent') ?? '')
    if (!gate.ok) {
      if (gate.retryAfterMs) c.header('retry-after', String(Math.max(1, Math.ceil(gate.retryAfterMs / 1000))))
      const status = gate.reason === 'limited' ? 429 : gate.reason === 'bot' ? 403 : 400
      return { status: status as 400 | 403 | 429, json: { ok: false, error: gate.reason } }
    }
    const query = typeof body.q === 'string' ? normalizeQuery(body.q) : ''
    // Signed in, the vote is also the account's: it shows in /account/votes and can earn a point.
    const account = deps.accounts ? accountOf(deps.accounts.accounts, c)?.id ?? null : null
    const { qkey, firstOnSearch, ...result } = votes.cast({ visitor: gate.visitor, ...target, value, query, toggle: body.toggle === true || body.toggle === '1', account })
    if (firstOnSearch) votePhrases.record(query)
    const points = voteRewards.onVote(account, target.item, qkey, result.value)
    return { status: 200 as const, json: { ok: true, item: target.item, ...result, ...(account ? { signedIn: true, points } : {}) } }
  }
  // Public on purpose: searches people voted on, once three votes have landed on one.
  app.get('/api/voted-searches', (c) => {
    c.header('cache-control', 'public, max-age=3600')
    c.header('access-control-allow-origin', '*')
    const days = Number(c.req.query('days')) || 7
    const limit = Number(c.req.query('limit')) || 50
    return c.json({ source: 'pit.world', window_days: days, topics: votePhrases.top({ days, limit }) })
  })
  app.post('/api/vote', async (c) => {
    c.header('cache-control', 'no-store')
    c.header('access-control-allow-origin', '*')
    const body = (await c.req.json().catch(() => ({}))) as VoteBody
    const { status, json } = await castVote(c, body)
    return c.json(json, status)
  })
  // The form behind every ▲ ▼: without JavaScript there is no fingerprint, so the vote is refused politely.
  app.post('/vote', async (c) => {
    const form = (await c.req.parseBody().catch(() => ({}))) as Record<string, string>
    const back = typeof form.back === 'string' && /^\/(?!\/)[^\s]{0,600}$/.test(form.back) ? form.back : '/'
    if (!fpOf(c, form)) return c.html(votePage('needs-js', back), 400)
    const q = back.startsWith('/search?') ? new URLSearchParams(back.slice(8)).get('q') ?? '' : ''
    const { status, json } = await castVote(c, { ...form, q })
    if (status === 200) return c.redirect(back, 303)
    return c.html(votePage((json as { error: string }).error as 'needs-js' | 'stale' | 'bot' | 'limited' | 'bad-vote', back), status)
  })

  // --- JSON API ---------------------------------------------------------------
  app.use('/api/*', async (c, next) => {
    await next()
    c.header('access-control-allow-origin', '*')
    // The corpus sets its own (stats are cacheable, paid pages are private).
    if (!c.req.path.startsWith('/api/corpus') || !c.res.headers.has('cache-control')) c.header('cache-control', 'no-store')
  })

  /** Each hit's signed Share link, absolute, so a site built from this API can link to the hit's pit.world page. */
  const withShare = <H extends { url: string; title: string; host: string; description?: string | null }>(hits: H[]) =>
    hits.map((h) => ({ ...h, share: new URL(shares.href({ url: h.url, title: h.title, host: h.host, description: h.description ?? '' }), deps.accounts?.site ?? process.env.PIT_SITE ?? 'https://pit.world').toString() }))
  app.get('/api/search', async (c) => {
    const query = normalizeQuery(c.req.query('q') ?? '')
    if (!query) return c.json({ error: 'q is required' }, 400)
    if (limited(c)) {
      c.header('retry-after', '30')
      return c.json({ error: 'rate limited' }, 429)
    }
    const raw = Math.trunc(Number(c.req.query('n') ?? 10))
    const n = Number.isFinite(raw) && raw >= 1 ? Math.min(raw, 20) : 10
    const vertical = parseVertical(c.req.query('t'))
    const featured = featuredFor(query).map((s) => ({ name: s.name, url: siteHref(s, false), about: s.about }))
    const lang = parseLanguage(c.req.query('lang'), ALL_LANGUAGES)
    if (vertical !== 'web') {
      const [{ result, error }, promos] = await Promise.all([runMedia(vertical, query, n, lang), promoted.for(query, vertical)])
      if (!result) return c.json({ query, type: vertical, error, featured, promoted: promos }, 503)
      result.hits = votes.rerank(result.hits, query)
      return c.json({ query, type: vertical, provider: result.provider, featured, results: withShare(result.hits), promoted: promos })
    }
    const lookup = parseLookup(query)
    const lookupDone = lookup ? runLookup(lookup, { ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(process.env.NICHEDB_API_KEY ? { key: process.env.NICHEDB_API_KEY } : {}) }) : null
    const [{ result, error }, resolution] = await Promise.all([runSearch(lookup ? lookupSearchTerms(lookup) : query, n, lang), looksLikeName(query) ? registry.resolve(query) : Promise.resolve(null)])
    const answered = lookupDone ? await lookupDone : null
    if (!result) return c.json({ query, error, featured, moshpit: resolution, ...(answered ? { lookup: answered } : {}) }, answered ? 200 : 503)
    result.hits = votes.rerank(result.hits, query, (h) => Boolean(h.featured))
    return c.json({ query, provider: result.provider, featured, results: withShare(result.hits), moshpit: resolution, ...(answered ? { lookup: answered } : {}) })
  })

  app.get('/api/resolve', async (c) => {
    const name = (c.req.query('name') ?? '').trim()
    if (!looksLikeName(name)) return c.json({ error: 'name must look like label.ending' }, 400)
    const resolution = await registry.resolve(name)
    return resolution ? c.json(resolution) : c.json({ error: 'registry unavailable' }, 503)
  })

  app.get('/api/network', async (c) => {
    const stats = await registry.stats()
    return stats ? c.json(stats) : c.json({ error: 'registry unavailable' }, 503)
  })

  app.get('/api/bangs', (c) => c.json(BANGS.map((b) => ({ name: b.name, bangs: b.aliases, url: b.url }))))

  // --- the training corpus: pitbot's index as full text, opt-outs excluded (src/corpus-routes.ts) ---
  const corpusBilling = deps.corpus ?? new CorpusBilling(new Database(':memory:'), { usdPer1000: 1 })
  mountCorpus(app, {
    billing: corpusBilling,
    crawlerUrl: deps.crawlerUrl ?? process.env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807',
    accounts: deps.accounts?.accounts ?? null,
    site: deps.accounts?.site ?? process.env.PIT_SITE ?? 'https://pit.world',
    hidden: adultSite,
    ...(deps.fetch ? { fetch: deps.fetch } : {}),
  })

  // --- summaries (src/summarize.ts) ------------------------------------------------
  // POST starts one (throttled; a cached summary is free and instant), GET polls it. Never blocks a search.
  const summarizer = deps.summarizer
  const summaryLimits = deps.summaryLimits ?? { anon: 5, signedIn: 60, anonTotal: 300 }
  // Each counts against `x-pit-who`, set below from the address or the account; none multiplies by headroom.
  const hourly = (limit: number) =>
    createThrottle({ limit, windowSeconds: 3600, headroom: 1, credential: false, subresources: false, identify: (r) => r.headers.get('x-pit-who') })
  const anonPerIp = hourly(summaryLimits.anon)
  const anonIpCeiling = hourly(summaryLimits.anon * 3)
  const anonTotal = hourly(summaryLimits.anonTotal)
  const perAccount = hourly(summaryLimits.signedIn)
  const over = async (throttle: ReturnType<typeof hourly>, who: string) =>
    !!(await throttle.handle(new Request('http://pit.world/api/summarize', { method: 'POST', headers: { 'x-pit-who': who } })))
  const summaryAccount = (c: Context<Env>) => {
    const a = deps.accounts?.accounts
    if (!a) return null
    const bearer = (c.req.header('authorization') ?? '').replace(/^Bearer\s+/i, '')
    return (bearer ? a.tokenAccount(bearer) : null) ?? a.sessionAccount(parseCookies(c.req.header('cookie'))[SESSION_COOKIE])
  }
  const summaryUrl = (raw: unknown): string | null => {
    if (typeof raw !== 'string' || raw.length > 2000) return null
    try {
      const u = new URL(raw.trim())
      return /^https?:$/.test(u.protocol) ? u.href : null
    } catch {
      return null
    }
  }

  app.get('/api/summarize', (c) => {
    if (!summarizer?.enabled) return c.json({ error: 'Summaries are off on this server.' }, 503)
    const url = summaryUrl(c.req.query('url'))
    if (!url) return c.json({ error: 'url must be an http(s) address' }, 400)
    return c.json(summarizer.status(url))
  })

  /** The summary pass's x402 offer as a 402 (body and PAYMENT-REQUIRED header), or a plain 429 when x402 is off. */
  const paymentRequired = (c: Context<Env>, url: string, error: string, extra: Record<string, unknown> = {}) => {
    const offer = deps.summaryPasses?.offer()
    if (!offer) return c.json({ status: 'limited', url, error, ...extra }, 429)
    c.header('payment-required', paymentRequiredHeader(offer, { error }))
    c.header('access-control-expose-headers', `PAYMENT-REQUIRED, PAYMENT-RESPONSE, ${PASS_HEADER}`)
    return c.json({ ...offer, error, status: 'limited', url, pass: '/pass', passHeader: PASS_HEADER, ...extra }, 402)
  }

  // The pass alone, for agents: GET (or POST without proof) is the 402 offer; POST with a proof returns the token.
  const sellPass = async (c: Context<Env>) => {
    const passes = deps.summaryPasses
    if (!passes?.x402Enabled) return c.json({ error: 'x402 is not enabled on this server. Signed-in people can buy the pass at /pass.' }, 404)
    const token = c.req.header(PASS_HEADER)
    if (token) {
      const state = await passes.stateOfToken(token)
      if (state) return c.json({ status: 'active', header: PASS_HEADER, ...state })
    }
    const proof = c.req.header('payment-signature') || c.req.header('x-payment')
    if (!proof) return paymentRequired(c, '', `$${PASS_USD} buys ${PASS_SUMMARIES.toLocaleString('en-US')} summaries in ${PASS_DAYS} days.`)
    const sale = await passes.sell(proof, c.req.header('user-agent') ?? '')
    if (!sale.ok) return paymentRequired(c, '', sale.error)
    if (sale.paymentResponse) c.header('payment-response', sale.paymentResponse)
    c.header('access-control-expose-headers', `PAYMENT-RESPONSE, ${PASS_HEADER}`)
    c.header(PASS_HEADER, sale.token)
    return c.json({ status: 'active', token: sale.token, header: PASS_HEADER, expiresAt: new Date(sale.expiresAt).toISOString(), days: PASS_DAYS, limit: PASS_SUMMARIES })
  }
  app.get(PASS_RESOURCE_PATH, sellPass)
  app.post(PASS_RESOURCE_PATH, sellPass)

  app.post('/api/summarize', async (c) => {
    if (!summarizer?.enabled) return c.json({ error: 'Summaries are off on this server.' }, 503)
    const type = c.req.header('content-type') ?? ''
    const body: any = type.includes('json') ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}))
    const url = summaryUrl(body?.url ?? c.req.query('url'))
    if (!url) return c.json({ error: 'url must be an http(s) address' }, 400)
    const now = summarizer.status(url)
    if (summarizer.known(url)) await noteReaderUse(c, url, body)
    // Already written or being written: free.
    if (now.status === 'done') return c.json(now)
    if (now.status === 'pending') return c.json(now, 202)
    if (!summarizer.known(url)) return c.json({ status: 'refused', url, error: 'Only a page from a recent pit.world result can be summarized. Search for it first.' }, 404)
    const passes = deps.summaryPasses
    // x402, for bots and agents: a payment proof buys the $1 pass on this very request, and a pass
    // token (x-summary-pass) is counted against its 1,000 instead of any hourly limit.
    let token = c.req.header(PASS_HEADER) || null
    const proof = c.req.header('payment-signature') || c.req.header('x-payment')
    let sold = false
    if (proof && passes?.x402Enabled) {
      const sale = await passes.sell(proof, c.req.header('user-agent') ?? '')
      if (!sale.ok) return paymentRequired(c, url, sale.error)
      token = sale.token
      sold = true
      c.header(PASS_HEADER, sale.token)
      if (sale.paymentResponse) c.header('payment-response', sale.paymentResponse)
    }
    if (token && passes?.x402Enabled) {
      const used = await passes.useToken(token)
      if (used === 'over') return c.json({ status: 'limited', url, error: `That is ${PASS_SUMMARIES.toLocaleString('en-US')} summaries in ${PASS_DAYS} days, this pass's limit. Buy another pass for more.` }, 429)
      if (used === 'none') return paymentRequired(c, url, 'That summary pass is not valid or has ended.')
      return c.json({ ...(await summarizer.begin(url)), ...(sold ? { pass: { token, header: PASS_HEADER, days: PASS_DAYS, limit: PASS_SUMMARIES } } : {}) }, 202)
    }
    const me = summaryAccount(c)
    // A paid pass replaces the hourly allowance with 1,000 a week (src/summary-pass.ts).
    const pass = me && deps.summaryPasses ? deps.summaryPasses.use(me.id) : 'none'
    if (pass === 'over') {
      return c.json({ status: 'limited', url, pass: '/account#summary-pass', error: `That is ${PASS_SUMMARIES.toLocaleString('en-US')} summaries in ${PASS_DAYS} days, your pass's limit. Older ones free up as they pass 7 days.` }, 429)
    }
    if (me && pass === 'none') {
      if (await over(perAccount, `acct:${me.id}`)) {
        c.header('retry-after', '3600')
        return c.json(
          { status: 'limited', url, ...(deps.summaryPasses ? { pass: '/pass' } : {}), error: `That is ${summaryLimits.signedIn} summaries this hour. More in an hour${deps.summaryPasses ? `, or $${PASS_USD} a week for ${PASS_SUMMARIES.toLocaleString('en-US')}` : ''}.` },
          429,
        )
      }
    } else if (!me) {
      const ip = c.env?.ip || 'unknown'
      // Per device when the browser sent its fingerprint (src/visitor.ts), with the address as a looser
      // ceiling; per address otherwise, as before. A bot-scored browser gets nothing.
      const v = await visitors.guard.verify({ payload: fpOf(c, body), ip, userAgent: c.req.header('user-agent') ?? '' })
      if (v.reason === 'bot') return c.json({ status: 'refused', url, error: 'That looked automated.' }, 403)
      const who = v.ok ? `fp:${v.visitorKey}` : `ip:${ip}`
      if ((await over(anonPerIp, who)) || (v.ok && (await over(anonIpCeiling, `ip:${ip}`))) || (await over(anonTotal, 'anon'))) {
        c.header('retry-after', '3600')
        // A 402 with the x402 offer when it is on (a paying agent retries with PAYMENT-SIGNATURE), else a 429.
        return paymentRequired(c, url, `Free summaries are ${summaryLimits.anon} an hour without an account. Sign in for ${summaryLimits.signedIn} an hour, or pay $${PASS_USD} over x402 for ${PASS_SUMMARIES.toLocaleString('en-US')} in ${PASS_DAYS} days.`, { signIn: '/signin' })
      }
    }
    return c.json(await summarizer.begin(url), 202)
  })

  // Vote tallies: read-only, no fingerprint needed. ?kind=&target= (one), or ?item=kind:target repeated; ?q= for results on one search.
  app.get('/api/votes', (c) => {
    const q = normalizeQuery(c.req.query('q') ?? '')
    const items = [...(c.req.queries('item') ?? [])]
    const one = itemFor(c.req.query('kind'), c.req.query('target'))
    if (one) items.unshift(one.item)
    const parsed = items.map((i) => {
      const at = i.indexOf(':')
      if (at <= 0) return null
      const kind = i.slice(0, at)
      const target = i.slice(at + 1)
      // Stored result items have no scheme (result:example.com/page); accept them either way.
      return itemFor(kind, ['result', 'promo', 'blog'].includes(kind) && !/^https?:\/\//i.test(target) ? `https://${target}` : target)
    })
    const valid = parsed.filter((x): x is NonNullable<typeof x> => Boolean(x)).slice(0, 100)
    if (!valid.length) return c.json({ error: 'give kind and target, or item=<kind>:<target> (kinds: ' + KINDS.join(', ') + ')' }, 400)
    const counts = votes.tallies(valid.map((v) => v.item), { query: q || null })
    return c.json({
      query: q || null,
      prior: { up: 5, down: 5 },
      items: valid.map((v) => {
        const t = counts.get(v.item)!
        return { item: v.item, kind: v.kind, up: t.up, down: t.down, score: Number(t.score.toFixed(4)) }
      }),
    })
  })
  // Sites that turn pit.world's page reader away (Summarize and Listen), decayed to now. Never says who searched.
  app.get('/api/reader-health', (c) => {
    const domain = (c.req.query('domain') ?? '').trim().toLowerCase().replace(/^www\./, '')
    const round = (h: NonNullable<ReturnType<ReaderHealth['get']>>) => ({
      domain: h.domain,
      blocked: Number(h.blocked.toFixed(3)),
      ok: Number(h.ok.toFixed(3)),
      share: Number(h.share.toFixed(4)),
      blocksReaders: readerHealth.blocks(h),
      lastBlockedAt: h.lastBlockedAt ? new Date(h.lastBlockedAt).toISOString() : null,
      lastOkAt: h.lastOkAt ? new Date(h.lastOkAt).toISOString() : null,
    })
    if (domain) {
      const h = readerHealth.get(domain)
      return c.json(h ? round(h) : { domain, blocked: 0, ok: 0, share: 0, blocksReaders: false, lastBlockedAt: null, lastOkAt: null })
    }
    const n = Number(c.req.query('n') ?? 50)
    return c.json({ items: readerHealth.worst(Number.isFinite(n) ? n : 50).map(round) })
  })
  app.get('/api/votes/top', (c) => {
    const kind = c.req.query('kind') ?? 'result'
    if (!(KINDS as readonly string[]).includes(kind)) return c.json({ error: 'kind must be one of ' + KINDS.join(', ') }, 400)
    const order = c.req.query('order') === 'worst' ? 'worst' : 'best'
    const limit = Number(c.req.query('n') ?? c.req.query('limit') ?? 20)
    const min = Number(c.req.query('min') ?? 1)
    return c.json({ kind, order, items: votes.top(kind as VoteKind, { limit, order, min }).map((t) => ({ ...t, score: Number(t.score.toFixed(4)) })), totals: votes.totals() })
  })

  // Thumbnails for the Images/Videos/Live/Shopping/News tabs and Open Library's book covers, fetched by us so
  // the visitor's browser never talks to Google, YouTube or Open Library. Only the hosts in thumbAllowed():
  // a redirect is followed by hand (covers.openlibrary.org -> archive.org -> ia<N>.us.archive.org), and every
  // hop must pass the same allowlist, so a redirect can never lead the proxy anywhere else.
  // A URL we signed ourselves, from a card we put on a page, may be on any public host. Nothing
  // a visitor types can get a signature, so this is not an open proxy.
  // The picture a listing's own page names (src/page-image.ts), handed to /img. A miss is a plain 404 the row closes up over.
  app.get('/page-image', async (c) => {
    const page = c.req.query('u') ?? ''
    if (!safeEqual(c.req.query('s') ?? '', pageImageSignature(page))) return c.body(null, 400)
    const image = await pageImages.find(page)
    if (!image) return c.body(null, 404, { 'cache-control': 'public, max-age=3600' })
    return c.redirect(thumbAllowed(image) ? `/img?u=${encodeURIComponent(image)}` : signedThumb(image), 302)
  })

  app.get('/img', async (c) => {
    const raw = c.req.query('u') ?? ''
    const signed = safeEqual(c.req.query('s') ?? '', thumbSignature(raw))
    const check = async (href: string): Promise<URL | null> => {
      const listed = thumbAllowed(href)
      if (listed) return listed
      if (!signed) return null
      try {
        const target = new URL(href)
        if (target.protocol !== 'https:' || target.port || target.username || target.password) return null
        return (await isPublicPageUrl(target, deps.resolve)) ? target : null
      } catch {
        return null
      }
    }
    let url = await check(raw)
    if (!url) return c.body(null, 400)
    try {
      let upstream: Response | null = null
      for (let hop = 0; hop < 4; hop++) {
        // threatcrush-disable-next-line js-ssrf-outbound-request  fixed allowlist of public thumbnail hosts (thumbAllowed), https only, every redirect hop re-checked
        const response: Response = await (deps.fetch ?? fetch)(url.href, { redirect: 'manual', signal: AbortSignal.timeout(6_000), headers: { 'user-agent': 'pit.world image proxy (https://pit.world/privacy)' } })
        if (response.status < 300 || response.status >= 400) {
          upstream = response
          break
        }
        const next: URL | null = await check(new URL(response.headers.get('location') ?? '', url).href)
        if (!next) return c.body(null, 502)
        url = next
      }
      if (!upstream) return c.body(null, 502)
      const type = upstream.headers.get('content-type') ?? ''
      if (!upstream.ok || !/^image\/(jpeg|png|gif|webp|avif)/.test(type)) return c.body(null, 502)
      const body = await upstream.arrayBuffer()
      if (body.byteLength > 2_000_000) return c.body(null, 502)
      return c.body(body, 200, { 'content-type': type, 'cache-control': 'public, max-age=86400' })
    } catch {
      return c.body(null, 502)
    }
  })

  // --- Listen and Transcript (src/speech.ts) ------------------------------------------
  // Free: a few an hour (transcripts as a five-minute preview). The $1/week pass lifts that to its own weekly
  // counts (summary-pass.ts PASS_LIMITS). Anything already written is free and instant for everyone.
  const speech = deps.speech
  const speechLimits = deps.speechLimits ?? { listenAnon: 3, listenSignedIn: 10, transcriptAnon: 2, transcriptSignedIn: 6, anonTotal: 120 }
  const listenAnon = hourly(speechLimits.listenAnon)
  const listenAcct = hourly(speechLimits.listenSignedIn)
  const transcriptAnon = hourly(speechLimits.transcriptAnon)
  const transcriptAcct = hourly(speechLimits.transcriptSignedIn)
  const speechAnonTotal = hourly(speechLimits.anonTotal)
  /** Who is asking and what they hold: an x402 pass token, a signed-in account's pass, or nothing. */
  const speechHolder = async (c: Context<Env>) => {
    const passes = deps.summaryPasses
    const token = c.req.header(PASS_HEADER) || null
    if (token && passes?.x402Enabled && (await passes.tokenHolder(token))) return { kind: 'token' as const, token, me: null }
    const me = summaryAccount(c)
    if (me && passes?.holds(me.id)) return { kind: 'pass' as const, token: null, me }
    return { kind: 'free' as const, token: null, me }
  }
  /** Counts one use against the pass, or the free hourly allowance. Returns a response when refused. */
  const speechAllowance = async (c: Context<Env>, what: 'listen' | 'transcript', holder: Awaited<ReturnType<typeof speechHolder>>) => {
    const passes = deps.summaryPasses
    const noun = what === 'listen' ? 'read-alouds' : 'whole transcripts'
    if (holder.kind !== 'free' && passes) {
      const used = holder.kind === 'token' ? await passes.useToken(holder.token, what) : passes.use(holder.me!.id, what)
      if (used === 'over') return c.json({ status: 'limited', error: `That is ${PASS_LIMITS[what]} ${noun} in ${PASS_DAYS} days, the pass's limit. Older ones free up as they pass 7 days.` }, 429)
      return null
    }
    const offer = deps.summaryPasses ? `, or $${PASS_USD} a week for ${PASS_LIMITS[what]}` : ''
    if (holder.me) {
      if (await over(what === 'listen' ? listenAcct : transcriptAcct, `${what}:acct:${holder.me.id}`)) {
        c.header('retry-after', '3600')
        return c.json({ status: 'limited', pass: '/pass', error: `That is the free ${what === 'listen' ? 'read-alouds' : 'transcript previews'} for this hour. More in an hour${offer}.` }, 429)
      }
      return null
    }
    const ip = c.env?.ip || 'unknown'
    if ((await over(what === 'listen' ? listenAnon : transcriptAnon, `${what}:ip:${ip}`)) || (await over(speechAnonTotal, 'speech:anon'))) {
      c.header('retry-after', '3600')
      return c.json({ status: 'limited', pass: '/pass', signIn: '/account', error: `That is the free ${what === 'listen' ? 'read-alouds' : 'transcript previews'} for this hour. Sign in for more${offer}.` }, 429)
    }
    return null
  }

  app.get('/api/listen', (c) => {
    if (!speech?.enabled) return c.json({ error: 'Listen is off on this server.' }, 503)
    const url = summaryUrl(c.req.query('url'))
    if (!url) return c.json({ error: 'url must be an http(s) address' }, 400)
    return c.json(speech.listenStatus(url, summaryKey(url)))
  })
  app.post('/api/listen', async (c) => {
    if (!speech?.enabled) return c.json({ error: 'Listen is off on this server.' }, 503)
    const body: any = (c.req.header('content-type') ?? '').includes('json') ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}))
    const url = summaryUrl(body?.url ?? c.req.query('url'))
    if (!url) return c.json({ error: 'url must be an http(s) address' }, 400)
    const key = summaryKey(url)
    const now = speech.listenStatus(url, key)
    if (summarizer?.known(url)) await noteReaderUse(c, url, body)
    if (now.status === 'done') return c.json(now)
    if (now.status === 'pending') return c.json(now, 202)
    if (!summarizer?.known(url)) return c.json({ status: 'refused', url, error: 'Only a page from a recent pit.world result can be read aloud. Search for it first.' }, 404)
    const refused = await speechAllowance(c, 'listen', await speechHolder(c))
    if (refused) return refused
    const title = summarizer.title(url) ?? ''
    const state = speech.startListen(url, key, async () => {
      // The summary when one is written; otherwise the start of the page itself.
      const written = summarizer.status(url)
      if (written.status === 'done') return { text: readableText(title, written.summary), source: 'summary' }
      const page = await summarizer.pageText(url)
      if (page.replace(/\s+/g, ' ').length < 80) throw new Error('could not read the page')
      return { text: readableText(title, page), source: 'page' }
    })
    return c.json(state, state.status === 'done' ? 200 : 202)
  })
  app.get('/api/listen/audio/:file', async (c) => {
    const file = speech?.listenFile(c.req.param('file'))
    if (!file || !(await file.exists())) return c.notFound()
    const size = file.size
    const range = /^bytes=(\d*)-(\d*)$/.exec(c.req.header('range') ?? '')
    const headers = { 'content-type': 'audio/mpeg', 'accept-ranges': 'bytes', 'cache-control': 'public, max-age=86400' }
    if (range && (range[1] || range[2])) {
      const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]))
      const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1
      if (start >= size || start > end) return c.body(null, 416, { 'content-range': `bytes */${size}` })
      return c.body(await file.slice(start, end + 1).arrayBuffer(), 206, { ...headers, 'content-range': `bytes ${start}-${end}/${size}`, 'content-length': String(end - start + 1) })
    }
    return c.body(await file.arrayBuffer(), 200, { ...headers, 'content-length': String(size) })
  })

  const transcriptAudio = (raw: unknown): string | null => (typeof raw === 'string' && raw.length < 2000 && audio.allowed(raw) ? raw : null)
  app.get('/api/transcript', (c) => {
    if (!speech?.enabled) return c.json({ error: 'Transcripts are off on this server.' }, 503)
    const src = c.req.query('audio')
    if (typeof src !== 'string' || src.length > 2000) return c.json({ error: 'audio must be an episode address' }, 400)
    return c.json(speech.transcriptStatus(src))
  })
  app.post('/api/transcript', async (c) => {
    if (!speech?.enabled) return c.json({ error: 'Transcripts are off on this server.' }, 503)
    const body: any = (c.req.header('content-type') ?? '').includes('json') ? await c.req.json().catch(() => ({})) : await c.req.parseBody().catch(() => ({}))
    const src = transcriptAudio(body?.audio ?? c.req.query('audio'))
    if (!src) return c.json({ status: 'refused', error: 'Only an episode pit.world is playing can be transcribed. Open its episodes first.' }, 404)
    const holder = await speechHolder(c)
    const full = holder.kind !== 'free'
    // Already written, or being written, as far as this visitor may read: free.
    if (speech.transcriptCovered(src, full)) return c.json({ ...speech.transcriptStatus(src), pass: full })
    const refused = await speechAllowance(c, 'transcript', holder)
    if (refused) return refused
    return c.json({ ...speech.startTranscript(src, full), pass: full }, 202)
  })

  // --- players (src/players.ts) ----------------------------------------------------
  // Podcast episodes and song previews play through pit.world, so the publisher never sees the visitor. Only
  // files pit.world handed out: an iTunes preview, or an episode from a p0dcasters playlist it just read.
  const audio = deps.audio ?? new AudioRegistry()
  const episodeCache = new Map<string, { at: number; episodes: Array<{ title: string; seconds?: number; src: string }> }>()
  app.get('/api/episodes', async (c) => {
    const show = showPage(c.req.query('show') ?? '')
    if (!show) return c.json({ error: 'show must be a p0dcasters.com/podcast/<name> page' }, 400)
    const hit = episodeCache.get(show)
    if (hit && Date.now() - hit.at < 3600_000) {
      for (const e of hit.episodes) audio.add(decodeURIComponent(e.src.slice('/audio?u='.length)))
      return c.json({ show, episodes: hit.episodes })
    }
    if (limited(c)) return c.json({ error: 'Too many requests. Try again in a minute.' }, 429)
    try {
      const episodes = (await showEpisodes(show, audio, deps.fetch)).map((e) => ({ title: e.title, ...(e.seconds ? { seconds: e.seconds } : {}), src: `/audio?u=${encodeURIComponent(e.url)}` }))
      episodeCache.set(show, { at: Date.now(), episodes })
      while (episodeCache.size > 2_000) episodeCache.delete(episodeCache.keys().next().value!)
      return c.json({ show, episodes })
    } catch {
      return c.json({ error: 'That show\'s episodes could not be read right now.' }, 502)
    }
  })
  app.get('/audio', async (c) => {
    const u = c.req.query('u') ?? ''
    if (!audio.allowed(u)) return c.body(null, 403)
    try {
      return await proxyAudio(u, c.req.header('range') ?? null, { ...(deps.fetch ? { fetch: deps.fetch } : {}), ...(deps.resolve ? { resolve: deps.resolve } : {}) })
    } catch {
      return c.body(null, 502)
    }
  })

  // --- static -------------------------------------------------------------------
  // The @profullstack/footer stylesheet, from the same template as the footer markup.
  app.get('/pfs-footer.css', (c) =>
    c.body(ringFooterCss(), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }),
  )
  // Its launch-directory icons and badges, fetched by us so a visitor's address never reaches those hosts.
  app.get('/pfs-icon/:id', (c) => footerIconResponse(c.req.param('id'), deps.fetch))
  // @profullstack/player, bundled once on first use (src/player-bundle.ts); app.js loads it only to play something.
  app.get('/pf-player.js', async (c) => {
    try {
      return c.body(await playerJs(), 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' })
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      return c.text('player unavailable', 503)
    }
  })
  // @profullstack/webmcp, bundled once on first use (src/webmcp-bundle.ts); every page loads it.
  app.get('/pf-webmcp.js', async (c) => {
    try {
      return c.body(await webmcpJs(), 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' })
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error))
      return c.text('webmcp unavailable', 503)
    }
  })
  app.get('/pf-player.css', (c) => c.body(playerCss(), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
  // The share row on listing pages (src/share-row.ts): its styles and the small script that adds copy link and the share sheet.
  app.get('/share.css', (c) => c.body(SHARE_CSS, 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
  app.get('/share.js', (c) => c.body(SHARE_JS, 200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'public, max-age=3600' }))
  const dir = deps.publicDir ?? new URL('../public/', import.meta.url).pathname
  const TYPES: Record<string, string> = { css: 'text/css; charset=utf-8', js: 'text/javascript; charset=utf-8', svg: 'image/svg+xml', png: 'image/png', webmanifest: 'application/manifest+json' }
  app.get('/:file{[a-z0-9-]+\\.(css|js|svg|png|webmanifest)}', async (c) => {
    const file = Bun.file(`${dir}${c.req.param('file')}`)
    if (!(await file.exists())) return c.notFound()
    const ext = c.req.param('file').split('.').pop()!
    // The service worker must be re-checked on every visit, or an old one lingers for an hour.
    const cacheControl = c.req.param('file') === 'sw.js' ? 'no-cache' : 'public, max-age=3600'
    // Scripts and styles load cross-origin as well (widgets.js is embedded on *.pit.world sites).
    return c.body(await file.arrayBuffer(), 200, { 'content-type': TYPES[ext]!, 'cache-control': cacheControl, ...(ext === 'js' || ext === 'css' ? { 'access-control-allow-origin': '*' } : {}) })
  })

  // The Moshpit root, the same file the registry publishes, and an Apple profile that carries it.
  const rootPem = () => Bun.file(`${dir}moshpit-root-ca.crt`).text()
  app.get('/moshpit-root-ca.crt', async (c) =>
    c.body(await rootPem(), 200, { 'content-type': 'application/x-x509-ca-cert', 'content-disposition': 'attachment; filename="moshpit-root-ca.crt"', 'cache-control': 'public, max-age=86400' }),
  )
  app.get('/moshpit.mobileconfig', async (c) =>
    c.body(mobileConfig(await rootPem()), 200, { 'content-type': 'application/x-apple-aspen-config', 'content-disposition': 'attachment; filename="moshpit.mobileconfig"', 'cache-control': 'public, max-age=86400' }),
  )

  if (deps.accounts) {
    const rewards = deps.rewards
    const passes = deps.summaryPasses
    // /account shows the rewards section, then the summary pass.
    const sections = [voteHistorySection(votes, voteRewards), rewards ? rewardsSections(rewards) : null, passes ? passSection(passes) : null, deps.corpus ? corpusSection(deps.corpus) : null].filter((s) => s !== null)
    const accountSections = deps.accounts.accountSections ?? (sections.length ? async (me: Account) => (await Promise.all(sections.map((s) => s(me)))).join('\n') : undefined)
    mountAccounts(app, {
      ...deps.accounts,
      ...(rewards ? { onSignIn: deps.accounts.onSignIn ?? rewardsOnSignIn(rewards) } : {}),
      ...(accountSections ? { accountSections } : {}),
    })
    mountVoteHistory(app, { votes, rewards: voteRewards, accounts: deps.accounts.accounts, site: deps.accounts.site, ...(deps.accounts.admins ? { admins: deps.accounts.admins } : {}), ...(deps.adminToken ? { adminToken: deps.adminToken } : {}) })
    if (rewards) mountRewards(app, { rewards, accounts: deps.accounts.accounts, site: deps.accounts.site })
    if (passes) mountSummaryPass(app, { passes, accounts: deps.accounts.accounts, site: deps.accounts.site })
  }
  if (deps.promoters && deps.accounts) mountPromote(app, { promoters: deps.promoters, accounts: deps.accounts.accounts, site: deps.accounts.site })
  const promoHooks =
    deps.listings && deps.promotion
      ? mountPromotion(app, {
          promo: deps.promotion,
          listings: deps.listings,
          ...(deps.adminToken ? { adminToken: deps.adminToken } : {}),
          ...(deps.internalIps ? { internalIps: deps.internalIps } : {}),
          isAdmin: (c) => {
            const a = deps.accounts
            const me = a ? a.accounts.sessionAccount(parseCookies(c.req.header('cookie'))[SESSION_COOKIE]) : null
            return Boolean(me && (a!.admins ?? []).includes(me.sub))
          },
        })
      : null
  if (deps.listings) mountBusinessFeatured(app, deps.listings, deps.featuredBusinesses, limited, deps.accounts?.site ?? 'https://pit.world')
  if (deps.listings)
    mountListings(app, deps.listings, limited, looksLikeName, {
      ringChanged: () => deps.ringSync?.soon(ringSites),
      writeLimited: (c, action, body, fallback) => writeLimited(c, action, body, fallback),
      voteView: (domains, back) => voteView(domains.map((d) => ['listing', d]), back),
      rowTools,
      signedIn: (c) => Boolean(gameMember(c)),
      ...(deps.summarizer ? { remember: (rows: Array<{ url: string; title: string; host: string; description: string }>) => deps.summarizer!.remember(rows) } : {}),
      ...(promoHooks ?? {}),
    })

  app.notFound((c) =>
    c.req.path.startsWith('/api/')
      ? c.json({ error: 'not found' }, 404)
      : c.html(homePage(null).replace('<p class="tag">', '<p class="tag">That page does not exist. ').replace(/<link rel="canonical"[^>]*>/, '<meta name="robots" content="noindex">'), 404),
  )
  // Nothing about the request is logged, the query least of all.
  app.onError((_error, c) =>
    c.req.path.startsWith('/api/') ? c.json({ error: 'Something went wrong.' }, 500) : c.html(errorPage(), 500),
  )
  return app
}

/** The sponsored slots a results page renders (html.ts sponsoredTop/adUnit), as vote targets. */
function adPairs(page: string): Array<[VoteKind, string]> {
  if (AD_SLOT === 'off') return []
  return [...Array.from({ length: TOP_ADS }, (_, i): [VoteKind, string] => ['ad', `${page}:top-${i + 1}`]), ['ad', `${page}:inline`]]
}

const logged = new Map<string, number>()

/** Which engine failed and why, at most once per engine and reason every ten minutes. Never the query. */
function logFailures(failures: SearchResult['failures']): void {
  const now = Date.now()
  for (const { provider, error } of failures) {
    const key = `${provider} ${error}`
    if (now - (logged.get(key) ?? 0) < 10 * 60_000) continue
    logged.set(key, now)
    console.warn(`search: ${key}`)
  }
}

/** Provider keys from the environment (the deploy writes them from the vault). */
export function keysFromEnv(env: Record<string, string | undefined> = process.env): Keys {
  return {
    serper: env.SERPER_API_KEY,
    bing: env.DATAFORSEO_LOGIN && env.DATAFORSEO_PASSWORD ? `${env.DATAFORSEO_LOGIN}:${env.DATAFORSEO_PASSWORD}` : undefined,
    brave: env.BRAVE_API_KEY,
    tavily: env.TAVILY_API_KEY,
    ceramic: env.CERAMIC_API_KEY,
    linkup: env.LINKUP_API_KEY,
    exa: env.EXA_API_KEY,
    // Not a key: the base URL of a SearXNG instance on loopback, e.g. http://127.0.0.1:8888.
    searxng: env.SEARXNG_URL,
    // Not a key either: our own index, "<base URL>[ <api key>]". By default the crawler's local
    // search mirror on loopback (milliseconds); PIT_INDEX_URL=https://nichedb.dev searches the
    // published copy instead (slower); PIT_INDEX_URL=off turns it off.
    pit:
      env.PIT_INDEX_URL === 'off'
        ? undefined
        : `${env.PIT_INDEX_URL ?? env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807'}${env.PIT_INDEX_KEY ? ` ${env.PIT_INDEX_KEY}` : ''}`,
    perplexity: env.PERPLEXITY_API_KEY,
  }
}

export function serve(options: { port?: number; hostname?: string } = {}) {
  const env = process.env
  const dataDir = env.PIT_DATA_DIR ?? `${env.HOME ?? '.'}/.local/share/pit-world`
  const games = new Games(env.PIT_GAMES_DB ?? `${dataDir}/games.db`)
  const auctions = new AuctionHouse(env.PIT_AUCTIONS_DB ?? `${dataDir}/auctions.db`)
  const newsletter = new Newsletter(env.PIT_NEWSLETTER_DB ?? `${dataDir}/newsletter.db`, env.RESEND_API_KEY ? resendMailer(env.RESEND_API_KEY) : null)
  const registry = new Registry()
  const rootPem = readFileSync(new URL('../public/moshpit-root-ca.crt', import.meta.url), 'utf8')
  const mailer = env.RESEND_API_KEY ? resendMailer(env.RESEND_API_KEY) : null
  // A person is waiting on "Fill in from the page": c0mpute gets 12 s, then the paid fallback (house rule);
  // past 25 s the page's own title and description fill the form instead.
  const prefillFetcher = createPageFetcher({ robots: false, timeoutMs: 10_000, maxBytes: 2_000_000 })
  // The games community: ratings, comments, karma, badges and leaderboards, per pit.world account.
  const gameCommunity = new GameCommunity(env.PIT_GAME_COMMUNITY_DB ?? `${dataDir}/game-community.db`, { siteUrl: env.PIT_SITE ?? 'https://pit.world' })
  const ownerOf = (id: string) => ({ sub: id, name: accounts.accounts.account(id)?.name ?? null })
  const gameSubmissions = new GameSubmissions(env.PIT_GAME_SUBMISSIONS_DB ?? `${dataDir}/game-submissions.db`, mailer, {
    notifyTo: env.PIT_GAMES_NOTIFY ?? env.PIT_BUILD_NOTIFY ?? 'ettinger@gmail.com',
    fetcher: prefillFetcher,
    // A listed game earns its maker karma and the Maker badge, once.
    onApproved: async (s) => void (await gameCommunity.award(ownerOf(s.sub), 25, 'game-approved', s.slug, { once: true, metrics: { games: 1 } })),
  })
  const prefillAi = env.PIT_GAME_PREFILL_AI === 'off' ? null : createDefaultAi({ env, c0mpute: { models: BULK_C0MPUTE_MODELS, timeoutMs: 12_000, stallMs: 12_000 } })
  const gamePrefill = (url: string) => prefillGame(url, { fetcher: prefillFetcher, ai: prefillAi, aiTimeoutMs: 25_000 })
  // Game screenshots go to the same c0mpute screenshot gateway web.fetch uses (C0MPUTE_SCREENSHOT_* or the speech gateway).
  const artShotUrl = env.C0MPUTE_SCREENSHOT_URL ?? env.C0MPUTE_SPEECH_URL
  const artShotToken = env.C0MPUTE_SCREENSHOT_TOKEN ?? env.C0MPUTE_SPEECH_TOKEN
  const gameArt = new GameArt(env.PIT_GAME_ART_DIR ?? `${dataDir}/game-art`, {
    // c0mpute's worker first (one 30 s try), then TronBrowser, which answers in seconds.
    screenshot: [...(artShotUrl && artShotToken ? [gatewayScreenshotter(artShotUrl, artShotToken, fetch, { attempts: 1, timeoutMs: 30_000 })] : []), tronbrowserShooter(tronbrowserScreenshots())],
    fetcher: prefillFetcher,
    image: (url, maxBytes) => iconFetcher(fetch, maxBytes)(url),
    site: env.PIT_SITE ?? 'https://pit.world',
  })
  const listings = new Listings(env.PIT_LISTINGS_DB ?? `${dataDir}/listings.db`, liveVerifier(fetch, { resolve: (name) => registry.resolve(name), rootPem }), undefined, { mailer })
  ensurePublicDirectorySeeds(listings)
  // IndexNow: listing pages that are claimed, edited, written by pit.world or newly worth indexing.
  const indexNow = env.PIT_INDEXNOW === 'off'
    ? undefined
    : new IndexNow(indexNowKey(`${dataDir}/indexnow.key`, env.PIT_INDEXNOW_KEY), { site: env.PIT_SITE ?? 'https://pit.world', log: (line) => console.log(line) })
  if (indexNow) {
    listings.onChange((domain) => {
      const l = listings.toPublic(domain) ?? listings.claimedOnly(domain)
      if (l && isIndexable(l)) indexNow.queue(`${env.PIT_SITE ?? 'https://pit.world'}/b/${encodeURIComponent(l.domain)}`)
    })
  }
  const ringSync = env.RSSAMPLIFIER_API_KEY
    ? new RingSync({ apiKey: env.RSSAMPLIFIER_API_KEY, ...(env.RSSAMPLIFIER_URL ? { base: env.RSSAMPLIFIER_URL } : {}), ...(env.RSSAMPLIFIER_RING ? { slug: env.RSSAMPLIFIER_RING } : {}) })
    : undefined
  const site = env.PIT_SITE ?? 'https://pit.world'
  const accounts: AccountDeps = {
    accounts: new Accounts(env.PIT_ACCOUNTS_DB ?? `${dataDir}/accounts.db`),
    site,
    coinpay: env.PIT_COINPAY_CLIENT_ID && env.PIT_COINPAY_CLIENT_SECRET ? { clientId: env.PIT_COINPAY_CLIENT_ID, clientSecret: env.PIT_COINPAY_CLIENT_SECRET } : null,
    bridgeKey: env.PIT_BRIDGE_KEY ?? null,
    extraClients: [...new Set([...((env.PIT_BRIDGE_CLIENTS ?? '').split(',').map((s) => s.trim().toLowerCase()).filter(Boolean)), DAILY_STITCHER_HOST, AUCTION_HOST, WEB_FETCH_HOST])],
    admins: (env.PIT_ADMIN_SUBS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  }
  const promotion = new Promotion(listings, site)
  const promoters = new Promoters(env.PIT_PROMOTERS_DB ?? `${dataDir}/promoters.db`)
  const buildAb = new BuildAb(env.PIT_BUILD_AB_DB ?? `${dataDir}/build-ab.db`)
  const internalIps = (env.PIT_INTERNAL_IPS ?? '').split(',').map((s) => s.trim()).filter(Boolean)
  const buildInvoicing: BuildInvoicing | undefined = env.PIT_PAYAGENT_KEY
    ? { payAgentUrl: env.PIT_PAYAGENT_URL ?? 'https://pay.agent.pit.world', key: env.PIT_PAYAGENT_KEY, mailer, notifyTo: env.PIT_BUILD_NOTIFY ?? 'ettinger@gmail.com' }
    : undefined
  const featuredBusinesses = buildInvoicing ? new FeaturedBusinesses(listings, buildInvoicing) : undefined
  // $9 lifetime featured games: the same pay.agent invoices, verified by the server every minute.
  const featuredGames = new FeaturedGames(gameSubmissions, buildInvoicing ?? null, {
    onFeatured: async (s) => void (await gameCommunity.award(ownerOf(s.sub), 50, 'featured', s.slug, { once: true, metrics: { featured: 1 } })),
  })
  if (buildInvoicing) setInterval(() => void featuredGames.tick().catch((e) => console.error('featured games tick failed', e)), 60_000).unref?.()
  // The shop takes CoinPay checkout on its own business (auctions.pit.world) and falls back to pay.agent invoices.
  const shopCoinPay = env.SHOP_COINPAY_API_URL && env.SHOP_COINPAY_API_KEY
    ? { apiUrl: env.SHOP_COINPAY_API_URL, apiKey: env.SHOP_COINPAY_API_KEY, ...(env.SHOP_COINPAY_WEBHOOK_SECRET ? { webhookSecret: env.SHOP_COINPAY_WEBHOOK_SECRET } : {}) }
    : null
  const auctionShop = new AuctionShop(auctions.db, SHOP_CATALOG, shopCoinPay || buildInvoicing ? {
    coinpay: shopCoinPay,
    ...(buildInvoicing ? { payAgentUrl: buildInvoicing.payAgentUrl, key: buildInvoicing.key } : {}),
    mailer: buildInvoicing?.mailer ?? mailer ?? null,
    notifyTo: env.PIT_SHOP_NOTIFY ?? buildInvoicing?.notifyTo ?? 'ettinger@gmail.com',
  } : null)
  // Accounts for auctions.pit.world: CoinPay sign-in through the pit.world bridge, like Daily Stitcher.
  const auctionSecret = env.PIT_BRIDGE_KEY ? bridgeSecret(env.PIT_BRIDGE_KEY, AUCTION_HOST) : ''
  const auctionAccounts = {
    bridge: auctionSecret ? createBridgeClient({ authorizeUrl: 'https://pit.world/bridge/authorize', tokenUrl: 'https://pit.world/bridge/token', clientId: AUCTION_HOST, clientSecret: auctionSecret, redirectUri: `https://${AUCTION_HOST}/auth/bridge/callback` }) : null,
    sessionSecret: auctionSecret,
    adminSubs: (env.PIT_ADMIN_SUBS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  }
  // Close finished auctions every minute and tell the house, the winner and the artist.
  const closeAuctions = () => {
    try {
      for (const piece of auctions.closeDue()) {
        const high = auctions.ledger.high(piece.id)
        const artist = piece.owner_sub ? auctions.ledger.account(piece.owner_sub) : null
        const winner = high ? auctions.ledger.account(high.bidder_sub) : null
        const link = `https://${AUCTION_HOST}/art/${encodeURIComponent(piece.id)}`
        const summary = high ? `"${piece.title}" by ${piece.artist} sold for $${high.amount_usd} to ${high.bidder_name}.` : `"${piece.title}" by ${piece.artist} ended with no bids.`
        const send = (to: string | undefined | null, subject: string, text: string) => {
          if (!mailer || !to) return
          void mailer({ to, subject, text, html: `<p>${text.replace(/[&<>]/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[ch]!).replace(/\n/g, '<br>')}</p>` }).catch(() => console.error('Auction close email failed'))
        }
        send(env.PIT_SHOP_NOTIFY ?? env.PIT_BUILD_NOTIFY ?? 'ettinger@gmail.com', `Auction ended: ${piece.title}`, `${summary}\n${link}\nWinner CoinPay sub: ${high?.bidder_sub ?? 'none'}\nArtist pay link: ${artist?.pay_link || 'not set'}`)
        if (high) send(winner?.email, `You won "${piece.title}"`, `You won "${piece.title}" for $${high.amount_usd}.\n${artist?.pay_link ? `Pay the artist on CoinPay: ${artist.pay_link}` : 'The house will be in touch about payment and delivery.'}\n${link}`)
        send(artist?.email, `Your auction ended: ${piece.title}`, `${summary}\n${link}`)
      }
    } catch { console.error('Auction close failed') }
  }
  setTimeout(closeAuctions, 9_000).unref()
  setInterval(closeAuctions, 60_000).unref()
  if (shopCoinPay || buildInvoicing) {
    const tick = () => void auctionShop.tick().catch(() => console.error('Shop billing sync failed'))
    setTimeout(tick, 7_000).unref()
    setInterval(tick, 60_000).unref()
  }
  if (featuredBusinesses) {
    const tick = () => void featuredBusinesses.tick().catch(() => console.error('Featured billing sync failed'))
    setTimeout(tick, 5_000).unref()
    setInterval(tick, 60_000).unref()
  }
  // The $1/week summary pass: sold through the same pay.agent key; shown but not sellable without it.
  const summaryPasses = new SummaryPasses(accounts.accounts.db, buildInvoicing ?? null, Date.now, env.COINPAY_X402_KEY && env.CRAWL_PAY_TO ? { apiKey: env.COINPAY_X402_KEY, payTo: env.CRAWL_PAY_TO, site: env.PIT_SITE || 'https://pit.world' } : null)
  if (buildInvoicing) {
    const tick = () => void summaryPasses.tick().catch(() => console.error('Summary pass billing sync failed'))
    setTimeout(tick, 7_000).unref()
    setInterval(tick, 60_000).unref()
  }
  // The training corpus: $1 per 1,000 pages (PIT_CORPUS_USD_PER_1000), free and unmetered with PIT_CORPUS_INTERNAL_KEY.
  const corpus = new CorpusBilling(accounts.accounts.db, pricingFromEnv(env), {
    internalKey: env.PIT_CORPUS_INTERNAL_KEY ?? null,
    invoicing: buildInvoicing ?? null,
    x402: env.COINPAY_X402_KEY && env.CRAWL_PAY_TO ? { apiKey: env.COINPAY_X402_KEY, payTo: env.CRAWL_PAY_TO, site: env.PIT_SITE || 'https://pit.world' } : null,
  })
  if (buildInvoicing) {
    const tick = () => void corpus.tick().catch(() => console.error('Corpus credits billing sync failed'))
    setTimeout(tick, 9_000).unref()
    setInterval(tick, 60_000).unref()
  }
  const rewards = new Rewards(accounts.accounts.db, { mailer, notifyTo: env.PIT_BUILD_NOTIFY ?? 'ettinger@gmail.com', promoterCode: (code) => Boolean(promoters.byCode(code)) })
  // c0mpute only (AGENTS.md): no key, no summaries; never a paid provider.
  const summarizer = new Summarizer({
    ...(env.C0MPUTE_API_KEY ? { apiKey: env.C0MPUTE_API_KEY } : {}),
    model: env.C0MPUTE_MODEL ?? 'qwen2.5:7b',
    ...(env.C0MPUTE_URL ? { baseUrl: env.C0MPUTE_URL } : {}),
    // Pages are read through Infernet's page reader (the TronBrowser fetch_page relay); set it empty to fetch directly only.
    ...(env.PIT_PAGE_RELAY_URL !== undefined ? { pageRelayUrl: env.PIT_PAGE_RELAY_URL } : {}),
    store: new SummaryStore(env.PIT_SUMMARIES_DB ?? `${dataDir}/summaries.db`),
  })
  // Listen and Transcript: c0mpute's speech gateway (on dev2, 127.0.0.1:8818, the c0mpute-speech compose project).
  const speech = new Speech(env.C0MPUTE_SPEECH_URL && env.C0MPUTE_SPEECH_TOKEN ? new SpeechClient(env.C0MPUTE_SPEECH_URL, env.C0MPUTE_SPEECH_TOKEN) : null, {
    dbPath: env.PIT_SPEECH_DB ?? `${dataDir}/speech.db`,
    dir: env.PIT_SPEECH_DIR ?? `${dataDir}/speech`,
    ...(env.PIT_FFMPEG ? { ffmpeg: env.PIT_FFMPEG } : {}),
  })
  const fpSecret = fingerprintSecret(dataDir)
  // The directory reads the relay certs and the edge config itself, so new domains list themselves.
  // Filed entries (sister-directory imports, the Adult category) live beside the listings; a site filed under Adult gets no business listing.
  const directorySites = new DirectorySites(listings.db)
  listings.setBlocked((domain) => directorySites.isAdult(domain))
  const directory = env.PIT_DIRECTORY === 'off' ? undefined : new Directory({ file: `${dataDir}/directory.json`, sites: directorySites })
  let sisterRun: { ran_at: string; sources: Array<SisterResult | { source: string; error: string }> } | null = null
  // Bulk submit (src/bulk-directory.ts): every published site goes to the crawler (pit.world search) and IndexNow.
  const bulkShotsDir = env.PIT_BULK_SHOTS_DIR ?? `${dataDir}/directory-shots`
  const bulk =
    directory && env.PIT_BULK_SUBMIT !== 'off'
      ? createDirectoryBulk({
          sites: directorySites,
          known: (host) => directory.knows(host),
          shotsDir: bulkShotsDir,
          dbPath: env.PIT_BULK_DB ?? `${dataDir}/bulk-submit.db`,
          site: env.PIT_SITE ?? 'https://pit.world',
          published: (siteUrl, listingUrl) => {
            indexNow?.queue(listingUrl)
            void handleSubmission({ urls: [siteUrl] }, { crawlerUrl: env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807', blocked: (url) => directorySites.isAdult(url) })
              .then((r) => r.error && console.error(`bulk submit: crawler did not take ${siteUrl}: ${r.error}`))
              .catch(() => {})
          },
          onEvent: (e) => {
            if (e.type === 'error') console.error(`bulk submit: ${(e.error as Error)?.message ?? e.error}`)
            const item = e.item as { state?: string; origin?: string; url?: string; reason?: string } | undefined
            if (e.type === 'item' && item && (item.state === 'done' || item.state === 'rejected' || item.state === 'failed'))
              console.log(`bulk submit: ${item.origin} ${item.state}${item.url ? ` ${item.url}` : ''}${item.reason ? `: ${item.reason}` : ''}`)
          },
        })
      : undefined
  // Queued domains resume after a restart without waiting for the next request.
  if (bulk && import.meta.main) bulk.start()
  if (directory && import.meta.main) {
    const run = () => directory.refresh().catch((e) => console.error(`directory refresh: ${(e as Error).message}`))
    setTimeout(run, 30_000).unref()
    setInterval(run, 15 * 60_000).unref()
  }
  const app = createApp({ ...(directory ? { directory, directorySites, sisterImport: () => sisterRun } : {}), ...(bulk ? { bulk, bulkShotsDir } : {}), keys: keysFromEnv(), groupsUrl: env.PIT_GROUPS_URL ?? (env.PIT_SOCIAL_URL && env.PIT_SOCIAL_URL !== 'off' ? env.PIT_SOCIAL_URL : null), summarizer, summaryPasses, corpus, speech, auctions, auctionShop, auctionAccounts, crawlGate: createCrawlGate(process.env, ['/sitemap.xml', '/sitemaps/', '/games/shot/', '/games/art/', ...(indexNow ? [indexNow.keyPath] : [])]), ...(indexNow ? { indexNow } : {}), fingerprintSecret: fpSecret, votes: new Votes(listings.db, fpSecret), voteRewards: new VoteRewards(listings.db, { usdPerPoint: Number(env.PIT_VOTE_POINT_USD) || null }), newsletter, games, gameSubmissions, gamePrefill, gameArt, gameArtSchedule: env.PIT_GAME_ART !== 'off', gameCommunity, featuredGames, listings, accounts, promotion, promoters, rewards, internalIps, buildAb, ...(buildInvoicing ? { buildInvoicing, featuredBusinesses } : {}), ...(ringSync ? { ringSync } : {}), ...(env.PIT_ADMIN_TOKEN ? { adminToken: env.PIT_ADMIN_TOKEN } : {}) })
  // Every hour: start measurement windows that are ready, mark ended ones due and write their reports and drafts. Sends nothing.
  const hourly = () => {
    try {
      promotion.tick()
    } catch {}
  }
  setTimeout(hourly, 90_000).unref()
  setInterval(hourly, 3600 * 1000).unref()
  // Once a day: re-read every claimed site (its feed, whether it has an ICANN address), then mirror the ring.
  const daily = async () => {
    await listings.checkSites().catch(() => 0)
    await ringSync?.run(ringSites)
  }
  setTimeout(daily, 60_000).unref()
  setInterval(daily, 24 * 3600 * 1000).unref()
  // Refresh public company topics once a day; the importer accepts exact domain matches only.
  const refreshDirectoryResearch = () => void enrichNicheDb(listings)
    .then((r) => console.log(`NicheDB / OutreachGraph: checked ${r.checked}, matched ${r.matched}, unmatched ${r.unmatched}, failed ${r.failed}`))
    .catch(() => console.error('NicheDB / OutreachGraph refresh failed'))
  // Corporate contacts and team links are read from the company's own public site,
  // never from OutreachGraph's private prospect database.
  const refreshCompanyMetadata = () => void enrichOfficialCompanySites(listings)
    .then((r) => console.log(`Official company metadata: checked ${r.checked}, enriched ${r.enriched}, failed ${r.failed}`))
    .catch(() => console.error('Official company metadata refresh failed'))
  setTimeout(refreshCompanyMetadata, 30_000).unref()
  setInterval(refreshCompanyMetadata, 24 * 3600 * 1000).unref()
  setTimeout(refreshDirectoryResearch, 10_000).unref()
  setInterval(refreshDirectoryResearch, 24 * 3600 * 1000).unref()
  // Companies from NicheDB's directory (OutreachGraph's public half) become unclaimed listings, a few
  // pages a run: every 5 minutes while behind, hourly once caught up. One run at a time.
  if (env.PIT_DIRECTORY_IMPORT !== 'off') {
    let running = false
    const importDirectory = async () => {
      if (running) return
      running = true
      let caughtUp = false
      try {
        const r = await importNicheDb(listings, { pages: Number(env.PIT_DIRECTORY_IMPORT_PAGES ?? 10) || 10 })
        caughtUp = r.caughtUp
        console.log(`NicheDB directory import: read ${r.read}, companies ${r.candidates}, resolving ${r.resolved}, written ${r.imported}, after id ${r.cursor ?? 0}${r.caughtUp ? ', caught up' : ''}`)
      } catch (err) {
        console.error(`NicheDB directory import failed: ${(err as Error).message}`)
      } finally {
        running = false
        setTimeout(importDirectory, caughtUp ? 3600_000 : 5 * 60_000).unref()
      }
    }
    try {
      const r = listings.repairImported(CATEGORY_RULES_VERSION)
      if (r.requeued || r.decoded) console.log(`NicheDB directory import: ${r.requeued} podcast-named listings to read again, ${r.decoded} descriptions decoded`)
    } catch (err) {
      console.error(`NicheDB directory repair failed: ${(err as Error).message}`)
    }
    void listings
      .recategorizeImportedInBatches(classifyBusiness, CATEGORY_RULES_VERSION)
      .then((n) => n && console.log(`NicheDB directory import: re-categorised ${n} imported listings`))
      .catch((err) => console.error(`NicheDB directory re-categorise failed: ${(err as Error).message}`))
    setTimeout(importDirectory, 90_000).unref()
  }
  // New listings from the sister directories (SaaSRow, pwamart, built.indie): each one's own site goes to the
  // crawler through /submit's path and is filed in /directory. Hourly, at most 50 new per source per run (src/sister-import.ts).
  if (directory && env.PIT_SISTER_IMPORT !== 'off') {
    const crawlerUrl = env.CRAWLER_STATUS_URL ?? 'http://127.0.0.1:8807'
    let importing = false
    const importSisterDirectories = async () => {
      if (importing) return
      importing = true
      try {
        const sources = await importSisters({
          sites: directorySites,
          cursors: listings,
          known: (host) => directory.knows(host),
          cap: Number(env.PIT_SISTER_IMPORT_CAP ?? 50) || 50,
          submit: async (urls) => {
            const outcome = await handleSubmission({ urls }, { crawlerUrl, blocked: (url) => directorySites.isAdult(url) })
            if (outcome.error) throw new Error('the crawler is not taking submissions')
            return outcome.queued
          },
        })
        sisterRun = { ran_at: new Date().toISOString(), sources }
        for (const r of sources) console.log(`Sister directory import: ${describeRun(r)}`)
      } catch (err) {
        console.error(`Sister directory import failed: ${(err as Error).message}`)
      } finally {
        importing = false
      }
    }
    setTimeout(importSisterDirectories, 120_000).unref()
    setInterval(importSisterDirectories, 3600_000).unref()
  }
  // Imported listings whose homepage was never read get a description and a category from their own
  // words, a batch every few minutes, so they can be indexed (src/listings.ts describeBacklog).
  if (env.PIT_DESCRIBE_BACKLOG !== 'off') {
    let describing = false
    const describe = async () => {
      if (describing) return
      describing = true
      try {
        const r = await listings.describeBacklog(Number(env.PIT_DESCRIBE_BATCH ?? 200) || 200, Number(env.PIT_DESCRIBE_CONCURRENCY ?? 6) || 6)
        if (r.checked) console.log(`Listing descriptions: read ${r.checked} homepages, ${r.described} answered, ${listings.describeRemaining()} left`)
      } catch (err) {
        console.error(`Listing descriptions failed: ${(err as Error).message}`)
      } finally {
        describing = false
      }
    }
    setTimeout(describe, 120_000).unref()
    setInterval(describe, 5 * 60_000).unref()
  }
  // Once: tell IndexNow about every indexable listing and directory hub already live. After that only
  // changes are sent (the hook above). PIT_INDEXNOW_FULL names the pass; change it to send everything again.
  if (indexNow) {
    const statePath = `${dataDir}/indexnow-state.json`
    const pass = env.PIT_INDEXNOW_FULL ?? 'listings-v1'
    // A brand-new key answers 202 ("validation pending") and then 403 until the engines have fetched the
    // key file, so a pass sent in that window is refused: try again later, up to four times.
    const fullPass = (attempt: number) => {
      const state = readState(statePath)
      if (state.full === pass) return
      const site = env.PIT_SITE ?? 'https://pit.world'
      const urls = [`${site}/pros`, ...PRO_CATEGORIES.filter((cat) => listings.indexableCategoryCounts()[cat.slug]).map((cat) => `${site}/pros/${cat.slug}`)]
      for (let offset = 0; ; offset += LISTINGS_PER_SITEMAP) {
        const page = listings.sitemapPage(offset, LISTINGS_PER_SITEMAP)
        urls.push(...page.map((e) => `${site}/b/${encodeURIComponent(e.domain)}`))
        if (page.length < LISTINGS_PER_SITEMAP) break
      }
      void indexNow.submit(urls).then((r) => {
        console.log(`IndexNow full pass ${pass}: ${r.sent} of ${urls.length} URLs accepted, statuses ${r.statuses.join(',')}`)
        if (r.sent === urls.length) writeState(statePath, { ...state, full: pass, at: new Date().toISOString(), sent: r.sent, statuses: r.statuses })
        else if (attempt < 4) setTimeout(() => fullPass(attempt + 1), attempt * 15 * 60_000).unref()
      })
    }
    setTimeout(() => fullPass(1), 180_000).unref()
  }
  const trustProxy = (process.env.PIT_TRUST_PROXY ?? '1') === '1'
  // Last good target per name, on disk: the relay keeps serving names while the registry is down.
  const certs = liveCerts()
  const proxyDeps = { access: { resolve: (name: string) => registry.resolve(name), rootPem }, certs, targets: new Targets(`${dataDir}/relay-targets.json`) }
  // This is a pit.world-owned exact host, not a claimed Moshpit registry name.
  // Provision its dedicated multi-label certificate before HSTS browsers connect.
  if (import.meta.main && !certs.has(DAILY_STITCHER_HOST)) certs.issue(DAILY_STITCHER_HOST)
  if (import.meta.main && !certs.has(AGENTIC_CRM_HOST)) certs.issue(AGENTIC_CRM_HOST)
  if (import.meta.main) startHappyHourCopies()
  if (import.meta.main && !certs.has(HAPPY_HOUR_HOST)) certs.issue(HAPPY_HOUR_HOST)
  // web.fetch.pit.world is pit.world's own page reader, not a relayed name: same dedicated certificate.
  if (import.meta.main && !certs.has(WEB_FETCH_HOST)) certs.issue(WEB_FETCH_HOST)
  // These are pit.world-owned hosts with explicit app routes, including the
  // one-label auctions.pit.world host that does not represent a Moshpit name.
  if (import.meta.main) for (const host of AUCTION_HOSTS) if (!certs.has(host)) certs.issue(host)
  // Certificates for every reachable name before its first visit (HSTS browsers never make the http one).
  if (env.PIT_CERT_SWEEP !== 'off') {
    const sweep = registrySweep(proxyDeps.access, proxyDeps.certs, undefined, proxyDeps.targets)
    const run = () =>
      sweep()
        .then((r) => {
          if (r.missing.length) console.log(`cert sweep: ${r.names} names, missing ${r.missing.join(' ')}, asked ${r.asked.length}`)
        })
        .catch((err) => console.error(`cert sweep failed: ${(err as Error).message}`))
    setTimeout(run, 20_000).unref()
    setInterval(run, 15 * 60_000).unref()
  }
  const serviceDeps = {
    ...proxyDeps,
    socialUrl: env.PIT_SOCIAL_URL === 'off' ? null : (env.PIT_SOCIAL_URL ?? 'http://127.0.0.1:8794'),
    boards: env.PIT_BBS === 'off' ? null : new Boards(env.PIT_BOARDS_DB ?? `${dataDir}/boards.db`, { max: Number(env.PIT_BBS_MAX ?? 100) }),
    // git.<name> and db.<name>: pit-forge (services/forge), a loopback user service.
    forgeUrl: env.PIT_FORGE_URL === 'off' ? null : (env.PIT_FORGE_URL ?? 'http://127.0.0.1:8841'),
    bridgeKey: env.PIT_BRIDGE_KEY ?? null,
  }
  const dailyStitcher = createDailyStitcher({
    dbPath: env.STITCHER_DB ?? `${dataDir}/daily-stitcher.db`,
    ownerSub: env.STITCHER_OWNER_SUB ?? null,
    bridgeKey: env.PIT_BRIDGE_KEY ?? null,
  })
  // Screenshots go to the c0mpute gateway pit.world already speaks to (`c0mpute speech serve`
  // auctions crawl.screenshot to a worker's headless Chromium); C0MPUTE_SCREENSHOT_* overrides it.
  const shotUrl = env.C0MPUTE_SCREENSHOT_URL ?? env.C0MPUTE_SPEECH_URL
  const shotToken = env.C0MPUTE_SCREENSHOT_TOKEN ?? env.C0MPUTE_SPEECH_TOKEN
  const webFetch = createWebFetch({
    screenshot: shotUrl && shotToken ? gatewayScreenshotter(shotUrl, shotToken) : null,
    // CoinPay sign-in through pit.world's bridge (this host is a registered bridge client), and
    // `pit login` tokens resolved in-process: signed-in readers get per-account limits.
    bridgeKey: env.PIT_BRIDGE_KEY ?? null,
    resolveBearer: (token) => {
      const a = accounts.accounts.tokenAccount(token)
      return a ? { sub: a.sub, name: a.name ?? null } : null
    },
  })
  const server = Bun.serve({
    port: options.port ?? Number(process.env.PORT ?? 8787),
    hostname: options.hostname ?? process.env.HOST ?? '127.0.0.1',
    // Proxied sites take uploads (family.ancestry photos) and can be slow to answer.
    idleTimeout: 120,
    maxRequestBodySize: 32 * 1024 * 1024,
    // WebSockets relayed to Moshpit names (src/proxy-ws.ts).
    websocket: relayWebSocket,
    fetch(request, srv) {
      // Behind nginx on loopback the peer is always 127.0.0.1; nginx passes the visitor in X-Real-IP.
      const peer = srv.requestIP(request)?.address ?? ''
      const local = trustProxy && (peer === '127.0.0.1' || peer === '::1')
      const forwarded = local ? request.headers.get('x-real-ip') : null
      const proto = (local && request.headers.get('x-forwarded-proto')) || 'http'
      const host = String(request.headers.get('host') ?? '').toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '')
      if (host === HAPPY_HOUR_HOST) {
        if (proto !== 'https' && !certs.has(host)) certs.issue(host, { visitor: true })
        return happyHourRequest(request, proto)
      }
      if (host === AGENTIC_CRM_HOST) {
        if (proto !== 'https' && !certs.has(host)) certs.issue(host, { visitor: true })
        return agenticCrmRequest(request, proto, forwarded || peer)
      }
      if (isAuctionHost(host)) {
        const url = new URL(request.url)
        url.protocol = 'https:'
        url.host = AUCTION_HOST
        if (proto !== 'https' || host !== AUCTION_HOST) return Response.redirect(url, 301)
        // threatcrush-disable-next-line js-ssrf-outbound-request  not an outbound request: Hono's in-process dispatch of the incoming auction house request
        return app.fetch(request, { ip: forwarded || peer })
      }
      if (host === WEB_FETCH_HOST) {
        if (proto !== 'https') {
          const url = new URL(request.url)
          url.protocol = 'https:'
          url.host = WEB_FETCH_HOST
          return Response.redirect(url, 301)
        }
        // threatcrush-disable-next-line js-ssrf-outbound-request  not an outbound request: Hono's in-process dispatch of the incoming reader request
        return webFetch.fetch(request, { ip: forwarded || peer })
      }
      if (host === DAILY_STITCHER_HOST) {
        if (proto !== 'https') {
          const url = new URL(request.url)
          url.protocol = 'https:'
          url.host = DAILY_STITCHER_HOST
          return Response.redirect(url, 301)
        }
        // threatcrush-disable-next-line js-ssrf-outbound-request  not an outbound request: Hono's in-process dispatch of the incoming storefront request
        return dailyStitcher.app.fetch(request)
      }
      // pit.world/api/forge/*: the forge's public JSON (repos, open data, builder features) for the static sites.
      if (new URL(request.url).pathname.startsWith('/api/forge') && !proxiedName(request.headers.get('host')) && !serviceHost(request.headers.get('host'))) return forgeApi(request, serviceDeps)
      // social., bbs., git. and db.<name>.pit.world are ours (src/services.ts), checked before the relay.
      const svc = serviceHost(request.headers.get('host'))
      if (svc) return serviceRequest(request, svc, forwarded || peer, proto, serviceDeps)
      // <name>.pit.world is a Moshpit name relayed to the old internet (src/proxy.ts), not pit.world itself.
      const name = proxiedName(request.headers.get('host'))
      if (name) {
        // A local proxy serving the name under another host (nginx: chovy.hacker.w3bs.org) says so in X-Forwarded-Host.
        const asked = local ? String(request.headers.get('x-forwarded-host') ?? '').trim().toLowerCase().replace(/:\d+$/, '') : ''
        const publicHost = /^[a-z0-9](?:[a-z0-9.-]{0,251}[a-z0-9])?$/.test(asked) && asked.includes('.') ? asked : undefined
        // A WebSocket (over https only; plain http is sent to https first) is relayed message by message (src/proxy-ws.ts).
        if (proto === 'https' && isWebSocketUpgrade(request)) return proxyWebSocket(request, srv, name, forwarded || peer, proxyDeps, publicHost)
        return proxyRequest(request, name, forwarded || peer, (local && request.headers.get('x-forwarded-proto')) || 'http', proxyDeps, publicHost)
      }
      // threatcrush-disable-next-line js-ssrf-outbound-request  not an outbound request: Hono's in-process dispatch of the incoming request
      return app.fetch(request, { ip: forwarded || peer })
    },
  })
  return server
}

if (import.meta.main) {
  const server = serve()
  startRingFooterRefresh()
  console.log(`pit.world listening on http://${server.hostname}:${server.port}`)
}
