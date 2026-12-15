#!/bin/sh
# Durian Entropy's SDK is proprietary ("Not open source; for Durianfun + authorized integrations only").
# We integrate with the canonical mainnet deployment and never publish or edit its files:
# this script downloads them into contracts/entropy/, which is gitignored.
set -e
cd "$(dirname "$0")/../contracts"
mkdir -p entropy
cd entropy
for f in EntropyConsumerV21.sol IEntropyConsumer.sol DurianEntropyV21.sol EntropyLib.sol; do
  curl -fsSLO "https://entropy.durianfun.xyz/sdk/$f"
done
echo "Durian Entropy SDK downloaded to contracts/contracts/entropy/ (not committed)."
