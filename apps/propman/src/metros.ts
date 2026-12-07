/**
 * The 20 largest US metropolitan areas by population, in rank order (Census Bureau metro estimates).
 * Each is searched as a box around its centre; km is the half-width, sized to the metro's spread.
 */
export type Metro = {slug: string; name: string; short: string; states: string[]; lat: number; lon: number; km: number}

export const METROS: Metro[] = [
  {slug: 'new-york', name: 'New York-Newark-Jersey City', short: 'New York', states: ['NY', 'NJ', 'PA'], lat: 40.75, lon: -73.98, km: 55},
  {slug: 'los-angeles', name: 'Los Angeles-Long Beach-Anaheim', short: 'Los Angeles', states: ['CA'], lat: 33.95, lon: -118.2, km: 60},
  {slug: 'chicago', name: 'Chicago-Naperville-Elgin', short: 'Chicago', states: ['IL', 'IN', 'WI'], lat: 41.85, lon: -87.85, km: 60},
  {slug: 'dallas-fort-worth', name: 'Dallas-Fort Worth-Arlington', short: 'Dallas-Fort Worth', states: ['TX'], lat: 32.8, lon: -97.03, km: 70},
  {slug: 'houston', name: 'Houston-Pasadena-The Woodlands', short: 'Houston', states: ['TX'], lat: 29.78, lon: -95.4, km: 65},
  {slug: 'atlanta', name: 'Atlanta-Sandy Springs-Roswell', short: 'Atlanta', states: ['GA'], lat: 33.8, lon: -84.4, km: 65},
  {slug: 'washington-dc', name: 'Washington-Arlington-Alexandria', short: 'Washington, DC', states: ['DC', 'VA', 'MD', 'WV'], lat: 38.9, lon: -77.1, km: 60},
  {slug: 'philadelphia', name: 'Philadelphia-Camden-Wilmington', short: 'Philadelphia', states: ['PA', 'NJ', 'DE', 'MD'], lat: 39.95, lon: -75.2, km: 55},
  {slug: 'miami', name: 'Miami-Fort Lauderdale-West Palm Beach', short: 'Miami', states: ['FL'], lat: 26.2, lon: -80.25, km: 70},
  {slug: 'phoenix', name: 'Phoenix-Mesa-Chandler', short: 'Phoenix', states: ['AZ'], lat: 33.45, lon: -112.05, km: 60},
  {slug: 'boston', name: 'Boston-Cambridge-Newton', short: 'Boston', states: ['MA', 'NH'], lat: 42.4, lon: -71.15, km: 55},
  {slug: 'riverside', name: 'Riverside-San Bernardino-Ontario', short: 'Inland Empire', states: ['CA'], lat: 34.0, lon: -117.3, km: 60},
  // The whole Bay Area (the San Francisco-Oakland and San Jose metros, Marin to Santa Cruz): the site's home market.
  {slug: 'san-francisco', name: 'San Francisco Bay Area: San Francisco, Oakland, San Jose', short: 'SF Bay Area', states: ['CA'], lat: 37.65, lon: -122.15, km: 80},
  {slug: 'detroit', name: 'Detroit-Warren-Dearborn', short: 'Detroit', states: ['MI'], lat: 42.45, lon: -83.2, km: 55},
  {slug: 'seattle', name: 'Seattle-Tacoma-Bellevue', short: 'Seattle', states: ['WA'], lat: 47.5, lon: -122.3, km: 55},
  {slug: 'minneapolis', name: 'Minneapolis-St. Paul-Bloomington', short: 'Minneapolis-St. Paul', states: ['MN', 'WI'], lat: 44.97, lon: -93.2, km: 55},
  {slug: 'tampa', name: 'Tampa-St. Petersburg-Clearwater', short: 'Tampa', states: ['FL'], lat: 27.95, lon: -82.5, km: 55},
  {slug: 'san-diego', name: 'San Diego-Chula Vista-Carlsbad', short: 'San Diego', states: ['CA'], lat: 32.85, lon: -117.1, km: 45},
  {slug: 'denver', name: 'Denver-Aurora-Centennial', short: 'Denver', states: ['CO'], lat: 39.72, lon: -104.95, km: 50},
  {slug: 'orlando', name: 'Orlando-Kissimmee-Sanford', short: 'Orlando', states: ['FL'], lat: 28.5, lon: -81.35, km: 50},
]

export const metro = (slug: unknown) => METROS.find(m => m.slug === slug)

/** west,south,east,north around the metro's centre. */
export function bbox(m: Metro) {
  const dLat = m.km / 111, dLon = m.km / (111 * Math.cos(m.lat * Math.PI / 180))
  return [m.lon - dLon, m.lat - dLat, m.lon + dLon, m.lat + dLat].map(v => v.toFixed(4)).join(',')
}

export const inBox = (m: Metro, lat?: number, lon?: number) => {
  if (lat == null || lon == null) return false
  const [w, s, e, n] = bbox(m).split(',').map(Number)
  return lat >= s && lat <= n && lon >= w && lon <= e
}

/** The market the site opens on. */
export const HOME_METRO = 'san-francisco'
