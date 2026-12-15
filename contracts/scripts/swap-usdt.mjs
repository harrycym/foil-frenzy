// Swaps between KUB and USDT on KUBLERX (router and pool from the organisers' guide), from the game wallet.
// Usage: sh scripts/with-key.sh node scripts/swap-usdt.mjs buy <kubAmount>    KUB -> USDT
//        sh scripts/with-key.sh node scripts/swap-usdt.mjs sell <usdtAmount>  USDT -> KKUB -> KUB (via the Unwrapper)
// DRY=1: quote and estimate only, nothing is sent.
import { Wallet, Contract, JsonRpcProvider, parseEther, parseUnits, formatUnits, formatEther } from "ethers";

const ROUTER = "0x6A37687F06780ee8B1b8634b7f7c053cCc58672a";
const QUOTER = "0x63661462C66f13eD121f394Dc57726c1c33672de";
const KKUB = "0x67eBD850304c70d983B2d1b93ea79c7CD6c3F6b5";
const USDT = "0x21CdC3706B8C7B1836Df0E533Dd884069521350B";
// KKUB.withdraw is KYC-gated on mainnet (and so is the router's unwrapWETH9); this contract unwraps for anyone
const UNWRAPPER = "0xff76DD8086428EBC4Ed1b14B0e56E95eDc46a315";
const FEE = 500;
const ERC20 = ["function balanceOf(address) view returns (uint256)", "function allowance(address,address) view returns (uint256)", "function approve(address,uint256)"];

const [mode, amountArg] = process.argv.slice(2);
if (!["buy", "sell"].includes(mode) || !amountArg) throw new Error("usage: swap-usdt.mjs buy|sell <amount>");
const sell = mode === "sell";
const amountIn = sell ? parseUnits(amountArg, 6) : parseEther(amountArg);
const [tokenIn, tokenOut] = sell ? [USDT, KKUB] : [KKUB, USDT];

const p = new JsonRpcProvider("https://rpc.bitkubchain.io", 96, { staticNetwork: true });
const w = new Wallet(process.env.DEPLOYER_KEY, p);
const quoter = new Contract(QUOTER, ["function quoteExactInputSingle((address tokenIn,address tokenOut,uint256 amountIn,uint24 fee,uint160 sqrtPriceLimitX96)) returns(uint256,uint160,uint32,uint256)"], p);
const router = new Contract(ROUTER, ["function exactInputSingle((address tokenIn,address tokenOut,uint24 fee,address recipient,uint256 deadline,uint256 amountIn,uint256 amountOutMinimum,uint160 sqrtPriceLimitX96)) payable returns (uint256)"], w);
const usdt = new Contract(USDT, ERC20, w);
const kkub = new Contract(KKUB, ERC20, w);
const unwrapper = new Contract(UNWRAPPER, ["function withdraw(uint256 amount)"], w);
const ov = async () => ({ type: 0, gasPrice: BigInt(await p.send("eth_gasPrice", [])) });
const balances = async () => `USDT ${formatUnits(await usdt.balanceOf(w.address), 6)}, KKUB ${formatEther(await kkub.balanceOf(w.address))}, KUB ${formatEther(await p.getBalance(w.address))}`;

console.log("before:", await balances());
const [out] = await quoter.quoteExactInputSingle.staticCall({ tokenIn, tokenOut, amountIn, fee: FEE, sqrtPriceLimitX96: 0 });
const min = (out * 995n) / 1000n; // 0.5% slippage
console.log("quote", amountArg, sell ? "USDT ->" : "KUB ->", sell ? formatEther(out) + " KUB" : formatUnits(out, 6) + " USDT", "(min", sell ? formatEther(min) : formatUnits(min, 6), ")");
if (process.env.DRY) process.exit(0);

if (sell) {
  if ((await usdt.balanceOf(w.address)) < amountIn) throw new Error("not enough USDT");
  const allowance = await usdt.allowance(w.address, ROUTER);
  if (allowance < amountIn) {
    if (allowance > 0n) await (await usdt.approve(ROUTER, 0n, await ov())).wait(); // Tether: reset to 0 first
    await (await usdt.approve(ROUTER, amountIn, await ov())).wait();
  }
}
const params = { tokenIn, tokenOut, fee: FEE, recipient: w.address, deadline: Math.floor(Date.now() / 1000) + 600, amountIn, amountOutMinimum: min, sqrtPriceLimitX96: 0 };
const value = sell ? 0n : amountIn;
const gas = await router.exactInputSingle.estimateGas(params, { value });
const tx = await router.exactInputSingle(params, { value, ...(await ov()), gasLimit: (gas * 13n) / 10n });
console.log("swap tx", tx.hash);
await tx.wait();

if (sell) {
  const got = await kkub.balanceOf(w.address);
  await (await kkub.approve(UNWRAPPER, got, await ov())).wait();
  await unwrapper.withdraw.staticCall(got);
  const utx = await unwrapper.withdraw(got, await ov());
  console.log("unwrap tx", utx.hash);
  await utx.wait();
}
console.log("after:", await balances());
