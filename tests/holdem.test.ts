import { describe, expect, it } from 'vitest';
import { holdemEngine as E, HoldemState, options } from '../src/games/holdem/engine';
import { best, handName, score5, scoreHand } from '../src/games/holdem/hands';
import { equity, preflopStrength } from '../src/games/holdem/bot';
import { mulberry32 } from '../src/core/cards';
import { simulate } from './helpers';

const names = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H'];
function act(s: HoldemState, seat: number, a: any): HoldemState {
  const r = E.apply(s, seat, a);
  if ('error' in r) throw new Error(r.error);
  return r.state;
}
const total = (s: HoldemState) => s.stacks.reduce((a, b) => a + b, 0) + s.contrib.reduce((a, b) => a + b, 0) * (s.phase === 'handDone' || s.phase === 'over' ? 0 : 1);

describe('hand ranking', () => {
  const name = (cards: string[]) => handName(best(cards).score);
  it('names and orders hands', () => {
    expect(name(['S14', 'S13', 'S12', 'S11', 'S10', 'H2', 'D3'])).toBe('Royal flush');
    expect(name(['S5', 'H5', 'D5', 'C5', 'S10', 'H2', 'D3'])).toBe('Four Fives');
    expect(name(['S5', 'H5', 'D5', 'C10', 'S10', 'H2', 'D3'])).toBe('Full house, Fives over Tens');
    expect(name(['S14', 'H2', 'D3', 'C4', 'S5', 'H9', 'D13'])).toBe('Straight, Five high');
    expect(name(['S14', 'S2', 'S9', 'S4', 'S7', 'H9', 'D13'])).toBe('Flush, Ace high');
    expect(name(['S13', 'H13', 'D7', 'C7', 'S2', 'H9', 'D3'])).toBe('Two pair, Kings and Sevens');
    const s = (c: string[]) => score5(c);
    expect(s(['S14', 'H2', 'D3', 'C4', 'S5'])).toBeLessThan(s(['S6', 'H2', 'D3', 'C4', 'S5'])); // the wheel is the lowest straight
    expect(s(['S13', 'H13', 'D7', 'C7', 'S2'])).toBeGreaterThan(s(['S12', 'H12', 'D11', 'C11', 'S14']));
    expect(s(['S13', 'H13', 'D7', 'C7', 'S3'])).toBeGreaterThan(s(['C13', 'D13', 'H7', 'S7', 'S2'])); // kicker
    expect(s(['S13', 'H13', 'D7', 'C7', 'S3'])).toBe(s(['C13', 'D13', 'H7', 'S7', 'H3'])); // exact tie
  });

  it('bot helpers: strong starting hands and sensible equity', () => {
    expect(preflopStrength(['S14', 'H14'])).toBeGreaterThan(preflopStrength(['S7', 'H2']));
    const rand = mulberry32(3);
    expect(equity(['S14', 'H14'], [], 1, 400, rand)).toBeGreaterThan(0.75);
    expect(equity(['S7', 'H2'], ['S14', 'D14', 'C14'], 1, 400, rand)).toBeLessThan(0.3);
  });
});

describe('hold’em betting', () => {
  it('blinds, then action starts left of the big blind', () => {
    const s = E.init({ ...E.defaultOptions, players: 4 }, 1);
    // Button 0, small blind 1, big blind 2, first to act 3.
    expect(s.bets).toEqual([0, 10, 20, 0]);
    expect(s.turn).toBe(3);
    expect(options(s, 3)).toMatchObject({ toCall: 20, canCheck: false, minRaiseTo: 40, maxRaiseTo: 1000 });
    expect('error' in E.apply(s, 3, { type: 'check' })).toBe(true);
    expect('error' in E.apply(s, 3, { type: 'raise', to: 30 })).toBe(true);
    // Other players never see the hole cards.
    const json = JSON.stringify(E.viewFor(s, 0, names));
    for (const c of s.hands[3]) expect(json).not.toContain(`"${c}"`);
  });

  it('heads up: the button is the small blind and acts first before the flop, last after', () => {
    let s = E.init({ ...E.defaultOptions, players: 2 }, 2);
    expect(s.bets).toEqual([10, 20]);
    expect(s.turn).toBe(0);
    s = act(s, 0, { type: 'call' });
    expect(s.turn).toBe(1); // the big blind's option
    s = act(s, 1, { type: 'check' });
    expect(s.phase).toBe('flop');
    expect(s.board.length).toBe(3);
    expect(s.turn).toBe(1);
  });

  it('a raise re-opens the betting; folding to one player ends the hand', () => {
    let s = E.init({ ...E.defaultOptions, players: 3 }, 4);
    // Button 0, SB 1, BB 2: seat 0 is first.
    s = act(s, 0, { type: 'raise', to: 60 });
    s = act(s, 1, { type: 'call' });
    s = act(s, 2, { type: 'raise', to: 200 });
    expect(s.turn).toBe(0);
    expect(options(s, 0).minRaiseTo).toBe(340);
    s = act(s, 0, { type: 'fold' });
    s = act(s, 1, { type: 'fold' });
    expect(s.phase).toBe('handDone');
    expect(s.stacks).toEqual([940, 940, 1120]);
    expect(E.viewFor(s, 0, names).splash?.detail).toBe('Everyone else folded');
  });

  it('side pots: a short all-in only wins what it matched', () => {
    let s = E.init({ ...E.defaultOptions, players: 3 }, 9);
    // Rig the cards: seat 0 (short stack) has the best hand, seat 1 second, seat 2 worst.
    s = { ...s, stacks: [100 - s.bets[0], 1000 - s.bets[1], 1000 - s.bets[2]] };
    s = { ...s, hands: [['S14', 'H14'], ['S13', 'H13'], ['S8', 'H8']], deck: ['D14', 'C9', 'D4', 'C3', 'H5', ...s.deck.filter(c => !['S14', 'H14', 'S13', 'H13', 'S8', 'H8', 'D14', 'C9', 'D4', 'C3', 'H5'].includes(c))] };
    s = act(s, 0, { type: 'allIn' });
    s = act(s, 1, { type: 'raise', to: 400 });
    s = act(s, 2, { type: 'call' });
    // Seats 1 and 2 still have chips: they bet on, then check down.
    for (let i = 0; i < 40 && s.phase !== 'handDone'; i++) {
      if (s.phase === 'runout') { s = E.systemStep(s)!.state; continue; }
      s = act(s, s.turn, options(s, s.turn).canCheck ? { type: 'check' } : { type: 'call' });
    }
    expect(s.phase).toBe('handDone');
    // Main pot 300 (100 × 3) to seat 0; side pot 600 (300 × 2) to seat 1.
    expect(s.stacks).toEqual([300, 600 + 600, 600]);
    expect(s.shown[0]).toEqual(['S14', 'H14']);
  });

  it('chips are never created or lost, and games finish', () => {
    for (let seed = 1; seed <= 16; seed++) {
      const players = 2 + (seed % 7);
      const s = simulate(E, { players, chips: 500, bigBlind: 20, blindEvery: 5 }, seed, 200000, ['hard', 'normal', 'easy', 'normal', 'hard', 'easy', 'normal', 'hard']) as HoldemState;
      expect(s.phase).toBe('over');
      expect(s.stacks.reduce((a, b) => a + b, 0)).toBe(500 * players);
      expect(s.stacks.filter(c => c > 0).length).toBe(1);
      expect(total(s)).toBe(500 * players);
    }
  }, 60_000); // 16 whole tournaments with simulating bots: a few seconds, more on a busy machine
});

