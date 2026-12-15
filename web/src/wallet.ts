// Ways to sign: the game wallet (a key kept in this browser, no pop-ups) or a browser wallet (MetaMask, OKX, KUB Wallet's in-app browser...).
import { BrowserProvider, Wallet, Interface, toBeHex, parseEther } from "ethers";
import { ChainBackend, NETWORK, reader } from "./backend";
import { ADDRESSES } from "../../contracts/lib/generated.js";

const BURNER_KEY = "ff.gamewallet.v1";

export function hasGameWallet() { return !!localStorage.getItem(BURNER_KEY); }

export function gameWallet(): Wallet {
  const chain = reader()!;
  let pk = localStorage.getItem(BURNER_KEY);
  if (!pk) {
    pk = Wallet.createRandom().privateKey;
    localStorage.setItem(BURNER_KEY, pk);
  }
  return new Wallet(pk, chain.provider);
}

export function gameWalletBackupKey() { return localStorage.getItem(BURNER_KEY) || ""; }

export async function connectGameWallet() {
  const w = gameWallet();
  return new ChainBackend(w, w.address, "Game wallet");
}

const CHAIN_PARAMS = {
  mainnet: {
    chainId: toBeHex(96),
    chainName: "KUB Mainnet",
    nativeCurrency: { name: "KUB", symbol: "KUB", decimals: 18 },
    rpcUrls: ["https://rpc.bitkubchain.io"],
    blockExplorerUrls: ["https://www.kubscan.com"],
  },
  local: {
    chainId: toBeHex(31337),
    chainName: "Foil local",
    nativeCurrency: { name: "KUB", symbol: "KUB", decimals: 18 },
    rpcUrls: ["http://127.0.0.1:8545"],
    blockExplorerUrls: [],
  },
};

export function hasBrowserWallet() { return !!(window as any).ethereum; }

export async function connectBrowserWallet() {
  const eth = (window as any).ethereum;
  if (!eth) throw new Error("No browser wallet found. Open this page in your wallet app's browser, or use the game wallet.");
  const params = CHAIN_PARAMS[NETWORK];
  await eth.request({ method: "eth_requestAccounts" });
  const current = await eth.request({ method: "eth_chainId" });
  if (BigInt(current) !== BigInt(params.chainId)) {
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: params.chainId }] });
    } catch (e: any) {
      if (e?.code === 4902 || /unrecognized|not added|unknown chain/i.test(e?.message || "")) {
        await eth.request({ method: "wallet_addEthereumChain", params: [params] });
      } else throw e;
    }
  }
  const bp = new BrowserProvider(eth);
  const signer = await bp.getSigner();
  const address = await signer.getAddress();
  return new ChainBackend(signer, address, "Wallet");
}

/** Local test chain only: give an address test KUB (Hardhat's setBalance). */
export async function localFaucet(address: string) {
  if (NETWORK !== "local") return;
  const provider = reader()!.provider;
  await provider.send("hardhat_setBalance", [address, toBeHex(parseEther("50"))]);
  // Test USDT too, so the pay-in-USDT path can be played locally (TestUSDT.mint is open on the dev chain).
  const usdt = (ADDRESSES as Record<string, { usdt?: string }>).local?.usdt;
  if (usdt) {
    const data = new Interface(["function mint(address,uint256)"]).encodeFunctionData("mint", [address, 50_000_000n]);
    const from = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266"; // dev chain's unlocked account 0
    await provider.send("eth_sendTransaction", [{ from, to: usdt, data }]).catch(() => {});
  }
}
