import {esc} from './core.ts'
import {payment, type Home, type Query} from './homes.ts'
import {METROS, type Metro} from './metros.ts'

const usd = (v?: number) => v == null ? '' : '$' + Math.round(v).toLocaleString('en-US')
const short = (v?: number) => v == null ? '—' : v >= 1e6 ? '$' + (v / 1e6).toFixed(v >= 1e7 ? 1 : 2).replace(/\.?0+$/, '') + 'M' : v >= 1e3 ? '$' + Math.round(v / 1e3) + 'K' : '$' + v
const day = (v?: string) => v ? new Date(v.length === 10 ? v + 'T12:00:00Z' : v).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC'}) : ''
const when = (o: {start: string; end: string}) => {
  const a = new Date(o.start), b = new Date(o.end), tz = 'America/Los_Angeles'
  const d = a.toLocaleDateString('en-US', {weekday: 'short', month: 'short', day: 'numeric', timeZone: tz})
  const t = (x: Date) => x.toLocaleTimeString('en-US', {hour: 'numeric', minute: '2-digit', timeZone: tz}).replace(':00', '')
  return `${d}, ${t(a)}–${t(b)}`
}
const STATUS: Record<string, string> = {'for-sale': 'For sale', 'for-rent': 'For rent', sold: 'Sold', pending: 'Pending', 'off-market': 'Off market'}
export const priceText = (h: Home) => h.price == null ? 'Price on request' : usd(h.price) + (h.per ? '/mo' : '')
const facts = (h: Home) => [h.beds != null && (h.beds === 0 ? 'Studio' : `<b>${h.beds}</b> bd`), h.baths != null && `<b>${h.baths}</b> ba`, h.sqft != null && `<b>${h.sqft.toLocaleString('en-US')}</b> sqft`, h.units && h.units > 1 && `<b>${h.units}</b> units`].filter(Boolean).join('<span class="dot">·</span>')
const line1 = (h: Home) => h.address ?? (h.precise ? '' : `${h.type ? h.type[0].toUpperCase() + h.type.slice(1) : 'Home'} in ${h.city ?? h.region ?? ''}`)
const line2 = (h: Home) => [h.city, [h.region, h.zip].filter(Boolean).join(' ')].filter(Boolean).join(', ')
export const homeTitle = (h: Home) => [line1(h), line2(h)].filter(Boolean).join(', ') || 'Home'

