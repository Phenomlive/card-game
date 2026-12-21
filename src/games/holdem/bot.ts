import { Card, FULL_RANKS, makeDeck, rankOf, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { best } from './hands';
import type { HoldemView } from './engine';

const DECK = makeDeck(FULL_RANKS);

/** Before the flop: the Chen formula, scaled to roughly 0..1. */
export function preflopStrength(hand: Card[]): number {
  const [a, b] = hand.map(rankOf).sort((x, y) => y - x);
  const pts = (r: number) => (r === 14 ? 10 : r === 13 ? 8 : r === 12 ? 7 : r === 11 ? 6 : r / 2);
  let s = pts(a);
  if (a === b) s = Math.max(5, s * 2);
  if (suitOf(hand[0]) === suitOf(hand[1])) s += 2;
  const gap = a - b - 1;
  if (a !== b) s -= gap <= 0 ? 0 : gap === 1 ? 1 : gap === 2 ? 2 : gap === 3 ? 4 : 5;
  if (a !== b && gap <= 1 && a < 12) s += 1;
  return Math.max(0, Math.min(1, s / 20));
}

/** Chance to win at showdown against `opponents` random hands, by simulation. Ties count shared. */
export function equity(hand: Card[], board: Card[], opponents: number, samples: number, rand: () => number): number {
  const known = new Set([...hand, ...board]);
  const rest = DECK.filter(c => !known.has(c));
  let total = 0;
  for (let k = 0; k < samples; k++) {
    // Partial shuffle: only as many cards as needed.
    const need = opponents * 2 + (5 - board.length);
    const pool = rest.slice();
    for (let i = 0; i < need; i++) {
      const j = i + Math.floor(rand() * (pool.length - i));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    const fullBoard = [...board, ...pool.slice(opponents * 2, need)];
    const mine = best([...hand, ...fullBoard]).score;
    let beaten = false;
    let ties = 0;
    for (let o = 0; o < opponents && !beaten; o++) {
      const theirs = best([pool[o * 2], pool[o * 2 + 1], ...fullBoard]).score;
      if (theirs > mine) beaten = true;
      else if (theirs === mine) ties++;
    }
    if (!beaten) total += 1 / (ties + 1);
  }
  return total / samples;
}

export function holdemBot(v: HoldemView, rand: () => number, level: BotLevel = 'normal'): Action {
  const p = v.poker;
  const me = v.seat;
  const opponents = Math.max(1, p.folded.filter((f, i) => i !== me && !f && !p.out[i]).length);
  const toCall = p.toCall;
  const stack = p.stacks[me];
  const bb = p.blinds[1];
  const potNow = p.pot;
  const check: Action = p.canCheck ? { type: 'check' } : { type: 'fold' };
  const call: Action = p.canCheck ? { type: 'check' } : { type: 'call' };
  const canRaise = p.maxRaiseTo > Math.max(...p.bets);
  const raiseTo = (target: number): Action => {
    if (!canRaise) return call;
    const to = Math.round(Math.max(p.minRaiseTo, Math.min(p.maxRaiseTo, target)));
    return to >= p.maxRaiseTo ? { type: 'allIn' } : { type: 'raise', to };
  };
  const noise = level === 'easy' ? (rand() - 0.5) * 0.3 : level === 'hard' ? 0 : (rand() - 0.5) * 0.08;

  if (!p.board.length) {
    // Before the flop: tighter with more players to beat.
    const s = preflopStrength(v.hand) + noise - (opponents - 1) * 0.015;
    const cost = toCall / Math.max(1, stack + toCall);
    if (s >= 0.6) {
      if (rand() < (level === 'hard' ? 0.85 : 0.7)) return raiseTo(Math.max(p.minRaiseTo, (Math.max(...p.bets) || bb) * 3));
      return call;
    }
    if (s >= 0.42) return toCall <= bb * 3 || cost < 0.06 ? call : check;
    // Easy bots play far too many hands.
    if (level === 'easy' && s >= 0.2) return toCall <= bb * 4 || cost < 0.1 ? call : check;
    if (s >= 0.3) return toCall <= bb ? call : check;
    return check;
  }

  const samples = level === 'hard' ? 260 : level === 'easy' ? 50 : 130;
  const e = Math.max(0, Math.min(1, equity(v.hand, p.board, opponents, samples, rand) + noise));
  const odds = toCall / Math.max(1, potNow + toCall);
  const strong = 0.5 + 0.25 / opponents; // what counts as a strong hand shrinks against fewer opponents
  if (level === 'easy') {
    // A calling station: rarely raises, calls far too often.
    if (e >= strong + 0.2 && rand() < 0.5) return raiseTo(potNow * 0.5);
    return toCall === 0 || e > odds - 0.12 ? call : check;
  }
  if (e >= strong + 0.15) return raiseTo(potNow * (0.6 + rand() * 0.5));
  if (e >= strong) return toCall === 0 || rand() < 0.35 ? raiseTo(potNow * 0.5) : call;
  if (toCall === 0) {
    // Checked to us: sometimes bet with a draw or as a bluff.
    const bluff = level === 'hard' ? 0.12 : level === 'normal' ? 0.07 : 0.03;
    return (e > 0.35 && rand() < 0.3) || rand() < bluff ? raiseTo(potNow * 0.5) : check;
  }
  return e > odds + (level === 'hard' ? 0.02 : 0.05) ? call : check;
}
