// Owner-only: moves treasury funds back to the game wallet. Usage: sh scripts/with-key.sh node scripts/withdraw.mjs usdt|kub [amount|all]
import { Wallet, formatUnits, parseUnits, parseEther } from "ethers";
import { FoilChain } from "../lib/foil-chain.js";
const [what, amt = "all"] = process.argv.slice(2);
const chain = new FoilChain({ network: "mainnet" });
const w = new Wallet(process.env.DEPLOYER_KEY, chain.provider);
const foil = chain.foil.connect(w);
const t = await chain.foil.treasury();
const have = what === "usdt" ? t[1] : t[0];
const amount = amt === "all" ? have : what === "usdt" ? parseUnits(amt, 6) : parseEther(amt);
const ov = { type: 0, gasPrice: BigInt(await chain.provider.send("eth_gasPrice", [])) };
const tx = what === "usdt" ? await foil.withdrawUsdt(w.address, amount, ov) : await foil.withdrawKub(w.address, amount, ov);
await tx.wait();
console.log("withdrew", what === "usdt" ? formatUnits(amount, 6) : formatUnits(amount, 18), what, "tx", tx.hash);
