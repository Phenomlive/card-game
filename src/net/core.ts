import { Action, GameId } from '../core/types';
import { ENGINES } from '../games';
import { GameRunner, SeatSlot } from '../session/runner';
import { ClientMsg, HostMsg, LobbyState } from './protocol';

// Shared by the browser host (peer-to-peer and vs bots) and the Cloudflare server, so nothing here
// may touch the DOM or a particular network transport.

/** One connection to one player. `id` tells a stale connection from a newer one with the same token. */
export interface Sink {
  id: string;
  send(msg: HostMsg): void;
  close(): void;
}

export interface RoomSnapshot {
  lobby: LobbyState; // seats still carry their tokens: never send a snapshot to a client
  owner: string;
  game: { state: any } | null;
}

const BOT_NAMES = ['Rafi (bot)', 'Mitu (bot)', 'Sami (bot)', 'Tania (bot)', 'Joy (bot)', 'Nila (bot)', 'Rumi (bot)', 'Tuhin (bot)'];
const OPEN: SeatSlot = { kind: 'open', name: 'Open' };

export interface CoreHooks {
  /** After any change worth saving (lobby, seats, game state). */
  changed?(): void;
  /** The owner changed options or the timer: e.g. remember them for next time. */
  settings?(lobby: LobbyState): void;
  /** Starting options for a game. */
  optionsFor?(id: GameId): any;
  /** How long a player who drops out of the lobby keeps their seat. 0 = free it at once. */
  lobbyGraceMs?: number;
}

/**
 * The authoritative room: lobby, seats, owner controls and the game runner. Players only ever
 * receive their own redacted view.
 */
export class RoomCore {
  runner: GameRunner | null = null;
  readonly conns = new Map<string, Sink>(); // token -> live connection
  private graceTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private stopped = false;

  constructor(
    public lobby: LobbyState,
    /** Token of the player who controls the room. */
    public owner: string,
    private hooks: CoreHooks = {},
  ) {}

  static restore(snap: RoomSnapshot, hooks: CoreHooks = {}): RoomCore {
    const core = new RoomCore(snap.lobby, snap.owner, hooks);
    // Nobody is connected until their socket is attached again.
    for (const s of core.lobby.seats) if (s.kind === 'human') s.connected = false;
    if (snap.game && snap.lobby.started) {
      core.runner = core.makeRunner();
      core.runner.state = snap.game.state;
    }
    return core;
  }

  snapshot(): RoomSnapshot {
    return { lobby: this.lobby, owner: this.owner, game: this.runner ? { state: this.runner.state } : null };
  }

  // ---------- connections ----------

  seatOf(token: string) {
    return this.lobby.seats.findIndex(s => s.kind === 'human' && s.token === token);
  }

  /** The owner, or while the owner is away, the first connected player. */
  ownerSeat(): number {
    const seat = this.seatOf(this.owner);
    if (seat >= 0 && this.lobby.seats[seat].connected) return seat;
    const other = this.lobby.seats.findIndex(s => s.kind === 'human' && s.connected);
    return other >= 0 ? other : seat;
  }

  isOwner(token: string) {
    const seat = this.ownerSeat();
    return seat >= 0 && this.lobby.seats[seat].token === token;
  }

  hello(token: string, rawName: unknown, sink: Sink) {
    if (this.stopped) return;
    const name = cleanName(rawName);
    const old = this.conns.get(token);
    if (old && old.id !== sink.id) {
      old.send({ t: 'kicked', msg: 'You opened this room in another tab.' });
      old.close();
    }
    let seat = this.seatOf(token);
    if (seat >= 0) {
      this.lobby.seats[seat].connected = true;
      this.lobby.seats[seat].name = name;
      const grace = this.graceTimers.get(token);
      if (grace) clearTimeout(grace);
      this.graceTimers.delete(token);
    } else if (!this.lobby.started) {
      seat = this.lobby.seats.findIndex(s => s.kind === 'open');
      if (seat < 0) return this.refuse(sink, 'The room is full.');
      this.lobby.seats[seat] = { kind: 'human', name, token, connected: true };
    } else {
      return this.refuse(sink, 'This game has already started.');
    }
    this.conns.set(token, sink);
    sink.send({ t: 'welcome', seat });
    this.runner?.seatsChanged();
    this.emitLobby();
  }

