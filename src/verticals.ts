/**
 * The tabs above the results: All (the web search in search.ts), Images,
 * Videos, Music, Live, Shopping, News, Books, Podcasts, Blogs, Places and
 * Scholar. Images, videos, shopping, news, places and scholar come from Google
 * through Serper's own endpoints; Music is a web search kept to music sites;
 * Live is a video search for streams. Scholar falls back to OpenAlex (free, no
 * key). Our own directories answer where we have
 * one: Blogs from rssamplifier.com, Podcasts from p0dcasters.com. Books come
 * from Open Library (free, no key). News falls back to rssamplifier.com's
 * newsrooms when Google is not configured or does not answer. Every one is
 * asked by pit.world, never by the visitor's browser. Our own live and
 * on-demand video (promoted.ts) sits on top of Videos, Music and Live.
 */
import { Cache, normalizeQuery, SearchUnavailable, type Keys } from './search.js'
import { makeSnippet } from './snippet.js'
import { bookReader, embedFor, peertubeEmbed, previewPlayer, readableScans, showPage, type Player } from './players.js'

type Fetch = typeof fetch

import { ALL_LANGUAGES, inLanguage, languageOf } from './language.js'
import { GAME_SITES, searchGames, type GameSite } from './game-sites.js'

export type Vertical = 'web' | 'images' | 'videos' | 'music' | 'live' | 'shopping' | 'news' | 'books' | 'podcasts' | 'blogs' | 'places' | 'scholar' | 'mcps' | 'social' | 'groups' | 'games'

export const VERTICALS: Array<{ id: Vertical; label: string }> = [
  { id: 'web', label: 'All' },
  { id: 'groups', label: 'Groups' },
  { id: 'games', label: 'Games' },
  { id: 'images', label: 'Images' },
  { id: 'videos', label: 'Videos' },
  { id: 'music', label: 'Music' },
  { id: 'live', label: 'Live' },
  { id: 'shopping', label: 'Shopping' },
  { id: 'news', label: 'News' },
  { id: 'books', label: 'Books' },
  { id: 'podcasts', label: 'Podcasts' },
  { id: 'blogs', label: 'Blogs' },
  { id: 'places', label: 'Places' },
  { id: 'scholar', label: 'Scholar' },
  { id: 'mcps', label: 'MCPs' },
  { id: 'social', label: 'Social' },
]

/**
 * The tabs only Google answers (through Serper); without a Serper key they say so instead of guessing.
 * Images, Videos and Live are not here: they fall back to open indexes (Wikimedia Commons, PeerTube, the Internet Archive).
 */
type SerperVertical = Exclude<Vertical, 'web' | 'books' | 'podcasts' | 'blogs' | 'mcps' | 'social' | 'groups' | 'games'>

export function parseVertical(value: string | undefined | null): Vertical {
  return VERTICALS.some((v) => v.id === value) ? (value as Vertical) : 'web'
}

/** A picture, a video, a product, a book, a show, a post or a place. `thumbnail` is a URL we may fetch for the visitor (see /img), or a data: URI. */
export type Media = {
  url: string
  title: string
  host: string
  thumbnail?: string
  description?: string
  duration?: string
  date?: string
  channel?: string
  width?: number
  height?: number
  /** MCPs: the address a client connects to. `url` is where we found it, since an endpoint is nothing to a browser. */
  endpoint?: string
  /** Shopping: as the shop wrote it, "$12.99". */
  price?: string
  rating?: number
  reviews?: number
  /** Books: the authors; podcasts: who makes it; scholar: where it was published. */
  author?: string
  /** Places: the street address. */
  address?: string
  /** One more short fact: "41 episodes · weekly", "35 editions", "Cited by 120". */
  extra?: string
  /** Play, listen or read in the results (players.ts); loaded only when the visitor presses the button. */
  player?: Player
}

/** `{ player }` when the address is one of the fixed embeddable players, else nothing (keeps rows without one unchanged). */
const playable = (url: string): { player?: Player } => {
  const player = embedFor(url)
  return player ? { player } : {}
}

export type MediaProvider = 'pit' | 'nichedb' | 'serper' | 'rssamplifier' | 'p0dcasters' | 'openlibrary' | 'openalex' | 'commons' | 'peertube' | 'archive' | 'gdelt' | 'itunes' | 'osm' | 'usenet'

export type MediaResult = {
  query: string
  vertical: Exclude<Vertical, 'web'>
  provider: MediaProvider
  hits: Media[]
  /** Blogs: the blogs themselves (their rssamplifier.com pages), beside the posts in `hits`. */
  sites?: Media[]
  /** Rows left out for being in another language. */
  hidden?: number
  /** Nothing was in the asked-for language, so these are in any. */
  allLanguages?: boolean
  cached: boolean
}

/** Tabs of written rows, whose language can be read. Pictures, products, places and servers are not filtered; books and papers ask their source. */
const READ_FOR_LANGUAGE = new Set<Vertical>(['news', 'blogs', 'podcasts', 'videos', 'live', 'social'])

/** Where each provider's results come from, as the page says it. */
export const MEDIA_SOURCES: Record<MediaProvider, string> = {
  pit: 'pit.world index',
  nichedb: 'the open product graph (nichedb.dev/products: what shops state on their own pages)',
  serper: 'the Google index',
  rssamplifier: 'the RSS Amplifier directory (rssamplifier.com)',
  p0dcasters: 'the p0dcasters.com directory',
  openlibrary: 'Open Library',
  openalex: 'OpenAlex',
  commons: 'Wikimedia Commons',
  peertube: 'PeerTube (Sepia Search) and the Internet Archive',
  archive: 'the Internet Archive',
  gdelt: 'the GDELT Project',
  itunes: 'the iTunes Search API',
  osm: 'OpenStreetMap (Nominatim; © OpenStreetMap contributors, ODbL)',
  usenet: 'our own newsgroups (social.<name>.pit.world)',
}

export const MUSIC_SITES = ['bandcamp.com', 'soundcloud.com', 'open.spotify.com', 'music.apple.com', 'music.youtube.com', 'audiomack.com', 'mixcloud.com']

