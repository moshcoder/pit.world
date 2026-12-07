# Property Manager (propman)

Rentals and commercial property in one place: properties, units, tenants, leases, a rent ledger and maintenance tickets, compared against public property records. Live at <https://property.pit.world>, hosted on c0mpute.

One codebase, six surfaces that cannot drift, because each reads the same tool list (`src/tools.ts`) through the same API:

| Surface | Where |
| --- | --- |
| Web app (PWA) | <https://property.pit.world> |
| API | `GET /api/v1/tools`, `POST /api/v1/tools/<name>`, REST on `/api/v1/{properties,units,tenants,leases,tickets}` |
| MCP | `https://property.pit.world/mcp` (workspace key as Bearer token) |
| CLI + TUI | `npm i -g https://property.pit.world/propman-cli.tgz`, then `propman setup`, `propman tui` |
| Desktop (Electron, CLI inside) | `desktop/`; installers at <https://property.pit.world/download> |
| Mobile (Expo, Android + iOS) | `mobile/`; Android APK at <https://property.pit.world/download> |

The user guide, start to finish, is `web/help.html` (served at `/help.html`).

## How it works

- **No accounts.** `POST /api/v1/workspaces` returns one key (`pm_…`). Only its SHA-256 is stored. Every record carries its workspace id and every query filters on it.
- **Records** are described once in `src/model.ts`; the table, validation, REST routes, MCP tools, CLI flags and web forms all come from that description.
- **Money** is a ledger of charges, payments and expenses. `post_rent` charges each active lease once per month (a unique index makes repeats harmless). A lease's balance is charges minus payments.
- **Market data** is not ours. `src/market.ts` reads <https://nichedb.dev/c/housing> (recorded sales, listings, permits, statistics; keyless) and the US Census geocoder. Coverage is by jurisdiction; an area with no records shows none. Never MLS feeds, which are licensed.
- **Public listings.** A unit published on purpose is served as an [OpenListing](https://logicsrc.com/docs/openlisting) document at `/listings/<id>` (JSON by default, HTML to browsers) and indexed at `/.well-known/openlisting.json`, which nichedb's `listings` collection reads. Street addresses and tenants are never published; location precision is `postal_code`. Closed listings stay served for 90 days.
- **AI** (`draft_listing`) goes through `@profullstack/ai-providers`: c0mpute first, OpenAI/Anthropic as fallback. Only unit facts (size, type, city) are sent, because prompts reach peer nodes.
- **Database**: c0mpute Postgres over its HTTPS SQL gateway, one statement per request (`src/db.ts`).

## Develop

```sh
npm install
npm test          # the real SQL against an in-process Postgres (PGlite)
npm run dev       # http://localhost:8787, data in memory only
PROPMAN_URL=http://localhost:8787 node cli/propman.mjs setup --name Dev
```

## Deploy

On the c0mpute account owner's host (vienna2), from a copy of this directory:

```sh
sh scripts/deploy.sh --create-db   # first time only
sh scripts/deploy.sh               # afterwards
```

`PROPMAN_DEPLOY_FLAGS="--host <peer> --host <peer>"` pins holders. `PROPMAN_AI_ENV=/path/to/file` sets the AI provider keys as app secrets. The name needs a `_c0mpute-app.property.pit.world` TXT record (`app=<id>`), a relay certificate and an edge entry, the same as CoursePack.

## Desktop and mobile

- **Desktop** (`desktop/`, Electron): the window loads https://property.pit.world (the same build as the PWA). It adds window state, a menu, `propman://` links (`propman://homes/<id>`, `propman://money`), notifications for rent due and urgent tickets (polls `rent_roll` and `list_tickets` every 30 minutes), an offline screen, and the workspace key in the OS keychain through `safeStorage` (`web/app.js` uses `window.propmanDesktop` when present instead of localStorage). The CLI is staged with its dependencies into `resources/cli`; the app writes a `propman` shim (`~/.local/bin/propman`, or `%LOCALAPPDATA%\PropertyManager\bin\propman.cmd`) that runs it with `ELECTRON_RUN_AS_NODE=1`. On Linux a launcher in front of the binary adds `--no-sandbox` where Ubuntu 24.04+ blocks Chromium's sandbox, and `propman-desktop --cli ...` runs the CLI headless. `npm test` covers the pure parts; `--smoke=<png>` launches, checks the keychain bridge and screenshots (CI runs it).
- **Mobile** (`mobile/`, Expo SDK 58): native screens, not a web view. Home search (Buy, Rent, Sold) with filters, cards and a tile map drawn from `/tiles` (no map SDK or key); a home page with photo gallery and payment calculator; landlord tabs for summary, rent roll, record payment and repair tickets with the key in SecureStore; monthly local notifications on each lease's due day plus a late-rent notice.
- **Builds and releases**: `.github/workflows/propman-apps.yml` builds Linux (AppImage, deb), Windows (nsis), macOS (universal dmg, unsigned), Android (APK + AAB, signed with the key in vault `propman-android--signing`, mirrored to repo secrets `PROPMAN_ANDROID_*`) and an iOS simulator build, runs the desktop smoke test and installs the APK on an emulator. Pushing a tag `propman-vX.Y.Z` (matching `desktop/package.json` and `mobile/app.json`) publishes them to a GitHub release (never marked Latest; the pit.world releases keep that). `/download` lists the newest one.
- **Stores** are not set up: Google Play needs a developer account and an upload of the AAB, the App Store needs an Apple Developer membership and signing, and the macOS dmg needs a Developer ID certificate to be notarized. Release through sh1pt once those exist.

## Not built yet

Tenant logins, online rent payment (CoinPay), document storage, photos on listings, recurring charges other than rent, currencies other than a `$` display.
