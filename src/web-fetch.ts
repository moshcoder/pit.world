/**
 * web.fetch.pit.world: read any public web page as plain text.
 *
 * A pit.world-owned exact host (like daily.stitcher), not a relayed Moshpit
 * name: nobody holds `web.fetch` in the registry, so the relay had nothing to
 * serve and, with no certificate, browsers failed the TLS handshake. The read
 * itself is `fetchRead` from the summarizer: http(s) only, every address
 * public and re-checked on each redirect, 6 s, 512 KB. Readers get HTML;
 * agents get `?format=json` or `?format=text`.
 */
import { Hono } from 'hono'
import { footerSnippet } from './footer.js'
import { RateLimiter } from './ratelimit.js'
import { ringFooter, ringFooterCss, ringFooterCssUrl } from './ring-footer.js'
import { fetchRead, type Read } from './summarize.js'

export const WEB_FETCH_HOST = 'web.fetch.pit.world'

type Reader = (url: string) => Promise<Read>

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** A URL a visitor typed, made absolute: `example.com/x` reads as https. Null when it is not a web address. */
export function normalizeTarget(raw: string | undefined | null): string | null {
  const value = (raw ?? '').trim()
  if (!value || value.length > 2048) return null
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(value) ? value : `https://${value}`)
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) return null
    return url.href
  } catch {
    return null
  }
}

const STATE_MESSAGE: Record<string, string> = {
  private: 'That address is not public, so it was not read.',
  blocked: 'The site turned the reader away (a bot check, a refusal, or a page with no text).',
  down: 'The page could not be fetched: it timed out, failed, or is not an HTML or text page.',
}

const STYLE = `:root{color-scheme:light dark;--fg:#1d2418;--dim:#5d6652;--bg:#fbfcf8;--line:#dfe4d6;--acid:#3d7a00}
@media (prefers-color-scheme:dark){:root{--fg:#edf2e4;--dim:#969d85;--bg:#0b0d08;--line:#23281a;--acid:#a6ff1a}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 18px 48px}h1{font-size:1.6rem;margin:0 0 4px}h1 a{color:inherit;text-decoration:none}
.lede{color:var(--dim);margin:0 0 20px}form{display:flex;gap:8px;flex-wrap:wrap}
input[type=url],input[type=text]{flex:1 1 320px;padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:transparent;color:inherit;font:inherit}
button{padding:10px 18px;border:0;border-radius:10px;background:var(--acid);color:#0a1400;font:inherit;font-weight:600;cursor:pointer}
article{margin-top:28px;border-top:1px solid var(--line);padding-top:20px}article h2{font-size:1.25rem;margin:0 0 4px}
.src{color:var(--dim);font-size:.9rem;word-break:break-all;margin:0 0 16px}.src a{color:var(--acid)}
.note{margin-top:24px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;color:var(--dim)}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}.api{margin-top:36px;color:var(--dim);font-size:.92rem}
.site-foot{max-width:760px;margin:0 auto;padding:12px 18px;color:var(--dim);font-size:.9rem;text-align:center}`

function page(body: string, title = 'web.fetch'): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="Read any public web page as clean text. No account, no tracking.">
<link rel="stylesheet" href="${ringFooterCssUrl()}"><style>${STYLE}</style></head><body>
<main><h1><a href="/">web.fetch</a></h1><p class="lede">Read any public web page as clean text. No account, nothing stored.</p>
${body}</main>
<p class="site-foot">web.fetch reads public pages only and keeps nothing it reads.</p>
${ringFooter()}
${footerSnippet({ name: WEB_FETCH_HOST, moshpit: false })}
</body></html>`
}

function form(value = ''): string {
  return `<form method="get" action="/" role="search"><input type="text" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="https://example.com/article" aria-label="Page address" value="${esc(value)}" required autofocus><button type="submit">Fetch</button></form>`
}

const API = `<p class="api">For scripts and agents: <code>GET https://${WEB_FETCH_HOST}/?url=&lt;page&gt;&amp;format=json</code> returns <code>{url, title, text, state}</code>; <code>format=text</code> returns the text alone.</p>`

/** One paragraph per line: readable text keeps each heading, row and item on its own line. */
function paragraphs(text: string): string {
  return text
    .split(/\n+|(?<=[.!?])\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('\n')
}

export function createWebFetch(options: { read?: Reader; limiter?: RateLimiter } = {}) {
  const read: Reader = options.read ?? ((url) => fetchRead(url))
  // Each read is an outbound fetch from pit.world: bound what one visitor can make it do.
  const limiter = options.limiter ?? new RateLimiter(20, 10)
  const app = new Hono<{ Bindings: { ip?: string } }>()

  app.get('/health', (c) => c.json({ ok: true, site: WEB_FETCH_HOST }))
  app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /?\nAllow: /$\n'))
  // The footer stylesheet the page links (relative): pit.world's own host serves it, but this
  // host is its own app, so without this route the footer rendered unstyled (2026-12-02).
  app.get('/pfs-footer.css', (c) =>
    c.body(ringFooterCss(), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }),
  )

  app.get('/', async (c) => {
    const raw = c.req.query('url')
    const format = (c.req.query('format') ?? '').toLowerCase()
    const wantsJson = format === 'json' || (!format && /application\/json/.test(c.req.header('accept') ?? ''))
    if (raw === undefined) {
      if (wantsJson) return c.json({ error: 'pass ?url=<page>' }, 400)
      return c.html(page(form() + API))
    }
    const target = normalizeTarget(raw)
    if (!target) {
      if (wantsJson || format === 'text') return c.json({ error: 'not a web address' }, 400)
      return c.html(page(form(raw) + `<p class="note">That is not a web address.</p>` + API), 400)
    }
    if (!limiter.take(c.env?.ip ?? '')) {
      c.header('retry-after', '60')
      if (wantsJson || format === 'text') return c.json({ error: 'too many reads, try again in a minute' }, 429)
      return c.html(page(form(target) + `<p class="note">Too many reads from your address. Try again in a minute.</p>`), 429)
    }

    const result = await read(target).catch((): Read => ({ text: '', state: 'down' }))
    // The whole page with its structure (readableText) beats the <p>-only article, which
    // dropped everything a data page holds in divs, lists and tables (2026-12-02, an
    // advis0r stock report came back as 14 lines of its ~320).
    const text = (result.readable && result.readable.length > 200 ? result.readable : result.article && result.article.length > 200 ? result.article : result.text) ?? ''
    const ok = result.state === 'ok' && text.length > 0
    const status = ok ? 200 : result.state === 'private' ? 400 : 502
    c.header('cache-control', 'no-store')

    if (wantsJson) {
      return c.json({ url: target, title: result.title ?? '', text: ok ? text : '', state: result.state, ...(ok ? {} : { error: STATE_MESSAGE[result.state] ?? 'not read' }) }, status)
    }
    if (format === 'text') return c.text(ok ? text : `error: ${STATE_MESSAGE[result.state] ?? 'not read'}`, status)

    const title = result.title || new URL(target).hostname
    const body = ok
      ? `<article><h2>${esc(title)}</h2><p class="src"><a href="${esc(target)}" rel="noopener noreferrer nofollow">${esc(target)}</a></p>${paragraphs(text)}</article>`
      : `<p class="note">${esc(STATE_MESSAGE[result.state] ?? 'The page could not be read.')}</p>`
    return c.html(page(form(target) + body, ok ? `${title} · web.fetch` : 'web.fetch'), status)
  })

  return app
}