/**
 * Thumbnail hosts /img will fetch on a visitor's behalf. A fixed list, so the
 * proxy can't be pointed anywhere else (no internal addresses, no open relay).
 */
const THUMB_HOSTS = [
  /^encrypted-tbn\d\.gstatic\.com$/,
  /^i\.ytimg\.com$/,
  /^i\d?\.vimeocdn\.com$/,
  /^i\.vimeocdn\.com$/,
  /^tbn\d\.gstatic\.com$/,
  // Open Library covers: covers.openlibrary.org redirects to archive.org, which redirects to an ia<N> node.
  /^covers\.openlibrary\.org$/,
  /^archive\.org$/,
  /^ia\d+\.us\.archive\.org$/,
  // Wikimedia Commons thumbnails (the Images tab without Google).
  /^upload\.wikimedia\.org$/,
  /^thumb\.wikimedia\.org$/,
  // iTunes artwork (the Music tab without Google).
  /^is\d-ssl\.mzstatic\.com$/,
]

export function thumbAllowed(raw: string): URL | null {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    return THUMB_HOSTS.some((re) => re.test(url.hostname)) ? url : null
  } catch {
    return null
  }
}

/** How a thumbnail is put on the page: inline when it already is data, via /img when allowed, otherwise not at all. */
export function thumbSrc(raw: string | undefined): string | null {
  if (!raw) return null
  if (/^data:image\/(jpeg|png|gif|webp);base64,[A-Za-z0-9+/=]+$/.test(raw) && raw.length < 64_000) return raw
  if (/^\/img\?u=[^&]+&s=[A-Za-z0-9_-]+$/.test(raw)) return raw
  return thumbAllowed(raw) ? `/img?u=${encodeURIComponent(raw)}` : null
}

const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '')
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)
const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : str(v) || undefined)
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
const httpUrl = (v: unknown) => (/^https?:\/\//i.test(str(v)) ? str(v) : '')

/** rssamplifier.com hands back feed titles as the feed wrote them, entities and all; the page escapes on output. */
export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (whole, name: string) => {
    const n = name.toLowerCase()
    if (n.startsWith('#x')) return safeChar(parseInt(n.slice(2), 16), whole)
    if (n.startsWith('#')) return safeChar(parseInt(n.slice(1), 10), whole)
    return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' } as Record<string, string>)[n] ?? whole
  })
}

function safeChar(code: number, fallback: string): string {
  return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : fallback
}

export function parseSerperImages(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.images) ? body.images : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link)
    if (!url) return []
    return [
      {
        url,
        title: str(r?.title) || host(url),
        host: str(r?.domain) || host(url),
        thumbnail: str(r?.thumbnailUrl) || undefined,
        width: typeof r?.imageWidth === 'number' ? r.imageWidth : undefined,
        height: typeof r?.imageHeight === 'number' ? r.imageHeight : undefined,
      },
    ]
  })
}

export function parseSerperVideos(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.videos) ? body.videos : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link)
    if (!url) return []
    return [
      {
        url,
        title: str(r?.title) || host(url),
        host: str(r?.source) || host(url),
        thumbnail: str(r?.imageUrl) || undefined,
        description: str(r?.snippet) || undefined,
        duration: str(r?.duration) || undefined,
        date: str(r?.date) || undefined,
        channel: str(r?.channel) || undefined,
        ...playable(url),
      },
    ]
  })
}

export function parseSerperWeb(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.organic) ? body.organic : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link)
    if (!url) return []
    return [{ url, title: str(r?.title) || host(url), host: host(url), description: str(r?.snippet) || undefined, date: str(r?.date) || undefined, ...playable(url) }]
  })
}

export function parseSerperShopping(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.shopping) ? body.shopping : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link)
    if (!url) return []
    return [
      {
        url,
        title: str(r?.title) || host(url),
        host: str(r?.source) || host(url),
        thumbnail: str(r?.imageUrl) || undefined,
        price: str(r?.price) || undefined,
        rating: num(r?.rating),
        reviews: num(r?.ratingCount),
        extra: str(r?.delivery) || undefined,
      },
    ]
  })
}

export function parseSerperNews(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.news) ? body.news : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link)
    if (!url) return []
    return [
      {
        url,
        title: str(r?.title) || host(url),
        host: host(url),
        thumbnail: str(r?.imageUrl) || undefined,
        description: str(r?.snippet) || undefined,
        date: str(r?.date) || undefined,
        channel: str(r?.source) || undefined,
      },
    ]
  })
}

