// Sells cards back to the treasury on KUB Mainnet from the game wallet.
// Usage: sh scripts/with-key.sh node scripts/sell.mjs <tokenId> [tokenId...]
import { Wallet } from "ethers";
import { FoilChain } from "../lib/foil-chain.js";
const chain = new FoilChain({ network: "mainnet" });
const signer = new Wallet(process.env.DEPLOYER_KEY, chain.provider);
const r = await chain.sellBack(signer, process.argv.slice(2).map(Number));
console.log(JSON.stringify(r, (k, v) => (typeof v === "bigint" ? v.toString() : v)));
