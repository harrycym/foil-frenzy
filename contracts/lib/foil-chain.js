// Foil Frenzy chain library (ESM, ethers v6). Interface: BET-1486 document `interface` (v1.1).
//   import { FoilChain } from "../contracts/lib/foil-chain.js";
//   const chain = new FoilChain({ network: "mainnet" | "local" });
import { Contract, JsonRpcProvider, Interface, formatEther, formatUnits } from "ethers";
import { ADDRESSES, FOIL_ABI } from "./generated.js";

const NETWORKS = {
  mainnet: {
    chainId: 96,
    rpcs: ["https://rpc.bitkubchain.io", "https://rpc.kubchain.io"],
    explorer: "https://www.kubscan.com",
    multicall: "0xcA11bde05977b3631167028862bE2a173976CA11",
    keeper: "https://keeper-v21.durianfun.xyz/reveal",
    legacy: true,
  },
  local: { chainId: 31337, rpcs: ["http://127.0.0.1:8545"], explorer: null, multicall: null, keeper: null, legacy: false },
};

const ENTROPY_ABI = [
  "function status(uint256 id) view returns (uint8)",
  "function reveal(uint256 id) returns (uint256)",
  "function seal(uint256 id)",
];
const ERC20_ABI = [
  "function balanceOf(address) view returns (uint256)",
  "function allowance(address,address) view returns (uint256)",
  "function approve(address,uint256)",
];
const MULTICALL_ABI = [
  "function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[])",
];

export const Rarity = ["Common", "Rare", "Epic", "Legendary", "Mythic"];
export const Currency = { KUB: 0, USDT: 1 };
export const PackStatus = { None: 0, Pending: 1, Opened: 2, Expired: 3 };
const EntropyStatus = { NONE: 0, WAITING: 1, READY: 2, EXPIRED: 3, FULFILLED: 4 };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** JSON-RPC provider: one request at a time, retries dropped connections, falls back to the second RPC
 *  and backs off on HTTP 403 / 429 / 5xx (the public KUB RPC bans addresses that call too often). */
class KubProvider extends JsonRpcProvider {
  constructor(urls, chainId) {
    super(urls[0], chainId, { staticNetwork: true, batchMaxCount: 1, cacheTimeout: -1 });
    this._urls = urls;
    this._i = 0;
  }
  async _send(payload) {
    const backoff = [0, 0, 5000, 15000, 30000];
    let last;
    for (let attempt = 0; attempt < backoff.length; attempt++) {
      if (backoff[attempt]) await sleep(backoff[attempt]);
      const url = this._urls[this._i % this._urls.length];
      try {
        const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
        if (res.status === 403 || res.status === 429 || res.status >= 500) {
          last = new Error(`KUB RPC ${url} answered HTTP ${res.status}`);
          this._i++;
          continue;
        }
        const j = await res.json();
        return Array.isArray(j) ? j : [j];
      } catch (e) {
        last = e;
        this._i++;
      }
    }
    throw last || new Error("KUB RPC unavailable");
  }
}

function card(c) {
  return {
    tokenId: Number(c.tokenId),
    cardId: Number(c.cardId),
    rarity: Number(c.rarity),
    serial: Number(c.serial),
    currency: Number(c.currency),
    value: c.value,
    valueText: Number(c.currency) === 1 ? formatUnits(c.value, 6) : formatEther(c.value),
    owner: c.owner,
  };
}

export class FoilChain {
  constructor({ network = "mainnet", addresses } = {}) {
    const n = NETWORKS[network];
    if (!n) throw new Error(`unknown network ${network}`);
    const a = addresses || ADDRESSES[network];
    if (!a || !a.FoilPacks) throw new Error(`FoilPacks is not deployed on ${network} yet`);
    this.network = network;
    this.net = n;
    this.chainId = n.chainId;
    this.addresses = a;
    this.provider = new KubProvider(n.rpcs, n.chainId); // retries dropped connections; on mainnet also falls back and backs off
    this.iface = new Interface(FOIL_ABI);
    this.foil = new Contract(a.FoilPacks, FOIL_ABI, this.provider);
    this.entropy = new Contract(a.entropy, ENTROPY_ABI, this.provider);
    this.usdt = new Contract(a.usdt, ERC20_ABI, this.provider);
  }

  // ───────── links ─────────
  txUrl(hash) { return this.net.explorer ? `${this.net.explorer}/tx/${hash}` : null; }
  addressUrl(addr) { return this.net.explorer ? `${this.net.explorer}/address/${addr}` : null; }

