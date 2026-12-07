/**
 * The share row on every public listing page (/b/<domain>, /directory/site/<host>): X, Bluesky,
 * W3BS Social, Mastodon and the rest, from @profullstack/bulk-submit/share. Each network is a plain
 * link, so the row works without JavaScript; /share.js only adds copy link, the native share sheet
 * and asking which Mastodon server to post from. The CSP allows no inline style or script, so the
 * package's styles and script are served from /share.css and /share.js.
 */
import { renderShare, SHARE_SCRIPT, SHARE_STYLES } from '@profullstack/bulk-submit/share'
import { SITE } from './html.js'

/** The <head> lines a page with a share row needs. */
export const SHARE_HEAD = '<link rel="stylesheet" href="/share.css">\n<script src="/share.js" defer></script>\n'

/** pit.world's colors for the row, after the package's own rules. */
const SHARE_THEME = `
.pf-share{--sh-accent:var(--accent);--sh-border:var(--line);margin:1rem 0}
`

export const SHARE_CSS = `${SHARE_STYLES}\n${SHARE_THEME}`
export const SHARE_JS = SHARE_SCRIPT

/** The row for one listing: "<name>, found on pit.world" with the listing's own address. */
export function shareRow(path: string, name: string): string {
  return renderShare({ url: `${SITE}${path}`, title: name, site: 'pit.world', styles: false, script: false }).trim()
}
