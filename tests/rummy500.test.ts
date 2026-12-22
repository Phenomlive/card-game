import { mulberry32 } from '../src/core/cards';
import { describe, expect, it } from 'vitest';
import { RummyState, meldPoints, rummyEngine as E, rummyDeck, takeable } from '../src/games/rummy500/engine';
import { cardPoints, findMelds, layOff, meldShape, useFor } from '../src/games/rummy500/melds';
import { simulate } from './helpers';

const names = ['A', 'B', 'C', 'D'];
function act(s: RummyState, seat: number, a: any): RummyState {
  const r = E.apply(s, seat, a);
  if ('error' in r) throw new Error(r.error);
  return r.state;
}
const err = (s: RummyState, seat: number, a: any) => {
  const r = E.apply(s, seat, a);
  return 'error' in r ? r.error : null;
};

/** A hand in progress with chosen cards: seat 1 to play. */
function setup(over: Partial<RummyState>): RummyState {
  const s = E.init(E.defaultOptions, 1);
  return { ...s, hands: [['C2'], ['C3'], ['C4'], ['C5']], stock: ['D2', 'D3', 'D4'], discard: ['S9'], melds: [], turn: 1, phase: 'draw', ...over };
}

describe('rummy melds', () => {
  it('sets and runs, ace high or low but not around the corner', () => {
    expect(meldShape(['H7', 'S7', 'D7'])?.kind).toBe('set');
    expect(meldShape(['H7', 'S7'])).toBeNull();
    expect(meldShape(['H9', 'H7', 'H8'])).toMatchObject({ kind: 'run', cards: ['H7', 'H8', 'H9'] });
    expect(meldShape(['H12', 'H13', 'H14'])).toMatchObject({ kind: 'run', lowAce: false });
    expect(meldShape(['H14', 'H2', 'H3'])).toMatchObject({ kind: 'run', cards: ['H14', 'H2', 'H3'], lowAce: true });
    expect(meldShape(['H13', 'H14', 'H2'])).toBeNull();
    expect(meldShape(['H7', 'H8', 'S9'])).toBeNull();
  });

  it('lay-offs extend the same kind of meld', () => {
    expect(layOff({ kind: 'run', cards: ['H5', 'H6', 'H7'] }, ['H8'])).not.toBeNull();
    expect(layOff({ kind: 'run', cards: ['H5', 'H6', 'H7'] }, ['H9'])).toBeNull();
    expect(layOff({ kind: 'run', cards: ['H5', 'H6', 'H7'] }, ['H8', 'H9'])).not.toBeNull();
    expect(layOff({ kind: 'set', cards: ['H5', 'S5', 'D5'] }, ['C5'])).not.toBeNull();
    expect(layOff({ kind: 'set', cards: ['H5', 'S5', 'D5'] }, ['H6'])).toBeNull();
  });

  it('points: face value for 2–9 (or 5 each), 10 for tens and pictures, ace 15 or 1 when low', () => {
    expect(cardPoints('S14')).toBe(15);
    expect(cardPoints('S14', true)).toBe(1);
    expect(cardPoints('S10')).toBe(10);
    expect(cardPoints('S9')).toBe(9);
    expect(cardPoints('S2')).toBe(2);
    expect(cardPoints('S9', false, true)).toBe(5);
    expect(cardPoints('S13', false, true)).toBe(10);
  });

  it('finds a use for a card', () => {
    expect(useFor('H9', ['H9', 'H8'], [{ id: 0, kind: 'run', cards: ['H5', 'H6', 'H7'] }])).toEqual({ type: 'layoff', meld: 0, cards: ['H8', 'H9'] });
    expect(useFor('S7', ['S7', 'H7', 'D7', 'C9'], [])).toEqual({ type: 'meld', cards: ['S7', 'H7', 'D7'] });
    expect(useFor('S7', ['S7', 'H8'], [])).toBeNull();
    expect(findMelds(['H5', 'H6', 'H7', 'S7', 'D7', 'C2']).length).toBe(1);
  });
});

