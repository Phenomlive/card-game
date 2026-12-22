import { Card, FULL_RANKS, SUIT_NAME, SUIT_SYMBOL, Suit, makeDeck, rankOf, shuffle, sortHand, suitOf, Seed, dealRng } from '../../core/cards';
import { Play, trickWinner } from '../../core/trick';
import { Action, AuctionView, BaseView, BotLevel, GameEngine, NEXT, Prompt, Scoreboard, Speech, Splash, teamName, withSpeech } from '../../core/types';
import { BOT_LEVEL_FIELD } from '../../core/bots';
import { bridgeBot } from './bot';

/** Contract bridge (international / "rubber" bridge): auction, declarer plays both hands, dummy face up. */

export type Strain = 'C' | 'D' | 'H' | 'S' | 'N';
export const STRAINS: Strain[] = ['C', 'D', 'H', 'S', 'N'];

export type Call =
  | { seat: number; kind: 'bid'; level: number; strain: Strain }
  | { seat: number; kind: 'pass' | 'double' | 'redouble' };

export interface Contract {
  level: number;
  strain: Strain;
  doubled: 0 | 1 | 2;
  declarer: number;
}

export interface BridgeOptions {
  /** chicago: a set number of deals, each scored on its own (duplicate scoring). rubber: classic rubber bridge. */
  scoring: 'chicago' | 'rubber';
  deals: number;
  rubbers: number;
  honors: boolean;
  botLevel: BotLevel;
}

export interface BridgeState {
  opts: BridgeOptions;
  seed: Seed;
  dealNo: number;      // shuffles so far (passed-out deals included)
  dealIndex: number;   // deals played to the end (sets vulnerability in Chicago)
  dealer: number;
  /** Vulnerability of the deal being played (by team), fixed when it is dealt. */
  vul: [boolean, boolean];
  phase: 'auction' | 'passedOut' | 'play' | 'trickDone' | 'roundDone' | 'over';
  hands: Card[][];
  dealt: Card[][];     // the hands as dealt (for honours)
  calls: Call[];
  contract: Contract | null;
  turn: number;
  trick: Play[];
  tricks: [number, number]; // tricks won by each side this deal
  lastTrick: Play[] | null;
  played: Card[];
  scores: [number, number];
  history: { label: string; delta: [number, number] }[];
  games: [number, number]; // rubber: games won in the current rubber
  below: [number, number]; // rubber: trick points toward the current game
  rubbersDone: number;
  roundSummary: string[] | null;
  winnerTeam: number | null; // -1 = tie
  said?: Speech | null;
}

export type BridgeView = BaseView & {
  contract: Contract | null;
  dealer: number;
  calls: Call[];
  vul: [boolean, boolean];
  tricksWon: [number, number];
};

export const team = (seat: number) => seat % 2;
const partnerOf = (seat: number) => (seat + 2) % 4;
export const strainSymbol = (st: Strain) => (st === 'N' ? 'NT' : SUIT_SYMBOL[st]);
export const bidRank = (level: number, strain: Strain) => (level - 1) * 5 + STRAINS.indexOf(strain);
const trumpOf = (c: Contract | null): Suit | null => (c && c.strain !== 'N' ? c.strain : null);

export function callText(c: Call): string {
  if (c.kind === 'bid') return `${c.level}${strainSymbol(c.strain)}`;
  return c.kind === 'pass' ? 'Pass' : c.kind === 'double' ? 'X' : 'XX';
}

export function contractText(c: Contract): string {
  return `${c.level}${strainSymbol(c.strain)}${c.doubled === 2 ? '××' : c.doubled === 1 ? '×' : ''}`;
}

// ---------- auction ----------

export function lastBid(calls: Call[]) {
  for (let i = calls.length - 1; i >= 0; i--) {
    const c = calls[i];
    if (c.kind === 'bid') return c;
  }
  return null;
}