  // ───────── reads ─────────
  /** Calls several FoilPacks views in one request on mainnet (Multicall3); in parallel locally. */
  async _batch(calls) {
    if (!this.net.multicall) return Promise.all(calls.map(([fn, args]) => this.foil[fn](...args)));
    const mc = new Contract(this.net.multicall, MULTICALL_ABI, this.provider);
    const res = await mc.aggregate3.staticCall(
      calls.map(([fn, args]) => ({ target: this.addresses.FoilPacks, allowFailure: false, callData: this.iface.encodeFunctionData(fn, args) })),
    );
    return res.map((r, i) => {
      const out = this.iface.decodeFunctionResult(calls[i][0], r.returnData);
      return out.length === 1 ? out[0] : out;
    });
  }

  async shop() {
    const count = Number(await this.foil.tierCount());
    const calls = [["getCatalogue", []], ["getValues", []], ["paused", []], ["treasury", []]];
    for (let i = 0; i < count; i++) calls.push(["getTier", [i]], ["returnToPlayerBps", [i, 0]], ["returnToPlayerBps", [i, 1]]);
    const r = await this._batch(calls);
    const tiers = [];
    for (let i = 0; i < count; i++) {
      const t = r[4 + i * 3];
      tiers.push({
        id: i,
        priceKub: t.priceKub,
        priceUsdt: t.priceUsdt,
        cards: Number(t.cards),
        guaranteedRarity: Number(t.guaranteedRarity),
        cbGas: Number(t.cbGas),
        active: t.active,
        oddsBps: t.oddsBps.map(Number),
        returnBpsKub: Number(r[5 + i * 3]),
        returnBpsUsdt: Number(r[6 + i * 3]),
      });
    }
    return {
      tiers,
      catalogue: r[0].map(Number),
      values: { kub: [...r[1][0]], usdt: [...r[1][1]] },
      paused: r[2],
      treasury: { kub: r[3][0], usdt: r[3][1] },
    };
  }

  async quote(tier) {
    const [priceKub, priceUsdt, fee] = await this.foil.quote(tier);
    return { priceKub, priceUsdt, fee, sendKub: priceKub + fee * 2n };
  }

  async cardsOf(address) { return (await this.foil.cardsOf(address)).map(card); }
  async cardInfo(tokenId) { return card(await this.foil.cardInfo(tokenId)); }
  async packCards(packId) { return (await this.foil.packCards(packId)).map(card); }
  async lastPackOf(address) { return Number(await this.foil.lastPackOf(address)); }
  async mintedOf(cardId) { return Number(await this.foil.mintedOf(cardId)); }

  async packInfo(packId) {
    const p = await this.foil.packInfo(packId);
    return {
      player: p.player,
      tier: Number(p.tier),
      currency: Number(p.currency),
      status: Number(p.status),
      requestId: p.requestId,
      boughtBlock: Number(p.boughtBlock),
      firstTokenId: Number(p.firstTokenId),
      cards: Number(p.cards),
    };
  }

  async recentPulls() {
    return (await this.foil.recentPulls()).map((p) => ({
      player: p.player,
      tokenId: Number(p.tokenId),
      cardId: Number(p.cardId),
      rarity: Number(p.rarity),
      serial: Number(p.serial),
      time: Number(p.time),
    }));
  }

  async playerStats(address) {
    const s = await this.foil.playerStats(address);
    return {
      packsOpened: Number(s.packsOpened),
      cardsSold: Number(s.cardsSold),
      xp: Number(s.xp),
      streak: Number(s.streak),
      bestStreak: Number(s.bestStreak),
      bestRarity: Number(s.bestRarity),
    };
  }

  async treasury() {
    const [kub, usdt] = await this.foil.treasury();
    return { kub, usdt };
  }

  // ───────── writes ─────────
  async _ov() {
    if (!this.net.legacy) return {};
    return { type: 0, gasPrice: BigInt(await this.provider.send("eth_gasPrice", [])) };
  }

  _parse(rc, name) {
    for (const l of rc.logs) {
      if (l.address.toLowerCase() !== this.addresses.FoilPacks.toLowerCase()) continue;
      try {
        const e = this.iface.parseLog(l);
        if (e && e.name === name) return e;
      } catch { /* not ours */ }
    }
    return null;
  }

