// Sends KUB from the game wallet. Usage: sh scripts/with-key.sh node scripts/send-kub.mjs <to> <amountKub>
import { Wallet, JsonRpcProvider, parseEther, formatEther, getAddress } from "ethers";
const [to, amt] = process.argv.slice(2);
const p = new JsonRpcProvider("https://rpc.bitkubchain.io", 96, { staticNetwork: true });
const w = new Wallet(process.env.DEPLOYER_KEY, p);
const tx = await w.sendTransaction({ to: getAddress(to), value: parseEther(amt), type: 0, gasPrice: BigInt(await p.send("eth_gasPrice", [])), gasLimit: 21000 });
console.log("sent", amt, "KUB to", to, "tx", tx.hash);
await tx.wait();
console.log("recipient balance", formatEther(await p.getBalance(to)), "game wallet", formatEther(await p.getBalance(w.address)));
