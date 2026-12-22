import { Card, FULL_RANKS, makeDeck, rankOf, shuffle, sortHand, Seed, dealRng } from '../../core/cards';
import { Action, BaseView, BotLevel, GameEngine, Scoreboard, Speech, Splash, withSpeech } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { categoryOf, handName, scoreHand } from './hands';
import { holdemBot } from './bot';

/**
 * No-limit Texas Hold'em with play chips, played as a tournament: blinds go up every few hands and
 * the last player with chips wins. Each seat sees only its own two cards until the showdown.
 */

export interface HoldemOptions {
  players: number;
  chips: number;
  bigBlind: number;
  blindEvery: number; // hands per blind level (the blinds double); 0 = never
  botLevel: BotLevel;
}

export type Street = 'preflop' | 'flop' | 'turn' | 'river';
const STREETS: Street[] = ['preflop', 'flop', 'turn', 'river'];
const streetOf = (boardCards: number): Street => (boardCards >= 5 ? 'river' : boardCards === 4 ? 'turn' : boardCards === 3 ? 'flop' : 'preflop');

export interface HoldemState {
  opts: HoldemOptions;
  seed: Seed;
  handNo: number;
  button: number;
  phase: Street | 'runout' | 'handDone' | 'over';
  stacks: number[];
  hands: Card[][];
  deck: Card[];
  board: Card[];
  inHand: boolean[];      // dealt in and not folded
  bets: number[];         // this street
  contrib: number[];      // this hand, all streets
  acted: boolean[];       // acted since the last full raise
  /** May only call or fold: an all-in for less than a full raise came after this seat had acted. */
  capped?: boolean[];
  currentBet: number;
  minRaise: number;       // size of the last full raise (at least the big blind)
  turn: number;
  blinds: [number, number];
  shown: (Card[] | null)[];
  winners: { seat: number; amount: number; hand: string | null }[] | null;
  /** Chips nobody matched, handed back at the end of the hand (not a win). */
  refunds?: { seat: number; amount: number }[] | null;
  lastAction: (string | null)[];
  startStacks: number[];
  history: number[][];
  summary: string[] | null;
  winner: number | null;
  said?: Speech | null;
}

export type HoldemView = BaseView & { poker: NonNullable<BaseView['poker']> };

export const playersOf = (o: HoldemOptions) => Math.max(2, Math.min(8, Math.floor(o.players ?? 6)));
const nSeats = (s: HoldemState) => s.stacks.length;
const nextFrom = (s: HoldemState, seat: number, ok: (i: number) => boolean) => {
  const n = nSeats(s);
  for (let k = 1; k <= n; k++) {
    const i = (seat + k) % n;
    if (ok(i)) return i;
  }
  return -1;
};
const canAct = (s: HoldemState, i: number) => s.inHand[i] && s.stacks[i] > 0;
const pot = (s: HoldemState) => s.contrib.reduce((a, b) => a + b, 0);

export function blindsFor(o: HoldemOptions, handNo: number): [number, number] {
  const level = o.blindEvery > 0 ? Math.floor(handNo / o.blindEvery) : 0;
  const bb = o.bigBlind * 2 ** level;
  return [Math.floor(bb / 2), bb];
}

/** Put `amount` (capped at the stack) in front of `seat`. */
function putIn(s: HoldemState, seat: number, amount: number): HoldemState {
  const a = Math.max(0, Math.min(amount, s.stacks[seat]));
  const stacks = s.stacks.slice();
  const bets = s.bets.slice();
  const contrib = s.contrib.slice();
  stacks[seat] -= a;
  bets[seat] += a;
  contrib[seat] += a;
  return { ...s, stacks, bets, contrib };
}

