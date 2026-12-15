import "@fontsource-variable/fredoka";
import "./style.css";
import { formatEther, formatUnits, parseEther } from "ethers";
import QRCode from "qrcode";
import { CREATURE_SVG } from "./art/creatures";
import { PACK_SVG } from "./art/packs";
import { LOGO_SVG, CARD_BACK_SVG } from "./art/brand";
import { CARDS, RARITY, RARITY_COLOR, TIER_INFO, XP_BY_RARITY, levelOf } from "./data";
import {
  type Backend, type Card, type Currency, type Pull, type Stats, type Tier,
  PracticeBackend, chainDeployed, reader, friendlyError, NETWORK, sleep,
} from "./backend";
import { connectGameWallet, connectBrowserWallet, hasBrowserWallet, gameWalletBackupKey, localFaucet } from "./wallet";
import { ICON, type IconName } from "./icons";
import { loadRates, kubToFiat, usdtToFiat, fiatText, rateLine, fiat, setFiat } from "./money";
import { unlockAudio, sfx, voice, sample, setMuted, isMuted, preloadFiles } from "./fx/sound";
import { initJuice, burst, confettiRain, coinsTo, shake, flash, buzz, rollNumber, floatText } from "./fx/juice";

const $ = <T extends HTMLElement = HTMLElement>(s: string) => document.querySelector(s) as T;
const practice = new PracticeBackend();
let be: Backend = practice;
let tiers: Tier[] = [];
let values: bigint[] = [];
let usdtValues: bigint[] = [];
let paused = false;
let currency: Currency = "KUB";
let stats: Stats = { packsOpened: 0, cardsSold: 0, xp: 0, streak: 0, bestStreak: 0, bestRarity: 0 };
let myCards: Card[] = [];
let balKub = 0n, balUsdt = 0n;
let busy = false;
let newInBook = 0;

const fmtKub = (v: bigint, d = 2) => {
  const n = Number(formatEther(v));
  return n >= 100 ? n.toFixed(0) : n < 0.1 && n > 0 ? n.toFixed(3) : n.toFixed(d);
};
const fmtUsdt = (v: bigint) => Number(formatUnits(v, 6)).toFixed(2);
const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
// Money in the player's own currency (≈ ฿ / ≈ $ from a live market rate). Practice money is play money and says so.
const toNum = (v: bigint, cur: number) => (cur === 1 ? Number(formatUnits(v, 6)) : Number(formatEther(v)));
const fiatOf = (v: bigint, cur = 0) => (cur === 1 ? usdtToFiat(toNum(v, 1)) : kubToFiat(toNum(v, 0)));
/** Chain or native amount: "0.20 KUB" / "0.10 USDT" / "0.20 play KUB". */
function nativeText(v: bigint, cur = 0, d = 3) {
  return cur === 1 ? `${fmtUsdt(v)} USDT` : `${fmtKub(v, d)} ${be.kind === "practice" ? "play KUB" : "KUB"}`;
}
/** Headline money: "≈฿2.83" (real), "฿2.83 play" (practice), or the native amount with no rate. */
function moneyText(v: bigint, cur = 0) {
  const f = fiatOf(v, cur);
  if (f === null) return nativeText(v, cur);
  return be.kind === "practice" ? `${fiatText(f)} play` : `≈${fiatText(f)}`;
}
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