/** A place links to its own site, else to OpenStreetMap at its pin, never to a Google Maps page. */
export function parseSerperPlaces(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.places) ? body.places : []
  return rows.flatMap((r) => {
    const lat = num(r?.latitude)
    const lon = num(r?.longitude)
    const site = httpUrl(r?.website)
    const osm = lat !== undefined && lon !== undefined ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}` : ''
    const url = site || osm
    const title = str(r?.title)
    if (!url || !title) return []
    return [
      {
        url,
        title,
        host: site ? host(url) : 'openstreetmap.org',
        address: str(r?.address) || undefined,
        channel: str(r?.category) || undefined,
        rating: num(r?.rating),
        reviews: num(r?.ratingCount),
        extra: str(r?.phoneNumber) || undefined,
      },
    ]
  })
}

export function parseSerperScholar(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.organic) ? body.organic : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.link) || httpUrl(r?.pdfUrl)
    if (!url) return []
    const cited = num(r?.citedBy)
    return [
      {
        url,
        title: str(r?.title) || host(url),
        host: host(url),
        description: str(r?.snippet) || undefined,
        author: str(r?.publicationInfo) || undefined,
        date: num(r?.year) || str(r?.year) ? String(r.year) : undefined,
        extra: cited ? `Cited by ${cited.toLocaleString('en-US')}` : undefined,
      },
    ]
  })
}

/** OpenAlex /works (free, no key): Scholar when Google is not configured or does not answer. */
export function parseOpenAlex(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.results) ? body.results : []
  return rows.flatMap((w) => {
    const url = httpUrl(w?.doi) || httpUrl(w?.primary_location?.landing_page_url) || httpUrl(w?.id)
    const title = str(w?.display_name)
    if (!url || !title) return []
    const authors: string[] = Array.isArray(w?.authorships) ? w.authorships.map((a: any) => str(a?.author?.display_name)).filter(Boolean) : []
    const venue = str(w?.primary_location?.source?.display_name)
    const cited = num(w?.cited_by_count)
    const year = num(w?.publication_year)
    return [
      {
        url,
        title,
        host: host(url),
        description: abstract(w?.abstract_inverted_index) || undefined,
        author: [authors.slice(0, 3).join(', ') + (authors.length > 3 ? ' et al.' : ''), venue].filter(Boolean).join(' - ') || undefined,
        date: year ? String(year) : undefined,
        extra: cited ? `Cited by ${cited.toLocaleString('en-US')}` : undefined,
      },
    ]
  })
}

/** OpenAlex ships an abstract as { word: [positions] }; the first forty words are plenty for a snippet. */
function abstract(index: unknown): string {
  if (!index || typeof index !== 'object') return ''
  const words: string[] = []
  let longer = false
  for (const [word, positions] of Object.entries(index as Record<string, unknown>)) {
    if (!Array.isArray(positions)) continue
    for (const p of positions) {
      if (typeof p !== 'number' || p < 0) continue
      if (p < 40) words[p] = word
      else longer = true
    }
  }
  const text = words.filter(Boolean).join(' ')
  return text ? `${text}${longer ? '…' : ''}` : ''
}

/** Open Library's search.json: one row per work. Covers go through /img like every other picture. */
export function parseOpenLibrary(body: any): Media[] {
  const docs: any[] = Array.isArray(body?.docs) ? body.docs : []
  return docs.flatMap((d) => {
    const key = str(d?.key)
    const title = str(d?.title)
    if (!/^\/works\/OL\d+W$/.test(key) || !title) return []
    const authors: string[] = Array.isArray(d?.author_name) ? d.author_name.filter((a: unknown) => typeof a === 'string') : []
    const cover = num(d?.cover_i)
    const editions = num(d?.edition_count)
    const year = num(d?.first_publish_year)
    const first = Array.isArray(d?.first_sentence) ? str(d.first_sentence[0]) : str(d?.first_sentence)
    return [
      {
        url: `https://openlibrary.org${key}`,
        description: first || undefined,
        title,
        host: 'openlibrary.org',
        author: authors.slice(0, 3).join(', ') || undefined,
        date: year ? String(year) : undefined,
        thumbnail: cover && cover > 0 ? `https://covers.openlibrary.org/b/id/${Math.trunc(cover)}-M.jpg` : undefined,
        extra: editions ? `${editions.toLocaleString('en-US')} edition${editions === 1 ? '' : 's'}` : undefined,
      },
    ]
  })
}

/** Works Open Library says anyone may read (`ebook_access: public`), with the scans it lists for each, by work URL. */
export function openLibraryScans(body: any): Map<string, string[]> {
  const docs: any[] = Array.isArray(body?.docs) ? body.docs : []
  const out = new Map<string, string[]>()
  for (const d of docs) {
    const key = str(d?.key)
    if (!/^\/works\/OL\d+W$/.test(key) || d?.ebook_access !== 'public' || !Array.isArray(d?.ia)) continue
    const ids = d.ia.filter((i: unknown) => typeof i === 'string')
    if (ids.length) out.set(`https://openlibrary.org${key}`, ids)
  }
  return out
}

/** p0dcasters.com /api/search: shows, each linked to its p0dcasters page (which links the publisher and the feed). */
export function parseP0dcasters(body: any): Media[] {
  const shows: any[] = Array.isArray(body?.shows) ? body.shows : []
  return shows.flatMap((s) => {
    const url = httpUrl(s?.page) || httpUrl(s?.site)
    const title = str(s?.title)
    if (!url || !title) return []
    const episodes = num(s?.episodes)
    return [
      {
        url,
        title,
        host: str(s?.host) || host(url),
        thumbnail: str(s?.image) || undefined,
        description: str(s?.description) || undefined,
        author: str(s?.author) || undefined,
        channel: str(s?.category) || undefined,
        date: day(s?.newestAt),
        extra: [episodes ? `${episodes.toLocaleString('en-US')} episodes` : '', str(s?.cadence)].filter(Boolean).join(' · ') || undefined,
        ...(showPage(url) && episodes !== 0 ? { player: { kind: 'episodes', show: showPage(url)!, host: str(s?.host) || 'p0dcasters.com' } as Player } : {}),
      },
    ]
  })
}

/** rssamplifier.com /api/search: `posts` (the writing, linked to the original) and the feeds themselves. A feed listed twice repeats a post. */
export function parseRssAmplifier(body: any): { posts: Media[]; sites: Media[] } {
  const rawPosts: any[] = Array.isArray(body?.posts) ? body.posts : []
  const seen = new Set<string>()
  const posts = rawPosts.flatMap((p) => {
    const url = httpUrl(p?.url)
    if (!url || seen.has(url)) return []
    seen.add(url)
    return [
      {
        url,
        title: decodeEntities(str(p?.title)) || host(url),
        host: host(url),
        description: decodeEntities(str(p?.summary)) || undefined,
        channel: decodeEntities(str(p?.blog)) || undefined,
        date: day(p?.publishedAt),
      },
    ]
  })
  const feeds: any[] = Array.isArray(body?.blogs) ? body.blogs : Array.isArray(body?.news) ? body.news : []
  const sites = feeds.flatMap((b) => {
    const url = httpUrl(b?.page)
    const title = decodeEntities(str(b?.title))
    if (!url || !title) return []
    return [{ url, title, host: 'rssamplifier.com', description: decodeEntities(str(b?.description)) || undefined }]
  })
  return { posts, sites }
}

