// Cards are compact strings: suit letter + numeric rank, e.g. "S14" = Ace of spades.
// Ranks: 2..10, 11=J, 12=Q, 13=K, 14=A.
export type Suit = 'S' | 'H' | 'D' | 'C';
export type Card = string;

export const SUITS: Suit[] = ['S', 'H', 'D', 'C'];
export const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
export const SUIT_NAME: Record<Suit, string> = { S: 'Spades', H: 'Hearts', D: 'Diamonds', C: 'Clubs' };

export const suitOf = (c: Card): Suit => c[0] as Suit;
export const rankOf = (c: Card): number => parseInt(c.slice(1), 10);
export const makeCard = (s: Suit, r: number): Card => s + r;

export function rankLabel(r: number): string {
  return r === 11 ? 'J' : r === 12 ? 'Q' : r === 13 ? 'K' : r === 14 ? 'A' : String(r);
}
export const cardLabel = (c: Card): string => rankLabel(rankOf(c)) + SUIT_SYMBOL[suitOf(c)];
export const isRed = (c: Card): boolean => suitOf(c) === 'H' || suitOf(c) === 'D';

export function makeDeck(ranks: number[]): Card[] {
  const deck: Card[] = [];
  for (const s of SUITS) for (const r of ranks) deck.push(makeCard(s, r));
  return deck;
}
export const FULL_RANKS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14];

/** Deterministic PRNG (mulberry32). Returns floats in [0,1). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Cryptographically random 32-bit seed (falls back to Math.random). */
export function randomSeed(): number {
  const c = (globalThis as any).crypto;
  if (c?.getRandomValues) {
    const a = new Uint32Array(1);
    c.getRandomValues(a);
    return a[0];
  }
  return Math.floor(Math.random() * 2 ** 32);
}

/** Mix a base seed with a counter so every deal is different but reproducible. */
export const deriveSeed = (seed: number, n: number): number =>
  (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) + Math.imul(n + 1, 0xc2b2ae35)) >>> 0;

export function shuffle<T>(arr: T[], rand: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Sort a hand by suit (alternating colours) then by the given rank strength, high first. */
export function sortHand(hand: Card[], strength: (c: Card) => number, suitOrder: Suit[] = ['S', 'H', 'C', 'D']): Card[] {
  return hand.slice().sort((a, b) => {
    const sa = suitOrder.indexOf(suitOf(a));
    const sb = suitOrder.indexOf(suitOf(b));
    if (sa !== sb) return sa - sb;
    return strength(b) - strength(a);
  });
}
