/**
 * web.fetch.pit.world: a small tabbed browser for public web pages.
 *
 * A pit.world-owned exact host (like daily.stitcher), not a relayed Moshpit
 * name. Every page opens in a tab (the tab strip lives in the visitor's
 * localStorage, nothing on the server) with three views:
 *
 * - Reader: the page as text, read server-side by `fetchRead` from the
 *   summarizer (http(s) only, every address public and re-checked on each
 *   redirect, 6 s, 512 KB).
 * - Screenshot: the page as a real browser renders it, taken by a c0mpute
 *   worker's headless Chromium (`crawl.screenshot`) through the house
 *   c0mpute gateway (`c0mpute speech serve`, the same one pit.world speaks
 *   to). The worker's own proxy admits public addresses only.
 * - Live: hands the address to c0mpute.com/browse, which starts a real,
 *   drivable TronBrowser session on a c0mpute node (DIP 0041), paid from the
 *   visitor's own c0mpute balance.
 *
 * Agents get `?format=json` / `?format=text`, and `/shot?url=` for the image.
 */
import { createBridgeClient, type BridgeClient } from '@profullstack/bridges'
import { Hono } from 'hono'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { bridgeSecret } from './accounts.js'
import { footerSnippet } from './footer.js'
import { RateLimiter } from './ratelimit.js'
import { footerIconResponse } from './footer-icons.js'
import { ringFooter, ringFooterCss, ringFooterCssUrl } from './ring-footer.js'
import { fetchRead, type Read } from './summarize.js'
import { liveBrowserUrl, normalizeTarget } from './web-fetch-url.js'

export { LIVE_BROWSER, liveBrowserUrl, normalizeTarget } from './web-fetch-url.js'

export const WEB_FETCH_HOST = 'web.fetch.pit.world'
const PIT_ORIGIN = 'https://pit.world'
const SESSION_COOKIE = 'web_fetch_session'
const BRIDGE_COOKIE = 'web_fetch_bridge'
const SESSION_TTL = 30 * 24 * 60 * 60

/** Who is signed in: a pit.world account, which is a CoinPay identity (OAuth 2.1 + PKCE). */
export type Identity = { sub: string; name?: string | null }

const parseCookies = (header: string | null | undefined): Record<string, string> =>
  Object.fromEntries(
    (header ?? '').split(';').flatMap((part) => {
      const i = part.indexOf('=')
      if (i <= 0) return []
      try {
        return [[part.slice(0, i).trim(), decodeURIComponent(part.slice(i + 1).trim())]]
      } catch {
        return []
      }
    }),
  )

const sign = (value: string, secret: string) => createHmac('sha256', secret).update(value).digest('base64url')

/** A signed, expiring session cookie value; nothing is stored server-side. */
export function sessionValue(identity: Identity, secret: string, now = Date.now()): string {
  const payload = Buffer.from(JSON.stringify({ sub: identity.sub, name: identity.name ?? null, exp: now + SESSION_TTL * 1000 })).toString('base64url')
  return `${payload}.${sign(payload, secret)}`
}

export function readSession(value: string | undefined, secret: string, now = Date.now()): Identity | null {
  if (!value || value.length > 1800) return null
  const [payload, signature, ...extra] = value.split('.')
  if (!payload || !signature || extra.length) return null
  const left = Buffer.from(signature)
  const right = Buffer.from(sign(payload, secret))
  if (left.length !== right.length || !timingSafeEqual(left, right)) return null
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
    if (typeof data.sub !== 'string' || !data.sub || data.sub.length > 300 || !Number.isFinite(data.exp) || data.exp <= now) return null
    return { sub: data.sub, name: typeof data.name === 'string' ? data.name : null }
  } catch {
    return null
  }
}

type Reader = (url: string) => Promise<Read>

export type Shot = { ok: true; mime: string; image: Uint8Array; title?: string } | { ok: false; error: string }
export type Screenshotter = (url: string, opts: { fullPage: boolean }) => Promise<Shot>

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/**
 * Screenshots from a c0mpute gateway (`POST <base>/v1/screenshot`), which
 * auctions `crawl.screenshot` to a worker with a headless Chromium. One retry:
 * a worker that fails its navigation (seen: net::ERR_NETWORK_CHANGED) is
 * usually followed by one that does not.
 */
