import { Card, Suit, rankOf, suitOf } from '../../core/cards';

/** Rummy melds: sets (3–4 of a rank) and runs (3+ in a suit in order; the ace is high or low, never both). */

export interface MeldShape {
  kind: 'set' | 'run';
  cards: Card[];   // runs sorted low to high
  lowAce: boolean; // the run uses the ace as 1 (A-2-3…)
}

/**
 * Points for a card: 2–9 their face value (or 5 each with lat), tens and pictures 10, an ace 15,
 * or 1 when it's low in a run (A-2-3).
 */
export function cardPoints(c: Card, lowAce = false, flat = false): number {
  const r = rankOf(c);
  if (r === 14) return lowAce ? 1 : 15;
  if (r >= 10) return 10;
  return flat ? 5 : r;
}

export const handPoints = (hand: Card[], flat = false) => hand.reduce((n, c) => n + cardPoints(c, false, flat), 0);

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
 * The smallest way to put `card` down from `pool` (which includes it): lay it off alone, lay it off
 * with the few cards that bridge the gap to a run, or meld it in a set or a 3-card run. Every use
 * returned contains `card` itself (with two decks its twin, e.g. 'H6b' for 'H6', never stands in).
 * Null when it can't be put down.
 */
export function useFor(card: Card, pool: Card[], melds: { id: number; kind: 'set' | 'run'; cards: Card[] }[]): Use | null {
  const others = pool.filter(c => c !== card);
  const uses: Use[] = [];
  for (const m of melds) if (layOff(m, [card])) uses.push({ type: 'layoff', meld: m.id, cards: [card] });
  if (uses.length) return uses[0];

  const su = suitOf(card);
  const sameSuit = others.filter(c => suitOf(c) === su);
  for (const low of [false, true]) {
    const v = (c: Card) => (low && rankOf(c) === 14 ? 1 : rankOf(c));
    const at = (x: number) => sameSuit.find(c => v(c) === x);
    const vc = v(card);
    // Bridge the gap to a run on the table, e.g. 8♥ (from the hand) and 9♥ onto 5-6-7♥.
    for (const m of melds) {
      if (m.kind !== 'run' || suitOf(m.cards[0]) !== su) continue;
      const vals = m.cards.map(v);
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      if (hi - lo + 1 !== vals.length) continue; // the meld reads differently with the ace this way round
      const gap = vc > hi ? range(hi + 1, vc - 1) : vc < lo ? range(vc + 1, lo - 1) : null;
      if (!gap) continue;
      const fill = gap.map(at);
      if (fill.every(Boolean)) {
        const add = [...(fill as Card[]), card];
        if (layOff(m, add)) uses.push({ type: 'layoff', meld: m.id, cards: add });
      }
    }
    // A new run of exactly three around the card.
    for (const start of [vc - 2, vc - 1, vc]) {
      const cards = [start, start + 1, start + 2].map(x => (x === vc ? card : at(x)));
      if (cards.every(Boolean) && meldShape(cards as Card[])) uses.push({ type: 'meld', cards: cards as Card[] });
    }
  }
  const same = others.filter(c => rankOf(c) === rankOf(card));
  if (same.length >= 2) uses.push({ type: 'meld', cards: [card, same[0], same[1]] });
  if (!uses.length) return null;
  return uses.reduce((a, b) => (b.cards.length < a.cards.length ? b : a));
}

const range = (a: number, b: number) => (a > b ? [] : Array.from({ length: b - a + 1 }, (_, i) => a + i));

/** The longest unbroken run through `card` from `cards` of its suit (ace high or low), or null. */
function runChain(card: Card, cards: Card[]): Card[] | null {
  let best: Card[] | null = null;
  for (const low of [false, true]) {
    const v = (c: Card) => (low && rankOf(c) === 14 ? 1 : rankOf(c));
    const byV = new Map<number, Card>();
    // The card itself goes in last, so a twin from the second deck can't take its place.
    for (const c of [...cards, card]) byV.set(v(c), c);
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
