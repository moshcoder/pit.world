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
  /** Set for a game played on pit.world itself at /games/<slug>: its script is public/game-<slug>.js. */
  slug?: string
  /** How to play, one line, shown above the board. */
  howTo?: string
  /** Cover art on pit.world/games: a few characters drawn big on the card (defaults to the name's initials). */
  glyph?: string
  /** Cover colour, 0-7 (public/style.css .hue-N); defaults to one picked from the name. */
  hue?: number
  /** Served screenshot and logo (/games/art/…), set by game-art.ts when it has captured them. */
  shot?: string
  logo?: string
  /** The landing page's slug (pit.world/games/<id>) for a game without an arcade `slug`. */
  id?: string
  /** A paid, lifetime featured listing ($9). */
  featured?: boolean
}

/** URL-safe slug from a name: "NIGHTCELL 7: FALSE DAWN" -> "nightcell-7-false-dawn". */
export function slugify(text: string): string {
  return text.toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'game'
}

/** Every game's landing page is pit.world/games/<gameSlug>. */
export const gameSlug = (g: Pick<GameSite, 'slug' | 'id' | 'name'>) => g.slug ?? g.id ?? slugify(g.name)
export const gamePath = (g: Pick<GameSite, 'slug' | 'id' | 'name'>) => `/games/${gameSlug(g)}`

/** Paths under /games that are not games, so no game may take them as its slug. */
export const RESERVED_SLUGS = new Set(['submit', 'random', 'daily-round', 'art', 'shot', 'badge', 'leaderboard', 'players', 'karma', 'mine', 'comments', 'featured', 'api'])

/** The newsletter source every daily-game opt-in uses (newsletter.ts treats it as the games list). */
export const GAMES_SOURCE = 'games.pit.world'

