import { Card, rankOf, suitOf } from '../../core/cards';
import { Action } from '../../core/types';
import { wouldWin } from '../../core/trick';
import type { HeartsView } from './engine';

const strength = (c: Card) => rankOf(c);

function danger(c: Card, hand: Card[]): number {
  const s = suitOf(c);
  const r = rankOf(c);
  if (c === 'S12') return 100;
  if (s === 'S' && r > 12) return hand.includes('S12') ? 20 : 90 + r; // A/K of spades are dangerous without the Q
  if (s === 'H') return 40 + r;
  return r;
}

export function heartsBot(v: HeartsView, rand: () => number): Action {
  if (v.prompt?.select) {
    const pick = v.hand.slice().sort((a, b) => danger(b, v.hand) - danger(a, v.hand)).slice(0, 3);
    return { type: 'pass', cards: pick };
  }
  const legal = v.legal;
  if (legal.length === 1) return { type: 'play', card: legal[0] };
  const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);
  const trick = v.trick;

  // Leading: play the lowest card, avoiding hearts and dangerous spades.
  if (trick.length === 0) {
    const safe = legal.filter(c => suitOf(c) !== 'H' && !(suitOf(c) === 'S' && rankOf(c) >= 12));
    const pool = safe.length ? safe : legal;
    return { type: 'play', card: pool.slice().sort(byRank)[0] };
  }

  const led = suitOf(trick[0].card);
  const following = suitOf(legal[0]) === led;
  if (following) {
    const losers = legal.filter(c => !wouldWin(trick, c, null, strength));
    if (losers.length) return { type: 'play', card: losers.sort(byRank)[losers.length - 1] };
    // Must win: if last to play, win with the highest card (but not the Q of spades); otherwise lowest.
    const sorted = legal.slice().sort(byRank);
    const noQueen = sorted.filter(c => c !== 'S12');
    if (trick.length === 3) return { type: 'play', card: (noQueen.length ? noQueen : sorted)[(noQueen.length ? noQueen : sorted).length - 1] };
    return { type: 'play', card: sorted[0] };
  }
  // Void: dump the most dangerous card.
  const sorted = legal.slice().sort((a, b) => danger(b, v.hand) - danger(a, v.hand));
  return { type: 'play', card: sorted[0] };
}
