import { Card, SUITS, SUIT_NAME, SUIT_SYMBOL, Suit, cardLabel, makeDeck, rankOf, shuffle, sortHand, suitOf, Seed, dealRng } from '../../core/cards';
import { Play, trickWinner } from '../../core/trick';
import { Action, BaseView, GameEngine, NEXT, Prompt, PromptButton, ScoreLine, Scoreboard, Speech, Splash, TrumpInfo, BotLevel, teamName, withSpeech } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { ContractKind, RANKS_29, normalStrength, reverseStrength, sumPoints } from './rules';
import { twentyNineBot } from './bot';

export interface TwentyNineOptions {
  targetPoints: number;
  minBid: number;
  trumpRevealOptional: boolean;
  allowNoTrump: boolean;
  allowReverse: boolean;
  allowSeventh: boolean;
  allowPair: boolean;
  allowDouble: boolean;
  allowSingleHand: boolean;
  singleHandPoints: number;
  /** A player whose first 4 cards have no points (no J, 9, A or 10) may ask for a redeal. */
  redealNoPoints: boolean;
  /** First 4 cards are all four jacks: thrown in and redealt. */
  redealFourJacks: boolean;
  /** When trump is revealed and the bidder's opponents were dealt no trump at all: thrown in and redealt. */
  redealNoTrump: boolean;
  botLevel: BotLevel;
}

export interface TwentyNineState {
  opts: TwentyNineOptions;
  seed: Seed;
  dealNo: number;
  dealer: number;
  phase: 'askRedeal' | 'bid' | 'trump' | 'double' | 'single' | 'play' | 'trickDone' | 'thrownIn' | 'roundDone' | 'over';
  hands: Card[][];
  stock: Card[][];
  turn: number;
  bids: (number | 'pass' | null)[];
  highBid: number;
  bidder: number;
  kind: ContractKind | null;
  trump: Suit | null;
  trumpCard: Card | null;
  revealed: boolean;
  revealedBy: number | null;
  mustTrump: number | null;
  target: number;
  mult: number;
  doubleQueue: number[];
  doubleStage: 'double' | 'redouble';
  doubledBy: number | null;
  singleAnswers: (boolean | null)[];
  single: number | null;
  trick: Play[];
  tricksPlayed: number;
  points: number[];          // card points won per team this hand
  tricksWon: number[];       // per seat
  wonSinceReveal: boolean[]; // per team
  pairBy: number | null;
  scores: number[];          // game points per team
  history: { label: string; delta: number[] }[];
  lastTrick: Play[] | null;
  roundSummary: string[] | null;
  winnerTeam: number | null;
  log: string[];
  said?: Speech | null;
  /** Cards from finished tricks this hand (optional: rooms saved before it existed lack it). */
  played?: Card[];
  /** Players with no points in their first 4 cards: null = still to answer, true = asked for a redeal. */
  redealAsk?: (boolean | null)[] | null;
  /** Why the cards were thrown in (shown while they are dealt again). */
  thrownIn?: string | null;
  /** All 8 cards each player was dealt (for the no-trump redeal check). */
  dealt?: Card[][] | null;
}

export type TwentyNineView = BaseView & {
  bidder: number | null;
  highBid: number;
  target: number;
  kind: ContractKind | 'hidden' | null;
  knownTrump: Suit | null;
  revealed: boolean;
  teamPoints: number[];
  single: number | null;
  mult: number;
};

const team = (seat: number) => seat % 2;
const partner = (seat: number) => NEXT(seat, 2);
const isTrumpContract = (s: TwentyNineState) => (s.kind === 'suit' || s.kind === 'seventh') && s.single === null;
/** A contract the bidder keeps secret until someone calls for trump: a trump suit, No Trump or Reverse. */
const isHiddenContract = (s: TwentyNineState) => s.kind !== null && s.single === null;
/** Card order in force right now: Reverse only flips it once the contract has been revealed. */
const strengthOf = (s: TwentyNineState) => (s.kind === 'reverse' && s.revealed && s.single === null ? reverseStrength : normalStrength);
/** Trump that is in force for resolving tricks right now. */
const effectiveTrump = (s: TwentyNineState): Suit | null => (isTrumpContract(s) && s.revealed ? s.trump : null);

