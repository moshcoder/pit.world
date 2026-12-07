// Pure helpers, kept free of Electron so they can be tested with node --test.
const ORIGIN = (process.env.PROPMAN_URL || 'https://property.pit.world').replace(/\/$/, '')

/**
 * propman://<path> opens that page of the app: propman://homes/n123 -> /homes/n123,
 * propman://rentals/ca/oakland?beds=2, propman://money -> the Money tab of the workspace.
 * Anything that is not a propman:// link, or tries to leave the origin, gives null.
 */
const TABS = new Set(['overview', 'properties', 'leases', 'money', 'maintenance', 'market', 'settings'])
function deepLink(raw, origin = ORIGIN) {
  if (typeof raw !== 'string' || !/^propman:/i.test(raw)) return null
  let u
  try { u = new URL(raw) } catch { return null }
  const path = ('/' + [u.hostname, u.pathname.replace(/^\/+/, '')].filter(Boolean).join('/')).replace(/\/+$/, '') || '/'
  if (/\.\.|\/\/|\\/.test(path)) return null
  const tab = path.slice(1)
  if (TABS.has(tab)) return origin + '/#' + tab
  return origin + path + u.search + u.hash
}

/** Is this URL part of the app (opened in the window) rather than something to hand to the browser? */
function inApp(url, origin = ORIGIN) {
  try { return new URL(url).origin === new URL(origin).origin } catch { return false }
}

/**
 * What to tell the landlord, from the rent roll and the open tickets. `seen` holds keys already
 * notified so each thing is said once: rent due once per lease per month, a ticket once.
 */
function alerts({roll = [], tickets = [], now = new Date(), seen = new Set()}) {
  const out = []
  const period = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`, day = now.getDate()
  const usd = n => '$' + Math.round(Number(n) || 0).toLocaleString('en-US')
  for (const l of roll) {
    if (l.status && l.status !== 'active') continue
    const due = Number(l.due_day) || 1, where = [l.property, l.unit].filter(Boolean).join(' · ')
    // Due today or tomorrow: a heads-up. Five or more days past due with a balance: late.
    if (day === due || day + 1 === due) {
      const key = `due:${l.lease_id}:${period}`
      if (!seen.has(key)) out.push({key, kind: 'rent', title: day === due ? 'Rent due today' : 'Rent due tomorrow', body: `${l.tenant}, ${where}: ${usd(l.rent)}`})
    }
    if (day >= due + 5 && Number(l.balance) > 0) {
      const key = `late:${l.lease_id}:${period}`
      if (!seen.has(key)) out.push({key, kind: 'rent', title: 'Rent is late', body: `${l.tenant}, ${where} owes ${usd(l.balance)}`})
    }
  }
  for (const t of tickets) {
    if (t.priority !== 'urgent' || t.status === 'done') continue
    const key = `ticket:${t.id}`
    if (!seen.has(key)) out.push({key, kind: 'ticket', title: 'Urgent repair', body: t.title})
  }
  return out
}

module.exports = {ORIGIN, deepLink, inApp, alerts}
