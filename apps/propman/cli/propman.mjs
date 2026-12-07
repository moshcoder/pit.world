#!/usr/bin/env node
// propman: Property Manager from the terminal. Every command is a tool the server
// describes at /api/v1/tools, so the CLI never falls behind the app.
import {readFile, writeFile, mkdir, chmod} from 'node:fs/promises'
import {homedir} from 'node:os'
import {join, dirname} from 'node:path'
import {createInterface} from 'node:readline'

const VERSION = '0.1.0'
const file = process.env.PROPMAN_CONFIG || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'propman', 'config.json')
const saved = await readFile(file, 'utf8').then(JSON.parse).catch(() => ({}))
const base = (process.env.PROPMAN_URL || saved.url || 'https://property.pit.world').replace(/\/$/, '')
const key = process.env.PROPMAN_KEY || saved.key || ''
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
    const cols = [...new Set(v.flatMap(Object.keys))].filter(c => v.some(r => r[c] != null && r[c] !== '') && !['created_at', 'notes', 'summary', 'image', 'record'].includes(c) && !(c.endsWith('_id') && c !== 'lease_id' && v.some(r => r[c.slice(0, -3)] != null)))
    const cell = (r, c) => { const s = short(r[c]); return s.length > 40 ? s.slice(0, 39) + '…' : s }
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

const HELP = `propman ${VERSION}: Property Manager from the terminal (${base})

First time:
  propman setup                       make a workspace, or paste the key from the web app
Every day:
  propman summary                     the portfolio at a glance
  propman rent-roll                   who pays what, and who is behind
  propman post-rent                   charge this month's rent on every active lease
  propman record-payment --lease-id ID --amount 3200
  propman add-property --name "Pine Dr house" --address "1101 Pine Dr" --city Felton --region CA
  propman market-search --kind sale --near "1101 Pine Dr, Felton, CA 95018"   (no key needed)
  propman tui                         live dashboard
More:
  propman tools                       every command, with what it takes
  propman <command> --help            the flags of one command
  propman key                         print the saved workspace key
  propman mcp                         MCP server on stdio, for AI agents
Add --json to any command for raw JSON. Config: ${file}`

if (!cmd || cmd === 'help' || cmd === '--help' || cmd === '-h') console.log(HELP)
else if (cmd === '--version' || cmd === '-v') console.log(VERSION)
else if (cmd === 'key') key ? console.log(key) : die('No key saved yet. Run: propman setup')
else if (cmd === 'setup') {
  const f = flags(rest)
  let k = typeof f.key === 'string' ? f.key : ''
  if (!k && typeof f.name !== 'string' && process.stdin.isTTY) {
    const rl = createInterface({input: process.stdin, output: process.stdout})
    const ask = q => new Promise(ok => rl.question(q, ok))
    k = (await ask('Paste your workspace key (starts with pm_), or press Enter to make a new workspace: ')).trim()
    if (!k) f.name = (await ask('Name for the new workspace (your name or company): ')).trim()
    rl.close()
  }
  if (!k) {
    if (typeof f.name !== 'string' || !f.name) die('Give --key pm_… to use a workspace you have, or --name "Your name" to make one.')
    const w = await http('/api/v1/workspaces', {name: f.name}, false)
    k = w.key
    console.log(`Made workspace "${w.name}".\nYour key (the only way in; save it in your password manager):\n  ${k}`)
  } else if (!/^pm_[\w-]{43}$/.test(k)) die('That is not a workspace key. Keys start with pm_ and are 46 characters.')
  await save({key: k, ...(typeof f.url === 'string' ? {url: f.url} : {})})
  console.log(`Saved to ${file}. Try: propman summary`)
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
  if (!key) die('No key saved yet. Run: propman setup')
  const {createApp} = await import('@profullstack/hqtui')
  const usd = n => '$' + Number(n ?? 0).toLocaleString('en-US', {maximumFractionDigits: 0})
  let s = null, roll = [], tickets = [], note = 'Loading…'
  const app = await createApp({fps: 10})
  const load = async () => {
    try { [s, roll, tickets] = await Promise.all([call('summary'), call('rent_roll'), call('list_tickets')]); note = `Updated ${new Date().toLocaleTimeString()} · r refresh · q quit` }
    catch { note = 'Could not refresh. r to retry · q quit' }
    app.invalidate()
  }
  app.on('key', e => { if (e.key === 'r') load() })
  app.render(({ui}) => {
    ui.grid({columns: ['1fr', '2fr'], rows: [13, '1fr'], gap: 1}, g => {
      g.panel({title: 'Portfolio'}, p => {
        if (!s) return p.text(note)
        p.meter({label: 'Occupancy', value: s.units ? s.occupied / s.units : 0, text: `${s.occupied}/${s.units} units`})
        p.keyValues([{label: 'Monthly rent', value: usd(s.monthly_rent)}, {label: 'Owed to you', value: usd(s.owed_to_you)}, {label: 'Collected this month', value: usd(s.collected_this_month)}, {label: 'Net this year', value: usd(s.net_this_year)}, {label: 'Leases ending in 60 days', value: String(s.leases_ending_60_days)}, {label: 'Vacant / listed', value: `${s.vacant} / ${s.listed}`}])
        p.text(note)
      })
      g.panel({title: `Open repairs (${tickets.filter(t => t.status !== 'done').length})`}, p => {
        const open = tickets.filter(t => t.status !== 'done')
        open.length ? p.table({rows: open, columns: [{key: 'priority', title: 'Priority', width: 9}, {key: 'title', title: 'Ticket'}, {key: 'status', title: 'Status', width: 12}]}) : p.text('Nothing open.')
      })
      g.panel({title: `Rent roll (${roll.length} active leases)`, colSpan: 2}, p => {
        roll.length ? p.table({rows: roll.map(l => ({...l, where: `${l.property} · ${l.unit}`, rent: usd(l.rent), owes: l.balance > 0 ? usd(l.balance) : 'paid up', ends: l.end_date ?? 'month to month'})), columns: [{key: 'tenant', title: 'Tenant'}, {key: 'where', title: 'Where'}, {key: 'rent', title: 'Rent', width: 10, align: 'right'}, {key: 'owes', title: 'Owes', width: 10, align: 'right'}, {key: 'ends', title: 'Ends', width: 15}]}) : p.text('No active leases yet. Add one with: propman add-lease --help')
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
    if (!t) die(`Unknown command "${cmd}". Run "propman tools" to list them.`)
    const f = flags(rest), json = f.json === true; delete f.json
    const props = t.inputSchema.properties
    if (f.help) {
      console.log(`propman ${cmd}\n  ${t.description}\n`)
      for (const [k, s] of Object.entries(props)) console.log(`  --${k.replace(/_/g, '-')}${t.inputSchema.required.includes(k) ? ' (required)' : ''}\n      ${s.description}${s.enum ? ' [' + s.enum.join(', ') + ']' : ''}`)
      if (!Object.keys(props).length) console.log('  (takes no flags)')
    } else {
      if (t.needsKey && !key) die('This needs your workspace key. Run: propman setup', 2)
      for (const [k, v] of Object.entries(f)) {
        if (!props[k]) die(`${cmd} has no --${k.replace(/_/g, '-')}. Run: propman ${cmd} --help`)
        if (v === true) die(`--${k.replace(/_/g, '-')} needs a value.`)
        if (props[k].type !== 'string') { f[k] = Number(v); if (Number.isNaN(f[k])) die(`--${k.replace(/_/g, '-')} must be a number.`) }
      }
      const result = await call(t.name, f)
      json ? console.log(JSON.stringify(result, null, 2)) : print(result)
    }
  }
}