function deal(s: TwentyNineState): TwentyNineState {
  const deck = shuffle(makeDeck(RANKS_29), dealRng(s.seed, s.dealNo));
  const hands = [0, 1, 2, 3].map(i => deck.slice(i * 8, i * 8 + 4));
  const stock = [0, 1, 2, 3].map(i => deck.slice(i * 8 + 4, i * 8 + 8));
  const t: TwentyNineState = {
    ...s, dealNo: s.dealNo + 1, phase: 'bid', hands, stock, turn: NEXT(s.dealer), bids: [null, null, null, null],
    highBid: 0, bidder: -1, kind: null, trump: null, trumpCard: null, revealed: false, revealedBy: null, mustTrump: null,
    target: 0, mult: 1, doubleQueue: [], doubleStage: 'double', doubledBy: null, singleAnswers: [null, null, null, null],
    single: null, trick: [], tricksPlayed: 0, points: [0, 0], tricksWon: [0, 0, 0, 0], wonSinceReveal: [false, false],
    pairBy: null, lastTrick: null, roundSummary: null, log: [], played: [], redealAsk: null, thrownIn: null, dealt: null,
  };
  return checkDeal(t);
}

/** Redeal rules on the first 4 cards: all four jacks (automatic), or no points (that player may ask). */
function checkDeal(t: TwentyNineState): TwentyNineState {
  if (t.opts.redealFourJacks) {
    const j = t.hands.findIndex(h => h.filter(c => rankOf(c) === 11).length === 4);
    if (j >= 0) return { ...t, phase: 'thrownIn', thrownIn: `#${j} was dealt all four jacks` };
  }
  if (t.opts.redealNoPoints) {
    const ask = t.hands.map(h => (sumPoints(h) === 0 ? null : false));
    if (ask.some(x => x === null)) return { ...t, phase: 'askRedeal', redealAsk: ask };
  }
  return t;
}

function nextPlayer(s: TwentyNineState, seat: number): number {
  let n = NEXT(seat);
  if (s.single !== null && n === partner(s.single)) n = NEXT(n);
  return n;
}

function afterTrumpChosen(s: TwentyNineState): TwentyNineState {
  if (s.opts.allowDouble) {
    const q = [NEXT(s.bidder), NEXT(s.bidder, 3)];
    return { ...s, phase: 'double', doubleStage: 'double', doubleQueue: q, turn: q[0] };
  }
  return afterDouble(s);
}

/** The remaining 4 cards are dealt only after trump is chosen and doubling is settled. */
function dealRest(s: TwentyNineState): TwentyNineState {
  const hands = s.hands.map((h, i) => [...h, ...s.stock[i]]);
  const next: TwentyNineState = { ...s, hands, stock: [[], [], [], []], dealt: hands };
  if (s.kind !== 'seventh') return next;
  const card = hands[s.bidder][6];
  return { ...next, trump: suitOf(card), trumpCard: card };
}

function afterDouble(before: TwentyNineState): TwentyNineState {
  const s = dealRest(before);
  if (s.opts.allowSingleHand) return { ...s, phase: 'single', singleAnswers: [null, null, null, null], turn: -1 };
  return startPlay(s);
}

function startPlay(s: TwentyNineState): TwentyNineState {
  const leader = s.single !== null ? s.single : NEXT(s.dealer);
  return { ...s, phase: 'play', turn: leader, trick: [] };
}

function canReveal(s: TwentyNineState, seat: number): boolean {
  if (s.phase !== 'play' || s.turn !== seat || !isHiddenContract(s) || s.revealed || s.trick.length === 0) return false;
  const led = suitOf(s.trick[0].card);
  return !s.hands[seat].some(c => suitOf(c) === led);
}

function canPair(s: TwentyNineState, seat: number): boolean {
  if (!s.opts.allowPair || s.phase !== 'play' || s.turn !== seat || !isTrumpContract(s) || !s.revealed || s.pairBy !== null) return false;
  const h = s.hands[seat];
  return s.wonSinceReveal[team(seat)] && h.includes(s.trump + '13') && h.includes(s.trump + '12');
}

export function legalCards(s: TwentyNineState, seat: number): Card[] {
  if (s.phase !== 'play' || s.turn !== seat) return [];
  const hand = s.hands[seat];
  if (s.trick.length === 0) return hand;
  const led = suitOf(s.trick[0].card);
  const follow = hand.filter(c => suitOf(c) === led);
  if (follow.length) return follow;
  if (isHiddenContract(s)) {
    if (!s.revealed) return s.opts.trumpRevealOptional ? hand : [];
    // After calling for trump you must play one if you can (No Trump / Reverse: there is none).
    if (s.mustTrump === seat && isTrumpContract(s)) {
      const trumps = hand.filter(c => suitOf(c) === s.trump);
      if (trumps.length) return trumps;
    }
  }
  return hand;
}