// ───────────────────────── rendering helpers ─────────────────────────
function cardHTML(cardId: number, opts: { serial?: number; missing?: boolean; w?: string } = {}) {
  const def = CARDS[cardId];
  const r = def.rarity;
  return `<div class="card r${r}${opts.missing ? " missing" : ""}" ${opts.w ? `style="--w:${opts.w}"` : ""}>
    <div class="card-in"><div class="card-face">
      <div class="art">${CREATURE_SVG[cardId]}</div>
      ${opts.serial ? `<div class="serial">#${opts.serial}</div>` : ""}
      <div class="gem"></div>
      <div class="banner"><b>${opts.missing ? "???" : def.name}</b><small>${RARITY[r]}</small></div>
      <div class="foil"></div>
    </div></div></div>`;
}

function toast(msg: string, err = false) {
  const t = $("#toast");
  t.textContent = msg;
  t.className = `toast on${err ? " err" : ""}`;
  clearTimeout((t as any)._h);
  (t as any)._h = setTimeout(() => (t.className = "toast"), err ? 3800 : 2200);
}

function openSheet(html: string) {
  $("#sheet").innerHTML = html;
  $("#sheet-wrap").classList.remove("hidden");
}
function closeSheet() { $("#sheet-wrap").classList.add("hidden"); }

// ───────────────────────── header: balance, level, streak ─────────────────────────
let shownLevel = 1;
function renderPlayer(animate = false) {
  const lv = levelOf(stats.xp);
  $("#lvl").textContent = String(lv.level);
  $("#xpfill").style.width = `${Math.max(3, lv.frac * 100)}%`;
  $("#xptext").textContent = `${lv.into} / ${lv.need} XP`;
  $("#streak").textContent = String(stats.streak);
  $(".streak").classList.toggle("hot", stats.streak > 0);
  if (animate && lv.level > shownLevel) levelUp(lv.level);
  if ($("#tab-account")?.classList.contains("active")) renderAccount();
  shownLevel = lv.level;
}

function levelUp(level: number) {
  sfx("levelup");
  voice("levelup");
  buzz([60, 40, 60, 40, 200]);
  confettiRain(90);
  $(".lvl").classList.remove("pop");
  void $(".lvl").offsetWidth;
  $(".lvl").classList.add("pop");
  const d = document.createElement("div");
  d.className = "levelup";
  d.innerHTML = `<div>LEVEL ${level}!<small>keep ripping</small></div>`;
  document.body.appendChild(d);
  setTimeout(() => d.remove(), 2300);
}

let shownBal = 0;
function renderBalance(animate = false) {
  const useUsdt = be.kind === "chain" && currency === "USDT";
  const raw = useUsdt ? balUsdt : balKub;
  const f = fiatOf(raw, useUsdt ? 1 : 0);
  const native = useUsdt ? Number(formatUnits(balUsdt, 6)) : Number(formatEther(balKub));
  const v = f ?? native;
  // with a rate: the number is local money and the small line says what it really is
  $("#bal-unit").textContent = f === null ? (useUsdt ? "USDT" : be.kind === "practice" ? "play KUB" : "KUB") : be.kind === "practice" ? "play money" : `${useUsdt ? fmtUsdt(balUsdt) + " USDT" : fmtKub(balKub) + " KUB"}`;
  const el = $("#bal-num");
  const fmt = (n: number) => (f === null ? (n >= 100 ? n.toFixed(0) : n.toFixed(2)) : (be.kind === "chain" ? "≈" : "") + fiatText(n));
  if (animate) {
    rollNumber(el, shownBal, v, fmt);
    $("#bal").classList.remove("bump");
    void $("#bal").offsetWidth;
    $("#bal").classList.add("bump");
  } else el.textContent = fmt(v);
  shownBal = v;
  if ($("#tab-account").classList.contains("active")) renderAccount();
}

async function refreshBalance(animate = false) {
  try {
    const b = await be.balance();
    balKub = b.kub; balUsdt = b.usdt;
    renderBalance(animate);
  } catch { /* keep the old number */ }
}

async function refreshStats(animate = false) {
  try { stats = await be.stats(); } catch { /* ignore */ }
  renderPlayer(animate);
}

async function refreshCards() {
  try { myCards = await be.cards(); } catch { /* ignore */ }
  renderBook();
}

// ───────────────────────── shop ─────────────────────────
async function loadShop() {
  try {
    const s = await be.shop();
    tiers = s.tiers; values = s.values; usdtValues = s.usdtValues ?? []; paused = s.paused;
    renderShowroom();
  } catch (e) {
    toast("Couldn't reach the shop. Retrying…", true);
    setTimeout(loadShop, 8000);
    return;
  }
  renderShop();
}

function priceOf(t: Tier) {
  return be.kind === "chain" && currency === "USDT" ? moneyText(t.priceUsdt, 1) : moneyText(t.priceKub);
}
/** What a card of each rarity sells back for, in the currency this pack is paid in. */
function valueOf(r: number) {
  const useUsdt = be.kind === "chain" && currency === "USDT";
  return useUsdt ? (usdtValues[r] !== undefined ? moneyText(usdtValues[r], 1) : "") : values[r] !== undefined ? moneyText(values[r]) : "";
}

/** Min value (a pack of the worst cards it can hold) and max pull (a Mythic), in the pack's own currency. */
function minMax(t: Tier) {
  const cur = be.kind === "chain" && currency === "USDT" ? 1 : 0;
  const arr = cur === 1 ? usdtValues : values;
  if (arr.length < 5) return null;
  const min = arr[0] * BigInt(t.cards - 1) + arr[Math.max(0, t.guaranteedRarity)];
  return { min: moneyText(min, cur), max: moneyText(arr[4], cur) };
}

function renderShop() {
  const showUsdt = be.kind === "chain" && tiers.some((t) => t.priceUsdt > 0n);
  $("#cur-toggle").classList.toggle("hidden", !showUsdt);
  if (!showUsdt) currency = "KUB";
  $("#packs").innerHTML = tiers.filter((t) => t.active).map((t, i) => {
    const info = TIER_INFO[t.id] ?? TIER_INFO[0];
    const mv = minMax(t);
    return `<div class="pack-tile" id="pack-${t.id}" style="--c:${info.color};--d:${i * 0.4}s">
      <div class="pack-art">${PACK_SVG[t.id] ?? PACK_SVG[0]}</div>
      <div class="pack-info">
        <h3>${info.name}</h3>
        <p>${t.cards} cards · ${t.guaranteedRarity >= 2 ? "last card Epic or better" : t.id === 0 ? "quick hits" : "better odds"}</p>
        <div class="price-row">
          <button class="rip-btn" data-tier="${t.id}" ${paused ? "disabled" : ""}>Rip · ${priceOf(t)}</button>
          <button class="odds-btn" data-odds="${t.id}">odds</button>
        </div>
        <div class="fee">${be.kind === "chain"
          ? `${currency === "USDT" ? `${fmtUsdt(t.priceUsdt)} USDT` : `${fmtKub(t.priceKub)} KUB`}${t.fee > 0n ? ` + ~${fmtKub(t.fee, 3)} KUB fair-draw fee` : ""}`
          : `Play money · the real pack is ${fmtKub(t.priceKub)} KUB`}</div>
        ${mv ? `<div class="val-row"><span><small>Min value</small><b>${mv.min}</b></span><span><small>Max pull</small><b class="max">${mv.max}</b></span><a href="#" data-values="${t.id}">What's inside ${ICON.arrow}</a></div>` : ""}
      </div></div>`;
  }).join("");
  $("#shop-note").innerHTML = (rateLine() ? `<span class="rate">${rateLine()}. <a href="#" data-fiat>Show in ${fiat === "THB" ? "$" : "฿"}</a></span><br/>` : "") + (be.kind === "practice"
    ? `Practice packs use free play money and stay in this browser. ${chainDeployed ? "Tap <b>Practice ▾</b> to rip real packs on KUB Chain." : ""}`
    : `Real packs: each rip is a KUB Chain transaction and every card is yours to keep or sell back at once.${paused ? " <b>The shop is paused for a moment.</b>" : ""}`);
}

function showOdds(tierId: number) {
  const t = tiers.find((x) => x.id === tierId)!;
  const total = t.oddsBps.reduce((a, b) => a + b, 0) || 1;
  const chain = reader();
  const rows = RARITY.map((r, i) => `<tr><td><span style="color:${RARITY_COLOR[i]}">◆</span> ${r}</td><td>${((t.oddsBps[i] / total) * 100).toFixed(t.oddsBps[i] < 100 ? 2 : 1)}%</td><td>${valueOf(i) ? `sells back for <b>${valueOf(i)}</b>` : ""}</td></tr>`).join("");
  const hits = [...feed].filter((p) => p.rarity >= 1).sort((a, b) => b.time - a.time).slice(0, 8);
  const grails = CARDS.filter((c) => c.rarity >= 2).sort((a, b) => b.rarity - a.rarity);
  openSheet(`<h3>${TIER_INFO[tierId]?.name ?? "Pack"}: what's inside</h3>
    <div class="promise">${ICON.coins}<span><b>Buy-back promise.</b> Every card you pull can be sold back at once for the value shown${be.kind === "chain" ? ", paid straight to your wallet by the game's contract" : " (in play money for practice packs)"}.</span></div>
    ${hits.length ? `<div class="show-sec">Recent hits</div><div class="show-strip">${hits.map((p) => `<div class="show-item">${cardHTML(p.cardId, { serial: p.serial, w: "84px" })}<small><b style="color:${RARITY_COLOR[p.rarity]}">${valueOf(p.rarity)}</b><br/>${ago(p.time)}</small></div>`).join("")}</div>` : ""}
    <div class="show-sec">Grails</div>
    <div class="show-strip">${grails.map((c) => `<div class="show-item">${cardHTML(c.id, { w: "84px" })}<small><b style="color:${RARITY_COLOR[c.rarity]}">${valueOf(c.rarity)}</b><br/>${oneIn(c.id, tierId).replace(" cards", "")}</small></div>`).join("")}</div>
    <div class="show-sec">Odds</div>
    <p class="note">Chance for each card in the pack, and what a card of that rarity sells back for at once.${t.guaranteedRarity >= 2 ? " The last card is always Epic or better." : ""}</p>
    <table class="odds">${rows}</table>
    <p class="note">${be.kind === "chain" || chain
      ? `These numbers are read live from the game's contract. Each pack's cards are drawn on chain from a fair random number that is sealed before it can be seen${chain ? ` · <a href="${chain.addressUrl(chain.addresses.FoilPacks) ?? "#"}" target="_blank" rel="noopener">see the contract</a>` : ""}.`
      : "Practice packs use the same odds as the real ones."}</p>
    <div class="row"><button class="btn small" data-close data-rip="${tierId}">Rip · ${priceOf(t)}</button><button class="btn small ghost" data-close>Close</button></div>`);
}

// ───────────────────────── showroom ─────────────────────────
/** Chance that one card from a Night Market pack is this exact card (its rarity's odds shared by the cards of that rarity). */
function oneIn(cardId: number, tierId = 1) {
  const t = tiers.find((x) => x.id === tierId) ?? tiers[0];
  if (!t) return "";
  const r = CARDS[cardId].rarity;
  const total = t.oddsBps.reduce((a, b) => a + b, 0) || 1;
  const p = t.oddsBps[r] / total / CARDS.filter((c) => c.rarity === r).length;
  return p > 0 ? `1 in ${Math.round(1 / p).toLocaleString()} cards` : "";
}
function renderShowroom() {
  const owned = (id: number) => myCards.filter((c) => c.cardId === id).length;
  const hero = 14;
  const hn = owned(hero);
  $("#show-hero").innerHTML = `<div class="hero-card" data-show="${hero}">${cardHTML(hero, { w: "min(46vw, 200px)" })}</div>
    <div class="hero-info"><small style="color:${RARITY_COLOR[4]}">MYTHIC · THE CHASE CARD</small>
      <h3>${CARDS[hero].name}</h3>
      <p class="note">${oneIn(hero)}</p>
      ${valueOf(4) ? `<div class="hero-val"><small>Sells back for</small><b>${valueOf(4)}</b>${be.kind === "chain" && values[4] !== undefined ? `<small>${nativeText(values[4])}, paid at once by the contract</small>` : ""}</div>` : ""}
      <span class="own ${hn ? "yes" : ""}">${hn ? `${ICON.check} You own ${hn}` : "Not found yet"}</span></div>`;
  // best pulls: the rarest recent pulls from anyone, then your own best
  const best = [...feed].filter((p) => p.rarity >= 2).sort((a, b) => b.rarity - a.rarity || b.time - a.time).slice(0, 8);
  const mine = [...myCards].sort((a, b) => b.rarity - a.rarity).filter((c) => c.rarity >= 1).slice(0, 6);
  $("#show-best").innerHTML = (best.length ? `<div class="show-sec">Best pulls, live</div><div class="show-strip">${best.map((p) => `<div class="show-item" data-show="${p.cardId}">${cardHTML(p.cardId, { serial: p.serial, w: "112px" })}<small>${short(p.player)}</small></div>`).join("")}</div>` : "")
    + (mine.length ? `<div class="show-sec">Your best</div><div class="show-strip">${mine.map((c) => `<div class="show-item" data-show="${c.cardId}">${cardHTML(c.cardId, { serial: c.serial, w: "112px" })}<small>${RARITY[c.rarity]}</small></div>`).join("")}</div>` : "");
  let rows = "";
  for (let r = 4; r >= 0; r--) {
    const defs = CARDS.filter((c) => c.rarity === r && !(r === 4 && c.id === hero));
    if (!defs.length) continue;
    rows += `<div class="show-sec" style="color:${RARITY_COLOR[r]}">${RARITY[r]}${valueOf(r) ? `<span>sells back for ${valueOf(r)}</span>` : ""}</div>
      <div class="show-strip">${defs.map((d) => { const n = owned(d.id); return `<div class="show-item" data-show="${d.id}">${cardHTML(d.id, { w: "128px" })}<small class="${n ? "yes" : ""}">${n ? `${ICON.check} owned${n > 1 ? ` ×${n}` : ""}` : "not found yet"}</small></div>`; }).join("")}</div>`;
  }
  $("#show-rows").innerHTML = rows;
}
/** "Available in" links: every pack that can hold this card, best chance first. */
function availHTML(cardId: number) {
  const list = tiers.filter((t) => t.active).map((t) => ({ t, s: oneIn(cardId, t.id) })).filter((x) => x.s)
    .sort((a, b) => b.t.oddsBps[CARDS[cardId].rarity] - a.t.oddsBps[CARDS[cardId].rarity] || b.t.id - a.t.id);
  if (!list.length) return "";
  return `<div class="avail"><small>Available in</small>${list.map(({ t, s }) => `<button data-close data-gopack="${t.id}"><b>${TIER_INFO[t.id]?.name ?? "Pack"}</b><span>${s} · ${priceOf(t)}</span>${ICON.arrow}</button>`).join("")}</div>`;
}
function goPack(tierId: number) {
  switchTab("shop");
  const el = document.getElementById(`pack-${tierId}`);
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.classList.remove("pulse"); void el.offsetWidth; el.classList.add("pulse");
}

function showShowcase(cardId: number) {
  if (myCards.some((c) => c.cardId === cardId)) { showCard(cardId); return; }
  const def = CARDS[cardId];
  sfx("flip");
  openSheet(`<div class="big-card">${cardHTML(cardId)}</div>
    <h3 style="text-align:center">${def.name}</h3>
    <p class="note" style="text-align:center"><b style="color:${RARITY_COLOR[def.rarity]}">${RARITY[def.rarity]}</b> · ${oneIn(cardId)}</p>
    <p class="note" style="text-align:center">“${esc(def.flavour)}”</p>
    ${valueOf(def.rarity) ? `<p class="note" style="text-align:center">Sells back for <b>${valueOf(def.rarity)}</b> the moment you pull it.</p>` : ""}
    ${availHTML(cardId)}
    <div class="row"><button class="btn small ghost" data-close>Close</button></div>`);
}

// ───────────────────────── book ─────────────────────────
function renderBook() {
  const own = new Map<number, Card[]>();
  for (const c of myCards) own.set(c.cardId, [...(own.get(c.cardId) || []), c]);
  let html = "";
  for (let r = 4; r >= 0; r--) {
    html += `<div class="book-sec" style="color:${RARITY_COLOR[r]}">${RARITY[r]}</div>`;
    for (const def of CARDS.filter((c) => c.rarity === r)) {
      const list = own.get(def.id);
      html += `<div style="position:relative" data-book="${def.id}">${cardHTML(def.id, { missing: !list, serial: list?.[0]?.serial })}${list && list.length > 1 ? `<span class="count">×${list.length}</span>` : ""}</div>`;
    }
  }
  $("#book").innerHTML = html;
  renderShowroom();
  const n = own.size;
  $("#set-fill").style.width = `${(n / 15) * 100}%`;
  $("#set-text").textContent = n === 15 ? "Set complete!" : `${n} / 15`;
  const badge = $("#book-badge");
  badge.textContent = String(newInBook);
  badge.classList.toggle("hidden", newInBook === 0);
}

function showCard(cardId: number) {
  const def = CARDS[cardId];
  const copies = myCards.filter((c) => c.cardId === cardId).sort((a, b) => a.serial - b.serial);
  if (!copies.length) {
    openSheet(`<div class="big-card">${cardHTML(cardId, { missing: true })}</div><p class="note" style="text-align:center">Not found yet. ${RARITY[def.rarity]} · keep ripping!</p><button class="btn small" data-close>OK</button>`);
    return;
  }
  sfx("flip");
  openSheet(`<div class="big-card">${cardHTML(cardId, { serial: copies[0].serial })}</div>
    <h3 style="text-align:center">${def.name}</h3>
    <p class="note" style="text-align:center">“${esc(def.flavour)}”</p>
    <div class="copies">${copies.map((c) => `<div class="copy"><span>#${c.serial}${be.kind === "chain" ? ` <small class="note">token ${c.tokenId}</small>` : ""}</span>
      <button class="btn small gold" data-sell-one="${c.tokenId}">Sell +${moneyText(c.value, c.currency)}</button></div>`).join("")}</div>
    ${availHTML(cardId)}
    <div class="row"><button class="btn small ghost" data-close>Close</button></div>`);
}

async function sellCards(ids: number[], from?: { x: number; y: number }) {
  if (!ids.length) return;
  busy = true;
  try {
    const r = await be.sell(ids);
    const p = from ?? { x: innerWidth / 2, y: innerHeight / 2 };
    coinsTo(p.x, p.y, $("#bal"), Math.min(24, 6 + ids.length * 3));
    sample("coins");
    sfx("sell");
    buzz([15, 30, 15, 30, 15]);
    floatText(p.x, p.y - 40, `+${r.usdt > 0n ? moneyText(r.usdt, 1) : moneyText(r.kub)}`, "#FFC53D");
    setTimeout(() => refreshBalance(true), 650);
    myCards = myCards.filter((c) => !ids.includes(c.tokenId));
    renderBook();
    refreshStats();
    if (r.txHash) toast("Sold! Paid out on chain.");
  } catch (e) {
    sfx("error");
    toast(friendlyError(e), true);
  } finally { busy = false; }
}

// ───────────────────────── live feed ─────────────────────────
let feed: Pull[] = [];
function ago(t: number) {
  const s = Math.max(1, Math.floor(Date.now() / 1000 - t));
  return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)}m ago` : `${Math.floor(s / 3600)}h ago`;
}
function renderFeed() {
  const list = [...feed].sort((a, b) => b.time - a.time);
  $("#feed").innerHTML = list.length
    ? list.map((p) => `<div class="feed-row r${p.rarity}">${cardHTML(p.cardId)}<div><b>${CARDS[p.cardId].name}</b> #${p.serial}<br/><small>${short(p.player)} · ${RARITY[p.rarity]} · ${ago(p.time)}</small></div></div>`).join("")
    : `<p class="note">${chainDeployed ? "No packs ripped yet. Be the first!" : "Live pulls from KUB Chain show up here once the shop opens."}</p>`;
  const hot = list.filter((p) => p.rarity >= 1).slice(0, 8);
  $("#ticker-track").innerHTML = hot.length
    ? hot.map((p) => `<span>${ICON.live} ${short(p.player)} pulled <b style="color:${RARITY_COLOR[p.rarity]}">${CARDS[p.cardId].name}</b> #${p.serial}</span>`).join("")
    : `<span>${ICON.shop} Rip a pack · chase the <b style="color:#FF3D8B">Golden Mango Dragon</b> · 1 in a thousand cards</span><span>${ICON.flame} Rip every day to grow your streak</span><span>${ICON.coins} Sell any card back at once</span>`;
}
async function pollFeed() {
  const chain = reader();
  if (chain && document.visibilityState === "visible") {
    try { feed = await chain.recentPulls(); renderFeed(); renderShowroom(); } catch { /* the public RPC is busy: next time */ }
  }
  setTimeout(pollFeed, 15000); // never faster than every 15 s (the public RPC bans fast pollers)
}

