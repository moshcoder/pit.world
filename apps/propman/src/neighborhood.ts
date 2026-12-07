import {cached} from './market.ts'
import type {Home} from './homes.ts'

/**
 * What is around a home: public schools (NCES), public transit (nichedb transit, from agency GTFS), everyday
 * places in walking distance (nichedb places, from OpenStreetMap) and the nearest other homes (the app's index).
 * Every part fails on its own and is cached by rounded location, so a page never waits on a slow source for long.
 */
const NICHEDB = 'https://nichedb.dev/api/v1'
const NCES = 'https://nces.ed.gov/opengis/rest/services/K12_School_Locations/EDGE_ADMINDATA_PUBLICSCH_2324/MapServer/1/query'
const WEEK = 7 * 864e5
const km = (aLat: number, aLon: number, bLat: number, bLon: number) => {
  const r = Math.PI / 180, x = (bLon - aLon) * r * Math.cos((aLat + bLat) / 2 * r), y = (bLat - aLat) * r
  return Math.sqrt(x * x + y * y) * 6371
}
/** Minutes on foot at about 4.8 km/h along streets (straight-line distance times 1.3). */
export const walkMinutes = (d: number) => Math.max(1, Math.round(d * 1.3 / 4.8 * 60))
const round = (v: number) => v.toFixed(3)
const within = <T>(p: Promise<T>, ms: number, fallback: T) => Promise.race([p.catch(() => fallback), new Promise<T>(ok => setTimeout(() => ok(fallback), ms))])

export type School = {name: string; level?: string; grades?: string; students?: number; perTeacher?: number; charter: boolean; distance: number; address?: string; phone?: string; district?: string; id: string}
export async function schools(lat: number, lon: number): Promise<School[]> {
  const p = new URLSearchParams({where: "SY_STATUS_TEXT='Currently operational'", geometry: `${round(lon)},${round(lat)}`, geometryType: 'esriGeometryPoint', inSR: '4326', spatialRel: 'esriSpatialRelIntersects', distance: '2400', units: 'esriSRUnit_Meter',
    outFields: 'NCESSCH,SCH_NAME,SCHOOL_LEVEL,GSLO,GSHI,MEMBER,STUTERATIO,CHARTER_TEXT,LSTREET1,LCITY,LSTATE,PHONE,LEA_NAME,LATCOD,LONCOD,VIRTUAL', returnGeometry: 'false', f: 'json', resultRecordCount: '40'})
  const body = await cached(`${NCES}?${p}`, WEEK, 9000)
  // NCES codes: PK, KG, 01..13, or N/M when not reported.
  const grade = (g?: string) => g === 'PK' ? 'Pre-K' : g === 'KG' ? 'K' : g && /^\d{1,2}$/.test(g.trim()) ? String(Number(g)) : undefined
  return ((body?.features ?? []) as any[]).map(f => f.attributes).filter(a => a && a.VIRTUAL !== 'Full Virtual' && typeof a.LATCOD === 'number').map(a => ({
    id: a.NCESSCH, name: a.SCH_NAME, level: a.SCHOOL_LEVEL && !/not (reported|applicable)/i.test(a.SCHOOL_LEVEL) ? a.SCHOOL_LEVEL : undefined, grades: grade(a.GSLO) && grade(a.GSHI) ? (grade(a.GSLO) === grade(a.GSHI) ? grade(a.GSLO) : `${grade(a.GSLO)}–${grade(a.GSHI)}`) : undefined,
    students: a.MEMBER > 0 ? a.MEMBER : undefined, perTeacher: a.STUTERATIO > 0 ? Math.round(a.STUTERATIO * 10) / 10 : undefined, charter: a.CHARTER_TEXT === 'Yes',
    distance: km(lat, lon, a.LATCOD, a.LONCOD), address: [a.LSTREET1, a.LCITY].filter(Boolean).join(', '), phone: a.PHONE || undefined, district: a.LEA_NAME || undefined,
  })).sort((a, b) => a.distance - b.distance).slice(0, 10)
}

export type Station = {name: string; city?: string; stationId?: string; system?: string; mode: string; lines: {name: string; color?: string}[]; distance: number; first?: string; last?: string}
export async function transit(lat: number, lon: number): Promise<{stations: Station[]; stops: Station[]}> {
  const get = async (kind: string, radius: number, limit: number) => {
    const p = new URLSearchParams({collection: 'transit', kind, lat: round(lat), long: round(lon), radius: String(radius), sort: 'distance', limit: String(limit)})
    return ((await cached(`${NICHEDB}/items?${p}`, WEEK)).items ?? []) as any[]
  }
  const parse = (v: unknown) => { if (typeof v === 'string') { try { return JSON.parse(v) } catch { return undefined } } return v }
  const shape = (i: any): Station | null => {
    const d = i.data ?? {}, place = parse(d.place) ?? {}, la = Number(d.lat ?? place.lat), lo = Number(d.lon ?? place.lon)
    if (!Number.isFinite(la) || !Number.isFinite(lo)) return null
    const lines = ((parse(d.lines) ?? parse(d.routes) ?? []) as any[]).map(l => ({name: l.short || l.name || l.route, color: l.color})).filter(l => l.name)
    const seen = new Set<string>(), uniq = lines.filter(l => { const k = l.name.replace(/-[NSEW]$/, ''); if (seen.has(k)) return false; seen.add(k); l.name = k; return true })
    const sched = parse(d.schedule), today = sched?.weekday ?? sched?.monday ?? Object.values(sched ?? {})[0]
    const first = Array.isArray(today) ? today.map((x: any) => x.first).filter(Boolean).sort()[0] : undefined
    const last = Array.isArray(today) ? today.map((x: any) => x.last).filter(Boolean).sort().at(-1) : undefined
    return {name: d.name ?? i.title, city: typeof d.city === 'string' ? d.city : undefined, stationId: typeof d.stationId === 'string' ? d.stationId : undefined, system: d.system ?? d.agency, mode: d.mode ?? (i.kind === 'transit-station' ? 'rail' : 'bus'), lines: uniq.slice(0, 12), distance: km(lat, lon, la, lo), first, last}
  }
  const [st, sp] = await Promise.all([get('transit-station', 4, 5).catch(() => []), get('transit-stop', 0.8, 30).catch(() => [])])
  const stations = st.map(shape).filter(Boolean) as Station[]
  // Stops are listed one per stop name, with every route that serves any of its platforms.
  const byName = new Map<string, Station>()
  for (const s of sp.map(shape).filter(Boolean) as Station[]) {
    const k = `${s.system}|${s.name}`, prev = byName.get(k)
    if (!prev) byName.set(k, s)
    else { for (const l of s.lines) if (!prev.lines.some(x => x.name === l.name)) prev.lines.push(l); prev.distance = Math.min(prev.distance, s.distance) }
  }
  return {stations: stations.sort((a, b) => a.distance - b.distance), stops: [...byName.values()].sort((a, b) => a.distance - b.distance).slice(0, 10)}
}

