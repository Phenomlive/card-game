import { Card, rankOf, suitOf } from '../../core/cards';

/** Poker hand ranking. A score is a number: higher beats lower, equal ties. */

export const CATEGORY = ['High card', 'Pair', 'Two pair', 'Three of a kind', 'Straight', 'Flush', 'Full house', 'Four of a kind', 'Straight flush'];

const B = 15; // ranks are 2..14, so base 15 keeps tie-breakers in order

/** Score of exactly five cards. */
export function score5(cards: Card[]): number {
  const ranks = cards.map(rankOf).sort((a, b) => b - a);
  const flush = cards.every(c => suitOf(c) === suitOf(cards[0]));
  const uniq = [...new Set(ranks)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (ranks[0] - ranks[4] === 4) straightHigh = ranks[0];
    else if (ranks[0] === 14 && ranks[1] === 5) straightHigh = 5; // A-2-3-4-5, the wheel
  }
  // Group by count, then by rank: e.g. full house = [3 of X, 2 of Y].
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const order = groups.map(g => g[0]);
  let cat: number;
  let kick: number[];
  if (straightHigh && flush) [cat, kick] = [8, [straightHigh]];
  else if (groups[0][1] === 4) [cat, kick] = [7, order];
  else if (groups[0][1] === 3 && groups[1][1] === 2) [cat, kick] = [6, order];
  else if (flush) [cat, kick] = [5, ranks];
  else if (straightHigh) [cat, kick] = [4, [straightHigh]];
  else if (groups[0][1] === 3) [cat, kick] = [3, order];
  else if (groups[0][1] === 2 && groups[1][1] === 2) [cat, kick] = [2, order];
  else if (groups[0][1] === 2) [cat, kick] = [1, order];
  else [cat, kick] = [0, ranks];
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * B + (kick[i] ?? 0);
  return v;
}

/** Best five of five to seven cards: its score and the five cards. */
export function best(cards: Card[]): { score: number; cards: Card[] } {
  if (cards.length <= 5) return { score: score5(cards), cards };
  let top = { score: -1, cards: [] as Card[] };
  const pick: Card[] = [];
  const walk = (from: number) => {
    if (pick.length === 5) {
      const s = score5(pick);
      if (s > top.score) top = { score: s, cards: pick.slice() };
      return;
    }
    for (let i = from; i <= cards.length - (5 - pick.length); i++) {
      pick.push(cards[i]);
      walk(i + 1);
      pick.pop();
    }
  };
  walk(0);
  return top;
}

// Scratch space for scoreHand, reused between calls (it runs many thousands of times per bot decision).
const COUNT = new Int8Array(15);
const SUIT_MASK = new Int32Array(4);
const SUIT_COUNT = new Int8Array(4);
const SUIT_INDEX: Record<string, number> = { S: 0, H: 1, D: 2, C: 3 };

/** The highest card of a five-in-a-row in a mask of ranks (bit r = rank r present), the ace also low; 0 if none. */
function straightTop(mask: number): number {
  if (mask & (1 << 14)) mask |= 1 << 1;
  for (let hi = 14; hi >= 5; hi--) if (((mask >> (hi - 4)) & 0x1f) === 0x1f) return hi;
  return 0;
}

/**
 * The score of the best five cards among five to seven, in one pass (no combinations, no
 * allocation): the same number as best(cards).score. Used by the bots' simulations and the showdown.
 */
export function scoreHand(cards: Card[]): number {
  COUNT.fill(0);
  SUIT_MASK.fill(0);
  SUIT_COUNT.fill(0);
  let all = 0;
  for (const c of cards) {
    const r = rankOf(c);
    const su = SUIT_INDEX[suitOf(c)];
    COUNT[r]++;
    SUIT_MASK[su] |= 1 << r;
    SUIT_COUNT[su]++;
    all |= 1 << r;
  }
  const pack = (cat: number, k: number[]) => {
    let v = cat;
    for (let i = 0; i < 5; i++) v = v * B + (k[i] ?? 0);
    return v;
  };
  const top = (mask: number, n: number, skip: number[] = []) => {
    const out: number[] = [];
    for (let r = 14; r >= 2 && out.length < n; r--) if (mask & (1 << r) && !skip.includes(r)) out.push(r);
    return out;
  };
  let flush = -1;
  for (let su = 0; su < 4; su++) if (SUIT_COUNT[su] >= 5) flush = su;
  if (flush >= 0) {
    const sf = straightTop(SUIT_MASK[flush]);
    if (sf) return pack(8, [sf]);
  }
  let quad = 0, trip = 0, trip2 = 0, pair = 0, pair2 = 0;
  for (let r = 14; r >= 2; r--) {
    const n = COUNT[r];
    if (n === 4 && !quad) quad = r;
    else if (n === 3) {
      if (!trip) trip = r;
      else if (!trip2) trip2 = r;
    } else if (n === 2) {
      if (!pair) pair = r;
      else if (!pair2) pair2 = r;
    }
  }
  if (quad) return pack(7, [quad, ...top(all, 1, [quad])]);
  if (trip && (pair || trip2)) return pack(6, [trip, Math.max(pair, trip2)]);
  if (flush >= 0) return pack(5, top(SUIT_MASK[flush], 5));
  const st = straightTop(all);
  if (st) return pack(4, [st]);
  if (trip) return pack(3, [trip, ...top(all, 2, [trip])]);
  if (pair && pair2) return pack(2, [pair, pair2, ...top(all, 1, [pair, pair2])]);
  if (pair) return pack(1, [pair, ...top(all, 3, [pair])]);
  return pack(0, top(all, 5));
}

/** The category of a score: 0 high card … 8 straight flush (see CATEGORY). */
export const categoryOf = (score: number) => Math.floor(score / B ** 5);

const RANK_NAME: Record<number, [string, string]> = {
  2: ['Two', 'Twos'], 3: ['Three', 'Threes'], 4: ['Four', 'Fours'], 5: ['Five', 'Fives'], 6: ['Six', 'Sixes'], 7: ['Seven', 'Sevens'],
  8: ['Eight', 'Eights'], 9: ['Nine', 'Nines'], 10: ['Ten', 'Tens'], 11: ['Jack', 'Jacks'], 12: ['Queen', 'Queens'], 13: ['King', 'Kings'], 14: ['Ace', 'Aces'],
};

/** A readable name for a score, e.g. "Two pair, Kings and Sevens" or "Flush, Ace high". */
export function handName(score: number): string {
  const d: number[] = [];
  let v = score;
  for (let i = 0; i < 5; i++) {
    d.unshift(v % B);
    v = Math.floor(v / B);
  }
  const cat = v;
  const one = (r: number) => RANK_NAME[r]?.[0] ?? String(r);
  const many = (r: number) => RANK_NAME[r]?.[1] ?? String(r);
  switch (cat) {
    case 8: return d[0] === 14 ? 'Royal flush' : `Straight flush, ${one(d[0])} high`;
    case 7: return `Four ${many(d[0])}`;
    case 6: return `Full house, ${many(d[0])} over ${many(d[1])}`;
    case 5: return `Flush, ${one(d[0])} high`;
    case 4: return `Straight, ${one(d[0])} high`;
    case 3: return `Three ${many(d[0])}`;
    case 2: return `Two pair, ${many(d[0])} and ${many(d[1])}`;
    case 1: return `Pair of ${many(d[0])}`;
    default: return `${one(d[0])} high`;
  }
}
