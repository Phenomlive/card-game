import { describe, expect, it } from 'vitest';
import { twentyNineEngine as E, legalCards, TwentyNineState } from '../src/games/twentynine/engine';
import { simulate } from './helpers';

const o = E.defaultOptions;

function playState(over: Partial<TwentyNineState>): TwentyNineState {
  const s = E.init(o, 5);
  return {
    ...s, phase: 'play', bidder: 0, highBid: 16, target: 16, kind: 'suit', trump: 'S', revealed: false,
    single: null, trick: [], ...over,
  };
}

describe('29 speech', () => {
  it('bids and passes are said; the trump choice stays secret', () => {
    let s = E.init(o, 2);
    const r1 = E.apply(s, s.turn, { type: 'bid', n: 17 });
    if (!('state' in r1)) throw new Error(r1.error);
    expect(r1.state.said).toMatchObject({ seat: s.turn, text: '17' });
    s = r1.state;
    const r2 = E.apply(s, s.turn, { type: 'passBid' });
    if (!('state' in r2)) throw new Error(r2.error);
    expect(r2.state.said).toMatchObject({ seat: s.turn, text: 'Pass', n: 2 });
    const t = playState({ phase: 'trump', bidder: 1, turn: 1, said: r2.state.said });
    const r3 = E.apply(t, 1, { type: 'trump', choice: 'H' });
    if (!('state' in r3)) throw new Error(r3.error);
    expect(r3.state.said).toEqual(r2.state.said); // nothing new said
  });
});

describe('29 trump reveal', () => {
  const hands = [[], ['S7', 'D9', 'C11'], [], []];
  const trick = [{ seat: 0, card: 'H11' }];
  it('optional reveal: void player may discard anything', () => {
    const s = playState({ hands, trick, turn: 1, opts: { ...o, trumpRevealOptional: true } });
    expect(legalCards(s, 1).sort()).toEqual(['C11', 'D9', 'S7']);
  });
  it('compulsory reveal: void player must call for trump first', () => {
    const s = playState({ hands, trick, turn: 1, opts: { ...o, trumpRevealOptional: false } });
    expect(legalCards(s, 1)).toEqual([]);
    expect('error' in E.apply(s, 1, { type: 'play', card: 'D9' })).toBe(true);
    const r = E.apply(s, 1, { type: 'reveal' });
    expect('state' in r).toBe(true);
    if ('state' in r) expect(legalCards(r.state, 1)).toEqual(['S7']); // revealer must trump
  });
  it('announces the trump reveal (who called) and then the pair', () => {
    const s = playState({ hands, trick, turn: 1, opts: { ...o, trumpRevealOptional: false } });
    const before = E.viewFor(s, 2, ['A', 'B', 'C', 'D']);
    expect(before.trump!.suit).toBeNull();
    expect(before.splash).toBeNull();
    const r = E.apply(s, 1, { type: 'reveal' });
    if (!('state' in r)) throw new Error('reveal refused');
    const after = E.viewFor(r.state, 2, ['A', 'B', 'C', 'D']);
    expect(after.trump!.suit).toBe('S');
    expect(after.splash).toMatchObject({ label: 'Trump revealed', symbol: '♠', detail: 'B called for it', trump: true });
    const paired = E.viewFor({ ...r.state, pairBy: 0, target: 16 }, 2, ['A', 'B', 'C', 'D']).splash!;
    expect(paired.key).not.toBe(after.splash!.key);
    expect(paired).toMatchObject({ title: 'K♠ + Q♠', detail: 'A · bidders now need 16' });
  });
  it('hidden trump does not win until revealed', () => {
    const t = [{ seat: 0, card: 'H8' }, { seat: 1, card: 'S7' }, { seat: 2, card: 'H7' }, { seat: 3, card: 'D7' }];
    const hidden = E.systemStep(playState({ trick: t, phase: 'trickDone', hands: [['H9'], ['S8'], ['H10'], ['D8']] }))!.state;
    expect(hidden.turn).toBe(0);
    const shown = E.systemStep(playState({ trick: t, phase: 'trickDone', revealed: true, hands: [['H9'], ['S8'], ['H10'], ['D8']] }))!.state;
    expect(shown.turn).toBe(1);
  });
});