export function gatewayScreenshotter(base: string, token: string, fetchImpl: typeof fetch = fetch, options: { attempts?: number; timeoutMs?: number } = {}): Screenshotter {
  const endpoint = `${base.replace(/\/+$/, '')}/v1/screenshot`
  const attempts = options.attempts ?? 2
  const timeoutMs = options.timeoutMs ?? 75_000
  return async (url, { fullPage }) => {
    let last = 'the screenshot worker did not answer'
    for (let attempt = 0; attempt < attempts; attempt++) {
      try {
        const res = await fetchImpl(endpoint, {
          method: 'POST',
          headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ url, format: 'jpeg', quality: 72, width: 1280, height: 800, full_page: fullPage, wait_ms: 800 }),
          signal: AbortSignal.timeout(timeoutMs),
        })
        const data = (await res.json().catch(() => ({}))) as { ok?: boolean; image_base64?: string; mime?: string; title?: string; error?: string }
        if (data.ok && typeof data.image_base64 === 'string') {
          return { ok: true, mime: data.mime ?? 'image/jpeg', image: Uint8Array.from(Buffer.from(data.image_base64, 'base64')), title: data.title }
        }
        last = typeof data.error === 'string' ? data.error : `the gateway answered ${res.status}`
      } catch (e) {
        last = (e as Error).message
      }
    }
    return { ok: false, error: last }
  }
}

const STATE_MESSAGE: Record<string, string> = {
  private: 'That address is not public, so it was not read.',
  blocked: 'The site turned the reader away (a bot check, a refusal, or a page with no text). Try the Screenshot or Live view.',
  down: 'The page could not be fetched: it timed out, failed, or is not an HTML or text page. Try the Screenshot or Live view.',
}

type View = 'reader' | 'shot' | 'live'
const VIEWS: Array<{ id: View; label: string }> = [
  { id: 'reader', label: 'Reader' },
  { id: 'shot', label: 'Screenshot' },
  { id: 'live', label: 'Live browser' },
]

