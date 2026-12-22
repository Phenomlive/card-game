import { Card, Seed, Suit } from './cards';
import { Play } from './trick';

export type GameId = 'hearts' | 'callbridge' | 'twentynine' | 'bridge' | 'rummy500' | 'holdem';
export type Action = { type: string; [k: string]: any };

export interface PromptButton { label: string; action: Action; primary?: boolean }
export interface Prompt {
  title: string;
  buttons: PromptButton[];
  /** Ask the player to select `count` cards from their hand, then send {type: actionType, cards}. */
  select?: { count: number; label: string; actionType: string };
  /**
   * Show the buttons as a bidding box: a row of levels, then the strains of the chosen level.
   * Bid buttons carry {type: 'bid', level, strain}; the others (Pass, Double, Redouble) sit below.
   */
  bidBox?: boolean;
}

/** Everything a single seat is allowed to see. Display-ready so the UI can stay generic. */
export interface BaseView {
  game: GameId;
  seat: number;
  phase: string;
  hand: Card[];
  legal: Card[];               // cards this seat may play right now
  handCounts: number[];
  trick: Play[];
  trickWinner: number | null;  // set while a finished trick is shown
  turn: number | null;
  sitOut: number | null;       // seat not playing this hand (29 single hand)
  seatInfo: string[];          // one short line per seat (calls, tricks, etc.)
  badges: string[];            // e.g. "Trump: ♠", "Bid 18 (Team A)"
  status: string;              // whose turn / what is happening
  prompt: Prompt | null;
  score: { headers: string[]; rows: (string | number)[][] };
  roundSummary: string[] | null;
  over: boolean;
  result: string | null;
  lastTrick: Play[] | null;
  /** Turn clock, added by the runner: seats on the clock and ms left (relative, so clock skew does not matter). */
  timer?: { seats: number[]; endsIn: number; total: number };
  /** Always-visible score summary: game totals plus progress in the current hand. */
  scoreboard?: Scoreboard;
  /** What this seat knows about trump. Absent = the game has no trump (Hearts) or none is set yet. */
  trump?: TrumpInfo;
  /** Suits each seat has announced it holds none of ("♥ off"); shown as chips at the seats. */
  offSuits?: Suit[][];
  /** Latest table moment to announce; see Splash. */
  splash?: Splash | null;
  /** The latest thing a player said (a bid, call, pass, double), shown as a speech bubble at the seat. */
  speech?: Speech | null;
  /** Every card played face up this hand, including the trick in progress (public knowledge). */
  played?: Card[];
  /** Contract bridge: the dummy's cards, face up for everyone once the opening lead is made. */
  dummy?: { seat: number; cards: Card[] } | null;
  /** The seat whose cards this viewer plays right now when it isn't their own (the declarer playing dummy). */
  actingFor?: number | null;
  /** A bidding auction to show as a table: every call in order, starting with the dealer. */
  auction?: AuctionView | null;
  /** Rummy games: the stock, the discard pile and the melds on the table. */
  rummy?: RummyTableView;
  /** Poker: chips, bets, the board and what this seat may do. */
  poker?: PokerTableView;
}

export interface PokerTableView {
  board: Card[];
  pot: number;              // everything in the middle, this street's bets included
  bets: number[];           // this street, per seat
  stacks: number[];
  folded: boolean[];
  out: boolean[];           // no chips left: out of the game
  allIn: boolean[];
  button: number;
  blinds: [number, number];
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown' | null;
  /** Hole cards turned face up at the showdown (null = not shown). */
  shown: (Card[] | null)[];
  /** The pots just won, for the end of a hand. */
  winners: { seat: number; amount: number; hand: string | null }[] | null;
  /** This viewer, on turn: what it costs to stay in and the range of raises ("raise to" totals). */
  toCall: number;
  canCheck: boolean;
  /** Raising is possible (someone could still answer it, and no short all-in has closed it). */
  canRaise: boolean;
  minRaiseTo: number;
  maxRaiseTo: number;       // all in
  myHand: string | null;    // e.g. "Pair of Kings", once the flop is out
  /** The rank of that hand: 0 high card … 8 straight flush, 9 royal flush; null before the flop. */
  myRank: number | null;
}

export interface RummyMeldView {
  id: number;
  kind: 'set' | 'run';
  cards: Card[];   // in order (runs low to high)
  by: number;      // who put it down
}

