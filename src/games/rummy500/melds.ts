import { Card, Suit, rankOf, suitOf } from '../../core/cards';

/** Rummy melds: sets (3–4 of a rank) and runs (3+ in a suit in order; the ace is high or low, never both). */

export interface MeldShape {
  kind: 'set' | 'run';
  cards: Card[];   // runs sorted low to high
  lowAce: boolean; // the run uses the ace as 1 (A-2-3…)
}

/** Points for a card: 2–9 are 5, tens and pictures 10, an ace 15, or 1 when it's low in a run (A-2-3). */
export function cardPoints(c: Card, lowAce = false): number {
  const r = rankOf(c);
  if (r === 14) return lowAce ? 1 : 15;
  return r >= 10 ? 10 : 5;
}

export const handPoints = (hand: Card[]) => hand.reduce((n, c) => n + cardPoints(c), 0);

/** The meld these cards make on their own, or null. */
export function meldShape(cards: Card[]): MeldShape | null {
  if (cards.length < 3 || new Set(cards).size !== cards.length) return null;
  const r0 = rankOf(cards[0]);
  // Sets: 3 or more of a rank (with two decks a set can hold more than 4).
  if (cards.every(c => rankOf(c) === r0)) return { kind: 'set', cards: cards.slice(), lowAce: false };
  const su = suitOf(cards[0]);
  if (!cards.every(c => suitOf(c) === su)) return null;
  for (const low of [false, true]) {
    const v = (c: Card) => (low && rankOf(c) === 14 ? 1 : rankOf(c));
    const sorted = cards.slice().sort((a, b) => v(a) - v(b));
    if (sorted.every((c, i) => i === 0 || v(c) === v(sorted[i - 1]) + 1)) return { kind: 'run', cards: sorted, lowAce: low && sorted.some(c => rankOf(c) === 14) };
  }
  return null;
}

/** The meld after laying off `cards` on `meld`, or null when they don't fit. */
export function layOff(meld: { kind: 'set' | 'run'; cards: Card[] }, cards: Card[]): MeldShape | null {
  if (!cards.length) return null;
  const shape = meldShape([...meld.cards, ...cards]);
  return shape && shape.kind === meld.kind ? shape : null;
}

/** One way to put `card` down from `pool` (which includes it): a new meld, or a lay-off on a meld on the table. */
export type Use = { type: 'meld'; cards: Card[] } | { type: 'layoff'; meld: number; cards: Card[] };

/**
 * Find a use for `card`: lay it off (alone, or with the cards that bridge the gap), or meld it in a
 * set or run from the pool. Null when it can't be put down.
 */
export function useFor(card: Card, pool: Card[], melds: { id: number; kind: 'set' | 'run'; cards: Card[] }[]): Use | null {
  const others = pool.filter(c => c !== card);
  for (const m of melds) {
    if (layOff(m, [card])) return { type: 'layoff', meld: m.id, cards: [card] };
  }
  // A run extended through cards from the pool, e.g. 8♥ and 9♥ onto 5-6-7♥.
  for (const m of melds) {
    if (m.kind !== 'run' || suitOf(m.cards[0]) !== suitOf(card)) continue;
    const chain = runChain(card, [...others.filter(c => suitOf(c) === suitOf(card)), ...m.cards]);
    if (chain && m.cards.some(c => chain.includes(c))) {
      const add = chain.filter(c => !m.cards.includes(c));
      if (layOff(m, add)) return { type: 'layoff', meld: m.id, cards: add };
    }
  }
  const same = others.filter(c => rankOf(c) === rankOf(card));
  if (same.length >= 2) return { type: 'meld', cards: [card, ...same.slice(0, 2)] };
  const chain = runChain(card, others.filter(c => suitOf(c) === suitOf(card)));
  if (chain && chain.length >= 3) return { type: 'meld', cards: chain };
  return null;
}

/** The longest unbroken run through `card` from `cards` of its suit (ace high or low), or null. */
function runChain(card: Card, cards: Card[]): Card[] | null {
  let best: Card[] | null = null;
  for (const low of [false, true]) {
    const v = (c: Card) => (low && rankOf(c) === 14 ? 1 : rankOf(c));
    const byV = new Map<number, Card>();
    for (const c of [card, ...cards]) byV.set(v(c), c);
    let lo = v(card), hi = v(card);
    while (byV.has(lo - 1)) lo--;
    while (byV.has(hi + 1)) hi++;
    const chain: Card[] = [];
    for (let x = lo; x <= hi; x++) chain.push(byV.get(x)!);
    if (!best || chain.length > best.length) best = chain;
  }
  return best && best.length >= 2 ? best : null;
}

/** Every meld that can be made from the hand, chosen greedily for the most points (sets and runs don't share cards). */
export function findMelds(hand: Card[]): MeldShape[] {
  const tryOrder = (runsFirst: boolean) => {
    let rest = hand.slice();
    const out: MeldShape[] = [];
    const takeRuns = () => {
      for (const su of ['S', 'H', 'D', 'C'] as Suit[]) {
        for (;;) {
          const cards = rest.filter(c => suitOf(c) === su);
          let found: Card[] | null = null;
          for (const c of cards) {
            const ch = runChain(c, cards.filter(x => x !== c));
            if (ch && ch.length >= 3 && (!found || ch.length > found.length)) found = ch;
          }
          if (!found) break;
          out.push(meldShape(found)!);
          rest = rest.filter(c => !found!.includes(c));
        }
      }
    };
    const takeSets = () => {
      for (let r = 2; r <= 14; r++) {
        const same = rest.filter(c => rankOf(c) === r);
        if (same.length >= 3) {
          out.push(meldShape(same)!);
          rest = rest.filter(c => rankOf(c) !== r);
        }
      }
    };
    if (runsFirst) { takeRuns(); takeSets(); } else { takeSets(); takeRuns(); }
    return out;
  };
  const pts = (ms: MeldShape[]) => ms.reduce((n, m) => n + m.cards.reduce((k, c) => k + cardPoints(c, m.lowAce), 0), 0);
  const a = tryOrder(true);
  const b = tryOrder(false);
  return pts(b) > pts(a) ? b : a;
}