// ───────────────────────── modes / wallets ─────────────────────────
function setBackend(b: Backend) {
  be = b;
  const live = b.kind === "chain";
  $("#mode").classList.toggle("live", live);
  $("#mode-label").textContent = live ? `${b.address!.slice(0, 4)}…${b.address!.slice(-4)}` : "Practice";
  localStorage.setItem("ff.mode", live && b.label === "Game wallet" ? "game" : "practice");
  myCards = []; stats = { packsOpened: 0, cardsSold: 0, xp: 0, streak: 0, bestStreak: 0, bestRarity: 0 };
  renderBook(); renderPlayer();
  shownLevel = 1;
  loadShop();
  refreshBalance();
  refreshStats().then(() => (shownLevel = levelOf(stats.xp).level));
  refreshCards();
  if (live) resumePending();
}

function showModes() {
  const can = chainDeployed;
  openSheet(`<h3>How do you want to play?</h3>
    <button class="opt ${be.kind === "practice" ? "on" : ""}" data-mode="practice"><span class="ic">${ICON.practice}</span><span><b>Practice packs</b><small>Free play money, no wallet. Same odds and the same rip. Cards stay in this browser.</small></span></button>
    <button class="opt ${be.label === "Game wallet" ? "on" : ""}" data-mode="game" ${can ? "" : "disabled"}><span class="ic">${ICON.wallet}</span><span><b>Game wallet</b><small>${can ? "A wallet kept in this browser: top it up once with a little KUB, then every rip is one tap with no pop-ups." : "Opens soon."}</small></span></button>
    <button class="opt ${be.label === "Wallet" ? "on" : ""}" data-mode="browser" ${can ? "" : "disabled"}><span class="ic">${ICON.link}</span><span><b>Connect a wallet</b><small>${can ? (hasBrowserWallet() ? "MetaMask, OKX, Rabby, or KUB Wallet's in-app browser. You confirm each rip." : "Open this page inside your wallet app's browser (KUB Wallet, MetaMask, OKX) to use it.") : "Opens soon."}</small></span></button>
    <p class="note">${can ? `Network: ${NETWORK === "mainnet" ? "KUB Mainnet" : "local test chain"}.` : ""}</p>`);
}

