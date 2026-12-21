import { Card, Suit, FULL_RANKS, deriveSeed, makeDeck, mulberry32, rankOf, shuffle, sortHand, suitOf, cardLabel } from '../../core/cards';
import { Play, trickWinner } from '../../core/trick';
import { Action, BaseView, BotLevel, GameEngine, NEXT, Prompt, Scoreboard } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { heartsBot } from './bot';

export interface HeartsOptions {
  targetScore: number;
  jackOfDiamonds: boolean;
  passing: boolean;
  /** Q♠ can't be thrown on another suit until hearts are broken. */
  queenAfterBroken: boolean;
  /** Passing the Q♠ needs another spade to go with it (no other spade: keep the queen). */
  queenPassWithSpade: boolean;
  botLevel: BotLevel;
}

export type PassDir = 'left' | 'right' | 'across' | 'none';

export interface HeartsState {
  opts: HeartsOptions;
  seed: number;
  round: number;
  phase: 'pass' | 'play' | 'trickDone' | 'roundDone' | 'over';
  hands: Card[][];
  passes: (Card[] | null)[];
  received: Card[][];
  trick: Play[];
  turn: number;
  taken: Card[][];
  tricksWon: number[];
  heartsBroken: boolean;
  /** Who played the first heart this hand (optional: rooms saved before this field existed lack it). */
  brokenBy?: number | null;
  /** Cards from finished tricks this hand (optional: rooms saved before it existed lack it). */
  played?: Card[];
  firstTrick: boolean;
  scores: number[];
  history: number[][];
  lastTrick: Play[] | null;
  roundSummary: string[] | null;
}

export interface HeartsView extends BaseView {
  passDir: PassDir;
  heartsBroken: boolean;
  received: Card[];
  livePoints: number[];
  /** The Q♠ may only be passed together with another spade. */
  queenPassWithSpade: boolean;
}

const strength = (c: Card) => rankOf(c);
/** Hearts sit at the right end of the hand, with colours alternating: ♠ ♦ ♣ ♥. */
const HAND_ORDER: Suit[] = ['S', 'D', 'C', 'H'];
const isPointCard = (c: Card, o: HeartsOptions) => suitOf(c) === 'H' || c === 'S12';

export function passDir(round: number, opts: HeartsOptions): PassDir {
  if (!opts.passing) return 'none';
  return (['left', 'right', 'across', 'none'] as PassDir[])[round % 4];
}
const PASS_OFFSET: Record<PassDir, number> = { left: 1, right: 3, across: 2, none: 0 };

/** Why a choice of 3 cards to pass breaks the rules, or null if it is fine. */
export function passProblem(cards: Card[], hand: Card[], o: HeartsOptions): string | null {
  if (!o.queenPassWithSpade || !cards.includes('S12')) return null;
  if (cards.some(c => c !== 'S12' && suitOf(c) === 'S')) return null;
  return hand.some(c => c !== 'S12' && suitOf(c) === 'S')
    ? 'If you pass the Q♠, pass another spade with it'
    : 'You can’t pass the Q♠ without another spade, so keep it';
}

export function cardPoints(cards: Card[], o: HeartsOptions): number {
  let p = 0;
  for (const c of cards) {
    if (suitOf(c) === 'H') p += 1;
    if (c === 'S12') p += 13;
    if (o.jackOfDiamonds && c === 'D11') p -= 10;
  }
  return p;
}

function deal(s: HeartsState): HeartsState {
  const deck = shuffle(makeDeck(FULL_RANKS), mulberry32(deriveSeed(s.seed, s.round)));
  const hands = [0, 1, 2, 3].map(i => deck.slice(i * 13, i * 13 + 13));
  const base: HeartsState = {
    ...s,
    hands,
    passes: [null, null, null, null],
    received: [[], [], [], []],
    trick: [],
    taken: [[], [], [], []],
    tricksWon: [0, 0, 0, 0],
    heartsBroken: false,
    brokenBy: null,
    played: [],
    firstTrick: true,
    lastTrick: null,
    roundSummary: null,
  };
  if (passDir(s.round, s.opts) === 'none') return startPlay(base);
  return { ...base, phase: 'pass', turn: -1 };
}

function startPlay(s: HeartsState): HeartsState {
  const leader = s.hands.findIndex(h => h.includes('C2'));
  return { ...s, phase: 'play', turn: leader };
}

export function legalCards(s: HeartsState, seat: number): Card[] {
  if (s.phase !== 'play' || s.turn !== seat) return [];
  const hand = s.hands[seat];
  if (s.trick.length === 0) {
    if (s.firstTrick) return hand.filter(c => c === 'C2');
    if (!s.heartsBroken) {
      const nonHearts = hand.filter(c => suitOf(c) !== 'H');
      if (nonHearts.length) return nonHearts;
    }
    return hand;
  }
  const led = suitOf(s.trick[0].card);
  const follow = hand.filter(c => suitOf(c) === led);
  if (follow.length) return follow;
  if (s.firstTrick) {
    const safe = hand.filter(c => !isPointCard(c, s.opts));
    if (safe.length) return safe;
  }
  if (s.opts.queenAfterBroken && !s.heartsBroken) {
    const noQueen = hand.filter(c => c !== 'S12');
    if (noQueen.length) return noQueen;
  }
  return hand;
}