/** What `seat` may call now. */
export function legalCalls(calls: Call[], seat: number) {
  const last = lastBid(calls);
  const min = last ? bidRank(last.level, last.strain) + 1 : 0;
  const bids: { level: number; strain: Strain }[] = [];
  for (let level = 1; level <= 7; level++) for (const strain of STRAINS) if (bidRank(level, strain) >= min) bids.push({ level, strain });
  let lastAct: Call | null = null;
  for (let i = calls.length - 1; i >= 0; i--) if (calls[i].kind !== 'pass') { lastAct = calls[i]; break; }
  const opp = !!lastAct && team(lastAct.seat) !== team(seat);
  return { bids, double: opp && lastAct!.kind === 'bid', redouble: opp && lastAct!.kind === 'double' };
}

/** 'open' while bidding goes on, 'passedOut' after four passes, 'done' after a bid and three passes. */
export function auctionStatus(calls: Call[]): 'open' | 'passedOut' | 'done' {
  if (calls.length < 4) return 'open';
  const last3 = calls.slice(-3).every(c => c.kind === 'pass');
  if (!last3) return 'open';
  return lastBid(calls) ? 'done' : calls.length === 4 ? 'passedOut' : 'open';
}

/** Final contract: the first player of the winning side to name its strain declares. */
export function finalContract(calls: Call[]): Contract | null {
  const last = lastBid(calls);
  if (!last) return null;
  const side = team(last.seat);
  const first = calls.find(c => c.kind === 'bid' && c.strain === last.strain && team(c.seat) === side)!;
  let doubled: 0 | 1 | 2 = 0;
  for (const c of calls.slice(calls.indexOf(last) + 1)) {
    if (c.kind === 'double') doubled = 1;
    else if (c.kind === 'redouble') doubled = 2;
  }
  return { level: last.level, strain: last.strain, doubled, declarer: first.seat };
}

// ---------- scoring ----------

/** Trick score for `odd` tricks bid and made (counts toward game). */
export function trickScore(strain: Strain, doubled: 0 | 1 | 2, odd: number): number {
  const per = strain === 'C' || strain === 'D' ? 20 : 30;
  const base = per * odd + (strain === 'N' && odd > 0 ? 10 : 0);
  return base * (doubled === 2 ? 4 : doubled === 1 ? 2 : 1);
}

export function undertrickPenalty(down: number, doubled: 0 | 1 | 2, vul: boolean): number {
  if (doubled === 0) return down * (vul ? 100 : 50);
  let p = 0;
  for (let i = 1; i <= down; i++) p += vul ? (i === 1 ? 200 : 300) : i === 1 ? 100 : i <= 3 ? 200 : 300;
  return doubled === 2 ? p * 2 : p;
}

export interface DealResult {
  made: boolean;
  /** Made: trick score (below the line in rubber). */
  contractPts: number;
  /** Made: overtricks, insult and slam bonus (above the line). */
  bonusPts: number;
  /** Went down: points to the defenders. */
  penalty: number;
  over: number;
  down: number;
}

export function dealResult(c: { level: number; strain: Strain; doubled: 0 | 1 | 2 }, won: number, vul: boolean): DealResult {
  const need = c.level + 6;
  if (won < need) {
    const down = need - won;
    return { made: false, contractPts: 0, bonusPts: 0, penalty: undertrickPenalty(down, c.doubled, vul), over: 0, down };
  }
  const over = won - need;
  const contractPts = trickScore(c.strain, c.doubled, c.level);
  let bonus = 0;
  if (c.doubled === 0) bonus += over * (c.strain === 'C' || c.strain === 'D' ? 20 : 30);
  else bonus += over * (vul ? 200 : 100) * (c.doubled === 2 ? 2 : 1);
  bonus += c.doubled === 2 ? 100 : c.doubled === 1 ? 50 : 0; // "insult" for making a doubled contract
  if (c.level === 6) bonus += vul ? 750 : 500;
  if (c.level === 7) bonus += vul ? 1500 : 1000;
  return { made: true, contractPts, bonusPts: bonus, penalty: 0, over, down: 0 };
}

