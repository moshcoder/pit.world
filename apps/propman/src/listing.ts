import {esc} from './core.ts'

/**
 * A published unit as an OpenListing document (logicsrc.com/docs/openlisting)
 * with the OpenProperty profile. The street address is never included:
 * location precision is postal_code, so an occupied home is not pinned.
 */
const iso = (v: unknown) => v ? new Date(v as string).toISOString() : undefined
const drop = <T extends Record<string, unknown>>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null && v !== '')) as T

export const listingUrl = (origin: string, id: string) => `${origin}/listings/${id}`
export function titleOf(r: any) {
  if (r.title) return r.title
  const what = r.kind === 'commercial' || r.use === 'commercial' ? 'Commercial space' : r.bedrooms === 0 ? 'Studio' : r.bedrooms ? `${r.bedrooms}-bedroom ${r.kind ?? 'home'}` : (r.kind ?? 'Property')
  const how = r.offer_type === 'sale' ? 'for sale' : r.offer_type === 'lease' ? 'for lease' : 'to rent'
  return `${what[0].toUpperCase()}${what.slice(1)} ${how}${r.city ? ' in ' + r.city : ''}`
}

export function openListing(origin: string, r: any) {
  return drop({
    type: 'logicsrc.openlisting', version: '0.1', id: listingUrl(origin, r.id), updated_at: iso(r.updated_at),
    seller: drop({name: r.seller, kind: 'landlord', web: origin, contact: r.contact}),
    offer: drop({
      type: r.offer_type, status: r.status,
      price: drop({amount: r.price, currency: 'USD', per: r.offer_type === 'sale' ? undefined : 'month'}),
      available_from: r.available_from, closed_at: iso(r.closed_at),
    }),
    subject: drop({
      type: 'property', title: titleOf(r), description: r.description,
      property: drop({
        kind: r.use === 'commercial' && ['house', 'apartment', 'condo', 'townhouse', 'room'].includes(r.kind) ? 'commercial' : r.kind,
        bedrooms: r.bedrooms, bathrooms: r.bathrooms,
        floor_area: r.floor_area ? {value: r.floor_area, unit: 'sqft'} : undefined, year_built: r.year_built,
      }),
    }),
    location: drop({locality: r.city, region: r.region, country: r.country, postal_code: r.postal_code, precision: r.postal_code ? 'postal_code' : r.city ? 'locality' : 'region'}),
    license: 'CC-BY-4.0',
  })
}

export function openIndex(origin: string, rows: any[]) {
  return {
    type: 'logicsrc.openlisting.index', version: '0.1',
    seller: {name: 'Property Manager on pit.world', web: origin},
    updated_at: iso(rows[0]?.updated_at) ?? new Date().toISOString(),
    listings: rows.map(r => ({id: listingUrl(origin, r.id), updated_at: iso(r.updated_at), offer: r.offer_type, subject: 'property', status: r.status})),
  }
}

const money = (r: any) => '$' + Number(r.price).toLocaleString('en-US', {maximumFractionDigits: 0}) + (r.offer_type === 'sale' ? '' : '/mo')
const facts = (r: any) => [r.bedrooms === 0 ? 'Studio' : r.bedrooms != null ? `${r.bedrooms} bd` : '', r.bathrooms != null ? `${r.bathrooms} ba` : '', r.floor_area ? `${Number(r.floor_area).toLocaleString('en-US')} sqft` : '', r.year_built ? `built ${r.year_built}` : ''].filter(Boolean).join(' · ')
const where = (r: any) => [r.city, r.region, r.postal_code].filter(Boolean).join(', ')
const STATUS: Record<string, string> = {available: 'Available', pending: 'Pending', closed: 'No longer available', withdrawn: 'Withdrawn'}

function page(title: string, description: string, body: string, footer: string, head = '') {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}">
<link rel="stylesheet" href="/style.css"><link rel="icon" href="/icon.svg" type="image/svg+xml"><meta name="theme-color" content="#16302b">${head}</head>
<body class="public"><header class="bar"><a class="brand" href="/"><img src="/icon.svg" alt="" width="28" height="28">Property Manager</a><nav><a href="/listings">Listings</a><a href="/help.html">Help</a><a class="button" href="/">Open the app</a></nav></header>
<main>${body}</main>${footer}</body></html>`
}

export function listingsPage(origin: string, rows: any[], footer: string) {
  const open = rows.filter(r => r.status === 'available' || r.status === 'pending')
  const cards = open.map(r => `<a class="card listing" href="/listings/${r.id}"><span class="tag">${esc(r.use)} · ${esc(r.offer_type)}</span><strong>${esc(titleOf(r))}</strong><span class="price">${esc(money(r))}</span><span class="muted">${esc(facts(r))}</span><span class="muted">${esc(where(r))}</span></a>`).join('')
  return page('Homes and commercial space to rent, lease or buy · Property Manager', 'Listings published directly by the landlords who manage them on Property Manager. Each one is an OpenListing file other directories may read.',
    `<h1>Listings</h1><p class="lede">Published directly by the landlords who manage them here. No agents in between, and each listing is an <a href="https://logicsrc.com/docs/openlisting">OpenListing</a> file that any directory may read from <a href="/.well-known/openlisting.json">this index</a>.</p>
${cards ? `<div class="grid">${cards}</div>` : '<p class="empty">Nothing is listed right now. Landlords publish a vacant unit from the app in one step.</p>'}`, footer)
}

export function listingPage(origin: string, r: any, footer: string) {
  const title = titleOf(r), doc = openListing(origin, r)
  const ld = {'@context': 'https://schema.org', '@type': 'Offer', name: title, price: r.price, priceCurrency: 'USD', availability: r.status === 'available' ? 'https://schema.org/InStock' : 'https://schema.org/SoldOut', url: doc.id, description: r.description || undefined, areaServed: where(r) || undefined}
  const contact = r.contact ? `<a class="button" href="${esc(r.contact)}" rel="nofollow noopener">Contact ${esc(r.seller)}</a>` : `<p class="muted">Listed by ${esc(r.seller)}. This landlord has not published a contact link yet.</p>`
  return page(`${title} · ${money(r)}`, `${title}. ${facts(r)}. ${where(r)}. Listed by the landlord on Property Manager.`,
    `<p><a href="/listings">← All listings</a></p><article class="card detail"><span class="tag ${esc(r.status)}">${esc(STATUS[r.status] ?? r.status)} · ${esc(r.use)} · ${esc(r.offer_type)}</span>
<h1>${esc(title)}</h1><p class="price">${esc(money(r))}</p><p>${esc(facts(r))}</p><p class="muted">${esc(where(r))}${r.available_from ? ' · available from ' + esc(r.available_from) : ''}</p>
${r.description ? `<p class="description">${esc(r.description)}</p>` : ''}${r.status === 'available' ? contact : ''}
<p class="muted small">The exact address is shared by the landlord, not published. Listed by ${esc(r.seller)} (landlord). <a href="/listings/${r.id}.json">OpenListing file</a></p></article>`,
    footer, `<link rel="alternate" type="application/json" href="/listings/${r.id}.json"><script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>`)
}
