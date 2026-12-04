#!/usr/bin/env node
// Operator commands on the box (same checks as the web form, recorded as "operator").
//   node src/admin.js add-repo <name> <owner-key> <repo> <SPDX> [description]
//   node src/admin.js list <name>
import { homedir } from 'node:os';
import { join } from 'node:path';
import { createGateway } from './gitgw.js';
import { detect, isAllowed, matches } from './licenses.js';
import { Store } from './store.js';
import { isName, OWNER_KEY, REPO } from './util.js';

const [cmd, name, ...rest] = process.argv.slice(2);
const store = new Store(process.env.FORGE_DB || join(homedir(), '.local/share/pit-forge/forge.db'));
const die = (m) => { console.error(m); process.exit(1); };
if (!isName(name ?? '')) die('usage: admin.js add-repo|list <name> ...');

if (cmd === 'list') {
  console.log(JSON.stringify({ repos: store.repos(name), features: store.features(name), views: store.views(name), db: store.dbFor(name) ? { ...store.dbFor(name), ro_sealed: undefined } : null }, null, 2));
} else if (cmd === 'add-repo') {
  const [owner, repo, license, description = ''] = rest;
  if (!OWNER_KEY.test(owner ?? '') || !REPO.test(repo ?? '') || !isAllowed(license ?? '')) die('add-repo <name> <64-hex owner> <repo> <OSI or public-domain SPDX> [description]');
  const gw = createGateway({ base: process.env.C0MPUTE_GATEWAY || 'https://gateway.c0mpute.com' });
  const info = await gw.info(owner, repo);
  if (!info) die('the network does not know that repo');
  if (!info.public) die('private repo: the free tier lists public repos only');
  const ref = info.head?.replace(/^refs\/heads\//, '') || 'main';
  const lic = await gw.license(owner, repo, ref);
  if (!lic) die(`no LICENSE file at ${ref}`);
  if (!matches(license, lic.text)) die(`${lic.file} reads as ${detect(lic.text) ?? 'unknown'}, not ${license}`);
  console.log(JSON.stringify(store.addRepo({ name, repo, owner_key: owner, license, description, head: ref, added_by: 'operator' })));
} else die(`unknown command ${cmd}`);