/** Duplicate / Chicago score for the declaring side (negative = points to the defenders). */
export function duplicateScore(c: { level: number; strain: Strain; doubled: 0 | 1 | 2 }, won: number, vul: boolean): number {
  const r = dealResult(c, won, vul);
  if (!r.made) return -r.penalty;
  const gameBonus = r.contractPts >= 100 ? (vul ? 500 : 300) : 50;
  return r.contractPts + r.bonusPts + gameBonus;
}

/** Rubber honours: 4 of the 5 trump honours in one hand = 100, all 5 = 150; all 4 aces at no trump = 150. */
export function honorsBonus(dealt: Card[][], c: Contract): { seat: number; pts: number } | null {
  for (let seat = 0; seat < 4; seat++) {
    const h = dealt[seat];
    if (c.strain === 'N') {
      if (h.filter(x => rankOf(x) === 14).length === 4) return { seat, pts: 150 };
    } else {
      const n = h.filter(x => suitOf(x) === c.strain && rankOf(x) >= 10).length;
      if (n >= 4) return { seat, pts: n === 5 ? 150 : 100 };
    }
  }
  return null;
}

/** Vulnerability for the next deal, from the deals played (Chicago) or games won (rubber). */
export function vulnerability(s: BridgeState): [boolean, boolean] {
  if (s.opts.scoring === 'rubber') return [s.games[0] > 0, s.games[1] > 0];
  // Chicago: nobody, then the dealer's side twice, then both.
  const i = s.dealIndex % 4;
  if (i === 0) return [false, false];
  if (i === 3) return [true, true];
  return team(s.dealer) === 0 ? [true, false] : [false, true];
}

// ---------- dealing and play ----------

function deal(s: BridgeState): BridgeState {
  const deck = shuffle(makeDeck(FULL_RANKS), dealRng(s.seed, s.dealNo));
  const hands = [0, 1, 2, 3].map(i => deck.slice(i * 13, i * 13 + 13));
  return {
    ...s, dealNo: s.dealNo + 1, vul: vulnerability(s), hands, dealt: hands, phase: 'auction', calls: [], contract: null, turn: s.dealer,
    trick: [], tricks: [0, 0], lastTrick: null, played: [], roundSummary: null,
  };
}

/** The seat that chooses the card for whoever is on turn: the declarer also plays dummy's cards. */
export function controller(s: BridgeState): number {
  if (s.contract && s.turn === partnerOf(s.contract.declarer)) return s.contract.declarer;
  return s.turn;
}

/** Cards the hand on turn may play. */
export function legalCards(s: BridgeState): Card[] {
  if (s.phase !== 'play') return [];
  const hand = s.hands[s.turn];
  if (!s.trick.length) return hand;
  const led = suitOf(s.trick[0].card);
  const follow = hand.filter(c => suitOf(c) === led);
  return follow.length ? follow : hand;
}

const strength = (c: Card) => rankOf(c);

