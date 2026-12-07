#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade 'yt-dlp[default,curl-cffi]'
npm ci --ignore-scripts --no-audit --no-fund
# Put `coursepack` on PATH when ~/.local/bin exists and the name is free or already ours.
bin="$HOME/.local/bin"
if [ -d "$bin" ] && { [ ! -e "$bin/coursepack" ] || [ -L "$bin/coursepack" ]; }; then
  ln -sfn "$(pwd)/coursepack" "$bin/coursepack"
fi
printf '%s\n' 'Ready. Next: coursepack setup   then: coursepack doctor'