/** Wikimedia Commons file search (generator=search, namespace 6, with imageinfo): free pictures, linked to their Commons page. */
export function parseCommonsImages(body: any): Media[] {
  const pages: any[] = body?.query?.pages ? Object.values(body.query.pages) : []
  return pages
    .sort((a, b) => (num(a?.index) ?? 0) - (num(b?.index) ?? 0))
    .flatMap((p) => {
      const info = Array.isArray(p?.imageinfo) ? p.imageinfo[0] : null
      const url = httpUrl(info?.descriptionurl)
      if (!url || !/^image\//.test(str(info?.mime))) return []
      const title = str(p?.title).replace(/^File:/i, '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ')
      return [
        {
          url,
          title: title || 'Wikimedia Commons file',
          host: 'commons.wikimedia.org',
          thumbnail: httpUrl(info?.thumburl) || undefined,
          width: num(info?.width),
          height: num(info?.height),
        },
      ]
    })
}

/** PeerTube's Sepia Search (sepiasearch.org, every federated instance): videos and live streams. */
export function parseSepia(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.data) ? body.data : []
  return rows.flatMap((v) => {
    const url = httpUrl(v?.url)
    const title = str(v?.name)
    if (!url || !title || v?.nsfw === true) return []
    const seconds = num(v?.duration)
    return [
      {
        url,
        title,
        host: str(v?.channel?.host) || host(url),
        description: str(v?.description).replace(/\s+/g, ' ') || undefined,
        duration: v?.isLive ? 'LIVE' : seconds ? clock(seconds) : undefined,
        date: day(v?.publishedAt),
        channel: str(v?.channel?.displayName) || str(v?.account?.displayName) || undefined,
        ...(peertubeEmbed(url) ? { player: peertubeEmbed(url)! } : {}),
      },
    ]
  })
}

