/**
 * pit: pit.world from the terminal.
 *
 *   pit                         the TUI
 *   pit search WORDS [--json] [-n N]
 *   pit summarize URL [--json]   a c0mpute summary of a result (search for it first)
 *   pit resolve NAME [--json]   a Moshpit name
 *   pit network [--json]        live Moshpit numbers
 *   pit corpus [WORDS,ALT] [--limit N] [--cursor C] [--site S] [--lang L] [--since D]   training corpus (full text)
 *   pit subscribe EMAIL         newsletter signup (confirm by email)
 *   pit pros [WORDS] [--category C] [--near PLACE]   the pro directory
 *   pit edit DOMAIN --key K --field VALUE ...        edit your listing
 *   pit quote DOMAIN --name N --email E --message M  ask a listed pro for a quote
 *   pit login | whoami | logout your pit.world account (OAuth 2.1, PKCE, loopback)
 *   pit votes KIND TARGET [--q WORDS] | pit votes top KIND   vote tallies (read-only)
 *   pit ring                    the pit.world web ring
 *   pit open WORDS              the results page in your browser
 *   pit mcp                     MCP server on stdio
 *   pit serve [--port N]        run your own pit.world (needs provider keys)
 */
import { spawn } from 'node:child_process'
import { PitClient } from './client.js'

const HELP = `pit: private search, and the Moshpit network (https://pit.world)

  pit                          interactive search (TUI)
  pit search WORDS [-n N]      search the web privately
  pit summarize URL            2-3 sentence c0mpute summary of a result (search first)
  pit resolve NAME             look up a Moshpit name (chovy.hacker)
  pit network                  live numbers for the Moshpit network
  pit corpus [WORDS[,ALT...]] [--limit N] [--cursor C] [--site S] [--kind K] [--lang L] [--since DATE]
                               full page text from pit.world's own index, for training (opt-outs excluded);
                               free: 20 short pages a day; PIT_CORPUS_KEY (a credit key or pit login token)
                               for full text at $1 per 1,000 pages. pit corpus --stats for its size
  pit mcps [WORDS]             MCP servers pitbot found on the web and proved
  pit submit URL... [--file F] put sites, pages, feeds, sitemaps or OPML into pit.world's index (up to 1,000)
  pit listing DOMAIN           a business listing (pit.world/b)
  pit claim DOMAIN             claim your business listing
  pit verify CLAIM_ID          finish a claim; prints your edit key once
  pit edit DOMAIN --key KEY [--operator riotcoder@profullstack.com] [--company "Acme, Inc."]
       [--company-url URL] [--category SLUG] [--services "a; b"] [--area TEXT] [--city C]
       [--region R] [--country C] [--price free|$|$$|$$$|$$$$|quote] [--hours H] [--phone P]
       [--contact EMAIL|""] [--ring in|out] [--name N] [--description D]
                               edit your listing (or PIT_EDIT_KEY=... instead of --key)
  pit pros [WORDS] [--category SLUG] [--near PLACE]
                               the pro directory: verified and licensed businesses, labeled paid features
  pit categories               the directory's categories
  pit directory submit [DOMAIN...] [--file F] [--no-wait]   < domains.txt
                               file sites in pit.world/directory: each is validated, scanned,
                               described and filed on its own (50 a day; 1,000 after pit login)
  pit directory status BATCH   progress of a submission
  pit quote DOMAIN --name N --email E --message M [--phone P]
                               ask one listed pro for a quote; they reply to your email
  pit votes KIND TARGET [--q WORDS]
                               ▲ ▼ tallies for a result (URL), listing (domain), featured, promo, blog or ad
                               slot (web:top-1); --q scopes a result to one search. Read-only: votes are cast
                               in the browser, one per device
  pit votes top KIND [--worst] best- (or worst-) voted items of a kind
  pit games                    every game on pit.world/games with its rating, upvotes and comments
  pit games show SLUG          one game: details and its review thread
  pit games rate SLUG 1-5 | upvote SLUG [--off] | comment SLUG "TEXT" [--reply ID]
                               rate, upvote and review (pit login first): each earns karma
  pit games vote COMMENT_ID up|down|none
                               vote on a comment (downvotes open at 10 karma)
  pit games submit URL --email E [--featured] [--name N --about A --kind K]
                               submit your game; name, about and kind are read off the page (AI) if left out.
                               Free listings need our badge on the page; --featured is $9 once, for life
  pit games mine | badge ID | feature ID
                               your games, check a game's badge, or get the $9 featured invoice link
  pit karma [me] [--board karma|reviews|ratings|liked|streaks] [--period week|month|all]
                               the games leaderboard, or your karma, level and badges
  pit ring                    the pit.world web ring
  pit fetch URL [--text]       a public page as readable text (web.fetch.pit.world); --json for {url,title,text,state}
  pit shot URL [--full] [-o FILE]
                               a screenshot from a c0mpute worker's headless Chromium (JPEG; default FILE: <host>.jpg)
  pit live URL                 open URL in a live TronBrowser on c0mpute (c0mpute.com/browse, your c0mpute balance)
                               fetch and shot use your pit login (CoinPay) for higher limits when you are signed in
  pit login [--no-browser]     sign in to your pit.world account (CoinPay, OAuth 2.1):
                               one account for every social.<name> and bbs.<name>.pit.world
  pit whoami                   your account and the pit.world sites you use
  pit logout                   revoke this computer's token
  pit redeem CODE              redeem a credit code (months of a Moshpit server)
  pit credits                  your server months
  pit invites                  your invites (3), who joined, your affiliate link
  pit invite [NOTE]            make an invite link (single use, for someone new)
  pit social NAME | pit bbs NAME   the social feed or board of a Moshpit name
  pit subscribe EMAIL          get the pit.world newsletter (double opt-in)
  pit open WORDS               open the results page in your browser
  pit promo ...                promotion campaigns, for operators (pit promo help)
  pit mcp                      MCP server on stdio: claude mcp add pit -- pit mcp
  pit serve [--port N]         run your own instance (SERPER_API_KEY etc.)

  --json                       machine-readable output
  PIT_URL=https://…            use another pit.world instance
`