describe('29 contracts', () => {
  it('no trump: highest of led suit wins even over a spade', () => {
    const t = [{ seat: 0, card: 'H8' }, { seat: 1, card: 'S11' }, { seat: 2, card: 'H9' }, { seat: 3, card: 'D7' }];
    const s = E.systemStep(playState({ kind: 'nt', trump: null, trick: t, phase: 'trickDone', hands: [['H7'], ['S8'], ['H10'], ['D8']] }))!.state;
    expect(s.turn).toBe(2);
  });
  it('reverse, once revealed: 7 wins, points unchanged', () => {
    const t = [{ seat: 0, card: 'H11' }, { seat: 1, card: 'H7' }, { seat: 2, card: 'H9' }, { seat: 3, card: 'H14' }];
    const s = E.systemStep(playState({ kind: 'reverse', trump: null, revealed: true, trick: t, phase: 'trickDone', hands: [['C7'], ['C8'], ['C9'], ['C10']] }))!.state;
    expect(s.turn).toBe(1);
    expect(s.points).toEqual([0, 6]); // J3 + 9:2 + A1 to team B (seat 1)
  });
  it('reverse while still hidden: the normal order applies (J wins)', () => {
    const t = [{ seat: 0, card: 'H11' }, { seat: 1, card: 'H7' }, { seat: 2, card: 'H9' }, { seat: 3, card: 'H14' }];
    const s = E.systemStep(playState({ kind: 'reverse', trump: null, revealed: false, trick: t, phase: 'trickDone', hands: [['C7'], ['C8'], ['C9'], ['C10']] }))!.state;
    expect(s.turn).toBe(0);
  });
  it('No Trump and Reverse stay hidden from the other players until someone calls for trump', () => {
    for (const kind of ['nt', 'reverse'] as const) {
      const hands = [['H8'], ['S7', 'D9', 'C11'], ['C7'], ['D7']];
      const s = playState({ kind, trump: null, bidder: 0, hands, trick: [{ seat: 0, card: 'H11' }], turn: 1, opts: { ...o, trumpRevealOptional: false } });
      const other = E.viewFor(s, 1, ['A', 'B', 'C', 'D']);
      expect(other.kind).toBe('hidden');
      expect(other.trump!.title).toBe('Hidden');
      expect(JSON.stringify(other)).not.toMatch(/No trump|Reverse|"nt"|"reverse"/);
      // Hands are sorted the same as under a plain trump suit, so the order gives nothing away.
      expect(other.hand).toEqual(E.viewFor({ ...s, kind: 'suit', trump: 'S' }, 1, ['A', 'B', 'C', 'D']).hand);
      expect(E.viewFor(s, 0, ['A', 'B', 'C', 'D']).trump!.title).toBe(kind === 'nt' ? 'No trump' : 'Reverse'); // the bidder knows
      // Void: must call for trump first (compulsory setting); then the contract is public and any card may be played.
      expect(legalCards(s, 1)).toEqual([]);
      const r = E.apply(s, 1, { type: 'reveal' });
      if (!('state' in r)) throw new Error(r.error);
      expect(legalCards(r.state, 1).sort()).toEqual(['C11', 'D9', 'S7']);
      const after = E.viewFor(r.state, 2, ['A', 'B', 'C', 'D']);
      expect(after.kind).toBe(kind);
      expect(after.trump!.title).toBe(kind === 'nt' ? 'No trump' : 'Reverse');
      expect(after.splash).toMatchObject({ label: 'Contract revealed', detail: 'B called for trump' });
    }
  });
  it('pair lowers the bidder side target by 4 (min 16) and raises opponents by 4', () => {
    const base = playState({ revealed: true, wonSinceReveal: [true, true], target: 20, highBid: 20, turn: 0, hands: [['S13', 'S12', 'H7'], [], [], []] });
    const r = E.apply(base, 0, { type: 'pair' });
    expect('state' in r && r.state.target).toBe(16);
    const opp = { ...base, turn: 1, hands: [[], ['S13', 'S12', 'H7'], [], []] };
    const r2 = E.apply(opp, 1, { type: 'pair' });
    expect('state' in r2 && r2.state.target).toBe(24);
  });
  it('seventh card sets trump from the bidder’s 7th card', () => {
    let s = E.init(o, 11);
    // everyone passes except seat 1 who bids 16
    s = (E.apply(s, 1, { type: 'bid', n: 16 }) as any).state;
    s = (E.apply(s, 2, { type: 'passBid' }) as any).state;
    s = (E.apply(s, 3, { type: 'passBid' }) as any).state;
    s = (E.apply(s, 0, { type: 'passBid' }) as any).state;
    expect(s.phase).toBe('trump');
    s = (E.apply(s, 1, { type: 'trump', choice: 'seventh' }) as any).state;
    expect(s.phase).toBe('double');
    expect(s.trump).toBeNull();
    s = (E.apply(s, 2, { type: 'noDouble' }) as any).state;
    s = (E.apply(s, 0, { type: 'noDouble' }) as any).state;
    expect(s.hands[1]).toHaveLength(8);
    expect(s.trump).toBe(s.hands[1][6][0]);
  });
  it('doubling is decided on 4 cards; the other 4 are dealt afterwards', () => {
    let s = E.init(o, 5);
    s = (E.apply(s, 1, { type: 'bid', n: 18 }) as any).state;
    for (const p of [2, 3, 0]) s = (E.apply(s, p, { type: 'passBid' }) as any).state;
    s = (E.apply(s, 1, { type: 'trump', choice: 'H' }) as any).state;
    expect(s.phase).toBe('double');
    expect(s.hands.every((h: string[]) => h.length === 4)).toBe(true);
    expect(E.viewFor(s, 2, ['a', 'b', 'c', 'd']).hand).toHaveLength(4);
    s = (E.apply(s, 2, { type: 'double' }) as any).state;
    expect(s.hands[1]).toHaveLength(4);
    s = (E.apply(s, 1, { type: 'noDouble' }) as any).state;
    expect(s.mult).toBe(2);
    expect(s.hands.every((h: string[]) => h.length === 8)).toBe(true);
  });
  it('doubling multiplies the result', () => {
    let s = playState({ phase: 'trickDone', tricksPlayed: 7, mult: 2, target: 20, points: [10, 0], hands: [[], [], [], []],
      trick: [{ seat: 0, card: 'C7' }, { seat: 1, card: 'C8' }, { seat: 2, card: 'C10' }, { seat: 3, card: 'D7' }] });
    s = E.systemStep(s)!.state;
    expect(s.history.at(-1)!.delta).toEqual([-2, 0]);
  });
});

