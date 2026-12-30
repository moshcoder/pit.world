/**
 * pit.world's own footer: its links, the << Profullstack >> webring nav and the
 * copyright line, from @profullstack/footer. It is rendered into the HTML on the
 * server because rssamplifier's ring verifier reads the page and never runs script.
 *
 * Pages render synchronously, so the footer is kept as a string: the bundled
 * template at boot, then the @latest template from the CDN, refreshed every 15
 * minutes (a footer release reaches us with no redeploy). A failed refresh keeps
 * the last good copy.
 *
 * Our CSP allows no inline <style>, so the template CSS is off (css: false) and the
 * same template's CSS is served from /pfs-footer.css instead, refreshed with the
 * markup so the two never drift apart (a hand-kept copy in style.css did).
 *
 * This is NOT the pit.world global footer (footer.ts, /snippets/footer.html): that
 * fragment goes on every fleet site and never carries the Profullstack ring.
 */
import { createHash } from 'node:crypto'
import { bundledTemplate, latestTemplate, renderFooter, sanitizeCss, subscribeForm } from '@profullstack/footer'
import { footerIconPath } from './footer-icons.js'

type FooterOptions = Parameters<typeof renderFooter>[1]

/** The only hosts besides our own a footer icon may load from; server.ts puts them in img-src. */
export const FOOTER_IMG_HOSTS = ['https://built.indie.pit.world', 'https://pwamart.com', 'https://profullstack.com', 'https://logicsrc.com'] as const

/**
 * Sanity cap on a refreshed footer. The template carries 480+ launch-directory icons since 0.10
 * (~145 KB); at 64 KB every refresh was dropped and the page kept an old footer.
 */
const MAX_FOOTER = 1_000_000

/**
 * The shared footer's launch-directory icons and badges are pictures on outside hosts. pit.world never
 * sends a searcher's address to one, so img-src blocks them and the pictures come from /pfs-icon here.
 */
export function ownOutsideIcons(footer: string): string {
  return footer.replace(/(<img\b[^>]*\ssrc=")(https:\/\/[^"]+)"/g, (whole, before: string, src: string) => {
    const url = src.replace(/&amp;/g, '&')
    const origin = URL.canParse(url) ? new URL(url).origin : ''
    if (!origin || (FOOTER_IMG_HOSTS as readonly string[]).includes(origin)) return whole
    return `${before}${footerIconPath(url)}"`
  })
}

/**
 * The CSP source for the footer's inline newsletter script (wireSubscribe, since 0.4.0), as
 * 'sha256-...'. Our CSP has no 'unsafe-inline' and the footer is a cached string, so a per-request
 * nonce cannot reach it; the script is the same bytes on every render (the renderer, not the CDN
 * template, emits it), so its hash allows exactly it.
 */
export const FOOTER_SCRIPT_SRC: string = (() => {
  const m = subscribeForm('https://pit.world/').match(/<script[^>]*>([\s\S]*?)<\/script>/)
  return m?.[1] ? `'sha256-${createHash('sha256').update(m[1]).digest('base64')}'` : ''
})()

export function ringFooterOptions(links: { label: string; href: string }[]): FooterOptions {
  return {
    site: 'https://pit.world/',
    links,
    since: 2026,
    tagline: 'No logs. No profile. No cookies unless you sign in.',
    // The built.indie and pwamart icons come from the universal template itself (footer 0.6.16),
    // so no site badges here: passing one would show it twice.
    css: false,
  }
}

let options: FooterOptions | null = null
let html = ''
let css = ''
let cssUrl = ''

function setCss(next: string): void {
  css = next
  cssUrl = `/pfs-footer.css?v=${createHash('sha256').update(next).digest('hex').slice(0, 10)}`
}

export function setRingFooterOptions(next: FooterOptions): void {
  options = next
  html = ownOutsideIcons(renderFooter(bundledTemplate, next))
  setCss(sanitizeCss(bundledTemplate.css))
}

/** The footer markup, never empty once options are set. */
export function ringFooter(): string {
  return html
}

/** The footer's stylesheet, from the same template as the markup. */
export function ringFooterCss(): string {
  return css
}

/** Where pages link the footer stylesheet; the query changes whenever the CSS does. */
export function ringFooterCssUrl(): string {
  return cssUrl
}

/** Accept a rendered footer only when it still links the ring. */
export function setRingFooter(next: unknown, nextCss?: unknown): boolean {
  if (typeof next !== 'string' || !next.includes('/ring/profullstack') || next.length > MAX_FOOTER) return false
  html = ownOutsideIcons(next)
  if (typeof nextCss === 'string' && nextCss.includes('.pfs-footer') && nextCss.length <= 64_000) setCss(sanitizeCss(nextCss))
  return true
}

export function startRingFooterRefresh(everyMs = 15 * 60_000): () => void {
  const run = () => {
    if (!options) return
    const opts = options
    latestTemplate().then((t) => setRingFooter(renderFooter(t, opts), t.css), () => {})
  }
  run()
  const timer = setInterval(run, everyMs)
  ;(timer as { unref?: () => void }).unref?.()
  return () => clearInterval(timer)
}