  private refuse(sink: Sink, msg: string) {
    sink.send({ t: 'kicked', msg });
    setTimeout(() => sink.close(), 300);
  }

  /** A connection closed. Ignored if the player has already reconnected on a newer one. */
  drop(token: string, sinkId: string) {
    const cur = this.conns.get(token);
    if (!cur || cur.id !== sinkId) return;
    this.conns.delete(token);
    const seat = this.seatOf(token);
    if (seat < 0) return;
    this.lobby.seats[seat].connected = false;
    if (!this.lobby.started) {
      const grace = this.hooks.lobbyGraceMs ?? 0;
      if (grace > 0) this.graceTimers.set(token, setTimeout(() => this.freeIfGone(token), grace));
      else this.freeIfGone(token);
    }
    this.runner?.seatsChanged();
    this.emitLobby();
  }

  private freeIfGone(token: string) {
    this.graceTimers.delete(token);
    const seat = this.seatOf(token);
    if (seat < 0 || this.lobby.started || this.lobby.seats[seat].connected) return;
    this.lobby.seats[seat] = { ...OPEN };
    this.emitLobby();
  }

  message(token: string, msg: ClientMsg) {
    if (this.stopped || !msg || typeof msg !== 'object') return;
    const seat = this.seatOf(token);
    if (seat < 0) return;
    switch (msg.t) {
      case 'act':
        return this.act(token, msg.action);
      case 'sit':
        return this.sit(token, Number(msg.seat));
      case 'leave': {
        const c = this.conns.get(token);
        if (c) {
          // Leaving on purpose frees the seat at once (no reconnect grace).
          this.drop(token, c.id);
          this.freeIfGone(token);
          c.close();
        }
        return;
      }
      case 'game':
        return this.setGame(token, msg.id, msg.opts);
      case 'options':
        return this.setOptions(token, msg.opts);
      case 'timer':
        return this.setTurnSeconds(token, Number(msg.sec));
      case 'seatKind':
        return this.setSeatKind(token, Number(msg.seat), msg.kind);
      case 'start':
        return this.start(token);
      case 'toLobby':
        return this.backToLobby(token);
      case 'rematch':
        return this.rematch(token);
    }
  }

  // ---------- player actions ----------

  act(token: string, action: Action) {
    const seat = this.seatOf(token);
    if (seat < 0 || !this.runner) return;
    let err: string | null;
    try {
      err = this.runner.act(seat, action);
    } catch {
      err = 'Invalid move';
    }
    if (err) this.conns.get(token)?.send({ t: 'error', msg: err });
  }

  sit(token: string, to: number) {
    const from = this.seatOf(token);
    if (this.lobby.started || from < 0 || !Number.isInteger(to) || to < 0 || to >= this.lobby.seats.length || from === to) return;
    const seats = this.lobby.seats;
    if (seats[to].kind === 'human') return;
    [seats[from], seats[to]] = [seats[to], seats[from]];
    this.emitLobby();
  }

  // ---------- owner controls ----------

  setGame(token: string, id: GameId, opts?: any) {
    if (this.lobby.started || !this.isOwner(token) || !Object.hasOwn(ENGINES, id)) return;
    this.lobby.gameId = id;
    this.lobby.options = sanitizeOptions(id, opts ?? this.hooks.optionsFor?.(id) ?? {});
    this.fitSeats();
    this.settingsChanged();
  }

  setOptions(token: string, opts: any) {
    if (this.lobby.started || !this.isOwner(token) || !opts || typeof opts !== 'object') return;
    this.lobby.options = sanitizeOptions(this.lobby.gameId, { ...this.lobby.options, ...opts });
    this.fitSeats();
    this.settingsChanged();
  }