function scoreDeal(s: BridgeState): BridgeState {
  const c = s.contract!;
  const side = team(c.declarer);
  const vul = s.vul[side];
  const won = s.tricks[side];
  const r = dealResult(c, won, vul);
  const delta: [number, number] = [0, 0];
  const who = `#${c.declarer}`;
  const summary: string[] = [
    `${who} played ${contractText(c)}${vul ? ' (vulnerable)' : ''} and took ${won} of 13 tricks: ` +
      (r.made ? (r.over ? `made with ${r.over} overtrick${r.over > 1 ? 's' : ''}` : 'made exactly') : `down ${r.down}`) + '.',
  ];
  let { games, below, rubbersDone } = s;
  if (s.opts.scoring === 'chicago') {
    const pts = duplicateScore(c, won, vul);
    if (pts >= 0) delta[side] = pts;
    else delta[1 - side] = -pts;
    summary.push(pts >= 0 ? `${teamName(side)} score ${pts}.` : `${teamName(1 - side)} score ${-pts} for defeating it.`);
  } else {
    games = [...games] as [number, number];
    below = [...below] as [number, number];
    if (r.made) {
      delta[side] = r.contractPts + r.bonusPts;
      below[side] += r.contractPts;
      summary.push(`${teamName(side)}: ${r.contractPts} below the line` + (r.bonusPts ? `, ${r.bonusPts} above.` : '.'));
      if (below[side] >= 100) {
        games[side]++;
        below = [0, 0];
        summary.push(`${teamName(side)} win a game.`);
        if (games[side] === 2) {
          const bonus = games[1 - side] === 0 ? 700 : 500;
          delta[side] += bonus;
          rubbersDone++;
          summary.push(`${teamName(side)} win the rubber: +${bonus}.`);
          games = [0, 0];
        }
      }
    } else {
      delta[1 - side] = r.penalty;
      summary.push(`${teamName(1 - side)} score ${r.penalty} above the line for defeating it.`);
    }
    if (s.opts.honors) {
      const h = honorsBonus(s.dealt, c);
      if (h) {
        delta[team(h.seat)] += h.pts;
        summary.push(`#${h.seat} held honours: +${h.pts} to ${teamName(team(h.seat))}.`);
      }
    }
  }
  const scores: [number, number] = [s.scores[0] + delta[0], s.scores[1] + delta[1]];
  const dealIndex = s.dealIndex + 1;
  const label = `${contractText(c)} ${who}: ${r.made ? (r.over ? `+${r.over}` : '=') : `−${r.down}`}`;
  const over = s.opts.scoring === 'chicago' ? dealIndex >= s.opts.deals : rubbersDone >= s.opts.rubbers;
  return {
    ...s, dealIndex, scores, games, below, rubbersDone, history: [...s.history, { label, delta }], roundSummary: summary,
    phase: over ? 'over' : 'roundDone',
    winnerTeam: over ? (scores[0] === scores[1] ? -1 : scores[0] > scores[1] ? 0 : 1) : null,
  };
}

function applyBridge(s: BridgeState, seat: number, a: Action): { state: BridgeState } | { error: string } {
  if (a.type === 'bid' || a.type === 'pass' || a.type === 'double' || a.type === 'redouble') {
    if (s.phase !== 'auction' || s.turn !== seat) return { error: 'Not your turn to bid' };
    const legal = legalCalls(s.calls, seat);
    let call: Call;
    if (a.type === 'bid') {
      const level = Number(a.level);
      const strain = a.strain as Strain;
      if (!legal.bids.some(b => b.level === level && b.strain === strain)) return { error: 'That bid is too low' };
      call = { seat, kind: 'bid', level, strain };
    } else if (a.type === 'double') {
      if (!legal.double) return { error: 'You can only double an opponent’s bid' };
      call = { seat, kind: 'double' };
    } else if (a.type === 'redouble') {
      if (!legal.redouble) return { error: 'You can only redouble an opponent’s double' };
      call = { seat, kind: 'redouble' };
    } else call = { seat, kind: 'pass' };
    const calls = [...s.calls, call];
    const st = auctionStatus(calls);
    if (st === 'passedOut') return { state: { ...s, calls, phase: 'passedOut' } };
    if (st === 'done') {
      const contract = finalContract(calls)!;
      return { state: { ...s, calls, contract, phase: 'play', turn: NEXT(contract.declarer) } };
    }
    return { state: { ...s, calls, turn: NEXT(seat) } };
  }
  if (a.type === 'play') {
    if (s.phase !== 'play' || controller(s) !== seat) return { error: 'Not your turn' };
    if (!s.hands[s.turn].includes(a.card)) return { error: 'That card is not in the hand on turn' };
    if (!legalCards(s).includes(a.card)) return { error: 'You must follow suit' };
    const hands = s.hands.slice();
    hands[s.turn] = hands[s.turn].filter(c => c !== a.card);
    const trick = [...s.trick, { seat: s.turn, card: a.card }];
    if (trick.length === 4) return { state: { ...s, hands, trick, phase: 'trickDone' } };
    return { state: { ...s, hands, trick, turn: NEXT(s.turn) } };
  }
  return { error: 'Unknown action' };
}

