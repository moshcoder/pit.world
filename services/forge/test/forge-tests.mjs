import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp, identityOf } from '../src/app.js';
import { createRegistry, parseOwners } from '../src/registry.js';
import { detect, matches } from '../src/licenses.js';
import { keyFrom, seal, unseal } from '../src/seal.js';
import { Store } from '../src/store.js';
import { hmac, forgeHost } from '../src/util.js';

const KEY = keyFrom('11'.repeat(32));
const NAME = 'alt.atheism';
const OWNER_ID = 'did:key:z6MkOwner';
const STRANGER = 'coinpay:stranger';
const OK = 'a'.repeat(64);
const MIT = 'MIT License\n\nPermission is hereby granted, free of charge, to any person obtaining a copy';

const registry = {
  lookup: async (n) => (n === NAME ? { registered: true, userId: 'u1' } : null),
  owns: async (n, id) => ({ owner: n === NAME && id === OWNER_ID, how: 'test' }),
  forget() {},
};

const gateway = {
  base: 'https://gw.test',
  info: async (owner, repo) =>
    repo === 'missing' ? null : { public: repo !== 'secret', head: 'refs/heads/main', refs: { 'refs/heads/main': 'x' } },
  license: async (owner, repo) => (repo === 'nolicense' ? null : { file: 'LICENSE', text: repo === 'gpl' ? 'GNU GENERAL PUBLIC LICENSE Version 3' : MIT }),
  page: async () => new Response('<html><body><a href="/git/' + OK + '/hello/tree/main">main</a></body></html>', { headers: { 'content-type': 'text/html' } }),
  cloneUrl: (o, r) => `https://gw.test/git/${o}/${r}.git`,
  c0url: (o, r) => `c0mpute://${o}/${r}`,
};

function c0fake() {
  const calls = [];
  return {
    calls,
    register: async () => 'c0c_test',
    authorizeUrl: ({ state }) => `https://c0.test/oauth/authorize?state=${state}`,
    finish: async () => ({ key: 'c0k_abcdefghijklmnopqrstuv', id: 'acct1', did: OWNER_ID, name: 'Owner' }),
    revoke: async () => null,
    databases: (k) => ({
      list: async () => [{ name: 'site-alt-atheism', status: 'running' }],
      create: async (b) => (calls.push(['create', k, b]), { name: b.name, status: 'queued' }),
      get: async (n) => ({ name: n, status: 'running' }),
      credentials: async () => ({ url: 'https://db.test/', token: 'rw', ro_token: 'ro-secret' }),
    }),
    readSql: async (cred, q) => (calls.push(['sql', cred.ro_token, q]), { rows: [{ id: 1, title: 'hello' }] }),
  };
}

function setup() {
  const store = new Store(':memory:');
  const c0 = c0fake();
  const app = createApp({ store, registry, gateway, c0mpute: c0, key: KEY, fetch: async () => new Response(JSON.stringify({ name: 'Dark mode', origin: `https://${NAME}.pit.world` })), log: { info() {}, error() {} } });
  const session = (host, identity) => store.createSession({ host, identity, display: identity, via: 'coinpay' }).token;
  return { store, c0, app, session };
}

const req = (host, path, { method = 'GET', cookie, body } = {}) =>
  new Request(`http://127.0.0.1${path}`, { method, headers: { host, ...(cookie ? { cookie: `forge_s=${cookie}` } : {}), ...(body ? { 'content-type': 'application/x-www-form-urlencoded', origin: `https://${host}` } : {}) }, body });
const csrf = (token) => hmac(KEY, `csrf:${token}`);
const G = `git.${NAME}.pit.world`;
const D = `db.${NAME}.pit.world`;

test('hosts and identities', () => {
  assert.deepEqual(forgeHost('git.alt.atheism.pit.world'), { service: 'git', name: 'alt.atheism', host: 'git.alt.atheism.pit.world' });
  assert.equal(forgeHost('git.pit.world'), null);
  assert.equal(forgeHost('bbs.alt.atheism.pit.world'), null);
  assert.equal(identityOf('coinpay', { sub: 'did:key:z1' }), 'did:key:z1');
  assert.equal(identityOf('coinpay', { sub: 'uuid-1' }), 'coinpay:uuid-1');
  assert.equal(identityOf('c0mpute', { id: 'a', did: 'did:key:z1' }), 'did:key:z1');
  assert.equal(identityOf('c0mpute', { id: 'a', did: null }), 'c0mpute:a');
});

