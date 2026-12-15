// Two backends with the same shape: Practice (no chain, in this browser) and Chain (FoilPacks on KUB).
import { parseEther, type Signer } from "ethers";
import { FoilChain, friendlyError } from "../../contracts/lib/foil-chain.js";
import { ADDRESSES } from "../../contracts/lib/generated.js";
import { CARDS, XP_BY_RARITY } from "./data";

export interface Tier {
  id: number; cards: number; priceKub: bigint; priceUsdt: bigint; fee: bigint;
  oddsBps: number[]; guaranteedRarity: number; active: boolean;
}
export interface Card { tokenId: number; cardId: number; rarity: number; serial: number; value: bigint; currency: number }
export interface Stats { packsOpened: number; cardsSold: number; xp: number; streak: number; bestStreak: number; bestRarity: number }
export interface Pull { player: string; tokenId: number; cardId: number; rarity: number; serial: number; time: number }
export interface Balance { kub: bigint; usdt: bigint }
export type Currency = "KUB" | "USDT";
export type OnState = (s: string) => void;

export interface Backend {
  kind: "practice" | "chain";
  label: string;
  address?: string;
  shop(): Promise<{ tiers: Tier[]; values: bigint[]; usdtValues?: bigint[]; paused: boolean }>;
  balance(): Promise<Balance>;
  buy(tier: number, currency: Currency, onState: OnState): Promise<{ packId: number; txHash?: string }>;
  reveal(packId: number, onState: OnState): Promise<Card[]>;
  sell(tokenIds: number[]): Promise<{ kub: bigint; usdt: bigint; txHash?: string }>;
  cards(): Promise<Card[]>;
  stats(): Promise<Stats>;
  txUrl(hash: string): string | null;
}

export const NETWORK: "mainnet" | "local" =
  new URLSearchParams(location.search).get("net") === "local" ? "local" : "mainnet";
export const chainDeployed = !!(ADDRESSES as Record<string, { FoilPacks?: string }>)[NETWORK]?.FoilPacks;

let readChain: FoilChain | null = null;
/** Read-only chain access (shop, feed). Null until FoilPacks is deployed on this network. */
export function reader(): FoilChain | null {
  if (!chainDeployed) return null;
  if (!readChain) readChain = new FoilChain({ network: NETWORK });
  return readChain;
}
export { friendlyError };

// ───────────────────────── Practice ─────────────────────────
const P = parseEther("0.2"); // Street Pack price used for practice values
const PRACTICE_TIERS: Tier[] = [
  { id: 0, cards: 3, priceKub: P, priceUsdt: 0n, fee: 0n, oddsBps: [7000, 2200, 650, 130, 20], guaranteedRarity: 0, active: true },
  { id: 1, cards: 5, priceKub: P * 3n, priceUsdt: 0n, fee: 0n, oddsBps: [5500, 3000, 1100, 340, 60], guaranteedRarity: 0, active: true },
  { id: 2, cards: 5, priceKub: P * 6n, priceUsdt: 0n, fee: 0n, oddsBps: [5500, 3000, 1100, 340, 60], guaranteedRarity: 2, active: true },
];
const PRACTICE_VALUES = [6n, 24n, 90n, 450n, 2200n].map((m) => (P * m) / 100n);
const START = parseEther("5");
const KEY = "ff.practice.v1";

interface PracticeState { kub: string; cards: { tokenId: number; cardId: number; rarity: number; serial: number }[]; next: number; minted: number[]; stats: Stats; lastDay: number; packs: Record<number, number> }

function today() { return Math.floor(Date.now() / 86400000); }

export class PracticeBackend implements Backend {
  kind = "practice" as const;
  label = "Practice";
  private s: PracticeState;
  private pending = new Map<number, Card[]>();
  constructor() {
    const raw = localStorage.getItem(KEY);
    this.s = raw ? JSON.parse(raw) : {
      kub: START.toString(), cards: [], next: 1, minted: Array(15).fill(0), packs: {}, lastDay: 0,
      stats: { packsOpened: 0, cardsSold: 0, xp: 0, streak: 0, bestStreak: 0, bestRarity: 0 },
    };
  }
  private save() { localStorage.setItem(KEY, JSON.stringify(this.s)); }
  private get kub() { return BigInt(this.s.kub); }
  private set kub(v: bigint) { this.s.kub = v.toString(); }
  /** Free top-up whenever play money is below what the player needs (default: the cheapest pack). */
  /** Free play money from a practice reward (daily drop, free pack). */
  gift(amount: bigint) { this.kub = this.kub + amount; this.save(); }
  refill(need: bigint = P) { if (this.kub < need) { this.kub = START > need ? START : need; this.save(); return true; } return false; }

  async shop() { return { tiers: PRACTICE_TIERS, values: PRACTICE_VALUES, paused: false }; }
  async balance() { return { kub: this.kub, usdt: 0n }; }
  txUrl() { return null; }

