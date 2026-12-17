import {createServer} from 'node:http'
import {Db, gateway} from './db.ts'
import {build} from './app.ts'
import {amazonTag, linkTemplate, ebayCampaign} from './stores.ts'
import {similar} from './market.ts'

// Secrets are read through a non-literal key so nothing inlines them.
const env = (k: string) => process.env[k]
const C0MPUTE_DB_URL = env('C0MPUTE_DB_URL'), C0MPUTE_DB_TOKEN = env('C0MPUTE_DB_TOKEN')
if (!C0MPUTE_DB_URL || !C0MPUTE_DB_TOKEN) throw Error('Set C0MPUTE_DB_URL and C0MPUTE_DB_TOKEN.')
const origin = new URL(env('WARDROBE_ORIGIN') || 'https://wardrobe.pit.world').origin, host = new URL(origin).host, PORT = env('PORT') || '8080'

const db = new Db(gateway(C0MPUTE_DB_URL, C0MPUTE_DB_TOKEN))
for (let attempt = 0; ; attempt++) {
  try { await db.init(); break } catch (e) { if (attempt >= 5) throw e; await new Promise(r => setTimeout(r, 250 * 2 ** attempt)) }
}

// The site's own affiliate IDs. All optional: without them a Buy button is a plain store link.
const house = {amazonTag: amazonTag(env('WARDROBE_AMAZON_TAG')) ?? undefined, walmartLink: linkTemplate(env('WARDROBE_WALMART_LINK')), targetLink: linkTemplate(env('WARDROBE_TARGET_LINK')), ebayCampaign: ebayCampaign(env('WARDROBE_EBAY_CAMPAIGN'))}
// eBay developer keys (optional): with them the compare page shows live eBay prices for similar items.
const ebayKeys = env('EBAY_CLIENT_ID') && env('EBAY_CLIENT_SECRET') ? {id: env('EBAY_CLIENT_ID')!, secret: env('EBAY_CLIENT_SECRET')!} : undefined
console.log('affiliate links:', Object.entries(house).filter(([, v]) => v).map(([k]) => k).join(', ') || 'none configured')

// AI: c0mpute first, OpenAI or Anthropic when it fails or is slow (house rule), through the house package.
async function ai(system: string, user: string, maxTokens = 200) {
  const {generateText} = await import('@profullstack/ai-providers')
  const r = await generateText({system, user, maxTokens})
  console.log('ai answered', r.provider, r.model)
  return {text: r.text, provider: r.provider}
}

// Footers, rendered on the server so the webring verifier can read them: the Profullstack ring row, then the pit.world footer last.
let foot = {at: 0, html: ''}
async function footer() {
  if (Date.now() - foot.at < 9e5 && foot.html) return foot.html
  const parts = await Promise.all([
    import('@profullstack/footer').then(m => m.footerHtml({site: origin + '/', since: 2026, links: [{label: 'Explore', href: '/explore'}, {label: 'Help', href: '/help'}, {label: 'API', href: '/api/v1'}]})).catch(() => ''),
    fetch(`https://pit.world/snippets/footer.html?site=${host}`, {signal: AbortSignal.timeout(2500)}).then(r => r.ok ? r.text() : '').catch(() => ''),
  ])
  const html = parts.join('\n')
  if (html.trim()) foot = {at: Date.now(), html}
  return html || foot.html
}

const app = build(db, {origin, house, ai, footer, similar: q => similar(q, ebayKeys), adminKey: env('WARDROBE_ADMIN_KEY')})
createServer(async (req, res) => {
  try {
    let n = 0; const chunks: Buffer[] = []
    for await (const chunk of req) { n += chunk.length; if (n > 65536) { res.writeHead(413).end(); return } chunks.push(chunk) }
    // The gateway and the pit.world relay do not always pass Host through, so the configured origin is authoritative.
    const r = await app.fetch(new Request(new URL(req.url || '/', origin), {method: req.method, headers: req.headers as any, body: n ? Buffer.concat(chunks) : undefined}))
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()))
  } catch { if (!res.headersSent) res.writeHead(400); res.end() }
}).listen(Number(PORT), '0.0.0.0', () => console.log(`wardrobe listening on ${PORT} for ${origin}`))