test('sealed secrets only open with the same key and binding', () => {
  const s = seal(KEY, 'c0k_secret', 'c0:1');
  assert.ok(!s.includes('c0k_secret'));
  assert.equal(unseal(KEY, s, 'c0:1'), 'c0k_secret');
  assert.equal(unseal(KEY, s, 'c0:2'), null);
  assert.equal(unseal(keyFrom('22'.repeat(32)), s, 'c0:1'), null);
});

test('licenses: declared must match the file', () => {
  assert.ok(matches('MIT', MIT));
  assert.equal(detect('This is free and unencumbered software released into the public domain.'), 'Unlicense');
  assert.equal(detect('GNU AFFERO GENERAL PUBLIC LICENSE Version 3'), 'AGPL-3.0');
  assert.equal(detect('All rights reserved.'), null);
});

test('anyone reads; a name not on Moshpit is a 404', async () => {
  const { app } = setup();
  const r = await app(req(G, '/'));
  assert.equal(r.status, 200);
  const page = await r.text();
  assert.match(page, /Sign in with CoinPay/);
  assert.match(page, /Sign in with c0mpute/);
  assert.doesNotMatch(page, /Add a repo/);
  assert.equal((await app(req('git.not.here.pit.world', '/'))).status, 404);
});

test('a non-owner is read-only and cannot add repos', async () => {
  const { app, session, store } = setup();
  const t = session(G, STRANGER);
  const page = await (await app(req(G, '/', { cookie: t }))).text();
  assert.match(page, /read-only/);
  assert.match(page, /pit-admin=coinpay:stranger/);
  const r = await app(req(G, '/admin/repos', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&owner=${OK}&repo=hello&license=MIT` }));
  assert.equal(r.status, 303);
  assert.match(decodeURIComponent(r.headers.get('location')), /only the holder of alt\.atheism/);
  assert.equal(store.repos(NAME).length, 0);
  const claim = await app(req(G, '/admin/claim', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}` }));
  assert.match(decodeURIComponent(claim.headers.get('location')), /does not show/);
  assert.equal(store.claim(NAME), null);
});

test('the owner claims, adds an MIT repo, and it browses and clones', async () => {
  const { app, session, store } = setup();
  const t = session(G, OWNER_ID);
  const page = await (await app(req(G, '/', { cookie: t }))).text();
  assert.match(page, /admin/);
  assert.match(page, /Add a repo/);
  const c = await app(req(G, '/admin/claim', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}` }));
  assert.match(decodeURIComponent(c.headers.get('location')), /You are the admin/);
  // no CSRF token: refused
  const bad = await app(req(G, '/admin/repos', { method: 'POST', cookie: t, body: `owner=${OK}&repo=hello&license=MIT` }));
  assert.match(decodeURIComponent(bad.headers.get('location')), /session expired/);
  const post = (repo, license) => app(req(G, '/admin/repos', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&owner=${OK}&repo=${repo}&license=${license}&description=hi` }));
  assert.match(decodeURIComponent((await post('secret', 'MIT')).headers.get('location')), /private/);
  assert.match(decodeURIComponent((await post('nolicense', 'MIT')).headers.get('location')), /no LICENSE/);
  assert.match(decodeURIComponent((await post('gpl', 'MIT')).headers.get('location')), /reads as GPL-3\.0/);
  assert.match(decodeURIComponent((await post('hello', 'Proprietary')).headers.get('location')), /OSI/);
  assert.match(decodeURIComponent((await post('hello', 'MIT')).headers.get('location')), /Added hello \(MIT\)/);
  assert.equal(store.repos(NAME)[0].license, 'MIT');

  const list = await (await app(req(G, '/'))).text();
  assert.match(list, /git clone https:\/\/git\.alt\.atheism\.pit\.world\/hello\.git/);
  const view = await app(req(G, '/hello'));
  const body = await view.text();
  assert.match(body, /href="\/hello\/tree\/main"/);
  assert.match(body, /git\.alt\.atheism/);
  const clone = await app(req(G, '/hello.git/info/refs?service=git-upload-pack'));
  assert.equal(clone.status, 302);
  assert.equal(clone.headers.get('location'), `https://gw.test/git/${OK}/hello.git/info/refs?service=git-upload-pack`);

  const api = await (await app(req('pit.world', `/api/forge/sites/${NAME}`))).json();
  assert.equal(api.git.repos[0].clone, 'https://git.alt.atheism.pit.world/hello.git');
  assert.equal(api.admin.claimed, true);
});

