import { Card, FULL_RANKS, SUITS, SUIT_SYMBOL, Suit, makeDeck, rankOf, shuffle, sortHand, suitOf, Seed, dealRng } from '../../core/cards';
import { Play, trickWinner, wouldWin } from '../../core/trick';
import { Action, BaseView, BotLevel, GameEngine, NEXT, Prompt, Scoreboard, Speech, withSpeech } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { callBridgeBot } from './bot';

export interface CallBridgeOptions {
  minCall: number;
  rounds: number;            // game length in hands (used when targetScore is 0)
  targetScore: number;       // 0 = play a fixed number of rounds
  overtrickBonus: boolean;   // +0.1 per extra trick
  overtrickPenalty: boolean; // taking call + threshold or more tricks counts as failing
  overtrickThreshold: number;
  eightInstantWin: boolean;  // making a call of 8+ wins the game immediately
  mustTrump: boolean;        // void in led suit => must play a spade if you have one
  mustBeat: boolean;         // must play a winning card when possible
  redealWeak: boolean;       // redeal if a hand has no spade or no picture card
  announceVoids: boolean;    // tell the table which suits each player was dealt none of (e.g. "♥ off")
  botLevel: BotLevel;
}

export interface CallBridgeState {
  opts: CallBridgeOptions;
  seed: Seed;
  dealNo: number;
  round: number;
  dealer: number;
  phase: 'call' | 'play' | 'trickDone' | 'roundDone' | 'over';
  hands: Card[][];
  voids: Suit[][];       // suits each seat was dealt none of (announced at the deal)
  calls: (number | null)[];
  tricks: number[];
  trick: Play[];
  turn: number;
  scores: number[];      // tenths of a point, to avoid floating point drift
  history: number[][];   // tenths
  lastTrick: Play[] | null;
  roundSummary: string[] | null;
  winner: number | null;
  winReason: string | null;
  /** Seats sharing the top score at the end (a tie), if more than one. */
  tied?: number[] | null;
  said?: Speech | null;
  /** Cards from finished tricks this hand (optional: rooms saved before it existed lack it). */
  played?: Card[];
}

export type CallBridgeView = BaseView & { calls: (number | null)[]; tricks: number[]; voids: Suit[][] };

const offLabel = (suits: Suit[]) => suits.map(x => SUIT_SYMBOL[x]).join(' ');

const strength = (c: Card) => rankOf(c);
const fmt = (tenths: number) => (tenths / 10).toFixed(1).replace(/\.0$/, '');

function isWeak(hand: Card[]) {
  return !hand.some(c => suitOf(c) === 'S') || !hand.some(c => rankOf(c) >= 11);
}

function deal(s: CallBridgeState): CallBridgeState {
  let dealNo = s.dealNo;
  let hands: Card[][];
  for (;;) {
    const deck = shuffle(makeDeck(FULL_RANKS), dealRng(s.seed, dealNo++));
    hands = [0, 1, 2, 3].map(i => deck.slice(i * 13, i * 13 + 13));
    if (!s.opts.redealWeak || !hands.some(isWeak) || dealNo - s.dealNo > 50) break;
  }
  return {
    ...s, dealNo, hands, phase: 'call', calls: [null, null, null, null], tricks: [0, 0, 0, 0],
    trick: [], turn: NEXT(s.dealer), lastTrick: null, roundSummary: null, played: [],
    voids: hands.map(h => SUITS.filter(su => !h.some(c => suitOf(c) === su))),
  };
}

export function legalCards(s: CallBridgeState, seat: number): Card[] {
  if (s.phase !== 'play' || s.turn !== seat) return [];
  const hand = s.hands[seat];
  if (s.trick.length === 0) return hand;
  const led = suitOf(s.trick[0].card);
  const follow = hand.filter(c => suitOf(c) === led);
  let pool: Card[];
  if (follow.length) pool = follow;
  else {
    const spades = hand.filter(c => suitOf(c) === 'S');
    pool = s.opts.mustTrump && spades.length ? spades : hand;
  }
  if (s.opts.mustBeat) {
    const winners = pool.filter(c => wouldWin(s.trick, c, 'S', strength));
    if (winners.length) return winners;
  }
  return pool;
}

/** Score for one seat in tenths. */
export function roundScore(call: number, tricks: number, o: CallBridgeOptions): { pts: number; made: boolean } {
  if (tricks < call) return { pts: -call * 10, made: false };
  if (o.overtrickPenalty && tricks >= call + o.overtrickThreshold) return { pts: -call * 10, made: false };
  return { pts: call * 10 + (o.overtrickBonus ? tricks - call : 0), made: true };
}

