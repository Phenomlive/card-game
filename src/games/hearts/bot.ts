import { Card, FULL_RANKS, makeDeck, rankOf, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { outstanding } from '../../core/bots';
import { wouldWin } from '../../core/trick';
import type { HeartsView } from './engine';

const strength = (c: Card) => rankOf(c);

/** How keen we are to get rid of a card. `queenGone`: hard bots know when the Q♠ has been played. */
function danger(c: Card, hand: Card[], queenGone = false): number {
  const s = suitOf(c);
  const r = rankOf(c);
  if (c === 'S12') return 100;
  if (s === 'S' && r > 12) return hand.includes('S12') || queenGone ? 20 : 90 + r; // A/K of spades are dangerous while the Q is out
  if (s === 'H') return 40 + r;
  return r;
}

const DECK = makeDeck(FULL_RANKS);

export function heartsBot(v: HeartsView, rand: () => number, level: BotLevel = 'normal'): Action {
  if (v.prompt?.select) {
    const ranked = v.hand.slice().sort((a, b) => danger(b, v.hand) - danger(a, v.hand));
    let pick = ranked.slice(0, 3);
    const isSpade = (c: Card) => suitOf(c) === 'S' && c !== 'S12';
    if (v.queenPassWithSpade && pick.includes('S12') && !pick.some(isSpade)) {
      const spades = ranked.filter(isSpade); // most dangerous first (A♠, K♠ ...)
      if (spades.length) {
        // Queen, the most dangerous other spade, and the most dangerous card left.
        const third = ranked.find(c => c !== 'S12' && c !== spades[0])!;
        pick = ['S12', spades[0], third];
      } else {
        // No other spade: the queen has to stay.
        pick = ranked.filter(c => c !== 'S12').slice(0, 3);
      }
    }
    return { type: 'pass', cards: pick };
  }
  const legal = v.legal;
  if (legal.length === 1) return { type: 'play', card: legal[0] };
  const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);
  const trick = v.trick;
  const played = v.played ?? [];
  const hard = level === 'hard';
  const queenGone = hard && played.includes('S12');

  if (hard && trick.length === 0) {
    // Smoke out the Q♠: lead spades below the queen while it is still out and we hold neither A♠ nor K♠.
    const queenOut = !played.includes('S12') && !v.hand.includes('S12');
    const lowSpades = legal.filter(c => suitOf(c) === 'S' && rankOf(c) < 12).sort(byRank);
    if (queenOut && lowSpades.length && !v.hand.includes('S13') && !v.hand.includes('S14')) {
      return { type: 'play', card: lowSpades[lowSpades.length - 1] };
    }
    // Otherwise lead low in the plain suit others hold most of, so they are less likely to dump points.
    const plain = legal.filter(c => suitOf(c) !== 'H' && !(suitOf(c) === 'S' && rankOf(c) >= 12 && !queenGone));
    if (plain.length) {
      const out = (c: Card) => outstanding(suitOf(c), v.hand, played, DECK);
      const pick = plain.slice().sort((a, b) => out(b) - out(a) || byRank(a, b))[0];
      if (out(pick) > 0) return { type: 'play', card: pick };
    }
  }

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
  const sorted = legal.slice().sort((a, b) => danger(b, v.hand, queenGone) - danger(a, v.hand, queenGone));
  return { type: 'play', card: sorted[0] };
}
