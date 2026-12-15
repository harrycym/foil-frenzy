// Opens one pack on KUB Mainnet from the game wallet, through the same library the game uses.
// Usage: sh scripts/with-key.sh node scripts/rip.mjs [tier=0] [KUB|USDT]
import { Wallet, formatEther } from "ethers";
import { FoilChain, Rarity } from "../lib/foil-chain.js";

const tier = Number(process.argv[2] ?? 0);
const currency = process.argv[3] ?? "KUB";
const chain = new FoilChain({ network: "mainnet" });
const signer = new Wallet(process.env.DEPLOYER_KEY, chain.provider);
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

log("wallet", signer.address, "balance", formatEther(await chain.provider.getBalance(signer.address)));
const bought = await chain.buyPack(signer, tier, { currency, onState: (s) => log("state", s) });
log("bought pack", bought.packId, "tx", bought.txHash);
const opened = await chain.waitForReveal(bought.packId, { signer, timeoutMs: 90000, onState: (s) => log("state", s) });
log("opened", JSON.stringify(opened, (k, v) => (typeof v === "bigint" ? v.toString() : v)));
log("balance after", formatEther(await chain.provider.getBalance(signer.address)));
void Rarity;