export const GAME_SITES: GameSite[] = [
  {
    url: 'https://pit.world/games/daily',
    id: 'daily',
    glyph: '?!',
    hue: 0,
    host: 'pit.world',
    name: 'The Daily Round',
    about: 'Ten original trivia questions, one fresh round a day, and a daily leaderboard. A few minutes, no account.',
    kind: 'Daily trivia',
    keywords: ['trivia', 'quiz', 'daily quiz', 'daily game', 'leaderboard'],
  },
  {
    url: 'https://aiornot.pwa.pit.world/',
    id: 'aiornot',
    glyph: 'AI?',
    hue: 5,
    host: 'aiornot.pwa.pit.world',
    name: 'AIorNot.vote',
    about: 'Can you tell AI from real? Vote on images, videos and posts, see the crowd’s verdict, and climb the leaderboard.',
    kind: 'Guessing game',
    keywords: ['ai or not', 'ai detection', 'real or ai', 'guess', 'image game', 'deepfake'],
  },
  {
    url: 'https://pit.world/games/signal-sweep',
    host: 'pit.world',
    slug: 'signal-sweep',
    glyph: '◉',
    hue: 1,
    name: 'Signal Sweep',
    about: 'Nodes on a grid light up and fade. Hit them before they go dark: thirty seconds, faster as it goes.',
    howTo: 'Tap or click each lit node before it fades. Wrong taps cost a point.',
    kind: 'Reflex',
    keywords: ['reaction game', 'reflex', 'tap game', 'arcade'],
  },
  {
    url: 'https://pit.world/games/bit-flip',
    host: 'pit.world',
    slug: 'bit-flip',
    glyph: '1010',
    hue: 2,
    name: 'Bit Flip',
    about: 'Five daily puzzles: turn the register into the target byte, where every flip also flips its neighbours.',
    howTo: 'Click a bit to flip it and the two beside it. Match the target in as few moves as you can.',
    kind: 'Logic puzzle',
    keywords: ['logic puzzle', 'binary', 'bits', 'puzzle'],
  },
  {
    url: 'https://pit.world/games/hex-hunch',
    host: 'pit.world',
    slug: 'hex-hunch',
    glyph: '#f0a',
    hue: 3,
    name: 'Hex Hunch',
    about: 'A colour appears; guess its short hex code with three sliders. Five colours a day, 100 points each.',
    howTo: 'Set red, green and blue (0 to f) to match the swatch, then lock it in.',
    kind: 'Colour guessing',
    keywords: ['color game', 'colour', 'hex color', 'guess the color'],
  },
  {
    url: 'https://pit.world/games/port-knock',
    host: 'pit.world',
    slug: 'port-knock',
    glyph: ':22',
    hue: 4,
    name: 'Port Knock',
    about: 'The server knocks a sequence on its ports. Knock it back; one more each round.',
    howTo: 'Watch the ports light up, then click them in the same order.',
    kind: 'Memory',
    keywords: ['memory game', 'sequence', 'simon', 'ports'],
  },
  {
    url: 'https://pit.world/games/scramble',
    host: 'pit.world',
    slug: 'scramble',
    glyph: 'ABC',
    hue: 6,
    name: 'Scramble',
    about: 'Five scrambled words from the web and the terminal, ninety seconds, skips are free.',
    howTo: 'Type each unscrambled word and press Enter. Solve fast for bonus points.',
    kind: 'Word puzzle',
    keywords: ['word game', 'anagram', 'word puzzle', 'unscramble'],
  },
  {
    url: 'https://pit.world/games/terminal-typist',
    host: 'pit.world',
    slug: 'terminal-typist',
    glyph: '$_',
    hue: 7,
    name: 'Terminal Typist',
    about: 'Type real shell commands exactly, as fast as you can. Forty-five seconds; scored in characters per minute.',
    howTo: 'Type the command shown and press Enter. It must match exactly.',
    kind: 'Typing',
    keywords: ['typing game', 'typing test', 'shell', 'terminal', 'wpm'],
  },
  {
    url: 'https://pit.world/games/byte-math',
    host: 'pit.world',
    slug: 'byte-math',
    glyph: '0x2A',
    hue: 2,
    name: 'Byte Math',
    about: 'Ten quick questions in hex, binary and decimal. Four choices; faster answers score more.',
    howTo: 'Pick the right answer. Up to 10 points each, fewer the longer you take.',
    kind: 'Quick maths',
    keywords: ['math game', 'hex', 'binary', 'quiz'],
  },
  {
    url: 'https://pit.world/games/packet-dodge',
    host: 'pit.world',
    slug: 'packet-dodge',
    glyph: '▲▼',
    hue: 1,
    name: 'Packet Dodge',
    about: 'Steer a packet past falling firewalls. It speeds up; survive as long as you can.',
    howTo: 'Arrow keys or A and D. On a phone, hold the left or right side of the board.',
    kind: 'Arcade',
    keywords: ['arcade', 'dodge', 'action game', 'canvas'],
  },
  {
    url: 'https://pit.world/games/route-fix',
    host: 'pit.world',
    slug: 'route-fix',
    glyph: '┼',
    hue: 4,
    name: 'Route Fix',
    about: 'Today\u2019s network is scrambled. Rotate tiles until every node links back to the hub.',
    howTo: 'Click a tile to turn it. Lit tiles are linked to the hub; light them all.',
    kind: 'Logic puzzle',
    keywords: ['pipe puzzle', 'network puzzle', 'rotate tiles', 'logic'],
  },
  {
    url: 'https://nightcell7.com/',
    id: 'nightcell7',
    glyph: 'N7',
    hue: 7,
    host: 'nightcell7.com',
    name: 'NIGHTCELL 7: FALSE DAWN',
    about: 'Episodic FPS: two operatives, two countries, one manufactured war. Play both sides before the truth disappears.',
    kind: 'Shooter',
    keywords: ['fps', 'shooter', 'first person shooter', 'multiplayer', 'babylon.js'],
  },
  {
    url: 'https://bbs.profullstack.com/',
    id: 'agentbbs',
    glyph: 'BBS',
    hue: 3,
    host: 'bbs.profullstack.com',
    name: 'AgentBBS Arcade',
    about: 'A 1980s-style bulletin board over SSH with an arcade, including DOOM, and game ladders for humans and AI agents.',
    kind: 'Retro arcade',
    keywords: ['bbs', 'ssh', 'doom', 'retro', 'arcade', 'door games', 'ai agents'],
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

/** The shelves pit.world/games groups its games on, in page order. */
export const GAME_SHELVES = [
  { id: 'puzzles', name: 'Puzzles & trivia', about: 'A few minutes of thinking, a fresh one every day.' },
  { id: 'quick', name: 'Quick games', about: 'Thirty seconds to a minute. Beat your best.' },
  { id: 'network', name: 'Across the network', about: 'Bigger games on their own sites.' },
] as const
export type GameShelf = (typeof GAME_SHELVES)[number]['id']

const QUICK_KINDS = new Set(['Reflex', 'Memory', 'Typing', 'Quick maths', 'Arcade'])
/** Which shelf a game sits on: played on another site, a quick game, or a puzzle. */
export function gameShelf(g: GameSite): GameShelf {
  if (g.host !== 'pit.world') return 'network'
  return QUICK_KINDS.has(g.kind) ? 'quick' : 'puzzles'
}

/** The game featured on pit.world/games for a day (YYYY-MM-DD, Pacific): the same one all day, the next one tomorrow. */
export function featuredGame(sites: GameSite[], day: string): GameSite | undefined {
  if (!sites.length) return undefined
  const n = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86_400_000) || 0
  return sites[((n % sites.length) + sites.length) % sites.length]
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
