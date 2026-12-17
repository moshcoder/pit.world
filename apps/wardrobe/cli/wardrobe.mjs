#!/usr/bin/env node
// wardrobe: build and share wardrobes from the terminal. Every command is a tool the server
// describes at /api/v1/tools, so the CLI never falls behind the app.
import {readFile, writeFile, mkdir, chmod} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join, dirname} from 'node:path'
import {createInterface} from 'node:readline'

const VERSION = '0.4.0'
const file = process.env.WARDROBE_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'wardrobe', 'config.json')
const saved = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}))
const base = (process.env.WARDROBE_URL || saved.url || 'https://wardrobe.pit.world').replace(/\/$/, '')
const key = process.env.WARDROBE_KEY || saved.key || ''
const [cmd, ...rest] = process.argv.slice(2)
const die = (msg, code = 1) => { console.error(msg); process.exit(code) }
if (!/^https:\/\/|^http:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/.test(base)) die('The service URL must be https:// (or http://localhost for development).')

async function http(path, body, withKey = true) {
  let r
  try { r = await fetch(base + path, {method: body === undefined ? 'GET' : 'POST', signal: AbortSignal.timeout(30000), headers: {'content-type': 'application/json', ...(withKey && key ? {authorization: 'Bearer ' + key} : {})}, body: body === undefined ? undefined : JSON.stringify(body)}) }
  catch { die(`Could not reach ${base}. Check your connection and try again.`) }
  const out = await r.json().catch(() => ({}))
  if (!r.ok) die(out.error || `${base} answered HTTP ${r.status}.`, r.status === 401 ? 2 : 1)
  return out
}
const call = async (name, args = {}) => (await http('/api/v1/tools/' + name, args)).result
async function save(values) {
  await mkdir(dirname(file), {recursive: true, mode: 0o700})
  await writeFile(file, JSON.stringify({...saved, ...values}, null, 2) + '\n', {mode: 0o600}); await chmod(file, 0o600)
}
function flags(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (!a.startsWith('--')) die(`Unexpected "${a}". Flags look like --name value.`)
    const [k, inline] = a.slice(2).split(/=(.*)/s)
    out[k.replace(/-/g, '_')] = inline !== undefined ? inline : argv[i + 1] === undefined || argv[i + 1].startsWith('--') ? true : argv[++i]
  }
  return out
}
const short = v => v == null ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v)
function print(v) {
  if (Array.isArray(v) && v.length && typeof v[0] === 'object') {
    const cols = [...new Set(v.flatMap(Object.keys))].filter(c => v.some(r => r[c] != null && r[c] !== '') && !['created_at', 'updated_at', 'description', 'note', 'image', 'covers', 'buy_url', 'embed', 'id'].includes(c) )
    // Links are printed whole: a cut link cannot be opened or pasted.
    const cell = (r, c) => { const s = short(r[c]); return s.length > 40 && !/^https?:\/\//.test(s) ? s.slice(0, 39) + '…' : s }
    const width = cols.map(c => Math.max(c.length, ...v.map(r => cell(r, c).length)))
    console.log(cols.map((c, i) => c.toUpperCase().padEnd(width[i])).join('  '))
    for (const r of v) console.log(cols.map((c, i) => cell(r, c).padEnd(width[i])).join('  '))
  } else if (Array.isArray(v)) console.log(v.length ? v.join('\n') : '(none)')
  else if (v && typeof v === 'object') {
    const nested = Object.entries(v).filter(([, x]) => Array.isArray(x) && x.length && typeof x[0] === 'object')
    const w = Math.max(...Object.keys(v).map(k => k.length))
    for (const [k, x] of Object.entries(v)) if (x != null && !nested.some(([n]) => n === k)) console.log(k.padEnd(w) + '  ' + short(x))
    for (const [k, x] of nested) { console.log('\n' + k + ':'); print(x) }
  } else console.log(short(v))
}

const HELP = `wardrobe ${VERSION}: build and share wardrobes from the terminal (${base})

First time:
  wardrobe login                       sign in with CoinPay (shows a code to approve in your browser)
  wardrobe setup --key wd_…            use an older closet's key instead
Every day:
  wardrobe my-closet                   your wardrobes, views and buy clicks
  wardrobe create-wardrobe --title "Fall capsule"
  wardrobe find-clothes --q "black ankle boots"        search links for Amazon, Walmart, Target, eBay (no key needed)
  wardrobe add-item --wardrobe SLUG --url https://www.amazon.com/dp/B0EXAMPLE1 --title "Wool coat" --price 89
  wardrobe show-wardrobe --wardrobe SLUG
  wardrobe share-kit --wardrobe SLUG   the link, share links and embed code
  wardrobe explore                     public wardrobes (no key needed)
  wardrobe tui                         live dashboard
More:
  wardrobe tools                       every command, with what it takes
  wardrobe <command> --help            the flags of one command
  wardrobe key                         print the saved token or key
  wardrobe logout                      sign out and forget the saved token
  wardrobe mcp                         MCP server on stdio, for AI agents
Add --json to any command for raw JSON. Config: ${file}`

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') console.log(HELP)
else if (cmd === '--version' || cmd === '-v') console.log(VERSION)
else if (cmd === 'key') key ? console.log(key) : die('Not signed in yet. Run: wardrobe login')
else if (cmd === 'login') {
  // The device flow: this prints a code, you approve it at CoinPay in any browser, and the CLI gets a token for your closet.
  const f = flags(rest)
  const start = await http('/api/v1/cli/login', {}, false)
  console.log(`Open ${start.verification_uri}\nand enter the code:  ${start.user_code}\n\nWaiting for you to approve…`)
  let wait = (start.interval || 5) * 1000, out = null
  for (const until = Date.now() + (start.expires_in || 600) * 1000; Date.now() < until && !out;) {
    await new Promise(ok => setTimeout(ok, wait))
    const r = await fetch(base + '/api/v1/cli/token', {method: 'POST', signal: AbortSignal.timeout(30000), headers: {'content-type': 'application/json'}, body: JSON.stringify({ticket: start.ticket})}).catch(() => null)
    if (!r) continue
    const body = await r.json().catch(() => ({}))
    if (r.status === 202) { if (body.slower) wait += 5000; continue }
    if (!r.ok) die(body.error || 'The sign-in did not work. Run "wardrobe login" again.')
    out = body
  }
  if (!out) die('The code expired before it was approved. Run "wardrobe login" again.')
  if (out.need_handle) {
    // First time: this CoinPay account has no closet yet.
    let handle = typeof f.handle === 'string' ? f.handle : ''
    if (!handle && process.stdin.isTTY) { const rl = createInterface({input: process.stdin, output: process.stdout}); handle = (await new Promise(ok => rl.question('Signed in. Pick a handle for your closet (3 to 24 letters, numbers or underscores): ', ok))).trim(); rl.close() }
    if (!handle) die('This CoinPay account has no closet yet. Run again with --handle your_handle to make one.')
    out = await http('/api/v1/closets', {handle, name: typeof f.name === 'string' ? f.name : undefined, ticket: out.ticket}, false)
  }
  await save({key: out.key, ...(typeof f.url === 'string' ? {url: f.url} : {})})
  console.log(`Signed in as @${out.handle}. Saved to ${file}. Try: wardrobe my-closet`)
} else if (cmd === 'logout') {
  if (/^wds_/.test(key)) await fetch(base + '/api/v1/signout', {method: 'POST', headers: {'content-type': 'application/json', authorization: 'Bearer ' + key}, body: '{}'}).catch(() => {})
  await save({key: ''}); console.log('Signed out.')
}
else if (cmd === 'setup') {
  const f = flags(rest)
  let k = typeof f.key === 'string' ? f.key : ''
  if (!k && typeof f.handle !== 'string' && process.stdin.isTTY) {
    const rl = createInterface({input: process.stdin, output: process.stdout})
    const ask = q => new Promise(ok => rl.question(q, ok))
    k = (await ask('Paste your closet key (starts with wd_), or press Enter to make a new closet: ')).trim()
    if (!k) { f.handle = (await ask('Pick a handle (3 to 24 letters, numbers or underscores): ')).trim(); f.name = (await ask('Your name (optional): ')).trim() || undefined }
    rl.close()
  }
  if (!k) {
    if (typeof f.handle !== 'string' || !f.handle) die('Give --key wd_… to use a closet you have, or --handle your_handle to make one.')
    const w = await http('/api/v1/closets', {handle: f.handle, name: typeof f.name === 'string' ? f.name : undefined}, false)
    k = w.key
    console.log(`Made closet @${w.handle} (${w.url}).\nYour key (the only way in; save it in your password manager):\n  ${k}`)
  } else if (!/^wds?_[\w-]{43}$/.test(k)) die('That is not a closet key. Keys start with wd_ and are 46 characters.')
  await save({key: k, ...(typeof f.url === 'string' ? {url: f.url} : {})})
  console.log(`Saved to ${file}. Try: wardrobe my-closet`)
} else if (cmd === 'mcp') {
  // stdio MCP server: forwards each JSON-RPC message to the hosted endpoint with the saved key.
  for await (const line of createInterface({input: process.stdin})) {
    if (!line.trim()) continue
    let id = null
    try {
      id = JSON.parse(line).id ?? null
      const r = await fetch(base + '/mcp', {method: 'POST', signal: AbortSignal.timeout(60000), headers: {'content-type': 'application/json', accept: 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})}, body: line})
      if (r.status !== 202) process.stdout.write(JSON.stringify(await r.json()) + '\n')
    } catch { if (id !== null) process.stdout.write(JSON.stringify({jsonrpc: '2.0', id, error: {code: -32000, message: `Could not reach ${base}.`}}) + '\n') }
  }
} else if (cmd === 'tui') {
  if (!key) die('No key saved yet. Run: wardrobe setup')
  const {createApp} = await import('@profullstack/hqtui')
  const usd = n => n ? '$' + Number(n).toLocaleString('en-US', {maximumFractionDigits: 0}) : ''
  let me = null, note = 'Loading…'
  const app = await createApp({fps: 10})
  const load = async () => {
    try { me = await call('my_closet'); note = `Updated ${new Date().toLocaleTimeString()} · r refresh · q quit` }
    catch { note = 'Could not refresh. r to retry · q quit' }
    app.invalidate()
  }
  app.on('key', e => { if (e.key === 'r') load() })
  app.render(({ui}) => {
    ui.grid({columns: ['1fr', '2fr'], rows: [11, '1fr'], gap: 1}, g => {
      g.panel({title: me ? `@${me.handle}` : 'Closet'}, p => {
        if (!me) return p.text(note)
        const s = me.stats
        p.keyValues([{label: 'Wardrobes', value: String(s.wardrobes)}, {label: 'Pieces', value: String(s.items)}, {label: 'Page views', value: String(s.views)}, {label: 'Buy clicks', value: String(s.clicks)}, {label: 'Clicks per view', value: s.views ? (s.clicks / s.views * 100).toFixed(0) + '%' : 'n/a'}])
        p.text(note)
      })
      g.panel({title: 'Most clicked pieces'}, p => {
        const top = me?.stats.most_clicked ?? []
        top.length ? p.table({rows: top, columns: [{key: 'title', title: 'Piece'}, {key: 'store', title: 'Store', width: 9}, {key: 'clicks', title: 'Clicks', width: 7, align: 'right'}]}) : p.text('No buy clicks yet. Share a wardrobe: wardrobe share-kit --wardrobe SLUG')
      })
      g.panel({title: `Wardrobes (${me?.wardrobes.length ?? 0})`, colSpan: 2}, p => {
        const rows = (me?.wardrobes ?? []).map(w => ({...w, total: usd(w.total)}))
        rows.length ? p.table({rows, columns: [{key: 'title', title: 'Wardrobe'}, {key: 'slug', title: 'Slug'}, {key: 'visibility', title: 'Seen by', width: 9}, {key: 'items', title: 'Pieces', width: 7, align: 'right'}, {key: 'total', title: 'Total', width: 9, align: 'right'}, {key: 'views', title: 'Views', width: 7, align: 'right'}, {key: 'clicks', title: 'Clicks', width: 7, align: 'right'}]}) : p.text('No wardrobes yet. Make one: wardrobe create-wardrobe --title "Fall capsule"')
      })
    })
  })
  load(); const timer = setInterval(load, 30000)
  await app.start(); clearInterval(timer)
} else {
  const {tools} = await http('/api/v1/tools', undefined, false)
  if (cmd === 'tools') {
    const w = Math.max(...tools.map(t => t.name.length))
    for (const t of tools) console.log(t.name.replace(/_/g, '-').padEnd(w) + '  ' + t.description.split('. ')[0] + (t.needsKey ? '' : '  (no key needed)'))
  } else {
    const t = tools.find(t => t.name === cmd.replace(/-/g, '_'))
    if (!t) die(`Unknown command "${cmd}". Run "wardrobe tools" to list them.`)
    const f = flags(rest), json = f.json === true; delete f.json
    const props = t.inputSchema.properties
    if (f.help) {
      console.log(`wardrobe ${cmd}\n  ${t.description}\n`)
      for (const [k, s] of Object.entries(props)) console.log(`  --${k.replace(/_/g, '-')}${t.inputSchema.required.includes(k) ? ' (required)' : ''}\n      ${s.description}${s.enum ? ' [' + s.enum.join(', ') + ']' : ''}`)
      if (!Object.keys(props).length) console.log('  (takes no flags)')
    } else {
      if (t.needsKey && !key) die('This needs you signed in. Run: wardrobe login', 2)
      for (const [k, v] of Object.entries(f)) {
        if (!props[k]) die(`${cmd} has no --${k.replace(/_/g, '-')}. Run: wardrobe ${cmd} --help`)
        if (v === true) die(`--${k.replace(/_/g, '-')} needs a value.`)
        if (props[k].type === 'array') f[k] = String(v).split(',').map(s => s.trim()).filter(Boolean)
        else if (props[k].type !== 'string') { f[k] = Number(v); if (Number.isNaN(f[k])) die(`--${k.replace(/_/g, '-')} must be a number.`) }
      }
      const result = await call(t.name, f)
      json ? console.log(JSON.stringify(result, null, 2)) : print(result)
    }
  }
}
