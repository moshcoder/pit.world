// Local development server: the real app on http://localhost:8787 with an in-process Postgres.
// Nothing is kept between runs. Start it with: npm run dev
import {createServer} from 'node:http'
import {PGlite} from '@electric-sql/pglite'
import {Db, encodeParams} from '../src/db.ts'
import {build} from '../src/app.ts'

const port = Number(process.env.PORT || 8787), origin = `http://localhost:${port}`
const pg = new PGlite()
const db = new Db(async (query, params = []) => JSON.parse(JSON.stringify((await pg.query(query, encodeParams(params))).rows)))
await db.init()
const app = build(db, {origin, footer: async () => '', ai: async (_s, user) => ({text: 'Draft headline for local development\n\nThis is a placeholder description written without a model. Facts sent: ' + user.slice(0, 200), provider: 'local-stub'})})
createServer(async (req, res) => {
  const chunks: Buffer[] = []; for await (const c of req) chunks.push(c)
  const r = await app.fetch(new Request(new URL(req.url || '/', origin), {method: req.method, headers: req.headers as any, body: chunks.length ? Buffer.concat(chunks) : undefined}))
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()))
}).listen(port, () => console.log(`wardrobe dev server on ${origin} (data is in memory only)`))
