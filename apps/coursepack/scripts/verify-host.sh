#!/bin/sh
set -eu
: "${COURSEPACK_KEY:?Set your CoursePack workspace key}"
url=${COURSEPACK_URL:-https://coursepack.pit.world}
# Behind the c0mpute gateway /healthz is answered by the gateway as plain "ok"; direct to the app it is {"ok":true}.
curl -fsS --max-time 15 "$url/healthz" | grep -Eq '^ok$|"ok"[[:space:]]*:[[:space:]]*true'
curl -fsS --max-time 15 -H "Authorization: Bearer $COURSEPACK_KEY" "$url/api/v1/jobs" | node -e 'if(!Array.isArray(JSON.parse(require("fs").readFileSync(0))))process.exit(1)'
curl -fsS --max-time 15 -H "Authorization: Bearer $COURSEPACK_KEY" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}' "$url/mcp" | node -e 'if(!JSON.parse(require("fs").readFileSync(0)).result.tools.some(t=>t.name==="create_archive"))process.exit(1)'
printf '%s\n' "Verified HTTPS, app health, authenticated Postgres read and MCP tools at $url"
