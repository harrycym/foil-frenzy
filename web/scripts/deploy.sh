#!/bin/sh
# Build and publish the game to Cloudflare Pages (project foil-frenzy -> https://foil-frenzy.pages.dev).
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID in the environment (never in files).
set -e
cd "$(dirname "$0")/.."
npm run build
# the demo video sits on the same site when it exists (kept out of git; under 25 MiB)
[ -f ../media/demo.mp4 ] && cp ../media/demo.mp4 dist/demo.mp4 || true
cat > dist/_headers <<'H'
/assets/*
  Cache-Control: public, max-age=31536000, immutable
/sfx/*
  Cache-Control: public, max-age=86400
H
npx --yes wrangler@3 pages deploy dist --project-name foil-frenzy --branch main --commit-dirty=true
