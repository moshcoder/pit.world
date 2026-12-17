/**
 * The crawl door on pit.world itself (never on the relayed <name>.pit.world
 * sites, which are other people's): AI training crawlers, headless browsers and
 * SEO scrapers buy a day pass ($1 a day over x402, or any coin / PayPal through
 * CoinPay's hosted checkout) on /crawl, and get a 402 everywhere else. People,
 * verified search crawlers and AI chat/search fetchers are never charged (a
 * signed-in session cookie spares only an odd browser string); the API, MCP,
 * footer snippets and health check are never metered. Built only with a scoped key and a payee, so a local server never sells.
 */
import { createGateway } from '@profullstack/x402-gateway'
import { SESSION_COOKIE } from './accounts.js'

/** The directory pages a scraper walks one address at a time. */
export const COLD_DIRECT_PATHS = ['/b/', '/pros/', '/directory/', '/bridge/', '/result/']

export type CrawlGate = { handle: (request: Request) => Promise<Response | null> }

/** `extraOpen`: more paths every crawler may read (the sitemaps and the IndexNow key file, so search engines can discover pages). */
export function createCrawlGate(env: Record<string, string | undefined> = process.env, extraOpen: string[] = []): CrawlGate | null {
  const apiKey = env.COINPAY_X402_KEY ?? ''
  const payTo = env.CRAWL_PAY_TO ?? ''
  if (!apiKey || !payTo) return null
  return createGateway({
    siteUrl: (env.PIT_SITE || 'https://pit.world').replace(/\/+$/, ''),
    siteName: 'pit.world',
    coinpay: { apiKey },
    payTo,
    contact: 'mailto:anthony@profullstack.com',
    openPaths: ['/health', '/api/', '/mcp', '/snippets/', '/llms.txt', '/moshpit-root-ca.crt', '/moshpit.mobileconfig', '/opensearch.xml', ...extraOpen],
    // A session cookie that is merely present is a hint, never a pass (x402-gateway
    // 0.18.3): it spares a signed-in reader's odd browser string, but GPTBot with a
    // made-up cookie is still charged. It used to be `exempt`, which let it read free.
    sessionCookie: SESSION_COOKIE,
    // 2026-12-17: one Chrome profile on a new proxy address for every listing page,
    // ~750 /b/ pages an hour, under the surge rate and solving the challenge on each.
    // Every load was typed-address style (Sec-Fetch-Site: none) to a deep page from an
    // address that never followed a link here. Past 20 of those in 5 minutes, each is
    // sold a pass (x402-gateway 0.21 coldDirect). Only the directory pages scrapers
    // walk: links from search, from this site and to the homepage are never judged.
    coldDirect: { paths: COLD_DIRECT_PATHS },
  })
}
