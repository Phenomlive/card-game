import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomCore, Sink, cleanName, newLobby, sanitizeOptions } from '../src/net/core';
import { AWAY_GRACE, GameRunner, SeatSlot } from '../src/session/runner';
import { HostMsg, LobbyState } from '../src/net/protocol';
import { ENGINES } from '../src/games';

/** A fake player connection that records what the room sends it. */
function player(id: string) {
  const got: HostMsg[] = [];
  const sink: Sink & { got: HostMsg[]; closed: boolean } = {
    id,
    got,
    closed: false,
    send: m => got.push(structuredClone(m)),
    close() {
      this.closed = true;
    },
  };
  return sink;
}
const lastLobby = (p: { got: HostMsg[] }) => [...p.got].reverse().find(m => m.t === 'lobby') as Extract<HostMsg, { t: 'lobby' }>;
const lastView = (p: { got: HostMsg[] }) => [...p.got].reverse().find(m => m.t === 'view') as Extract<HostMsg, { t: 'view' }>;

function serverRoom(game: 'callbridge' | 'hearts' | 'twentynine' | 'rummy500' = 'callbridge') {
  return new RoomCore(newLobby(game, {}, 0, true, 'ABCDE'), 'tokA', { lobbyGraceMs: 30_000 });
}

describe('room core (shared by the browser host and the server)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('seats players, hides tokens, and only the owner controls the room', () => {
    const core = serverRoom();
    const a = player('a1');
    const b = player('b1');
    core.hello('tokA', 'Asha', a);
    core.hello('tokB', 'Bilal', b);
    const lb = lastLobby(b);
    expect(lb.you).toBe(1);
    expect(lb.lobby.owner).toBe(0);
    expect(JSON.stringify(lb)).not.toContain('tokA');
    expect(JSON.stringify(lb)).not.toContain('tokB');

    core.message('tokB', { t: 'options', opts: { rounds: 9 } });
    core.message('tokB', { t: 'start' });
    expect(core.lobby.options.rounds).not.toBe(9);
    expect(core.lobby.started).toBe(false);

    core.message('tokA', { t: 'options', opts: { rounds: 9 } });
    core.message('tokA', { t: 'start' });
    expect(core.lobby.options.rounds).toBe(9);
    expect(core.lobby.started).toBe(true);
    core.closeAll('');
  });

  it('seats follow the player count, but never drop a seated player', () => {
    const core = serverRoom();
    const a = player('a1');
    const b = player('b1');
    core.hello('tokA', 'Asha', a);
    core.hello('tokB', 'Bilal', b);
    core.message('tokA', { t: 'game', id: 'rummy500' });
    expect(core.lobby.seats.length).toBe(4);
    core.message('tokA', { t: 'options', opts: { players: 7 } });
    expect(core.lobby.seats.length).toBe(7);
    expect(core.lobby.seats.slice(2).every(s => s.kind === 'open')).toBe(true);
    core.message('tokB', { t: 'sit', seat: 6 });
    expect(lastLobby(b).you).toBe(6);
    // Shrinking to 2 keeps both humans: Bilal moves up as the empty seats go.
    core.message('tokA', { t: 'options', opts: { players: 2 } });
    expect(core.lobby.seats.map(s => s.kind)).toEqual(['human', 'human']);
    expect(lastLobby(b).you).toBe(1);
    // It can't go below the humans already seated (the option is raised to match).
    core.message('tokA', { t: 'game', id: 'hearts' });
    expect(core.lobby.seats.length).toBe(4);
    core.message('tokA', { t: 'start' });
    expect(core.runner!.state.hands.length).toBe(4);
    core.closeAll('');
  });

  it('a 6-player rummy game against bots starts with 5 bots, all named differently', () => {
    const lobby = newLobby('rummy500', { players: 6 }, 0, false, null);
    expect(lobby.seats.length).toBe(6);
    const core = new RoomCore(lobby, 'me');
    core.hello('me', 'Asha', player('m'));
    core.start('me');
    const names = core.lobby.seats.map(s => s.name);
    expect(new Set(names).size).toBe(6);
    expect(core.runner!.state.hands.length).toBe(6);
    core.closeAll('');
  });

  it('rematch: only the owner, only after game over; same seats and rules, fresh game', () => {
    const core = serverRoom();
    const a = player('a1');
    const b = player('b1');
    core.hello('tokA', 'Asha', a);
    core.hello('tokB', 'Bilal', b);
    core.message('tokA', { t: 'options', opts: { rounds: 3 } });
    core.start('tokA');
    const first = core.runner!;
    core.message('tokA', { t: 'rematch' }); // not over yet
    expect(core.runner).toBe(first);

    first.state = { ...first.state, phase: 'over', winner: 0, winReason: 'wins' };
    core.message('tokB', { t: 'rematch' }); // not the owner
    expect(core.runner).toBe(first);

    core.message('tokA', { t: 'rematch' });
    expect(core.runner).not.toBe(first);
    expect(core.runner!.state.phase).toBe('call');
    expect(core.runner!.state.opts.rounds).toBe(3);
    expect(core.lobby.started).toBe(true);
    expect(lastView(b).view!.over).toBe(false);
    const seatNames = lastLobby(b).lobby.seats.map(s => s.name);
    expect(seatNames.slice(0, 2)).toEqual(['Asha', 'Bilal']);
    expect(new Set(seatNames).size).toBe(4); // empty seats got different bot names
    core.closeAll('');
  });

  it('each player is sent only their own hand', () => {
    const core = serverRoom('hearts');
    const a = player('a1');
    const b = player('b1');
    core.hello('tokA', 'A', a);
    core.hello('tokB', 'B', b);
    core.start('tokA');
    const state = core.runner!.state;
    const va = lastView(a).view!;
    const vb = lastView(b).view!;
    expect(va.hand.sort()).toEqual([...state.hands[0]].sort());
    expect(vb.hand.sort()).toEqual([...state.hands[1]].sort());
    for (const c of state.hands[1]) expect(JSON.stringify(va)).not.toContain(`"${c}"`);
    core.closeAll('');
  });

  it('a lobby refresh keeps the seat; leaving for good frees it after the grace period', () => {
    const core = serverRoom();
    core.hello('tokA', 'A', player('a1'));
    core.hello('tokB', 'B', player('b1'));
    core.drop('tokB', 'b1');
    expect(core.lobby.seats[1].kind).toBe('human');
    core.hello('tokB', 'B', player('b2')); // reconnect
    expect(core.seatOf('tokB')).toBe(1);
    core.drop('tokB', 'b2');
    vi.advanceTimersByTime(30_001);
    expect(core.lobby.seats[1].kind).toBe('open');
  });

  it('a stale connection closing does not disconnect the newer one', () => {
    const core = serverRoom();
    const old = player('a1');
    core.hello('tokA', 'A', old);
    core.hello('tokA', 'A', player('a2')); // second tab or reconnect
    expect(old.closed).toBe(true);
    core.drop('tokA', 'a1');
    expect(core.lobby.seats[0].connected).toBe(true);
  });

  it('control passes to another player while the owner is away, and back when they return', () => {
    const core = serverRoom();
    core.hello('tokA', 'A', player('a1'));
    const b = player('b1');
    core.hello('tokB', 'B', b);
    core.drop('tokA', 'a1');
    expect(lastLobby(b).lobby.owner).toBe(1);
    expect(core.isOwner('tokB')).toBe(true);
    core.hello('tokA', 'A', player('a2'));
    expect(core.isOwner('tokA')).toBe(true);
    expect(core.isOwner('tokB')).toBe(false);
  });

  it('kicking sends the player away and frees the seat', () => {
    const core = serverRoom();
    core.hello('tokA', 'A', player('a1'));
    const b = player('b1');
    core.hello('tokB', 'B', b);
    core.setSeatKind('tokB', 0, 'open'); // not the owner: ignored
    expect(core.lobby.seats[0].kind).toBe('human');
    core.setSeatKind('tokA', 1, 'bot');
    expect(b.got.some(m => m.t === 'kicked')).toBe(true);
    expect(core.lobby.seats[1].kind).toBe('bot');
  });

  it('pauses when every human has left, and a saved game resumes after a restore', () => {
    const core = serverRoom('callbridge');
    core.hello('tokA', 'A', player('a1'));
    core.start('tokA');
    core.drop('tokA', 'a1');
    const before = JSON.stringify(core.runner!.state);
    vi.advanceTimersByTime(60_000);
    expect(JSON.stringify(core.runner!.state)).toBe(before); // nobody there: bots wait

    // Simulate the server being evicted from memory and woken again.
    const snap = structuredClone(core.snapshot());
    core.closeAll('');
    const back = RoomCore.restore(snap, { lobbyGraceMs: 30_000 });
    const a = player('a2');
    back.resume();
    back.hello('tokA', 'A', a);
    expect(lastView(a).view!.hand.length).toBeGreaterThan(0);
    // No turn timer here, so the bots play on until it is the human's turn, then wait.
    vi.advanceTimersByTime(10_000);
    const v = lastView(a).view!;
    expect(ENGINES.callbridge.pending(back.runner!.state)).toContain(0);
    expect(v.prompt || v.legal.length).toBeTruthy();
    back.closeAll('');
  });

  it('rejects unknown options, bad values and fake game ids', () => {
    const o = sanitizeOptions('callbridge', { rounds: 1e9, evil: 'x', overtrickPenalty: 'yes', __proto__: { polluted: 1 } });
    expect(o.evil).toBeUndefined();
    expect(o.rounds).toBeLessThanOrEqual(ENGINES.callbridge.optionFields.find(f => f.key === 'rounds')!.max!);
    expect(o.overtrickPenalty).toBe(true);
    expect(({} as any).polluted).toBeUndefined();

    const core = serverRoom();
    core.hello('tokA', 'A', player('a1'));
    core.setGame('tokA', 'constructor' as any);
    expect(core.lobby.gameId).toBe('callbridge');
    core.setGame('tokA', 'hearts');
    expect(core.lobby.gameId).toBe('hearts');
  });

  it('local play: the host is seat 0 with three bots', () => {
    const lobby: LobbyState = newLobby('twentynine', {}, 0, false, null);
    const core = new RoomCore(lobby, 'me');
    const me = player('local');
    core.hello('me', 'Me', me);
    expect(core.lobby.seats.map(s => s.kind)).toEqual(['human', 'bot', 'bot', 'bot']);
    core.start('me');
    expect(lastView(me).view!.seat).toBe(0);
    core.closeAll('');
  });
});

