#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 -m venv .venv
.venv/bin/python -m pip install --upgrade 'yt-dlp[default,curl-cffi]'
npm ci --ignore-scripts --no-audit --no-fund
printf '%s\n' 'Ready. Run ./coursepack fetch <url> -o course.zip'