describe('rummy 500 turns', () => {
  it('draw, meld, discard', () => {
    let s = setup({ hands: [['C2'], ['H5', 'H6', 'H7', 'S13', 'D11'], ['C4'], ['C5']] });
    expect(err(s, 1, { type: 'meld', cards: ['H5', 'H6', 'H7'] })).toMatch(/Draw/);
    s = act(s, 1, { type: 'drawStock' });
    expect(s.hands[1]).toContain('D2');
    s = act(s, 1, { type: 'meld', cards: ['H5', 'H6', 'H7'] });
    expect(meldPoints(s.melds)[1]).toBe(18); // 5 + 6 + 7
    expect(meldPoints(s.melds, 4, true)[1]).toBe(15); // 5 each
    expect(E.viewFor(s, 0, names).rummy!.points).toEqual([0, 18, 0, 0]); // shown in the melds area
    expect(err(s, 1, { type: 'meld', cards: ['S13', 'D11', 'D2'] })).toMatch(/not a set/);
    s = act(s, 1, { type: 'discard', card: 'S13' });
    expect(s.turn).toBe(2);
    expect(s.discard).toEqual(['S9', 'S13']);
    // Seat 2 lays off on seat 1's run; the card scores for seat 2.
    s = { ...s, hands: [s.hands[0], s.hands[1], ['H8', 'C9'], s.hands[3]] };
    s = act(s, 2, { type: 'drawStock' });
    s = act(s, 2, { type: 'layoff', meld: 0, cards: ['H8'] });
    expect(meldPoints(s.melds)).toEqual([0, 18, 8, 0]);
  });

  it('taking from deep in the pile takes everything above, and the card must be used', () => {
    let s = setup({ discard: ['H9', 'S2', 'D13'], hands: [['C2'], ['H7', 'H8', 'C6', 'C7'], ['C4'], ['C5']] });
    expect(takeable(s, 1)).toEqual([0, 2]); // H9 fits 7-8♥; S2 doesn't
    expect(err(s, 1, { type: 'takeDiscard', index: 1 })).toMatch(/meld or lay off/);
    s = act(s, 1, { type: 'takeDiscard', index: 0 });
    expect(s.hands[1]).toEqual(['H7', 'H8', 'C6', 'C7', 'H9', 'S2', 'D13']);
    expect(s.discard).toEqual([]);
    expect(s.mustUse).toBe('H9');
    expect(err(s, 1, { type: 'discard', card: 'S2' })).toMatch(/First meld/);
    // A meld that would leave no way to use H9 is refused.
    s = { ...s, melds: [] };
    s = act(s, 1, { type: 'meld', cards: ['H7', 'H8', 'H9'] });
    expect(s.mustUse).toBeNull();
    s = act(s, 1, { type: 'discard', card: 'S2' });
    expect(s.turn).toBe(2);
  });

  it('the top card taken cannot go straight back', () => {
    let s = setup({ hands: [['C2'], ['H5', 'H6', 'C13'], ['C4'], ['C5']] });
    s = act(s, 1, { type: 'takeDiscard', index: 0 });
    expect(s.mustUse).toBeNull();
    expect(err(s, 1, { type: 'discard', card: 'S9' })).toMatch(/just took/);
    s = act(s, 1, { type: 'discard', card: 'C13' });
  });

  it('going out by melding ends the hand and scores it', () => {
    let s = setup({ hands: [['S14', 'C10'], ['H5', 'H6'], ['C4'], ['C5', 'D9']], stock: ['H7', 'D3'] });
    s = act(s, 1, { type: 'drawStock' });
    s = act(s, 1, { type: 'meld', cards: ['H5', 'H6', 'H7'] });
    expect(s.phase).toBe('roundDone');
    expect(s.history[0]).toEqual([-25, 18, -4, -14]); // face value: 5+6+7 melded; 4 and 5+9 left in hand
    expect(E.viewFor(s, 0, names).splash?.title).toBe('B went out');
  });

  it('with "5 each", every number card scores 5', () => {
    let s = setup({ hands: [['S14', 'C10'], ['H5', 'H6'], ['C4'], ['C5', 'D9']], stock: ['H7', 'D3'], opts: { ...E.defaultOptions, numberPoints: 'five' } });
    s = act(s, 1, { type: 'drawStock' });
    s = act(s, 1, { type: 'meld', cards: ['H5', 'H6', 'H7'] });
    expect(s.history[0]).toEqual([-25, 15, -5, -10]);
  });

  it('with the option on, you keep a card to discard', () => {
    let s = setup({ hands: [['C2'], ['H5', 'H6'], ['C4'], ['C5']], stock: ['H7', 'D3'], opts: { ...E.defaultOptions, discardToGoOut: true } });
    s = act(s, 1, { type: 'drawStock' });
    expect(err(s, 1, { type: 'meld', cards: ['H5', 'H6', 'H7'] })).toMatch(/discard to go out/);
  });

  it('an empty stock: take only to use, or end the hand', () => {
    let s = setup({ stock: [], discard: ['C13', 'S9'], hands: [['C2'], ['H5', 'H6', 'D2'], ['C4'], ['C5']] });
    expect(takeable(s, 1)).toEqual([]);
    expect(E.viewFor(s, 1, names).rummy!.canEnd).toBe(true);
    s = act(s, 1, { type: 'endRound' });
    expect(s.phase).toBe('roundDone');
  });

  it('views hide other hands', () => {
    const s = E.init(E.defaultOptions, 4);
    const json = JSON.stringify(E.viewFor(s, 0, names));
    for (const c of s.hands[2]) expect(json).not.toContain(`"${c}"`);
    for (const c of s.stock) expect(json).not.toContain(`"${c}"`);
  });
});