function startHand(s: HoldemState): HoldemState {
  const n = nSeats(s);
  const alive = s.stacks.map(c => c > 0);
  if (alive.filter(Boolean).length < 2) return { ...s, phase: 'over', winner: alive.indexOf(true) };
  const deck = shuffle(makeDeck(FULL_RANKS), dealRng(s.seed, s.handNo));
  // The button moves to the next player still in the game.
  const button = s.handNo === 0 && alive[s.button] ? s.button : nextFrom(s, s.button, i => alive[i]);
  const hands: Card[][] = Array.from({ length: n }, () => []);
  let k = 0;
  for (let round = 0; round < 2; round++) for (let i = 0; i < n; i++) if (alive[i]) hands[i].push(deck[k++]);
  const blinds = blindsFor(s.opts, s.handNo);
  let t: HoldemState = {
    ...s, button, hands, deck: deck.slice(k), board: [], inHand: alive, bets: Array(n).fill(0), contrib: Array(n).fill(0),
    acted: Array(n).fill(false), capped: Array(n).fill(false), currentBet: 0, minRaise: blinds[1], blinds, shown: Array(n).fill(null), winners: null, refunds: null,
    lastAction: Array(n).fill(null), startStacks: s.stacks.slice(), summary: null, phase: 'preflop',
  };
  // Heads-up the button posts the small blind and acts first before the flop.
  const headsUp = alive.filter(Boolean).length === 2;
  const sb = headsUp ? button : nextFrom(t, button, i => alive[i]);
  const bb = nextFrom(t, sb, i => alive[i]);
  t = putIn(t, sb, blinds[0]);
  t = putIn(t, bb, blinds[1]);
  // The price to play is the full big blind, even when the big blind is all in for less.
  t.currentBet = Math.max(blinds[1], t.bets[sb]);
  t.lastAction = t.lastAction.map((_, i) => (i === sb ? `Small blind ${t.bets[sb]}` : i === bb ? `Big blind ${t.bets[bb]}` : null));
  const first = nextFrom(t, bb, i => canAct(t, i));
  return settle({ ...t, turn: first < 0 ? bb : first });
}

/** Whose turn next, or move the hand on when the betting round is over. */
function settle(s: HoldemState): HoldemState {
  const live = s.inHand.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  if (live.length === 1) return finish(s, live);
  const needs = (i: number) => canAct(s, i) && (!s.acted[i] || s.bets[i] < s.currentBet);
  if (needs(s.turn)) return s;
  const nxt = nextFrom(s, s.turn, needs);
  if (nxt >= 0) return { ...s, turn: nxt };
  // Betting round over.
  const actors = live.filter(i => s.stacks[i] > 0);
  const street = STREETS.indexOf(s.phase as Street);
  if (actors.length <= 1 || street === 3) {
    if (street === 3) return showdown(s);
    return { ...s, phase: 'runout', bets: s.bets.map(() => 0), currentBet: 0 }; // all in: deal the rest
  }
  return nextStreet(s);
}

function dealBoard(s: HoldemState): HoldemState {
  const need = s.board.length === 0 ? 3 : 1;
  return { ...s, board: [...s.board, ...s.deck.slice(0, need)], deck: s.deck.slice(need) };
}

function nextStreet(s: HoldemState): HoldemState {
  const street = STREETS[STREETS.indexOf(s.phase as Street) + 1];
  let t = dealBoard({ ...s, phase: street, bets: s.bets.map(() => 0), currentBet: 0, minRaise: s.blinds[1], acted: s.acted.map(() => false), capped: s.acted.map(() => false), lastAction: s.lastAction.map((a, i) => (s.inHand[i] ? null : a)) });
  // After the flop the first player left of the button speaks first.
  const first = nextFrom(t, t.button, i => canAct(t, i));
  t = { ...t, turn: first };
  return settle(t);
}

/**
 * Split the pot into main and side pots by how much each player put in; award each to its best hand.
 * Chips only one player put in (nobody matched them) go back to that player as a refund.
 */
function award(s: HoldemState, contenders: number[], scoreOf: (i: number) => number) {
  const n = nSeats(s);
  const won = Array(n).fill(0);
  const refund = Array(n).fill(0);
  const levels = [...new Set(s.contrib.filter(c => c > 0))].sort((a, b) => a - b);
  let prev = 0;
  for (const level of levels) {
    let amount = 0;
    for (const c of s.contrib) amount += Math.max(0, Math.min(c, level) - prev);
    let eligible = contenders.filter(i => s.contrib[i] >= level);
    if (!eligible.length) eligible = contenders; // money folded into a pot nobody left can match
    const putIn = s.contrib.filter(c => c >= level).length;
    if (putIn === 1 && eligible.length === 1 && contenders.length > 1) {
      refund[eligible[0]] += amount; // an uncalled bet
      prev = level;
      continue;
    }
    const top = Math.max(...eligible.map(scoreOf));
    const winners = eligible.filter(i => scoreOf(i) === top);
    const share = Math.floor(amount / winners.length);
    winners.forEach(i => (won[i] += share));
    // Odd chips go to the first winner left of the button.
    const odd = amount - share * winners.length;
    if (odd) won[nextFrom(s, s.button, i => winners.includes(i))] += odd;
    prev = level;
  }
  return { won, refund };
}