async function chooseMode(m: string) {
  try {
    if (m === "practice") { setBackend(practice); closeSheet(); return; }
    if (m === "game") { const b = await connectGameWallet(); setBackend(b); showWallet(); return; }
    if (m === "browser") { toast("Check your wallet…"); const b = await connectBrowserWallet(); setBackend(b); closeSheet(); toast("Wallet connected"); }
  } catch (e: any) {
    sfx("error");
    toast(e?.code === 4001 ? "Cancelled in the wallet." : e?.message?.slice(0, 120) || "Couldn't connect.", true);
  }
}

async function showWallet() {
  if (be.kind === "practice") {
    const refilled = practice.refill();
    if (refilled) { coinsTo(innerWidth / 2, innerHeight / 2, $("#bal"), 18); sample("coins"); setTimeout(() => refreshBalance(true), 600); toast("Play money topped up for free!"); }
    else toast("Play money tops up for free whenever you run low.");
    return;
  }
  const a = be.address!;
  const qr = await QRCode.toDataURL(a, { margin: 1, width: 360 });
  const isGame = be.label === "Game wallet";
  openSheet(`<h3>${isGame ? "Your game wallet" : "Your wallet"}</h3>
    <p class="note">${isGame ? "Send a little KUB (1–3 KUB is plenty) to this address on <b>KUB Chain</b>. Each Street Pack is about 0.2 KUB plus a small fee." : "Connected on KUB Chain."}</p>
    <img class="qr" src="${qr}" alt="wallet address QR"/>
    <div class="addr">${a}</div>
    <div class="row"><button class="btn small" data-copy="${a}">Copy address</button>
      <span class="note">Balance: <b id="w-bal">${fmtKub(balKub, 4)} KUB${balUsdt > 0n ? ` · ${fmtUsdt(balUsdt)} USDT` : ""}</b></span></div>
    ${NETWORK === "local" ? `<div class="row"><button class="btn small gold" data-faucet>Get test KUB + USDT</button></div>` : ""}
    ${isGame ? `<p class="note">This wallet lives only in this browser. <a href="#" data-backup>Show backup key</a> to keep it safe; anyone with the key can spend it.</p>` : ""}
    <div class="row"><button class="btn small ghost" data-close>Done</button><a class="note" href="${reader()?.addressUrl(a) ?? "#"}" target="_blank" rel="noopener">View on KUB Scan</a></div>`);
  refreshBalance().then(() => { const el = document.getElementById("w-bal"); if (el) el.textContent = `${fmtKub(balKub, 4)} KUB${balUsdt > 0n ? ` · ${fmtUsdt(balUsdt)} USDT` : ""}`; });
}

async function resumePending() {
  if (be.kind !== "chain") return;
  try {
    const chain = (be as any).chain;
    const id = await chain.lastPackOf(be.address);
    if (!id) return;
    const p = await chain.packInfo(id);
    if (p.status === 1 && p.player.toLowerCase() === be.address!.toLowerCase()) {
      toast("You have a pack waiting. Opening it!");
      ripPack(p.tier, id);
    }
  } catch { /* nothing pending */ }
}

// ───────────────────────── THE RIP ─────────────────────────
const stage = () => $("#rip-stage");
function ripStatus(s: string) { $("#rip-status").textContent = s; }
function ripHint(s: string) { $("#rip-hint").textContent = s; }
function ripActions(html: string) { $("#rip-actions").innerHTML = html; }

const STATE_TEXT: Record<string, () => string> = {
  approving: () => "Approve USDT in your wallet…",
  buying: () => (be.label === "Wallet" ? "Confirm the pack in your wallet…" : "Buying your pack…"),
  waiting: () => "Drawing your cards fairly on chain…",
  fallback: () => "Almost there: finishing the draw from your wallet…",
  revealing: () => "Revealing the fair number…",
  settling: () => "Dealing your cards…",
  opened: () => "Your cards are in!",
};

async function ripPack(tierId: number, resumePackId?: number) {
  if (busy) return;
  const t = tiers.find((x) => x.id === tierId);
  if (!t) return;
  // pre-checks before anything moves
  if (!resumePackId) {
    const short = () => (currency === "KUB" ? balKub < t.priceKub + t.fee * 2n : (balUsdt < t.priceUsdt || balKub < t.fee * 2n));
    if (be.kind === "practice") {
      if (balKub < t.priceKub) {
        // top up for free and carry straight on with the rip they asked for
        practice.refill(t.priceKub);
        coinsTo(innerWidth / 2, innerHeight / 2, $("#bal"), 14); sample("coins");
        await refreshBalance(true);
        toast("Play money topped up for free!");
      }
    } else if (short() && (await refreshBalance(), short())) {
      // re-read the balance first: a wallet topped up seconds ago shouldn't be told it's empty
      sfx("error");
      toast(currency === "KUB" ? "Not enough KUB: top up your wallet." : "Need USDT for the pack and a little KUB for the fee.", true);
      showWallet();
      return;
    }
  }
  busy = true;
  sfx("whoosh");
  buzz(10);
  const rip = $("#rip");
  rip.classList.remove("hidden");
  rip.style.setProperty("--tease", "#2a1a66");
  $("#rip-tx").classList.add("hidden");
  $("#rip-row").innerHTML = "";
  ripActions("");
  ripHint("");
  stage().innerHTML = `<div class="big-pack enter" id="bp" style="--tease-c:#ffffff">
      <div class="aura"></div>
      <div class="half bot-half">${PACK_SVG[tierId]}</div>
      <div class="half top-half">${PACK_SVG[tierId]}</div>
      <div class="tear-guide"><i></i><b class="tear-finger"></b></div>
      <div class="charge-meter"><i id="cm"></i></div></div>`;
  const bp = $("#bp");
  const st = stage();
  setTimeout(() => bp.classList.replace("enter", "wobble"), 560);

  // while the chain works the pack charges up by itself; rubbing it throws sparks (no tapping needed)
  let charge = 0, ready = false, cards: Card[] | null = null, lastSpark = 0, pressed = false;
  const setCharge = (c: number) => {
    charge = Math.max(charge, Math.min(1, c));
    ($("#cm") as HTMLElement).style.width = `${charge * 100}%`;
    bp.style.setProperty("--charge", String(charge));
  };
  const tStart = Date.now();
  const fill = setInterval(() => { if (!ready) setCharge(0.92 * (1 - Math.exp(-(Date.now() - tStart) / 7000))); }, 200);
  const onDown = (ev: PointerEvent) => { if (ready) return; pressed = true; sfx("tap", { level: 4 }); buzz(5); burst(ev.clientX, ev.clientY, { n: 8, speed: 4, size: 2.5, life: 26 }); };
  const onUp = () => { pressed = false; };
  const onRub = (ev: PointerEvent) => {
    if (ready || !pressed || Date.now() - lastSpark < 70) return;
    lastSpark = Date.now();
    setCharge(Math.min(0.92, charge + 0.015));
    burst(ev.clientX, ev.clientY, { n: 4 + Math.floor(charge * 6), speed: 3 + charge * 4, size: 2.2, life: 22 });
  };
  st.addEventListener("pointerdown", onDown);
  st.addEventListener("pointermove", onRub);
  st.addEventListener("pointerup", onUp);
  st.addEventListener("pointercancel", onUp);
  const stopCharge = () => {
    clearInterval(fill);
    st.removeEventListener("pointerdown", onDown);
    st.removeEventListener("pointermove", onRub);
    st.removeEventListener("pointerup", onUp);
    st.removeEventListener("pointercancel", onUp);
  };
  ripHint("Charging up… rub the pack for sparks");

  let packId = resumePackId ?? 0;
  const t0 = Date.now();
  lastBuyTx = undefined;
  try {
    if (!resumePackId) {
      const res = await be.buy(tierId, currency, (s) => ripStatus(STATE_TEXT[s]?.() ?? s));
      packId = res.packId;
      lastBuyTx = res.txHash;
      if (res.txHash) {
        const url = be.txUrl(res.txHash);
        const a = $("#rip-tx") as HTMLAnchorElement;
        a.classList.remove("hidden");
        if (url) a.href = url; else a.removeAttribute("href");
      }
      refreshBalance(true);
      sfx("coin");
    }
    ripStatus(STATE_TEXT.waiting());
    const stopRoll = sfx("drumroll");
    try {
      cards = await be.reveal(packId, (s) => ripStatus(STATE_TEXT[s]?.() ?? s));
    } finally { stopRoll(); }
  } catch (e) {
    stopCharge();
    sfx("error");
    buzz([40, 40, 40]);
    const bought = packId > 0;
    ripStatus(bought ? "Your pack is safe on chain." : "No pack bought.");
    ripHint("");
    stage().innerHTML = `<p class="note" style="text-align:center;max-width:300px">${esc(friendlyError(e))}${bought ? "<br/>Nothing is lost: try opening it again." : ""}</p>`;
    ripActions(bought
      ? `<button class="btn" id="retry">Open my pack</button><button class="btn ghost" id="rip-close">Later</button>`
      : `<button class="btn ghost" id="rip-close">Back to the shop</button>`);
    busy = false;
    $("#rip-close").onclick = closeRip;
    const r = document.getElementById("retry");
    if (r) r.onclick = () => ripPack(tierId, packId);
    return;
  }
  // a short minimum so the charge moment always lands
  const wait = 1300 - (Date.now() - t0);
  if (wait > 0) await sleep(wait);
  ready = true;
  stopCharge();

  // order: best card last (classic rip suspense)
  cards = [...cards].sort((a, b) => a.rarity - b.rarity);
  const best = cards[cards.length - 1]?.rarity ?? 0;
  // tease: the pack glows with a hint of the best rarity
  bp.classList.remove("wobble");
  bp.classList.add("charged", "ready");
  bp.style.setProperty("--charge", "1");
  bp.style.setProperty("--tease-c", best >= 2 ? RARITY_COLOR[best] : "#ffffff");
  ($("#cm") as HTMLElement).style.width = "100%";
  sfx("charge", { level: 1 });
  ripStatus(best >= 3 ? "Whoa… this pack feels heavy" : best >= 2 ? "Something's glowing in there…" : "Ready!");
  ripHint("Swipe across the top to rip it open");
  await swipeToTear(bp, st);

  // TEAR
  sample("tear");
  buzz(30);
  shake(rip, "s");
  const r = bp.getBoundingClientRect();
  burst(r.left + r.width / 2, r.top + r.height * 0.19, { n: 40, kind: "confetti", speed: 9, size: 8, life: 70 });
  bp.classList.add("torn");
  ripHint("");
  ripStatus("");
  await sleep(380);
  lastPackId = packId;
  await revealCards(cards, tierId);
}