function trumpInfo(s: TwentyNineState, seat: number, known: Suit | null): TrumpInfo | undefined {
  if (!s.kind || s.phase === 'bid' || s.phase === 'trump') return undefined;
  if (s.single !== null) return { suit: null, title: 'No trump', note: 'Single hand' };
  if (s.kind === 'nt' || s.kind === 'reverse') {
    const title = s.kind === 'nt' ? 'No trump' : 'Reverse';
    if (s.revealed) return { suit: null, title, note: s.kind === 'nt' ? 'Highest of the led suit wins' : 'No trump · 7 high, J low' };
    if (seat === s.bidder) return { suit: null, title, note: s.kind === 'nt' ? 'Hidden · only you know' : 'Hidden · 7 high once revealed' };
    return { suit: null, title: 'Hidden', note: 'Call for it when you can’t follow suit' };
  }
  if (known) return { suit: known, title: SUIT_NAME[known], note: s.revealed ? 'Revealed' : 'Hidden · only you know' };
  // Only the bidder may know a "seventh card" contract was chosen: everyone else sees the usual note.
  if (s.kind === 'seventh' && !s.trump && seat === s.bidder) return { suit: null, title: 'Hidden', note: 'Set by your 7th card' };
  return { suit: null, title: 'Hidden', note: 'Call for it when you can’t follow suit' };
}

/** Latest announcement for the middle of the table: the pair, else the trump reveal. */
function splashFor(s: TwentyNineState, seat: number, nm: (i: number) => string): Splash | null {
  if (!isHiddenContract(s) || !s.revealed || s.revealedBy === null) return null;
  const who = (i: number) => (i === seat ? 'You' : nm(i));
  if (s.kind === 'nt' || s.kind === 'reverse') {
    const nt = s.kind === 'nt';
    return {
      key: `reveal-${s.dealNo}`, label: 'Contract revealed', symbol: nt ? '∅' : '⇅', title: nt ? 'No trump' : 'Reverse: 7 high, J low',
      detail: `${who(s.revealedBy)} called for trump`, trump: true,
    };
  }
  if (!s.trump) return null;
  const sym = SUIT_SYMBOL[s.trump];
  const red = s.trump === 'H' || s.trump === 'D';
  if (s.pairBy !== null) {
    return {
      key: `pair-${s.dealNo}`, label: 'Pair (marriage)', symbol: sym, red, title: `K${sym} + Q${sym}`,
      detail: `${who(s.pairBy)} · bidders now need ${s.target}`,
    };
  }
  return {
    key: `reveal-${s.dealNo}`, label: 'Trump revealed', symbol: sym, red, title: SUIT_NAME[s.trump],
    detail: `${who(s.revealedBy)} called for it`, trump: true,
  };
}

function scoreRound(s: TwentyNineState, earlyFail = false): TwentyNineState {
  const summary: string[] = [];
  const delta = [0, 0];
  let label: string;
  if (s.single !== null) {
    const t = team(s.single);
    const ok = !earlyFail && s.tricksWon[s.single] === 8;
    delta[t] = ok ? s.opts.singleHandPoints : -s.opts.singleHandPoints;
    label = `Single (#${s.single})`;
    summary.push(`#${s.single} ${ok ? 'won all 8 tricks' : 'lost a trick'} playing single hand: ${teamName(t)} ${delta[t] > 0 ? '+' : ''}${delta[t]}`);
  } else {
    const t = team(s.bidder);
    const made = s.points[t] >= s.target;
    delta[t] = made ? s.mult : -s.mult;
    label = `${s.target}${s.mult === 2 ? ' ×2' : s.mult === 4 ? ' ×4' : ''} (#${s.bidder})`;
    summary.push(`#${s.bidder} bid ${s.highBid}${s.target !== s.highBid ? ` (target ${s.target} after pair)` : ''}${s.mult > 1 ? `, ${s.mult === 2 ? 'doubled' : 'redoubled'}` : ''}.`);
    summary.push(`${teamName(t)} took ${s.points[t]} points — ${made ? 'made it' : 'failed'}: ${delta[t] > 0 ? '+' : ''}${delta[t]}`);
    if (s.kind === 'nt') summary.push('The contract was No trump.');
    if (s.kind === 'reverse') summary.push('The contract was Reverse (7 high once revealed).');
    if (s.trump && s.kind !== 'nt' && s.kind !== 'reverse') summary.push(`Trump was ${SUIT_SYMBOL[s.trump]}${s.trumpCard ? ` (7th card ${cardLabel(s.trumpCard)})` : ''}.`);
  }
  const scores = s.scores.map((v, i) => v + delta[i]);
  let winnerTeam: number | null = null;
  if (scores.some(v => v >= s.opts.targetPoints)) winnerTeam = scores[0] >= s.opts.targetPoints ? 0 : 1;
  else if (scores.some(v => v <= -s.opts.targetPoints)) winnerTeam = scores[0] <= -s.opts.targetPoints ? 1 : 0;
  return {
    ...s, scores, history: [...s.history, { label, delta }], roundSummary: summary, winnerTeam,
    phase: winnerTeam !== null ? 'over' : 'roundDone', revealed: true,
  };
}