describe('rummy 500 with 2 to 8 players', () => {
  it('deals 13 each to two players, 7 to more; two decks from five players', () => {
    for (const n of [2, 3, 4, 5, 8]) {
      const s = E.init({ ...E.defaultOptions, players: n }, n);
      const all = [...s.hands.flat(), ...s.stock, ...s.discard];
      expect(s.hands.length).toBe(n);
      expect(s.hands.every(h => h.length === (n === 2 ? 13 : 7))).toBe(true);
      expect(all.length).toBe(n >= 5 ? 104 : 52);
      expect(new Set(all).size).toBe(all.length); // every card id is unique
      expect(s.scores.length).toBe(n);
      expect(E.playerCount!({ ...E.defaultOptions, players: n })).toBe(n);
      expect(E.viewFor(s, 0, []).scoreboard!.lines.length).toBe(n);
    }
    expect(rummyDeck(6)).toContain('H7b');
  });

  it('a low ace in a run scores 1', () => {
    let s = setup({ hands: [['C2'], ['S14', 'S2', 'C9', 'C13'], ['C4'], ['C5']], stock: ['S3', 'D3'] });
    s = act(s, 1, { type: 'drawStock' });
    s = act(s, 1, { type: 'meld', cards: ['S14', 'S2', 'S3'] });
    expect(meldPoints(s.melds)[1]).toBe(1 + 2 + 3);
  });

  it('turns go round every seat, and whole games finish', () => {
    for (const n of [2, 3, 5, 6, 8]) {
      const s = simulate(E, { players: n, target: 200 }, n * 7, 120000, ['hard', 'normal', 'easy', 'normal', 'hard', 'normal', 'easy', 'hard']) as RummyState;
      expect(s.phase).toBe('over');
      expect(s.scores.length).toBe(n);
    }
  });
});

describe('rummy 500 bots', () => {
  it('play whole games legally at every level', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = simulate(E, { target: 300, discardToGoOut: seed % 2 === 0 }, seed, 60000, seed % 3 ? ['hard', 'easy', 'normal', 'hard'] : ['normal', 'normal', 'normal', 'normal']) as RummyState;
      expect(s.phase).toBe('over');
      expect(Math.max(...s.scores)).toBeGreaterThanOrEqual(300);
    }
  });

  it('hard bots beat easy ones', () => {
    let hard = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const s = simulate(E, { target: 300 }, seed, 60000, ['hard', 'easy', 'hard', 'easy']) as RummyState;
      if (s.winner! % 2 === 0) hard++;
    }
    expect(hard).toBeGreaterThan(36);
  });
});

describe('rummy 500: two decks, cards offered from the pile can always be used', () => {
  it('a twin from the other deck never counts as the card itself', () => {
    // 5 players (two decks). On the table: H5-H6b-H7. The pile has H6 at the bottom: no way to use it.
    const base = E.init({ ...E.defaultOptions, players: 5 }, 3);
    const s: RummyState = {
      ...base, turn: 1, phase: 'draw', stock: ['D2', 'D3'], discard: ['H6', 'C13', 'S9'],
      hands: [['C2'], ['H8', 'C5', 'D9', 'S4'], ['C4'], ['C5b'], ['C6']],
      melds: [{ id: 0, kind: 'run', cards: ['H5', 'H6b', 'H7'], lowAce: false, owners: [0, 0, 0], by: 0 }],
    };
    expect(takeable(s, 1)).toEqual([2]);
    const use = useFor('H6', ['H6', 'H8', 'C5', 'H6b'], []);
    expect(use === null || use.cards.includes('H6')).toBe(true);
  });

  it('the smallest use is found, so "must discard to go out" doesn’t refuse a usable card', () => {
    expect(useFor('H5', ['H5', 'H6', 'H7', 'H8'], [])).toEqual({ type: 'meld', cards: ['H5', 'H6', 'H7'] });
  });

  it('taking any offered card from the pile, the turn can always be finished (5–8 players)', () => {
    let checked = 0;
    for (let seed = 1; seed <= 24; seed++) {
      let s = E.init({ ...E.defaultOptions, players: 5 + (seed % 4), discardToGoOut: seed % 2 === 0 }, seed);
      const rand = mulberry32(seed);
      for (let step = 0; step < 4000 && !E.isOver(s); step++) {
        const p = E.pending(s);
        if (!p.length) { s = E.systemStep(s)!.state; continue; }
        const seat = p[0];
        const v = E.viewFor(s, seat, names);
        let a = E.botAct(v, rand, 'normal');
        // Seat 0 plays like a curious human: takes a random offered card from deep in the pile.
        const deep = v.rummy!.takeable.filter(i => i < s.discard.length - 1);
        if (seat === 0 && s.phase === 'draw' && deep.length) a = { type: 'takeDiscard', index: deep[Math.floor(rand() * deep.length)] };
        const r = E.apply(s, seat, a);
        if ('error' in r) throw new Error(`seed ${seed}: ${r.error}`);
        s = r.state;
        if (a.type === 'takeDiscard' && s.mustUse) {
          checked++;
          // The bot (or the runner's fallback) must be able to finish this turn.
          for (let k = 0; k < 20 && s.turn === seat && s.phase === 'meld'; k++) {
            const r2 = E.apply(s, seat, E.botAct(E.viewFor(s, seat, names), rand, 'normal'));
            const r3 = 'error' in r2 ? E.apply(s, seat, E.fallback!(s, seat)!) : r2;
            if ('error' in r3) throw new Error(`seed ${seed}: stuck after taking from the pile: ${r3.error}`);
            s = r3.state;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(20);
  });
});
