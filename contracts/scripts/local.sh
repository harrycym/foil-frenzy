#!/bin/sh
# Local dev chain for the game: hardhat node (chain 31337, http://127.0.0.1:8545) + TestEntropy/TestUSDT/FoilPacks
# + a keeper that reveals packs ~2 s after purchase (like Durian's keeper on mainnet).
# Usage: FUND=0xYourGameWallet npm run local      Stop: npm run local:stop
cd "$(dirname "$0")/.."
LOG="${TMPDIR:-.}/foil-local-node.log"
# own process group, so stopping the keeper never takes the node down with it
perl -e 'setpgrp(0,0); exec @ARGV' npx hardhat node --hostname 127.0.0.1 --port 8545 > "$LOG" 2>&1 &
for i in $(seq 1 30); do curl -s -o /dev/null -X POST -H 'content-type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' http://127.0.0.1:8545 && break; sleep 1; done
npx hardhat run scripts/deploy.js --network localhost || exit 1
echo "node log: $LOG"
exec npx hardhat run scripts/local-keeper.js --network localhost