function scoreRound(s: HeartsState): HeartsState {
  const pts = s.taken.map(t => cardPoints(t, s.opts));
  const summary: string[] = [];
  const raw = s.taken.map(t => t.filter(c => suitOf(c) === 'H').length + (t.includes('S12') ? 13 : 0));
  const shooter = raw.findIndex(p => p === 26);
  let roundPts = pts;
  if (shooter >= 0) {
    roundPts = pts.map((p, i) => (i === shooter ? p - 26 : p + 26));
    summary.push(`#${shooter} shot the moon! Everyone else takes 26.`);
  }
  const scores = s.scores.map((v, i) => v + roundPts[i]);
  const history = [...s.history, roundPts];
  roundPts.forEach((p, i) => summary.push(`#${i}: ${p >= 0 ? '+' : ''}${p} (total ${scores[i]})`));
  const over = Math.max(...scores) >= s.opts.targetScore;
  return { ...s, scores, history, roundSummary: summary, phase: over ? 'over' : 'roundDone' };
}

export const heartsEngine: GameEngine<HeartsState, HeartsOptions, HeartsView> = {
  id: 'hearts',
  name: 'Hearts',
  defaultOptions: { targetScore: 100, jackOfDiamonds: false, passing: true, queenAfterBroken: true, queenPassWithSpade: true, botLevel: 'normal' },
  optionFields: [
    { key: 'targetScore', label: 'Game ends at', type: 'number', min: 25, max: 500, step: 25, group: 'Game', help: 'When someone reaches this, the lowest score wins' },
    { key: 'passing', label: 'Pass 3 cards before each hand', type: 'bool', group: 'Game', help: 'Left, right, across, then hold' },
    { key: 'queenPassWithSpade', label: 'Q♠ can only be passed with another spade', type: 'bool', group: 'Game', help: 'With no other spade to send along, you keep the Q♠', showIf: { key: 'passing', is: true } },
    { key: 'queenAfterBroken', label: 'Q♠ can’t be discarded until hearts are broken', type: 'bool', group: 'Rules', help: 'When you can’t follow suit, you may only throw the Q♠ once a heart has been played' },
    { key: 'jackOfDiamonds', label: 'Jack of Diamonds counts −10', type: 'bool', group: 'Rules' },
    BOT_LEVEL_FIELD,
  ],

  init(opts, seed) {
    const s: HeartsState = {
      opts, seed, round: 0, phase: 'pass', hands: [], passes: [], received: [], trick: [], turn: -1,
      taken: [], tricksWon: [], heartsBroken: false, firstTrick: true, scores: [0, 0, 0, 0], history: [],
      lastTrick: null, roundSummary: null,
    };
    return deal(s);
  },

  apply(s, seat, a: Action) {
    if (a.type === 'pass') {
      if (s.phase !== 'pass') return { error: 'Not passing now' };
      if (s.passes[seat]) return { error: 'Already passed' };
      const cards: Card[] = a.cards;
      if (!Array.isArray(cards) || cards.length !== 3 || new Set(cards).size !== 3 || !cards.every(c => s.hands[seat].includes(c)))
        return { error: 'Choose exactly 3 cards from your hand' };
      const problem = passProblem(cards, s.hands[seat], s.opts);
      if (problem) return { error: problem };
      const passes = s.passes.slice();
      passes[seat] = cards;
      let next: HeartsState = { ...s, passes };
      if (passes.every(p => p)) {
        const off = PASS_OFFSET[passDir(s.round, s.opts)];
        const hands = s.hands.map((h, i) => h.filter(c => !passes[i]!.includes(c)));
        const received: Card[][] = [[], [], [], []];
        passes.forEach((p, i) => {
          hands[NEXT(i, off)].push(...p!);
          received[NEXT(i, off)] = p!;
        });
        next = startPlay({ ...next, hands, received });
      }
      return { state: next };
    }
    if (a.type === 'play') {
      if (s.phase !== 'play' || s.turn !== seat) return { error: 'Not your turn' };
      if (!legalCards(s, seat).includes(a.card)) return { error: 'You cannot play that card' };
      const hands = s.hands.slice();
      hands[seat] = hands[seat].filter(c => c !== a.card);
      const trick = [...s.trick, { seat, card: a.card }];
      const breaks = !s.heartsBroken && suitOf(a.card) === 'H';
      const heartsBroken = s.heartsBroken || breaks;
      const brokenBy = breaks ? seat : s.brokenBy ?? null;
      if (trick.length === 4) return { state: { ...s, hands, trick, heartsBroken, brokenBy, phase: 'trickDone' } };
      return { state: { ...s, hands, trick, heartsBroken, brokenBy, turn: NEXT(seat) } };
    }
    return { error: 'Unknown action' };
  },

  pending(s) {
    if (s.phase === 'pass') return [0, 1, 2, 3].filter(i => !s.passes[i]);
    if (s.phase === 'play') return [s.turn];
    return [];
  },

  systemStep(s) {
    if (s.phase === 'trickDone') {
      const w = trickWinner(s.trick, null, strength);
      const taken = s.taken.slice();
      taken[w] = [...taken[w], ...s.trick.map(p => p.card).filter(c => isPointCard(c, s.opts) || c === 'D11')];
      const tricksWon = s.tricksWon.slice();
      tricksWon[w]++;
      let next: HeartsState = { ...s, taken, tricksWon, lastTrick: s.trick, played: [...(s.played ?? []), ...s.trick.map(p => p.card)], trick: [], firstTrick: false, turn: w, phase: 'play' };
      if (next.hands.every(h => h.length === 0)) next = scoreRound(next);
      return { state: next, delay: 1200 };
    }
    if (s.phase === 'roundDone') return { state: deal({ ...s, round: s.round + 1 }), delay: 6000 };
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const dir = passDir(s.round, s.opts);
    const live = s.taken.map(t => cardPoints(t, s.opts));
    let prompt: Prompt | null = null;
    if (s.phase === 'pass' && !s.passes[seat])
      prompt = {
        title: `Choose 3 cards to pass ${dir}` + (s.opts.queenPassWithSpade && s.hands[seat].includes('S12') ? ' (the Q♠ may only go with another spade)' : ''),
        buttons: [], select: { count: 3, label: `Pass ${dir}`, actionType: 'pass' } };
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    let status = '';
    if (s.phase === 'pass') status = s.passes[seat] ? 'Waiting for others to pass…' : `Pass 3 cards ${dir}`;
    else if (s.phase === 'play') status = s.turn === seat ? 'Your turn' : `${nm(s.turn)}'s turn`;
    else if (s.phase === 'trickDone') status = `${nm(trickWinner(s.trick, null, strength))} takes the trick`;
    else if (s.phase === 'roundDone') status = 'Hand over — next hand starting…';
    let result: string | null = null;
    if (s.phase === 'over') {
      const min = Math.min(...s.scores);
      result = `${s.scores.map((v, i) => (v === min ? nm(i) : null)).filter(Boolean).join(' & ')} wins with ${min} points!`;
    }
    const fix = (line: string) => line.replace(/#(\d)/g, (_, d) => nm(Number(d)));
    const low = Math.min(...s.scores);
    const scoreboard: Scoreboard = {
      title: `Game to ${s.opts.targetScore} · lowest wins`,
      lines: [0, 1, 2, 3].map(i => {
        const hearts = s.taken[i].filter(c => suitOf(c) === 'H').length;
        const queen = s.taken[i].includes('S12');
        const parts = [`${hearts} ♥`];
        if (queen) parts.push('Q♠');
        if (s.opts.jackOfDiamonds && s.taken[i].includes('D11')) parts.push('J♦ −10');
        return {
          label: nm(i),
          seats: [i],
          total: String(s.scores[i]),
          detail: `This hand: ${live[i]} (${parts.join(' · ')})`,
          bar: { value: Math.max(0, live[i]), max: 26, tone: 'bad' },
          leading: s.history.length > 0 && s.scores[i] === low,
        };
      }),
    };
    return {
      game: 'hearts',
      seat,
      phase: s.phase,
      hand: sortHand(s.hands[seat] ?? [], strength, HAND_ORDER),
      legal: legalCards(s, seat),
      handCounts: s.hands.map(h => h.length),
      trick: s.trick,
      trickWinner: s.phase === 'trickDone' ? trickWinner(s.trick, null, strength) : null,
      turn: s.phase === 'play' ? s.turn : null,
      sitOut: null,
      seatInfo: [0, 1, 2, 3].map(i => `${live[i]} pts this hand`),
      scoreboard,
      badges: [dir === 'none' ? 'No pass this hand' : `Pass ${dir}`, s.heartsBroken ? 'Hearts broken' : 'Hearts not broken'],
      status,
      prompt,
      score: {
        headers: ['Hand', ...[0, 1, 2, 3].map(nm)],
        rows: [...s.history.map((h, r) => [r + 1, ...h]), ['Total', ...s.scores]],
      },
      roundSummary: s.roundSummary?.map(fix) ?? null,
      over: s.phase === 'over',
      result,
      lastTrick: s.lastTrick,
      passDir: dir,
      heartsBroken: s.heartsBroken,
      received: s.phase === 'play' && s.tricksWon.every(t => t === 0) ? s.received[seat] ?? [] : [],
      livePoints: live,
      queenPassWithSpade: !!s.opts.queenPassWithSpade,
      played: [...(s.played ?? []), ...s.trick.map(p => p.card)],
      splash:
        s.heartsBroken && s.brokenBy != null
          ? {
              key: `broken-${s.round}`, label: 'Hearts broken', symbol: '♥', red: true, title: 'Hearts can be led',
              detail: `${s.brokenBy === seat ? 'You' : nm(s.brokenBy)} played the first heart`,
            }
          : null,
    };
  },

  botAct: heartsBot,
};

export { cardLabel };
