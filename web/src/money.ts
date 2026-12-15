// Show money in the player's own currency: Thai baht in Thailand, US dollars elsewhere.
// Amounts converted from KUB or USDT are approximate (≈) and use a live market rate (CoinGecko).
// With no rate, the game falls back to plain KUB / USDT amounts and never invents a number.
const RATE_KEY = "ff.rates.v1";
const RATE_URL = "https://api.coingecko.com/api/v3/simple/price?ids=bitkub-coin,tether&vs_currencies=usd,thb";

export type Fiat = "THB" | "USD";
type Rates = { kub: Record<Fiat, number>; usdt: Record<Fiat, number>; at: number };

function pickFiat(): Fiat {
  try {
    const saved = localStorage.getItem("ff.fiat");
    if (saved === "THB" || saved === "USD") return saved;
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || "";
    const langs = navigator.languages?.length ? navigator.languages : [navigator.language];
    if (tz === "Asia/Bangkok" || langs.some((l) => /^th\b|-TH$/i.test(l))) return "THB";
  } catch { /* default below */ }
  return "USD";
}

export let fiat: Fiat = pickFiat();
let rates: Rates | null = null;
try {
  const r = JSON.parse(localStorage.getItem(RATE_KEY) || "null");
  if (r && Date.now() - r.at < 6 * 3600_000) rates = r;
} catch { /* none cached */ }

export function setFiat(f: Fiat) { fiat = f; localStorage.setItem("ff.fiat", f); }
export const hasRate = () => !!rates;

/** Fetch the live rate (at most every 10 minutes). Resolves true when a rate is available. */
export async function loadRates(): Promise<boolean> {
  if (rates && Date.now() - rates.at < 10 * 60_000) return true;
  try {
    const j = await fetch(RATE_URL).then((r) => r.json());
    const k = j["bitkub-coin"], t = j["tether"];
    if (k?.usd && k?.thb && t?.usd && t?.thb) {
      rates = { kub: { USD: k.usd, THB: k.thb }, usdt: { USD: t.usd, THB: t.thb }, at: Date.now() };
      localStorage.setItem(RATE_KEY, JSON.stringify(rates));
    }
  } catch { /* offline or rate-limited: keep the cached one */ }
  return !!rates;
}

const SYM: Record<Fiat, string> = { THB: "฿", USD: "$" };

/** Plain local-currency text for a number already in fiat. */
export function fiatText(n: number) {
  const d = n >= 100 ? 0 : n >= 1 || fiat === "THB" ? 2 : n >= 0.1 ? 2 : 3;
  return `${SYM[fiat]}${n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d })}`;
}

/** KUB (as a number) → "฿2.83", or null with no rate. */
export function kubToFiat(kub: number): number | null { return rates ? kub * rates.kub[fiat] : null; }
export function usdtToFiat(usdt: number): number | null { return rates ? usdt * rates.usdt[fiat] : null; }
export function rateLine() {
  if (!rates) return "";
  const mins = Math.max(1, Math.round((Date.now() - rates.at) / 60000));
  return `1 KUB ≈ ${fiatText(rates.kub[fiat])} · market rate from CoinGecko, ${mins} min ago`;
}
