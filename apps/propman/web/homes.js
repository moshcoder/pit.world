// Home search and home pages: the map, card/pin highlighting, filters that apply on change, and the payment calculator.
// Everything here is an enhancement; the pages work without it.
const $ = (s, el = document) => el.querySelector(s)

// Listing photos are hosted by the listing's source, and a listing that changed or left the market loses them
// (the host then answers 403). Try the listing's next photo; when none load, drop the image so the map shows.
function photoFailed(img) {
  const next = (img.dataset.next || '').split(' ').filter(Boolean)
  if (next.length) { img.dataset.next = next.slice(1).join(' '); img.src = next[0]; return }
  const gallery = img.closest('.gallery')
  img.remove()
  if (gallery && !gallery.querySelector('img')) { gallery.classList.add('none'); gallery.textContent = 'Photos are no longer available from the listing source.' }
}
document.addEventListener('error', e => { if (e.target instanceof HTMLImageElement && e.target.closest('.hc-img, .gallery')) photoFailed(e.target) }, true)
// Photos that failed before this deferred script ran.
for (const img of document.querySelectorAll('.hc-img img, .gallery img')) if (img.complete && img.naturalWidth === 0 && img.src) photoFailed(img)

// The one sponsored line: a frame served by crawlproof.com. Skipped in the desktop app and for anyone holding a workspace key.
const ad = $('.ad-line[data-ad]')
let member = Boolean(window.propmanDesktop)
try { member ||= Boolean(localStorage.getItem('propman-key')) } catch {}
if (ad && !member) {
  const f = document.createElement('iframe')
  Object.assign(f, {src: ad.dataset.ad, title: 'Advertisement', loading: 'lazy', height: 40})
  f.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox')
  f.setAttribute('scrolling', 'no')
  ad.append(f)
}

const form = $('form.filters')
if (form) for (const el of form.querySelectorAll('select, input[type=radio]')) el.addEventListener('change', () => form.requestSubmit())

