import {createServer} from 'node:http'
import {Db, gateway} from './db.ts'
import {build} from './app.ts'
import {Fault} from './core.ts'

const {C0MPUTE_DB_URL, C0MPUTE_DB_TOKEN, PROPMAN_ORIGIN = 'https://property.pit.world', PORT = '8080'} = process.env
if (!C0MPUTE_DB_URL || !C0MPUTE_DB_TOKEN) throw Error('Set C0MPUTE_DB_URL and C0MPUTE_DB_TOKEN.')
const origin = new URL(PROPMAN_ORIGIN).origin, host = new URL(origin).host

const db = new Db(gateway(C0MPUTE_DB_URL, C0MPUTE_DB_TOKEN))
for (let attempt = 0; ; attempt++) {
  try { await db.init(); break } catch (e) { if (attempt >= 5) throw e; await new Promise(r => setTimeout(r, 250 * 2 ** attempt)) }
}

// AI: c0mpute first, OpenAI or Anthropic when it fails or is slow (house rule), through the house package.
async function ai(system: string, user: string, maxTokens = 400) {
  const {generateText} = await import('@profullstack/ai-providers')
  try {
    const r = await generateText({system, user, maxTokens})
    console.log('ai answered', r.provider, r.model)
    return {text: r.text, provider: r.provider}
  } catch (e) {
    console.error('ai failed', e)
    throw new Fault(503, 'The AI writers are busy right now. Try again in a minute, or write the listing yourself.')
  }
}

// Footers, rendered on the server so the webring verifier can read them: the Profullstack ring row, then the pit.world footer last.
let foot = {at: 0, html: ''}
async function footer() {
  if (Date.now() - foot.at < 9e5 && foot.html) return foot.html
  const parts = await Promise.all([
    import('@profullstack/footer').then(m => m.footerHtml({site: origin + '/', since: 2026, links: [{label: 'Listings', href: '/listings'}, {label: 'Help', href: '/help.html'}, {label: 'API', href: '/api/v1'}, {label: 'Data: nichedb.dev', href: 'https://nichedb.dev/c/housing'}]})).catch(() => ''),
    fetch(`https://pit.world/snippets/footer.html?site=${host}`, {signal: AbortSignal.timeout(2500)}).then(r => r.ok ? r.text() : '').catch(() => ''),
  ])
  const html = parts.join('\n')
  if (html.trim()) foot = {at: Date.now(), html}
  return html || foot.html
}

const app = build(db, {origin, ai, footer, warm: true})
createServer(async (req, res) => {
  try {
    let n = 0; const chunks: Buffer[] = []
    for await (const chunk of req) { n += chunk.length; if (n > 65536) { res.writeHead(413).end(); return } chunks.push(chunk) }
    // The gateway and the pit.world relay do not always pass Host through, so the configured origin is authoritative.
    const r = await app.fetch(new Request(new URL(req.url || '/', origin), {method: req.method, headers: req.headers as any, body: n ? Buffer.concat(chunks) : undefined}))
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()))
  } catch { if (!res.headersSent) res.writeHead(400); res.end() }
}).listen(Number(PORT), '0.0.0.0', () => console.log(`propman listening on ${PORT} for ${origin}`))