// Solana stamp add-on: loaded on demand after a pull; any failure leaves the game exactly as it was.
let lastBuyTx: string | undefined;
let lastPackId = 0;
function addSolanaStamp(cards: Card[]) {
  const info = {
    mode: be.kind,
    kubTx: lastBuyTx,
    packId: lastPackId,
    cards: cards.map((c) => ({ name: CARDS[c.cardId]?.name ?? `Card ${c.cardId}`, rarity: RARITY[c.rarity] ?? "", serial: c.serial, tokenId: c.tokenId })),
  };
  import("./solana-stamp").then((m) => m.mountStamp(stage(), info)).catch(() => {});
}

async function revealCards(cards: Card[], tierId: number) {
  const n = cards.length;
  stage().innerHTML = `<div class="stack">${cards.map((c, i) => `
    <div class="flip rise under" style="--i:${n - 1 - i};z-index:${n - i}" data-i="${i}">
      <div class="face back"><div class="back-art">${CARD_BACK_SVG}</div></div>
      <div class="face front">${cardHTML(c.cardId, { serial: c.serial })}</div>
    </div>`).join("")}</div>`;
  const flips = [...stage().querySelectorAll<HTMLElement>(".flip")];
  // the top of the stack is the first card (worst), the best is at the bottom
  sfx("whoosh");
  let xpGain = 0;
  for (let i = 0; i < n; i++) {
    const el = flips[i];
    const c = cards[i];
    el.classList.remove("under");
    el.style.zIndex = "50";
    for (let j = i + 1; j < n; j++) flips[j].style.setProperty("--i", String(j - i));
    ripHint(i === 0 ? "Tap to flip!" : n - i === 1 ? "Last card…" : `Tap to flip · ${n - i} left`);
    await new Promise<void>((res) => el.addEventListener("pointerdown", () => res(), { once: true }));
    ripHint("");
    // tease rare+ before the flip
    if (c.rarity >= 1) {
      el.style.setProperty("--tease-c", RARITY_COLOR[c.rarity]);
      el.classList.add("tease");
      $("#rip").style.setProperty("--tease", `color-mix(in srgb, ${RARITY_COLOR[c.rarity]} 35%, #1a1240)`);
      if (c.rarity >= 3) { const stop = sfx("drumroll"); buzz([20, 40, 20, 40, 20, 40]); await sleep(1000); stop(); }
      else { sfx("charge", { level: c.rarity / 4 }); await sleep(c.rarity >= 2 ? 650 : 380); }
      el.classList.remove("tease");
    }
    sfx("flip");
    await flipCard(el);
    celebrate(c, el);
    xpGain += XP_BY_RARITY[c.rarity];
    const rr = el.getBoundingClientRect();
    floatText(rr.left + rr.width / 2, rr.top + rr.height * 0.3, `+${XP_BY_RARITY[c.rarity]} XP`, "#3FD8FF");
    await sleep(c.rarity >= 3 ? 1500 : c.rarity >= 2 ? 900 : 450);
    if (i < n - 1) {
      ripHint("Tap for the next card");
      await new Promise<void>((res) => el.addEventListener("pointerdown", () => res(), { once: true }));
      sfx("whoosh");
    }
    // move it to the row
    el.classList.add("away");
    $("#rip-row").insertAdjacentHTML("beforeend", cardHTML(c.cardId));
    $("#rip").style.setProperty("--tease", "#2a1a66");
    stage().querySelector(".rays")?.remove();
    await sleep(i < n - 1 ? 160 : 300);
  }
  newInBook += cards.filter((c) => !myCards.some((m) => m.cardId === c.cardId)).length;
  myCards = [...myCards, ...cards.filter((c) => !myCards.some((m) => m.tokenId === c.tokenId))];
  renderBook();
  // xp: optimistic, then confirm from the contract
  stats = { ...stats, xp: stats.xp + xpGain, packsOpened: stats.packsOpened + 1 };
  renderPlayer(true);
  sfx("xp");
  refreshStats(true);
  showSummary(cards, tierId);
}

/** Rip it like a real pack: drag a finger (or the mouse) across the top; the tear follows the finger. */
function swipeToTear(bp: HTMLElement, area: HTMLElement): Promise<void> {
  return new Promise<void>((res) => {
    let x0 = -1, id = -1, lastStep = 0, done = false;
    const setTear = (p: number) => bp.style.setProperty("--tear", String(p));
    const down = (e: PointerEvent) => {
      if (done) return;
      x0 = e.clientX; id = e.pointerId; lastStep = 0;
      try { area.setPointerCapture(e.pointerId); } catch { /* ignore */ }
      bp.classList.add("tearing");
      buzz(5);
    };
    const move = (e: PointerEvent) => {
      if (done || x0 < 0 || e.pointerId !== id) return;
      const r = bp.getBoundingClientRect();
      const p = Math.max(0, Math.min(1, Math.abs(e.clientX - x0) / (r.width * 0.55)));
      setTear(p);
      const step = Math.floor(p * 8);
      if (step > lastStep) {
        lastStep = step;
        sfx("tap", { level: 4 + step * 2 });
        buzz(4);
        burst(e.clientX, r.top + r.height * 0.19, { n: 6 + step, speed: 3 + step * 0.6, size: 2.4, life: 24 });
      }
      if (p >= 1) finish();
    };
    const up = (e: PointerEvent) => {
      if (done || e.pointerId !== id) return;
      x0 = -1;
      bp.classList.remove("tearing");
      setTear(0);
    };
    const finish = () => {
      done = true;
      area.removeEventListener("pointerdown", down);
      area.removeEventListener("pointermove", move);
      area.removeEventListener("pointerup", up);
      area.removeEventListener("pointercancel", up);
      bp.classList.remove("tearing");
      res();
    };
    area.addEventListener("pointerdown", down);
    area.addEventListener("pointermove", move);
    area.addEventListener("pointerup", up);
    area.addEventListener("pointercancel", up);
  });
}

/** iPhone Safari ignores user-scalable=no: stop double-tap and pinch zoom so fast play never blows the screen up. */
function noZoom() {
  document.addEventListener("gesturestart", (e) => e.preventDefault());
  document.addEventListener("dblclick", (e) => e.preventDefault());
  // inside the rip everything answers on pointerdown, so a fast second tap there can safely drop the browser's zoom
  let last = 0;
  $("#rip").addEventListener("touchend", (e) => {
    const now = Date.now();
    if (now - last < 400 && !(e.target as HTMLElement).closest("button,a,input,[data-toggle]")) e.preventDefault();
    last = now;
  }, { passive: false });
}

/** Flip without relying on backface-visibility: turn edge-on, swap faces, turn back (works on every phone browser). */
async function flipCard(el: HTMLElement) {
  await el.animate([{ transform: "rotateY(0deg)" }, { transform: "rotateY(90deg) scale(1.04)" }], { duration: 170, easing: "ease-in" }).finished;
  el.classList.add("flipped");
  await el.animate([{ transform: "rotateY(-90deg) scale(1.1)" }, { transform: "rotateY(0deg) scale(1)" }], { duration: 340, easing: "cubic-bezier(.3,1.5,.5,1)" }).finished;
}

