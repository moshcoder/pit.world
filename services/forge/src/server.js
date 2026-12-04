#!/usr/bin/env node
// pit-forge over node:http, on loopback. pit.world forwards git.<name>/db.<name> here.
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { createApp } from './app.js';
import { createC0mpute } from './c0mpute.js';
import { createGateway } from './gitgw.js';
import { createRegistry, parseOwners } from './registry.js';
import { keyFrom } from './seal.js';
import { Store } from './store.js';

const env = process.env;
const key = keyFrom(env.FORGE_KEY);
if (!key) {
  console.error('FORGE_KEY (32 bytes, hex or base64url) is required: it seals every token at rest');
  process.exit(1);
}
const store = new Store(env.FORGE_DB || join(homedir(), '.local/share/pit-forge/forge.db'));
const handle = createApp({
  store,
  key,
  registry: createRegistry({ base: env.MOSHPIT_REGISTRY || 'https://pit.moshcode.sh', owners: parseOwners(env.FORGE_OWNERS) }),
  gateway: createGateway({ base: env.C0MPUTE_GATEWAY || 'https://gateway.c0mpute.com' }),
  c0mpute: createC0mpute({ origin: env.C0MPUTE_ORIGIN || 'https://c0mpute.com' }),
});

const port = Number(env.PORT || 8841);
const hostIp = env.BIND || '127.0.0.1';
createServer(async (req, res) => {
  try {
    // threatcrush-disable-next-line js-host-header-trust  loopback only behind pit.world; the forge routes on Host (git./db.<name>) on purpose and builds no outbound links from it
    const url = `http://${req.headers.host || 'localhost'}${req.url}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) if (v != null) headers.set(k, Array.isArray(v) ? v.join(', ') : v);
    const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : Readable.toWeb(req);
    const out = await handle(new Request(url, { method: req.method, headers, body, duplex: 'half' }));
    const h = {};
    out.headers.forEach((v, k) => {
      if (k === 'set-cookie') return;
      h[k] = v;
    });
    const cookies = out.headers.getSetCookie?.() ?? [];
    if (cookies.length) h['set-cookie'] = cookies;
    res.writeHead(out.status, h);
    if (!out.body || req.method === 'HEAD') return res.end();
    Readable.fromWeb(out.body).on('error', () => res.destroy()).pipe(res);
  } catch (e) {
    console.error('pit-forge request failed', String(e?.message || e).slice(0, 200));
    if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' });
    res.end('error\n');
  }
}).listen(port, hostIp, () => console.log(`pit-forge on http://${hostIp}:${port}`));