function scoreRound(s: CallBridgeState): CallBridgeState {
  const summary: string[] = [];
  const res = s.calls.map((c, i) => roundScore(c!, s.tricks[i], s.opts));
  const pts = res.map(r => r.pts);
  const scores = s.scores.map((v, i) => v + pts[i]);
  res.forEach((r, i) => {
    const c = s.calls[i]!;
    const t = s.tricks[i];
    const why = r.made ? 'made it' : t < c ? 'went under' : `took too many (${t - c} over)`;
    summary.push(`#${i}: called ${c}, took ${t} — ${why}: ${pts[i] >= 0 ? '+' : ''}${fmt(pts[i])}`);
  });
  let winner: number | null = null;
  let winReason: string | null = null;
  if (s.opts.eightInstantWin) {
    const big = res.map((r, i) => (r.made && s.calls[i]! >= 8 ? i : -1)).filter(i => i >= 0);
    if (big.length) {
      winner = big.sort((a, b) => s.calls[b]! - s.calls[a]!)[0];
      winReason = `made a call of ${s.calls[winner]} — instant win!`;
    }
  }
  const round = s.round + 1;
  const best = scores.indexOf(Math.max(...scores));
  let tied: number[] | null = null;
  if (winner === null) {
    if (s.opts.targetScore > 0 ? Math.max(...scores) >= s.opts.targetScore * 10 : round >= s.opts.rounds) {
      winner = best;
      winReason = `wins with ${fmt(scores[best])} points`;
      const top = scores.map((v, i) => (v === scores[best] ? i : -1)).filter(i => i >= 0);
      if (top.length > 1) tied = top;
    }
  }
  return {
    ...s, scores, round, history: [...s.history, pts], roundSummary: summary, winner, winReason, tied,
    phase: winner !== null ? 'over' : 'roundDone',
  };
}