/** An OpenStreetMap tile around a point, with where the point falls in it, for homes with no photos. */
function tile(lat: number, lon: number, z = 17) {
  const x = (lon + 180) / 360 * 2 ** z, r = lat * Math.PI / 180, y = (1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * 2 ** z
  const tx = Math.floor(x), ty = Math.floor(y), fx = x - tx, fy = y - ty, dx = fx < .5 ? -1 : 1, dy = fy < .5 ? -1 : 1, size = 512
  const ox = Math.round(size / 2 - fx * size), oy = Math.round(size / 2 - fy * size)
  // The tile holding the point plus its three neighbours on the near sides, so the thumbnail never shows a blank edge.
  const parts = [[0, 0], [dx, 0], [0, dy], [dx, dy]].map(([a, b]) => ({url: `/tiles/${z}/${tx + a}/${ty + b}.png`, pos: `calc(50% + ${ox + a * size}px) calc(50% + ${oy + b * size}px)`}))
  return `background-image:${parts.map(p => `url(${p.url})`).join(',')};background-position:${parts.map(p => p.pos).join(',')}`
}
const ICON = `<svg viewBox="0 0 64 48" aria-hidden="true"><path d="M32 8 10 25v17h15V31h14v11h15V25z" fill="currentColor" opacity=".35"/></svg>`
function card(h: Home) {
  const sub = h.status === 'sold' ? `Sold ${day(h.soldOn)}` : h.openHouses[0] ? `Open ${when(h.openHouses[0])}` : h.daysOnMarket != null ? `${h.daysOnMarket} day${h.daysOnMarket === 1 ? '' : 's'} on market` : h.precise ? '' : 'Listed by the landlord'
  return `<a class="hc" href="/homes/${h.id}" data-id="${h.id}">
<span class="hc-img">${h.precise && h.lat != null && h.lon != null ? `<span class="tile" style="${tile(h.lat, h.lon)}"></span><i class="pt"></i>` : ICON}${h.photos[0] ? `<img src="${esc(h.photos[0])}" data-next="${esc(h.photos.slice(1, 3).join(' '))}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}<span class="badge ${h.status}">${STATUS[h.status]}</span>${h.photos.length > 1 ? `<span class="count">${h.photos.length} photos</span>` : ''}</span>
<span class="hc-body"><span class="hc-price">${esc(priceText(h))}</span><span class="hc-facts">${facts(h) || (h.yearBuilt ? `Built <b>${h.yearBuilt}</b>` : h.status === 'sold' ? 'Public sale record' : '')}</span>
<span class="hc-addr">${esc(line1(h))}</span><span class="hc-city">${esc(line2(h))}${h.type ? ' · ' + esc(h.type) : ''}</span>${sub ? `<span class="hc-sub">${esc(sub)}</span>` : ''}</span></a>`
}

function shell(o: {title: string; description: string; body: string; footer: string; head?: string; scripts?: string[]; active?: string; canonical?: string}) {
  const nav = [['for-sale', '/listings', 'Buy'], ['for-rent', '/listings?status=for-rent', 'Rent'], ['sold', '/listings?status=sold', 'Sold']]
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(o.title)}</title><meta name="description" content="${esc(o.description)}"><meta property="og:title" content="${esc(o.title)}"><meta property="og:description" content="${esc(o.description)}"><meta property="og:site_name" content="Property Manager">
${o.canonical ? `<link rel="canonical" href="${esc(o.canonical)}">` : ''}<link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/vendor/leaflet.css"><link rel="icon" href="/icon.svg" type="image/svg+xml"><link rel="manifest" href="/manifest.webmanifest"><meta name="theme-color" content="#16302b">${o.head ?? ''}</head>
<body class="public homes"><header class="bar"><a class="brand" href="/listings"><img src="/icon.svg" alt="" width="28" height="28">Property Manager</a>
<nav>${nav.map(([k, href, label]) => `<a href="${href}"${o.active === k ? ' aria-current="page"' : ''}>${label}</a>`).join('')}<a href="/metros"${o.active === 'metros' ? ' aria-current="page"' : ''}>Metros</a><a href="/">Manage rentals</a><a href="/help.html">Help</a></nav></header>
${o.body}${o.footer}${(o.scripts ?? []).map(s => `<script src="${s}" defer></script>`).join('')}</body></html>`
}

const opt = (value: string | number | undefined, current: unknown, label: string) => `<option value="${value ?? ''}"${String(current ?? '') === String(value ?? '') ? ' selected' : ''}>${esc(label)}</option>`
const SALE_PRICES = [100e3, 200e3, 300e3, 400e3, 500e3, 750e3, 1e6, 1.5e6, 2e6, 3e6, 5e6, 10e6]
const RENT_PRICES = [500, 1000, 1500, 2000, 2500, 3000, 4000, 5000, 7500, 10000]

function filters(q: Query & {status: string; sort: string}) {
  const m = q.metro ? METROS.find(x => x.slug === q.metro) : undefined
  const prices = q.status === 'for-rent' ? RENT_PRICES : SALE_PRICES
  return `<form class="filters" method="get" action="/listings" role="search">
<div class="seg" role="radiogroup" aria-label="Show">${(['for-sale', 'for-rent', 'sold'] as const).map(s => `<label><input type="radio" name="status" value="${s}"${q.status === s ? ' checked' : ''}><span>${STATUS[s]}</span></label>`).join('')}</div>
${m ? `<input type="hidden" name="metro" value="${m.slug}"><a class="chip on" href="/listings?status=${q.status}" title="Search everywhere instead">${esc(m.short)} metro ✕</a>` : `<label class="where"><span class="sr">City, ZIP or address</span><input name="q" value="${esc(q.q ?? '')}" placeholder="City, ZIP or address" autocomplete="off" enterkeyhint="search"></label>`}
<label><span class="sr">Lowest price</span><select name="min">${opt(undefined, q.min, 'No min')}${prices.map(p => opt(p, q.min, short(p))).join('')}</select></label>
<label><span class="sr">Highest price</span><select name="max">${opt(undefined, q.max, 'No max')}${prices.map(p => opt(p, q.max, short(p))).join('')}</select></label>
<label><span class="sr">Bedrooms</span><select name="beds">${opt(undefined, q.beds, 'Beds')}${[1, 2, 3, 4, 5].map(b => opt(b, q.beds, b + '+ bd')).join('')}</select></label>
<label><span class="sr">Bathrooms</span><select name="baths">${opt(undefined, q.baths, 'Baths')}${[1, 2, 3, 4].map(b => opt(b, q.baths, b + '+ ba')).join('')}</select></label>
<label><span class="sr">Home type</span><select name="type">${opt(undefined, q.type, 'All types')}${['house', 'condo', 'townhouse', 'multi-family', 'land', 'commercial', 'industrial'].map(t => opt(t, q.type, t[0].toUpperCase() + t.slice(1))).join('')}</select></label>
<label><span class="sr">Sort</span><select name="sort">${opt('newest', q.sort, 'Newest')}${opt('price-low', q.sort, 'Price: low to high')}${opt('price-high', q.sort, 'Price: high to low')}${opt('sqft', q.sort, 'Largest')}</select></label>
<button>Search</button></form>`
}

const metroPath = (m: Metro, status: string) => `/metros/${m.slug}${status === 'for-rent' ? '/rent' : status === 'sold' ? '/sold' : ''}`
const metroStrip = (status: string, current?: string) => `<nav class="metros-strip" aria-label="Largest metro areas">${METROS.map(m => `<a class="chip${m.slug === current ? ' on' : ''}" href="${metroPath(m, status)}">${esc(m.short)}</a>`).join('')}</nav>`

export function searchPage(r: {query: any; metro?: Metro; where: any; count: number; more?: boolean; homes: Home[]; center: {lat: number; lon: number} | null}, footer: string, origin: string) {
  const q = r.query, place = r.metro ? ` in the ${r.metro.short} metro` : q.q ? ` in ${q.q}` : ''
  const label = q.status === 'sold' ? 'Recently sold' : q.status === 'for-rent' ? 'Rentals' : 'Homes for sale'
  const pins = r.homes.filter(h => h.precise && h.lat != null && h.lon != null).map(h => ({id: h.id, lat: h.lat, lon: h.lon, label: h.per ? short(h.price) + '/mo' : short(h.price), title: homeTitle(h), status: h.status}))
  const tries = q.status === 'sold'
    ? [['Pittsburgh, PA', 'sold'], ['Hartford, CT', 'sold'], ['New York, NY', 'sold'], ['Bridgeport, CT', 'sold']]
    : [['San Jose, CA', 'for-sale'], ['Pittsburgh, PA', 'sold'], ['New York, NY', 'sold'], ['Connecticut', 'sold']]
  const empty = `<div class="empty"><p><b>No ${label.toLowerCase()}${esc(place)} match.</b></p>
<p class="muted">Listings here come from brokers who publish them openly and from landlords who list on Property Manager, and sales from county records. Coverage grows area by area.</p>
<p>Try ${tries.map(([where, st]) => `<a href="/listings?q=${encodeURIComponent(where)}&status=${st}">${esc(where)} (${STATUS[st].toLowerCase()})</a>`).join(' · ')}</p>
${q.status === 'for-rent' ? '<p><a class="button" href="/">List your rental free</a></p>' : ''}</div>`
  const body = `<main class="search-main">${filters(q)}
<div class="split"><section class="results" aria-label="Results">${metroStrip(q.status, r.metro?.slug)}<h1>${esc(label)}${esc(place)}</h1>
<p class="muted count">${r.more ? `The ${r.homes.length} most recent of ${r.count.toLocaleString('en-US')}+ ${q.status === 'sold' ? 'sales' : 'homes'}; narrow the search to see the rest` : `${r.count.toLocaleString('en-US')} ${r.count === 1 ? 'result' : 'results'}${r.count > r.homes.length ? `, showing ${r.homes.length}` : ''}`}${q.status === 'sold' ? ' · from public sale records' : ''}</p>
${r.homes.length ? `<div class="cards">${r.homes.map(card).join('')}</div>` : empty}</section>
<aside class="mapcol" aria-label="Map">${pins.length ? `<div id="map" class="map" data-center="${r.center ? `${r.center.lat},${r.center.lon}` : ''}"></div>` : `<div class="map nomap"><p class="muted">Homes with a known location show on the map.</p></div>`}</aside></div>
<script type="application/json" id="pins">${JSON.stringify(pins).replace(/</g, '\\u003c')}</script></main>`
  return shell({title: `${label}${place} · Property Manager`, description: `${r.count} ${label.toLowerCase()}${place}: photos, prices, beds, baths and square feet, on a map. Recently sold prices from public records.`,
    body, footer, active: q.status, scripts: ['/vendor/leaflet.js', '/homes.js'], canonical: r.metro ? origin + metroPath(r.metro, q.status) : `${origin}/listings${q.status !== 'for-sale' ? '?status=' + q.status : ''}`})
}

export function homePage(h: Home, x: {rate: any; rent: any; sold: Home[]; similar: Home[]}, footer: string, origin: string) {
  const title = homeTitle(h)
  const pay = h.price && h.status !== 'sold' && !h.per && x.rate ? payment(h.price, x.rate.rate, {hoa: h.hoa}) : null
  const gallery = h.photos.length
    ? `<div class="gallery" tabindex="0" aria-label="Photos">${h.photos.map((p, i) => `<img src="${esc(p)}" alt="Photo ${i + 1} of ${h.photos.length}" ${i ? 'loading="lazy"' : 'fetchpriority="high"'} referrerpolicy="no-referrer">`).join('')}</div><p class="muted small">${h.photos.length} photos · scroll for more</p>`
    : `<div class="gallery none">${ICON}<span>${h.status === 'sold' ? 'Public sale record: no photos' : 'No photos yet'}</span></div>`
  const rows: [string, string | undefined][] = [
    ['Type', h.type], ['Use', h.use], ['Year built', h.yearBuilt?.toString()], ['Living area', h.sqft ? h.sqft.toLocaleString('en-US') + ' sqft' : undefined],
    ['Lot', h.lotSqft ? `${h.lotSqft.toLocaleString('en-US')} sqft${h.lotSqft > 20000 ? ` (${(h.lotSqft / 43560).toFixed(2)} acres)` : ''}` : undefined],
    ['Price per sqft', h.price && h.sqft && !h.per ? usd(h.price / h.sqft) : undefined], ['HOA', h.hoa ? usd(h.hoa) + '/mo' : undefined], ['Units', h.units?.toString()],
    ['Days on market', h.daysOnMarket?.toString()], ['Previous price', h.previousPrice ? usd(h.previousPrice) : undefined], ['Sold', h.soldOn ? day(h.soldOn) : undefined], ['ZIP', h.zip],
  ]
  const ask = h.status === 'sold'
    ? `<a class="button" href="${esc(h.sourceUrl ?? h.record ?? '#')}" rel="nofollow noopener" target="_blank">View the public record</a>`
    : h.sourceUrl ? `<a class="button" href="${esc(h.sourceUrl)}" rel="nofollow noopener" target="_blank">Contact the listing agent</a>`
    : h.contact ? `<a class="button" href="${esc(h.contact)}" rel="nofollow noopener">Contact ${esc(h.seller ?? 'the landlord')}</a>` : `<p class="muted">This landlord has not added a contact link yet.</p>`
  const nearSold = x.sold.length ? `<section><h2>Recently sold nearby</h2><div class="scroll"><table><thead><tr><th>Address</th><th>Sold</th><th>Price</th><th>Type</th></tr></thead><tbody>${x.sold.map(s => `<tr><td><a href="/homes/${s.id}">${esc(line1(s))}</a></td><td>${esc(day(s.soldOn))}</td><td>${esc(usd(s.price))}</td><td>${esc(s.type ?? '')}</td></tr>`).join('')}</tbody></table></div><p class="muted small">Public sale records within 3 km. Some transfers are not market sales.</p></section>` : ''
  const rent = x.rent?.rents ? `<section><h2>Rent in this area</h2><p>HUD Fair Market Rent ${esc(String(x.rent.year))}, ${esc(x.rent.area)}:</p><div class="rentgrid">${[['studio', 'Studio'], ['oneBedroom', '1 bd'], ['twoBedroom', '2 bd'], ['threeBedroom', '3 bd'], ['fourBedroom', '4 bd']].map(([k, l]) => `<div${h.beds != null && ['studio', 'oneBedroom', 'twoBedroom', 'threeBedroom', 'fourBedroom'][Math.min(h.beds, 4)] === k ? ' class="mine"' : ''}><span>${l}</span><b>${usd(x.rent.rents[k])}</b></div>`).join('')}</div><p class="muted small">Rent plus utilities at the 40th percentile for the whole area. A benchmark, not this home's rent.</p></section>` : ''
  const calc = pay ? `<section id="payment"><h2>Monthly cost</h2><form class="calc" data-price="${h.price}" data-rate="${x.rate.rate}" data-hoa="${h.hoa ?? 0}">
<div class="calc-total"><b data-out="total">${usd(pay.total)}</b><span>/mo estimated</span></div>
<div class="calc-in"><label>Price<input name="price" inputmode="numeric" value="${h.price}"></label><label>Down payment %<input name="down" inputmode="decimal" value="20"></label><label>Rate %<input name="rate" inputmode="decimal" value="${x.rate.rate}"></label><label>Loan years<select name="years"><option>30</option><option>20</option><option>15</option></select></label><label>Property tax %/yr<input name="tax" inputmode="decimal" value="1.1"></label></div>
<ul class="calc-out"><li><span>Principal &amp; interest</span><b data-out="principalInterest">${usd(pay.principalInterest)}</b></li><li><span>Property tax</span><b data-out="tax">${usd(pay.tax)}</b></li><li><span>Home insurance</span><b data-out="insurance">${usd(pay.insurance)}</b></li>${h.hoa ? `<li><span>HOA</span><b data-out="hoa">${usd(pay.hoa)}</b></li>` : ''}</ul>
<p class="muted small">${x.rate.rate}% is the US 30-year fixed average for the week of ${esc(day(x.rate.week))} (${esc(x.rate.source)}). Your rate, tax and insurance will differ.</p></form></section>` : ''
  const similar = x.similar.length ? `<section><h2>Nearby homes</h2><div class="cards row">${x.similar.map(card).join('')}</div></section>` : ''
  const ld = {'@context': 'https://schema.org', '@type': h.type === 'condo' || h.type === 'apartment' ? 'Apartment' : h.use === 'commercial' ? 'Place' : 'SingleFamilyResidence', name: title, url: `${origin}/homes/${h.id}`,
    image: h.photos.slice(0, 5), numberOfRooms: h.beds, floorSize: h.sqft ? {'@type': 'QuantitativeValue', value: h.sqft, unitCode: 'FTK'} : undefined,
    address: {'@type': 'PostalAddress', streetAddress: h.precise ? h.address : undefined, addressLocality: h.city, addressRegion: h.region, postalCode: h.zip, addressCountry: 'US'},
    geo: h.precise && h.lat != null ? {'@type': 'GeoCoordinates', latitude: h.lat, longitude: h.lon} : undefined,
    offers: h.status !== 'sold' && h.price ? {'@type': 'Offer', price: h.price, priceCurrency: h.currency, availability: 'https://schema.org/InStock'} : undefined}
  const body = `<main class="home-main"><p class="crumbs"><a href="/listings?${new URLSearchParams({...(h.city && h.region ? {q: `${h.city}, ${h.region}`} : {}), ...(h.status === 'sold' ? {status: 'sold'} : h.status === 'for-rent' ? {status: 'for-rent'} : {})})}">← ${esc(h.city ? `${STATUS[h.status === 'pending' ? 'for-sale' : h.status]} in ${h.city}` : 'Back to search')}</a></p>
${gallery}
<div class="home-grid"><div class="home-info">
<header class="home-head"><span class="badge ${h.status}">${STATUS[h.status]}</span><p class="home-price">${esc(priceText(h))}</p><p class="home-facts">${facts(h)}</p><h1>${esc(line1(h) || title)}</h1><p class="muted">${esc(line2(h))}</p>
${pay ? `<p><a href="#payment">Est. ${usd(pay.total)}/mo</a></p>` : ''}</header>
${h.openHouses.length ? `<section class="open"><h2>Open house</h2><ul>${h.openHouses.map(o => `<li>${esc(when(o))}</li>`).join('')}</ul></section>` : ''}
${h.description ? `<section><h2>About this home</h2><p class="description">${esc(h.description)}</p></section>` : h.note ? `<section><p class="muted">${esc(h.note)}</p></section>` : ''}
<section><h2>Facts</h2><dl class="facts">${rows.filter(([, v]) => v).map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl></section>
${calc}${rent}
${h.precise && h.lat != null ? `<section><h2>Location</h2><div id="map" class="map one" data-center="${h.lat},${h.lon}"></div></section>` : h.precise ? '' : `<section><p class="muted">The landlord shares the exact address with people who enquire.</p></section>`}
${nearSold}${similar}
<p class="muted small source">${esc(h.attribution ?? '')}${h.attribution ? '. ' : ''}${h.status === 'sold' ? `From public sale records (${esc(h.source)}).` : h.precise ? 'Listing information is published by the listing broker and is deemed reliable but not guaranteed.' : ''} <a href="${esc(h.record ?? `/listings/${h.id.slice(1)}.json`)}">Source record</a></p>
</div><aside class="home-side"><div class="card sticky"><p class="home-price">${esc(priceText(h))}</p><p class="muted small">${esc(h.attribution ?? '')}</p>${ask}
${h.status !== 'sold' ? `<p class="muted small">Own a rental? <a href="/">List it free</a> and manage tenants, rent and repairs.</p>` : ''}</div></aside></div>
<script type="application/json" id="pins">${JSON.stringify(h.precise && h.lat != null ? [{id: h.id, lat: h.lat, lon: h.lon, label: h.per ? short(h.price) + '/mo' : short(h.price), title, status: h.status}] : []).replace(/</g, '\\u003c')}</script></main>`
  return shell({title: `${title} · ${priceText(h)} · ${STATUS[h.status]}`, description: `${STATUS[h.status]}: ${title}. ${facts(h).replace(/<[^>]+>/g, '')}. ${priceText(h)}.`, body, footer, active: h.status === 'pending' ? 'for-sale' : h.status,
    scripts: ['/vendor/leaflet.js', '/homes.js'], canonical: `${origin}/homes/${h.id}`, head: `<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`})
}

/** The metro index: the 20 largest US metro areas, each with buy, rent and sold. */
export function metrosPage(footer: string, origin: string) {
  const body = `<main class="home-main"><h1>Homes in the 20 largest US metro areas</h1>
<p class="lede">Ranked by population. Each metro page searches the whole area around its centre: listings brokers publish openly, rentals landlords and managers list, and sale prices from public records where the county publishes them. Coverage grows area by area.</p>
<ol class="metro-list">${METROS.map((m, i) => `<li class="card"><span class="rank">${i + 1}</span><div><h2><a href="/metros/${m.slug}">${esc(m.short)}</a></h2><p class="muted small">${esc(m.name)} · ${m.states.join(', ')}</p>
<p class="row"><a class="button small" href="/metros/${m.slug}">Buy</a><a class="button small quiet" href="/metros/${m.slug}/rent">Rent</a><a class="button small quiet" href="/metros/${m.slug}/sold">Sold</a></p></div></li>`).join('')}</ol>
<p class="muted small">Outside the US there is no open listing data yet; public sale prices exist for England and Wales and will join when they carry locations.</p></main>`
  return shell({title: 'Homes for sale and rent in the 20 largest US metro areas · Property Manager', description: 'Homes for sale, rentals and recent sale prices in New York, Los Angeles, Chicago, Dallas-Fort Worth, Houston and the rest of the 20 largest US metro areas.', body, footer, active: 'metros', canonical: origin + '/metros'})
}
