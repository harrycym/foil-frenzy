// "Stamp it on Solana": an add-on after a pull. It writes a short proof of the pull
// (the KUB transaction, the pack, each card and its serial) to Solana devnet as a
// Memo transaction and shows the Solana Explorer link.
//
// Add-on only: it never touches buy / draw / reveal / sell. It is loaded with a
// dynamic import after the reveal; if anything fails (no network, no devnet SOL,
// RPC error) the button removes itself and the game carries on as before.
//
// The key below is a THROWAWAY Solana DEVNET key made for this button only.
// Devnet SOL is free test money with no value; this key never holds anything real.
import { ed25519 } from "@noble/curves/ed25519";

const RPC = "https://api.devnet.solana.com";
const MEMO_PROGRAM = "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr";
const DEVNET_SEED_HEX = "e767abbddfcb8889ddeb2a568cae078fa4944e2604828eb9c49f0f2315a99503";
const FOILPACKS = "0x2501F0D05AE0696DF4A205F7a0e98eD6C3799f71";
const MIN_LAMPORTS = 20_000; // 4 stamps' worth of fees; below this the button stays hidden

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function b58enc(b: Uint8Array): string {
  let n = 0n;
  for (const x of b) n = n * 256n + BigInt(x);
  let s = "";
  while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const x of b) { if (x === 0) s = "1" + s; else break; }
  return s;
}
function b58dec32(s: string): number[] {
  let n = 0n;
  for (const ch of s) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error("bad base58");
    n = n * 58n + BigInt(i);
  }
  const out: number[] = [];
  while (n > 0n) { out.unshift(Number(n & 255n)); n >>= 8n; }
  for (const ch of s) { if (ch === "1") out.unshift(0); else break; }
  if (out.length !== 32) throw new Error("bad key length");
  return out;
}
/** Solana "compact-u16" length prefix. */
function cu16(n: number): number[] {
  const out: number[] = [];
  for (;;) {
    const b = n & 0x7f;
    n >>= 7;
    if (n === 0) { out.push(b); return out; }
    out.push(b | 0x80);
  }
}
function hexBytes(h: string): Uint8Array {
  const out = new Uint8Array(h.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return out;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function rpc<T>(method: string, params: unknown[], timeoutMs = 8000): Promise<T> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
      signal: ctl.signal,
    });
    const j = await r.json();
    if (j.error) throw new Error(j.error.message ?? "rpc error");
    return j.result as T;
  } finally { clearTimeout(t); }
}

const seed = () => hexBytes(DEVNET_SEED_HEX);
export const stampAddress = () => b58enc(ed25519.getPublicKey(seed()));
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

/** True when the stamp wallet can pay for a stamp. */
export async function stampReady(): Promise<boolean> {
  const r = await rpc<{ value: number }>("getBalance", [stampAddress(), { commitment: "confirmed" }]);
  return r.value >= MIN_LAMPORTS;
}

/** Sends one Memo transaction on Solana devnet and waits until it is confirmed. Returns the signature. */
export async function stamp(memo: string): Promise<string> {
  const { value } = await rpc<{ value: { blockhash: string } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const id = await rpc<string>("sendTransaction", [buildStampTx(memo, value.blockhash), { encoding: "base64", preflightCommitment: "confirmed" }]);
  for (let i = 0; i < 40; i++) {
    await sleep(1000);
    const st = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>("getSignatureStatuses", [[id]]).catch(() => null);
    const s = st?.value?.[0];
    if (s?.err) throw new Error("stamp failed");
    if (s && (s.confirmationStatus === "confirmed" || s.confirmationStatus === "finalized")) return id;
  }
  throw new Error("stamp not confirmed");
}

/** The signed Memo transaction, base64 (wire format). */
export function buildStampTx(memo: string, blockhash: string): string {
  const sk = seed();
  const pub = ed25519.getPublicKey(sk);
  const data = new TextEncoder().encode(memo);
  // legacy message: header, [payer (signer, writable), memo program (read-only)], blockhash, 1 instruction (no accounts)
  const msg = Uint8Array.from([
    1, 0, 1,
    ...cu16(2), ...pub, ...b58dec32(MEMO_PROGRAM),
    ...b58dec32(blockhash),
    ...cu16(1), 1, ...cu16(0), ...cu16(data.length), ...data,
  ]);
  const sig = ed25519.sign(msg, sk);
  const tx = Uint8Array.from([...cu16(1), ...sig, ...msg]);
  let bin = "";
  for (const x of tx) bin += String.fromCharCode(x);
  return btoa(bin);
}

export interface StampCard { name: string; rarity: string; serial: number; tokenId: number }
export interface StampInfo { mode: "practice" | "chain"; kubTx?: string; packId: number; cards: StampCard[] }

/** The proof text. Plain ASCII, kept well under Solana's transaction size limit. */
export function memoText(p: StampInfo): string {
  const head = p.mode === "chain"
    ? `Foil Frenzy pull on KUB Mainnet | FoilPacks ${FOILPACKS} | pack ${p.packId}${p.kubTx ? ` | KUB tx ${p.kubTx}` : ""}`
    : `Foil Frenzy practice pull (play money, not on KUB) | pack ${p.packId}`;
  const cards = p.cards.map((c) => `${c.name} #${c.serial} ${c.rarity}${p.mode === "chain" ? ` token ${c.tokenId}` : ""}`).join("; ");
  return `${head} | ${cards}`.replace(/[^\x20-\x7e]/g, "").slice(0, 600);
}

/**
 * Puts the "Stamp it on Solana" button into `host`. It only appears once the stamp wallet
 * is confirmed funded, and removes itself on any error.
 */
export function mountStamp(host: HTMLElement, info: StampInfo) {
  const box = document.createElement("div");
  box.className = "sol-stamp hidden";
  box.innerHTML = `<button class="sol-btn" type="button"><span class="sol-mark"></span>Stamp this pull on Solana</button>`;
  host.appendChild(box);
  const gone = () => box.remove();
  stampReady().then((ok) => { if (ok && box.isConnected) box.classList.remove("hidden"); else gone(); }, gone);
  const btn = box.querySelector("button")!;
  btn.addEventListener("click", async (ev) => {
    ev.stopPropagation();
    btn.setAttribute("disabled", "");
    btn.innerHTML = `<span class="sol-mark"></span>Stamping on Solana…`;
    try {
      const sig = await stamp(memoText(info));
      box.innerHTML = `<a class="sol-btn done" href="${explorerTx(sig)}" target="_blank" rel="noopener"><span class="sol-mark"></span>Stamped on Solana · View proof</a>`;
    } catch {
      gone();
    }
  });
}