describe('29 simulations', () => {
  it('bot-only games always finish legally under every option set', () => {
    for (let seed = 1; seed <= 200; seed++)
      simulate(E, { trumpRevealOptional: seed % 2 === 0, allowDouble: seed % 3 !== 0, targetPoints: 3 }, seed);
  });
  it('special contracts and single hand play through', () => {
    for (const choice of ['nt', 'reverse', 'seventh', 'H']) {
      for (let seed = 1; seed <= 30; seed++) {
        let s = E.init({ ...o, allowDouble: false }, seed);
        s = (E.apply(s, 1, { type: 'bid', n: 16 }) as any).state;
        for (const p of [2, 3, 0]) s = (E.apply(s, p, { type: 'passBid' }) as any).state;
        s = (E.apply(s, 1, { type: 'trump', choice }) as any).state;
        expect(s.phase).toBe('single');
        for (const p of [0, 1, 2, 3]) s = (E.apply(s, p, { type: 'single', yes: p === 2 && seed % 2 === 0 }) as any).state;
        expect(s.phase).toBe('play');
        if (seed % 2 === 0) expect(s.single).toBe(2);
        // finish the hand with bots
        let guard = 0;
        while (s.phase !== 'roundDone' && s.phase !== 'over') {
          if (++guard > 500) throw new Error('stuck');
          const pend = E.pending(s);
          if (!pend.length) { s = E.systemStep(s)!.state; continue; }
          const v = E.viewFor(s, pend[0], ['a', 'b', 'c', 'd']);
          const r = E.apply(s, pend[0], E.botAct(v, Math.random));
          if ('error' in r) throw new Error(r.error);
          s = r.state;
        }
      }
    }
  });
});

describe('29: the contract stays secret from the other players', () => {
  it('during the double phase, opponents and partner see the same thing whatever the bidder chose', () => {
    const names = ['A', 'B', 'C', 'D'];
    let s = E.init(E.defaultOptions, 21);
    for (let i = 0; i < 50 && s.phase === 'bid'; i++) {
      const seat = E.pending(s)[0];
      const r = E.apply(s, seat, E.botAct(E.viewFor(s, seat, names), () => 0.5));
      if ('error' in r) throw new Error(r.error);
      s = r.state;
    }
    expect(s.phase).toBe('trump');
    const bidder = s.bidder;
    const seen = (choice: string) => {
      const r = E.apply(s, bidder, { type: 'trump', choice });
      if ('error' in r) throw new Error(r.error);
      return [1, 2, 3].map(k => {
        const v = E.viewFor(r.state, (bidder + k) % 4, names);
        return JSON.stringify({ trump: v.trump, kind: (v as any).kind, badges: v.badges, status: v.status });
      });
    };
    const base = seen('H');
    for (const choice of ['S', 'D', 'C', 'nt', 'reverse', 'seventh']) expect(seen(choice)).toEqual(base);
  });
});
