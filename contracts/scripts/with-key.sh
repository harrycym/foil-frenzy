#!/bin/sh
# Runs one command with the game deployer key in DEPLOYER_KEY, read from the Paperclip secret store.
# The key is never printed or written to disk. Usage: sh scripts/with-key.sh npx hardhat run scripts/deploy.js --network kubMainnet
set -e
base="${PAPERCLIP_API_URL%/}"; base="${base%/api}"
DEPLOYER_KEY="$(curl -sf -X POST -H "Authorization: Bearer $PAPERCLIP_API_KEY" "$base/api/agents/me/secrets/${KEY_NAME:-kub-deployer-private-key}/value" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);const v=j.value??j.secret?.value;if(!v){process.exit(2)}process.stdout.write(v)})')" || { echo "could not read the deployer key from the secret store" >&2; exit 1; }
export DEPLOYER_KEY
exec "$@"
