#!/bin/sh
# Deploy Wardrobe to c0mpute. Run on the c0mpute account owner's host (vienna2). Do not enable shell tracing.
#   sh scripts/deploy.sh --create-db    first time
#   sh scripts/deploy.sh                every time after
# Optional: WARDROBE_ENV, a file of KEY=value lines set as app secrets:
#   C0MPUTE_API_KEY, OPENAI_API_KEY, ANTHROPIC_API_KEY   caption drafts (c0mpute first, the others as fallback)
#   WARDROBE_AMAZON_TAG                                  the site's Amazon Associates tracking ID, e.g. name-20
#   WARDROBE_WALMART_LINK, WARDROBE_TARGET_LINK          affiliate deep-link patterns containing {url}
#   RAINFOREST_API_KEY, BLUECART_API_KEY, REDCIRCLE_API_KEY, COUNTDOWN_API_KEY
#                                                        product data for Amazon, Walmart, Target, eBay (each optional)
#   WARDROBE_ADMIN_KEY                                   lets POST /api/v1/admin/hide take a closet off the public pages
# WARDROBE_DEPLOY_FLAGS: extra flags, e.g. repeated --host <peer id> to pin holders so no third-party node receives the secrets.
set -eu
cd "$(dirname "$0")/.."
command -v c0mpute >/dev/null || { echo 'Requires the c0mpute CLI and your account identity on this machine.' >&2; exit 1; }
command -v docker >/dev/null || { echo 'The c0mpute app image build requires Docker.' >&2; exit 1; }
db_name=wardrobe-db
if [ "${1:-}" = "--create-db" ]; then
  c0mpute db create "$db_name"
elif [ "$#" -gt 0 ]; then
  echo 'Usage: scripts/deploy.sh [--create-db]' >&2; exit 2
fi
# The owner CLI emits the credential on stdout. Keep it out of deployment logs.
conn=$(c0mpute db url "$db_name" --gateway https://gateway.c0mpute.com --json)
url=$(printf %s "$conn" | node -e 'const d=JSON.parse(require("node:fs").readFileSync(0,"utf8")); if(!d.url?.startsWith("https://"))process.exit(1);process.stdout.write(d.url)')
token=$(printf %s "$conn" | node -e 'const d=JSON.parse(require("node:fs").readFileSync(0,"utf8"));if(!d.token)process.exit(1);process.stdout.write(d.token)')
c0mpute apps secrets set wardrobe "C0MPUTE_DB_URL=$url" "C0MPUTE_DB_TOKEN=$token"
unset conn token
if [ -n "${WARDROBE_ENV:-}" ] && [ -r "$WARDROBE_ENV" ]; then
  # One secret per line, so a value is never split or joined by the shell.
  while IFS= read -r line; do
    case "$line" in ''|\#*) continue ;; *=*) c0mpute apps secrets set wardrobe "$line" >/dev/null ;; esac
  done < "$WARDROBE_ENV"
  echo 'App secrets set.'
fi
# shellcheck disable=SC2086
c0mpute apps deploy . --key "${WARDROBE_SIGN_KEY:-auto}" ${WARDROBE_DEPLOY_FLAGS:-}
c0mpute apps status wardrobe --gateway https://gateway.c0mpute.com