const STYLE = `:root{color-scheme:light dark;--fg:#1d2418;--dim:#5d6652;--bg:#fbfcf8;--panel:#f0f3ea;--line:#dfe4d6;--acid:#3d7a00;--tab:#e6eadf}
@media (prefers-color-scheme:dark){:root{--fg:#edf2e4;--dim:#969d85;--bg:#0b0d08;--panel:#101208;--line:#23281a;--acid:#a6ff1a;--tab:#15180d}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:16px/1.6 system-ui,-apple-system,'Segoe UI',Roboto,sans-serif}
.chrome{position:sticky;top:0;z-index:5;background:var(--panel);border-bottom:1px solid var(--line)}
.tabs{display:flex;align-items:flex-end;gap:2px;padding:8px 8px 0;overflow-x:auto;scrollbar-width:thin}
.tab{display:flex;align-items:center;gap:6px;max-width:220px;min-width:120px;padding:6px 8px 6px 12px;border:1px solid var(--line);border-bottom:0;border-radius:10px 10px 0 0;background:var(--tab);color:var(--dim);font-size:.86rem;white-space:nowrap}
.tab a{color:inherit;text-decoration:none;overflow:hidden;text-overflow:ellipsis;flex:1}.tab.on{background:var(--bg);color:var(--fg)}
.tab button{all:unset;cursor:pointer;width:18px;height:18px;line-height:18px;text-align:center;border-radius:5px;color:var(--dim)}.tab button:hover{background:var(--line);color:var(--fg)}
.newtab{all:unset;cursor:pointer;padding:4px 10px 8px;font-size:1.2rem;color:var(--dim)}.newtab:hover{color:var(--fg)}
.bar{display:flex;gap:8px;align-items:center;padding:8px;background:var(--bg);border-top:1px solid var(--line)}
.bar .home{font-weight:700;color:var(--fg);text-decoration:none;white-space:nowrap}.bar .home b{color:var(--acid)}
.bar form{display:flex;gap:8px;flex:1}
input[type=text]{flex:1;min-width:0;padding:9px 12px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:inherit;font:inherit}
button.go{padding:9px 16px;border:0;border-radius:999px;background:var(--acid);color:#0a1400;font:inherit;font-weight:600;cursor:pointer}
.views{display:flex;gap:4px;padding:0 8px 8px;background:var(--bg)}
.views a{padding:4px 12px;border-radius:999px;color:var(--dim);text-decoration:none;font-size:.88rem;border:1px solid transparent}
.views a.on{color:var(--fg);border-color:var(--line);background:var(--panel)}
main{max-width:860px;margin:0 auto;padding:24px 18px 48px}
.lede{color:var(--dim);margin:0 0 16px}h1{font-size:1.5rem;margin:12px 0 4px}
article h2{font-size:1.25rem;margin:0 0 4px}
.src{color:var(--dim);font-size:.9rem;word-break:break-all;margin:0 0 16px}.src a{color:var(--acid)}
.note{margin-top:16px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;color:var(--dim)}
.shot{margin-top:8px;border:1px solid var(--line);border-radius:10px;overflow:hidden;background:var(--panel);min-height:200px}
.shot img{display:block;width:100%;height:auto}
.live{display:flex;flex-direction:column;gap:10px;align-items:flex-start}
a.btn{display:inline-block;padding:10px 18px;border-radius:999px;background:var(--acid);color:#0a1400;font-weight:600;text-decoration:none}
code{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.92em}.api{margin-top:36px;color:var(--dim);font-size:.92rem}
.acct{display:flex;align-items:center;gap:6px;white-space:nowrap;font-size:.86rem;color:var(--dim)}
.acct a{color:var(--acid);text-decoration:none;font-weight:600}.acct form{display:inline}.acct button{all:unset;cursor:pointer;color:var(--dim);text-decoration:underline}
.site-foot{max-width:860px;margin:0 auto;padding:12px 18px;color:var(--dim);font-size:.9rem;text-align:center}`

/**
 * The tab strip, kept in localStorage: each tab is an address, a title and the
 * view it was last on. The page the server rendered is the active tab; links
 * reload the page for another tab, so the server stays stateless.
 */
const TABS_SCRIPT = `(()=>{const K='webfetch.tabs',b=document.body,cur=b.dataset.url||'',title=b.dataset.title||'',view=b.dataset.view||'reader';
let t=[];try{t=JSON.parse(localStorage.getItem(K)||'[]')}catch{}if(!Array.isArray(t))t=[];
if(cur){const i=t.findIndex(x=>x&&x.url===cur);const e={url:cur,title:title||cur,view};if(i<0)t.push(e);else t[i]=Object.assign({},t[i],e)}
t=t.filter(x=>x&&typeof x.url==='string').slice(-12);try{localStorage.setItem(K,JSON.stringify(t))}catch{}
const strip=document.getElementById('tabs');if(!strip)return;
const href=x=>'/?url='+encodeURIComponent(x.url)+(x.view&&x.view!=='reader'?'&view='+x.view:'');
const draw=()=>{strip.textContent='';for(const x of t){const d=document.createElement('div');d.className='tab'+(x.url===cur?' on':'');
const a=document.createElement('a');a.href=href(x);a.title=x.url;a.textContent=x.title||x.url;d.append(a);
const c=document.createElement('button');c.type='button';c.setAttribute('aria-label','Close tab');c.textContent='\\u00d7';
c.onclick=()=>{const i=t.indexOf(x);t.splice(i,1);try{localStorage.setItem(K,JSON.stringify(t))}catch{}
if(x.url===cur){const n=t[i]||t[i-1];location.href=n?href(n):'/'}else draw()};d.append(c);strip.append(d)}
const n=document.createElement('a');n.className='newtab';n.href='/?new=1';n.textContent='+';n.setAttribute('aria-label','New tab');strip.append(n)};
draw();const s=strip.querySelector('.on');if(s)s.scrollIntoView({inline:'nearest',block:'nearest'})})()`

