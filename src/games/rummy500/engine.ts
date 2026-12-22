import { Card, FULL_RANKS, cardLabel, makeDeck, rankOf, shuffle, sortHand, Seed, dealRng } from '../../core/cards';
import { Action, BaseView, BotLevel, GameEngine, Scoreboard, Speech, Splash, withSpeech } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { cardPoints, handPoints, layOff, meldShape, useFor } from './melds';
import { rummyBot } from './bot';

/**
 * Rummy 500: draw from the stock, or take any card of the face-up discard pile along with every card
 * above it (and meld that card at once). Meld sets and runs, lay off on anyone's melds, discard.
 * Melded cards score for the player who put them down; cards left in hand count against you.
 */

export interface RummyOptions {
  players: number;        // 2–8; five or more play with two decks
  target: number;
  discardToGoOut: boolean; // going out needs a final discard
  /** face: 2–9 score their number; five: 5 each (Pagat's version). */
  numberPoints: 'face' | 'five';
  botLevel: BotLevel;
}

export interface Meld {
  id: number;
  kind: 'set' | 'run';
  cards: Card[];
  lowAce: boolean;
  owners: number[]; // seat that put down each card (same order as cards)
  by: number;
}

export interface RummyState {
  opts: RummyOptions;
  seed: Seed;
  dealNo: number;
  round: number;
  dealer: number;
  phase: 'draw' | 'meld' | 'roundDone' | 'over';
  hands: Card[][];
  stock: Card[];
  discard: Card[];
  melds: Meld[];
  turn: number;
  mustUse: Card | null;
  /** The single top card just taken: it can't go straight back on the pile. */
  noDiscard?: Card | null;
  wentOut: number | null;
  scores: number[];
  history: number[][];
  roundSummary: string[] | null;
  winner: number | null;
  said?: Speech | null;
}

export type RummyView = BaseView & { meldPoints: number[] };

export const playersOf = (o: RummyOptions) => Math.max(2, Math.min(8, Math.floor(o.players ?? 4)));
const seatsOf = (s: RummyState) => s.hands.length || playersOf(s.opts);
const nextSeat = (s: RummyState, seat: number) => (seat + 1) % seatsOf(s);
/** Two players get 13 cards; three or more get 7. */
export const dealSize = (n: number) => (n === 2 ? 13 : 7);
/** Five or more players use two decks; the second deck's cards end in 'b' (e.g. 'H7b') so every card is unique. */
export function rummyDeck(n: number): Card[] {
  const one = makeDeck(FULL_RANKS);
  return n >= 5 ? [...one, ...one.map(c => c + 'b')] : one;
}

function deal(s: RummyState): RummyState {
  const n = playersOf(s.opts);
  const size = dealSize(n);
  const deck = shuffle(rummyDeck(n), dealRng(s.seed, s.dealNo));
  const hands = Array.from({ length: n }, (_, i) => deck.slice(i * size, i * size + size));
  const rest = deck.slice(n * size);
  return {
    ...s, dealNo: s.dealNo + 1, hands, discard: [rest[0]], stock: rest.slice(1), melds: [], phase: 'draw', turn: (s.dealer + 1) % n,
    mustUse: null, noDiscard: null, wentOut: null, roundSummary: null,
  };
}

/** Points each seat has on the table this hand. */
export function meldPoints(melds: Meld[], n = 4, flat = false): number[] {
  const pts: number[] = Array(n).fill(0);
  for (const m of melds) m.cards.forEach((c, i) => (pts[m.owners[i]] += cardPoints(c, m.kind === 'run' && m.lowAce, flat)));
  return pts;
}

/** Discard pile positions `seat` may take from: the deepest card taken must be usable at once. */
export function takeable(s: RummyState, seat: number): number[] {
  if (s.phase !== 'draw' || s.turn !== seat) return [];
  const out: number[] = [];
  for (let i = 0; i < s.discard.length; i++) {
    const taken = s.discard.slice(i);
    // The top card alone may be taken freely (like a draw) while the stock lasts; deeper cards must be used.
    if (i === s.discard.length - 1 && s.stock.length > 0) { out.push(i); continue; }
    const pool = [...s.hands[seat], ...taken];
    const use = useFor(s.discard[i], pool, s.melds);
    // With a discard needed to go out, using the card must leave one to throw.
    if (use && (!s.opts.discardToGoOut || use.cards.length < pool.length)) out.push(i);
  }
  return out;
}