function finish(s: HoldemState, contenders: number[], scores?: Map<number, number>): HoldemState {
  const { won, refund } = award(s, contenders, i => scores?.get(i) ?? 0);
  const stacks = s.stacks.map((c, i) => c + won[i] + refund[i]);
  // Real winners only, the biggest win first (refunds are not wins).
  const winners = won
    .map((w, i) => ({ seat: i, amount: w, hand: scores ? handName(scores.get(i)!) : null }))
    .filter(w => w.amount > 0)
    .sort((a, b) => b.amount - a.amount || (scores ? scores.get(b.seat)! - scores.get(a.seat)! : 0));
  const refunds = refund.map((r, i) => ({ seat: i, amount: r })).filter(r => r.amount > 0);
  const delta = stacks.map((c, i) => c - s.startStacks[i]);
  const summary = [
    ...winners.map(w => `#${w.seat} wins ${w.amount}${w.hand ? ` with ${w.hand}` : contenders.length === 1 ? ' — everyone else folded' : ''}.`),
    ...refunds.map(r => `#${r.seat} gets back ${r.amount} chips nobody called.`),
  ];
  const alive = stacks.filter(c => c > 0).length;
  const t: HoldemState = {
    ...s, stacks, winners, refunds, bets: s.bets.map(() => 0), currentBet: 0, history: [...s.history, delta], summary, handNo: s.handNo + 1,
    phase: alive < 2 ? 'over' : 'handDone', winner: alive < 2 ? stacks.findIndex(c => c > 0) : null,
  };
  return t;
}

function showdown(s: HoldemState): HoldemState {
  const live = s.inHand.map((x, i) => (x ? i : -1)).filter(i => i >= 0);
  const scores = new Map(live.map(i => [i, scoreHand([...s.hands[i], ...s.board])]));
  const shown = s.shown.map((_, i) => (s.inHand[i] ? s.hands[i] : null));
  return finish({ ...s, shown }, live, scores);
}

/** The legal range for `seat` now. */
export function options(s: HoldemState, seat: number) {
  const toCall = Math.max(0, s.currentBet - s.bets[seat]);
  const maxTo = s.bets[seat] + s.stacks[seat];
  // A raise is at least the size of the last raise (a first bet at least the big blind).
  const minTo = Math.min(maxTo, s.currentBet + Math.max(s.minRaise, s.blinds[1]));
  // Raising needs someone who could still answer it, and isn't allowed after a short all-in re-raise.
  const someoneCanAnswer = s.inHand.some((x, i) => x && i !== seat && s.stacks[i] > 0);
  const canRaise = maxTo > s.currentBet && someoneCanAnswer && !s.capped?.[seat];
  return { toCall: Math.min(toCall, s.stacks[seat]), canCheck: toCall === 0, minRaiseTo: minTo, maxRaiseTo: maxTo, canRaise };
}

