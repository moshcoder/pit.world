#!/usr/bin/env bash
# On dev2: keep one ssh connection to a remote pitbot box carrying
#   -R 6396 -> dev2's pitbot Redis   (remote workers' queues)
#   -R 5601 -> pit-world-supabase    (the site frontier)
#   -L 8817 <- the remote index API  (pit.world's CRAWLER_STATUS_URL / PIT_INDEX_URL)
# All three ends bind 127.0.0.1 only. Blocks while the link is up; cron restarts it:
#
#   * * * * * flock -n /tmp/pitbot-tunnel.lock bash .../deploy/crawler-remote/tunnel.sh devchovy >> ~/www/pit-crawler/tunnel.log 2>&1
#
# Forwards after the host replace that default set. Since 2026-12-02 Redis and the crawler
# live on vienna2 (install.sh --hub), and since 2026-12-04 the search index too (its Postgres
# on vienna2 /mnt/vdb, pitbot-index API on vienna2 127.0.0.1:8808), so:
#   dev2:   tunnel.sh vienna2  -R 127.0.0.1:5601:127.0.0.1:5601 -L 127.0.0.1:8817:127.0.0.1:8808
#   dev2:   tunnel.sh devchovy -R 127.0.0.1:5601:127.0.0.1:5601   (vienna's page workers: frontier only)
#   vienna: tunnel.sh <vienna2> -L 127.0.0.1:6396:127.0.0.1:6396
# (8818 is taken on dev2; nothing reads the hub crawler's own /stats from dev2.)
set -u
HOST=${1:?usage: tunnel.sh <ssh-host> [ssh forward options...]}
shift
if [ $# -eq 0 ]; then
  set -- -R 127.0.0.1:6396:127.0.0.1:6396 -R 127.0.0.1:5601:127.0.0.1:5601 -L 127.0.0.1:8817:127.0.0.1:8807
fi
echo "$(date -u +%FT%TZ) tunnel to $HOST up"
ssh -N -o BatchMode=yes -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 "$@" "$HOST"
echo "$(date -u +%FT%TZ) tunnel to $HOST down (exit $?)"