function speechFor(a: Action): string | null {
  // Only used once the bid is accepted, so level and strain are valid; rebuild the text from them.
  if (a.type === 'bid') return `${Number(a.level)}${strainSymbol(a.strain as Strain)}`;
  if (a.type === 'pass') return 'Pass';
  if (a.type === 'double') return 'Double!';
  if (a.type === 'redouble') return 'Redouble!';
  return null;
}

/** Hand order with the trump suit first, colours still alternating. */
function suitOrder(trump: Suit | null): Suit[] {
  return trump === 'H' ? ['H', 'S', 'D', 'C'] : trump === 'D' ? ['D', 'S', 'H', 'C'] : trump === 'C' ? ['C', 'H', 'S', 'D'] : ['S', 'H', 'C', 'D'];
}

export const bridgeEngine: GameEngine<BridgeState, BridgeOptions, BridgeView> = {
  id: 'bridge',
  name: 'Bridge',
  defaultOptions: { scoring: 'chicago', deals: 4, rubbers: 1, honors: true, botLevel: 'normal' },
  optionFields: [
    {
      key: 'scoring', label: 'Scoring', type: 'select', group: 'Scoring',
      choices: [{ value: 'chicago', label: 'Chicago' }, { value: 'rubber', label: 'Rubber' }],
      help: 'Chicago: a set of deals, each scored on its own (duplicate scoring). Rubber: first side to win two games.',
    },
    { key: 'deals', label: 'Number of deals', type: 'number', min: 4, max: 32, step: 4, group: 'Game length', showIf: { key: 'scoring', is: 'chicago' }, help: 'Vulnerability goes round every 4 deals' },
    { key: 'rubbers', label: 'Number of rubbers', type: 'number', min: 1, max: 5, group: 'Game length', showIf: { key: 'scoring', is: 'rubber' } },
    { key: 'honors', label: 'Score honours', type: 'bool', group: 'Scoring', showIf: { key: 'scoring', is: 'rubber' }, help: '4 trump honours in one hand +100, all 5 +150, 4 aces at no trump +150' },
    BOT_LEVEL_FIELD,
  ],

  init(opts, seed) {
    return deal({
      opts, seed, dealNo: 0, dealIndex: 0, dealer: 0, vul: [false, false], phase: 'auction', hands: [], dealt: [], calls: [], contract: null, turn: 0,
      trick: [], tricks: [0, 0], lastTrick: null, played: [], scores: [0, 0], history: [], games: [0, 0], below: [0, 0], rubbersDone: 0,
      roundSummary: null, winnerTeam: null,
    });
  },

  apply: (s, seat, a) => withSpeech(applyBridge(s, seat, a), s, seat, speechFor(a)),

  pending: s => (s.phase === 'auction' ? [s.turn] : s.phase === 'play' ? [controller(s)] : []),

  systemStep(s) {
    if (s.phase === 'trickDone') {
      const w = trickWinner(s.trick, trumpOf(s.contract), strength);
      const tricks = [...s.tricks] as [number, number];
      tricks[team(w)]++;
      let next: BridgeState = { ...s, tricks, lastTrick: s.trick, played: [...s.played, ...s.trick.map(p => p.card)], trick: [], turn: w, phase: 'play' };
      if (next.hands.every(h => h.length === 0)) next = scoreDeal(next);
      return { state: next, delay: 1200 };
    }
    // Passed out: Chicago redeals with the same dealer; rubber passes the deal on.
    if (s.phase === 'passedOut') return { state: deal(s.opts.scoring === 'rubber' ? { ...s, dealer: NEXT(s.dealer) } : s), delay: 2500 };
    if (s.phase === 'roundDone') {
      const dealer = s.opts.scoring === 'chicago' ? s.dealIndex % 4 : NEXT(s.dealer);
      return { state: deal({ ...s, dealer }), delay: 7000 };
    }
    return null;
  },

  isOver: s => s.phase === 'over',

  viewFor(s, seat, names) {
    const nm = (i: number) => names[i] ?? `Seat ${i + 1}`;
    const fix = (t: string) => t.replace(/#(\d)/g, (_, d) => nm(Number(d)));
    const c = s.contract;
    const trump = trumpOf(c);
    const vul = s.vul;
    const dummySeat = c ? partnerOf(c.declarer) : null;
    const inPlay = s.phase === 'play' || s.phase === 'trickDone';
    const dummyUp = c !== null && dummySeat !== null && (s.played.length > 0 || s.trick.length > 0) && s.phase !== 'auction';
    const ctrl = s.phase === 'play' ? controller(s) : -1;
    const legal = ctrl === seat ? legalCards(s) : [];
    const actingFor = ctrl === seat && s.turn !== seat ? s.turn : null;
    const order = suitOrder(trump);

    let prompt: Prompt | null = null;
    if (s.phase === 'auction' && s.turn === seat) {
      const l = legalCalls(s.calls, seat);
      const buttons: Prompt['buttons'] = [{ label: 'Pass', action: { type: 'pass' }, primary: true }];
      if (l.double) buttons.push({ label: 'Double', action: { type: 'double' } });
      if (l.redouble) buttons.push({ label: 'Redouble', action: { type: 'redouble' } });
      for (const b of l.bids) buttons.push({ label: `${b.level}${strainSymbol(b.strain)}`, action: { type: 'bid', level: b.level, strain: b.strain } });
      const last = lastBid(s.calls);
      prompt = { title: last ? `Your call · the bid is ${last.level}${strainSymbol(last.strain)} by ${seat === last.seat ? 'you' : nm(last.seat)}` : s.calls.length ? 'Your call · no one has bid yet' : 'You deal · your call first', buttons, bidBox: true };
    }

    let status = '';
    if (s.phase === 'auction') status = s.turn === seat ? 'Your call' : `${nm(s.turn)} is bidding…`;
    else if (s.phase === 'passedOut') status = 'Passed out — redealing…';
    else if (s.phase === 'play') {
      if (ctrl === seat) status = actingFor !== null ? 'Your turn · play from dummy' : s.trick.length === 0 && s.played.length === 0 ? 'Your opening lead' : 'Your turn';
      else if (s.turn === dummySeat) status = seat === dummySeat ? `${nm(ctrl)} plays your cards` : `${nm(ctrl)} plays from dummy`;
      else status = `${nm(s.turn)}'s turn`;
    } else if (s.phase === 'trickDone') status = `${nm(trickWinner(s.trick, trump, strength))} wins the trick`;
    else if (s.phase === 'roundDone') status = 'Deal over — next deal starting…';

    const lastCallOf = (i: number) => {
      for (let k = s.calls.length - 1; k >= 0; k--) if (s.calls[k].seat === i) return callText(s.calls[k]);
      return null;
    };
    const seatInfo = [0, 1, 2, 3].map(i => {
      if (s.phase === 'auction' || s.phase === 'passedOut') return [i === s.dealer ? 'Dealer' : '', lastCallOf(i) ?? ''].filter(Boolean).join(' · ') || '–';
      if (!c) return '';
      if (i === c.declarer) return `Declarer · ${contractText(c)}`;
      if (i === dummySeat) return 'Dummy';
      return 'Defender';
    });

    const vulText = vul[0] && vul[1] ? 'Both vulnerable' : vul[0] ? `Vulnerable: ${teamName(0)}` : vul[1] ? `Vulnerable: ${teamName(1)}` : 'Nobody vulnerable';
    const badges: string[] = [];
    if (c) badges.push(`${contractText(c)} by ${nm(c.declarer)}`);
    badges.push(vulText);

    const auction: AuctionView = {
      dealer: s.dealer,
      calls: s.calls.map(x => ({ seat: x.seat, text: callText(x) })),
      vul,
      final: c ? `${contractText(c)} by ${nm(c.declarer)}` : null,
    };

    let splash: Splash | null = null;
    if (s.phase === 'passedOut') splash = { key: `passout-${s.dealNo}`, label: 'Passed out', symbol: '–', title: 'Nobody bid', detail: 'The cards are dealt again' };
    else if (c && s.phase !== 'over' && s.phase !== 'roundDone') {
      splash = {
        key: `contract-${s.dealNo}`, label: 'Contract', symbol: c.strain === 'N' ? 'NT' : SUIT_SYMBOL[c.strain], red: c.strain === 'H' || c.strain === 'D',
        title: `${c.level}${strainSymbol(c.strain)}${c.doubled === 2 ? ' redoubled' : c.doubled === 1 ? ' doubled' : ''}`,
        detail: `${seat === c.declarer ? 'You declare' : `${nm(c.declarer)} declares`} · ${seat === dummySeat ? 'you are dummy' : `${nm(dummySeat!)} is dummy`}`,
        trump: true,
      };
    }

    const need = c ? c.level + 6 : 0;
    const scoreboard: Scoreboard = {
      title: s.opts.scoring === 'chicago' ? `Deal ${Math.min(s.dealIndex + 1, s.opts.deals)} of ${s.opts.deals}` : `Rubber ${Math.min(s.rubbersDone + 1, s.opts.rubbers)} of ${s.opts.rubbers}`,
      lines: [0, 1].map(t => {
        const line: Scoreboard['lines'][number] = {
          label: teamName(t), members: `${nm(t)} & ${nm(t + 2)}`, seats: [t, t + 2], total: String(s.scores[t]),
          leading: s.scores[t] > s.scores[1 - t],
        };
        const extra = s.opts.scoring === 'rubber' ? ` · games ${s.games[t]}${s.below[t] ? `, ${s.below[t]} toward game` : ''}` : '';
        if (c && s.phase !== 'auction') {
          const won = s.tricks[t];
          const decl = team(c.declarer) === t;
          const goal = decl ? need : 14 - need;
          line.detail = `${won} of ${goal} tricks ${decl ? `for ${contractText(c)}` : 'to defeat it'}` + (vul[t] ? ' · vul' : '');
          line.bar = { value: Math.min(won, goal), max: goal, tone: won >= goal ? 'good' : 'neutral' };
        } else line.detail = (vul[t] ? 'Vulnerable' : 'Not vulnerable') + extra;
        return line;
      }),
    };

    let result: string | null = null;
    if (s.phase === 'over' && s.winnerTeam !== null) {
      const w = s.winnerTeam;
      result = w < 0 ? `A tie, ${s.scores[0]} all!` : `${teamName(w)} (${nm(w)} & ${nm(w + 2)}) win ${s.scores[w]} to ${s.scores[1 - w]}!`;
    }

    return {
      game: 'bridge',
      seat,
      phase: s.phase,
      hand: sortHand(s.hands[seat] ?? [], strength, order),
      legal,
      handCounts: s.hands.map(h => h.length),
      trick: s.trick,
      trickWinner: s.phase === 'trickDone' ? trickWinner(s.trick, trump, strength) : null,
      turn: s.phase === 'auction' || s.phase === 'play' ? s.turn : null,
      sitOut: null,
      seatInfo,
      badges,
      status,
      prompt,
      score: {
        headers: ['Deal', `${teamName(0)} (${nm(0)} & ${nm(2)})`, `${teamName(1)} (${nm(1)} & ${nm(3)})`],
        rows: [...s.history.map(h => [fix(h.label), h.delta[0] || '', h.delta[1] || '']), ['Total', s.scores[0], s.scores[1]]],
      },
      scoreboard,
      trump: c ? (trump ? { suit: trump, title: SUIT_NAME[trump], note: `Contract ${contractText(c)}` } : { suit: null, title: 'No trump', note: `Contract ${contractText(c)}` }) : undefined,
      splash,
      speech: s.said ?? null,
      played: [...s.played, ...s.trick.map(p => p.card)],
      dummy: dummyUp && inPlay ? { seat: dummySeat!, cards: sortHand(s.hands[dummySeat!], strength, order) } : null,
      actingFor,
      auction,
      roundSummary: s.roundSummary?.map(fix) ?? null,
      over: s.phase === 'over',
      result,
      lastTrick: s.lastTrick,
      contract: c,
      dealer: s.dealer,
      calls: s.calls,
      vul,
      tricksWon: s.tricks,
    };
  },

  botAct: bridgeBot,
};
