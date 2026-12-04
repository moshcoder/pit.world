# pit-forge

`git.<name>.pit.world` and `db.<name>.pit.world` for every [Moshpit](https://pit.world) name:
free git hosting for the name's open-source and public-domain projects, and an open database,
both on the [c0mpute](https://c0mpute.com) network. Pilot: [git.alt.atheism.pit.world](https://git.alt.atheism.pit.world).

| Host | What anyone sees | What the name's holder can do |
|---|---|---|
| `git.<name>.pit.world` | the repos it lists, each with its license, a web view (files, README, history) and a clone URL | add a public [c0mpute git](https://github.com/profullstack/c0mpute/blob/master/docs/git-hosting.md) repo (license required and checked against its LICENSE file), publish [feature.agent](https://feature.agent.pit.world) features for the site's `/builder` |
| `db.<name>.pit.world` | published views/tables as HTML, JSON and CSV | connect c0mpute, create or pick a c0mpute Postgres (pgvector + PostGIS), publish views; schema, migrations and SQL in [dbml.db](https://dbml.db.pit.world) |

`git clone https://git.<name>.pit.world/<repo>.git` works with plain git (the forge hands git to
a c0mpute gateway's dumb-HTTP endpoint).

## Who is admin

Sign in with **CoinPay** (through pit.world's bridge, the same account as `bbs.`/`social.`) or
with **c0mpute** (OAuth 2.1 + PKCE, scope `db`). An identity is the CoinPay DID when there is one,
so both sign-ins name the same person. That identity manages a name only while the Moshpit
registry says it holds the name:

- the registry account holding the name is linked to the identity in `FORGE_OWNERS`
  (operator config, `<registry user id>=<identity>[,<identity>]`), or
- the name publishes a TXT record `pit-admin=<identity>` (only its holder can).

Never by email. Everyone else is read-only. The first claim is recorded; ownership is re-checked
on every request (cached a minute).

## Free tier: open source and public domain only

A repo lists when it is public on c0mpute git and declares an OSI license (MIT, Apache-2.0, GPL,
AGPL, LGPL, MPL-2.0, BSD, ISC, 0BSD, Zlib, EPL-2.0) or a public-domain dedication (Unlicense,
CC0-1.0), and its LICENSE/COPYING file reads as that license.

## Secrets

c0mpute keys and database reader tokens are sealed at rest with AES-256-GCM (`FORGE_KEY`, bound to
the row they belong to) and never logged. Session cookies are random; only their hash is stored.
CoinPay sign-in uses the per-host bridge secret pit.world passes over loopback, so this service never
holds pit.world's bridge key.

## API

`GET /api/forge/sites/<name>` (also at `https://pit.world/api/forge/sites/<name>`, CORS `*`): the
name's repos, database, published views and builder features. The waitlist sites' `/builder` page
reads it.

## Operator

`node src/admin.js add-repo <name> <owner-key> <repo> <SPDX> [description]` runs the same checks as the web form (public, LICENSE matches) and records `added_by: operator`; `node src/admin.js list <name>` prints what a name lists.

## Run

Node 24, one dependency (`@profullstack/bridges`). `npm test`. On dev2: `sh services/forge/deploy/deploy.sh`
(user unit `pit-forge`, 127.0.0.1:8841, env in `~/.config/pit-forge/env`). pit.world forwards
`git.*`/`db.*` hosts here (`PIT_FORGE_URL`).

MIT
