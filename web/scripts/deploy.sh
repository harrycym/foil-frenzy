#!/bin/sh
# Build and publish the game to Cloudflare Pages (project foil-frenzy -> https://foil-frenzy.pages.dev).
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the environment (never in files).
set -e
cd "$(dirname "$0")/.."
npm run build
# the demo video sits on the same site when it exists (kept out of git; under 25 MiB)
[ -f ../media/demo.mp4 ] && cp ../media/demo.mp4 dist/demo.mp4 || true
# No long "immutable" cache on /assets: right after a deploy the site can briefly answer a new
# asset with the HTML page, and a year-long cache would keep that broken answer on players' phones.
cat > dist/_headers <<'H'
/sfx/*
  Cache-Control: public, max-age=86400
H
npx --yes wrangler@3 pages deploy dist --project-name foil-frenzy --branch main --commit-dirty=true