/** Internet Archive advancedsearch (mediatype:movies): thumbnails from archive.org/services/img, which /img may fetch. */
export function parseArchiveMovies(body: any): Media[] {
  const docs: any[] = Array.isArray(body?.response?.docs) ? body.response.docs : []
  return docs.flatMap((d) => {
    const id = str(d?.identifier)
    const title = str(Array.isArray(d?.title) ? d.title[0] : d?.title)
    if (!/^[A-Za-z0-9._-]{1,100}$/.test(id) || !title) return []
    const description = str(Array.isArray(d?.description) ? d.description[0] : d?.description)
      .replace(/<[^>]*>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return [
      {
        url: `https://archive.org/details/${id}`,
        title,
        host: 'archive.org',
        thumbnail: `https://archive.org/services/img/${id}`,
        description: description || undefined,
        date: day(d?.date) ?? (num(d?.year) ? String(d.year) : undefined),
        channel: str(Array.isArray(d?.creator) ? d.creator[0] : d?.creator) || undefined,
        ...playable(`https://archive.org/details/${id}`),
      },
    ]
  })
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.trunc(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/** Two lists, alternating, without repeats. */
function interleave(a: Media[], b: Media[]): Media[] {
  const out: Media[] = []
  const seen = new Set<string>()
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    for (const m of [a[i], b[i]]) {
      if (m && !seen.has(m.url)) {
        seen.add(m.url)
        out.push(m)
      }
    }
  }
  return out
}

/** GDELT DOC 2.0 artlist: news articles from around the world, newest first. */
export function parseGdelt(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.articles) ? body.articles : []
  return rows.flatMap((a) => {
    const url = httpUrl(a?.url)
    const title = str(a?.title)
    if (!url || !title) return []
    const seen = /^(\d{4})(\d{2})(\d{2})T/.exec(str(a?.seendate))
    return [{ url, title, host: str(a?.domain) || host(url), thumbnail: httpUrl(a?.socialimage) || undefined, date: seen ? `${seen[1]}-${seen[2]}-${seen[3]}` : undefined, channel: str(a?.domain) || undefined }]
  })
}

/** iTunes Search (media=music): songs and albums, linked to Apple Music. */
export function parseItunes(body: any): Media[] {
  const rows: any[] = Array.isArray(body?.results) ? body.results : []
  const seen = new Set<string>()
  return rows.flatMap((r) => {
    const url = httpUrl(r?.trackViewUrl) || httpUrl(r?.collectionViewUrl) || httpUrl(r?.artistViewUrl)
    const name = str(r?.trackName) || str(r?.collectionName) || str(r?.artistName)
    if (!url || !name || seen.has(url)) return []
    seen.add(url)
    const artist = str(r?.artistName)
    const ms = num(r?.trackTimeMillis)
    return [
      {
        url,
        title: artist && artist !== name ? `${name} · ${artist}` : name,
        host: host(url),
        thumbnail: httpUrl(r?.artworkUrl100) || undefined,
        description: [str(r?.collectionName) && str(r?.collectionName) !== name ? str(r?.collectionName) : '', str(r?.primaryGenreName)].filter(Boolean).join(' · ') || undefined,
        channel: artist || undefined,
        duration: ms ? clock(ms / 1000) : undefined,
        date: day(r?.releaseDate),
        ...(previewPlayer(r?.previewUrl) ? { player: previewPlayer(r?.previewUrl)! } : {}),
      },
    ]
  })
}

/** Nominatim search (jsonv2, extratags): a place links to its own site, else to OpenStreetMap at its pin. */
export function parseNominatim(body: any): Media[] {
  const rows: any[] = Array.isArray(body) ? body : []
  return rows.flatMap((p) => {
    const lat = Number(p?.lat)
    const lon = Number(p?.lon)
    const tags = p?.extratags && typeof p.extratags === 'object' ? p.extratags : {}
    const site = httpUrl(tags.website) || httpUrl(tags['contact:website'])
    const osmType = ({ node: 'node', way: 'way', relation: 'relation' } as Record<string, string>)[str(p?.osm_type)]
    const osmId = num(p?.osm_id)
    const osm = osmType && osmId ? `https://www.openstreetmap.org/${osmType}/${osmId}` : Number.isFinite(lat) && Number.isFinite(lon) ? `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}` : ''
    const url = site || osm
    const address = str(p?.display_name)
    const title = str(p?.name) || address.split(',')[0]?.trim() || ''
    if (!url || !title) return []
    const type = str(p?.type).replace(/_/g, ' ')
    return [
      {
        url,
        title,
        host: site ? host(site) : 'openstreetmap.org',
        address: address || undefined,
        channel: type && type !== 'yes' ? type : undefined,
        extra: str(tags.phone) || str(tags['contact:phone']) || str(tags.opening_hours) || undefined,
      },
    ]
  })
}

/**
 * At most one request per `gapMs` to a free API that asks for it (Nominatim: 1/s; GDELT: 1 per 5 s),
 * across every visitor. A caller that would wait longer than `maxWaitMs` is told no instead of queued.
 */
export class Spacer {
  private next = 0
  constructor(
    private readonly gapMs: number,
    private readonly maxWaitMs: number,
  ) {}
  async take(): Promise<boolean> {
    const now = Date.now()
    const at = Math.max(now, this.next)
    if (at - now > this.maxWaitMs) return false
    this.next = at + this.gapMs
    if (at > now) await new Promise((r) => setTimeout(r, at - now))
    return true
  }
}
const NOMINATIM = new Spacer(1_100, 6_000)
const GDELT = new Spacer(5_200, 0)

/** What Serper is asked for each tab. */
export function serperRequest(vertical: SerperVertical, q: string, limit: number): { endpoint: string; body: Record<string, unknown> } {
  switch (vertical) {
    case 'images':
      return { endpoint: 'images', body: { q, num: limit } }
    case 'videos':
      return { endpoint: 'videos', body: { q, num: limit } }
    case 'live':
      return { endpoint: 'videos', body: { q: `${q} live stream`, num: limit } }
    case 'music':
      return { endpoint: 'search', body: { q: `${q} (${MUSIC_SITES.map((s) => `site:${s}`).join(' OR ')})`, num: limit } }
    case 'shopping':
      return { endpoint: 'shopping', body: { q, num: limit } }
    case 'news':
      return { endpoint: 'news', body: { q, num: limit } }
    case 'places':
      return { endpoint: 'places', body: { q } }
    case 'scholar':
      return { endpoint: 'scholar', body: { q, num: limit } }
  }
}

const PARSERS: Record<string, (body: any) => Media[]> = {
  images: parseSerperImages,
  videos: parseSerperVideos,
  shopping: parseSerperShopping,
  news: parseSerperNews,
  places: parseSerperPlaces,
  scholar: parseSerperScholar,
  search: parseSerperWeb,
}

/** How many results a tab shows by default, and at most. */
const LIMITS: Partial<Record<Vertical, { max: number; default: number }>> = {
  images: { max: 40, default: 30 },
  shopping: { max: 40, default: 20 },
  mcps: { max: 50, default: 20 },
  social: { max: 50, default: 24 },
  groups: { max: 50, default: 20 },
  games: { max: 50, default: 50 },
  books: { max: 40, default: 20 },
  podcasts: { max: 40, default: 20 },
  blogs: { max: 30, default: 20 },
}

/** Our own requests say who we are and nothing about who asked. */
const OURS = { 'user-agent': 'pit.world search (https://pit.world/privacy)', accept: 'application/json' }

async function fetchJson(fetchImpl: Fetch, url: string, init: RequestInit = {}, timeoutMs = 8_000): Promise<any> {
  const response = await fetchImpl(url, { ...init, signal: AbortSignal.timeout(timeoutMs) })
  if (!response.ok) throw new Error(`HTTP ${response.status}`)
  return response.json()
}

/** An https address, or nothing: a card's image is shown through /img, which refuses anything else. */
const httpsUrl = (v: unknown) => (typeof v === 'string' && v.startsWith('https://') ? v : undefined)

/** The first price a shop wrote in its own description, "$12.99". Absent is fine: most pages do not say. */
export function priceIn(text: string | undefined): string | undefined {
  return text?.match(/(?:[$€£]\s?\d[\d,]*(?:\.\d{2})?|\b(?:USD|EUR|GBP)\s?\d[\d,]*(?:\.\d{2})?)/)?.[0]
}

/** Product pages pitbot read itself: `keys.pit` is "<base URL>[ <api key>]" (src/server.ts). */
/** MCP servers pitbot proved (services/crawler/src/mcp.ts). Their words are their operators'. */
/** Posts across networks, asked by the crawler (services/crawler/src/social.ts). Their words are strangers'. */
async function askSocial(fetchImpl: Fetch, pit: string, q: string, limit: number): Promise<Media[]> {
  const [base] = pit.split(' ')
  const body = await fetchJson(fetchImpl, `${base!.replace(/\/+$/, '')}/api/v1/social?${new URLSearchParams({ q, limit: String(limit) })}`, { headers: OURS }, 12_000)
  if (body?.unavailable) throw new Error('no network answered')
  const rows: any[] = Array.isArray(body?.items) ? body.items : []
  return rows.flatMap((r) => {
    const url = httpsUrl(r?.url)
    const title = str(r?.title)
    if (!url || !title) return []
    return [{ url, title, host: str(r?.host) || host(url), description: str(r?.description) || undefined, author: str(r?.author) || undefined, date: str(r?.date) || undefined, extra: str(r?.extra) || undefined }]
  })
}

/**
 * Our own newsgroups (pit-usenet, social.<name>.pit.world): the groups a query is about, then
 * threads that mention it. One request to its every-name search, GET /api/v1/network/search.
 */
export function parseGroups(body: any): { groups: Media[]; threads: Media[] } {
  const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`
  const groups = (Array.isArray(body?.groups) ? body.groups : []).flatMap((g: any): Media[] => {
    const url = httpsUrl(g?.url)
    if (!url || !str(g?.name)) return []
    const threads = num(g?.threads) ?? 0
    return [{ url, title: str(g.name), host: host(url), description: str(g?.description) || undefined, channel: str(g?.topic) || undefined, extra: threads ? `${plural(threads, 'thread')} · ${plural(num(g?.posts) ?? 0, 'post')}` : 'No threads yet: start one', ...(day(g?.last) ? { date: day(g.last) } : {}) }]
  })
  const threads = (Array.isArray(body?.threads) ? body.threads : []).flatMap((t: any): Media[] => {
    const url = httpsUrl(t?.url)
    if (!url || !str(t?.subject)) return []
    return [{ url, title: str(t.subject), host: host(url), description: str(t?.snippet) || undefined, channel: str(t?.group) || undefined, author: str(t?.from) || undefined, date: day(t?.date) }]
  })
  return { groups, threads }
}

export async function askGroups(fetchImpl: Fetch, base: string, q: string, limit: number, timeoutMs = 4_000): Promise<{ groups: Media[]; threads: Media[] }> {
  return parseGroups(await fetchJson(fetchImpl, `${base.replace(/\/+$/, '')}/api/v1/network/search?${new URLSearchParams({ q, limit: String(limit) })}`, { headers: OURS }, timeoutMs))
}

async function askOwnMcps(fetchImpl: Fetch, pit: string, q: string, limit: number): Promise<Media[]> {
  const [base] = pit.split(' ')
  const body = await fetchJson(fetchImpl, `${base!.replace(/\/+$/, '')}/api/v1/mcp?${new URLSearchParams({ q, limit: String(limit) })}`, { headers: OURS }, 4_000)
  const rows: any[] = Array.isArray(body?.items) ? body.items : []
  return rows.flatMap((r) => {
    const endpoint = httpsUrl(r?.mcp)
    if (!endpoint) return []
    const tools = Array.isArray(r?.tools) ? r.tools.length : 0
    return [
      {
        url: httpsUrl(r?.foundOn) ?? `/mcps?q=${encodeURIComponent(str(r?.name))}`,
        endpoint,
        title: str(r?.name) || host(endpoint),
        host: host(endpoint),
        description: str(r?.description) || undefined,
        extra: r?.auth === 'required' ? 'Needs sign-in' : `${tools.toLocaleString('en-US')} ${tools === 1 ? 'tool' : 'tools'}`,
      },
    ]
  })
}

/** The nichedb.dev product graph (docs/products.md there): products with every shop's offer, cheapest buyable first. */
export const PRODUCT_GRAPH = 'https://nichedb.dev/api/v1/products'

export function parseProductGraph(body: any): Array<Media & { offerUrls?: string[] }> {
  const rows: any[] = Array.isArray(body?.products) ? body.products : []
  return rows.flatMap((p) => {
    const offers: any[] = Array.isArray(p?.offers) ? p.offers : []
    const first = offers[0]
    const shops = Number(p?.stores) || 1
    // One shop: straight to its page. Several: the comparison page, so the visitor picks the shop.
    const url = shops > 1 ? httpUrl(p?.page) : httpUrl(first?.offerUrl)
    if (!url || !first) return []
    const price = money(p?.lowPrice ?? first?.price, p?.currency ?? first?.currency)
    const stock = typeof first?.availability === 'string' ? first.availability.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase() : ''
    const gtin = typeof p?.gtin === 'string' ? `GTIN ${shortGtin(p.gtin)}` : typeof p?.mpn === 'string' ? `MPN ${p.mpn}` : ''
    return [
      {
        url,
        title: str(p?.name) || host(url),
        host: shops > 1 ? `${shops} shops` : str(first?.seller) || str(first?.host) || host(url),
        thumbnail: httpsUrl(p?.imageUrl),
        ...(price ? { price: shops > 1 ? `from ${price}` : price } : {}),
        extra: [str(p?.brand), gtin, stock].filter(Boolean).join(' · ') || undefined,
        offerUrls: offers.map((o) => str(o?.offerUrl)).filter(Boolean),
      },
    ]
  })
}

/** A GTIN-14 as printed on the pack: EAN-13, or UPC-A (12) when the EAN starts with 0. */
const shortGtin = (g: string): string => {
  let s = g.length === 14 && g.startsWith('0') ? g.slice(1) : g
  if (s.length === 13 && s.startsWith('0')) s = s.slice(1)
  return s
}

const money = (amount: unknown, currency: unknown): string => {
  const n = typeof amount === 'number' ? amount : Number.NaN
  if (!Number.isFinite(n)) return ''
  const code = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : ''
  try {
    return code ? new Intl.NumberFormat('en-US', { style: 'currency', currency: code }).format(n) : n.toFixed(2)
  } catch {
    return `${code} ${n.toFixed(2)}`.trim()
  }
}

async function askProductGraph(fetchImpl: Fetch, q: string, limit: number): Promise<Array<Media & { offerUrls?: string[] }>> {
  const params = new URLSearchParams({ q, limit: String(Math.min(50, limit)) })
  return parseProductGraph(await fetchJson(fetchImpl, `${PRODUCT_GRAPH}?${params}`, { headers: OURS }, 2_500))
}

async function askOwnProducts(fetchImpl: Fetch, pit: string, q: string, limit: number): Promise<Media[]> {
  const [base, apiKey] = pit.split(' ')
  const params = new URLSearchParams({ q, limit: String(limit), kind: 'product' })
  const body = await fetchJson(fetchImpl, `${base!.replace(/\/+$/, '')}/api/v1/search?${params}`, { headers: { ...OURS, ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}) } }, 4_000)
  const rows: any[] = Array.isArray(body?.items) ? body.items : []
  return rows.flatMap((r) => {
    const url = httpUrl(r?.url)
    if (!url) return []
    const summary = str(r?.summary)
    return [{ url, title: str(r?.title) || host(url), host: str(r?.site) || host(url), price: str(r?.price) || priceIn(summary), thumbnail: httpsUrl(r?.image) }]
  })
}

async function askSerper(fetchImpl: Fetch, key: string, vertical: SerperVertical, q: string, limit: number, lang?: string): Promise<Media[]> {
  const { endpoint, body: request } = serperRequest(vertical, q, limit)
  const body = lang ? { ...request, hl: lang } : request
  const json = await fetchJson(fetchImpl, `https://google.serper.dev/${endpoint}`, {
    method: 'POST',
    headers: { 'x-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  return PARSERS[endpoint]!(json)
}

/** Images without Google: Wikimedia Commons' file search. */
async function askCommons(fetchImpl: Fetch, q: string, limit: number): Promise<Media[]> {
  const params = new URLSearchParams({
    action: 'query',
    format: 'json',
    generator: 'search',
    gsrnamespace: '6',
    gsrsearch: `${q} filetype:bitmap|drawing`,
    gsrlimit: String(Math.min(50, limit)),
    prop: 'imageinfo',
    iiprop: 'url|size|mime',
    iiurlwidth: '320',
  })
  return parseCommonsImages(await fetchJson(fetchImpl, `https://commons.wikimedia.org/w/api.php?${params}`, { headers: OURS }))
}

/** Videos (or live streams) without Google: PeerTube's Sepia Search, with the Internet Archive's films beside it. */
async function askOpenVideo(fetchImpl: Fetch, q: string, limit: number, live: boolean, lang?: string): Promise<Media[]> {
  const sepia = new URLSearchParams({ search: q, count: String(Math.min(50, limit)), sort: '-match', nsfw: 'false', ...(live ? { isLive: 'true' } : {}), ...(lang ? { languageOneOf: lang } : {}) })
  const archive = new URLSearchParams({ q: `(${q}) AND mediatype:movies`, rows: String(Math.min(50, limit)), output: 'json' })
  for (const f of ['identifier', 'title', 'description', 'date', 'year', 'creator']) archive.append('fl[]', f)
  const [peertube, ia] = await Promise.all([
    fetchJson(fetchImpl, `https://sepiasearch.org/api/v1/search/videos?${sepia}`, { headers: OURS }).then(parseSepia, () => null),
    live ? Promise.resolve([] as Media[]) : fetchJson(fetchImpl, `https://archive.org/advancedsearch.php?${archive}`, { headers: OURS }).then(parseArchiveMovies, () => null),
  ])
  if (!peertube && !ia) throw new Error('no open video index answered')
  return interleave(peertube ?? [], ia ?? [])
}

/** News without Google: our own newsrooms (rssamplifier.com), newest first, filled from GDELT. */
async function askOpenNews(fetchImpl: Fetch, q: string, limit: number, spacer: Spacer, lang?: string): Promise<{ provider: MediaProvider; hits: Media[] }> {
  const gdeltWords = /\s/.test(q) ? `"${q.replace(/"/g, '')}"` : q
  const gdeltLanguage = lang ? languageOf(lang)?.gdelt : undefined
  const gdeltParams = new URLSearchParams({ query: gdeltLanguage ? `${gdeltWords} sourcelang:${gdeltLanguage}` : gdeltWords, mode: 'artlist', format: 'json', maxrecords: String(Math.min(50, limit)), sort: 'datedesc' })
  const [ours, gdelt] = await Promise.all([
    askRssAmplifier(fetchImpl, 'news', q, 12_000, lang).then((r) => r.posts, () => null),
    spacer.take().then((ok) => (ok ? fetchJson(fetchImpl, `https://api.gdeltproject.org/api/v2/doc/doc?${gdeltParams}`, { headers: OURS }).then(parseGdelt, () => null) : null)),
  ])
  if (!ours && !gdelt) throw new Error('no open news index answered')
  const newest = [...(ours ?? [])].sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''))
  const seen = new Set(newest.map((m) => m.url))
  const hits = [...newest, ...(gdelt ?? []).filter((m) => !seen.has(m.url))]
  return { provider: newest.length ? 'rssamplifier' : 'gdelt', hits }
}