const mapEl = $('#map'), pinsEl = $('#pins')
if (mapEl && pinsEl && window.L) {
  const pins = JSON.parse(pinsEl.textContent || '[]')
  const map = L.map(mapEl, {scrollWheelZoom: !mapEl.classList.contains('one'), attributionControl: true})
  L.tileLayer('/tiles/{z}/{x}/{y}.png', {maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'}).addTo(map)
  const markers = new Map()
  for (const p of pins) {
    const icon = L.divIcon({className: 'pin ' + p.status, html: `<span>${p.label}</span>`, iconSize: null})
    const m = L.marker([p.lat, p.lon], {icon, title: p.title, riseOnHover: true}).addTo(map)
    if (!mapEl.classList.contains('one')) m.on('click', () => { location.href = '/homes/' + p.id })
    markers.set(p.id, m)
  }
  // Price tags pile up when zoomed out: show dots until the map is close enough to read them.
  const tags = () => mapEl.classList.toggle('dots', pins.length > 12 && map.getZoom() < 13)
  map.on('zoomend', tags)
  if (pins.length === 1) map.setView([pins[0].lat, pins[0].lon], 15)
  else if (pins.length) map.fitBounds(L.latLngBounds(pins.map(p => [p.lat, p.lon])), {padding: [30, 30], maxZoom: 15})
  tags()
  for (const card of document.querySelectorAll('.hc[data-id]')) {
    const m = markers.get(card.dataset.id)
    if (!m) continue
    card.addEventListener('mouseenter', () => m.getElement()?.classList.add('hot'))
    card.addEventListener('mouseleave', () => m.getElement()?.classList.remove('hot'))
  }
}

const calc = $('form.calc')
if (calc) {
  const money = n => '$' + Math.round(n).toLocaleString('en-US')
  const run = () => {
    const v = k => Number(calc.elements[k].value) || 0
    const price = v('price'), down = Math.min(Math.max(v('down'), 0), 100) / 100, rate = v('rate'), years = v('years') || 30, hoa = Number(calc.dataset.hoa) || 0
    const loan = price * (1 - down), r = rate / 100 / 12, k = years * 12
    const out = {principalInterest: r ? loan * r / (1 - (1 + r) ** -k) : loan / k, tax: price * v('tax') / 100 / 12, insurance: price * 0.0035 / 12, hoa}
    out.total = out.principalInterest + out.tax + out.insurance + hoa
    for (const [key, val] of Object.entries(out)) { const el = calc.querySelector(`[data-out="${key}"]`); if (el) el.textContent = money(val) }
  }
  calc.addEventListener('input', run)
  calc.addEventListener('submit', e => e.preventDefault())
}

// Live departures for each nearby station: refreshed every 30 s while the page is visible.
const boards = [...document.querySelectorAll('.stops li[data-station]')]
if (boards.length) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]))
  const color = c => /^#?[0-9a-f]{3,8}$/i.test(c || '') ? (c.startsWith('#') ? c : '#' + c) : '#777'
  const days = {weekday: 'Weekdays', saturday: 'Saturday', sunday: 'Sunday'}
  async function load(li) {
    const box = li.querySelector('.dep')
    try {
      const r = await fetch(`/api/v1/transit/${li.dataset.city}/${encodeURIComponent(li.dataset.station)}`)
      if (!r.ok) throw 0
      const d = await r.json(), now = Date.now()
      // One row per line and direction: its next two departures.
      const groups = new Map()
      for (const a of d.arrivals) { const k = a.line.replace(/-[NSEW]$/, '') + '|' + (a.toward || ''); if (!groups.has(k)) groups.set(k, {a, times: []}); groups.get(k).times.push(a) }
      const rows = [...groups.values()].slice(0, 6).map(g => {
        const mins = g.times.slice(0, 2).map(t => { const m = Math.max(0, Math.round((Date.parse(t.at) - now) / 60000)); return m === 0 ? 'Now' : m + ' min' }).join(', ')
        const late = g.a.delaySeconds >= 120 ? ` <span class="late">${Math.round(g.a.delaySeconds / 60)} min late</span>` : ''
        return `<li><span class="line" style="--c:${color(g.a.color)}">${esc(g.a.line.replace(/-[NSEW]$/, ''))}</span> <span class="toward">${esc(g.a.toward || 'Departing')}</span><b>${mins}</b>${late}</li>`
      }).join('')
      const sched = d.schedule ? Object.entries(days).filter(([k]) => d.schedule[k]?.length).map(([k, label]) => `<tr><th colspan="4">${label}</th></tr>${d.schedule[k].map(s => `<tr><td><span class="line" style="--c:${color(s.color)}">${esc(s.line.replace(/-[NSEW]$/, ''))}</span> ${esc(s.toward || '')}</td><td>${esc(s.first)}</td><td>${esc(s.last)}</td><td>${s.peakPerHour ? s.peakPerHour + '/h' : ''}</td></tr>`).join('')}`).join('') : ''
      const alerts = (d.alerts || []).map(x => `<p class="alert">${esc(x.header)}</p>`).join('')
      box.innerHTML = alerts + (rows ? `<p class="live"><span class="dot-live"></span>Live departures</p><ul class="dep-list">${rows}</ul>` : '<p class="muted small">No departures in the next hour.</p>')
        + (sched ? `<details><summary>Timetable</summary><table class="tt"><thead><tr><th>Line</th><th>First</th><th>Last</th><th>Peak</th></tr></thead><tbody>${sched}</tbody></table></details>` : '')
    } catch { if (!box.innerHTML) box.innerHTML = '<p class="muted small">Live departures unavailable right now.</p>' }
  }
  const all = () => { if (document.visibilityState === 'visible') boards.forEach(li => { const open = li.querySelector('details[open]'); load(li).then(() => { if (open) li.querySelector('details')?.setAttribute('open', '') }) }) }
  all(); setInterval(all, 30000); document.addEventListener('visibilitychange', all)
}
