// Property Manager web app. Every action goes through /api/v1/tools/<name>, the same
// tools the CLI and MCP use, and the forms are drawn from those tools' schemas.
const $ = (s, el = document) => el.querySelector(s)
const KEY = 'propman-key'
// In the desktop app the key lives in the OS keychain (window.propmanDesktop, Electron
// safeStorage) rather than localStorage; a key left in localStorage by an earlier visit moves there.
const desktop = window.propmanDesktop
const store = desktop
  ? {get: () => desktop.getKey(), set: k => desktop.setKey(k), clear: () => desktop.clearKey()}
  : {get: async () => localStorage.getItem(KEY) || '', set: async k => localStorage.setItem(KEY, k), clear: async () => localStorage.removeItem(KEY)}
let key = await store.get().catch(() => '')
if (desktop && !key && localStorage.getItem(KEY)) { key = localStorage.getItem(KEY); await store.set(key).then(() => localStorage.removeItem(KEY), () => {}) }
let tools = {}, data = {}

// h('div.card', {onclick}, child, ...) builds DOM without innerHTML, so user text is never parsed as markup.
function h(spec, ...kids) {
  const [tag, ...cls] = spec.split('.'), el = document.createElement(tag || 'div')
  if (cls.length) el.className = cls.join(' ')
  for (const k of kids.flat(Infinity)) {
    if (k == null || k === false) continue
    if (k instanceof Node) el.append(k)
    else if (typeof k === 'object') for (const [a, v] of Object.entries(k)) { if (a.startsWith('on')) el.addEventListener(a.slice(2), v); else if (v !== false && v != null) el.setAttribute(a, v === true ? '' : v) }
    else el.append(String(k))
  }
  return el
}
// replaceChildren does not flatten arrays, and views are built from nested lists.
const put = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false))
const money = n => n == null ? '' : '$' + Number(n).toLocaleString('en-US', {minimumFractionDigits: Number(n) % 1 ? 2 : 0, maximumFractionDigits: 2})
const say = (text, bad) => { const s = $('#status'); s.textContent = text || ''; s.className = bad ? 'bad' : ''; if (text && !bad) setTimeout(() => { if (s.textContent === text) s.textContent = '' }, 4000) }

async function call(name, args = {}) {
  let r
  try { r = await fetch('/api/v1/tools/' + name, {method: 'POST', headers: {'content-type': 'application/json', ...(key ? {authorization: 'Bearer ' + key} : {})}, body: JSON.stringify(args)}) }
  catch { throw Error('You are offline, or the server did not answer. Nothing was saved.') }
  const body = await r.json().catch(() => ({}))
  if (r.status === 401 && key) { signOut(); throw Error('That workspace key was not accepted. Paste it again.') }
  if (!r.ok) throw Error(body.error || 'That did not work. Try again.')
  return body.result
}
const guard = fn => async (...a) => { try { await fn(...a) } catch (e) { say(e.message, true) } }

async function load() {
  const [summary, properties, units, tenants, roll, tickets] = await Promise.all([call('summary'), call('list_properties'), call('list_units'), call('list_tenants'), call('rent_roll', {status: 'all'}), call('list_tickets')])
  data = {ws: data.ws, summary, properties, units, tenants, roll, tickets, leases: roll.filter(l => l.status === 'active')}
}
const propName = id => data.properties?.find(p => p.id === id)?.name ?? ''
const unitName = id => { const u = data.units?.find(u => u.id === id); return u ? `${propName(u.property_id)} · ${u.label}` : '' }

// Forms from tool schemas.
const LABEL = {property_id: 'Property', unit_id: 'Unit', tenant_id: 'Tenant', lease_id: 'Lease', floor_area: 'Floor area (sq ft)', region: 'State', postal_code: 'ZIP', lat: 'Latitude', lon: 'Longitude', due_day: 'Rent due on day', q: 'Search words', near: 'Near this address', radius_km: 'Radius (km)', use: 'Used as', offer_type: 'Offer', kind: 'Type'}
const label = k => LABEL[k] ?? (k[0].toUpperCase() + k.slice(1)).replace(/_/g, ' ')
const options = k => k === 'property_id' ? data.properties.map(p => [p.id, p.name]) : k === 'unit_id' ? data.units.map(u => [u.id, unitName(u.id)]) : k === 'tenant_id' ? data.tenants.map(t => [t.id, t.company ? `${t.name} (${t.company})` : t.name]) : k === 'lease_id' ? data.leases.map(l => [l.lease_id, `${l.tenant} · ${l.property} · ${l.unit}`]) : null