export const callBridgeEngine: GameEngine<CallBridgeState, CallBridgeOptions, CallBridgeView> = {
  id: 'callbridge',
  name: 'Call Bridge',
  defaultOptions: {
    minCall: 1, rounds: 5, targetScore: 0, overtrickBonus: true, overtrickPenalty: false, overtrickThreshold: 2,
    eightInstantWin: true, mustTrump: true, mustBeat: false, redealWeak: true, announceVoids: true, botLevel: 'normal',
  },
  optionFields: [
    { key: 'targetScore', label: 'Play to a target score', type: 'number', min: 0, max: 100, group: 'Game length', help: '0 = play a fixed number of hands instead' },
    { key: 'rounds', label: 'Number of hands', type: 'number', min: 1, max: 20, group: 'Game length', showIf: { key: 'targetScore', is: 0 } },
    { key: 'minCall', label: 'Minimum call', type: 'number', min: 1, max: 5, group: 'Calling' },
    { key: 'announceVoids', label: 'Announce void suits at the deal', type: 'bool', group: 'Calling', help: 'e.g. “♥ off” when you were dealt no hearts' },
    { key: 'redealWeak', label: 'Redeal weak hands', type: 'bool', group: 'Calling', help: 'A hand with no spade, or no ace or picture card, is redealt' },
    { key: 'mustTrump', label: 'Must play a spade when void', type: 'bool', group: 'Playing' },
    { key: 'mustBeat', label: 'Must play a winning card if possible', type: 'bool', group: 'Playing' },
    { key: 'overtrickBonus', label: 'Extra tricks score +0.1 each', type: 'bool', group: 'Scoring' },
    { key: 'overtrickPenalty', label: 'Penalty for too many extra tricks', type: 'bool', group: 'Scoring', help: 'Taking far more than you called counts as failing' },
    { key: 'overtrickThreshold', label: 'Penalty from this many over', type: 'number', min: 1, max: 6, group: 'Scoring', showIf: { key: 'overtrickPenalty', is: true }, help: 'e.g. 2: call 4, take 6 or more = −4' },
    { key: 'eightInstantWin', label: 'Making a call of 8+ wins the game', type: 'bool', group: 'Scoring' },
    BOT_LEVEL_FIELD,
  ],

  init(opts, seed) {
    return deal({
      opts, seed, dealNo: 0, round: 0, dealer: 0, phase: 'call', hands: [], voids: [], calls: [], tricks: [], trick: [], turn: 1,
      scores: [0, 0, 0, 0], history: [], lastTrick: null, roundSummary: null, winner: null, winReason: null,
    });
  },

  apply(s, seat, a: Action) {
    if (a.type === 'call') {
      if (s.phase !== 'call' || s.turn !== seat) return { error: 'Not your turn to call' };
      const n = Number(a.n);
      if (!Number.isInteger(n) || n < s.opts.minCall || n > 13) return { error: 'Invalid call' };
      const calls = s.calls.slice();
      calls[seat] = n;
      const next: CallBridgeState = calls.every(c => c !== null) ? { ...s, calls, phase: 'play', turn: NEXT(s.dealer) } : { ...s, calls, turn: NEXT(seat) };
      return withSpeech({ state: next }, s, seat, `Call ${n}`);
    }
    if (a.type === 'play') {
      if (s.phase !== 'play' || s.turn !== seat) return { error: 'Not your turn' };
      if (!legalCards(s, seat).includes(a.card)) return { error: 'You cannot play that card' };
      const hands = s.hands.slice();
      hands[seat] = hands[seat].filter(c => c !== a.card);
      const trick = [...s.trick, { seat, card: a.card }];
      if (trick.length === 4) return { state: { ...s, hands, trick, phase: 'trickDone' } };
      return { state: { ...s, hands, trick, turn: NEXT(seat) } };
    }
    return { error: 'Unknown action' };
  },

  pending: s => (s.phase === 'call' || s.phase === 'play' ? [s.turn] : []),

  systemStep(s) {
    if (s.phase === 'trickDone') {
      const w = trickWinner(s.trick, 'S', strength);
      const tricks = s.tricks.slice();
      tricks[w]++;
      let next: CallBridgeState = { ...s, tricks, lastTrick: s.trick, played: [...(s.played ?? []), ...s.trick.map(p => p.card)], trick: [], turn: w, phase: 'play' };
      if (next.hands.every(h => h.length === 0)) next = scoreRound(next);
      return { state: next, delay: 1200 };
    }
    if (s.phase === 'roundDone') return { state: deal({ ...s, dealer: NEXT(s.dealer) }), delay: 6000 };
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    // Voids are public at the deal (table convention: "my hearts are off").
    const announced: Suit[][] = s.opts.announceVoids && s.voids?.length ? s.voids : [[], [], [], []];
    let prompt: Prompt | null = null;
    if (s.phase === 'call' && s.turn === seat) {
      const buttons = [];
      for (let n = s.opts.minCall; n <= 13; n++) buttons.push({ label: String(n), action: { type: 'call', n } });
      const mine = announced[seat];
      prompt = { title: (mine.length ? `Your ${offLabel(mine)} ${mine.length > 1 ? 'are' : 'is'} off (announced). ` : '') + 'How many tricks will you win?', buttons };
    }
    let status = '';
    if (s.phase === 'call') status = s.turn === seat ? 'Your call' : `${nm(s.turn)} is calling…`;
    else if (s.phase === 'play') status = s.turn === seat ? 'Your turn' : `${nm(s.turn)}'s turn`;
    else if (s.phase === 'trickDone') status = `${nm(trickWinner(s.trick, 'S', strength))} wins the trick`;
    else if (s.phase === 'roundDone') status = 'Hand over — next hand starting…';
    return {
      game: 'callbridge',
      seat,
      phase: s.phase,
      hand: sortHand(s.hands[seat] ?? [], strength),
      legal: legalCards(s, seat),
      handCounts: s.hands.map(h => h.length),
      trick: s.trick,
      trickWinner: s.phase === 'trickDone' ? trickWinner(s.trick, 'S', strength) : null,
      turn: s.phase === 'call' || s.phase === 'play' ? s.turn : null,
      sitOut: null,
      seatInfo: [0, 1, 2, 3].map(i => `Call ${s.calls[i] ?? '–'} · Won ${s.tricks[i]}`),
      offSuits: announced,
      speech: s.said ?? null,
      played: [...(s.played ?? []), ...s.trick.map(p => p.card)],
      scoreboard: scoreboardFor(s, nm),
      trump: { suit: 'S', title: 'Spades', note: 'Always trump' },
      badges: s.opts.overtrickPenalty ? [`Penalty at +${s.opts.overtrickThreshold} over`] : [],
      status,
      prompt,
      score: {
        headers: ['Hand', ...[0, 1, 2, 3].map(nm)],
        rows: [...s.history.map((h, r) => [r + 1, ...h.map(fmt)]), ['Total', ...s.scores.map(fmt)]],
      },
      roundSummary: s.roundSummary?.map(l => l.replace(/#(\d)/g, (_, d) => nm(Number(d)))) ?? null,
      over: s.phase === 'over',
      result: s.tied?.length
        ? `${s.tied.map(nm).join(' and ')} tie with ${fmt(s.scores[s.tied[0]])} points!`
        : s.winner !== null
          ? `${nm(s.winner)} ${s.winReason}`
          : null,
      lastTrick: s.lastTrick,
      calls: s.calls,
      tricks: s.tricks,
      voids: announced,
    };
  },

  botAct: callBridgeBot,
};

function scoreboardFor(s: CallBridgeState, nm: (i: number) => string): Scoreboard {
  const o = s.opts;
  const best = Math.max(...s.scores);
  return {
    title: o.targetScore > 0 ? `Game to ${o.targetScore}` : `Hand ${Math.min(s.round + 1, o.rounds)} of ${o.rounds}`,
    lines: [0, 1, 2, 3].map(i => {
      const call = s.calls[i];
      const won = s.tricks[i];
      let bar: Scoreboard['lines'][number]['bar'];
      let detail = 'Calling…';
      if (call != null) {
        const over = o.overtrickPenalty && won >= call + o.overtrickThreshold;
        detail = over ? `Won ${won}, called ${call}: too many!` : `Won ${won} of ${call} called`;
        bar = { value: Math.min(won, call), max: call, tone: over ? 'bad' : won > call ? 'warn' : won === call ? 'good' : 'neutral' };
      }
      return { label: nm(i), seats: [i], total: fmt(s.scores[i]), detail, bar, leading: s.round > 0 && s.scores[i] === best && best !== 0 };
    }),
  };
}