export const twentyNineEngine: GameEngine<TwentyNineState, TwentyNineOptions, TwentyNineView> = {
  id: 'twentynine',
  name: '29',
  defaultOptions: {
    targetPoints: 6, minBid: 16, trumpRevealOptional: true, allowNoTrump: true, allowReverse: true, allowSeventh: true,
    allowPair: true, allowDouble: true, allowSingleHand: true, singleHandPoints: 3,
    redealNoPoints: true, redealFourJacks: true, redealNoTrump: true, botLevel: 'normal',
  },
  optionFields: [
    { key: 'targetPoints', label: 'Game points to win (or lose)', type: 'number', min: 1, max: 20, group: 'Game' },
    { key: 'minBid', label: 'Minimum bid', type: 'number', min: 14, max: 20, group: 'Game' },
    { key: 'trumpRevealOptional', label: 'Calling for trump is optional when void', type: 'bool', group: 'Trump', help: 'Off = you must ask for trump when you can’t follow suit' },
    { key: 'allowSeventh', label: 'Seventh-card trump', type: 'bool', group: 'Trump', help: 'The bidder may let their 7th card decide trump' },
    { key: 'allowNoTrump', label: 'No Trump', type: 'bool', group: 'Special contracts', help: 'Highest card of the led suit wins' },
    { key: 'allowReverse', label: 'Reverse', type: 'bool', group: 'Special contracts', help: 'No trump; once revealed, 7 is high and J low; card points stay the same' },
    { key: 'allowPair', label: 'Pair / marriage', type: 'bool', group: 'Extras', help: 'K+Q of trump moves the target by 4' },
    { key: 'allowDouble', label: 'Double / redouble', type: 'bool', group: 'Extras', help: 'Decided on the first 4 cards' },
    { key: 'allowSingleHand', label: 'Single hand', type: 'bool', group: 'Extras', help: 'Win all 8 tricks alone, partner sits out' },
    { key: 'singleHandPoints', label: 'Single hand worth', type: 'number', min: 1, max: 6, group: 'Extras', showIf: { key: 'allowSingleHand', is: true } },
    { key: 'redealNoPoints', label: 'Redeal: no points in the first 4 cards', type: 'bool', group: 'Redeals', help: 'A player with no J, 9, A or 10 may ask for the cards to be dealt again' },
    { key: 'redealFourJacks', label: 'Redeal: all four jacks in the first 4 cards', type: 'bool', group: 'Redeals', help: 'The cards are thrown in and dealt again' },
    { key: 'redealNoTrump', label: 'Redeal: opponents have no trump', type: 'bool', group: 'Redeals', help: 'When trump is revealed, if the bidder’s opponents were dealt no trump card at all, the hand is thrown in' },
    BOT_LEVEL_FIELD,
  ],

  init(opts, seed) {
    return deal({
      opts, seed, dealNo: 0, dealer: 0, scores: [0, 0], history: [], winnerTeam: null,
    } as unknown as TwentyNineState);
  },

  apply(s, seat, a: Action) {
    const res = withSpeech(apply29(s, seat, a), s, seat, speechFor(s, a));
    // Everyone has answered and someone plays a single hand: only now does the table hear it.
    if (!('error' in res) && a.type === 'single' && s.single === null && res.state.single !== null) {
      return { state: { ...res.state, said: { seat: res.state.single, text: 'Single hand!', n: (s.said?.n ?? 0) + 1 } } };
    }
    return res;
  },

  pending(s) {
    if (s.phase === 'single') return [0, 1, 2, 3].filter(i => s.singleAnswers[i] === null);
    if (s.phase === 'askRedeal') return [0, 1, 2, 3].filter(i => s.redealAsk?.[i] === null);
    if (['bid', 'trump', 'double', 'play'].includes(s.phase)) return [s.turn];
    return [];
  },

  systemStep(s) {
    if (s.phase === 'trickDone') {
      const w = trickWinner(s.trick, effectiveTrump(s), strengthOf(s));
      const points = s.points.slice();
      points[team(w)] += sumPoints(s.trick.map(p => p.card));
      const tricksWon = s.tricksWon.slice();
      tricksWon[w]++;
      const wonSinceReveal = s.wonSinceReveal.slice();
      if (s.revealed) wonSinceReveal[team(w)] = true;
      let next: TwentyNineState = {
        ...s, points, tricksWon, wonSinceReveal, lastTrick: s.trick, played: [...(s.played ?? []), ...s.trick.map(p => p.card)], trick: [], turn: w, mustTrump: null,
        tricksPlayed: s.tricksPlayed + 1, phase: 'play',
      };
      if (s.single !== null && w !== s.single) next = scoreRound(next, true);
      else if (next.tricksPlayed === 8) next = scoreRound(next);
      return { state: next, delay: 1300 };
    }
    if (s.phase === 'roundDone') return { state: deal({ ...s, dealer: NEXT(s.dealer) }), delay: 7000 };
    // Thrown in: the same dealer deals again, nobody scores.
    if (s.phase === 'thrownIn') return { state: deal(s), delay: 3500 };
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    const fix = (l: string) => l.replace(/#(\d)/g, (_, d) => nm(Number(d)));
    const o = s.opts;
    let prompt: Prompt | null = null;
    let status = '';
    const turnName = s.turn === seat ? 'You' : nm(s.turn);
    switch (s.phase) {
      case 'askRedeal': {
        const mine = s.redealAsk?.[seat] === null;
        status = mine ? 'No points in your cards' : 'Waiting for a redeal decision…';
        if (mine)
          prompt = {
            title: 'Your 4 cards have no points (no J, 9, A or 10). Throw them in and deal again?',
            buttons: [
              { label: 'Redeal', action: { type: 'redeal', yes: true }, primary: true },
              { label: 'Play on', action: { type: 'redeal', yes: false } },
            ],
          };
        break;
      }
      case 'thrownIn':
        status = `Cards thrown in: ${fix(s.thrownIn ?? '')} — dealing again…`;
        break;
      case 'bid': {
        status = s.turn === seat ? 'Your bid' : `${nm(s.turn)} is bidding…`;
        if (s.turn === seat) {
          const buttons: PromptButton[] = [{ label: 'Pass', action: { type: 'passBid' } }];
          for (let n = Math.max(o.minBid, s.highBid + 1); n <= 28; n++) buttons.push({ label: String(n), action: { type: 'bid', n } });
          prompt = { title: s.highBid ? `Highest bid: ${s.highBid} by ${nm(s.bidder)}. Bid higher or pass.` : 'Open the bidding or pass', buttons };
        }
        break;
      }
      case 'trump': {
        status = s.turn === seat ? 'Choose the contract' : `${nm(s.bidder)} is choosing trump…`;
        if (seat === s.bidder) {
          const buttons: PromptButton[] = SUITS.map(x => ({ label: `${SUIT_SYMBOL[x]} ${SUIT_NAME[x]}`, action: { type: 'trump', choice: x } }));
          if (o.allowSeventh) buttons.push({ label: '7th card', action: { type: 'trump', choice: 'seventh' } });
          if (o.allowNoTrump) buttons.push({ label: 'No Trump', action: { type: 'trump', choice: 'nt' } });
          if (o.allowReverse) buttons.push({ label: 'Reverse', action: { type: 'trump', choice: 'reverse' } });
          prompt = { title: `You won the bid at ${s.highBid}. Pick trump or a special contract. It stays hidden until someone calls for trump.`, buttons };
        }
        break;
      }
      case 'double': {
        const stage = s.doubleStage;
        status = s.turn === seat ? (stage === 'double' ? 'Double?' : 'Redouble?') : `${nm(s.turn)} is deciding to ${stage}…`;
        if (s.turn === seat)
          prompt = {
            title:
              (stage === 'double' ? `${nm(s.bidder)} bid ${s.highBid}. Double it?` : `${nm(s.doubledBy!)} doubled. Redouble?`) +
              ' (decided on your first 4 cards; the other 4 come next)',
            buttons: [
              { label: stage === 'double' ? 'Double' : 'Redouble', action: { type: 'double' }, primary: true },
              { label: 'No', action: { type: 'noDouble' } },
            ],
          };
        break;
      }
      case 'single': {
        status = s.singleAnswers[seat] === null ? 'Declare single hand?' : 'Waiting for others…';
        if (s.singleAnswers[seat] === null)
          prompt = {
            title: `Single hand: win all 8 tricks alone (no trump, partner sits out) for ±${o.singleHandPoints}?`,
            buttons: [
              { label: 'No', action: { type: 'single', yes: false }, primary: true },
              { label: 'Single hand!', action: { type: 'single', yes: true } },
            ],
          };
        break;
      }
      case 'play': {
        const legal = legalCards(s, seat);
        const buttons: PromptButton[] = [];
        if (canReveal(s, seat)) buttons.push({ label: 'Call for trump', action: { type: 'reveal' }, primary: legal.length === 0 });
        if (canPair(s, seat)) buttons.push({ label: 'Show pair (K+Q)', action: { type: 'pair' }, primary: true });
        if (buttons.length)
          prompt = { title: legal.length === 0 ? 'You cannot follow suit — call for trump.' : canReveal(s, seat) ? 'Can’t follow suit: discard, or call for trump' : 'You hold the trump pair', buttons };
        status = s.turn === seat ? 'Your turn' : `${turnName}'s turn`;
        break;
      }
      case 'trickDone':
        status = `${nm(trickWinner(s.trick, effectiveTrump(s), strengthOf(s)))} wins the trick`;
        break;
      case 'roundDone':
        status = 'Hand over — next hand starting…';
        break;
    }

    const knownTrump = isTrumpContract(s) && (s.revealed || seat === s.bidder) ? s.trump : null;
    const badges: string[] = [];
    if (s.bidder >= 0 && s.phase !== 'bid') {
      badges.push(`Bid ${s.highBid} · ${nm(s.bidder)} (${teamName(team(s.bidder))})`);
      if (s.target !== s.highBid && s.target) badges.push(`Target ${s.target} after pair`);
      if (s.mult > 1) badges.push(s.mult === 2 ? 'Doubled ×2' : 'Redoubled ×4');
      if (s.single !== null) badges.push(`Single hand: ${nm(s.single)}`);
    }

    const seatInfo = [0, 1, 2, 3].map(i => {
      const parts = [teamName(team(i))];
      if (s.phase === 'bid') parts.push(s.bids[i] === 'pass' ? 'Pass' : s.bids[i] ? `Bid ${s.bids[i]}` : '');
      else parts.push(`${s.tricksWon[i]} tricks`);
      if (i === s.bidder && s.phase !== 'bid') parts.push('Bidder');
      if (i === s.dealer) parts.push('Dealer');
      return parts.filter(Boolean).join(' · ');
    });

    // Scoreboard: game points, and this hand's card points against what each side needs.
    const contractSet = s.bidder >= 0 && s.phase !== 'bid' && s.phase !== 'trump';
    const signed = (v: number) => (v > 0 ? `+${v}` : String(v));
    const scoreboard: Scoreboard = {
      title: `Game to ±${o.targetPoints}`,
      lines: [0, 1].map((t): ScoreLine => {
        const line: ScoreLine = {
          label: teamName(t),
          members: `${nm(t)} & ${nm(t + 2)}`,
          seats: [t, t + 2],
          total: signed(s.scores[t]),
          leading: s.scores[t] > s.scores[1 - t],
        };
        if (!contractSet) return line;
        if (s.single !== null) {
          const mine = team(s.single) === t;
          const won = s.tricksWon[s.single];
          line.detail = mine ? `Single hand: ${won} of 8 tricks` : 'Stop the single hand: win any trick';
          if (mine) line.bar = { value: won, max: 8, tone: 'good' };
          return line;
        }
        const pts = s.points[t];
        // The bidders need the target; the other side beats the bid with 29 − target.
        const need = team(s.bidder) === t ? s.target : 29 - s.target;
        const done = pts >= need;
        line.detail = team(s.bidder) === t ? `${pts} of ${need} card points to make the bid` : `${pts} of ${need} card points to beat the bid`;
        line.bar = { value: Math.min(pts, need), max: need, tone: done ? 'good' : 'neutral' };
        return line;
      }),
    };

    let result: string | null = null;
    if (s.phase === 'over' && s.winnerTeam !== null) {
      const w = s.winnerTeam;
      result = `${teamName(w)} (${nm(w)} & ${nm(w + 2)}) wins the game ${s.scores[0]} : ${s.scores[1]}!`;
    }
    const sortStrength = strengthOf(s); // sorting by the reversed order would give a hidden Reverse away

    return {
      game: 'twentynine',
      seat,
      phase: s.phase,
      hand: sortHand(s.hands[seat] ?? [], sortStrength),
      legal: legalCards(s, seat),
      handCounts: s.hands.map(h => h.length),
      trick: s.trick,
      trickWinner: s.phase === 'trickDone' ? trickWinner(s.trick, effectiveTrump(s), strengthOf(s)) : null,
      turn: ['bid', 'trump', 'double', 'play'].includes(s.phase) ? s.turn : null,
      sitOut: s.single !== null ? partner(s.single) : null,
      seatInfo,
      badges,
      status,
      prompt,
      score: {
        headers: ['Hand', `${teamName(0)} (${nm(0)} & ${nm(2)})`, `${teamName(1)} (${nm(1)} & ${nm(3)})`],
        rows: [...s.history.map(h => [fix(h.label), h.delta[0] || '', h.delta[1] || '']), ['Total', s.scores[0], s.scores[1]]],
      },
      scoreboard,
      trump: trumpInfo(s, seat, knownTrump),
      splash:
        s.phase === 'thrownIn' && s.thrownIn
          ? { key: `thrown-${s.dealNo}`, label: 'Redeal', symbol: '↻', title: 'Cards thrown in', detail: fix(s.thrownIn) }
          : splashFor(s, seat, nm),
      speech: s.said ?? null,
      roundSummary: s.roundSummary ? [...s.roundSummary, ...s.log].map(fix) : null,
      over: s.phase === 'over',
      result,
      lastTrick: s.lastTrick,
      bidder: s.bidder >= 0 ? s.bidder : null,
      highBid: s.highBid,
      target: s.target,
      kind: s.kind === null || s.revealed || seat === s.bidder || s.single !== null ? s.kind : 'hidden',
      knownTrump,
      revealed: s.revealed,
      teamPoints: s.points,
      played: [...(s.played ?? []), ...s.trick.map(p => p.card)],
      single: s.single,
      mult: s.mult,
    };
  },

  botAct: twentyNineBot,
};

export { rankOf };

function apply29(s: TwentyNineState, seat: number, a: Action): { state: TwentyNineState } | { error: string } {
  switch (a.type) {
    case 'bid':
    case 'passBid': {
      if (s.phase !== 'bid' || s.turn !== seat) return { error: 'Not your turn to bid' };
      const bids = s.bids.slice();
      let { highBid, bidder } = s;
      if (a.type === 'bid') {
        const n = Number(a.n);
        if (!Number.isInteger(n) || n < Math.max(s.opts.minBid, highBid + 1) || n > 28) return { error: 'Invalid bid' };
        bids[seat] = n;
        highBid = n;
        bidder = seat;
      } else bids[seat] = 'pass';
      const passed = bids.filter(b => b === 'pass').length;
      if (passed === 4) return { state: deal({ ...s, dealer: NEXT(s.dealer) }) }; // everyone passed: redeal
      if (passed === 3 && highBid > 0) return { state: { ...s, bids, highBid, bidder, phase: 'trump', turn: bidder } };
      let t = NEXT(seat);
      while (bids[t] === 'pass') t = NEXT(t);
      return { state: { ...s, bids, highBid, bidder, turn: t } };
    }
    case 'trump': {
      if (s.phase !== 'trump' || seat !== s.bidder) return { error: 'Not your choice' };
      const c = a.choice as string;
      const o = s.opts;
      const valid = (SUITS as string[]).includes(c) || (c === 'seventh' && o.allowSeventh) || (c === 'nt' && o.allowNoTrump) || (c === 'reverse' && o.allowReverse);
      if (!valid) return { error: 'Invalid contract' };
      let next: TwentyNineState = { ...s, target: s.highBid, mult: 1 };
      // Seventh card: the trump is the suit of the bidder's 7th card, known once the rest are dealt.
      if (c === 'nt' || c === 'reverse' || c === 'seventh') next = { ...next, kind: c, trump: null };
      else next = { ...next, kind: 'suit', trump: c as Suit };
      return { state: afterTrumpChosen(next) };
    }
    case 'double':
    case 'noDouble': {
      if (s.phase !== 'double' || s.turn !== seat) return { error: 'Not your turn' };
      if (s.doubleStage === 'double') {
        if (a.type === 'double') return { state: { ...s, mult: 2, doubledBy: seat, doubleStage: 'redouble', doubleQueue: [s.bidder], turn: s.bidder } };
        const q = s.doubleQueue.slice(1);
        return { state: q.length ? { ...s, doubleQueue: q, turn: q[0] } : afterDouble(s) };
      }
      return { state: afterDouble({ ...s, mult: a.type === 'double' ? 4 : 2 }) };
    }
    case 'single': {
      if (s.phase !== 'single' || s.singleAnswers[seat] !== null) return { error: 'Already answered' };
      const ans = s.singleAnswers.slice();
      ans[seat] = !!a.yes;
      if (ans.some(x => x === null)) return { state: { ...s, singleAnswers: ans } };
      let single: number | null = null;
      for (let i = 1; i <= 4; i++) {
        const p = NEXT(s.dealer, i);
        if (ans[p]) { single = p; break; }
      }
      return { state: startPlay({ ...s, singleAnswers: ans, single, mult: single !== null ? 1 : s.mult }) };
    }
    case 'redeal': {
      if (s.phase !== 'askRedeal' || s.redealAsk?.[seat] !== null) return { error: 'There is nothing to answer' };
      if (a.yes) return { state: { ...s, phase: 'thrownIn', thrownIn: `#${seat} had no points and asked for a redeal` } };
      const ask = s.redealAsk!.slice();
      ask[seat] = false;
      return { state: { ...s, redealAsk: ask, phase: ask.some(x => x === null) ? 'askRedeal' : 'bid' } };
    }
    case 'reveal': {
      if (!canReveal(s, seat)) return { error: 'You cannot call for trump now' };
      const next: TwentyNineState = { ...s, revealed: true, revealedBy: seat, mustTrump: seat, log: [...s.log, `#${seat} called for trump`] };
      // The bidder's opponents were dealt no trump at all: the hand is thrown in.
      if (s.opts.redealNoTrump && isTrumpContract(next) && next.trump && next.dealt) {
        const opp = [0, 1, 2, 3].filter(i => team(i) !== team(s.bidder));
        if (opp.every(i => !next.dealt![i].some(c => suitOf(c) === next.trump))) {
          return { state: { ...next, phase: 'thrownIn', thrownIn: `Trump is ${SUIT_NAME[next.trump]} and #${opp[0]} and #${opp[1]} were dealt none` } };
        }
      }
      return { state: next };
    }
    case 'pair': {
      if (!canPair(s, seat)) return { error: 'You cannot declare a pair now' };
      // In the declaring side's favour: down 4 for the bidders (not below 16, and never up if the bid
      // was already lower), up 4 against them (at most 28).
      const target = team(seat) === team(s.bidder) ? Math.max(Math.min(16, s.target), s.target - 4) : Math.min(28, s.target + 4);
      return { state: { ...s, pairBy: seat, target, log: [...s.log, `#${seat} declared a pair`] } };
    }
    case 'play': {
      if (s.phase !== 'play' || s.turn !== seat) return { error: 'Not your turn' };
      if (!legalCards(s, seat).includes(a.card)) return { error: canReveal(s, seat) && !s.opts.trumpRevealOptional ? 'You must call for trump first' : 'You cannot play that card' };
      const hands = s.hands.slice();
      hands[seat] = hands[seat].filter(c => c !== a.card);
      const trick = [...s.trick, { seat, card: a.card }];
      const size = s.single !== null ? 3 : 4;
      if (trick.length === size) return { state: { ...s, hands, trick, phase: 'trickDone' } };
      return { state: { ...s, hands, trick, turn: nextPlayer(s, seat) } };
    }
  }
  return { error: 'Unknown action' };
}

/** What a seat says out loud for an action (shown as a speech bubble). The trump choice stays secret. */
function speechFor(s: TwentyNineState, a: Action): string | null {
  switch (a.type) {
    case 'bid':
      return String(Number(a.n)); // only used once the bid is accepted, so this is the checked whole number
    case 'passBid':
      return 'Pass';
    case 'double':
      return s.doubleStage === 'redouble' ? 'Redouble!' : 'Double!';
    case 'noDouble':
      return s.doubleStage === 'redouble' ? 'No redouble' : 'No double';
    // Single hand answers are given at the same time: announced only once all are in (see apply).
    default:
      return null;
  }
}