/** Everyday places within a 10-minute walk (800 m), counted by category, and our score from them. */
export const CATEGORIES: {key: string; label: string; weight: number; enough: number}[] = [
  {key: 'grocery', label: 'Groceries', weight: 3, enough: 3}, {key: 'restaurant', label: 'Restaurants', weight: 2, enough: 10}, {key: 'cafe', label: 'Cafes', weight: 1, enough: 4},
  {key: 'park', label: 'Parks', weight: 2, enough: 2}, {key: 'school', label: 'Schools', weight: 1, enough: 2}, {key: 'pharmacy', label: 'Pharmacies', weight: 1, enough: 1},
  {key: 'health', label: 'Doctors and clinics', weight: 1, enough: 2}, {key: 'shopping', label: 'Shops', weight: 1, enough: 5}, {key: 'bank', label: 'Banks', weight: 0.5, enough: 1},
  {key: 'library', label: 'Libraries', weight: 0.5, enough: 1}, {key: 'fitness', label: 'Gyms', weight: 0.5, enough: 1}, {key: 'entertainment', label: 'Entertainment', weight: 0.5, enough: 1},
  {key: 'bar', label: 'Bars', weight: 0.5, enough: 3},
]
export type Walk = {score: number; label: string; counts: Record<string, number>; transitStops: number}
export function walkScore(counts: Record<string, number>, transitStops: number): Walk {
  const parts = [...CATEGORIES.map(c => ({w: c.weight, v: Math.min(1, (counts[c.key] ?? 0) / c.enough)})), {w: 2, v: Math.min(1, transitStops / 6)}]
  const score = Math.round(100 * parts.reduce((s, p) => s + p.w * p.v, 0) / parts.reduce((s, p) => s + p.w, 0))
  const label = score >= 90 ? 'Everything on foot' : score >= 70 ? 'Very walkable' : score >= 50 ? 'Walkable' : score >= 25 ? 'Some errands on foot' : 'A car helps'
  return {score, label, counts, transitStops}
}
export async function places(lat: number, lon: number, transitStops: number): Promise<Walk | null> {
  const counts: Record<string, number> = {}
  const results = await Promise.all(CATEGORIES.map(async c => {
    const p = new URLSearchParams({collection: 'places', tags: `category:${c.key}`, lat: round(lat), long: round(lon), radius: '0.8', limit: '100'})
    const body = await cached(`${NICHEDB}/items?${p}`, WEEK).catch(() => null)
    if (!body || !Array.isArray(body.items)) return false
    counts[c.key] = body.items.length
    return true
  }))
  // No places data for this area (or nichedb unreachable): say nothing rather than score an empty map.
  if (!results.some(Boolean) || !Object.values(counts).some(n => n > 0)) return null
  return walkScore(counts, transitStops)
}

export type Nearby = {home: Home; distance: number}
export function nearbyHomes(h: Home, pool: Home[], limit = 12): Nearby[] {
  if (h.lat == null || h.lon == null) return []
  return pool.filter(x => x.id !== h.id && x.lat != null && x.lon != null && Math.abs(x.lat - h.lat!) < 0.03 && Math.abs(x.lon - h.lon!) < 0.04)
    .map(home => ({home, distance: km(h.lat!, h.lon!, home.lat!, home.lon!)})).filter(n => n.distance <= 2).sort((a, b) => a.distance - b.distance).slice(0, limit)
}

export type Area = {schools: School[]; transit: {stations: Station[]; stops: Station[]}; walk: Walk | null; nearby: Nearby[]}
/** Everything around one home, each source bounded to a few seconds. */
export async function area(h: Home, pool: Home[] = []): Promise<Area | null> {
  if (h.lat == null || h.lon == null || !h.precise) return null
  // All three in parallel; walkability is scored once the transit stops are known.
  const [sc, tr, w] = await Promise.all([within(schools(h.lat, h.lon), 2500, []), within(transit(h.lat, h.lon), 2500, {stations: [], stops: []}), within(places(h.lat, h.lon, 0), 2500, null)])
  const walk = w ? walkScore(w.counts, tr.stops.length) : null
  return {schools: sc, transit: tr, walk, nearby: nearbyHomes(h, pool)}
}
