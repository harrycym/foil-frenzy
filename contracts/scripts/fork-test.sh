#!/bin/sh
# Runs the fork tests against a local copy of KUB Mainnet at a block a few seconds old
# (the public RPC keeps only ~128 blocks of state). Run it rarely: it reads from the public RPC.
set -e
hex=$(curl -s -X POST -H 'Content-Type: application/json' --data '{"jsonrpc":"2.0","id":1,"method":"eth_blockNumber","params":[]}' https://rpc.bitkubchain.io | sed 's/.*"result":"\(0x[0-9a-fA-F]*\)".*/\1/')
export FORK=1 FORK_BLOCK=$(( $(printf '%d' "$hex") - 3 ))
echo "forking KUB Mainnet at block $FORK_BLOCK"
exec npx hardhat test "${@:-test/fork.test.js}"