async function askRssAmplifier(fetchImpl: Fetch, kind: 'blogs' | 'news', q: string, timeoutMs = 8_000, lang?: string): Promise<{ posts: Media[]; sites: Media[] }> {
  // Its search cannot be asked for a language, so take its most: rows we hide need others to take their place.
  return parseRssAmplifier(await fetchJson(fetchImpl, `https://rssamplifier.com/api/search?${new URLSearchParams({ q, kind, ...(lang ? { limit: '100' } : {}) })}`, { headers: OURS }, timeoutMs))
}

export async function searchMedia(
  vertical: Exclude<Vertical, 'web'>,
  query: string,
  keys: Keys,
  options: { limit?: number; cache?: Cache; fetch?: Fetch; spacers?: { gdelt?: Spacer; nominatim?: Spacer }; lang?: string; groups?: string | null; games?: GameSite[] } = {},
): Promise<MediaResult> {
  const q = normalizeQuery(query)
  const bounds = LIMITS[vertical] ?? { max: 20, default: 10 }
  const limit = Math.min(bounds.max, Math.max(1, options.limit ?? bounds.default))
  const key = keys.serper
  const lang = options.lang ?? ALL_LANGUAGES
  const asked = lang === ALL_LANGUAGES ? undefined : lang
  const cacheKey = `${vertical}:${limit}:${lang}:${q.toLowerCase()}`
  const cached = options.cache?.getMedia<MediaResult>(cacheKey)
  if (cached) return { ...cached, query: q, cached: true }
  const fetchImpl = options.fetch ?? fetch
  const make = (provider: MediaProvider, hits: Media[], sites?: Media[]): MediaResult => {
    // Before the cut to `limit`, so hidden rows make room for the next ones in the language.
    const shown = READ_FOR_LANGUAGE.has(vertical) ? inLanguage(hits, lang, (h) => `${h.title} ${h.description ?? ''}`) : { rows: hits, hidden: 0, fellBack: false }
    return {
      query: q,
      vertical,
      provider,
      // Video and paper descriptions can run to pages: the same short, query-biased snippet as web results.
      hits: shown.rows.slice(0, limit).map((h) => (h.description ? { ...h, description: makeSnippet(h.description, { title: h.title, query: q }) || undefined } : h)),
      ...(sites?.length ? { sites: sites.slice(0, 6) } : {}),
      ...(shown.hidden ? { hidden: shown.hidden } : {}),
      ...(shown.fellBack ? { allLanguages: true } : {}),
      cached: false,
    }
  }
  let result: MediaResult
  try {
    switch (vertical) {
      case 'books': {
        const params = new URLSearchParams({ q, limit: String(limit), fields: 'key,title,author_name,first_publish_year,cover_i,edition_count,first_sentence,ebook_access,ia', ...(asked ? { lang: asked } : {}) })
        const url = `https://openlibrary.org/search.json?${params}`
        // Open Library is free and sometimes slow (several seconds, the odd 5xx): one patient retry before giving up.
        const body = await fetchJson(fetchImpl, url, { headers: OURS }, 10_000).catch(() => fetchJson(fetchImpl, url, { headers: OURS }, 15_000))
        // Public-domain works get "Read here": one Internet Archive search finds a scan anyone may open. Books still list without it.
        const scans = await readableScans(openLibraryScans(body), fetchImpl).catch(() => new Map<string, string>())
        result = make(
          'openlibrary',
          parseOpenLibrary(body).map((b) => {
            const reader = scans.has(b.url) ? bookReader(scans.get(b.url)!) : null
            return reader ? { ...b, player: reader } : b
          }),
        )
        break
      }
      case 'social':
        if (!keys.pit) throw new Error('our own index is not configured')
        result = make('pit', await askSocial(fetchImpl, keys.pit, q, limit))
        break
      case 'groups': {
        if (!options.groups) throw new Error('our newsgroups are not configured')
        const { groups, threads } = await askGroups(fetchImpl, options.groups, q, limit)
        result = make('usenet', [...groups, ...threads])
        break
      }
      case 'games':
        // Our own games on pit.world (game-sites.ts): all of them, the ones the query matches first.
        result = make('pit', searchGames(options.games ?? GAME_SITES, q))
        break
      case 'mcps':
        if (!keys.pit) throw new Error('our own index is not configured')
        result = make('pit', await askOwnMcps(fetchImpl, keys.pit, q, limit))
        break
      case 'shopping': {
        // Our own index first: pages pitbot read and the shop itself marked as products. Google
        // only when we have nothing, and an empty page, never an error, when it cannot answer.
        // The product graph comes first: the same pages, joined across shops by barcode or part
        // number, with every shop's price and stock. Then pages pitbot read that the graph lacks.
        const [graph, own] = await Promise.all([
          askProductGraph(fetchImpl, q, limit).catch(() => []),
          keys.pit ? askOwnProducts(fetchImpl, keys.pit, q, limit).catch(() => []) : Promise.resolve([] as Media[]),
        ])
        const inGraph = new Set(graph.flatMap((m) => [m.url, ...(m.offerUrls ?? [])]))
        const mixed = [...graph.map(({ offerUrls: _, ...m }) => m), ...own.filter((m) => !inGraph.has(m.url))]
        if (mixed.length) result = make(graph.length ? 'nichedb' : 'pit', mixed)
        else {
          const google = key ? await askSerper(fetchImpl, key, 'shopping', q, limit, asked).catch(() => null) : null
          result = make(google?.length ? 'serper' : 'pit', google ?? [])
        }
        break
      }
      case 'images':
      case 'videos':
      case 'live': {
        // Google first; open indexes when it is not configured, out of credits, or does not answer.
        const google = key ? await askSerper(fetchImpl, key, vertical, q, limit, asked).catch(() => null) : null
        if (google?.length) result = make('serper', google)
        else if (vertical === 'images') result = make('commons', await askCommons(fetchImpl, q, limit))
        else {
          let videos = await askOpenVideo(fetchImpl, q, limit, vertical === 'live', asked)
          // Few PeerTube streams are live at any moment: then recorded streams, as Google's Live tab does.
          if (vertical === 'live' && !videos.length) videos = await askOpenVideo(fetchImpl, `${q} live stream`, limit, false, asked)
          result = make('peertube', videos)
        }
        break
      }
      case 'podcasts':
        result = make('p0dcasters', parseP0dcasters(await fetchJson(fetchImpl, `https://p0dcasters.com/api/search?${new URLSearchParams({ q, limit: String(limit) })}`, { headers: OURS })))
        break
      case 'blogs': {
        const { posts, sites } = await askRssAmplifier(fetchImpl, 'blogs', q, undefined, asked)
        result = make('rssamplifier', posts, sites)
        break
      }
      case 'news': {
        // Google's news index first; our own directory of newsrooms (newest first) plus GDELT when it is not configured or does not answer.
        const google = key ? await askSerper(fetchImpl, key, 'news', q, limit, asked).catch(() => null) : null
        if (google?.length) result = make('serper', google)
        else {
          const open = await askOpenNews(fetchImpl, q, limit, options.spacers?.gdelt ?? GDELT, asked)
          result = make(open.provider, open.hits)
        }
        break
      }
      case 'music': {
        // Google limited to music sites first; the iTunes catalogue (free, no key) when it does not answer.
        const google = key ? await askSerper(fetchImpl, key, 'music', q, limit, asked).catch(() => null) : null
        if (google?.length) result = make('serper', google)
        else {
          const params = new URLSearchParams({ term: q, media: 'music', limit: String(Math.min(50, limit)) })
          result = make('itunes', parseItunes(await fetchJson(fetchImpl, `https://itunes.apple.com/search?${params}`, { headers: OURS })))
        }
        break
      }
      case 'places': {
        // Google Maps first; OpenStreetMap's Nominatim when it does not answer: one request a second at most
        // across everyone, a real User-Agent, results cached (usage policy: operations.osmfoundation.org/policies/nominatim).
        const google = key ? await askSerper(fetchImpl, key, 'places', q, limit, asked).catch(() => null) : null
        if (google?.length) result = make('serper', google)
        else {
          if (!(await (options.spacers?.nominatim ?? NOMINATIM).take())) throw new Error('nominatim is busy')
          const params = new URLSearchParams({ q, format: 'jsonv2', limit: String(Math.min(40, limit)), extratags: '1' })
          result = make('osm', parseNominatim(await fetchJson(fetchImpl, `https://nominatim.openstreetmap.org/search?${params}`, { headers: OURS })))
        }
        break
      }
      case 'scholar': {
        // Google Scholar first; OpenAlex (free, no key) when Google is not configured or does not answer.
        const google = key ? await askSerper(fetchImpl, key, 'scholar', q, limit, asked).catch(() => null) : null
        if (google) result = make('serper', google)
        else {
          const params = new URLSearchParams({
            search: q,
            'per-page': String(limit),
            select: 'id,display_name,publication_year,cited_by_count,doi,primary_location,authorships,abstract_inverted_index',
            ...(asked ? { filter: `language:${asked}` } : {}),
          })
          result = make('openalex', parseOpenAlex(await fetchJson(fetchImpl, `https://api.openalex.org/works?${params}`, { headers: OURS })))
        }
        break
      }
      default:
        result = make('serper', await askSerper(fetchImpl, key!, vertical, q, limit, asked))
    }
  } catch (error) {
    throw new SearchUnavailable(`The ${vertical} index did not answer: ${error instanceof Error ? error.message : String(error)}`)
  }
  options.cache?.setMedia(cacheKey, result)
  return result
}
