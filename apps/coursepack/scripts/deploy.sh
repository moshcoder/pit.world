#!/bin/sh
# Run on the c0mpute account owner's host. Do not enable shell tracing.
set -eu
cd "$(dirname "$0")/.."
command -v c0mpute >/dev/null || { echo 'Requires the c0mpute CLI and your unlocked account identity on this machine.' >&2; exit 1; }
command -v docker >/dev/null || { echo 'The c0mpute app image build requires Docker.' >&2; exit 1; }
: "${COURSEPACK_KEY:?Set your personal CoursePack workspace key (32 or more characters).}"
[ "${#COURSEPACK_KEY}" -ge 32 ] || { echo 'Workspace key is too short.' >&2; exit 1; }
db_name=coursepack-db
if [ "${1:-}" = "--create-db" ]; then
  c0mpute db create "$db_name"
elif [ "$#" -gt 0 ]; then
  echo 'Usage: scripts/deploy.sh [--create-db]' >&2; exit 2
fi
# The owner CLI emits the credential on stdout. Keep it out of deployment logs.
conn=$(c0mpute db url "$db_name" --gateway https://gateway.c0mpute.com --json)
url=$(printf %s "$conn" | node -e 'const d=JSON.parse(require("node:fs").readFileSync(0,"utf8")); if(!d.url?.startsWith("https://"))process.exit(1);process.stdout.write(d.url)')
token=$(printf %s "$conn" | node -e 'const d=JSON.parse(require("node:fs").readFileSync(0,"utf8"));if(!d.token)process.exit(1);process.stdout.write(d.token)')
c0mpute apps secrets set coursepack "C0MPUTE_DB_URL=$url" "C0MPUTE_DB_TOKEN=$token" "COURSEPACK_KEY=$COURSEPACK_KEY"
unset conn token
# COURSEPACK_SIGN_KEY: auto (default) keeps the owner of an app first deployed from this machine, so a
# deploy box without the account identity file still works. COURSEPACK_DEPLOY_FLAGS: extra flags, e.g.
# repeated --host <peer id> to pin holders so no third-party node receives the secrets.
# shellcheck disable=SC2086
c0mpute apps deploy . --key "${COURSEPACK_SIGN_KEY:-auto}" ${COURSEPACK_DEPLOY_FLAGS:-}
c0mpute apps status coursepack --gateway https://gateway.c0mpute.com
printf '%s\n' 'Set the gateway A/AAAA and the _c0mpute-app.coursepack.pit.world TXT record with the returned app ID. Then run scripts/verify-host.sh.'