  /** Buys a pack. currency "KUB" (one tx) or "USDT" (approve if needed, then buy; the randomness fee is a
   *  little KUB either way). Returns { packId, requestId, txHash }. */
  async buyPack(signer, tier, { currency = "KUB", onState = () => {} } = {}) {
    const foil = this.foil.connect(signer);
    const q = await this.quote(tier);
    let tx;
    if (currency === "USDT") {
      if (q.priceUsdt === 0n) throw new Error("This pack has no USDT price");
      const me = await signer.getAddress();
      const usdt = this.usdt.connect(signer);
      if ((await this.usdt.balanceOf(me)) < q.priceUsdt) throw new Error("Not enough USDT");
      const allowance = await this.usdt.allowance(me, this.addresses.FoilPacks);
      if (allowance < q.priceUsdt) {
        onState("approving");
        // Tether-style USDT reverts unless the allowance is 0 before a new approve
        if (allowance > 0n) await (await usdt.approve(this.addresses.FoilPacks, 0n, await this._ov())).wait();
        const amount = q.priceUsdt * 10n; // covers the next few packs, so fewer wallet prompts
        await (await usdt.approve(this.addresses.FoilPacks, amount, await this._ov())).wait();
      }
      onState("buying");
      tx = await foil.buyPackUsdt(tier, { value: q.fee * 2n, ...(await this._ov()) });
    } else {
      onState("buying");
      tx = await foil.buyPack(tier, { value: q.sendKub, ...(await this._ov()) });
    }
    const rc = await tx.wait();
    const ev = this._parse(rc, "PackBought");
    if (!ev) throw new Error("PackBought not found in the receipt");
    return { packId: Number(ev.args.packId), requestId: ev.args.requestId, txHash: tx.hash };
  }

  /** Waits for a pack's cards. Polls only this pack every 4 s for up to timeoutMs; if the keeper has not
   *  revealed it by then, the player's own wallet settles it (1-2 extra txs; 'fallback' fires first). */
  async waitForReveal(packId, { signer, onState = () => {}, timeoutMs = 45000, pollMs = 4000 } = {}) {
    onState("waiting");
    const start = Date.now();
    let pinged = false;
    let p = await this.packInfo(packId);
    while (p.status === PackStatus.Pending && Date.now() - start < timeoutMs) {
      if (!pinged && this.net.keeper && Date.now() - start > 2500) {
        pinged = true;
        fetch(this.net.keeper, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: p.requestId.toString() }) }).catch(() => {});
      }
      await sleep(pollMs);
      p = await this.packInfo(packId);
    }
    if (p.status === PackStatus.Pending) await this._settleYourself(p, packId, signer, onState);
    onState("opened");
    return this.packCards(packId);
  }

  async _settleYourself(p, packId, signer, onState) {
    if (!signer) throw new Error("The draw is taking longer than usual. Try again in a moment.");
    const foil = this.foil.connect(signer);
    const entropy = this.entropy.connect(signer);
    for (let round = 0; round < 6; round++) {
      const st = Number(await this.entropy.status(p.requestId));
      if (st === EntropyStatus.FULFILLED) {
        onState("settling");
        await (await foil.settle(p.requestId, await this._ov())).wait();
      } else if (st === EntropyStatus.READY) {
        onState("fallback");
        onState("revealing");
        const tier = await this.foil.getTier(p.tier);
        await (await entropy.reveal(p.requestId, { gasLimit: BigInt(tier.cbGas) + 300000n, ...(await this._ov()) })).wait();
      } else if (st === EntropyStatus.EXPIRED) {
        onState("settling");
        await (await foil.resolveExpired(packId, await this._ov())).wait();
      } else {
        await sleep(3000); // WAITING: the reveal block has not passed yet
      }
      const now = await this.packInfo(packId);
      if (now.status !== PackStatus.Pending) return;
    }
    throw new Error("The draw is taking longer than usual. Try again in a moment.");
  }

  /** Sells cards back at once. Returns { txHash, kub, usdt } (amounts paid). */
  async sellBack(signer, tokenIds) {
    const tx = await this.foil.connect(signer).sellBack(tokenIds, await this._ov());
    const rc = await tx.wait();
    let kub = 0n, usdt = 0n;
    for (const l of rc.logs) {
      try {
        const e = this.iface.parseLog(l);
        if (e && e.name === "CardSold") {
          if (Number(e.args.currency) === 1) usdt += e.args.value;
          else kub += e.args.value;
        }
      } catch { /* not ours */ }
    }
    return { txHash: tx.hash, kub, usdt };
  }
}

/** Friendly text for the contract's revert reasons (interface section 3). */
export function friendlyError(e) {
  if (e?.code === 4001 || e?.code === "ACTION_REJECTED" || e?.info?.error?.code === 4001) return "Cancelled in the wallet.";
  const m = `${e?.reason || ""} ${e?.shortMessage || ""} ${e?.message || ""}`;
  const map = {
    "insufficient funds": "Not enough KUB in the wallet.",
    paused: "The shop is closed for a moment.",
    "bad tier": "That pack isn't available.",
    "fee": "Not enough KUB for this pack.",
    "block cap": "Lots of packs opening right now. Try again in 3 seconds.",
    "no usdt price": "This pack can't be bought with USDT.",
    "not your card": "That card isn't yours any more.",
    "treasury low": "Sell-back is busy right now. Your card is safe; try again soon.",
  };
  for (const k of Object.keys(map)) if (m.includes(k)) return map[k];
  return "Something went wrong. Please try again.";
}