  async buy(tier: number, _c: Currency, onState: OnState) {
    const t = PRACTICE_TIERS[tier];
    if (this.kub < t.priceKub) throw new Error("Not enough play money. Tap your balance for a free top-up.");
    onState("buying");
    await sleep(350);
    this.kub = this.kub - t.priceKub;
    const packId = this.s.next++;
    const cards: Card[] = [];
    for (let i = 0; i < t.cards; i++) {
      let r = roll(t.oddsBps);
      if (i === t.cards - 1 && r < t.guaranteedRarity) r = Math.max(t.guaranteedRarity, roll([0, 0, 7500, 2100, 400]));
      const pool = CARDS.filter((c) => c.rarity === r);
      const def = pool[Math.floor(Math.random() * pool.length)];
      const serial = ++this.s.minted[def.id];
      cards.push({ tokenId: this.s.next * 100 + i, cardId: def.id, rarity: r, serial, value: PRACTICE_VALUES[r], currency: 0 });
    }
    this.pending.set(packId, cards);
    this.save();
    return { packId };
  }

  async reveal(packId: number, onState: OnState) {
    onState("waiting");
    await sleep(1600 + Math.random() * 900); // a beat of suspense, like the real draw
    const cards = this.pending.get(packId) || [];
    this.pending.delete(packId);
    const st = this.s.stats;
    st.packsOpened++;
    for (const c of cards) {
      st.xp += XP_BY_RARITY[c.rarity];
      st.bestRarity = Math.max(st.bestRarity, c.rarity);
      this.s.cards.push({ tokenId: c.tokenId, cardId: c.cardId, rarity: c.rarity, serial: c.serial });
    }
    const d = today();
    if (this.s.lastDay !== d) { st.streak = this.s.lastDay === d - 1 ? st.streak + 1 : 1; this.s.lastDay = d; }
    st.bestStreak = Math.max(st.bestStreak, st.streak);
    this.save();
    onState("opened");
    return cards;
  }

  async sell(tokenIds: number[]) {
    let kub = 0n;
    this.s.cards = this.s.cards.filter((c) => {
      if (!tokenIds.includes(c.tokenId)) return true;
      kub += PRACTICE_VALUES[c.rarity];
      this.s.stats.cardsSold++;
      return false;
    });
    this.kub = this.kub + kub;
    this.save();
    await sleep(200);
    return { kub, usdt: 0n };
  }

  async cards() { return this.s.cards.map((c) => ({ ...c, value: PRACTICE_VALUES[c.rarity], currency: 0 })); }
  async stats() { return { ...this.s.stats }; }
}

function roll(odds: number[]) {
  const total = odds.reduce((a, b) => a + b, 0);
  let x = Math.random() * total;
  for (let r = 0; r < odds.length; r++) { x -= odds[r]; if (x < 0) return r; }
  return 0;
}
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────────────────── Chain ─────────────────────────
export class ChainBackend implements Backend {
  kind = "chain" as const;
  chain: any; // FoilChain (plain JS library)
  constructor(public signer: Signer, public address: string, public label: string) {
    this.chain = reader()!;
  }
  async shop() {
    const s = await this.chain.shop();
    // The fair-draw fee differs by pack size (more cards, more gas for the reveal), so quote each tier.
    const fees: bigint[] = await Promise.all(s.tiers.map((t: any) => this.chain.quote(t.id).then((q: any) => BigInt(q.fee))));
    const tiers: Tier[] = s.tiers.map((t: any, i: number) => ({
      id: t.id, cards: t.cards, priceKub: BigInt(t.priceKub), priceUsdt: BigInt(t.priceUsdt), fee: fees[i],
      oddsBps: t.oddsBps, guaranteedRarity: t.guaranteedRarity, active: t.active,
    }));
    return { tiers, values: s.values.kub.map((v: bigint) => BigInt(v)), usdtValues: s.values.usdt.map((v: bigint) => BigInt(v)), paused: s.paused };
  }
  async balance() {
    const [kub, usdt] = await Promise.all([
      this.chain.provider.getBalance(this.address),
      this.chain.usdt.balanceOf(this.address).catch(() => 0n),
    ]);
    return { kub, usdt: BigInt(usdt) };
  }
  async buy(tier: number, currency: Currency, onState: OnState) {
    return this.chain.buyPack(this.signer, tier, { currency, onState: onState as any });
  }
  async reveal(packId: number, onState: OnState) {
    const cards = await this.chain.waitForReveal(packId, { signer: this.signer, onState: onState as any });
    return cards.map(toCard);
  }
  async sell(tokenIds: number[]) { return this.chain.sellBack(this.signer, tokenIds); }
  async cards() { return (await this.chain.cardsOf(this.address)).map(toCard); }
  async stats() { return this.chain.playerStats(this.address); }
  txUrl(hash: string) { return this.chain.txUrl(hash); }
}

function toCard(c: any): Card {
  return { tokenId: c.tokenId, cardId: c.cardId, rarity: c.rarity, serial: c.serial, value: BigInt(c.value), currency: c.currency };
}
