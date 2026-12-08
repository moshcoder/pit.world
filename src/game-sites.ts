/**
 * Our games on pit.world: the list behind pit.world/games and the Games search tab.
 *
 * Two kinds of entry. The ones written below, which are always shown; and every *.pit.world site the
 * directory files under Entertainment > Games (directory.ts), so a game site launched on a pit.world
 * name shows up here as soon as the directory sees it, with nothing to edit.
 *
 * Every game offers the daily game by email: the same opt-in (newsletter source games.pit.world) on
 * pit.world/games, on the daily round, and on each game site itself.
 */
import type { Media } from './verticals.js'

export type GameSite = {
  /** Where to play it. */
  url: string
  /** Its hostname, or pit.world for a game played on pit.world itself. */
  host: string
  name: string
  about: string
  /** What kind of game, in a word or two ("Daily trivia"). */
  kind: string
  /** Phrases people search for it by, beyond its name and about line. */
  keywords?: string[]
}

/** The newsletter source every daily-game opt-in uses (newsletter.ts treats it as the games list). */
export const GAMES_SOURCE = 'games.pit.world'

export const GAME_SITES: GameSite[] = [
  {
    url: 'https://pit.world/games/daily',
    host: 'pit.world',
    name: 'The Daily Round',
    about: 'Ten original trivia questions, one fresh round a day, and a daily leaderboard. A few minutes, no account.',
    kind: 'Daily trivia',
    keywords: ['trivia', 'quiz', 'daily quiz', 'daily game', 'leaderboard'],
  },
  {
    url: 'https://aiornot.pwa.pit.world/',
    host: 'aiornot.pwa.pit.world',
    name: 'AIorNot.vote',
    about: 'Can you tell AI from real? Vote on images, videos and posts, see the crowd’s verdict, and climb the leaderboard.',
    kind: 'Guessing game',
    keywords: ['ai or not', 'ai detection', 'real or ai', 'guess', 'image game', 'deepfake'],
  },
]

/** A directory entry, as far as this module needs one (directory.ts Entry). */
type Filed = { host: string; url: string; name: string; about: string; paths: string[]; source?: string }

const GAMES_PATH = 'entertainment/games'
const isPitHost = (host: string) => host === 'pit.world' || host.endsWith('.pit.world')

/** The games written above, then every *.pit.world site the directory files under Games, once each. */
export function gameSites(filed: Filed[] = []): GameSite[] {
  const seen = new Set(GAME_SITES.map((g) => g.host))
  const more = filed
    .filter((e) => !e.source && isPitHost(e.host) && e.paths.includes(GAMES_PATH) && !seen.has(e.host) && (seen.add(e.host), true))
    .map((e): GameSite => ({ url: e.url, host: e.host, name: e.name || e.host, about: e.about, kind: 'Game' }))
  return [...GAME_SITES, ...more]
}

const words = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1)

/**
 * The Games tab: every game, the ones the query matches first. The list is short, so a search that
 * matches nothing still shows all of them rather than an empty page.
 */
export function searchGames(sites: GameSite[], query: string): Media[] {
  const asked = new Set(words(query))
  const score = (g: GameSite) => {
    const hay = new Set(words([g.name, g.host, g.about, g.kind, ...(g.keywords ?? [])].join(' ')))
    let n = 0
    for (const w of asked) if (hay.has(w)) n++
    return n
  }
  return sites
    .map((g, i) => ({ g, i, s: score(g) }))
    .sort((a, b) => b.s - a.s || a.i - b.i)
    .map(({ g }) => ({ url: g.url, title: g.name, host: g.host, description: g.about, extra: g.kind }))
}
