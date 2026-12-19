import { describe, expect, it } from 'vitest';
import { trickWinner, wouldWin } from '../src/core/trick';
import { rankOf } from '../src/core/cards';
import { normalStrength, reverseStrength } from '../src/games/twentynine/rules';

const r = (c: string) => rankOf(c);

describe('trick winner', () => {
  it('highest of led suit wins with no trump', () => {
    expect(trickWinner([{ seat: 0, card: 'H5' }, { seat: 1, card: 'H12' }, { seat: 2, card: 'S14' }, { seat: 3, card: 'H9' }], null, r)).toBe(1);
  });
  it('trump beats led suit', () => {
    expect(trickWinner([{ seat: 0, card: 'H14' }, { seat: 1, card: 'S2' }, { seat: 2, card: 'H13' }, { seat: 3, card: 'S3' }], 'S', r)).toBe(3);
  });
  it('29 normal order: J beats 9 beats A', () => {
    const t = [{ seat: 0, card: 'D14' }, { seat: 1, card: 'D9' }, { seat: 2, card: 'D11' }, { seat: 3, card: 'D10' }];
    expect(trickWinner(t, null, normalStrength)).toBe(2);
  });
  it('29 reverse order: 7 is highest, J lowest', () => {
    const t = [{ seat: 0, card: 'D11' }, { seat: 1, card: 'D9' }, { seat: 2, card: 'D7' }, { seat: 3, card: 'D8' }];
    expect(trickWinner(t, null, reverseStrength)).toBe(2);
    expect(wouldWin([{ seat: 0, card: 'D8' }], 'D11', null, reverseStrength)).toBe(false);
  });
});