function page(opts: { body: string; title?: string; url?: string; tabTitle?: string; view?: View; account?: string }): string {
  const { url = '', view = 'reader' } = opts
  const viewLinks = url
    ? `<nav class="views" aria-label="View">${VIEWS.map(
        (v) => `<a href="/?url=${encodeURIComponent(url)}${v.id === 'reader' ? '' : `&view=${v.id}`}"${v.id === view ? ' class="on" aria-current="page"' : ''}>${v.label}</a>`,
      ).join('')}</nav>`
    : ''
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(opts.title ?? 'web.fetch')}</title><meta name="description" content="A tabbed browser for public web pages: read them as text, see them rendered by a real browser on the c0mpute network, or drive one live.">
<link rel="stylesheet" href="${ringFooterCssUrl()}"><style>${STYLE}</style></head>
<body data-url="${esc(url)}" data-title="${esc(opts.tabTitle ?? '')}" data-view="${view}">
<header class="chrome"><div class="tabs" id="tabs" role="tablist" aria-label="Open pages"></div>
<div class="bar"><a class="home" href="/?new=1">web<b>.</b>fetch</a>${form(url)}${opts.account ?? ''}</div>${viewLinks}</header>
<main>${opts.body}</main>
<p class="site-foot">web.fetch reads public pages only and keeps nothing it reads. Screenshots and live sessions run on the <a href="https://c0mpute.com/">c0mpute</a> network.</p>
${ringFooter()}
${footerSnippet({ name: WEB_FETCH_HOST, moshpit: false })}
<script>${TABS_SCRIPT}</script>
</body></html>`
}

function form(value = ''): string {
  return `<form method="get" action="/" role="search"><input type="text" name="url" inputmode="url" autocomplete="off" spellcheck="false" placeholder="Type an address, e.g. example.com" aria-label="Page address" value="${esc(value)}" required${value ? '' : ' autofocus'}><button class="go" type="submit">Go</button></form>`
}

const API = `<p class="api">For scripts and agents: <code>GET https://${WEB_FETCH_HOST}/?url=&lt;page&gt;&amp;format=json</code> returns <code>{url, title, text, state}</code>; <code>format=text</code> returns the text alone; <code>GET /shot?url=&lt;page&gt;</code> returns a JPEG rendered by a c0mpute worker (<code>&amp;full=1</code> for the whole page). Signed in (CoinPay, OAuth 2.1), you get higher limits: send <code>Authorization: Bearer &lt;token&gt;</code> from <code>pit login</code>.</p>
<p class="api">From the terminal: <code>curl -fsSL https://pit.world/install.sh | sh</code>, then <code>pit login</code>, <code>pit fetch example.com</code>, <code>pit shot example.com -o page.jpg</code>, <code>pit live example.com</code>.</p>`

const HOME = `<h1>A browser for any public page</h1><p class="lede">Open pages in tabs. Read them as clean text, see them exactly as a real browser renders them (a headless Chromium on the c0mpute network), or drive a live TronBrowser.</p>${API}`

