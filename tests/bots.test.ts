import { describe, expect, it } from 'vitest';
import { ENGINES } from '../src/games';
import { BotLevel } from '../src/core/types';
import { isMaster, outstanding } from '../src/core/bots';
import { sanitizeOptions } from '../src/net/core';
import { FULL_RANKS, makeDeck, rankOf } from '../src/core/cards';
import { simulate } from './helpers';

const N = 150;

describe('bot levels', () => {
  it('card memory: masters and outstanding cards', () => {
    const deck = makeDeck(FULL_RANKS);
    expect(isMaster('H13', ['H13'], [], deck, rankOf)).toBe(false); // the A♥ is still out
    expect(isMaster('H13', ['H13'], ['H14'], deck, rankOf)).toBe(true);
    expect(isMaster('H12', ['H12', 'H14'], ['H13'], deck, rankOf)).toBe(true);
    expect(outstanding('S', ['S2', 'S3'], ['S4'], deck)).toBe(10);
  });

  it('the level is a normal, sanitised option in every game', () => {
    for (const id of ['callbridge', 'hearts', 'twentynine', 'bridge', 'rummy500', 'holdem'] as const) {
      expect(ENGINES[id].defaultOptions.botLevel).toBe('normal');
      expect(sanitizeOptions(id, { botLevel: 'hard' }).botLevel).toBe('hard');
      expect(sanitizeOptions(id, { botLevel: 'cheat' }).botLevel).toBe('normal');
    }
  });

  it('every level only makes legal moves, in every game', () => {
    const mixes: BotLevel[][] = [['easy', 'hard', 'normal', 'hard'], ['hard', 'hard', 'easy', 'easy']];
    for (let seed = 1; seed <= 12; seed++) {
      const levels = mixes[seed % 2];
      simulate(ENGINES.callbridge, { rounds: 3, mustBeat: seed % 3 === 0 }, seed, 20000, levels);
      simulate(ENGINES.hearts, { targetScore: 50 }, seed, 20000, levels);
      simulate(ENGINES.twentynine, { targetPoints: 3 }, seed, 40000, levels);
      simulate(ENGINES.bridge, { scoring: seed % 3 === 0 ? 'rubber' : 'chicago' }, seed, 60000, levels);
      simulate(ENGINES.rummy500, { target: 200 }, seed, 60000, levels);
      simulate(ENGINES.holdem, { players: 4, chips: 300, blindEvery: 4 }, seed, 100000, levels);
    }
  });

  function hearts(test: BotLevel) {
    let me = 0, others = 0;
    for (let seed = 1; seed <= N; seed++) {
      const s = simulate(ENGINES.hearts, {}, seed, 20000, [test, 'normal', 'normal', 'normal']);
      me += s.scores[0];
      others += (s.scores[1] + s.scores[2] + s.scores[3]) / 3;
    }
    return { me: me / N, others: others / N };
  }
  function twentyNine(test: BotLevel) {
    let wins = 0;
    for (let seed = 1; seed <= N; seed++) if (simulate(ENGINES.twentynine, {}, seed, 40000, [test, 'normal', test, 'normal']).winnerTeam === 0) wins++;
    return wins / N;
  }
  function callBridge(test: BotLevel) {
    let me = 0, others = 0;
    for (let seed = 1; seed <= N; seed++) {
      const s = simulate(ENGINES.callbridge, {}, seed, 20000, [test, 'normal', 'normal', 'normal']);
      me += s.scores[0];
      others += (s.scores[1] + s.scores[2] + s.scores[3]) / 3;
    }
    return { me: me / N, others: others / N };
  }

  it('hard bots beat normal bots, and easy bots lose to them', () => {
    const hh = hearts('hard');
    const he = hearts('easy');
    expect(hh.me).toBeLessThan(hh.others); // Hearts: lower is better
    expect(he.me).toBeGreaterThan(he.others);
    expect(twentyNine('hard')).toBeGreaterThan(0.55);
    expect(twentyNine('easy')).toBeLessThan(0.4);
    const ch = callBridge('hard');
    const ce = callBridge('easy');
    expect(ch.me).toBeGreaterThan(ch.others);
    expect(ce.me).toBeLessThan(ce.others);
  }, 120_000);
});