type Out = { log(text: string): void; error(text: string): void }

export async function main(argv: string[], out: Out = { log: (t) => console.log(t), error: (t) => console.error(t) }, client = new PitClient()): Promise<number> {
  const json = argv.includes('--json')
  const args = argv.filter((a) => a !== '--json')
  const nAt = args.findIndex((a) => a === '-n' || a === '--limit')
  const n = nAt === -1 ? 10 : Number(args[nAt + 1])
  const rest = nAt === -1 ? args : args.filter((_, i) => i !== nAt && i !== nAt + 1)
  const [command, ...words] = rest

  try {
    switch (command) {
      case undefined: {
        if (!process.stdout.isTTY) {
          out.log(HELP)
          return 0
        }
        await (await import('./tui.js')).runTui(client)
        return 0
      }
      case 'help':
      case '--help':
      case '-h':
        out.log(HELP)
        return 0
      case 'search':
      case 's': {
        const query = words.join(' ').trim()
        if (!query) return usage(out, 'pit search WORDS')
        const result = await client.search(query, Number.isFinite(n) ? n : 10)
        if (json) {
          out.log(JSON.stringify(result, null, 2))
          return 0
        }
        if (result.moshpit?.nameRegistered) out.log(`◉ Moshpit: ${result.moshpit.name}${result.moshpit.target ? ` → ${result.moshpit.target}` : ''}  ${result.moshpit.page}\n`)
        result.results.forEach((hit, i) => {
          out.log(`${String(i + 1).padStart(2)}. ${hit.title}\n    ${hit.url}${hit.description ? `\n    ${hit.description}` : ''}`)
        })
        if (!result.results.length) out.log('No results.')
        return 0
      }
      case 'summarize': {
        const url = words.join(' ').trim()
        if (!url) return usage(out, 'pit summarize URL')
        const saved = (await import('./login.js')).savedToken()
        const r = await client.summarize(url, saved && saved.base === client.base ? { token: saved.token } : {})
        if (json) out.log(JSON.stringify(r, null, 2))
        else out.log(r.status === 'done' ? (r.summary ?? '') : r.status === 'pending' ? 'Still being written; run it again in a minute.' : (r.error ?? `No summary (${r.status}).`))
        return r.status === 'done' || r.status === 'pending' ? 0 : 1
      }
      case 'mcps': {
        const r = await client.mcps(words.join(' '))
        if (json) out.log(JSON.stringify(r, null, 2))
        else if (!r.items.length) out.log('No MCP server matches that yet.')
        else for (const m of r.items) out.log(`${m.name}  ${m.mcp}  ${m.auth === 'required' ? 'needs sign-in' : `${m.tools?.length ?? 0} tools`}`)
        return 0
      }
      case 'submit': {
        const fileAt = words.indexOf('--file')
        const fromFile = fileAt === -1 ? [] : (await Bun.file(words[fileAt + 1] ?? '').text()).split(/\s+/)
        const urls = [...words.filter((_, i) => fileAt === -1 || (i !== fileAt && i !== fileAt + 1)), ...fromFile].filter(Boolean)
        if (!urls.length) return usage(out, 'pit submit URL... [--file F]')
        const r = await client.submit(urls.slice(0, 1_000))
        if (json) {
          out.log(JSON.stringify(r, null, 2))
          return r.ok ? 0 : 1
        }
        if (!r.ok) {
          out.error(r.message ?? 'Not submitted.')
          return 1
        }
        out.log(`${r.queued} queued for pit.world's index. Watch it: https://pit.world/status`)
        for (const a of r.accepted.slice(0, 50)) out.log(`  ${a.kind.padEnd(8)} ${a.url}`)
        for (const x of r.rejected) out.log(`  refused  ${x.url}  (${x.error})`)
        return 0
      }
      case 'corpus': {
        if (words.includes('--stats')) {
          out.log(JSON.stringify(await client.corpusStats(), null, 2))
          return 0
        }
        const opts: Record<string, string> = {}
        const plain: string[] = []
        for (let i = 0; i < words.length; i++) {
          const w = words[i]!
          const m = /^--(cursor|site|kind|lang|since)$/.exec(w)
          if (m) opts[m[1]!] = words[++i] ?? ''
          else plain.push(w)
        }
        const saved = process.env.PIT_CORPUS_KEY ? null : (await import('./login.js')).savedToken()
        const page = await client.corpus(plain.join(' ').trim(), {
          ...opts,
          limit: Number.isFinite(n) && nAt !== -1 ? n : 20,
          ...(saved && saved.base === client.base ? { key: saved.token } : {}),
        })
        if (json) {
          out.log(JSON.stringify(page, null, 2))
          return 0
        }
        for (const item of page.items) out.log(`${item.url}\n  ${item.title} [${item.language ?? '?'}, ${item.fetched_at.slice(0, 10)}]\n  ${item.text.slice(0, 200).replace(/\s+/g, ' ')}…`)
        out.log(`\n${page.items.length} pages (about ${page.total_estimate ?? '?'} in all)${page.next_cursor ? `. Next: --cursor ${page.next_cursor}` : '. End of the index.'}`)
        if (page.access?.mode === 'preview') out.log(`Free preview: text cut short, ${page.access.free_pages_left_today} pages left today. Full text: https://pit.world/api#corpus`)
        return 0
      }
      case 'resolve':
      case 'r': {
        const name = words[0]
        if (!name) return usage(out, 'pit resolve NAME')
        const r = await client.resolve(name)
        if (json) out.log(JSON.stringify(r, null, 2))
        else out.log(r.nameRegistered ? `${r.name} is on the Moshpit network${r.target ? `, pointing at ${r.target}` : ''}.\n${r.page}` : `${r.name} is not registered. Claim it: ${r.page}`)
        return 0
      }
      case 'subscribe': {
        const email = words[0]
        if (!email) return usage(out, 'pit subscribe EMAIL')
        const r = await client.subscribe(email)
        if (json) out.log(JSON.stringify(r, null, 2))
        else
          out.log(
            {
              'check-inbox': 'Check your inbox: click the confirmation link within 48 hours to join the pit.world newsletter.',
              invalid: "That doesn't look like an email address.",
              undeliverable: "That domain can't receive email.",
              failed: "pit.world couldn't send the confirmation right now. Try again in a few minutes.",
            }[r.status] ?? r.status,
          )
        return r.ok ? 0 : 1
      }
      case 'votes': {
        const qAt = words.indexOf('--q')
        const q = qAt === -1 ? undefined : words[qAt + 1]
        const w = qAt === -1 ? words : words.filter((_, i) => i !== qAt && i !== qAt + 1)
        if (w[0] === 'top') {
          const kind = w[1] ?? 'result'
          const r = await client.topVotes(kind, { order: w.includes('--worst') ? 'worst' : 'best', n: nAt === -1 ? 20 : n })
          if (json) out.log(JSON.stringify(r, null, 2))
          else {
            if (!r.items.length) out.log(`No ${kind} votes yet.`)
            for (const t of r.items) out.log(`${(t.up - t.down >= 0 ? '+' : '') + (t.up - t.down)}\t▲${t.up} ▼${t.down}\tscore ${t.score.toFixed(3)}\t${t.target}`)
          }
          return 0
        }
        const [kind, target] = w
        if (!kind || !target) return usage(out, 'pit votes KIND TARGET [--q WORDS]  (kinds: result, listing, featured, promo, blog, ad) | pit votes top KIND')
        const r = await client.votes([{ kind, target }], q)
        if (json) out.log(JSON.stringify(r, null, 2))
        else for (const t of r.items) out.log(`${t.item}\n▲ ${t.up}  ▼ ${t.down}  score ${t.score.toFixed(3)} (prior ${r.prior.up} up, ${r.prior.down} down)${r.query ? `  on "${r.query}"` : ''}`)
        return 0
      }
      case 'games': {
        const { authed } = await import('./login.js')
        const get = async (path: string) => {
          const res = await fetch(`${client.base}${path}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
          const body = (await res.json().catch(() => ({}))) as any
          if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`)
          return body
        }
        const flag = (name: string) => {
          const at = words.indexOf(`--${name}`)
          return at === -1 ? undefined : words[at + 1]
        }
        const show = (r: unknown, text: string) => out.log(json ? JSON.stringify(r, null, 2) : text)
        const karmaLine = (r: any) => (r.awarded ? `  +${r.awarded} karma` : '') + (r.badges?.length ? `  new badge: ${r.badges.map((b: any) => `${b.emoji} ${b.label}`).join(', ')}` : '')
        const [sub, a, b] = words
        switch (sub) {
          case undefined:
          case 'list': {
            const r = await get('/api/games')
            show(r, r.games.map((g: any) => `${g.featured ? '★F ' : ''}${g.name}  (${g.slug})  ${g.rating != null ? `★ ${g.rating.toFixed(1)} (${g.ratings})` : 'unrated'}  ▲ ${g.upvotes ?? 0}  💬 ${g.comments ?? 0}\n    ${g.kind} · ${g.page}`).join('\n'))
            return 0
          }
          case 'show': {
            if (!a) return usage(out, 'pit games show SLUG')
            const r = await get(`/api/games/${encodeURIComponent(a)}`)
            const tree = (list: any[], depth = 0): string[] => list.flatMap((c) => [`${'  '.repeat(depth)}[${c.score >= 0 ? '+' : ''}${c.score}] ${c.author.name} (${c.author.level}, ${c.author.karma} karma) ${c.id}`, ...(c.removed ? [`${'  '.repeat(depth)}  [removed]`] : c.body.split('\n').map((l: string) => `${'  '.repeat(depth)}  ${l}`)), ...tree(c.replies, depth + 1)])
            const g = r.game
            show(r, [`${g.name} · ${g.kind} · ${g.host}`, g.about, `Play: ${g.play}`, `Page: ${g.page}`, `${g.rating != null ? `★ ${g.rating.toFixed(1)} from ${g.ratings}` : 'No ratings yet'} · ▲ ${g.upvotes} · ${g.comments} comments`, '', ...tree(r.comments)].join('\n'))
            return 0
          }
          case 'rate': {
            if (!a || !b) return usage(out, 'pit games rate SLUG 1-5')
            const r = await authed(client.base, `/api/games/${encodeURIComponent(a)}/rate`, { method: 'POST', body: { stars: Number(b) } })
            show(r, `Rated ${a} ${b}/5. Now ★ ${r.stats.rating?.toFixed(1)} from ${r.stats.ratings}.${karmaLine(r)}`)
            return 0
          }
          case 'upvote': {
            if (!a) return usage(out, 'pit games upvote SLUG [--off]')
            const r = await authed(client.base, `/api/games/${encodeURIComponent(a)}/upvote`, { method: 'POST', body: { on: !words.includes('--off') } })
            show(r, `${words.includes('--off') ? 'Upvote taken back' : 'Upvoted'} ${a}: ▲ ${r.stats.upvotes}.${karmaLine(r)}`)
            return 0
          }
          case 'comment': {
            if (!a || !b) return usage(out, 'pit games comment SLUG "TEXT" [--reply COMMENT_ID]')
            const r = await authed(client.base, `/api/games/${encodeURIComponent(a)}/comments`, { method: 'POST', body: { body: b, parentId: flag('reply') } })
            show(r, `Posted: ${r.url}${karmaLine(r)}`)
            return 0
          }
          case 'vote': {
            const value = { up: 1, down: -1, none: 0 }[b as 'up' | 'down' | 'none']
            if (!a || value === undefined) return usage(out, 'pit games vote COMMENT_ID up|down|none')
            const r = await authed(client.base, `/api/games/comments/${encodeURIComponent(a)}/vote`, { method: 'POST', body: { value } })
            show(r, `Vote counted. Score now ${r.score}.`)
            return 0
          }
          case 'submit': {
            const email = flag('email')
            if (!a || !email) return usage(out, 'pit games submit URL --email E [--featured] [--name N --about A --kind K]')
            let fields = { name: flag('name'), about: flag('about'), kind: flag('kind') }
            if (!fields.name || !fields.about || !fields.kind) {
              const p = await get(`/api/games/prefill?url=${encodeURIComponent(a)}`)
              fields = { name: fields.name ?? p.name, about: fields.about ?? p.about, kind: fields.kind ?? p.kind }
              if (!json) out.log(`Read from the page${p.via === 'ai' ? ' (AI)' : ''}: ${fields.name} · ${fields.kind}\n  ${fields.about}`)
            }
            const r = await authed(client.base, '/api/games/submit', { method: 'POST', body: { url: a, email, tier: words.includes('--featured') ? 'featured' : 'free', ...fields } })
            show(r, `Submitted ${fields.name}: ${r.page}\n${r.next}`)
            return 0
          }
          case 'mine': {
            const r = await authed(client.base, '/api/games/me')
            show(r, r.games.length ? r.games.map((g: any) => `${g.name} (${g.id})  ${g.status}  ${g.featured ? 'featured' : g.tier}`).join('\n') : 'No games yet: pit games submit URL --email E')
            return 0
          }
          case 'badge': {
            if (!a) return usage(out, 'pit games badge ID')
            const r = await authed(client.base, `/api/games/mine/${encodeURIComponent(a)}/badge`, { method: 'POST' })
            show(r, `${r.reason}${r.status ? ` Status: ${r.status}.` : ''}`)
            return 0
          }
          case 'feature': {
            if (!a) return usage(out, 'pit games feature ID')
            const r = await authed(client.base, `/api/games/mine/${encodeURIComponent(a)}/feature`, { method: 'POST' })
            show(r, `Pay $${r.usd} once to feature it for life: ${r.pay}`)
            return 0
          }
          default:
            return usage(out, 'pit games [list|show|rate|upvote|comment|vote|submit|mine|badge|feature]')
        }
      }
      case 'karma': {
        const flagOf = (name: string) => {
          const at = words.indexOf(`--${name}`)
          return at === -1 ? undefined : words[at + 1]
        }
        if (words[0] === 'me') {
          const r = await (await import('./login.js')).authed(client.base, '/api/games/me')
          out.log(json ? JSON.stringify(r, null, 2) : [`${r.name}: ${r.karma} karma · ${r.level.name}${r.level.next ? ` (${r.level.next.min - r.karma} to ${r.level.next.name})` : ''} · ${r.streak}-day streak`, r.badges.length ? `Badges: ${r.badges.map((x: any) => `${x.emoji} ${x.label}`).join('  ')}` : 'No badges yet: rate a game to earn your first.', ...r.history.slice(0, 10).map((h: any) => `  ${h.delta > 0 ? '+' : ''}${h.delta}  ${h.reason}  ${h.ref}`)].join('\n'))
          return 0
        }
        const q = new URLSearchParams({ board: flagOf('board') ?? 'karma', period: flagOf('period') ?? 'week', limit: String(nAt === -1 ? 20 : n) })
        const res = await fetch(`${client.base}/api/games/karma/leaderboard?${q}`, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15_000) })
        const r = (await res.json()) as any
        if (!res.ok) throw new Error(r.error ?? `HTTP ${res.status}`)
        out.log(json ? JSON.stringify(r, null, 2) : [`${r.board.label} · ${r.period}`, ...(r.rows.length ? r.rows.map((x: any) => `${String(x.rank ?? '-').padStart(3)}  ${x.name}  ${x.value}  ${x.badges.map((b: any) => b.emoji).join('')}${x.streak > 1 ? `  🔥${x.streak}` : ''}`) : ['Nobody yet. Rate a game: pit games rate SLUG 5'])].join('\n'))
        return 0
      }
      case 'listing': {
        const domain = words[0]
        if (!domain) return usage(out, 'pit listing DOMAIN')
        const l = await client.listing(domain)
        if (json) out.log(JSON.stringify(l, null, 2))
        else {
          out.log(`${l.name || l.domain}  (${l.claimed ? 'claimed by the owner' : l.seeded ? 'listed by pit.world, unclaimed' : 'unclaimed'})  https://pit.world/b/${l.domain}`)
          for (const [k, v] of [['', l.description], ['Hours', l.hours], ['Address', l.address], ['Phone', l.phone], ['License', l.license], ['Moshpit', l.moshpit]] as const) if (v) out.log(k ? `${k}: ${v}` : v)
          for (const link of l.links) out.log(link)
        }
        return 0
      }
      case 'claim': {
        const domain = words[0]
        if (!domain) return usage(out, 'pit claim DOMAIN')
        const c = await client.claim(domain)
        if (json) out.log(JSON.stringify(c, null, 2))
        else
          out.log(
            `To claim ${c.domain}, do ONE of these, then run: pit verify ${c.claimId}\n\n` +
              `  DNS TXT record   ${c.txtHost}  =  ${c.token}\n` +
              `  homepage <head>  ${c.meta}\n\nOr finish in the browser: ${c.page}`,
          )
        return 0
      }
      case 'verify': {
        const claimId = words[0]
        if (!claimId) return usage(out, 'pit verify CLAIM_ID')
        const r = await client.verify(claimId)
        if (json) out.log(JSON.stringify(r, null, 2))
        else out.log(r.ok ? `Verified by ${r.method}. Your edit key (shown once, save it):\n${r.editKey}` : r.reason === 'unknown-claim' ? 'That claim id is unknown or expired (claims last 7 days).' : 'Not found yet. DNS can take a few minutes; try again.')
        return r.ok ? 0 : 1
      }
      case 'pros': {
        const { flags, rest: terms } = parseFlags(words)
        const r = await client.pros({ q: terms.join(' '), ...(flags.category ? { category: flags.category } : {}), ...(flags.near ? { near: flags.near } : {}), n: Number.isFinite(n) ? n : 10 })
        if (json) out.log(JSON.stringify(r, null, 2))
        else {
          if (!r.results.length) out.log('No listings match. Claim yours: https://pit.world/b')
          for (const l of r.results) {
            const where = [l.area, [l.city, l.region, l.country].filter(Boolean).join(', ')].filter(Boolean).join(' · ')
            out.log(`${l.name || l.domain}${l.claimed ? '' : '  (unclaimed)'}  https://pit.world/b/${l.domain}${l.category ? `\n    ${l.category}` : ''}${where ? `  ${where}` : ''}${l.description ? `\n    ${l.description}` : ''}${l.quotes ? '\n    takes quote requests: pit quote ' + l.domain : ''}`)
          }
          if (r.total > r.results.length) out.log(`… ${r.total - r.results.length} more (use -n or the web: https://pit.world/pros)`)
        }
        return 0
      }
      case 'directory': {
        const [sub, ...more] = words
        const saved = (await import('./login.js')).savedToken()
        const token = process.env.PIT_TOKEN ?? process.env.PIT_ADMIN_TOKEN ?? (saved && saved.base === client.base ? saved.token : undefined)
        const watch = async (batchId: string) => {
          const printed = new Set<string>()
          for (;;) {
            const b = await client.bulkStatus(batchId)
            for (const it of b.items) {
              if (printed.has(it.id) || it.state === 'queued' || it.state === 'running') continue
              printed.add(it.id)
              if (json) out.log(JSON.stringify(it))
              else out.log(`${it.state === 'done' ? 'listed  ' : it.state.padEnd(8)} ${it.origin}${it.url ? `  ${it.url}` : ''}${it.category ? `  (${it.category})` : ''}${it.reason ? `  ${it.reason}` : ''}`)
            }
            if (b.finished) {
              if (!json) out.error(`done: ${b.counts.done ?? 0} listed, ${b.counts.rejected ?? 0} rejected, ${b.counts.failed ?? 0} failed of ${b.total}`)
              return (b.counts.failed ?? 0) === 0 ? 0 : 1
            }
            await new Promise((r) => setTimeout(r, 3000))
          }
        }
        if (sub === 'status') {
          if (!more[0]) return usage(out, 'pit directory status BATCH')
          return watch(more[0])
        }
        if (sub !== 'submit') return usage(out, 'pit directory submit [DOMAIN...] [--file F] < domains.txt | pit directory status BATCH')
        const fileAt = more.indexOf('--file')
        const noWait = more.includes('--no-wait')
        const inline = more.filter((w, i) => w !== '--no-wait' && (fileAt === -1 || (i !== fileAt && i !== fileAt + 1)))
        const fromFile = fileAt === -1 ? '' : await Bun.file(more[fileAt + 1] ?? '').text()
        const fromStdin = !inline.length && fileAt === -1 && !process.stdin.isTTY ? await Bun.stdin.text() : ''
        const list = [inline.join('\n'), fromFile, fromStdin].filter((t) => t.trim()).join('\n')
        if (!list.trim()) return usage(out, 'pit directory submit [DOMAIN...] [--file F] < domains.txt')
        const r = await client.bulkSubmit(list, token)
        if (json && noWait) {
          out.log(JSON.stringify(r, null, 2))
          return 0
        }
        if (!json) {
          out.error(`batch ${r.batchId}: ${r.accepted} accepted${r.duplicates ? `, ${r.duplicates} duplicates` : ''}${r.truncated ? `, ${r.truncated} over today's allowance` : ''}${r.rejected.length ? `, ${r.rejected.length} refused` : ''}. Watch: ${client.base}/directory/submit#batch=${r.batchId}`)
          for (const x of r.rejected.slice(0, 50)) out.log(`refused  ${x.input}  ${x.reason}`)
        }
        return noWait ? 0 : watch(r.batchId)
      }
      case 'categories': {
        const r = await client.categories()
        if (json) out.log(JSON.stringify(r, null, 2))
        else for (const c of r.categories) out.log(`${c.slug.padEnd(14)} ${c.label}${c.count ? ` (${c.count})` : ''}  ${c.examples}`)
        return 0
      }
      case 'ring': {
        const r = await client.ring()
        if (json) out.log(JSON.stringify(r, null, 2))
        else {
          out.log(`${r.name}: ${r.count} sites  ${r.home}`)
          for (const site of r.sites) out.log(`  ${site.name.padEnd(24)} ${site.proxyUrl}${site.feed ? `  feed ${site.feed}` : ''}`)
        }
        return 0
      }
      case 'edit': {
        const { flags, rest: positional } = parseFlags(words)
        const domain = positional[0]
        const key = flags.key ?? process.env.PIT_EDIT_KEY
        if (!domain || !key) return usage(out, 'pit edit DOMAIN --key KEY --field VALUE ...  (or PIT_EDIT_KEY)')
        const fields: Record<string, unknown> = {}
        const names: Record<string, string> = { 'company-url': 'companyUrl', contact: 'contactEmail' }
        for (const [flag, value] of Object.entries(flags)) if (flag !== 'key') fields[names[flag] ?? flag] = value
        if (typeof fields.services === 'string') fields.services = fields.services.split(';')
        if (typeof fields.links === 'string') fields.links = fields.links.split(/[\s,]+/).filter(Boolean)
        const l = await client.edit(domain, key, fields)
        if (json) out.log(JSON.stringify(l, null, 2))
        else
          out.log(
            `Saved https://pit.world/b/${l.domain}` +
              (l.contactResult === 'pending' ? '\nCheck that inbox: quote requests start once the confirmation link is clicked.' : '') +
              (l.contactResult && !['pending', 'unchanged', 'cleared'].includes(l.contactResult) ? `\nQuote-request address not changed: ${l.contactResult}` : '') +
              (l.contactStatus ? `\nQuote requests: ${l.contactStatus}` : ''),
          )
        return 0
      }
      case 'quote': {
        const { flags, rest: positional } = parseFlags(words)
        const domain = positional[0]
        if (!domain || !flags.name || !flags.email || !flags.message) return usage(out, 'pit quote DOMAIN --name NAME --email EMAIL --message TEXT [--phone PHONE]')
        const r = await client.quote(domain, { name: flags.name, email: flags.email, message: flags.message, ...(flags.phone ? { phone: flags.phone } : {}) })
        if (json) out.log(JSON.stringify(r, null, 2))
        else
          out.log(
            {
              sent: 'Sent. The owner replies to your email directly.',
              invalid: 'Needs a name, a real email and a message of a few words (at most three links).',
              undeliverable: "Your email's domain can't receive mail, so they couldn't reply.",
              unavailable: 'That listing is not taking messages through pit.world.',
              limited: 'That listing has had a lot of messages recently. Try again later.',
              failed: "pit.world couldn't send it just now. Try again in a few minutes.",
            }[r.status] ?? r.status,
          )
        return r.ok ? 0 : 1
      }
      case 'network': {
        const s = await client.network()
        if (json) out.log(JSON.stringify(s, null, 2))
        else {
          out.log(`Moshpit network: ${s.endings.toLocaleString('en-US')} endings, ${s.events.toLocaleString('en-US')} registry events`)
          if (s.recent.length) out.log(`Just claimed: ${s.recent.map((e) => `.${e.tld}`).join(' ')}`)
        }
        return 0
      }
      case 'fetch':
      case 'shot':
      case 'live': {
        const { webFetchCommand } = await import('./web-fetch-cli.js')
        return await webFetchCommand(command, words, { json, out, pitBase: client.base, token: (await import('./login.js')).savedToken })
      }
      case 'open': {
        const query = words.join(' ').trim()
        const url = `${client.base}/search?q=${encodeURIComponent(query)}`
        const argv = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '""', url] : ['xdg-open', url]
        spawn(argv[0]!, argv.slice(1), { detached: true, stdio: 'ignore' }).on('error', () => out.log(url)).unref()
        return 0
      }
      case 'login': {
        const { login } = await import('./login.js')
        const me = await login(client.base, (t) => out.log(t), { open: !words.includes('--no-browser') })
        out.log(`Signed in as ${me.name ?? me.sub}. Every social.<name>.pit.world and bbs.<name>.pit.world uses this account.`)
        return 0
      }
      case 'whoami': {
        const me = await (await import('./login.js')).whoami(client.base)
        if (json) out.log(JSON.stringify(me, null, 2))
        else {
          out.log(`${me.account.name ?? '(no name)'}  ${me.account.sub}${me.admin ? '  (admin)' : ''}`)
          for (const s of me.sites ?? []) out.log(`  https://${s.client_id}/`)
        }
        return 0
      }
      case 'redeem': {
        if (!words[0]) return usage(out, 'pit redeem CODE')
        const r = await (await import('./login.js')).authed(client.base, '/api/v1/redeem', { method: 'POST', body: { code: words[0] } })
        out.log(json ? JSON.stringify(r, null, 2) : `${r.message} Server months: ${r.server_months}. Use them on https://pit.world/account`)
        return 0
      }
      case 'credits': {
        const r = await (await import('./login.js')).authed(client.base, '/api/v1/credits')
        out.log(json ? JSON.stringify(r, null, 2) : `Server months: ${r.server_months}`)
        return 0
      }
      case 'invites': {
        const r = await (await import('./login.js')).authed(client.base, '/api/v1/invites')
        if (json) out.log(JSON.stringify(r, null, 2))
        else {
          out.log(`Invites left: ${r.quota.left} of ${r.quota.total}. Joined on yours: ${r.joined}.`)
          out.log(`Affiliate link: ${r.affiliate_link}`)
          for (const i of r.invites) out.log(`  ${i.created_at.slice(0, 10)}  ${i.used ? 'used' : i.revoked ? 'withdrawn' : 'open'}  ${i.note}`)
        }
        return 0
      }
      case 'invite': {
        const r = await (await import('./login.js')).authed(client.base, '/api/v1/invites', { method: 'POST', body: { note: words.join(' ') } })
        out.log(json ? JSON.stringify(r, null, 2) : `${r.link}\n(works once, for someone new; ${r.left} left)`)
        return 0
      }
      case 'logout':
        out.log((await (await import('./login.js')).logout(client.base)) ? 'Signed out; the token is revoked.' : 'Not signed in.')
        return 0
      case 'social':
      case 'bbs': {
        const name = (words[0] ?? '').toLowerCase()
        if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return usage(out, `pit ${command} NAME   (e.g. pit ${command} family.ancestry)`)
        const url = `https://${command}.${name}.pit.world/`
        out.log(url)
        const argv = process.platform === 'darwin' ? ['open', url] : process.platform === 'win32' ? ['cmd', '/c', 'start', '""', url] : ['xdg-open', url]
        if (!json) spawn(argv[0]!, argv.slice(1), { detached: true, stdio: 'ignore' }).on('error', () => {}).unref()
        return 0
      }
      case 'promo': {
        const { promoMain } = await import('./promotion-cli.js')
        return await promoMain(rest.slice(1), out, client, json).catch((error) => {
          if (error?.usage) {
            out.error(error.message)
            return 64
          }
          throw error
        })
      }
      case 'mcp':
        await (await import('./mcp.js')).runMcp()
        // Serve until the client hangs up: returning would let bin/pit exit mid-session.
        await new Promise<void>((resolve) => process.stdin.once('close', resolve))
        return 0
      case 'serve': {
        const portAt = words.indexOf('--port')
        const { serve } = await import('./server.js')
        const server = serve(portAt === -1 ? {} : { port: Number(words[portAt + 1]) })
        out.log(`pit.world listening on http://${server.hostname}:${server.port}`)
        await new Promise(() => {})
        return 0
      }
      default:
        // `pit some words` is a search.
        return main(['search', ...rest, ...(nAt === -1 ? [] : ['-n', String(n)]), ...(json ? ['--json'] : [])], out, client)
    }
  } catch (error) {
    out.error(`pit: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  }
}

/** `--flag value` pairs (and `--flag=value`), and whatever is left. */
export function parseFlags(args: string[]): { flags: Record<string, string>; rest: string[] } {
  const flags: Record<string, string> = {}
  const rest: string[] = []
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    const m = /^--([a-z][a-z-]*)(?:=(.*))?$/.exec(arg)
    if (!m) {
      rest.push(arg)
      continue
    }
    if (m[2] !== undefined) flags[m[1]!] = m[2]
    else {
      flags[m[1]!] = args[i + 1] ?? ''
      i++
    }
  }
  return { flags, rest }
}

function usage(out: Out, text: string): number {
  out.error(`usage: ${text}`)
  return 64
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)))
