import { describe, expect, it } from 'vitest';
import {
  bridgeEngine as E, BridgeState, Call, auctionStatus, controller, dealResult, duplicateScore, finalContract, honorsBonus, legalCalls, undertrickPenalty,
} from '../src/games/bridge/engine';
import { balanced, hcp } from '../src/games/bridge/bot';
import { simulate } from './helpers';

const names = ['N', 'E', 'S', 'W'];
const bid = (seat: number, level: number, strain: any): Call => ({ seat, kind: 'bid', level, strain });
const pass = (seat: number): Call => ({ seat, kind: 'pass' });

function act(s: BridgeState, seat: number, a: any): BridgeState {
  const r = E.apply(s, seat, a);
  if ('error' in r) throw new Error(r.error);
  return r.state;
}

describe('bridge scoring', () => {
  it('duplicate scores match the standard table', () => {
    expect(duplicateScore({ level: 4, strain: 'S', doubled: 0 }, 10, false)).toBe(420);
    expect(duplicateScore({ level: 4, strain: 'S', doubled: 0 }, 10, true)).toBe(620);
    expect(duplicateScore({ level: 3, strain: 'N', doubled: 0 }, 10, true)).toBe(630);
    expect(duplicateScore({ level: 1, strain: 'N', doubled: 0 }, 7, false)).toBe(90);
    expect(duplicateScore({ level: 2, strain: 'H', doubled: 1 }, 8, false)).toBe(470);
    expect(duplicateScore({ level: 1, strain: 'C', doubled: 2 }, 7, true)).toBe(230); // 80: still a part score
    expect(duplicateScore({ level: 2, strain: 'C', doubled: 2 }, 8, true)).toBe(760); // 160: a game
    expect(duplicateScore({ level: 6, strain: 'D', doubled: 0 }, 12, false)).toBe(920);
    expect(duplicateScore({ level: 7, strain: 'N', doubled: 0 }, 13, true)).toBe(2220);
    expect(duplicateScore({ level: 2, strain: 'C', doubled: 0 }, 9, false)).toBe(110);
  });

  it('undertricks', () => {
    expect(undertrickPenalty(2, 0, false)).toBe(100);
    expect(undertrickPenalty(2, 0, true)).toBe(200);
    expect(undertrickPenalty(1, 1, false)).toBe(100);
    expect(undertrickPenalty(3, 1, false)).toBe(500);
    expect(undertrickPenalty(4, 1, false)).toBe(800);
    expect(undertrickPenalty(3, 1, true)).toBe(800);
    expect(undertrickPenalty(2, 2, true)).toBe(1000);
    expect(duplicateScore({ level: 4, strain: 'H', doubled: 1 }, 8, true)).toBe(-500);
  });

  it('doubled overtricks and the insult', () => {
    const r = dealResult({ level: 3, strain: 'N', doubled: 1 }, 10, false);
    expect(r).toMatchObject({ made: true, contractPts: 200, over: 1 });
    expect(r.bonusPts).toBe(100 + 50);
  });

  it('honours', () => {
    const dealt = [['H14', 'H13', 'H12', 'H11', 'C2'], ['H10'], [], []];
    expect(honorsBonus(dealt, { level: 4, strain: 'H', doubled: 0, declarer: 0 })).toEqual({ seat: 0, pts: 100 });
    expect(honorsBonus([['S14', 'H14', 'D14', 'C14'], [], [], []], { level: 3, strain: 'N', doubled: 0, declarer: 1 })).toEqual({ seat: 0, pts: 150 });
    expect(honorsBonus(dealt, { level: 4, strain: 'S', doubled: 0, declarer: 0 })).toBeNull();
  });
});

