// Set 1 "Bangkok Bites": names and flavour by card id. Rarity, odds and values come from the contract.

export interface CardDef { id: number; name: string; rarity: number; flavour: string }

export const CARDS: CardDef[] = [
  { id: 0, name: "Sticky Rice Sprite", rarity: 0, flavour: "Sticks to you. Forever." },
  { id: 1, name: "Chili Imp", rarity: 0, flavour: "Small. Red. Regrettable." },
  { id: 2, name: "Lime Wisp", rarity: 0, flavour: "A squeeze of sour luck." },
  { id: 3, name: "Peanut Pup", rarity: 0, flavour: "Crunchy and loyal." },
  { id: 4, name: "Basil Beetle", rarity: 0, flavour: "Smells like victory." },
  { id: 5, name: "Satay Salamander", rarity: 1, flavour: "Grilled to perfection, still grumpy." },
  { id: 6, name: "Coconut Crab", rarity: 1, flavour: "Cracks shells and pack odds." },
  { id: 7, name: "Pad Thai Phoenix", rarity: 1, flavour: "Rises from the wok." },
  { id: 8, name: "Mango Moth", rarity: 1, flavour: "Drawn to sweet things." },
  { id: 9, name: "Tom Yum Kraken", rarity: 2, flavour: "Eight arms, all spicy." },
  { id: 10, name: "Thai Tea Golem", rarity: 2, flavour: "Orange, iced, unstoppable." },
  { id: 11, name: "Som Tam Serpent", rarity: 2, flavour: "Pounded, never beaten." },
  { id: 12, name: "Durian Knight", rarity: 3, flavour: "Feared by noses everywhere." },
  { id: 13, name: "Roti Tiger", rarity: 3, flavour: "Flips once. Strikes twice." },
  { id: 14, name: "Golden Mango Dragon", rarity: 4, flavour: "One in a thousand rips." },
];

export const RARITY = ["Common", "Rare", "Epic", "Legendary", "Mythic"] as const;
export const RARITY_COLOR = ["#E8EAF0", "#3FD8FF", "#A86BFF", "#FFC53D", "#FF3D8B"];
export const XP_BY_RARITY = [10, 25, 60, 150, 500];

export const TIER_INFO = [
  { name: "Street Pack", blurb: "3 cards · quick hits", color: "#FF3D8B" },
  { name: "Night Market Pack", blurb: "5 cards · better odds", color: "#A86BFF" },
  { name: "Golden Pack", blurb: "5 cards · last card Epic or better", color: "#FFC53D" },
];

/** Level from XP: L2 at 50, L3 at 200, L4 at 450, L5 at 800 ... (fast early levels). */
export function levelOf(xp: number) {
  const level = Math.floor(Math.sqrt(xp / 50)) + 1;
  const cur = 50 * (level - 1) ** 2;
  const next = 50 * level ** 2;
  return { level, into: xp - cur, need: next - cur, frac: (xp - cur) / (next - cur) };
}