test('feature.agent features: only ones built for the site', async () => {
  const { app, session, store } = setup();
  const t = session(G, OWNER_ID);
  const r = await app(req(G, '/admin/features', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&slug=${encodeURIComponent('https://feature.agent.pit.world/f/AbCd1234')}` }));
  assert.match(decodeURIComponent(r.headers.get('location')), /Published Dark mode/);
  assert.equal(store.features(NAME)[0].slug, 'AbCd1234');
});

test('db: c0mpute sign-in seals the key; create, use and publish a view', async () => {
  const { app, store, c0 } = setup();
  const start = await app(req(D, '/auth/c0mpute'));
  assert.equal(start.status, 303);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const cb = await app(req(D, `/auth/c0mpute/callback?code=abc&state=${state}`));
  const tok = /forge_s=([^;]+)/.exec(cb.headers.get('set-cookie'))[1];
  const s = store.session(D, decodeURIComponent(tok));
  assert.equal(s.identity, OWNER_ID);
  assert.ok(s.c0_sealed && !s.c0_sealed.includes('c0k_'));
  const t = decodeURIComponent(tok);
  // replayed state is refused
  const again = await app(req(D, `/auth/c0mpute/callback?code=abc&state=${state}`));
  assert.match(decodeURIComponent(again.headers.get('location')), /expired/);

  const created = await app(req(D, '/admin/db/create', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&db=site-alt-atheism` }));
  assert.match(decodeURIComponent(created.headers.get('location')), /queued/);
  assert.deepEqual(c0.calls[0], ['create', 'c0k_abcdefghijklmnopqrstuv', { name: 'site-alt-atheism' }]);
  await app(req(D, '/admin/db/use', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&db=site-alt-atheism` }));
  const d = store.dbFor(NAME);
  assert.equal(d.url, 'https://db.test/');
  assert.ok(d.ro_sealed && !d.ro_sealed.includes('ro-secret'));
  const pub = await app(req(D, '/admin/views', { method: 'POST', cookie: t, body: `csrf=${csrf(t)}&view=public.posts&title=Posts` }));
  assert.match(decodeURIComponent(pub.headers.get('location')), /Published public\.posts/);
  assert.equal(c0.calls.at(-1)[2], 'SELECT * FROM "public"."posts" LIMIT 200');
  const data = await (await app(req(D, '/views/public.posts.json'))).json();
  assert.deepEqual(data.rows, [{ id: 1, title: 'hello' }]);
  const csv = await (await app(req(D, '/views/public.posts.csv'))).text();
  assert.equal(csv, 'id,title\n1,hello\n');
  const anon = await (await app(req(D, '/'))).text();
  assert.match(anon, /Posts/);
  assert.doesNotMatch(anon, /Publish open data/);
});

test('registry: owner link or a pit-admin record, never anything else', async () => {
  const fetch = async (url) => {
    if (url.includes('/tlds/atheism/names')) return new Response(JSON.stringify({ names: [{ label: 'alt', user_id: 'u1' }] }));
    if (url.includes('/records?name=alt.atheism')) return new Response(JSON.stringify({ records: [{ type: 'TXT', value: 'pit-admin=c0mpute:acct9' }, { type: 'TXT', value: 'hello' }] }));
    return new Response('{}', { status: 404 });
  };
  const r = createRegistry({ base: 'https://reg.test', owners: parseOwners('u1=did:key:zA,did:key:zB;u2=did:key:zC'), fetch });
  assert.equal((await r.owns('alt.atheism', 'did:key:zB')).owner, true);
  assert.equal((await r.owns('alt.atheism', 'c0mpute:acct9')).owner, true);
  assert.equal((await r.owns('alt.atheism', 'did:key:zC')).owner, false);
  assert.equal((await r.owns('alt.atheism', 'anthony@profullstack.com')).owner, false);
  assert.equal((await r.owns('nope.here', 'did:key:zA')).owner, false);
});
