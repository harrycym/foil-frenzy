// Starting game numbers (interface v1.1 section 6). The owner can change them on chain; the game reads them from chain.
const { parseEther } = require("ethers");

// card id -> rarity (0 Common, 1 Rare, 2 Epic, 3 Legendary, 4 Mythic): ids 0-4 C, 5-8 R, 9-11 E, 12-13 L, 14 M
const CATALOGUE = [0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 3, 3, 4];

const usdt = (x) => BigInt(Math.round(x * 1e6));

const VALUES_KUB = ["0.012", "0.048", "0.18", "0.9", "4.4"].map((v) => parseEther(v));
const VALUES_USDT = [0.006, 0.024, 0.09, 0.45, 2.2].map(usdt);

// cbGas = callback gas for minting the pack's cards. Measured 15 Dec (worst case, fresh player): 3 cards ~440k, 5 cards ~562k; set with >= 1.3x headroom.
const TIERS = [
  { name: "Street Pack", priceKub: parseEther("0.2"), priceUsdt: usdt(0.1), cards: 3, guaranteedRarity: 0, cbGas: 600000, active: true, oddsBps: [7000, 2200, 650, 130, 20] },
  { name: "Night Market Pack", priceKub: parseEther("0.6"), priceUsdt: usdt(0.3), cards: 5, guaranteedRarity: 0, cbGas: 750000, active: true, oddsBps: [5500, 3000, 1100, 340, 60] },
  { name: "Golden Pack", priceKub: parseEther("1.2"), priceUsdt: usdt(0.6), cards: 5, guaranteedRarity: 2, cbGas: 750000, active: true, oddsBps: [5500, 3000, 1100, 340, 60] },
];

const tierArg = (t) => ({ priceKub: t.priceKub, priceUsdt: t.priceUsdt, cards: t.cards, guaranteedRarity: t.guaranteedRarity, cbGas: t.cbGas, active: t.active, oddsBps: t.oddsBps });

async function configure(foil, ov = {}) {
  await (await foil.setCatalogue(CATALOGUE, ov)).wait();
  await (await foil.setValues(VALUES_KUB, VALUES_USDT, ov)).wait();
  for (let i = 0; i < TIERS.length; i++) await (await foil.setTier(i, tierArg(TIERS[i]), ov)).wait();
}

module.exports = { CATALOGUE, VALUES_KUB, VALUES_USDT, TIERS, tierArg, configure };
