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

/**
 * A game's source of shuffles. Real games use a 128-bit random key (four 32-bit words from
 * crypto.getRandomValues): far too many possibilities to work out from the cards a player sees.
 * A plain number is a test seed: small, but every test deal stays the same.
 */
export type Seed = number | number[];

/** Four random 32-bit words: the key for a real game. */
export function randomKey(): number[] {
  const c = (globalThis as any).crypto;
  const a = new Uint32Array(4);
  if (c?.getRandomValues) c.getRandomValues(a);
  else for (let i = 0; i < 4; i++) a[i] = Math.floor(Math.random() * 2 ** 32);
  return Array.from(a);
}

const fmix32 = (h: number) => {
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
};

/** sfc32: a fast generator with 128 bits of state. */
function sfc32(a: number, b: number, c: number, d: number): () => number {
  return () => {
    a >>>= 0; b >>>= 0; c >>>= 0; d >>>= 0;
    let t = (a + b) | 0;
    a = b ^ (b >>> 9);
    b = (c + (c << 3)) | 0;
    c = (c << 21) | (c >>> 11);
    d = (d + 1) | 0;
    t = (t + d) | 0;
    c = (c + t) | 0;
    return (t >>> 0) / 4294967296;
  };
}

/** The random numbers for deal number `n` of a game. */
export function dealRng(seed: Seed, n: number): () => number {
  if (typeof seed === 'number') return mulberry32(deriveSeed(seed, n));
  const w = [0, 1, 2, 3].map(i => fmix32((seed[i] ?? 0) ^ fmix32(Math.imul(n + 1, 0x9e3779b9) + Math.imul(i + 1, 0x632be5ab))));
  const rand = sfc32(w[0], w[1], w[2], w[3]);
  for (let i = 0; i < 24; i++) rand(); // stir the state before use
  return rand;
}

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
