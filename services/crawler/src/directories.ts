/**
 * Directories pitbot walks past, for SubmitFleet to investigate.
 *
 * SubmitFleet (submitfleet.pwa.pit.world) keeps a catalog of sites that take product
 * listings. pitbot reads far more of the web than it does, so it hands over what looks
 * like one: a site with a submit page, and any linked site whose name says directory.
 * This is a first look only. SubmitFleet reads each site itself before it lists it.
 */
import type { Extracted } from './extract.ts'
import { siteOf } from './url.ts'

/** A page where something gets listed: /submit, /submit-your-tool, /add-listing, /get-listed ... at most one section deep. */
const SUBMIT_PATH =
  /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?(?:[a-z0-9-]{2,20}\/)?(submit|submit-(?:a-|an-|your-|my-|new-)?(?:tool|ai-tool|ai|app|site|website|url|link|product|startup|project|saas|listing|business|company|resource|directory|feed|blog|agent|server|game)s?|(?:add|suggest)-(?:a-|an-|your-|new-)?(?:tool|site|website|url|link|product|startup|listing|business|directory|blog)s?|get-(?:listed|featured)|list-your-[a-z-]+|launch-your-[a-z-]+)(?:\.(?:php|html?|aspx?))?\/?$/i

/** A host whose name alone says it lists things. Strict: every page's outside links are tested. */
const NAME =
  /(director(y|ies)|webdir|linkdir|listings?\b|ai-?tools?(hub|list|hunt|dir|directory|box|finder)?\b|tool(hunt|list|hub|dir|finder)|(product|startup|saas|app|tool|indie|ai)-?hunt|startup-?(list|base|hub|buffer|index|stash|tracker|directory)|saas-?(hub|list|base|directory|index)|launch-?(pad|board|list|directory|hub|site|ing|igniter)|submit(ter|your|site|link|url|hunt|hunter)|backlinks?|alternativeto|mcp-?(hub|list|servers|market|directory)|gpt-?(store|hunt|list|directory))/i

/** Hosts that match the words and never are one: platforms, registries of people, our own sites. */
const NEVER = /(^|\.)(launchpad\.net|github\.io|blogspot\.com|wordpress\.com|tumblr\.com|substack\.com|medium\.com|wixsite\.com|weebly\.com|pit\.world|pages\.dev|vercel\.app|netlify\.app)$|\.(gov|edu|mil)(\.[a-z]{2})?$/i

export const isDirectoryName = (host: string) => host.length <= 60 && !NEVER.test(host) && NAME.test(host.replace(/\.[a-z0-9-]+(\.[a-z]{2})?$/i, ''))

/** What one read page says: this site's submit page, and the outside sites that sound like directories. One address per site. */
export function directoryLeads(doc: Pick<Extracted, 'internal' | 'external' | 'record'>, site: string): { site: string; url: string }[] {
  const out = new Map<string, string>()
  if (!NEVER.test(site)) {
    const own = [doc.record.url, ...doc.internal].find((u) => {
      try {
        return SUBMIT_PATH.test(new URL(u).pathname)
      } catch {
        return false
      }
    })
    if (own) out.set(site, own)
  }
  for (const other of doc.external) if (siteOf(`https://${other}/`) && !out.has(other) && isDirectoryName(other)) out.set(other, `https://${other}/`)
  return [...out].map(([s, url]) => ({ site: s, url }))
}
