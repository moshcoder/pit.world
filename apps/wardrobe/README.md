# Wardrobe (wardrobe.pit.world)

People pick clothes from Amazon, Walmart, Target and eBay, put them in named wardrobes, and share a page
where others can buy every piece. Free, no account: a closet is a handle plus one key (`wd_…`).

## Using it

1. Open <https://wardrobe.pit.world/closet>, pick a handle, press **Create closet**, save the key.
2. **New wardrobe**, then add pieces: paste a product link, share from the store app to the installed
   PWA, or use the **Add to Wardrobe** bookmark button (Settings) on a product page.
3. **Share** tab: the link, share buttons, a caption draft, embed code. The closet shows views and Buy clicks.

Full guide: <https://wardrobe.pit.world/help>.

```sh
npm install -g https://wardrobe.pit.world/wardrobe-cli.tgz
wardrobe setup                     # make a closet, or paste your key
wardrobe create-wardrobe --title "Fall capsule"
wardrobe add-item --wardrobe SLUG --url https://www.amazon.com/dp/B0EXAMPLE1 --title "Wool coat" --price 89
wardrobe share-kit --wardrobe SLUG
wardrobe tui                       # live dashboard
wardrobe mcp                       # MCP on stdio; hosted MCP is POST /mcp
```

## How it is built

One tool registry (`src/tools.ts`) drives the HTTP API (`/api/v1/tools/<name>`), MCP (`/mcp`), the CLI/TUI
(`cli/wardrobe.mjs`, served as `/wardrobe-cli.tgz`) and the web editor (`web/app.js`). Public pages are
rendered on the server (`src/pages.ts`) on `@profullstack/css` + `@profullstack/modern-css`.

- `src/stores.ts`: a pasted link is reduced to the store's own product address (tracking and other
  people's affiliate tags removed). Only Amazon, Walmart, Target and eBay product pages are accepted, which
  also keeps `/go/<item>` from being an open redirect.
- Product details: one ordinary request as `WardrobeLinkPreview`, reading schema.org / Open Graph.
  Stores usually refuse it (robot check). We do not work around that: the person types the title, or uses
  the bookmark button / share target, which read the page in their own browser.
- Buy buttons go through `/go/<item id>`: counts the click (once per visitor per hour, no crawlers), then
  302s to the store. The curator's own Amazon Associates tag is used when they set one; otherwise the
  site's `WARDROBE_AMAZON_TAG` / `WARDROBE_WALMART_LINK` / `WARDROBE_TARGET_LINK` when configured; otherwise
  a plain store link. Pages show the affiliate disclosure whenever a link is tagged.
- Captions: `@profullstack/ai-providers` (c0mpute first, OpenAI/Anthropic fallback), with a plain
  template when no model answers.
- Moderation: `POST /api/v1/admin/hide {"handle": "...", "hidden": true}` with `WARDROBE_ADMIN_KEY`.

## Develop

```sh
npm install
npm test          # real SQL against an in-process Postgres; stores are stubbed
npm run dev       # http://localhost:8787, data in memory
```

## Deploy

On the c0mpute account owner's host (vienna2), from a copy of this directory:

```sh
WARDROBE_ENV=~/.config/wardrobe/app.env WARDROBE_DEPLOY_FLAGS="--host <peer> --host <peer>" sh scripts/deploy.sh --create-db   # first time
WARDROBE_ENV=~/.config/wardrobe/app.env WARDROBE_DEPLOY_FLAGS="--host <peer> --host <peer>" sh scripts/deploy.sh               # after
```

Name wiring is the same as property.pit.world: Porkbun TXT `_c0mpute-app.wardrobe` = `app=<id>`, an
exact-host route in cli-tools `dev2/edge/edge.json`, and `pit-proxy-cert wardrobe.pit.world`.
