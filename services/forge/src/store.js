// Everything the forge remembers, in one SQLite file (node:sqlite).
//
//   sessions       who is signed in on which host (token hashed; c0mpute key sealed)
//   pending        OAuth state between "Sign in" and the callback (verifier sealed)
//   oauth_clients  the c0mpute public client registered for each host
//   claims         who claimed a name first (ownership itself is re-checked live)
//   repos          the open-source repos a name lists on git.<name>
//   dbs            the c0mpute database a name uses on db.<name> (credentials sealed)
//   views          the views/tables a name publishes as open data
//   features       feature.agent features a name's admin published on /builder
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomToken, sha256 } from './util.js';

const SCHEMA = `
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, host TEXT NOT NULL, identity TEXT NOT NULL, display TEXT,
  via TEXT NOT NULL, c0_sealed TEXT, created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS pending (state TEXT PRIMARY KEY, host TEXT NOT NULL, kind TEXT NOT NULL, verifier_sealed TEXT,
  return_to TEXT, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS oauth_clients (host TEXT PRIMARY KEY, client_id TEXT NOT NULL, created_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS claims (name TEXT PRIMARY KEY, identity TEXT NOT NULL, claimed_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS repos (name TEXT NOT NULL, repo TEXT NOT NULL, owner_key TEXT NOT NULL, license TEXT NOT NULL,
  description TEXT, head TEXT, added_by TEXT NOT NULL, added_at INTEGER NOT NULL, PRIMARY KEY (name, repo));
CREATE TABLE IF NOT EXISTS dbs (name TEXT PRIMARY KEY, db_name TEXT NOT NULL, c0_account TEXT NOT NULL, status TEXT,
  url TEXT, ro_sealed TEXT, updated_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS views (name TEXT NOT NULL, view TEXT NOT NULL, title TEXT, added_at INTEGER NOT NULL, PRIMARY KEY (name, view));
CREATE TABLE IF NOT EXISTS features (name TEXT NOT NULL, slug TEXT NOT NULL, title TEXT, summary TEXT, added_by TEXT NOT NULL,
  added_at INTEGER NOT NULL, PRIMARY KEY (name, slug));
`;

const SESSION_DAYS = 30;

export class Store {
  constructor(path, { now = Date.now } = {}) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
    this.db = new DatabaseSync(path);
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 3000;');
    this.db.exec(SCHEMA);
    this.now = now;
  }

  q(sql) {
    return this.db.prepare(sql);
  }

  // ---- sessions: the cookie holds a random token; only its hash is stored ----
  createSession({ host, identity, display, via, c0Sealed = null }) {
    const token = randomToken(32);
    const t = this.now();
    this.q('INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?)').run(sha256(token), host, identity, display ?? null, via, c0Sealed, t, t + SESSION_DAYS * 86400_000);
    return { token, maxAge: SESSION_DAYS * 86400 };
  }

  session(host, token) {
    if (!token) return null;
    const s = this.q('SELECT * FROM sessions WHERE id = ? AND host = ?').get(sha256(token), host);
    if (!s || s.expires_at < this.now()) return null;
    return s;
  }

  setSessionC0(host, token, c0Sealed) {
    this.q('UPDATE sessions SET c0_sealed = ? WHERE id = ? AND host = ?').run(c0Sealed, sha256(token), host);
  }

  endSession(host, token) {
    if (token) this.q('DELETE FROM sessions WHERE id = ? AND host = ?').run(sha256(token), host);
  }

  // ---- OAuth round trips (10 minutes, single use) ----
  putPending({ state, host, kind, verifierSealed, returnTo }) {
    this.q('DELETE FROM pending WHERE created_at < ?').run(this.now() - 600_000);
    this.q('INSERT INTO pending VALUES (?,?,?,?,?,?)').run(state, host, kind, verifierSealed ?? null, returnTo ?? '/', this.now());
  }

  takePending(state, host) {
    const p = this.q('SELECT * FROM pending WHERE state = ? AND host = ?').get(String(state ?? ''), host);
    if (!p) return null;
    this.q('DELETE FROM pending WHERE state = ?').run(p.state);
    return p.created_at >= this.now() - 600_000 ? p : null;
  }

  oauthClient(host) {
    return this.q('SELECT client_id FROM oauth_clients WHERE host = ?').get(host)?.client_id ?? null;
  }

  setOauthClient(host, clientId) {
    this.q('INSERT OR REPLACE INTO oauth_clients VALUES (?,?,?)').run(host, clientId, this.now());
  }

  // ---- claims ----
  claim(name) {
    return this.q('SELECT * FROM claims WHERE name = ?').get(name) ?? null;
  }

  recordClaim(name, identity) {
    this.q('INSERT OR IGNORE INTO claims VALUES (?,?,?)').run(name, identity, this.now());
    return this.claim(name);
  }

  // ---- repos ----
  repos(name) {
    return this.q('SELECT * FROM repos WHERE name = ? ORDER BY added_at').all(name);
  }

  repo(name, repo) {
    return this.q('SELECT * FROM repos WHERE name = ? AND repo = ?').get(name, repo) ?? null;
  }

  addRepo(r) {
    this.q('INSERT OR REPLACE INTO repos VALUES (?,?,?,?,?,?,?,?)').run(r.name, r.repo, r.owner_key, r.license, r.description ?? null, r.head ?? null, r.added_by, this.now());
    return this.repo(r.name, r.repo);
  }

  removeRepo(name, repo) {
    return this.q('DELETE FROM repos WHERE name = ? AND repo = ?').run(name, repo).changes > 0;
  }

  // ---- databases + open data ----
  dbFor(name) {
    return this.q('SELECT * FROM dbs WHERE name = ?').get(name) ?? null;
  }

  setDb(d) {
    this.q('INSERT OR REPLACE INTO dbs VALUES (?,?,?,?,?,?,?)').run(d.name, d.db_name, d.c0_account, d.status ?? null, d.url ?? null, d.ro_sealed ?? null, this.now());
    return this.dbFor(d.name);
  }

  views(name) {
    return this.q('SELECT * FROM views WHERE name = ? ORDER BY added_at').all(name);
  }

  addView(name, view, title) {
    this.q('INSERT OR REPLACE INTO views VALUES (?,?,?,?)').run(name, view, title ?? null, this.now());
  }

  removeView(name, view) {
    return this.q('DELETE FROM views WHERE name = ? AND view = ?').run(name, view).changes > 0;
  }

  // ---- features from feature.agent ----
  features(name) {
    return this.q('SELECT * FROM features WHERE name = ? ORDER BY added_at DESC').all(name);
  }

  addFeature(f) {
    this.q('INSERT OR REPLACE INTO features VALUES (?,?,?,?,?,?)').run(f.name, f.slug, f.title ?? null, f.summary ?? null, f.added_by, this.now());
  }

  removeFeature(name, slug) {
    return this.q('DELETE FROM features WHERE name = ? AND slug = ?').run(name, slug).changes > 0;
  }
}
