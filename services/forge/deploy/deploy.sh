#!/bin/sh
# Deploy pit-forge on dev2 as the anthony user (never root): ff a sparse pit.world
# checkout to a sha on main, install the forge's one dependency, restart the user unit.
#   sh services/forge/deploy/deploy.sh [sha]
# First run also writes ~/.config/pit-forge/env (0600) with a fresh FORGE_KEY.
set -eu
DIR="$HOME/www/pit-forge"
if [ ! -d "$DIR/.git" ]; then
  git clone -q --filter=blob:none --sparse https://github.com/moshcoder/pit.world.git "$DIR"
  git -C "$DIR" sparse-checkout set services/forge
fi
cd "$DIR"
git fetch -q origin main
git checkout -q --detach "${1:-origin/main}"
cd services/forge
npm install --omit=dev --no-package-lock --no-audit --no-fund --silent
ENVF="$HOME/.config/pit-forge/env"
if [ ! -f "$ENVF" ]; then
  mkdir -p "$(dirname "$ENVF")"
  umask 077
  printf 'PORT=8841\nFORGE_KEY=%s\nFORGE_OWNERS=\n' "$(node -e 'process.stdout.write(require("crypto").randomBytes(32).toString("hex"))')" > "$ENVF"
fi
mkdir -p "$HOME/.config/systemd/user"
# systemd --user has no mise/nvm PATH: pin the node this script ran with.
# threatcrush-disable-next-line devenv-persistence-write  this IS the deploy: the forge runs as a systemd user unit by design
sed "s#^ExecStart=.*#ExecStart=$(command -v node) src/server.js#" deploy/pit-forge.service > "$HOME/.config/systemd/user/pit-forge.service"
systemctl --user daemon-reload
# threatcrush-disable-next-line devenv-persistence-write  enabling the forge user unit is the point of this script
systemctl --user enable pit-forge >/dev/null 2>&1 || true
systemctl --user restart pit-forge
sleep 1
curl -fsS http://127.0.0.1:8841/.forge/health && echo