function field(k, s, value, required) {
  const attrs = {name: k, required, id: 'f-' + k}
  let input
  const opts = k.endsWith('_id') && data.properties ? options(k) : s.enum?.map(v => [v, v])
  if (opts) input = h('select', attrs, required ? null : h('option', {value: ''}, '—'), opts.map(([v, t]) => h('option', {value: v, selected: v === value}, t)))
  else if (['notes', 'description', 'detail'].includes(k)) { input = h('textarea', {...attrs, rows: 3}); input.value = value ?? '' }
  else input = h('input', {...attrs, value: value ?? '', type: s.type !== 'string' ? 'number' : k === 'period' ? 'month' : /date|available_from/.test(k) ? 'date' : k === 'email' ? 'email' : 'text', step: s.type === 'integer' ? 1 : s.type === 'number' ? 'any' : null, inputmode: s.type === 'number' ? 'decimal' : null})
  return h('label', h('span', label(k), required ? null : h('span.muted', ' (optional)')), input, h('span.hint', s.description))
}

/** Open a form for one tool. `preset` fills or hides fields; `only` limits which are shown. */
function ask(name, {title, preset = {}, hide = [], only, done, submit = 'Save'} = {}) {
  const t = tools[name], form = $('#form'), dialog = $('#dialog')
  const keys = (only ?? Object.keys(t.inputSchema.properties)).filter(k => !hide.includes(k))
  const need = keys.filter(k => t.inputSchema.required.includes(k)), rest = keys.filter(k => !need.includes(k))
  const error = h('p.bad', {role: 'alert'})
  put(form, 
    h('h2', title ?? label(name)), h('p.muted', t.description),
    need.map(k => field(k, t.inputSchema.properties[k], preset[k], true)),
    need.length && rest.length > 4 ? h('details', h('summary', 'More details'), rest.map(k => field(k, t.inputSchema.properties[k], preset[k]))) : rest.map(k => field(k, t.inputSchema.properties[k], preset[k])),
    error,
    h('div.row', h('button', {value: 'ok'}, submit), h('button.quiet', {type: 'button', onclick: () => dialog.close()}, 'Cancel')),
  )
  form.onsubmit = async e => {
    e.preventDefault()
    const args = {...Object.fromEntries(hide.filter(k => preset[k] !== undefined).map(k => [k, preset[k]]))}
    for (const k of keys) {
      const el = form.elements[k], s = t.inputSchema.properties[k]
      if (el.value === '') { if (preset[k] != null && preset[k] !== '' && !t.inputSchema.required.includes(k) && name.startsWith('update_')) args[k] = null; continue }
      args[k] = s.type === 'string' ? el.value : Number(el.value)
    }
    const button = $('button[value=ok]', form); button.disabled = true; error.textContent = ''
    try { const result = await call(name, args); dialog.close(); await (done ?? refresh)(result) }
    catch (err) { error.textContent = err.message }
    finally { button.disabled = false }
  }
  dialog.showModal()
}
async function confirmThen(text, fn) { if (confirm(text)) await guard(fn)() }
async function refresh() { await load(); render() }

// Views.
const tile = (name, value, note) => h('div.tile', h('span.muted', name), h('strong', value), note ? h('span.muted.small', note) : null)
const table = (heads, rows) => h('div.scroll', h('table', h('thead', h('tr', heads.map(x => h('th', x)))), h('tbody', rows)))
const badge = (text, kind = '') => h('span.tag.' + (kind || String(text).replace(/\W/g, '-')), text)
const head = (title, ...actions) => h('div.head', h('h1', title), h('div.row', actions))
const button = (text, onclick, cls = '') => h('button' + (cls ? '.' + cls : ''), {type: 'button', onclick: guard(onclick)}, text)
const empty = (text, ...actions) => h('div.empty', h('p', text), h('div.row', actions))

