import { Card, Suit } from './cards';
import { Play } from './trick';

export type GameId = 'hearts' | 'callbridge' | 'twentynine' | 'bridge';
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
  init(options: O, seed: number): S;
  apply(state: S, seat: number, action: Action): { state: S } | { error: string };
  /** Seats whose input the game is waiting for. Empty = waiting on a system step (or over). */
  pending(state: S): number[];
  /** Automatic transitions (collect a finished trick, start next hand) with a display delay. */
  systemStep(state: S): SystemStep<S> | null;
  viewFor(state: S, seat: number, names: string[]): V;
  isOver(state: S): boolean;
  /** Bots see only their own view, so they cannot cheat. */
  botAct(view: V, rand: () => number, level?: BotLevel): Action;
}

export const NEXT = (seat: number, n = 1) => (seat + n) % 4;

export function teamName(team: number) {
  return team === 0 ? 'Team A' : 'Team B';
}
