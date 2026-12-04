/**
 * pit.world result tools for any page: vote, Summarize, Listen and Share under a search result.
 *
 *   <li data-pit-result data-url="https://example.com/page" data-title="Example" data-host="example.com"
 *       data-q="the search words" data-tab="videos" data-share="https://pit.world/share?...">...</li>
 *   <script type="module" src="https://pit.world/widgets.js"></script>
 *
 * Anonymous by default: a vote or a summary is tied to a salted hash of the device fingerprint, exactly as on
 * pit.world (pit.world/privacy#votes). Signing in is optional and raises the free limits: on a pit.world site
 * (https://<name>.pit.world) the "Sign in" link runs OAuth 2.1 with PKCE against pit.world, which signs people
 * in with CoinPay; the token stays in this page's localStorage and can be revoked on pit.world/account.
 * From a terminal the same account is `pit login`.
 */
const BASE = new URL(import.meta.url).origin
const TOKEN = 'pit-token'
const PKCE = 'pit-pkce'
const MINE = 'pit-votes'
const CLIENT = 'pit-sites'

const store = {
  get(k) { try { return localStorage.getItem(k) } catch { return null } },
  set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v) } catch {} },
}
const json = (k) => { try { return JSON.parse(store.get(k) || '{}') } catch { return {} } }

let fpModule = null
const fp = () => (fpModule ??= import(`${BASE}/fp.js`))
const headers = async () => {
  const h = { 'content-type': 'application/json' }
  const token = store.get(TOKEN)
  if (token) h.authorization = `Bearer ${token}`
  try {
    const m = await fp()
    h['x-fingerprint'] = m.encodePayload(await m.getFingerprint({ challengeUrl: `${BASE}/api/fp/challenge` }))
  } catch {}
  return h
}

// ---- optional sign-in: OAuth 2.1 code + PKCE (S256), public client --------------------------------
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const here = () => `${location.origin}${location.pathname}`
export const canSignIn = () => location.protocol === 'https:' && (location.hostname === 'pit.world' || location.hostname.endsWith('.pit.world'))
export const signedIn = () => Boolean(store.get(TOKEN))

export async function signIn() {
  const verifier = b64(crypto.getRandomValues(new Uint8Array(32)))
  const state = b64(crypto.getRandomValues(new Uint8Array(16)))
  const challenge = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  store.set(PKCE, JSON.stringify({ verifier, state, redirect: here() }))
  const p = new URLSearchParams({ client_id: CLIENT, redirect_uri: here(), response_type: 'code', state, code_challenge: challenge, code_challenge_method: 'S256' })
  location.assign(`${BASE}/oauth/authorize?${p}`)
}

export function signOut() {
  const token = store.get(TOKEN)
  store.set(TOKEN, null)
  if (token) fetch(`${BASE}/api/v1/oauth/revoke`, { method: 'POST', headers: { authorization: `Bearer ${token}` } }).catch(() => {})
}

