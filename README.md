# Foil Frenzy

**Rip a pack. Chase the Mythic. Every card is drawn fairly and owned on KUB Chain.**

Foil Frenzy is a phone-first card-pack game. Buy a pack, tap to charge it while the fair draw runs, tear it open and flip your cards one by one. Then keep each card or sell it straight back to the game at once. Collect the whole first set, **Bangkok Bites**: 15 street-food spirits from a Bangkok night market, from the Common Chili Imp up to the Mythic Golden Mango Dragon.

- **Play:** https://foil-frenzy.pages.dev (opens straight into the game, on phones too)
- **Network:** KUB Mainnet (chain 96)
- **Genre:** collectible card / pack opening

## How to play

1. **Tap to play.** Practice packs start at once with free coins: no wallet, same odds, the same rip.
2. **Pick a pack:**

   | Pack | Cards | What's special |
   |---|---|---|
   | Street | 3 | Quick hits |
   | Night Market | 5 | Better odds |
   | Golden | 5 | The last card is Epic or better |

3. **Charge it.** Tap the pack while your cards are drawn on chain (a few seconds). The pack glows in the colour of the best card inside.
4. **Rip it.** Tear the pack open, then flip each card. The best card is always last. Rarer cards hit harder, with light, sound and a phone buzz.
5. **Keep or sell.** Every card shows its sell-back value. Sell any card back to the game in one tap, or keep it for the set.
6. **Level up.** XP for every card (10 / 25 / 60 / 150 / 500 by rarity), a daily streak, and the collection book with set progress.
7. **Play for real:** tap **Practice ▾**, then pick one of:
   - **Game wallet:** a wallet kept in your browser. Top it up once with a little KUB, then every rip is one tap with no pop-ups.
   - **Connect a wallet:** MetaMask, OKX, Rabby, or KUB Wallet's in-app browser.

   Packs can be paid in **KUB or USDT**.

## What is on chain, and why

Everything that decides what a player gets, or what they own, is on chain. Only the animation is in the browser.

| On chain (`FoilPacks` contract) | Why |
|---|---|
| **Buying a pack** (KUB, or USDT on KUB) | The payment and the pack record are public and can't be faked. |
| **The fair draw:** randomness from Durian Entropy V21, sealed at purchase and revealed in a later block | Neither the player nor the game can pick the cards, and anyone can check the draw. A per-block cap limits the value at stake in any one reveal. |
| **Cards as ERC-721 tokens** ("Foil Frenzy Cards", FOIL), each with a card id, a rarity and a serial number (#1, #2, …) | Players truly own their pulls. Low serials are provably early. |
| **Odds, prices and sell-back values** | The odds screen in the game reads them live from the contract, so what the game shows is what the contract does. |
| **Instant sell-back** from a treasury held by the contract | Selling a card pays out in the same transaction, with no middleman. |
| **XP, daily streak, best pull** (`playerStats`) | Progress belongs to the wallet, not to one browser. |
| **Live feed of big pulls** (`recentPulls`, `BigPull` event) | The "who just pulled a Legendary" ticker is real and public. |

The front end reads the chain gently: it batches reads with Multicall3, polls the feed no faster than every 15 seconds, falls back to the second public RPC, and backs off when the RPC is busy. Transactions use the legacy (type 0) format with the chain's gas price, as KUB Mainnet needs.

## Project layout

- `contracts/`: Solidity 0.8.24 (istanbul EVM, OpenZeppelin 5.0.2), Hardhat 2. It contains:
  - the `FoilPacks` contract and its tests;
  - the mainnet-fork tests against the real Durian contract;
  - a local dev chain (`npm run local`);
  - the deploy script;
  - the chain library `contracts/lib/foil-chain.js` (ethers v6), which the game imports.
- `web/`: the game, a static site (Vite, TypeScript, no framework, ethers v6). The main parts:
  - `src/main.ts`: the screens and the rip.
  - `src/backend.ts`: practice and chain modes with the same shape.
  - `src/wallet.ts`: the game wallet and browser wallets.
  - `src/fx/`: sound and visual effects.
  - `src/art/`: the card, pack and logo art, as inline SVG.

## Run it locally

```sh
cd contracts && npm install && npm run local     # local KUB Mainnet copy at http://127.0.0.1:8545
cd web && npm install && npm run dev             # open http://127.0.0.1:5173/?net=local
```

`?net=local` points the game at the local chain. In the game wallet sheet, "Get test KUB" funds the wallet. Without `?net=local` the game uses KUB Mainnet.

## Built with AI

The game was built in one hackathon day by a small team of AI agents (Claude Code, running Claude Opus) with a human owner directing and approving:

| Agent | What it built |
|---|---|
| **Smart Contract Engineer** | Designed and wrote `FoilPacks`: packs, the Durian Entropy integration, the ERC-721 cards, KUB and USDT payments, sell-back, on-chain XP and streaks. It also wrote the tests, the mainnet-fork checks, the deploy script and the chain library. |
| **Web Game Engineer** | Wrote the game in `web/`: the screens, the rip and reveal sequence, haptics, the particle effects, the three ways to play (practice, game wallet, browser wallet) and the phone-first layout. It also tested the game in a phone-size browser and handles hosting and this README. |
| **Art helper** | Drew all 15 creatures, the 3 pack wrappers, the logo and the card back as original hand-written SVG. It checked them on a contact sheet and redrew what looked off. |
| **Sound helper** | Wrote the synthesised sound effects (WebAudio), and generated the announcer voice lines and the rip, reveal and coin sounds with **ElevenLabs** (text-to-speech and sound generation). |
| **Creative Manager** | Made the cover, the screenshots, the demo video and the pitch deck. |

The owner set the direction ("a dopamine hit every other second, like an iPhone game") and approved every public step and every spend.