function celebrate(c: Card, el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
  const col = RARITY_COLOR[c.rarity];
  buzz(c.rarity);
  if (c.rarity === 0) { sfx("reveal0"); burst(cx, cy, { n: 14, colors: ["#E8EAF0", "#fff"], speed: 5 }); return; }
  stage().insertAdjacentHTML("afterbegin", `<div class="rays" style="--tease-c:${col}"></div>`);
  const label = document.createElement("div");
  label.className = `rarity-burst r${c.rarity}`;
  label.style.color = col;
  label.textContent = `${RARITY[c.rarity]}!`;
  stage().appendChild(label);
  setTimeout(() => label.remove(), 2500);
  if (c.rarity === 1) { sfx("reveal1"); voice("rare"); burst(cx, cy, { n: 30, colors: [col, "#fff"], speed: 7, kind: "star", size: 5 }); }
  if (c.rarity === 2) { sfx("reveal2"); voice("epic"); flash(col, 300); shake($("#rip"), "s"); burst(cx, cy, { n: 50, colors: [col, "#fff", "#FF3D8B"], speed: 9, kind: "star", size: 6, life: 70 }); }
  if (c.rarity === 3) { sample("reveal3"); voice("legendary"); flash("#FFE27A", 450); shake($("#rip"), "l"); burst(cx, cy, { n: 80, colors: [col, "#fff", "#FF7A1A"], speed: 12, kind: "star", size: 7, life: 90 }); confettiRain(80, [col, "#FF7A1A", "#fff"]); }
  if (c.rarity === 4) { sample("reveal4"); voice("mythic"); flash("#fff", 700); shake($("#rip"), "l"); burst(cx, cy, { n: 120, speed: 14, kind: "star", size: 8, life: 110 }); confettiRain(200); setTimeout(() => confettiRain(120), 900); }
}

function showSummary(cards: Card[], tierId: number) {
  const sell = new Set<number>();
  const valText = (c: Card) => moneyText(c.value, c.currency);
  $("#rip-row").innerHTML = "";
  ripHint("");
  ripStatus(`${cards.length} new cards! Keep or sell each one.`);
  stage().innerHTML = `<div class="summary">${cards.map((c, i) => `<div class="sum-item" style="--i:${i}" data-t="${c.tokenId}">${cardHTML(c.cardId, { serial: c.serial })}<button data-toggle="${c.tokenId}">Keep ${ICON.check}</button></div>`).join("")}</div>`;
  // Cards bought with USDT pay back in USDT; sum each currency on its own.
  const totalText = () => {
    const picked = cards.filter((c) => sell.has(c.tokenId));
    const kub = picked.filter((c) => c.currency !== 1).reduce((a, c) => a + c.value, 0n);
    const usdt = picked.filter((c) => c.currency === 1).reduce((a, c) => a + c.value, 0n);
    const fk = fiatOf(kub, 0), fu = fiatOf(usdt, 1);
    if (fk !== null && fu !== null) return be.kind === "practice" ? `${fiatText(fk + fu)} play` : `≈${fiatText(fk + fu)}`;
    const parts = [];
    if (usdt > 0n || (kub === 0n && picked.some((c) => c.currency === 1))) parts.push(nativeText(usdt, 1));
    if (kub > 0n || !parts.length) parts.push(nativeText(kub));
    return parts.join(" + ");
  };
  const renderActions = () => {
    const n = sell.size;
    ripActions(`${n ? `<button class="btn gold" id="do-sell">Sell ${n} · +${totalText()}</button>` : `<button class="btn ghost small" id="sell-commons">Sell all Commons</button>`}
      <button class="btn glow" id="again">Rip another ▸</button>
      <button class="btn ghost small" id="done">Done</button>`);
    $("#again").onclick = async () => { await finish(); ripPack(tierId); };
    $("#done").onclick = () => finish().then(closeRip);
    const sc = document.getElementById("sell-commons");
    if (sc) sc.onclick = () => { cards.filter((c) => c.rarity === 0).forEach((c) => toggle(c.tokenId, true)); sfx("tap", { level: 6 }); };
    const ds = document.getElementById("do-sell");
    if (ds) ds.onclick = async () => {
      const ids = [...sell];
      const r = ds.getBoundingClientRect();
      ds.setAttribute("disabled", "");
      ds.textContent = be.label === "Wallet" ? "Confirm in your wallet…" : "Selling…";
      busy = false;
      await sellCards(ids, { x: r.left + r.width / 2, y: r.top });
      for (const id of ids) stage().querySelector(`[data-t="${id}"]`)?.remove();
      cards = cards.filter((c) => !ids.includes(c.tokenId));
      sell.clear();
      busy = true;
      if (!cards.length) ripStatus("Sold! Rip another?");
      renderActions();
    };
  };
  const toggle = (id: number, on?: boolean) => {
    const want = on ?? !sell.has(id);
    if (want) sell.add(id); else sell.delete(id);
    const item = stage().querySelector(`[data-t="${id}"]`);
    const c = cards.find((x) => x.tokenId === id)!;
    item?.classList.toggle("sell", want);
    const b = item?.querySelector("button");
    if (b) b.innerHTML = want ? `Sell +${valText(c)}` : `Keep ${ICON.check}`;
    renderActions();
  };
  stage().querySelectorAll<HTMLElement>("[data-toggle]").forEach((b) => (b.onclick = () => { sfx("tap", { level: 4 }); buzz(5); toggle(Number(b.dataset.toggle)); }));
  renderActions();
  try { addSolanaStamp(cards); } catch { /* add-on only */ }
  const finish = async () => { busy = false; refreshBalance(); };
}

function closeRip() {
  busy = false;
  $("#rip").classList.add("hidden");
  stage().innerHTML = "";
  renderShop();
}

// ───────────────────────── rewards (paid in play money today) ─────────────────────────
const HOUR = 3600_000;
interface RewardState { daily: number; weekly: number; monthly: number; friend: string; gifts: string[] }
const RKEY = "ff.rewards.v1";
const rstate = (): RewardState => ({ daily: 0, weekly: 0, monthly: 0, friend: "", gifts: [], ...JSON.parse(localStorage.getItem(RKEY) || "{}") });
const rsave = (s: RewardState) => localStorage.setItem(RKEY, JSON.stringify(s));
let pStats: Stats = { packsOpened: 0, cardsSold: 0, xp: 0, streak: 0, bestStreak: 0, bestRarity: 0 };
let refCode = "";
let incomingRef = "";
const GIFT_CODES: Record<string, number> = { KUBARCADE: 2, BANGKOKBITES: 1 }; // code → free practice pack tier

function myRefCode() {
  let id = localStorage.getItem("ff.pid");
  if (!id) {
    const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    id = Array.from(crypto.getRandomValues(new Uint8Array(4)), (b) => abc[b % abc.length]).join("");
    localStorage.setItem("ff.pid", id);
  }
  return `FF-${id}`;
}
const dailyAmount = () => parseEther(Math.min(1.2, 0.2 + 0.02 * pStats.packsOpened).toFixed(2));
const playText = (v: bigint) => { const f = kubToFiat(Number(formatEther(v))); return f === null ? `${fmtKub(v)} play KUB` : `${fiatText(f)} play`; };
function left(ms: number) {
  const h = Math.floor(ms / HOUR), m = Math.ceil((ms % HOUR) / 60000);
  return h >= 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : h ? `${h}h ${m}m` : `${m}m`;
}
const dailyReady = () => Date.now() - rstate().daily >= 23 * HOUR;
function rewardBadge() {
  const b = $("#rw-badge");
  const n = (dailyReady() ? 1 : 0) + (incomingRef && !rstate().friend ? 1 : 0);
  b.textContent = String(n);
  b.classList.toggle("hidden", n === 0);
}
function initRewards() {
  refCode = myRefCode();
  if (!localStorage.getItem("ff.joined")) localStorage.setItem("ff.joined", new Date().toISOString());
  const r = new URLSearchParams(location.search).get("ref")?.toUpperCase() ?? "";
  if (/^FF-[A-Z0-9]{4}$/.test(r) && r !== refCode) incomingRef = r;
  practice.stats().then((s) => { pStats = s; rewardBadge(); });
  rewardBadge();
}