function scoreRound(s: RummyState): RummyState {
  const flat = s.opts.numberPoints === 'five';
  const melded = meldPoints(s.melds, seatsOf(s), flat);
  const held = s.hands.map(h => handPoints(h, flat));
  const delta = melded.map((m, i) => m - held[i]);
  const scores = s.scores.map((v, i) => v + delta[i]);
  const summary = [
    s.wentOut !== null ? `#${s.wentOut} went out.` : 'The stock ran out.',
    ...delta.map((d, i) => `#${i}: melded ${melded[i]}, ${held[i] ? `${held[i]} left in hand` : 'nothing left in hand'} → ${d >= 0 ? '+' : ''}${d}`),
  ];
  const best = Math.max(...scores);
  // Reaching the target ends the game, unless the top score is shared: then another hand settles it.
  const tiedAtTop = scores.filter(x => x === best).length > 1;
  const over = best >= s.opts.target && !tiedAtTop;
  if (best >= s.opts.target && tiedAtTop) summary.push('The top score is tied, so another hand is played.');
  return {
    ...s, scores, history: [...s.history, delta], round: s.round + 1, roundSummary: summary, mustUse: null,
    phase: over ? 'over' : 'roundDone', winner: over ? scores.indexOf(best) : null,
  };
}

/** After a meld or lay-off: the hand is empty (out), or the card taken from the pile must still fit somewhere. */
function afterPutDown(s: RummyState, seat: number, hand: Card[], melds: Meld[]): { state: RummyState } | { error: string } {
  if (!hand.length && s.opts.discardToGoOut) return { error: 'Keep a card: you need to discard to go out' };
  let mustUse = s.mustUse;
  if (mustUse && !hand.includes(mustUse)) mustUse = null;
  const use = mustUse ? useFor(mustUse, hand, melds) : null;
  if (mustUse && (!use || (s.opts.discardToGoOut && use.cards.length >= hand.length))) return { error: `That would leave no way to use the ${cardLabel(mustUse)} you took` };
  const hands = s.hands.slice();
  hands[seat] = hand;
  const next: RummyState = { ...s, hands, melds, mustUse };
  if (!hand.length) return { state: scoreRound({ ...next, wentOut: seat }) };
  return { state: next };
}

function applyRummy(s: RummyState, seat: number, a: Action): { state: RummyState } | { error: string } {
  if ((s.phase !== 'draw' && s.phase !== 'meld') || s.turn !== seat) return { error: 'Not your turn' };
  const hand = s.hands[seat];
  switch (a.type) {
    case 'drawStock': {
      if (s.phase !== 'draw') return { error: 'You have already drawn' };
      if (!s.stock.length) return { error: 'The stock is empty' };
      const hands = s.hands.slice();
      hands[seat] = [...hand, s.stock[0]];
      return { state: { ...s, hands, stock: s.stock.slice(1), phase: 'meld' } };
    }
    case 'takeDiscard': {
      if (s.phase !== 'draw') return { error: 'You have already drawn' };
      const i = Number(a.index);
      if (!takeable(s, seat).includes(i)) return { error: 'You can only take a card you can meld or lay off at once' };
      const taken = s.discard.slice(i);
      const hands = s.hands.slice();
      hands[seat] = [...hand, ...taken];
      return { state: { ...s, hands, discard: s.discard.slice(0, i), phase: 'meld',
        mustUse: taken.length > 1 || !s.stock.length ? taken[0] : null, noDiscard: taken.length === 1 ? taken[0] : null } };
    }
    case 'meld': {
      if (s.phase !== 'meld') return { error: 'Draw a card first' };
      const cards: Card[] = Array.isArray(a.cards) ? a.cards : [];
      if (!cards.length || !cards.every(c => hand.includes(c))) return { error: 'Those cards are not in your hand' };
      const shape = meldShape(cards);
      if (!shape) return { error: 'That is not a set (3 or more of a kind) or a run (3+ in a row of one suit)' };
      const id = s.melds.length ? Math.max(...s.melds.map(m => m.id)) + 1 : 0;
      const meld: Meld = { id, kind: shape.kind, cards: shape.cards, lowAce: shape.lowAce, owners: shape.cards.map(() => seat), by: seat };
      return afterPutDown(s, seat, hand.filter(c => !cards.includes(c)), [...s.melds, meld]);
    }
    case 'layoff': {
      if (s.phase !== 'meld') return { error: 'Draw a card first' };
      const cards: Card[] = Array.isArray(a.cards) ? a.cards : [];
      if (!cards.length || !cards.every(c => hand.includes(c))) return { error: 'Those cards are not in your hand' };
      const m = s.melds.find(x => x.id === Number(a.meld));
      if (!m) return { error: 'No such meld' };
      const shape = layOff(m, cards);
      if (!shape) return { error: 'Those cards don’t fit that meld' };
      const owner = new Map(m.cards.map((c, i) => [c, m.owners[i]]));
      const meld: Meld = { ...m, cards: shape.cards, lowAce: shape.lowAce, owners: shape.cards.map(c => owner.get(c) ?? seat) };
      return afterPutDown(s, seat, hand.filter(c => !cards.includes(c)), s.melds.map(x => (x.id === m.id ? meld : x)));
    }
    case 'discard': {
      if (s.phase !== 'meld') return { error: 'Draw a card first' };
      if (!hand.includes(a.card)) return { error: 'That card is not in your hand' };
      if (s.mustUse) return { error: `First meld or lay off the ${cardLabel(s.mustUse)} you took from the pile` };
      if (a.card === s.noDiscard && hand.length > 1) return { error: 'You can’t discard the card you just took' };
      const rest = hand.filter(c => c !== a.card);
      const hands = s.hands.slice();
      hands[seat] = rest;
      const next: RummyState = { ...s, hands, discard: [...s.discard, a.card], phase: 'draw', turn: nextSeat(s, seat), noDiscard: null };
      if (!rest.length) return { state: scoreRound({ ...next, wentOut: seat }) };
      return { state: next };
    }
    case 'endRound': {
      if (s.phase !== 'draw' || s.stock.length) return { error: 'The stock is not empty yet' };
      return { state: scoreRound(s) };
    }
  }
  return { error: 'Unknown action' };
}