/** One paragraph per line: readable text keeps each heading, row and item on its own line. */
function paragraphs(text: string): string {
  return text
    .split(/\n+|(?<=[.!?])\s{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${esc(p)}</p>`)
    .join('\n')
}

/** Recent screenshots by URL, so switching tabs back and forth does not take a new one every time. */
class ShotCache {
  private items = new Map<string, { shot: Extract<Shot, { ok: true }>; at: number }>()
  constructor(private max = 40, private ttlMs = 10 * 60_000) {}
  get(key: string) {
    const hit = this.items.get(key)
    if (!hit || Date.now() - hit.at > this.ttlMs) return null
    this.items.delete(key)
    this.items.set(key, hit)
    return hit.shot
  }
  set(key: string, shot: Extract<Shot, { ok: true }>) {
    this.items.set(key, { shot, at: Date.now() })
    while (this.items.size > this.max) this.items.delete(this.items.keys().next().value!)
  }
}

export type WebFetchOptions = {
  read?: Reader
  limiter?: RateLimiter
  screenshot?: Screenshotter | null
  shotLimiter?: RateLimiter
  /** PIT_BRIDGE_KEY: signs this host's CoinPay sign-in through pit.world's bridge, and its session cookie. */
  bridgeKey?: string | null
  bridge?: BridgeClient
  /** A `pw_` token from `pit login` to its account (in-process: Accounts.tokenAccount). */
  resolveBearer?: (token: string) => Identity | null | Promise<Identity | null>
  now?: () => number
}

export function createWebFetch(options: WebFetchOptions = {}) {
  const read: Reader = options.read ?? ((url) => fetchRead(url))
  // Each read is an outbound fetch from pit.world: bound what one visitor can make it do.
  const limiter = options.limiter ?? new RateLimiter(20, 10)
  // Screenshots spend a worker's Chromium for a few seconds each: tighter.
  const shotLimiter = options.shotLimiter ?? new RateLimiter(8, 4)
  const screenshot = options.screenshot ?? null
  // Signed in, limits are per account and larger; anonymous, per address.
  const accountReads = new RateLimiter(120, 60)
  const accountShots = new RateLimiter(40, 20)
  const now = options.now ?? (() => Date.now())
  const clientSecret = options.bridgeKey?.trim() ? bridgeSecret(options.bridgeKey.trim(), WEB_FETCH_HOST) : ''
  const bridge =
    options.bridge ??
    (clientSecret
      ? createBridgeClient({
          authorizeUrl: `${PIT_ORIGIN}/bridge/authorize`,
          tokenUrl: `${PIT_ORIGIN}/bridge/token`,
          clientId: WEB_FETCH_HOST,
          clientSecret,
          redirectUri: `https://${WEB_FETCH_HOST}/auth/bridge/callback`,
        })
      : null)

  const whoIs = async (request: Request): Promise<Identity | null> => {
    const bearer = request.headers.get('authorization')?.match(/^Bearer\s+(pw_[A-Za-z0-9_-]{20,})$/i)?.[1]
    if (bearer) return options.resolveBearer ? await options.resolveBearer(bearer) : null
    return clientSecret ? readSession(parseCookies(request.headers.get('cookie'))[SESSION_COOKIE], clientSecret, now()) : null
  }
  const take = (who: Identity | null, ip: string, kind: 'read' | 'shot') =>
    who ? (kind === 'read' ? accountReads : accountShots).take(`acct:${who.sub}`) : (kind === 'read' ? limiter : shotLimiter).take(ip)
  const accountControl = (who: Identity | null, back: string): string =>
    who
      ? `<div class="acct"><span title="${esc(who.sub)}">${esc(who.name || 'Signed in')}</span><form method="post" action="/signout"><button type="submit">Sign out</button></form></div>`
      : bridge
        ? `<div class="acct"><a href="/signin?next=${encodeURIComponent(back)}">Sign in with CoinPay</a></div>`
        : ''
  const sameOrigin = (request: Request) => {
    const origin = request.headers.get('origin')
    try {
      return !!origin && new URL(origin).origin === `https://${WEB_FETCH_HOST}`
    } catch {
      return false
    }
  }
  const safeNext = (raw: string | undefined) => (raw && /^\/(?![/\\])/.test(raw) && raw.length < 2100 ? raw : '/')
  const shots = new ShotCache()
  const inflight = new Map<string, Promise<Shot>>()
  const app = new Hono<{ Bindings: { ip?: string } }>()

  app.get('/health', (c) => c.json({ ok: true, site: WEB_FETCH_HOST, screenshots: !!screenshot }))
  app.get('/robots.txt', (c) => c.text('User-agent: *\nDisallow: /?\nDisallow: /shot\nAllow: /$\n'))
  // The footer stylesheet the page links (relative): pit.world's own host serves it, but this
  // host is its own app, so without this route the footer rendered unstyled (2026-12-02).
  app.get('/pfs-footer.css', (c) =>
    c.body(ringFooterCss(), 200, { 'content-type': 'text/css; charset=utf-8', 'cache-control': 'public, max-age=3600' }),
  )
  // Its launch-directory icons and badges, fetched by us so a visitor's address never reaches those hosts.
  app.get('/pfs-icon/:id', (c) => footerIconResponse(c.req.param('id')))

  // CoinPay sign-in (OAuth 2.1 + PKCE at pit.world, relayed to this host by the bridge).
  app.get('/signin', async (c) => {
    if (!bridge) return c.json({ error: 'sign-in is not configured here' }, 503)
    const started = await bridge.begin({ returnTo: safeNext(c.req.query('next')), prompt: 'login' })
    c.header('set-cookie', `${BRIDGE_COOKIE}=${encodeURIComponent(started.cookie)}; Path=/; Max-Age=${started.maxAge}; HttpOnly; Secure; SameSite=Lax`)
    c.header('cache-control', 'no-store')
    return c.redirect(started.url, 302)
  })

  app.get('/auth/bridge/callback', async (c) => {
    if (!bridge || !clientSecret) return c.redirect('/?signin=unavailable', 302)
    const result = await bridge.complete(c.req.url, parseCookies(c.req.header('cookie'))[BRIDGE_COOKIE])
    c.header('set-cookie', `${BRIDGE_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`)
    c.header('cache-control', 'no-store')
    if (!result.ok) return c.redirect(`/?signin=${encodeURIComponent(result.error)}`, 302)
    const cookie = sessionValue({ sub: result.user.sub, name: result.user.name ?? null }, clientSecret, now())
    c.header('set-cookie', `${SESSION_COOKIE}=${encodeURIComponent(cookie)}; Path=/; Max-Age=${SESSION_TTL}; HttpOnly; Secure; SameSite=Lax`, { append: true })
    return c.redirect(safeNext(result.returnTo), 302)
  })

  app.post('/signout', (c) => {
    if (!sameOrigin(c.req.raw)) return c.text('Forbidden', 403)
    c.header('set-cookie', `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`)
    return c.redirect('/', 303)
  })

  app.get('/whoami', async (c) => {
    const who = await whoIs(c.req.raw)
    c.header('cache-control', 'no-store')
    return c.json({ signed_in: !!who, sub: who?.sub ?? null, name: who?.name ?? null, limits: who ? 'account' : 'anonymous' })
  })

  app.get('/shot', async (c) => {
    const target = normalizeTarget(c.req.query('url'))
    if (!target) return c.json({ error: 'not a web address' }, 400)
    if (!screenshot) return c.json({ error: 'screenshots are not configured here' }, 503)
    const fullPage = c.req.query('full') === '1'
    const key = `${fullPage ? 'full' : 'view'} ${target}`
    let shot: Shot | null = shots.get(key)
    if (!shot) {
      let pending = inflight.get(key)
      if (!pending) {
        if (!take(await whoIs(c.req.raw), c.env?.ip ?? '', 'shot')) {
          c.header('retry-after', '60')
          return c.json({ error: 'too many screenshots, try again in a minute' }, 429)
        }
        pending = screenshot(target, { fullPage }).catch((e): Shot => ({ ok: false, error: (e as Error).message }))
        inflight.set(key, pending)
        pending.finally(() => inflight.delete(key)).catch(() => {})
      }
      shot = await pending
      if (shot.ok) shots.set(key, shot)
    }
    if (!shot.ok) return c.json({ error: shot.error }, 502)
    return c.body(shot.image as unknown as ArrayBuffer, 200, { 'content-type': shot.mime, 'cache-control': 'public, max-age=600' })
  })

  app.get('/', async (c) => {
    const raw = c.req.query('url')
    const format = (c.req.query('format') ?? '').toLowerCase()
    const wantsJson = format === 'json' || (!format && /application\/json/.test(c.req.header('accept') ?? ''))
    const view: View = c.req.query('view') === 'shot' ? 'shot' : c.req.query('view') === 'live' ? 'live' : 'reader'
    const who = await whoIs(c.req.raw)
    const here = new URL(c.req.url)
    const account = accountControl(who, `${here.pathname}${here.search}`)
    if (raw === undefined) {
      if (wantsJson) return c.json({ error: 'pass ?url=<page>' }, 400)
      return c.html(page({ account, body: HOME }))
    }
    const target = normalizeTarget(raw)
    if (!target) {
      if (wantsJson || format === 'text') return c.json({ error: 'not a web address' }, 400)
      return c.html(page({ account, body: `<p class="note">That is not a web address.</p>${HOME}` }), 400)
    }
    const host = new URL(target).hostname
    c.header('cache-control', 'no-store')

    // The two views that need no server-side read.
    if (!wantsJson && format !== 'text' && view === 'shot') {
      const body = screenshot
        ? `<p class="src"><a href="${esc(target)}" rel="noopener noreferrer nofollow">${esc(target)}</a> · rendered by a headless Chromium on a c0mpute worker · <a href="/shot?url=${encodeURIComponent(target)}&amp;full=1">whole page</a></p>
<div class="shot"><img src="/shot?url=${encodeURIComponent(target)}" alt="Screenshot of ${esc(target)}" onerror="this.replaceWith(Object.assign(document.createElement('p'),{className:'note',textContent:'The screenshot could not be taken. Try again, or use the Live browser.'}))"></div>`
        : `<p class="note">Screenshots are not available on this server right now. Try the Reader or the Live browser.</p>`
      return c.html(page({ account, body, title: `${host} · screenshot · web.fetch`, url: target, tabTitle: host, view }))
    }
    if (!wantsJson && format !== 'text' && view === 'live') {
      const body = `<div class="live"><h1>Drive ${esc(host)} in a real browser</h1>
<p class="lede">A live TronBrowser runs on a c0mpute node and streams to this tab: click, type, scroll, open more tabs, and share a watch-only link. It costs $0.30 an hour from your c0mpute balance, charged in 5-minute blocks only while it runs, and stops at the time you choose.</p>
<a class="btn" href="${esc(liveBrowserUrl(target))}" target="_blank" rel="noopener">Open ${esc(host)} live on c0mpute</a>
<p class="src">You will be asked to sign in to c0mpute and confirm before anything starts.</p></div>`
      return c.html(page({ account, body, title: `${host} · live · web.fetch`, url: target, tabTitle: host, view }))
    }

    if (!take(who, c.env?.ip ?? '', 'read')) {
      c.header('retry-after', '60')
      if (wantsJson || format === 'text') return c.json({ error: 'too many reads, try again in a minute' }, 429)
      return c.html(page({ account, body: `<p class="note">Too many reads from your address. Try again in a minute.</p>`, url: target, tabTitle: host }), 429)
    }

    const result = await read(target).catch((): Read => ({ text: '', state: 'down' }))
    // The whole page with its structure (readableText) beats the <p>-only article, which
    // dropped everything a data page holds in divs, lists and tables (2026-12-02, an
    // advis0r stock report came back as 14 lines of its ~320).
    const text = (result.readable && result.readable.length > 200 ? result.readable : result.article && result.article.length > 200 ? result.article : result.text) ?? ''
    const ok = result.state === 'ok' && text.length > 0
    const status = ok ? 200 : result.state === 'private' ? 400 : 502

    if (wantsJson) {
      return c.json({ url: target, title: result.title ?? '', text: ok ? text : '', state: result.state, ...(ok ? {} : { error: STATE_MESSAGE[result.state] ?? 'not read' }) }, status)
    }
    if (format === 'text') return c.text(ok ? text : `error: ${STATE_MESSAGE[result.state] ?? 'not read'}`, status)

    const title = result.title || host
    const body = ok
      ? `<article><h2>${esc(title)}</h2><p class="src"><a href="${esc(target)}" rel="noopener noreferrer nofollow">${esc(target)}</a></p>${paragraphs(text)}</article>`
      : `<p class="note">${esc(STATE_MESSAGE[result.state] ?? 'The page could not be read.')}</p>`
    return c.html(page({ account, body, title: ok ? `${title} · web.fetch` : 'web.fetch', url: target, tabTitle: ok ? title : host, view }), status)
  })

  return app
}