const views = {
  overview() {
    const s = data.summary
    if (!s.properties) return [head('Welcome'), h('div.card', h('h2', 'Three steps to your first rent roll'), h('ol',
      h('li', 'Add a property. A whole house is one property with one unit; an office building is one property with a unit per suite.'),
      h('li', 'Add a tenant and a lease. The unit becomes occupied.'),
      h('li', 'Each month, post rent and record what was paid. Balances update themselves.')),
      button('Add your first property', () => ask('add_property', {title: 'Add a property'})))]
    return [head('Overview', button('Post this month\'s rent', postRent), button('Add property', () => ask('add_property', {title: 'Add a property'}), 'quiet')),
      h('div.tiles',
        tile('Occupancy', s.occupancy == null ? '—' : s.occupancy + '%', `${s.occupied} of ${s.units} units`),
        tile('Monthly rent', money(s.monthly_rent), `${s.active_leases} active leases`),
        tile('Owed to you', money(s.owed_to_you), s.owed_to_you > 0 ? 'charged, not yet paid' : 'all paid up'),
        tile('Collected this month', money(s.collected_this_month)),
        tile('Net this year', money(s.net_this_year), `${money(s.collected_this_year)} in, ${money(s.expenses_this_year)} out`),
        tile('Open repairs', s.open_tickets, s.urgent_tickets ? s.urgent_tickets + ' urgent' : null),
        tile('Leases ending', s.leases_ending_60_days, 'in the next 60 days'),
        tile('Vacant', s.vacant, s.listed ? s.listed + ' listed publicly' : 'none listed publicly')),
      data.leases.some(l => l.balance > 0) ? h('div.card', h('h2', 'Behind on rent'), table(['Tenant', 'Where', 'Owes', ''], data.leases.filter(l => l.balance > 0).map(l => h('tr', h('td', l.tenant), h('td', `${l.property} · ${l.unit}`), h('td', money(l.balance)), h('td', button('Record payment', () => pay(l), 'small')))))) : null]
  },
  properties() {
    if (!data.properties.length) return [head('Properties'), empty('No properties yet.', button('Add a property', () => ask('add_property', {title: 'Add a property'})))]
    return [head('Properties', button('Add property', () => ask('add_property', {title: 'Add a property'}))), data.properties.map(p => {
      const units = data.units.filter(u => u.property_id === p.id)
      return h('article.card', h('div.head', h('div', h('h2', p.name), h('p.muted', [p.address, p.city, p.region, p.postal_code].filter(Boolean).join(', ') || 'No address yet'), h('p', badge(p.use), ' ', badge(p.kind, 'plain'), p.lat == null && p.address ? h('span.muted.small', ' not on the map: add latitude and longitude for nearby comparisons') : null)),
        h('div.row', button('Add unit', () => ask('add_unit', {title: 'Add a unit to ' + p.name, preset: {property_id: p.id}, hide: ['property_id']}), 'small'), button('Comps', () => comps(p), 'small quiet'), button('Edit', () => ask('update_property', {title: 'Edit ' + p.name, preset: p, hide: ['id']}), 'small quiet'),
          button('Delete', () => confirmThen(`Delete ${p.name} with all its units, leases, ledger and tickets? This cannot be undone.`, async () => { await call('delete_record', {type: 'property', id: p.id}); await refresh() }), 'small quiet danger'))),
        units.length ? table(['Unit', 'Size', 'Asking rent', 'Status', 'Listing', ''], units.map(u => {
          const lease = data.leases.find(l => l.unit_id === u.id), listed = u.listing_status === 'available' || u.listing_status === 'pending'
          return h('tr', h('td', u.label), h('td', [u.bedrooms != null ? u.bedrooms + ' bd' : '', u.bathrooms != null ? u.bathrooms + ' ba' : '', u.floor_area ? u.floor_area.toLocaleString() + ' sqft' : ''].filter(Boolean).join(' · ')), h('td', money(u.market_rent)),
            h('td', badge(u.status), lease ? h('span.muted.small', ' ' + lease.tenant) : null),
            h('td', listed ? h('a', {href: '/listings/' + u.id, target: '_blank', rel: 'noopener'}, u.listing_status === 'pending' ? 'Pending' : 'Public') : h('span.muted', u.listing_status ?? 'Not listed')),
            h('td.row', listed ? button('Close listing', () => confirmThen('Mark this listing closed? It stays readable for 90 days, marked no longer available.', async () => { await call('close_listing', {unit_id: u.id}); await refresh() }), 'small quiet')
              : button('List publicly', () => publish(u, p), 'small'),
              !lease ? button('Add lease', () => ask('add_lease', {title: 'Lease ' + u.label, preset: {unit_id: u.id, rent: u.market_rent, start_date: new Date().toISOString().slice(0, 10)}, hide: ['unit_id', 'status']}), 'small quiet') : null,
              button('Marketing advice', () => advise(u), 'small quiet'),
              button('Edit', () => ask('update_unit', {title: 'Edit ' + u.label, preset: u, hide: ['id', 'status']}), 'small quiet')))
        })) : h('p.muted', 'No units yet. Add one: a whole house is a single unit.'))
    })]
  },
  leases() {
    return [head('Tenants & leases', button('Add lease', () => data.units.length && data.tenants.length ? ask('add_lease', {title: 'Add a lease', hide: ['status']}) : say('Add a property with a unit, and a tenant, first.', true)), button('Add tenant', () => ask('add_tenant', {title: 'Add a tenant'}), 'quiet')),
      h('div.card', h('h2', 'Rent roll'), data.roll.length ? table(['Tenant', 'Where', 'Rent', 'Balance', 'Term', ''], data.roll.map(l => h('tr' + (l.status === 'ended' ? '.faded' : ''), h('td', l.tenant, l.company ? h('span.muted.small', ' ' + l.company) : null), h('td', `${l.property} · ${l.unit}`), h('td', money(l.rent), l.lease_type !== 'residential' ? h('span.muted.small', ' ' + l.lease_type) : null),
        h('td', l.balance > 0 ? h('strong.bad', money(l.balance)) : l.balance < 0 ? money(-l.balance) + ' credit' : 'Paid up'), h('td', l.start_date + ' → ' + (l.end_date ?? 'month to month'), l.status === 'ended' ? badge('ended', 'plain') : null),
        h('td.row', l.status === 'active' ? [button('Record payment', () => pay(l), 'small'), button('Charge', () => ask('add_charge', {title: 'Charge ' + l.tenant, preset: {lease_id: l.lease_id}, hide: ['lease_id']}), 'small quiet'), button('End', () => ask('end_lease', {title: 'End the lease for ' + l.tenant, preset: {lease_id: l.lease_id}, hide: ['lease_id'], submit: 'End lease'}), 'small quiet')] : null)))) : h('p.muted', 'No leases yet.')),
      h('div.card', h('h2', 'Tenants'), data.tenants.length ? table(['Name', 'Company', 'Email', 'Phone', ''], data.tenants.map(t => h('tr', h('td', t.name), h('td', t.company ?? ''), h('td', t.email ? h('a', {href: 'mailto:' + t.email}, t.email) : ''), h('td', t.phone ?? ''), h('td', button('Edit', () => ask('update_tenant', {title: 'Edit ' + t.name, preset: t, hide: ['id']}), 'small quiet'))))) : h('p.muted', 'No tenants yet.'))]
  },
  async money() {
    const ledger = await call('list_ledger', {limit: 200})
    return [head('Money', button('Post this month\'s rent', postRent), button('Add expense', () => data.properties.length ? ask('add_expense', {title: 'Add an expense'}) : say('Add a property first.', true), 'quiet')),
      h('div.card', ledger.length ? table(['Date', 'What', 'Property', 'Amount', 'Note', ''], ledger.map(g => h('tr', h('td', g.date), h('td', badge(g.kind), ' ', g.category), h('td', g.property ?? ''), h('td', (g.kind === 'payment' ? '+' : g.kind === 'expense' ? '−' : '') + money(g.amount)), h('td', g.memo ?? ''),
        h('td', button('Remove', () => confirmThen('Remove this ledger entry?', async () => { await call('delete_record', {type: 'ledger_entry', id: g.id}); await refresh() }), 'small quiet'))))) : h('p.muted', 'Nothing yet. Post rent to charge every active lease for the month, then record payments as they arrive.'))]
  },
  maintenance() {
    const order = {open: 0, in_progress: 1, done: 2}
    return [head('Maintenance', button('New ticket', () => data.properties.length ? ask('add_ticket', {title: 'New maintenance ticket', hide: ['status', 'cost', 'vendor']}) : say('Add a property first.', true))),
      h('div.card', data.tickets.length ? table(['Ticket', 'Where', 'Priority', 'Status', 'Cost', ''], [...data.tickets].sort((a, b) => order[a.status] - order[b.status]).map(t => h('tr' + (t.status === 'done' ? '.faded' : ''), h('td', h('strong', t.title), t.detail ? h('div.muted.small', t.detail) : null), h('td', t.unit_id ? unitName(t.unit_id) : propName(t.property_id)), h('td', badge(t.priority)),
        h('td', h('select', {'aria-label': 'Status of ' + t.title, onchange: guard(async e => { await call('update_ticket', {id: t.id, status: e.target.value}); await refresh() })}, ['open', 'in_progress', 'done'].map(s => h('option', {value: s, selected: s === t.status}, s.replace('_', ' '))))),
        h('td', money(t.cost)), h('td', button('Edit', () => ask('update_ticket', {title: 'Edit ticket', preset: t, hide: ['id']}), 'small quiet'))))) : h('p.muted', 'No tickets. When something breaks, log it here with the unit it is in.'))]
  },
  market() {
    const out = h('div', {id: 'results'})
    const form = h('form.card.search', h('div.fields',
      h('label', 'Show', h('select', {name: 'kind'}, [['sale', 'Recorded sales'], ['listing', 'Listings'], ['permit', 'Building permits'], ['statistic', 'Mortgage rates & statistics']].map(([v, t]) => h('option', {value: v}, t)))),
      h('label', 'Used as', h('select', {name: 'use'}, [['', 'Anything'], ['residential', 'Residential'], ['commercial', 'Commercial'], ['industrial', 'Industrial'], ['land', 'Land']].map(([v, t]) => h('option', {value: v}, t)))),
      h('label', 'Near a US address', h('input', {name: 'near', placeholder: '1101 Pine Dr, Felton, CA 95018'})),
      h('label', 'or City', h('input', {name: 'city'})), h('label', 'State', h('input', {name: 'region', maxlength: 2, size: 3, placeholder: 'CA'})),
      h('label', 'or words', h('input', {name: 'q', placeholder: 'street, town'}))), h('button', 'Search public records'),
      h('p.muted.small', 'Public data from ', h('a', {href: 'https://nichedb.dev/c/housing', target: '_blank', rel: 'noopener'}, 'nichedb.dev'), ': county and city sale records, published listings, building permits. Coverage is by jurisdiction and grows; each row links to its source and licence. Not an appraisal.'))
    form.onsubmit = guard(async e => {
      e.preventDefault(); put(out, h('p.muted', 'Searching public records…'))
      try { put(out, results(await call('market_search', Object.fromEntries([...new FormData(form)].filter(([, v]) => v !== ''))))) } catch (err) { put(out, h('p.bad', err.message)) }
    })
    return [head('Market'), key && data.properties?.length ? h('div.card', h('h2', 'Compare one of yours'), h('div.row', data.properties.map(p => button(p.name, async () => { put(out, h('p.muted', 'Looking near ' + p.name + '…')); put(out, results(await call('property_comps', {property_id: p.id}))) }, 'small quiet')))) : null, form, out]
  },
  settings() {
    const shown = h('code.key', '••••••••••••')
    return [head('Settings'), h('div.card', h('h2', data.ws.name), h('p.muted', 'This name is shown as the landlord on listings you publish. The contact link is where people reach you about a listing.'), h('p', 'Contact link: ', data.ws.contact ?? h('span.muted', 'none yet')),
      button('Change name or contact', () => ask('workspace', {title: 'Workspace', preset: data.ws, done: async () => { data.ws = await call('workspace'); render() }}), 'quiet')),
      h('div.card', h('h2', 'Workspace key'), h('p.muted', 'Anyone with this key can read and change this workspace. It also signs in the command line and AI agents.'), h('p', shown),
        h('div.row', button('Show', () => { shown.textContent = key }, 'small quiet'), button('Copy', async () => { await navigator.clipboard.writeText(key); say('Key copied.') }, 'small'), button('Sign out on this device', () => confirmThen('Sign out? You need the key to get back in.', signOut), 'small quiet danger'))),
      h('div.card', h('h2', 'Command line and AI agents'), h('pre', 'npm i -g https://property.pit.world/propman-cli.tgz\npropman setup        # paste the key once\npropman summary\npropman tui          # live dashboard in the terminal'), h('p', 'MCP endpoint for Claude and other agents: ', h('code', location.origin + '/mcp'), ' with the key as a Bearer token. ', h('a', {href: '/help.html'}, 'Full guide')), h('p', 'Desktop (Windows, macOS, Linux) and Android apps: ', h('a', {href: '/download'}, 'download')))]
  },
}

