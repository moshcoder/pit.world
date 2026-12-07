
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
