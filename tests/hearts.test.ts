import { describe, expect, it } from 'vitest';
import { heartsEngine as E, legalCards, HeartsState } from '../src/games/hearts/engine';
import { simulate } from './helpers';

function base(over: Partial<HeartsState>): HeartsState {
  const s = E.init(E.defaultOptions, 1);
  return { ...s, phase: 'play', firstTrick: false, ...over };
}

describe('hearts rules', () => {
  it('announces who broke hearts', () => {
    const s = base({ hands: [['C5'], ['H3', 'S2'], [], []], turn: 1, trick: [{ seat: 0, card: 'C9' }], heartsBroken: false, brokenBy: null });
    expect(E.viewFor(s, 0, ['A', 'B', 'C', 'D']).splash).toBeNull();
    const r = E.apply(s, 1, { type: 'play', card: 'H3' });
    if (!('state' in r)) throw new Error(r.error);
    expect(E.viewFor(r.state, 0, ['A', 'B', 'C', 'D']).splash).toMatchObject({ label: 'Hearts broken', detail: 'B played the first heart' });
    expect(E.viewFor(r.state, 1, ['A', 'B', 'C', 'D']).splash!.detail).toBe('You played the first heart');
  });
  it('first lead must be 2 of clubs', () => {
    const s = base({ hands: [['C2', 'C5', 'H3'], [], [], []], turn: 0, firstTrick: true, trick: [] });
    expect(legalCards(s, 0)).toEqual(['C2']);
  });
  it('cannot lead hearts until broken', () => {
    const s = base({ hands: [['H2', 'D5'], [], [], []], turn: 0, trick: [], heartsBroken: false });
    expect(legalCards(s, 0)).toEqual(['D5']);
    expect(legalCards({ ...s, heartsBroken: true }, 0)).toEqual(['H2', 'D5']);
  });
  it('no points on the first trick when possible', () => {
    const s = base({ hands: [[], ['H2', 'S12', 'D5'], [], []], turn: 1, firstTrick: true, trick: [{ seat: 0, card: 'C2' }] });
    expect(legalCards(s, 1)).toEqual(['D5']);
  });
  it('shooting the moon gives everyone else 26', () => {
    let s = base({
      hands: [[], [], [], []],
      taken: [['S12', ...Array.from({ length: 13 }, (_, i) => 'H' + (i + 2))], [], [], []],
      trick: [{ seat: 0, card: 'C14' }, { seat: 1, card: 'C2' }, { seat: 2, card: 'C3' }, { seat: 3, card: 'C4' }],
      phase: 'trickDone',
    });
    s = E.systemStep(s)!.state;
    expect(s.history.at(-1)).toEqual([0, 26, 26, 26]);
  });
  it('bot-only games always finish legally', () => {
    for (let seed = 1; seed <= 150; seed++) simulate(E, { jackOfDiamonds: seed % 2 === 0 }, seed);
  });

  it('Q♠ cannot be discarded on another suit until hearts are broken', () => {
    const base = E.init(E.defaultOptions, 3);
    const s = { ...base, phase: 'play' as const, firstTrick: false, heartsBroken: false, turn: 1,
      trick: [{ seat: 0, card: 'C5' }], hands: [[], ['S12', 'D4', 'H9'], [], []] };
    expect(legalCards(s, 1)).toEqual(['D4', 'H9']);
    expect(legalCards({ ...s, heartsBroken: true }, 1)).toContain('S12');
    expect(legalCards({ ...s, hands: [[], ['S12'], [], []] }, 1)).toEqual(['S12']); // nothing else to play
    expect(legalCards({ ...s, opts: { ...s.opts, queenAfterBroken: false } }, 1)).toContain('S12');
    // Following spades with the queen is always allowed.
    expect(legalCards({ ...s, trick: [{ seat: 0, card: 'S5' }] }, 1)).toEqual(['S12']);
  });
  it('hearts are sorted to the right end of the hand', () => {
    const s = E.init({ ...E.defaultOptions, passing: false }, 9);
    const hand = E.viewFor(s, 0, ['a', 'b', 'c', 'd']).hand;
    const firstHeart = hand.findIndex(c => c[0] === 'H');
    if (firstHeart >= 0) expect(hand.slice(firstHeart).every(c => c[0] === 'H')).toBe(true);
  });
});