  setTurnSeconds(token: string, sec: number) {
    if (this.lobby.started || !this.isOwner(token)) return;
    this.lobby.turnSeconds = cleanSeconds(sec);
    this.settingsChanged();
  }

  /**
   * Match the seats to the game's player count. New seats are open (online) or bots; seats are removed
   * from the end, bots and open seats first, and never below the humans already seated.
   */
  private fitSeats() {
    let n = seatCount(this.lobby.gameId, this.lobby.options);
    const seats = this.lobby.seats;
    const humans = seats.filter(s => s.kind === 'human').length;
    if (n < humans) {
      n = humans;
      this.lobby.options = sanitizeOptions(this.lobby.gameId, { ...this.lobby.options, players: n });
      n = seatCount(this.lobby.gameId, this.lobby.options);
    }
    while (seats.length < n) seats.push(this.lobby.online ? { ...OPEN } : { kind: 'bot', name: this.freeBotName() });
    for (let i = seats.length - 1; seats.length > n && i >= 0; i--) if (seats[i].kind !== 'human') seats.splice(i, 1);
  }

  private settingsChanged() {
    this.hooks.settings?.(this.lobby);
    this.emitLobby();
  }

  setSeatKind(token: string, seat: number, kind: 'bot' | 'open') {
    if (this.lobby.started || !this.isOwner(token) || !Number.isInteger(seat) || seat < 0 || seat >= this.lobby.seats.length) return;
    if (kind !== 'bot' && kind !== 'open') return;
    const s = this.lobby.seats[seat];
    if (s.token === token) return; // can't kick yourself
    if (s.kind === 'human' && s.token) {
      const c = this.conns.get(s.token);
      this.conns.delete(s.token);
      if (c) this.refuse(c, 'The host removed you from the table.');
    }
    this.lobby.seats[seat] = kind === 'bot' ? { kind: 'bot', name: this.freeBotName() } : { ...OPEN };
    this.emitLobby();
  }

  private freeBotName() {
    const used = new Set(this.lobby.seats.map(s => s.name));
    return BOT_NAMES.find(n => !used.has(n)) ?? 'Bot';
  }

  start(token: string) {
    if (this.lobby.started || !this.isOwner(token)) return;
    // Fill open seats one at a time, so each bot gets a different name.
    for (let i = 0; i < this.lobby.seats.length; i++) {
      if (this.lobby.seats[i].kind === 'open') this.lobby.seats[i] = { kind: 'bot', name: this.freeBotName() };
    }
    this.lobby.seats = this.lobby.seats.map((s, i, arr) => (s.kind === 'bot' && arr.findIndex(x => x.name === s.name) !== i ? { ...s, name: s.name + ' 2' } : s));
    this.lobby.started = true;
    this.runner = this.makeRunner();
    this.runner.schedule();
    this.emitLobby();
    this.emitViews();
  }

  private makeRunner() {
    const engine = ENGINES[this.lobby.gameId];
    return new GameRunner(engine, { ...engine.defaultOptions, ...this.lobby.options }, this.lobby.seats, () => this.emitViews(), this.lobby.turnSeconds);
  }

  backToLobby(token: string) {
    if (!this.lobby.started || !this.isOwner(token)) return;
    this.runner?.stop();
    this.runner = null;
    this.lobby.started = false;
    // Humans who left during the game free their seats.
    this.lobby.seats = this.lobby.seats.map(s => (s.kind === 'human' && !s.connected ? { ...OPEN } : s));
    if (!this.lobby.online) this.lobby.seats = this.lobby.seats.map(s => (s.kind === 'open' ? { kind: 'bot', name: this.freeBotName() } : s));
    for (const c of this.conns.values()) c.send({ t: 'view', view: null, names: [] });
    this.emitLobby();
  }

  /** Game over: start a fresh game with the same seats, rules and timer, without the lobby. */
  rematch(token: string) {
    const r = this.runner;
    if (!this.lobby.started || !r || !r.engine.isOver(r.state) || !this.isOwner(token)) return;
    r.stop();
    this.runner = this.makeRunner();
    this.runner.schedule();
    this.emitViews();
  }

