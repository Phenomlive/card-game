import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ENGINES } from '../src/games';
import { GameRunner, SeatSlot } from '../src/session/runner';

const seats = (n = 4): SeatSlot[] => [{ kind: 'human', name: 'Me', connected: true }, ...Array.from({ length: n - 1 }, (_, i): SeatSlot => ({ kind: 'bot', name: 'B' + (i + 1) }))];

describe('turn timer', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  for (const id of ['callbridge', 'twentynine', 'hearts', 'bridge', 'rummy500', 'holdem'] as const) {
    it(`${id}: an idle human is auto-played and the game keeps going`, () => {
      const E = ENGINES[id];
      const r = new GameRunner(E, E.defaultOptions, seats(E.playerCount?.(E.defaultOptions) ?? 4), () => {}, 10, 42);
      r.schedule();
      // Nobody ever acts for seat 0: run 30 simulated minutes.
      for (let i = 0; i < 1800; i++) vi.advanceTimersByTime(1000);
      const s = r.state;
      // Progress was made: hands were completed (history grows) or the game ended.
      expect(s.history.length > 0 || E.isOver(s)).toBe(true);
      r.stop();
    });
  }

  it('shows the clock to the human on turn, with time counting down', () => {
    const E = ENGINES.hearts; // starts with a simultaneous pass phase
    const r = new GameRunner(E, E.defaultOptions, seats(), () => {}, 20, 7);
    r.schedule();
    vi.advanceTimersByTime(5000); // bots pass meanwhile
    const v = r.view(0);
    expect(v.timer?.seats).toEqual([0]);
    expect(v.timer!.endsIn).toBeLessThanOrEqual(15000);
    expect(v.timer!.endsIn).toBeGreaterThan(14000);
    vi.advanceTimersByTime(15001);
    expect(r.state.phase).not.toBe('pass');
    r.stop();
  });

  it('no timer when turnSeconds is 0', () => {
    const E = ENGINES.callbridge;
    const r = new GameRunner(E, E.defaultOptions, seats(), () => {}, 0, 3);
    r.schedule();
    vi.advanceTimersByTime(600000);
    expect(r.view(0).timer).toBeUndefined();
    expect(E.pending(r.state).length + (r.state.phase === 'call' ? 0 : 1)).toBeGreaterThan(0);
    r.stop();
  });
});
