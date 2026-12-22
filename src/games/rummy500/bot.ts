import { Card, rankOf, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { cardPoints, findMelds, layOff, useFor } from './melds';
import type { RummyView } from './engine';

type TableMeld = { id: number; kind: 'set' | 'run'; cards: Card[] };

/** Points a set of cards could put on the table right now: its own melds plus single-card lay-offs. */
function meldValue(cards: Card[], melds: TableMeld[]): number {
  const ms = findMelds(cards);
  let pts = ms.reduce((n, m) => n + m.cards.reduce((k, c) => k + cardPoints(c, m.lowAce), 0), 0);
  const used = new Set(ms.flatMap(m => m.cards));
  for (const c of cards) if (!used.has(c) && melds.some(m => layOff(m, [c]))) pts += cardPoints(c);
  return pts;
}

/** How much a card helps toward future melds: pairs and near neighbours in its suit. */
function promise(c: Card, hand: Card[]): number {
  let n = 0;
  for (const x of hand) {
    if (x === c) continue;
    if (rankOf(x) === rankOf(c)) n += 2;
    else if (suitOf(x) === suitOf(c)) {
      const d = Math.abs(rankOf(x) - rankOf(c));
      if (d === 1) n += 2;
      else if (d === 2) n += 1;
    }
  }
  return n;
}

export function rummyBot(v: RummyView, rand: () => number, level: BotLevel = 'normal'): Action {
  const t = v.rummy!;
  const hand = v.hand;
  const melds: TableMeld[] = t.melds;

  if (t.stage === 'draw') {
    const base = meldValue(hand, melds);
    let best: { i: number; score: number } | null = null;
    const top = t.discard.length - 1;
    for (const i of t.takeable) {
      const taken = t.discard.slice(i);
      if (level === 'easy' && i !== top) continue;
      if (level === 'normal' && taken.length > 4) continue;
      const pool = [...hand, ...taken];
      const gain = meldValue(pool, melds) - base;
      // Cards taken that won't be melded are a risk: they count against us if someone goes out.
      const melded = new Set(findMelds(pool).flatMap(m => m.cards));
      const loose = taken.filter(c => !melded.has(c) && !melds.some(m => layOff(m, [c])));
      const score = gain - loose.reduce((n, c) => n + cardPoints(c), 0) * (level === 'hard' ? 0.6 : 0.4);
      if (gain > 0 && (!best || score > best.score)) best = { i, score };
    }
    if (best && (best.score > 0 || !t.stock)) return { type: 'takeDiscard', index: best.i };
    if (t.stock) return { type: 'drawStock' };
    return { type: 'endRound' };
  }

  // Meld stage.
  const keepOne = t.discardToGoOut;
  const fits = (n: number) => !keepOne || hand.length - n >= 1;
  if (t.mustUse) {
    const m = findMelds(hand).find(x => x.cards.includes(t.mustUse!) && fits(x.cards.length));
    if (m) return { type: 'meld', cards: m.cards };
    const u = useFor(t.mustUse, hand, melds);
    if (u && fits(u.cards.length)) return u.type === 'meld' ? { type: 'meld', cards: u.cards } : { type: 'layoff', meld: u.meld, cards: u.cards };
  }
  const ms = findMelds(hand).filter(m => fits(m.cards.length));
  if (ms.length) return { type: 'meld', cards: ms[0].cards };
  if (fits(1)) {
    for (const c of hand) {
      const m = melds.find(x => layOff(x, [c]));
      if (m) return { type: 'layoff', meld: m.id, cards: [c] };
    }
  }

  // Discard the card least likely to help, preferring to shed high points; never feed the table.
  const choices = hand.filter(c => c !== t.noDiscard || hand.length === 1);
  const cost = (c: Card) => {
    let k = promise(c, hand) * 6 - cardPoints(c);
    if (level === 'hard') {
      // Don't hand the next player a lay-off or the card they just picked around.
      if (melds.some(m => layOff(m, [c]))) k += 20;
      k += promise(c, t.discard.slice(-3)) * 2;
    }
    return k + rand() * 0.01;
  };
  const card = (choices.length ? choices : hand).slice().sort((a, b) => cost(a) - cost(b))[0];
  return { type: 'discard', card };
}