function act(s: HoldemState, seat: number, a: Action): { state: HoldemState } | { error: string } {
  if (!STREETS.includes(s.phase as Street) || s.turn !== seat) return { error: 'Not your turn' };
  const o = options(s, seat);
  const acted = s.acted.slice();
  acted[seat] = true;
  const label = (t: string) => s.lastAction.map((x, i) => (i === seat ? t : x));
  switch (a.type) {
    case 'fold': {
      const inHand = s.inHand.slice();
      inHand[seat] = false;
      return { state: settle({ ...s, inHand, acted, lastAction: label('Fold') }) };
    }
    case 'check':
      if (!o.canCheck) return { error: 'You must call, raise or fold' };
      return { state: settle({ ...s, acted, lastAction: label('Check') }) };
    case 'call': {
      if (o.canCheck) return { error: 'Nothing to call: check instead' };
      const t = putIn(s, seat, o.toCall);
      return { state: settle({ ...t, acted, lastAction: label(t.stacks[seat] === 0 ? 'All in' : `Call ${o.toCall}`) }) };
    }
    case 'raise':
    case 'allIn': {
      if (!o.canRaise) return { error: 'You cannot raise' };
      const to = a.type === 'allIn' ? o.maxRaiseTo : Math.floor(Number(a.to));
      if (!Number.isFinite(to) || to > o.maxRaiseTo) return { error: 'You don’t have that many chips' };
      if (to < o.minRaiseTo && to !== o.maxRaiseTo) return { error: `The smallest raise is to ${o.minRaiseTo}` };
      if (to <= s.currentBet) {
        // All in for no more than a call.
        const t = putIn(s, seat, to - s.bets[seat]);
        return { state: settle({ ...t, acted, lastAction: label('All in') }) };
      }
      const raiseBy = to - s.currentBet;
      const full = raiseBy >= Math.max(s.minRaise, s.blinds[1]) || s.currentBet === 0;
      const t = putIn(s, seat, to - s.bets[seat]);
      // A full raise re-opens the betting for everyone else.
      const acted2 = full ? s.acted.map((_, i) => i === seat) : acted;
      // A short all-in doesn't re-open the raising for players who had already acted.
      const capped = full ? s.acted.map(() => false) : s.acted.map((x, i) => (i === seat ? false : x || !!s.capped?.[i]));
      const allIn = t.stacks[seat] === 0;
      const word = s.currentBet === 0 ? 'Bet' : 'Raise to';
      return { state: settle({ ...t, acted: acted2, capped, currentBet: to, minRaise: full ? Math.max(raiseBy, s.blinds[1]) : s.minRaise, lastAction: label(allIn ? `All in ${to}` : `${word} ${to}`) }) };
    }
  }
  return { error: 'Unknown action' };
}

function speechFor(s: HoldemState, seat: number, res: { state: HoldemState } | { error: string }): string | null {
  if ('error' in res) return null;
  const t = res.state.lastAction[seat];
  return t === 'All in' || t?.startsWith('All in') ? 'All in!' : t;
}