/** Back from pit.world with ?code=&state=: swap the code for a token, then clean the address bar. */
async function finishSignIn() {
  const q = new URLSearchParams(location.search)
  const code = q.get('code')
  const pending = json(PKCE)
  if (!code || !pending.verifier || q.get('state') !== pending.state) return
  store.set(PKCE, null)
  q.delete('code')
  q.delete('state')
  history.replaceState(null, '', `${location.pathname}${q.size ? `?${q}` : ''}${location.hash}`)
  try {
    const res = await fetch(`${BASE}/api/v1/oauth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ grant_type: 'authorization_code', client_id: CLIENT, code, redirect_uri: pending.redirect, code_verifier: pending.verifier }),
    })
    const body = await res.json().catch(() => ({}))
    if (res.ok && body.access_token) store.set(TOKEN, body.access_token)
  } catch {}
}

// ---- the row under each result -------------------------------------------------------------------------
const CSS = `
.pit-tools{display:flex;flex-wrap:wrap;align-items:center;gap:.4rem;margin-top:.5rem;font-size:.8125rem;line-height:1}
.pit-tools [hidden]{display:none!important}
.pit-tools.pit-tools button,.pit-tools.pit-tools a.pit-btn{all:unset;box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:.8125rem;line-height:1;height:1.75rem;padding:0 .7rem;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:999px;color:inherit;cursor:pointer;white-space:nowrap;transition:border-color .12s,background-color .12s}
.pit-tools.pit-tools button:hover,.pit-tools.pit-tools a.pit-btn:hover{border-color:currentColor;background:color-mix(in srgb,currentColor 8%,transparent)}
.pit-tools.pit-tools button:focus-visible,.pit-tools.pit-tools a.pit-btn:focus-visible{outline:2px solid currentColor;outline-offset:2px}
.pit-tools.pit-tools button:disabled{opacity:.55;cursor:progress}
.pit-vote{display:inline-flex;align-items:center;height:1.75rem;border:1px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:999px;overflow:hidden}
.pit-tools.pit-tools .pit-vote button{border:0;border-radius:0;height:100%;padding:0 .55rem;font-size:.625rem}
.pit-vote output{min-width:1.1em;padding:0 .1rem;text-align:center;font-weight:600;font-variant-numeric:tabular-nums}
.pit-vote output:empty{min-width:0;padding:0;width:1px;height:60%;background:color-mix(in srgb,currentColor 28%,transparent)}
.pit-tools.pit-tools .pit-up[aria-pressed="true"]{color:#ff6a00;background:color-mix(in srgb,#ff6a00 16%,transparent)}
.pit-tools.pit-tools .pit-down[aria-pressed="true"]{color:#6d7dff;background:color-mix(in srgb,#6d7dff 16%,transparent)}
.pit-out{flex-basis:100%;margin:.35rem 0 0;font-size:.875rem;line-height:1.5}
.pit-out[data-kind="wait"],.pit-out[data-kind="err"]{opacity:.8}
.pit-out audio{display:block;width:100%;max-width:28rem;margin-top:.35rem}
.pit-tools.pit-tools .pit-out button{height:auto;padding:0;border:0;text-decoration:underline}
.pit-account{font-size:.8125rem;opacity:.85;margin:.75rem 0}
.pit-account button{all:unset;font:inherit;color:inherit;text-decoration:underline;cursor:pointer}`

const el = (tag, attrs = {}, ...kids) => {
  const n = document.createElement(tag)
  for (const [k, v] of Object.entries(attrs)) {
    if (v == null || v === false) continue
    if (k === 'text') n.textContent = v
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v)
    else n.setAttribute(k, v === true ? '' : v)
  }
  n.append(...kids.filter(Boolean))
  return n
}
const abs = (u) => new URL(u, BASE).toString()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** pit.world only works on pages it returned lately. Asking the search again makes it know this one. */
async function refresh(d) {
  if (!d.q) return false
  try {
    const res = await fetch(`${BASE}/api/search?q=${encodeURIComponent(d.q)}&n=20${d.tab && d.tab !== 'web' ? `&t=${encodeURIComponent(d.tab)}` : ''}`)
    return res.ok
  } catch {
    return false
  }
}

function say(out, text, kind = '') {
  out.hidden = false
  out.dataset.kind = kind
  out.textContent = text
}

function offer(out, body) {
  if (!signedIn() && canSignIn()) out.append(' ', el('button', { type: 'button', class: 'pit-link', text: 'Sign in for more', onclick: signIn }))
  else if (body.pass) out.append(' ', el('a', { href: abs(body.pass), rel: 'noopener', text: 'Get the pass' }))
}

/** POST, then poll the GET until it is done; `again` re-searches once when pit.world has forgotten the page. */
async function job(path, d, out, onDraft) {
  const post = async () => fetch(`${BASE}${path}`, { method: 'POST', headers: await headers(), body: JSON.stringify({ url: d.url }) })
  let res = await post()
  let body = await res.json().catch(() => ({}))
  if (res.status === 404 && body.status === 'refused' && (await refresh(d))) {
    res = await post()
    body = await res.json().catch(() => ({}))
  }
  const started = Date.now()
  if (body.draft) onDraft?.(body.draft)
  while ((res.ok || res.status === 202) && body.status === 'pending' && Date.now() - started < 150_000) {
    await sleep(3000)
    res = await fetch(`${BASE}${path}?url=${encodeURIComponent(d.url)}`)
    body = await res.json().catch(() => ({}))
    if (body.draft) onDraft?.(body.draft)
  }
  return { res, body }
}

function summarizeButton(d, out) {
  const button = el('button', { type: 'button', text: 'Summarize' })
  button.addEventListener('click', async () => {
    button.disabled = true
    say(out, 'Summarizing…', 'wait')
    let drafted = false
    try {
      const { res, body } = await job('/api/summarize', d, out, (draft) => { drafted = true; say(out, draft) })
      if (body.status === 'done') {
        say(out, body.summary)
        button.hidden = true
        return
      }
      if (drafted) return void (button.hidden = true)
      say(out, body.error || 'That took too long. Try again.', 'err')
      if (res.status === 429 || res.status === 402) offer(out, body)
    } catch {
      if (!drafted) say(out, 'Could not reach pit.world. Try again.', 'err')
    }
    button.disabled = false
    button.textContent = 'Try again'
  })
  return button
}

function listenButton(d, out) {
  const button = el('button', { type: 'button', text: 'Listen' })
  button.addEventListener('click', async () => {
    button.disabled = true
    say(out, 'Reading it aloud on c0mpute… about half a minute.', 'wait')
    try {
      const { res, body } = await job('/api/listen', d, out)
      if (body.status === 'done' && body.src) {
        say(out, `Read aloud by c0mpute · ${d.host || ''}`)
        const audio = el('audio', { controls: true, src: abs(body.src), preload: 'none' })
        out.append(audio)
        audio.play().catch(() => {})
        button.disabled = false
        button.textContent = 'Listen again'
        return
      }
      say(out, body.error || 'Listen unavailable. Try again.', 'err')
      if (res.status === 429 || res.status === 402) offer(out, body)
    } catch {
      say(out, 'Listen unavailable. Try again.', 'err')
    }
    button.disabled = false
    button.textContent = 'Try again'
  })
  return button
}

const itemOf = (url) => `result:${url.replace(/^https?:\/\//i, '')}`
const paint = (box, value, tally) => {
  box.querySelector('.pit-up').setAttribute('aria-pressed', String(value === 1))
  box.querySelector('.pit-down').setAttribute('aria-pressed', String(value === -1))
  if (tally) {
    const out = box.querySelector('output')
    out.textContent = tally.up || tally.down ? String(tally.up - tally.down) : ''
    out.title = `${tally.up} up, ${tally.down} down`
  }
}

function voteBox(d, out) {
  const key = `${itemOf(d.url)}|${d.q || ''}`
  const box = el('span', { class: 'pit-vote', 'data-pit-item': itemOf(d.url) })
  const cast = async (value) => {
    if (box.dataset.busy) return
    box.dataset.busy = '1'
    try {
      const { getFingerprint } = await fp()
      const send = async (fresh) =>
        fetch(`${BASE}/api/vote`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', ...(store.get(TOKEN) ? { authorization: `Bearer ${store.get(TOKEN)}` } : {}) },
          body: JSON.stringify({ kind: 'result', target: d.url, value, toggle: true, q: d.q || '', fp: await getFingerprint({ fresh, challengeUrl: `${BASE}/api/fp/challenge` }) }),
        })
      let res = await send(false)
      let body = await res.json().catch(() => ({}))
      if (res.status === 400 && body.error === 'stale') {
        res = await send(true)
        body = await res.json().catch(() => ({}))
      }
      if (res.ok && body.ok) {
        paint(box, body.value, body)
        const all = json(MINE)
        if (body.value) all[key] = body.value
        else delete all[key]
        store.set(MINE, JSON.stringify(all))
        out.hidden = true
      } else say(out, body.error === 'limited' ? 'Too many votes; wait a bit.' : body.error === 'bot' ? 'Not counted: looked automated.' : 'Not counted; reload and try again.', 'err')
    } catch {
      say(out, 'Vote failed; try again.', 'err')
    } finally {
      delete box.dataset.busy
    }
  }
  const label = d.title || d.url
  box.append(
    el('button', { type: 'button', class: 'pit-up', 'aria-pressed': 'false', 'aria-label': `Vote up ${label}`, title: 'Useful: vote up', onclick: () => cast(1) }, el('span', { text: '▲' })),
    el('output'),
    el('button', { type: 'button', class: 'pit-down', 'aria-pressed': 'false', 'aria-label': `Vote down ${label}`, title: 'Not useful: vote down', onclick: () => cast(-1) }, el('span', { text: '▼' })),
  )
  const mine = json(MINE)[key]
  if (mine) paint(box, mine)
  return box
}

async function loadTallies(rows) {
  const byQuery = new Map()
  for (const { d, box } of rows) {
    const list = byQuery.get(d.q || '') ?? []
    list.push({ d, box })
    byQuery.set(d.q || '', list)
  }
  for (const [q, list] of byQuery) {
    for (let i = 0; i < list.length; i += 100) {
      const part = list.slice(i, i + 100)
      const p = new URLSearchParams()
      if (q) p.set('q', q)
      for (const { d } of part) p.append('item', itemOf(d.url))
      try {
        const body = await (await fetch(`${BASE}/api/votes?${p}`)).json()
        const tallies = new Map((body.items || []).map((t) => [t.item, t]))
        for (const { d, box } of part) {
          const t = tallies.get(itemOf(d.url))
          if (t) paint(box, json(MINE)[`${itemOf(d.url)}|${d.q || ''}`] ?? 0, t)
        }
      } catch {}
    }
  }
}

/** Add the tools to every [data-pit-result] under `root` that does not have them yet. */
export function mount(root = document) {
  if (!document.getElementById('pit-tools-css')) document.head.append(el('style', { id: 'pit-tools-css', text: CSS }))
  const rows = []
  for (const node of root.querySelectorAll('[data-pit-result]:not([data-pit-ready])')) {
    const d = { url: node.dataset.url, title: node.dataset.title || '', host: node.dataset.host || '', q: node.dataset.q || '', tab: node.dataset.tab || '', share: node.dataset.share || '' }
    if (!/^https?:\/\//i.test(d.url || '')) continue
    node.dataset.pitReady = '1'
    const out = el('p', { class: 'pit-out', role: 'status', hidden: true })
    const box = voteBox(d, out)
    const want = (node.dataset.tools || 'vote summarize listen share').split(/\s+/)
    const row = el(
      'div',
      { class: 'pit-tools' },
      want.includes('vote') && box,
      want.includes('summarize') && summarizeButton(d, out),
      want.includes('listen') && listenButton(d, out),
      want.includes('share') && d.share && el('a', { class: 'pit-btn', href: d.share, rel: 'nofollow noopener', title: 'A page for this result: share it, vote on it', text: 'Share' }),
      out,
    )
    ;(node.querySelector('[data-pit-tools]') ?? node).append(row)
    if (want.includes('vote')) rows.push({ d, box })
  }
  if (rows.length) loadTallies(rows)
  for (const slot of root.querySelectorAll('[data-pit-account]:not([data-pit-ready])')) {
    slot.dataset.pitReady = '1'
    slot.classList.add('pit-account')
    if (signedIn()) slot.append('Signed in to pit.world. ', el('button', { type: 'button', text: 'Sign out', onclick: () => { signOut(); location.reload() } }))
    else if (canSignIn()) slot.append('Voting, summaries and listening work without an account. ', el('button', { type: 'button', text: 'Sign in with CoinPay', onclick: signIn }), ' for higher limits and a vote history.')
    else slot.append('Voting, summaries and listening work without an account.')
  }
}

if (typeof document !== 'undefined') {
  const go = async () => {
    await finishSignIn()
    mount()
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go)
  else go()
}