function speechFor(s: RummyState, a: Action, res: { state: RummyState } | { error: string }): string | null {
  if ('error' in res) return null;
  if (res.state.wentOut !== null && s.wentOut === null) return 'Out!';
  if (a.type === 'takeDiscard') {
    const n = s.discard.length - Number(a.index);
    return n > 1 ? `Takes ${n} cards` : `Takes ${cardLabel(s.discard[s.discard.length - 1])}`;
  }
  if (a.type === 'meld') return 'Meld!';
  if (a.type === 'endRound') return 'Stock is out';
  return null;
}

export const rummyEngine: GameEngine<RummyState, RummyOptions, RummyView> = {
  id: 'rummy500',
  name: 'Rummy 500',
  defaultOptions: { players: 4, target: 500, discardToGoOut: false, numberPoints: 'face', botLevel: 'normal' },
  optionFields: [
    {
      key: 'players', label: 'Players', type: 'select', group: 'Table',
      choices: [2, 3, 4, 5, 6, 7, 8].map(n => ({ value: n, label: String(n) })),
      help: 'Two players get 13 cards each, more get 7. With five or more, two decks are used.',
    },
    { key: 'target', label: 'Play to', type: 'number', min: 100, max: 1000, step: 50, group: 'Game length', help: 'The first to reach it wins (the highest score if several do)' },
    {
      key: 'numberPoints', label: 'Number cards score', type: 'select', group: 'Scoring',
      choices: [{ value: 'face', label: 'Face value' }, { value: 'five', label: '5 each' }],
      help: 'Cards 2 to 9: their number (a 7 scores 7), or 5 each. Tens and pictures are 10, aces 15 (1 when low).',
    },
    { key: 'discardToGoOut', label: 'Must discard to go out', type: 'bool', group: 'Playing', help: 'Off: you can go out by melding your last cards' },
    BOT_LEVEL_FIELD,
  ],

  playerCount: playersOf,

  init(opts, seed) {
    return deal({
      opts, seed, dealNo: 0, round: 0, dealer: 0, phase: 'draw', hands: [], stock: [], discard: [], melds: [], turn: 1,
      mustUse: null, wentOut: null, scores: Array(playersOf(opts)).fill(0), history: [], roundSummary: null, winner: null,
    });
  },

  apply(s, seat, a) {
    const res = applyRummy(s, seat, a);
    return withSpeech(res, s, seat, speechFor(s, a, res));
  },

  pending: s => (s.phase === 'draw' || s.phase === 'meld' ? [s.turn] : []),

  systemStep(s) {
    if (s.phase === 'roundDone') return { state: deal({ ...s, dealer: nextSeat(s, s.dealer) }), delay: 7000 };
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    const fix = (t: string) => t.replace(/#(\d)/g, (_, d) => nm(Number(d)));
    const mine = s.turn === seat && (s.phase === 'draw' || s.phase === 'meld');
    const n = seatsOf(s);
    const seats = Array.from({ length: n }, (_, i) => i);
    const melded = meldPoints(s.melds, n, s.opts.numberPoints === 'five');
    let status = '';
    if (s.phase === 'draw') status = mine ? (s.stock.length ? 'Your turn: draw a card' : 'The stock is empty: take from the pile or end the hand') : `${nm(s.turn)} is drawing…`;
    else if (s.phase === 'meld') status = mine ? (s.mustUse ? `Meld the ${cardLabel(s.mustUse)} you took, then discard` : 'Meld or lay off, then discard a card') : `${nm(s.turn)} is playing…`;
    else if (s.phase === 'roundDone') status = 'Hand over — next hand starting…';

    let splash: Splash | null = null;
    if (s.wentOut !== null && (s.phase === 'roundDone' || s.phase === 'over')) {
      splash = { key: `out-${s.dealNo}`, label: 'Rummy', symbol: '★', title: s.wentOut === seat ? 'You went out!' : `${nm(s.wentOut)} went out`, detail: 'The hand is over' };
    }

    const best = Math.max(...s.scores);
    const scoreboard: Scoreboard = {
      title: `Game to ${s.opts.target}`,
      lines: seats.map(i => ({
        label: nm(i), seats: [i], total: String(s.scores[i]),
        detail: `Melded ${melded[i]} this hand · ${s.hands[i].length} card${s.hands[i].length === 1 ? '' : 's'}`,
        bar: { value: Math.max(0, s.scores[i]), max: s.opts.target, tone: 'neutral' as const },
        leading: s.round > 0 && s.scores[i] === best && best !== 0,
      })),
    };

    return {
      game: 'rummy500',
      seat,
      phase: s.phase,
      hand: sortHand(s.hands[seat] ?? [], rankOf),
      legal: [],
      handCounts: s.hands.map(h => h.length),
      trick: [],
      trickWinner: null,
      turn: s.phase === 'draw' || s.phase === 'meld' ? s.turn : null,
      sitOut: null,
      seatInfo: seats.map(i => `${s.hands[i].length} card${s.hands[i].length === 1 ? '' : 's'} · ${melded[i]} melded`),
      badges: [`Stock: ${s.stock.length}`],
      status,
      prompt: null,
      score: {
        headers: ['Hand', ...seats.map(nm)],
        rows: [...s.history.map((h, r) => [r + 1, ...h]), ['Total', ...s.scores]],
      },
      scoreboard,
      splash,
      speech: s.said ?? null,
      roundSummary: s.roundSummary?.map(fix) ?? null,
      over: s.phase === 'over',
      result: s.winner !== null ? `${nm(s.winner)} wins with ${s.scores[s.winner]} points!` : null,
      lastTrick: null,
      rummy: {
        stock: s.stock.length,
        discard: s.discard,
        melds: s.melds.map(m => ({ id: m.id, kind: m.kind, cards: m.cards, by: m.by })),
        points: melded,
        stage: mine ? (s.phase as 'draw' | 'meld') : null,
        mustUse: mine ? s.mustUse : null,
        noDiscard: mine ? s.noDiscard ?? null : null,
        takeable: takeable(s, seat),
        canEnd: mine && s.phase === 'draw' && s.stock.length === 0,
        discardToGoOut: s.opts.discardToGoOut,
      },
      meldPoints: melded,
    };
  },

  botAct: rummyBot,

  fallback(s, seat) {
    if (s.turn !== seat) return null;
    if (s.phase === 'draw') return s.stock.length ? { type: 'drawStock' } : { type: 'endRound' };
    if (s.phase !== 'meld') return null;
    const hand = s.hands[seat];
    if (s.mustUse) {
      const u = useFor(s.mustUse, hand, s.melds);
      if (u) return u.type === 'meld' ? { type: 'meld', cards: u.cards } : { type: 'layoff', meld: u.meld, cards: u.cards };
    }
    const card = hand.find(c => c !== s.noDiscard) ?? hand[0];
    return card ? { type: 'discard', card } : null;
  },
};