export const holdemEngine: GameEngine<HoldemState, HoldemOptions, HoldemView> = {
  id: 'holdem',
  name: 'Texas Hold’em',
  defaultOptions: { players: 6, chips: 1000, bigBlind: 20, blindEvery: 10, botLevel: 'normal' },
  optionFields: [
    { key: 'players', label: 'Players', type: 'select', group: 'Table', choices: [2, 3, 4, 5, 6, 7, 8].map(n => ({ value: n, label: String(n) })) },
    { key: 'chips', label: 'Starting chips', type: 'number', min: 200, max: 10000, step: 100, group: 'Chips' },
    { key: 'bigBlind', label: 'Big blind', type: 'number', min: 2, max: 500, step: 2, group: 'Chips', help: 'The small blind is half' },
    { key: 'blindEvery', label: 'Blinds double every', type: 'number', min: 0, max: 50, group: 'Chips', help: 'Hands between increases; 0 = the blinds never go up' },
    BOT_LEVEL_FIELD,
  ],
  playerCount: playersOf,

  init(opts, seed) {
    const n = playersOf(opts);
    return startHand({
      opts, seed, handNo: 0, button: 0, phase: 'preflop', stacks: Array(n).fill(opts.chips), hands: [], deck: [], board: [],
      inHand: [], bets: Array(n).fill(0), contrib: Array(n).fill(0), acted: [], currentBet: 0, minRaise: 0, turn: 0, blinds: [0, 0],
      shown: [], winners: null, lastAction: [], startStacks: [], history: [], summary: null, winner: null,
    });
  },

  apply(s, seat, a) {
    const res = act(s, seat, a);
    return withSpeech(res, s, seat, speechFor(s, seat, res));
  },

  pending: s => (STREETS.includes(s.phase as Street) ? [s.turn] : []),

  systemStep(s) {
    if (s.phase === 'runout') {
      if (s.board.length >= 5) return { state: showdown(s), delay: 900 };
      return { state: dealBoard(s), delay: 1100 };
    }
    if (s.phase === 'handDone') return { state: startHand(s), delay: 5000 };
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const n = nSeats(s);
    const seats = Array.from({ length: n }, (_, i) => i);
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    const fix = (t: string) => t.replace(/#(\d)/g, (_, d) => nm(Number(d)));
    const betting = STREETS.includes(s.phase as Street);
    const myTurn = betting && s.turn === seat;
    const o = options(s, seat);
    const out = s.stacks.map((c, i) => c === 0 && !s.inHand[i]);
    const ended = s.phase === 'handDone' || s.phase === 'over';
    const myCards = s.hands[seat] ?? [];
    const myScore = myCards.length && s.board.length ? scoreHand([...myCards, ...s.board]) : null;
    const mine = myScore !== null ? handName(myScore) : null;
    const myRank = myScore === null ? null : mine === 'Royal flush' ? 9 : categoryOf(myScore);

    let status = '';
    if (betting) status = myTurn ? (o.canCheck ? 'Your turn: check or bet' : `Your turn: ${o.toCall} to call`) : `${nm(s.turn)} is thinking…`;
    else if (s.phase === 'runout') status = 'All in — dealing the rest of the board';
    else if (s.phase === 'handDone') status = s.winners?.length ? fix(s.summary?.[0] ?? '') : 'Next hand…';

    let splash: Splash | null = null;
    if (ended && s.winners?.length) {
      const w = s.winners[0];
      splash = {
        key: `win-${s.handNo}`, label: s.winners.length > 1 ? 'Pot shared' : 'Wins the pot', symbol: '★',
        title: `${w.seat === seat ? 'You' : nm(w.seat)} +${w.amount}`, detail: w.hand ?? 'Everyone else folded',
      };
    }

    const leader = Math.max(...s.stacks);
    const scoreboard: Scoreboard = {
      title: `Blinds ${s.blinds[0]}/${s.blinds[1]} · Hand ${s.handNo + (ended ? 0 : 1)}`,
      lines: seats.map(i => ({
        label: nm(i), seats: [i], total: String(s.stacks[i]),
        detail: out[i] ? 'Out' : s.inHand[i] ? s.lastAction[i] ?? (s.contrib[i] ? `In for ${s.contrib[i]}` : 'In the hand') : 'Folded',
        leading: s.stacks[i] === leader && s.handNo > 0,
      })),
    };

    const status2 = (i: number) => (out[i] ? 'Out' : !s.inHand[i] ? 'Folded' : s.stacks[i] === 0 ? 'All in' : s.lastAction[i] ?? '');
    return {
      game: 'holdem',
      seat,
      phase: s.phase,
      hand: sortHand(myCards, rankOf),
      legal: [],
      handCounts: seats.map(i => (s.inHand[i] && !ended ? 2 : 0)),
      trick: [],
      trickWinner: null,
      turn: betting ? s.turn : null,
      sitOut: null,
      seatInfo: seats.map(i => `${s.stacks[i]} chips${status2(i) ? ' · ' + status2(i) : ''}`),
      badges: [`Blinds ${s.blinds[0]}/${s.blinds[1]}`],
      status,
      prompt: null,
      score: { headers: ['Hand', ...seats.map(nm)], rows: [...s.history.map((h, r) => [r + 1, ...h]), ['Chips', ...s.stacks]] },
      scoreboard,
      splash,
      speech: s.said ?? null,
      roundSummary: s.phase === 'over' ? [...(s.summary ?? []), `Hands played: ${s.handNo}.`].map(fix) : null,
      over: s.phase === 'over',
      result: s.phase === 'over' && s.winner !== null && s.winner >= 0 ? `${nm(s.winner)} wins all the chips!` : null,
      lastTrick: null,
      poker: {
        board: s.board,
        pot: pot(s),
        bets: s.bets,
        stacks: s.stacks,
        folded: s.inHand.map((x, i) => !x && !out[i]),
        out,
        allIn: s.stacks.map((c, i) => c === 0 && s.inHand[i]),
        button: s.button,
        blinds: s.blinds,
        street: ended ? (s.shown.some(Boolean) ? 'showdown' : null) : s.phase === 'runout' ? streetOf(s.board.length) : (s.phase as Street),
        shown: s.shown,
        winners: ended ? s.winners : null,
        toCall: myTurn ? o.toCall : 0,
        canCheck: myTurn && o.canCheck,
        canRaise: myTurn && o.canRaise,
        minRaiseTo: o.minRaiseTo,
        maxRaiseTo: o.maxRaiseTo,
        myHand: mine,
        myRank,
      },
    };
  },

  botAct: holdemBot,

  fallback: (s, seat) => (s.turn === seat ? (options(s, seat).canCheck ? { type: 'check' } : { type: 'fold' }) : null),
};