function results(r) {
  if (!r.results.length) return h('div.empty', h('p', r.note ?? 'No public records matched that search.'), h('p.muted.small', 'Coverage is by jurisdiction. Try a state alone, or recorded sales without a "used as" filter.'))
  return [h('p.muted', `${r.results.length} records${r.scope && r.scope !== 'text' ? ' · ' + r.scope : ''}${r.matched ? ' of ' + r.matched : ''}`, (r.prices ?? []).map(p => h('span', ` · median ${p.currency} ${Math.round(p.median).toLocaleString()} (${Math.round(p.low).toLocaleString()} to ${Math.round(p.high).toLocaleString()}, ${p.count} priced)`))), r.fair_market_rent ? h('p', `HUD Fair Market Rent ${r.fair_market_rent.year}, ${r.fair_market_rent.area}: ` + Object.entries({studio: 'studio', oneBedroom: '1 bd', twoBedroom: '2 bd', threeBedroom: '3 bd', fourBedroom: '4 bd'}).map(([k, l]) => `${l} ${money(r.fair_market_rent.rents[k])}`).join(' · '), h('span.muted.small', ' (rent plus utilities, 40th percentile for the area; a benchmark, not a comp)')) : null,
    r.note ? h('p.muted', r.note) : null,
    h('div.grid', r.results.map(x => h('a.card.listing', {href: x.url || x.record, target: '_blank', rel: 'noopener nofollow'}, x.image ? h('img', {src: x.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer'}) : null,
      h('span.tag', [x.kind, x.use, x.status].filter(Boolean).join(' · ')), h('strong', x.title), x.price != null ? h('span.price', `${x.currency ?? ''} ${Number(x.price).toLocaleString()}`) : null,
      h('span.muted', [x.bedrooms != null ? x.bedrooms + ' bd' : '', x.bathrooms != null ? x.bathrooms + ' ba' : '', x.floor_area ? Number(x.floor_area).toLocaleString() + ' sqft' : '', x.property_type].filter(Boolean).join(' · ')),
      h('span.muted', [x.date, x.distance_km != null ? x.distance_km + ' km away' : '', x.source].filter(Boolean).join(' · ')))))]
}
async function comps(p) { location.hash = 'market'; await route(); const out = $('#results'); put(out, h('p.muted', 'Looking near ' + p.name + '…')); try { put(out, results(await call('property_comps', {property_id: p.id}))) } catch (e) { put(out, h('p.bad', e.message)) } }
const pay = l => ask('record_payment', {title: 'Payment from ' + l.tenant, preset: {lease_id: l.lease_id, amount: l.balance > 0 ? l.balance : l.rent, date: new Date().toISOString().slice(0, 10)}, hide: ['lease_id']})
async function postRent() { const r = await call('post_rent'); say(r.charged ? `Charged ${r.charged} lease${r.charged > 1 ? 's' : ''} ${money(r.total)} for ${r.period}.` : r.note); await refresh() }
async function advise(u) {
  const form = $('#form'), dialog = $('#dialog'), body = h('div', h('p.muted', 'Looking at public listings nearby and writing a plan. This can take a minute.'))
  put(form, h('h2', 'Marketing advice: ' + unitName(u.id)), body, h('div.row', h('button.quiet', {type: 'button', onclick: () => dialog.close()}, 'Close')))
  form.onsubmit = e => e.preventDefault(); dialog.showModal()
  try {
    const r = await call('marketing_advice', {unit_id: u.id})
    put(body, r.nearby_prices?.length ? h('p.muted', `${r.nearby_listings} comparable public listings nearby, median ${r.nearby_prices[0].currency} ${Math.round(r.nearby_prices[0].median).toLocaleString()}.`) : h('p.muted', 'No comparable public listings found nearby.'),
      r.plan ? [h('h3', 'Plan'), h('p.description', r.plan), h('p.muted.small', 'Written by AI (' + r.written_by + ') from the unit\'s facts. Check it before you use it.')] : h('p.muted', r.note),
      h('h3', 'Checklist'), h('ul', r.checklist.map(c => h('li', c))))
  } catch (e) { put(body, h('p.bad', e.message)) }
}
function publish(u, p) {
  ask('publish_listing', {title: 'List ' + u.label + ' publicly', submit: 'Publish', preset: {unit_id: u.id, price: u.price ?? u.market_rent, offer_type: u.offer_type ?? (p.use === 'commercial' ? 'lease' : 'rent'), title: u.listing_title, description: u.listing_description}, hide: ['unit_id'],
    done: async r => { await refresh(); say('Published at ' + r.url) }})
  const form = $('#form'), draft = button('Draft the wording with AI', async () => {
    draft.disabled = true; draft.textContent = 'Writing… this can take a minute'
    try { const d = await call('draft_listing', {unit_id: u.id}); form.elements.title.value = d.title; form.elements.description.value = d.description }
    catch (e) { $('p.bad', form).textContent = e.message }
    finally { draft.disabled = false; draft.textContent = 'Draft the wording with AI' }
  }, 'small quiet')
  form.elements.title.closest('label').before(h('p', draft, h('span.muted.small', ' Sends only size, type and city. Never the address or tenant.')))
}

function signOut() { store.clear().catch(() => {}); localStorage.removeItem(KEY); key = ''; data = {}; location.hash = ''; route() }
function render(parts) {
  const name = (location.hash.slice(1) || 'overview')
  const view = views[name] ?? views.overview
  const done = p => { put($('#view'), p); document.querySelectorAll('#tabs a').forEach(a => a.toggleAttribute('aria-current', a.hash === '#' + name)) }
  const out = parts ?? view()
  return out instanceof Promise ? out.then(done) : done(out)
}
async function route() {
  const name = location.hash.slice(1) || 'overview', guest = !key
  $('#tabs').hidden = guest; $('#guest').hidden = !guest
  $('#welcome').hidden = !guest || name === 'market'
  if (guest) return name === 'market' ? render() : put($('#view'), )
  try { if (!data.summary) { say('Loading…'); data.ws = await call('workspace'); await load(); say('') } await render() } catch (e) { say(e.message, true) }
}

$('#create').onsubmit = guard(async e => {
  e.preventDefault()
  const r = await fetch('/api/v1/workspaces', {method: 'POST', headers: {'content-type': 'application/json'}, body: JSON.stringify({name: e.target.elements.name.value})})
  const body = await r.json()
  if (!r.ok) throw Error(body.error)
  key = body.key; await store.set(key).catch(e => say(e.message, true))
  const form = $('#form'), dialog = $('#dialog')
  put(form, h('h2', 'Save your workspace key'), h('p', 'This key is the only way into "' + body.name + '". There is no password reset: store it in your password manager now.'), h('p', h('code.key', key)),
    h('div.row', h('button', {type: 'button', onclick: guard(async () => { await navigator.clipboard.writeText(key); say('Key copied.') })}, 'Copy key'), h('button.quiet', {value: 'ok'}, 'I saved it')))
  form.onsubmit = null; dialog.showModal(); dialog.addEventListener('close', () => route(), {once: true})
})
$('#signin').onsubmit = guard(async e => {
  e.preventDefault()
  key = e.target.elements.key.value.trim()
  try { data.ws = await call('workspace') } catch (err) { key = ''; throw err }
  await store.set(key).catch(e => say(e.message, true)); await route()
})
addEventListener('hashchange', route)
tools = Object.fromEntries((await (await fetch('/api/v1/tools')).json()).tools.map(t => [t.name, t]))
route()
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {})
