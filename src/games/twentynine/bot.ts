import { Card, SUITS, Suit, makeDeck, suitOf } from '../../core/cards';
import { Action, BotLevel } from '../../core/types';
import { winningIndex, wouldWin } from '../../core/trick';
import { isMaster } from '../../core/bots';
import { RANKS_29, cardPoints, normalStrength, reverseStrength, sumPoints } from './rules';
import type { TwentyNineView } from './engine';

const has = (v: TwentyNineView, type: string) => v.prompt?.buttons.find(b => b.action.type === type)?.action;

function suitCounts(hand: Card[]) {
  const m: Record<string, number> = { S: 0, H: 0, D: 0, C: 0 };
  hand.forEach(c => m[suitOf(c)]++);
  return m;
}

export function bidEstimate(hand: Card[]): number {
  const pts = sumPoints(hand);
  const jacks = hand.filter(c => c.endsWith('11')).length;
  const longest = Math.max(...Object.values(suitCounts(hand)));
  return 13 + pts * 0.9 + jacks * 0.8 + (longest >= 3 ? 2 : longest === 2 ? 1 : 0);
}

function bestTrump(hand: Card[]): Suit {
  let best: Suit = 'S';
  let score = -1;
  for (const s of SUITS) {
    const cs = hand.filter(c => suitOf(c) === s);
    const sc = cs.length * 10 + sumPoints(cs);
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}

const DECK = makeDeck(RANKS_29);

export function twentyNineBot(v: TwentyNineView, rand: () => number, level: BotLevel = 'normal'): Action {
  const p = v.prompt;
  switch (v.phase) {
    case 'askRedeal':
      return { type: 'redeal', yes: true }; // a hand with no points: always worth throwing in
    case 'bid': {
      const bids = p!.buttons.filter(b => b.action.type === 'bid');
      if (!bids.length) return { type: 'passBid' };
      const next = Number(bids[0].action.n);
      let est = bidEstimate(v.hand);
      // Don't outbid partner unless clearly stronger.
      if (v.bidder !== null && v.bidder % 2 === v.seat % 2) est -= 3;
      return next <= est ? { type: 'bid', n: next } : { type: 'passBid' };
    }
    case 'trump':
      return { type: 'trump', choice: bestTrump(v.hand) };
    case 'double': {
      const pts = sumPoints(v.hand);
      const isBidderSide = v.bidder !== null && v.bidder % 2 === v.seat % 2;
      // Decided on 4 cards (out of 28 points in the deck), so the bar is lower than for a full hand.
      return (isBidderSide ? pts >= 7 : pts >= 6 && v.highBid >= 19) ? { type: 'double' } : { type: 'noDouble' };
    }
    case 'single':
      return { type: 'single', yes: false };
  }

  // ---- play ----
  const pair = has(v, 'pair');
  if (pair) return pair;
  const legal = v.legal;
  const reveal = has(v, 'reveal');
  if (!legal.length) return reveal ?? { type: 'reveal' };

  // A hidden Reverse only flips the card order once it has been revealed.
  const strength = v.kind === 'reverse' && v.revealed ? reverseStrength : normalStrength;
  const trump: Suit | null = v.revealed ? v.knownTrump : null;
  const trick = v.trick;
  const myTeam = v.seat % 2;
  const asc = (a: Card, b: Card) => cardPoints(a) - cardPoints(b) || strength(a) - strength(b);
  const desc = (a: Card, b: Card) => -asc(a, b);
  const isTrump = (c: Card) => v.knownTrump !== null && suitOf(c) === v.knownTrump;
  const playersInTrick = v.sitOut !== null ? 3 : 4;
  const last = trick.length === playersInTrick - 1;
  // Hard bots remember the cards played: a "master" can't be beaten in its own suit any more.
  const hard = level === 'hard';
  const master = (c: Card) => hard && isMaster(c, v.hand, v.played ?? [], DECK, strength);

  if (hard && trick.length === 0) {
    const cash = legal.filter(c => master(c) && !isTrump(c)).sort(desc);
    if (cash.length) return { type: 'play', card: cash[0] };
  }

  if (trick.length === 0) {
    // Lead a top card (strongest of its suit), otherwise a low card from the longest plain suit.
    const tops = legal.filter(c => strength(c) === 8 && !isTrump(c));
    if (tops.length) return { type: 'play', card: tops[0] };
    const plain = legal.filter(c => !isTrump(c));
    const pool = plain.length ? plain : legal;
    const counts = suitCounts(pool);
    const longest = pool.slice().sort((a, b) => counts[suitOf(b)] - counts[suitOf(a)] || asc(a, b));
    return { type: 'play', card: longest[0] };
  }

  const wIdx = winningIndex(trick, trump, strength);
  const partnerWinning = trick[wIdx].seat % 2 === myTeam && v.single === null;
  const trickPts = sumPoints(trick.map(t => t.card));
  const led = suitOf(trick[0].card);
  const following = legal.some(c => suitOf(c) === led);

  if (!following && reveal && !partnerWinning && (trickPts >= 2 || last) && rand() < 0.85) return reveal;

  if (partnerWinning) {
    const safe = legal.filter(c => !isTrump(c));
    const pool = safe.length ? safe : legal;
    // Hard: partner's card is a master of the led suit and nobody has trumped, so feed it points.
    const partnerCard = trick[wIdx].card;
    const feed = hard && suitOf(partnerCard) === led && master(partnerCard) && !trick.some(p => trump !== null && suitOf(p.card) === trump);
    return { type: 'play', card: pool.slice().sort(last || feed ? desc : asc)[0] };
  }
  const winners = legal.filter(c => wouldWin(trick, c, trump, strength)).sort((a, b) => strength(a) - strength(b));
  if (hard && !last && winners.length && trickPts >= 1) {
    // Win with the cheapest card that is certain to hold in its suit.
    const sure = winners.filter(c => suitOf(c) === led && master(c));
    if (sure.length) return { type: 'play', card: sure[0] };
  }
  if (winners.length && (last || trickPts >= 1 || strength(winners[winners.length - 1]) === 8)) {
    return { type: 'play', card: last ? winners[0] : winners[winners.length - 1] };
  }
  const discard = legal.filter(c => !isTrump(c));
  return { type: 'play', card: (discard.length ? discard : legal).slice().sort(asc)[0] };
}