describe('hold’em fixes', () => {
  const rand = mulberry32(99);
  const deck = ['S', 'H', 'D', 'C'].flatMap(su => [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14].map(r => su + r));
  it('the fast scorer agrees with checking every five-card choice', () => {
    for (let k = 0; k < 30000; k++) {
      const n = 5 + (k % 3);
      const pool = deck.slice();
      const cards: string[] = [];
      for (let i = 0; i < n; i++) cards.push(pool.splice(Math.floor(rand() * pool.length), 1)[0]);
      expect(scoreHand(cards)).toBe(best(cards).score);
    }
  });

  it('chips nobody called go back as a refund, not a win', () => {
    let s = E.init({ ...E.defaultOptions, players: 2 }, 5);
    s = { ...s, stacks: [1000 - s.bets[0], 100 - s.bets[1]], hands: [['S2', 'H7'], ['S14', 'H14']] };
    s = { ...s, deck: ['D3', 'C9', 'D10', 'C4', 'H5', ...s.deck.filter(c => !['S2', 'H7', 'S14', 'H14', 'D3', 'C9', 'D10', 'C4', 'H5'].includes(c))] };
    s = act(s, 0, { type: 'allIn' });
    s = act(s, 1, { type: 'call' });
    while (s.phase === 'runout') s = E.systemStep(s)!.state;
    expect(s.winners!.map(w => w.seat)).toEqual([1]);
    expect(s.refunds).toEqual([{ seat: 0, amount: 900 }]);
    expect(s.stacks).toEqual([900, 200]);
    const v = E.viewFor(s, 0, names);
    expect(v.splash?.title).toBe('B +200');
  });

  it('no raising when everyone else is all in; only call or fold', () => {
    let s = E.init({ ...E.defaultOptions, players: 2 }, 6);
    s = { ...s, stacks: [500 - s.bets[0], 2000 - s.bets[1]] };
    s = act(s, 0, { type: 'allIn' });
    expect(options(s, 1).canRaise).toBe(false);
    expect('error' in E.apply(s, 1, { type: 'raise', to: 1500 })).toBe(true);
    expect(E.viewFor(s, 1, names).poker.canRaise).toBe(false);
  });

  it('a short all-in big blind still costs the others the full big blind', () => {
    // Seat 2 is the big blind with only 5 chips.
    const s = startWith({ ...E.init({ ...E.defaultOptions, players: 3 }, 7), stacks: [1000, 1000, 5] });
    expect(s.bets).toEqual([0, 10, 5]);
    expect(options(s, 0).toCall).toBe(20);
  });

  it('a short all-in raise does not let players who already acted raise again', () => {
    let s = startWith({ ...E.init({ ...E.defaultOptions, players: 3 }, 8), stacks: [1000, 1000, 170] });
    // Button 0 acts first (3 players): raise to 100; small blind calls; big blind is all in for 170 (not a full raise).
    s = act(s, 0, { type: 'raise', to: 100 });
    s = act(s, 1, { type: 'call' });
    s = act(s, 2, { type: 'allIn' });
    expect(s.currentBet).toBe(170);
    expect(s.turn).toBe(0);
    expect(options(s, 0).canRaise).toBe(false);
    expect(options(s, 0).toCall).toBe(70);
  });
});

/** Deal a fresh hand from these stacks (blinds included), using the engine's own deal. */
function startWith(s: HoldemState): HoldemState {
  return E.systemStep({ ...s, phase: 'handDone', handNo: 0 })!.state;
}