describe('bridge auction', () => {
  it('bids must go up; doubles only of opponents', () => {
    const calls = [bid(0, 1, 'H')];
    const l = legalCalls(calls, 1);
    expect(l.bids[0]).toEqual({ level: 1, strain: 'S' });
    expect(l.double).toBe(true);
    expect(legalCalls([...calls, pass(1)], 2).double).toBe(false); // partner's bid
    expect(legalCalls([...calls, { seat: 1, kind: 'double' }], 2).redouble).toBe(true);
    expect(legalCalls([...calls, { seat: 1, kind: 'double' }], 3).redouble).toBe(false);
  });

  it('ends after three passes, or four passes with no bid', () => {
    expect(auctionStatus([pass(0), pass(1), pass(2)])).toBe('open');
    expect(auctionStatus([pass(0), pass(1), pass(2), pass(3)])).toBe('passedOut');
    expect(auctionStatus([pass(0), bid(1, 1, 'C'), pass(2), pass(3)])).toBe('open');
    expect(auctionStatus([pass(0), bid(1, 1, 'C'), pass(2), pass(3), pass(0)])).toBe('done');
  });

  it('the first of the side to name the strain declares; doubles carry', () => {
    const calls: Call[] = [bid(0, 1, 'S'), pass(1), bid(2, 2, 'S'), pass(3), bid(0, 4, 'S'), { seat: 1, kind: 'double' }, pass(2), pass(3), pass(0)];
    expect(finalContract(calls)).toEqual({ level: 4, strain: 'S', doubled: 1, declarer: 0 });
    const c2: Call[] = [bid(0, 1, 'C'), pass(1), bid(2, 1, 'H'), pass(3), bid(0, 2, 'H'), pass(1), pass(2), pass(3)];
    expect(finalContract(c2)!.declarer).toBe(2);
  });

  it('rejects a bid that is too low, and passes out to a redeal', () => {
    let s = E.init(E.defaultOptions, 5);
    s = act(s, 0, { type: 'bid', level: 1, strain: 'N' });
    expect('error' in E.apply(s, 1, { type: 'bid', level: 1, strain: 'S' })).toBe(true);
    expect('error' in E.apply(s, 1, { type: 'redouble' })).toBe(true);
    let t = E.init(E.defaultOptions, 5);
    for (const seat of [0, 1, 2, 3]) t = act(t, seat, { type: 'pass' });
    expect(t.phase).toBe('passedOut');
    expect(E.viewFor(t, 0, names).splash?.label).toBe('Passed out');
    const next = E.systemStep(t)!.state;
    expect(next.phase).toBe('auction');
    expect(next.dealer).toBe(0); // Chicago: same dealer again
    expect(next.hands[0]).not.toEqual(t.hands[0]);
  });
});

describe('bridge vulnerability', () => {
  it('Chicago: nobody, dealer’s side, dealer’s side, both; shown for the deal just played', () => {
    let s = E.init(E.defaultOptions, 3);
    const seen: Record<number, { dealer: number; vul: [boolean, boolean] }> = {};
    const rand = () => 0.5;
    for (let i = 0; i < 20000 && !E.isOver(s); i++) {
      if (s.phase === 'auction' && !s.calls.length) seen[s.dealIndex] = { dealer: s.dealer, vul: s.vul };
      if (s.phase === 'roundDone') expect(E.viewFor(s, 0, names).auction!.vul).toEqual(seen[s.dealIndex - 1].vul);
      const p = E.pending(s);
      if (!p.length) { s = E.systemStep(s)!.state; continue; }
      const r = E.apply(s, p[0], E.botAct(E.viewFor(s, p[0], names), rand));
      if ('error' in r) throw new Error(r.error);
      s = r.state;
    }
    expect(seen).toEqual({
      0: { dealer: 0, vul: [false, false] },
      1: { dealer: 1, vul: [false, true] },
      2: { dealer: 2, vul: [true, false] },
      3: { dealer: 3, vul: [true, true] },
    });
  });
});

describe('bridge rubber', () => {
  /** Finish a deal: the declarer's side takes `won` tricks of 13 with the last trick. */
  function finish(s: BridgeState, contract: BridgeState['contract'], won: number): BridgeState {
    const side = contract!.declarer % 2;
    const tricks: [number, number] = side === 0 ? [won - 1, 13 - won] : [13 - won, won - 1];
    const lead = contract!.declarer;
    const trick = [0, 1, 2, 3].map(k => ({ seat: (lead + k) % 4, card: k === 0 ? 'S14' : `S${2 + k}` }));
    return E.systemStep({ ...s, phase: 'trickDone', contract, tricks, hands: [[], [], [], []], trick })!.state;
  }

  it('a game makes the side vulnerable; two games win the rubber (+700)', () => {
    let s = E.init({ ...E.defaultOptions, scoring: 'rubber', honors: false }, 9);
    s = finish(s, { level: 4, strain: 'S', doubled: 0, declarer: 0 }, 10);
    expect(s.games).toEqual([1, 0]);
    expect(s.scores).toEqual([120, 0]);
    s = E.systemStep(s)!.state; // next deal
    expect(s.vul).toEqual([true, false]);
    // A part score for the other side, then down 1 vulnerable.
    s = finish(s, { level: 2, strain: 'H', doubled: 0, declarer: 1 }, 8);
    expect(s.below).toEqual([0, 60]);
    s = E.systemStep(s)!.state;
    s = finish(s, { level: 3, strain: 'N', doubled: 0, declarer: 2 }, 8);
    expect(s.scores).toEqual([120, 60 + 100]);
    s = E.systemStep(s)!.state;
    s = finish(s, { level: 3, strain: 'N', doubled: 0, declarer: 0 }, 9);
    expect(s.phase).toBe('over');
    expect(s.scores[0]).toBe(120 + 100 + 700);
    expect(s.winnerTeam).toBe(0);
  });
});

