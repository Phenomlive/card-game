import { describe, expect, it } from 'vitest';
import { callBridgeEngine as E, roundScore, legalCards, CallBridgeState } from '../src/games/callbridge/engine';
import { simulate } from './helpers';

const o = E.defaultOptions;

describe('call bridge scoring (tenths)', () => {
  it('made exactly', () => expect(roundScore(4, 4, o)).toEqual({ pts: 40, made: true }));
  it('overtricks +0.1', () => expect(roundScore(4, 6, o)).toEqual({ pts: 42, made: true }));
  it('under is -call', () => expect(roundScore(4, 3, o)).toEqual({ pts: -40, made: false }));
  it('overtrick penalty at threshold', () => {
    const p = { ...o, overtrickPenalty: true, overtrickThreshold: 2 };
    expect(roundScore(4, 5, p)).toEqual({ pts: 41, made: true });
    expect(roundScore(4, 6, p)).toEqual({ pts: -40, made: false });
  });
  it('no bonus when disabled', () => expect(roundScore(3, 5, { ...o, overtrickBonus: false }).pts).toBe(30));
});

describe('call bridge play', () => {
  it('must follow suit, else must trump', () => {
    const s0 = E.init(o, 3);
    const s: CallBridgeState = { ...s0, phase: 'play', turn: 1, trick: [{ seat: 0, card: 'H5' }], hands: [[], ['H2', 'S3', 'D4'], [], []] };
    expect(legalCards(s, 1)).toEqual(['H2']);
    const s2 = { ...s, hands: [[], ['S3', 'D4'], [], []] };
    expect(legalCards(s2, 1)).toEqual(['S3']);
    expect(legalCards({ ...s2, opts: { ...o, mustTrump: false } }, 1)).toEqual(['S3', 'D4']);
  });
  it('bot-only games always finish legally, with every option combination', () => {
    for (let seed = 1; seed <= 150; seed++)
      simulate(E, { overtrickPenalty: seed % 2 === 0, mustBeat: seed % 3 === 0, targetScore: seed % 5 === 0 ? 15 : 0, eightInstantWin: seed % 4 !== 0 }, seed);
  });
});

describe('call bridge void announcement', () => {
  it('announces suits a player was dealt none of, to everyone', () => {
    // find a deal where some seat is void in a suit
    for (let seed = 1; seed < 500; seed++) {
      const s = E.init(o, seed);
      const seat = s.voids.findIndex(v => v.length > 0);
      if (seat < 0) continue;
      const suit = s.voids[seat][0];
      expect(s.hands[seat].some(c => c[0] === suit)).toBe(false);
      const other = (seat + 1) % 4;
      const v = E.viewFor(s, other, ['A', 'B', 'C', 'D']);
      expect(v.seatInfo[seat]).toMatch(/off$/);
      expect(v.badges.some(b => b.includes('off'))).toBe(true);
      // turned off: nothing is revealed
      const quiet = E.viewFor({ ...s, opts: { ...o, announceVoids: false } }, other, ['A', 'B', 'C', 'D']);
      expect(quiet.seatInfo[seat]).not.toMatch(/off/);
      expect(quiet.badges.some(b => b.includes('off'))).toBe(false);
      return;
    }
    throw new Error('no void found in 500 deals');
  });
});