export interface RummyTableView {
  stock: number;
  discard: Card[];          // bottom first; the whole pile is spread face up
  melds: RummyMeldView[];
  /** Points each seat has put on the table this hand (its melds and lay-offs). */
  points: number[];
  /** This viewer's turn: 'draw' (take a card) or 'meld' (meld, lay off, then discard); null otherwise. */
  stage: 'draw' | 'meld' | null;
  /** A card taken from the discard pile that must be melded or laid off this turn. */
  mustUse: Card | null;
  /** The card just taken from the top of the pile, which can't be discarded straight back. */
  noDiscard: Card | null;
  /** Discard pile positions this viewer may take from now (it takes that card and all above it). */
  takeable: number[];
  /** The stock is empty: this viewer may end the hand instead of drawing. */
  canEnd: boolean;
  /** You need a card left to discard when you go out. */
  discardToGoOut: boolean;
}

export interface AuctionView {
  dealer: number;
  calls: { seat: number; text: string }[];
  /** Vulnerable by team (seats 0 & 2, seats 1 & 3). */
  vul: [boolean, boolean];
  /** The final contract once the auction is over, e.g. "4♠× by Asha". */
  final?: string | null;
}

export type BotLevel = 'easy' | 'normal' | 'hard';

/** Something a seat said. `n` counts up with each one, so the same words twice still show twice. */
export interface Speech {
  seat: number;
  text: string;
  n: number;
}

/** Record `text` as said by `seat` on a successful action. */
export function withSpeech<S extends { said?: Speech | null }>(
  res: { state: S } | { error: string },
  prev: S,
  seat: number,
  text: string | null,
): { state: S } | { error: string } {
  if (!text || 'error' in res) return res;
  return { state: { ...res.state, said: { seat, text, n: (prev.said?.n ?? 0) + 1 } } };
}

export interface TrumpInfo {
  suit: Suit | null; // null: no trump suit, or not known to this seat
  title: string; // e.g. "Spades", "Hidden", "No trump"
  note?: string; // e.g. "Always trump", "Only you know"
}

/**
 * The latest moment worth announcing in the middle of the table (trump revealed, a pair declared,
 * hearts broken). `key` is unique per event: the table shows the splash when it changes during play.
 */
export interface Splash {
  key: string;
  label: string;      // small caps line, e.g. "Trump revealed"
  symbol: string;     // big centre glyph, e.g. "♥"
  red?: boolean;
  title: string;      // e.g. "Hearts"
  detail?: string;    // e.g. "Mitu called for it"
  trump?: boolean;    // also pulse the trump emblem
}

export interface ScoreLine {
  label: string; // "Team A" or a player's name
  members?: string; // e.g. "Asha & Bilal" for a team
  seats: number[]; // seats on this line (to mark "you" and team colours)
  total: string; // game score, ready to display
  detail?: string; // this hand, e.g. "Won 2 of 3 called"
  /** Progress in this hand. tone: good = on track/made, bad = penalty points, warn = over the call. */
  bar?: { value: number; max: number; tone: 'good' | 'bad' | 'warn' | 'neutral' };
  leading?: boolean;
}

export interface Scoreboard {
  title: string; // e.g. "Game to 6", "Hand 2 of 5", "Game to 100 · lowest wins"
  lines: ScoreLine[];
}

export interface OptionField {
  key: string;
  label: string;
  type: 'bool' | 'number' | 'select';
  min?: number;
  max?: number;
  step?: number;
  choices?: { value: string | number; label: string }[];
  help?: string;
  /** Section in the lobby, e.g. "Scoring". */
  group?: string;
  /** Only shown when another option has this value. */
  showIf?: { key: string; is: any };
}

export interface SystemStep<S> { state: S; delay: number }

export interface GameEngine<S = any, O = any, V extends BaseView = BaseView> {
  id: GameId;
  name: string;
  defaultOptions: O;
  optionFields: OptionField[];
  /** Number of seats for these options (default 4). Seats are numbered 0..n-1, play goes up the numbers. */
  playerCount?(options: O): number;
  /** seed: a 128-bit key for real games, or a number in tests (see Seed in core/cards). */
  init(options: O, seed: Seed): S;
  apply(state: S, seat: number, action: Action): { state: S } | { error: string };
  /** Seats whose input the game is waiting for. Empty = waiting on a system step (or over). */
  pending(state: S): number[];
  /** Automatic transitions (collect a finished trick, start next hand) with a display delay. */
  systemStep(state: S): SystemStep<S> | null;
  viewFor(state: S, seat: number, names: string[]): V;
  isOver(state: S): boolean;
  /** Bots see only their own view, so they cannot cheat. */
  botAct(view: V, rand: () => number, level?: BotLevel): Action;
  /**
   * A move that is always accepted for `seat` now, used if a bot's move is refused. Games whose UI
   * has no prompt buttons or legal-card list (rummy, poker) must provide it, or a table could stall.
   */
  fallback?(state: S, seat: number): Action | null;
}

export const NEXT = (seat: number, n = 1) => (seat + n) % 4;

export function teamName(team: number) {
  return team === 0 ? 'Team A' : 'Team B';
}