async function renderRewards() {
  try { pStats = await practice.stats(); } catch { /* keep */ }
  const st = rstate();
  const now = Date.now();
  const n = pStats.packsOpened;
  const slot = (key: "weekly" | "monthly", title: string, tier: number, need: number, every: number) => {
    const locked = n < need;
    const wait = st[key] + every - now;
    return `<div class="rw-card">
      <div class="rw-art">${PACK_SVG[tier]}</div>
      <div class="rw-body"><b>${title}</b><small>A free ${TIER_INFO[tier].name}, ${key === "weekly" ? "every week" : "every month"}.</small>
        ${locked ? `<div class="rw-bar"><i style="width:${(n / need) * 100}%"></i><span>${ICON.lock} Open ${need - n} more pack${need - n > 1 ? "s" : ""} to unlock · ${n} / ${need}</span></div>`
        : wait > 0 ? `<button class="btn small ghost" disabled>Next in ${left(wait)}</button>`
        : `<button class="btn small gold" data-free="${key}" data-tier="${tier}">Claim free pack</button>`}</div></div>`;
  };
  const dWait = st.daily + 23 * HOUR - now;
  $("#rewards").innerHTML = `
    <p class="note">Rewards pay out in play money and free practice packs today${be.kind === "chain" ? " (claiming switches you to Practice)" : ""}. Real-KUB rewards, paid by the contract, come next.</p>
    <div class="rw-sec">Refer a friend</div>
    <div class="rw-card refer"><div class="rw-body">
      <b>You both get a free pack</b><small>Share your code. When a friend enters it, they get a free Night Market practice pack.</small>
      <div class="code-row"><span class="code">${refCode}</span><button class="btn small" data-invite>${ICON.share} Invite</button></div>
      <div class="code-row"><input id="ref-in" placeholder="Friend's code, e.g. FF-7KQ2" value="${esc(st.friend || incomingRef)}" ${st.friend ? "disabled" : ""} maxlength="7" autocomplete="off"/><button class="btn small ghost" data-ref ${st.friend ? "disabled" : ""}>${st.friend ? "Used" : "Apply"}</button></div>
    </div></div>
    <div class="rw-sec">Recurring rewards</div>
    <div class="rw-card daily">
      <div class="rw-art coin-art"><i class="coin"></i></div>
      <div class="rw-body"><b>Daily drop · ${playText(dailyAmount())}</b><small>Claim once a day. It grows with every pack you open (up to ${playText(parseEther("1.2"))}).</small>
        ${dWait > 0 ? `<button class="btn small ghost" disabled>Next drop in ${left(dWait)}</button>` : `<button class="btn small gold" data-daily>Claim ${playText(dailyAmount())}</button>`}</div></div>
    ${slot("weekly", "Weekly free pack", 1, 3, 7 * 24 * HOUR)}
    ${slot("monthly", "Monthly free pack", 2, 10, 30 * 24 * HOUR)}
    <p class="note">Practice packs opened: <b>${n}</b>.</p>`;
  rewardBadge();
}

/** Rewards are play money: make sure we're on the practice account, then pay out. */
async function toPractice() {
  if (be.kind !== "practice") { setBackend(practice); await loadShop(); toast("Switched to Practice for your reward"); }
}
async function freePack(tier: number, why: string) {
  await toPractice();
  const t = tiers.find((x) => x.id === tier);
  if (!t) return;
  practice.gift(t.priceKub);
  coinsTo(innerWidth / 2, innerHeight / 2, $("#bal"), 16); sample("coins");
  await refreshBalance(true);
  toast(why);
  switchTab("shop");
  setTimeout(() => ripPack(tier), 500);
}

async function onRewardsClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  const st = rstate();
  if (t.closest("[data-daily]")) {
    if (!dailyReady()) return;
    const amt = dailyAmount();
    await toPractice();
    st.daily = Date.now(); rsave(st);
    practice.gift(amt);
    const r = t.getBoundingClientRect();
    coinsTo(r.left + r.width / 2, r.top, $("#bal"), 20); sample("coins"); buzz([15, 30, 15]);
    floatText(r.left + r.width / 2, r.top - 30, `+${playText(amt)}`, "#FFC53D");
    setTimeout(() => refreshBalance(true), 600);
    renderRewards();
    return;
  }
  const fp = t.closest<HTMLElement>("[data-free]");
  if (fp) {
    const key = fp.dataset.free as "weekly" | "monthly";
    st[key] = Date.now(); rsave(st);
    await freePack(Number(fp.dataset.tier), key === "weekly" ? "Weekly free pack! Rip it." : "Monthly free pack! Rip it.");
    return;
  }
  if (t.closest("[data-invite]")) {
    const url = `${location.origin}/?ref=${refCode}`;
    const text = `Rip card packs with me on Foil Frenzy. Use my code ${refCode} for a free pack.`;
    sfx("tap", { level: 6 });
    if (navigator.share) { navigator.share({ title: "Foil Frenzy", text, url }).catch(() => {}); return; }
    navigator.clipboard?.writeText(`${text} ${url}`).then(() => toast("Invite link copied"));
    return;
  }
  if (t.closest("[data-ref]")) {
    const code = ($("#ref-in") as HTMLInputElement).value.trim().toUpperCase();
    if (!/^FF-[A-Z0-9]{4}$/.test(code)) { sfx("error"); toast("Codes look like FF-7KQ2.", true); return; }
    if (code === refCode) { sfx("error"); toast("That's your own code: share it with a friend!", true); return; }
    if (st.friend) return;
    st.friend = code; rsave(st);
    incomingRef = "";
    await freePack(1, "Friend code applied: free Night Market pack!");
  }
}

// ───────────────────────── account ─────────────────────────
const RANKS: [string, number, string][] = [["Starter", 0, "#9a92c9"], ["Bronze", 500, "#D88A4B"], ["Silver", 2000, "#C9D3E6"], ["Gold", 6000, "#FFC53D"], ["Diamond", 15000, "#3FD8FF"]];
function rankOf(xp: number) {
  let i = 0;
  while (i + 1 < RANKS.length && xp >= RANKS[i + 1][1]) i++;
  const next = RANKS[i + 1];
  return { name: RANKS[i][0], color: RANKS[i][2], next: next?.[0], need: next?.[1], frac: next ? (xp - RANKS[i][1]) / (next[1] - RANKS[i][1]) : 1 };
}
const playerName = () => localStorage.getItem("ff.name") || `Ripper ${refCode.slice(3)}`;

function renderAccount() {
  const best = [...myCards].sort((a, b) => b.rarity - a.rarity || a.serial - b.serial)[0];
  const rk = rankOf(stats.xp);
  const joined = new Date(localStorage.getItem("ff.joined") || Date.now()).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
  const useUsdt = be.kind === "chain" && currency === "USDT";
  const bal = useUsdt ? moneyText(balUsdt, 1) : moneyText(balKub);
  const avatar = best ? best.cardId : 0;
  $("#account").innerHTML = `
    <div class="acct-head">
      <div class="avatar r${best?.rarity ?? 0}">${CREATURE_SVG[avatar]}</div>
      <div><h2>${esc(playerName())} <a href="#" data-rename class="note">edit</a></h2>
        <small class="note">Joined ${joined} · ${be.kind === "chain" ? `${be.label} ${short(be.address!)}` : "Practice account"}</small></div>
    </div>
    <div class="acct-bal">
      <div><small>${be.kind === "chain" ? "Cash balance" : "Play money"}</small><b>${bal}</b>${be.kind === "chain" ? `<small>${useUsdt ? `${fmtUsdt(balUsdt)} USDT` : `${fmtKub(balKub, 3)} KUB`} in your wallet</small>` : ""}</div>
      <div class="acct-btns"><button class="btn small gold" data-add>${ICON.plus} Add</button><button class="btn small ghost" data-cashout>Cash out</button></div>
    </div>
    <div class="rank" style="--rk:${rk.color}">
      <div class="rank-top"><b>${ICON.trophy} ${rk.name}</b><span>${rk.next ? `next: ${rk.next}` : "top rank"}</span></div>
      <div class="rw-bar"><i style="width:${Math.max(3, rk.frac * 100)}%"></i><span>${stats.xp.toLocaleString()}${rk.need ? ` / ${rk.need.toLocaleString()}` : ""} XP</span></div>
    </div>
    <div class="acct-stats">
      <div class="stat best" ${best ? `data-bestcard="${best.cardId}"` : ""}>${best ? cardHTML(best.cardId, { serial: best.serial, w: "58px" }) : ""}<div><small>Biggest pull</small><b style="color:${best ? RARITY_COLOR[best.rarity] : "inherit"}">${best ? CARDS[best.cardId].name : "None yet"}</b><small>${best ? `${RARITY[best.rarity]} · worth ${valueOf(best.rarity)}` : "Rip a pack to find out"}</small></div></div>
      <div class="stat"><small>Packs opened</small><b>${stats.packsOpened}</b></div>
      <div class="stat"><small>Cards kept</small><b>${myCards.length}</b></div>
      <div class="stat"><small>Cards sold</small><b>${stats.cardsSold}</b></div>
      <div class="stat"><small>Best streak</small><b>${stats.bestStreak} day${stats.bestStreak === 1 ? "" : "s"}</b></div>
    </div>
    <div class="rw-sec">Gift packs</div>
    <div class="rw-card"><div class="rw-body"><b>Have a gift code?</b><small>Claim it here for a free practice pack.</small>
      <div class="code-row"><input id="gift-in" placeholder="Gift code (try KUBARCADE)" maxlength="16" autocomplete="off"/><button class="btn small" data-gift>Claim</button></div></div></div>
    <div class="row"><button class="btn small ghost" data-switch>${be.kind === "chain" ? "Switch account" : "Play with real KUB"}</button></div>`;
}