describe('bridge play', () => {
  function toPlay(): BridgeState {
    let s = E.init(E.defaultOptions, 11);
    s = act(s, 0, { type: 'bid', level: 1, strain: 'N' });
    for (const seat of [1, 2, 3]) s = act(s, seat, { type: 'pass' });
    return s;
  }

  it('east leads, then the declarer plays dummy’s cards', () => {
    let s = toPlay();
    expect(s.contract).toMatchObject({ level: 1, strain: 'N', declarer: 0 });
    expect(E.pending(s)).toEqual([1]);
    // Dummy is not shown before the opening lead.
    expect(E.viewFor(s, 1, names).dummy).toBeNull();
    s = act(s, 1, { type: 'play', card: E.viewFor(s, 1, names).legal[0] });
    expect(s.turn).toBe(2); // dummy on turn …
    expect(E.pending(s)).toEqual([0]); // … but the declarer chooses
    expect(controller(s)).toBe(0);
    const decl = E.viewFor(s, 0, names);
    expect(decl.actingFor).toBe(2);
    expect(decl.legal.every(c => s.hands[2].includes(c))).toBe(true);
    expect(decl.status).toMatch(/dummy/);
    // Everyone sees dummy now; dummy itself cannot play.
    const east = E.viewFor(s, 1, names);
    expect(east.dummy?.seat).toBe(2);
    expect(east.dummy?.cards.length).toBe(13);
    expect(east.legal).toEqual([]);
    expect(E.viewFor(s, 2, names).legal).toEqual([]);
    expect('error' in E.apply(s, 2, { type: 'play', card: decl.legal[0] })).toBe(true);
    s = act(s, 0, { type: 'play', card: decl.legal[0] });
    expect(s.trick.map(p => p.seat)).toEqual([1, 2]);
  });

  it('must follow suit', () => {
    let s = toPlay();
    const lead = s.hands[1][0];
    s = act(s, 1, { type: 'play', card: lead });
    const dummy = s.hands[2];
    const off = dummy.find(c => c[0] !== lead[0]);
    if (off && dummy.some(c => c[0] === lead[0])) expect('error' in E.apply(s, 0, { type: 'play', card: off })).toBe(true);
  });

  it('other players never see a hidden hand', () => {
    const s = toPlay();
    const v = E.viewFor(s, 1, names);
    const json = JSON.stringify(v);
    for (const c of s.hands[3]) expect(json).not.toContain(`"${c}"`);
  });
});

describe('bridge bots', () => {
  it('hand evaluation', () => {
    expect(hcp(['S14', 'S13', 'H12', 'D11', 'C2'])).toBe(10);
    expect(balanced(['S14', 'S13', 'S2', 'H12', 'H3', 'H4', 'D11', 'D5', 'D6', 'C2', 'C3', 'C4', 'C5'])).toBe(true);
    expect(balanced(['S14', 'S13', 'S2', 'S3', 'S4', 'S5', 'D11', 'D5', 'D6', 'C2', 'C3', 'C4', 'H5'])).toBe(false);
  });

  it('play whole Chicago and rubber games legally', () => {
    for (let seed = 1; seed <= 25; seed++) {
      const s = simulate(E, {}, seed, 20000) as BridgeState;
      expect(s.phase).toBe('over');
      expect(s.history.length).toBe(4);
      const r = simulate(E, { scoring: 'rubber' }, seed + 100, 60000, ['hard', 'easy', 'normal', 'hard']) as BridgeState;
      expect(r.rubbersDone).toBe(1);
    }
  });

  it('bid to sensible contracts: mostly made, few passed out', () => {
    let deals = 0;
    let made = 0;
    let games = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = simulate(E, { deals: 8 }, seed, 40000) as BridgeState;
      for (const h of s.history) {
        deals++;
        if (!h.label.includes('−')) made++;
        if (/^(4[♥♠]|3NT|5[♣♦]|6|7)/.test(h.label)) games++;
      }
    }
    expect(made / deals).toBeGreaterThan(0.5);
    expect(games / deals).toBeGreaterThan(0.2);
  });
});