describe('room: protections added after the review', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('won’t switch to a game with fewer seats than the people sitting down', () => {
    const core = serverRoom();
    const ps = ['a', 'b', 'c', 'd', 'e'].map(k => player(k));
    core.hello('tokA', 'Asha', ps[0]);
    core.message('tokA', { t: 'game', id: 'rummy500' });
    core.message('tokA', { t: 'options', opts: { players: 5 } });
    ['B', 'C', 'D', 'E'].forEach((k, i) => core.hello('tok' + k, k, ps[i + 1]));
    expect(core.lobby.seats.filter(s => s.kind === 'human').length).toBe(5);
    core.message('tokA', { t: 'game', id: 'hearts' });
    expect(core.lobby.gameId).toBe('rummy500');
    expect(core.lobby.seats.length).toBe(5);
    expect(ps[0].got.some(m => m.t === 'error' && /5 people/.test(m.msg))).toBe(true);
    core.closeAll('');
  });

  it('options are rounded to whole steps; names are cleaned', () => {
    expect(sanitizeOptions('callbridge', { minCall: 1.5 }).minCall).toBe(2);
    expect(sanitizeOptions('twentynine', { minBid: 16.4 }).minBid).toBe(16);
    expect(cleanName('Mitu (away)')).toBe('Mitu');
    expect(cleanName('Ri\u200bfi (bot) (away)')).toBe('Rifi');
    expect(cleanName({ toString: 0 })).toBe('Player');
    expect(cleanName('   ')).toBe('Player');
  });

  it('a saved game this version can’t read goes back to the lobby instead of breaking the room', () => {
    const core = serverRoom('hearts');
    core.hello('tokA', 'Asha', player('a1'));
    core.start('tokA');
    const snap = structuredClone(core.snapshot());
    core.closeAll('');
    snap.game!.state = { phase: 'play', nonsense: true }; // what an old, incompatible save looks like to new code
    const back = RoomCore.restore(snap);
    expect(back.lobby.started).toBe(false);
    expect(back.runner).toBeNull();
    const a = player('a2');
    back.hello('tokA', 'Asha', a);
    expect(a.got.some(m => m.t === 'error' && /couldn’t be continued/.test(m.msg))).toBe(true);
    back.closeAll('');
  });

  it('a dropped player gets a grace period, then a bot plays; they hear about it when back', () => {
    const core = serverRoom('hearts');
    const a = player('a1');
    const b = player('b1');
    core.hello('tokA', 'Asha', a);
    core.hello('tokB', 'Bilal', b);
    core.start('tokA');
    // Hearts starts with everyone passing: Bilal drops before passing.
    core.drop('tokB', 'b1');
    vi.advanceTimersByTime(AWAY_GRACE - 2000);
    expect(core.runner!.state.passes[1]).toBeNull(); // still waiting for Bilal
    vi.advanceTimersByTime(4000);
    expect(core.runner!.standIn[1]).toBeGreaterThan(0);
    const b2 = player('b2');
    core.hello('tokB', 'Bilal', b2);
    expect(b2.got.some(m => m.t === 'info' && /bot made/.test(m.msg))).toBe(true);
    core.closeAll('');
  });

  it('when a bot’s move is refused, the game’s fallback keeps the table going', () => {
    const broken = { ...ENGINES.holdem, botAct: () => ({ type: 'nonsense' }) };
    const seats: SeatSlot[] = [{ kind: 'human', name: 'Me', connected: true }, ...[1, 2, 3].map(i => ({ kind: 'bot' as const, name: 'B' + i }))];
    const r = new GameRunner(broken, { ...broken.defaultOptions, players: 4 }, seats, () => {}, 0, 3);
    r.schedule();
    const start = r.state.handNo;
    // Seat 0 (human) acts first? Make every human move a check/call so only bots decide the rest.
    for (let i = 0; i < 400 && r.state.handNo === start; i++) {
      if (ENGINES.holdem.pending(r.state)[0] === 0) r.act(0, broken.fallback!(r.state, 0)!);
      vi.advanceTimersByTime(1500);
    }
    expect(r.state.handNo).toBeGreaterThan(start);
    r.stop();
  });
});
