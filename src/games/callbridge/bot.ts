import { Card, FULL_RANKS, makeDeck, rankOf, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { isMaster, outstanding } from '../../core/bots';
import { wouldWin } from '../../core/trick';
import type { CallBridgeView } from './engine';

const strength = (c: Card) => rankOf(c);
const byRank = (a: Card, b: Card) => rankOf(a) - rankOf(b);

export function estimateTricks(hand: Card[]): number {
  let est = 0;
  const bySuit: Record<string, Card[]> = { S: [], H: [], D: [], C: [] };
  hand.forEach(c => bySuit[suitOf(c)].push(c));
  for (const s of ['H', 'D', 'C']) {
    const cards = bySuit[s];
    const has = (r: number) => cards.some(c => rankOf(c) === r);
    if (has(14)) est += cards.length <= 5 ? 1 : 0.7;
    if (has(13) && cards.length >= 2 && cards.length <= 5) est += has(14) ? 0.8 : 0.5;
    if (cards.length <= 1) est += Math.min(0.5 * Math.max(0, bySuit.S.length - 2), 1);
  }
  const spades = bySuit.S;
  for (const c of spades) {
    const r = rankOf(c);
    if (r === 14) est += 1;
    else if (r === 13) est += spades.length >= 2 ? 0.9 : 0.4;
    else if (r === 12) est += spades.length >= 3 ? 0.7 : 0.2;
  }
  est += Math.max(0, spades.length - 4) * 0.8;
  return est;
}

export function callBridgeBot(v: CallBridgeView, rand: () => number, level: BotLevel = 'normal'): Action {
  if (v.prompt && v.phase === 'call') {
    const min = Number(v.prompt.buttons[0].label);
    const n = Math.max(min, Math.min(13, Math.round(estimateTricks(v.hand) * 1.1)));
    return { type: 'call', n };
  }
  const legal = v.legal;
  if (legal.length === 1) return { type: 'play', card: legal[0] };
  const need = (v.calls[v.seat] ?? 0) - v.tricks[v.seat];
  const trick = v.trick;

  if (level === 'hard') {
    const card = hardPlay(v, need);
    if (card) return { type: 'play', card };
  }

  if (trick.length === 0) {
    if (need > 0) {
      const aces = legal.filter(c => rankOf(c) === 14 && suitOf(c) !== 'S');
      if (aces.length) return { type: 'play', card: aces[0] };
      const nonSpade = legal.filter(c => suitOf(c) !== 'S');
      const pool = nonSpade.length ? nonSpade : legal;
      return { type: 'play', card: pool.slice().sort(byRank)[0] };
    }
    return { type: 'play', card: legal.slice().sort(byRank)[0] };
  }

  const winners = legal.filter(c => wouldWin(trick, c, 'S', strength)).sort((a, b) => {
    // prefer non-trump winners, then lowest
    const ta = suitOf(a) === 'S' ? 1 : 0;
    const tb = suitOf(b) === 'S' ? 1 : 0;
    return ta - tb || byRank(a, b);
  });
  const losers = legal.filter(c => !winners.includes(c));
  if (need > 0 && winners.length) {
    // Last to play: win as cheaply as possible. Otherwise win with the strongest plain card,
    // or the lowest spade that wins.
    if (trick.length === 3) return { type: 'play', card: winners[0] };
    const plain = winners.filter(c => suitOf(c) !== 'S');
    return { type: 'play', card: plain.length ? plain[plain.length - 1] : winners[0] };
  }
  if (losers.length) {
    // Already made it (or can't win): dump the highest losing card, keeping spades.
    const sorted = losers.slice().sort((a, b) => (suitOf(a) === 'S' ? 1 : 0) - (suitOf(b) === 'S' ? 1 : 0) || byRank(b, a));
    return { type: 'play', card: need > 0 ? losers.slice().sort(byRank)[0] : sorted[0] };
  }
  return { type: 'play', card: legal.slice().sort(byRank)[0] };
}

/**
 * Hard bots remember every card played. They cash "master" cards (nothing left out can beat them
 * in their suit) while they still need tricks, avoid suits an opponent is known to be out of, and
 * lead spades once nobody else holds any. Returns null to fall back to the normal play.
 */
function hardPlay(v: CallBridgeView, need: number): Card | null {
  const played = v.played ?? [];
  const legal = v.legal;
  const master = (c: Card) => isMaster(c, v.hand, played, DECK, strength);
  const spadesOut = outstanding('S', v.hand, played, DECK);
  // A suit someone else announced as void can be trumped.
  const othersVoid = (suit: string) => v.voids.some((vs, i) => i !== v.seat && vs.includes(suit as any));

  if (v.trick.length === 0) {
    if (need > 0) {
      if (spadesOut === 0) {
        const spade = legal.filter(c => suitOf(c) === 'S').sort(byRank).pop();
        if (spade) return spade; // nobody can beat or trump it
      }
      const cash = legal.filter(c => suitOf(c) !== 'S' && master(c) && (spadesOut === 0 || !othersVoid(suitOf(c))));
      if (cash.length) return cash.sort(byRank)[cash.length - 1];
      return null;
    }
    // Made the call: lead something that is unlikely to win, never a master.
    const safe = legal.filter(c => !master(c)).sort(byRank);
    return safe[0] ?? null;
  }

  const led = suitOf(v.trick[0].card);
  if (need > 0 && suitOf(legal[0]) === led) {
    // Following: win with the cheapest master if nobody has trumped in yet.
    const trumped = led !== 'S' && v.trick.some(p => suitOf(p.card) === 'S');
    const winners = legal.filter(c => wouldWin(v.trick, c, 'S', strength));
    if (!trumped && v.trick.length < 3) {
      const sure = winners.filter(master).sort(byRank);
      if (sure.length) return sure[0];
    }
  }
  return null;
}

const DECK = makeDeck(FULL_RANKS);