  /** After a restore: a socket that survived (server hibernation) belongs to this player again. */
  reattach(token: string, sink: Sink) {
    const seat = this.seatOf(token);
    if (seat < 0) return;
    this.conns.set(token, sink);
    this.lobby.seats[seat].connected = true;
  }

  /** After a restore: restart bots and the timer, and give absent lobby players the usual grace. */
  resume() {
    if (!this.lobby.started) {
      for (const s of this.lobby.seats) {
        if (s.kind !== 'human' || s.connected || !s.token || this.graceTimers.has(s.token)) continue;
        const token = s.token;
        this.graceTimers.set(token, setTimeout(() => this.freeIfGone(token), this.hooks.lobbyGraceMs ?? 0));
      }
    }
    this.runner?.seatsChanged();
  }

  /** Close the room for everyone. */
  closeAll(msg: string) {
    this.stopped = true;
    this.runner?.stop();
    for (const t of this.graceTimers.values()) clearTimeout(t);
    for (const c of this.conns.values()) {
      try {
        c.send({ t: 'kicked', msg });
      } catch {}
    }
  }

  // ---------- broadcast ----------

  publicLobby(): LobbyState {
    return { ...this.lobby, owner: this.ownerSeat(), seats: this.lobby.seats.map(({ token, ...rest }) => rest) };
  }

  emitLobby() {
    if (this.stopped) return;
    const pub = this.publicLobby();
    for (const [token, c] of this.conns) c.send({ t: 'lobby', lobby: pub, you: this.seatOf(token) });
    this.hooks.changed?.();
  }

  emitViews() {
    if (this.stopped || !this.runner) return;
    const names = this.runner.names();
    this.lobby.seats.forEach((s, i) => {
      const c = s.kind === 'human' && s.token ? this.conns.get(s.token) : undefined;
      if (c) c.send({ t: 'view', view: this.runner!.view(i), names });
    });
    this.hooks.changed?.();
  }
}

export function newLobby(gameId: GameId, options: any, turnSeconds: number, online: boolean, code: string | null): LobbyState {
  return {
    code,
    gameId,
    options: sanitizeOptions(gameId, options),
    started: false,
    online,
    turnSeconds: cleanSeconds(turnSeconds),
    owner: 0,
    // Seat 0 is left open for the creator; vs bots, the others are bots.
    seats: [{ ...OPEN }, ...BOT_NAMES.slice(0, seatCount(gameId, sanitizeOptions(gameId, options)) - 1).map((name): SeatSlot => (online ? { ...OPEN } : { kind: 'bot', name }))],
  };
}

/** How many seats a game has with these options. */
export function seatCount(id: GameId, opts: any): number {
  const e = ENGINES[id];
  return e.playerCount ? e.playerCount({ ...e.defaultOptions, ...opts }) : 4;
}

/** Keep only known options, each coerced to its type and range (the server can't trust clients). */
export function sanitizeOptions(id: GameId, opts: any): any {
  const engine = ENGINES[id];
  const out: any = { ...engine.defaultOptions };
  for (const f of engine.optionFields) {
    const v = opts?.[f.key];
    if (v === undefined) continue;
    if (f.type === 'bool') out[f.key] = !!v;
    else if (f.type === 'number') {
      const n = Number(v);
      if (Number.isFinite(n)) out[f.key] = Math.max(f.min ?? -Infinity, Math.min(f.max ?? Infinity, n));
    } else {
      const choice = f.choices?.find(c => String(c.value) === String(v));
      if (choice) out[f.key] = choice.value;
    }
  }
  return out;
}

function cleanSeconds(sec: number) {
  return Number.isFinite(sec) ? Math.max(0, Math.min(300, Math.floor(sec))) : 0;
}

function cleanName(n: unknown) {
  const s = String(n ?? '').replace(/[\u0000-\u001f]/g, '').trim().slice(0, 20);
  return s || 'Player';
}