function showCashOut() {
  if (be.kind === "practice") {
    openSheet(`<h3>Cash out</h3>
      <p class="note">Play money is for practice and can't be cashed out. With real KUB, every card you sell back pays real KUB straight into your own wallet, at once.</p>
      <div class="row"><button class="btn small" data-modes>Play with real KUB</button><button class="btn small ghost" data-close>Close</button></div>`);
    return;
  }
  const isGame = be.label === "Game wallet";
  openSheet(`<h3>Cash out</h3>
    <p class="note">There's nothing to withdraw from us: when you sell a card back, the game's contract pays KUB straight into <b>your</b> wallet in the same transaction. Your balance is ${moneyText(balKub)} (${fmtKub(balKub, 4)} KUB).</p>
    ${isGame ? `<p class="note">To move it to another wallet app (KUB Wallet, MetaMask), import this game wallet there with its backup key, then send it anywhere.</p>` : `<p class="note">It's already in your own wallet app: send or swap it from there.</p>`}
    <div class="row">${isGame ? `<button class="btn small" data-backup2>Show backup key</button>` : ""}<a class="btn small ghost" href="${reader()?.addressUrl(be.address!) ?? "#"}" target="_blank" rel="noopener">View on KUB Scan</a></div>
    <div class="row"><button class="btn small ghost" data-close>Close</button></div>`);
}

async function onAccountClick(e: MouseEvent) {
  const t = e.target as HTMLElement;
  if (t.closest("[data-rename]")) {
    e.preventDefault();
    const n = prompt("Your player name:", playerName())?.trim().slice(0, 20);
    if (n) { localStorage.setItem("ff.name", n); renderAccount(); }
    return;
  }
  if (t.closest("[data-add]")) { sfx("tap", { level: 5 }); showWallet(); return; }
  if (t.closest("[data-cashout]")) { sfx("tap", { level: 5 }); showCashOut(); return; }
  if (t.closest("[data-switch]")) { sfx("tap", { level: 3 }); showModes(); return; }
  const bc = t.closest<HTMLElement>("[data-bestcard]");
  if (bc) { showCard(Number(bc.dataset.bestcard)); return; }
  if (t.closest("[data-gift]")) {
    const code = ($("#gift-in") as HTMLInputElement).value.trim().toUpperCase();
    const st = rstate();
    const tier = GIFT_CODES[code];
    if (tier === undefined) { sfx("error"); toast("That gift code isn't valid.", true); return; }
    if (st.gifts.includes(code)) { sfx("error"); toast("You've already claimed that code.", true); return; }
    st.gifts.push(code); rsave(st);
    await freePack(tier, `Gift code claimed: free ${TIER_INFO[tier].name}!`);
  }
}

// ───────────────────────── wiring ─────────────────────────
function switchTab(name: string) {
  document.querySelectorAll(".tabs button").forEach((b) => b.classList.toggle("on", (b as HTMLElement).dataset.tab === name));
  document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t.id === `tab-${name}`));
  if (name === "book") { newInBook = 0; renderBook(); }
  if (name === "rewards") renderRewards();
  if (name === "account") renderAccount();
  sfx("tap", { level: 2 });
}

function wire() {
  document.addEventListener("pointerdown", () => unlockAudio(), { once: false, capture: true });
  $("#mute").onclick = () => { setMuted(!isMuted()); $("#mute").innerHTML = isMuted() ? ICON.mute : ICON.sound; };
  $("#mute").innerHTML = isMuted() ? ICON.mute : ICON.sound;
  document.querySelectorAll<HTMLElement>("[data-ic]").forEach((el) => (el.innerHTML = ICON[el.dataset.ic as IconName] ?? ""));
  $("#mode").onclick = () => { sfx("tap", { level: 3 }); showModes(); };
  $("#bal").onclick = () => { sfx("tap", { level: 5 }); showWallet(); };
  document.querySelectorAll<HTMLElement>(".tabs button").forEach((b) => (b.onclick = () => switchTab(b.dataset.tab!)));
  $("#cur-toggle").onclick = (e) => {
    const b = (e.target as HTMLElement).closest("button");
    if (!b) return;
    currency = b.dataset.cur as Currency;
    document.querySelectorAll("#cur-toggle button").forEach((x) => x.classList.toggle("on", x === b));
    sfx("tap", { level: 7 });
    renderShop(); renderBalance();
  };
  $("#packs").onclick = (e) => {
    const t = e.target as HTMLElement;
    const rip = t.closest<HTMLElement>("[data-tier]");
    if (rip) { unlockAudio(); ripPack(Number(rip.dataset.tier)); return; }
    const vals = t.closest<HTMLElement>("[data-values]");
    if (vals) { e.preventDefault(); sfx("tap", { level: 3 }); showOdds(Number(vals.dataset.values)); return; }
    const odds = t.closest<HTMLElement>("[data-odds]");
    if (odds) { sfx("tap", { level: 3 }); showOdds(Number(odds.dataset.odds)); return; }
    const tile = t.closest<HTMLElement>(".pack-tile");
    if (tile) { sfx("shake"); tile.querySelector(".pack-art")?.animate([{ transform: "rotate(0)" }, { transform: "rotate(-8deg)" }, { transform: "rotate(8deg)" }, { transform: "rotate(0)" }], { duration: 300 }); }
  };
  $("#tab-show").onclick = (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>("[data-show]");
    if (c) showShowcase(Number(c.dataset.show));
  };
  $("#shop-note").onclick = (e) => {
    if (!(e.target as HTMLElement).closest("[data-fiat]")) return;
    e.preventDefault();
    setFiat(fiat === "THB" ? "USD" : "THB");
    sfx("tap", { level: 6 });
    renderShop(); renderBalance(); renderShowroom();
  };
  $("#book").onclick = (e) => {
    const c = (e.target as HTMLElement).closest<HTMLElement>("[data-book]");
    if (c) showCard(Number(c.dataset.book));
  };
  $("#tab-rewards").onclick = onRewardsClick;
  $("#tab-account").onclick = onAccountClick;
  $(".sheet-bg").onclick = closeSheet;
  $("#sheet").onclick = async (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-goshop]")) switchTab("shop");
    const gp = t.closest<HTMLElement>("[data-gopack]");
    if (gp) { closeSheet(); sfx("tap", { level: 6 }); goPack(Number(gp.dataset.gopack)); return; }
    const rp = t.closest<HTMLElement>("[data-rip]");
    if (rp) { closeSheet(); unlockAudio(); ripPack(Number(rp.dataset.rip)); return; }
    if (t.closest("[data-modes]")) { showModes(); return; }
    if (t.closest("[data-backup2]")) { if (confirm("Show the backup key? Anyone who sees it can take the KUB in this wallet.")) prompt("Backup key (keep it private):", gameWalletBackupKey()); return; }
    if (t.closest("[data-close]")) { closeSheet(); return; }
    const m = t.closest<HTMLElement>("[data-mode]");
    if (m) { sfx("tap", { level: 8 }); chooseMode(m.dataset.mode!); return; }
    const cp = t.closest<HTMLElement>("[data-copy]");
    if (cp) { navigator.clipboard?.writeText(cp.dataset.copy!).then(() => toast("Address copied")); return; }
    const so = t.closest<HTMLElement>("[data-sell-one]");
    if (so) { const r = so.getBoundingClientRect(); so.setAttribute("disabled", ""); await sellCards([Number(so.dataset.sellOne)], { x: r.left + r.width / 2, y: r.top }); closeSheet(); return; }
    if (t.closest("[data-faucet]")) { await localFaucet(be.address!); refreshBalance(true); sample("coins"); toast("Test KUB added"); showWallet(); return; }
    if (t.closest("[data-backup]")) { e.preventDefault(); if (confirm("Show the backup key? Anyone who sees it can take the KUB in this wallet.")) prompt("Backup key (keep it private):", gameWalletBackupKey()); }
  };
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && be.kind === "chain") refreshBalance(); });
}

function splash() {
  $("#logo").innerHTML = LOGO_SVG;
  $("#splash-logo").innerHTML = LOGO_SVG;
  $("#splash-cards").innerHTML = cardHTML(12, { serial: 7 }) + cardHTML(14, { serial: 1 }) + cardHTML(9, { serial: 42 });
  const go = (thenModes: boolean) => {
    unlockAudio();
    preloadFiles();
    sfx("whoosh");
    buzz(10);
    const r = $("#play").getBoundingClientRect();
    burst(r.left + r.width / 2, r.top + r.height / 2, { n: 40, kind: "star", size: 5, speed: 9 });
    $("#splash").classList.add("out");
    setTimeout(() => $("#splash").remove(), 400);
    if (thenModes) setTimeout(showModes, 250);
  };
  $("#play").onclick = () => go(false);
  $("#play-kub").onclick = () => go(true);
  if (!chainDeployed) $("#play-kub").classList.add("hidden");
}

async function main() {
  initJuice();
  splash();
  wire();
  noZoom();
  renderFeed();
  // always open in Practice (a demo first); the game wallet is kept and is one tap away under the mode button
  setBackend(practice);
  pollFeed();
  initRewards();
  setInterval(() => { rewardBadge(); if ($("#tab-rewards").classList.contains("active")) renderRewards(); }, 30_000);
  const rates = () => loadRates().then((ok) => { if (ok) { renderShop(); renderBalance(); renderShowroom(); } });
  rates();
  setInterval(rates, 10 * 60_000);
}
main();
