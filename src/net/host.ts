import { Peer, type DataConnection } from 'peerjs';
import { Action, GameId } from '../core/types';
import { ENGINES } from '../games';
import { GameRunner, SeatSlot } from '../session/runner';
import { ClientMsg, HostMsg, LobbyState, PEER_PREFIX, Room, RoomListener, makeCode, myToken } from './protocol';
import { ICE_SERVERS } from './ice';

const BOT_NAMES = ['Rafi (bot)', 'Mitu (bot)', 'Sami (bot)', 'Tania (bot)', 'Joy (bot)', 'Nila (bot)'];
const HOST_SEAT = 0;

/**
 * The host owns the lobby and the game. With online = false it is the single-player mode:
 * same code path, no networking.
 */
export class HostRoom implements Room {
  role: 'local' | 'host';
  lobby: LobbyState;
  runner: GameRunner | null = null;
  private peer: Peer | null = null;
  private conns = new Map<string, DataConnection>(); // token -> connection
  private closed = false;

  constructor(name: string, gameId: GameId, online: boolean, private l: RoomListener) {
    this.role = online ? 'host' : 'local';
    const saved = loadOptions(gameId);
    this.lobby = {
      code: null,
      gameId,
      options: saved,
      started: false,
      online,
      turnSeconds: Number(localStorage.getItem(online ? 'cardtable-timer-online' : 'cardtable-timer-local') ?? (online ? 30 : 0)) || 0,
      seats: [
        { kind: 'human', name, token: myToken(), connected: true },
        { kind: online ? 'open' : 'bot', name: online ? 'Open' : BOT_NAMES[0] },
        { kind: online ? 'open' : 'bot', name: online ? 'Open' : BOT_NAMES[1] },
        { kind: online ? 'open' : 'bot', name: online ? 'Open' : BOT_NAMES[2] },
      ],
    };
    if (online) this.openPeer();
    queueMicrotask(() => this.emitLobby());
  }

  // ---------- networking ----------
  private openPeer(attempt = 0) {
    const code = makeCode();
    this.l.status('Creating room…');
    const peer = new Peer(PEER_PREFIX + code, { debug: 1, config: { iceServers: ICE_SERVERS } });
    this.peer = peer;
    peer.on('open', () => {
      this.lobby.code = code;
      this.l.status('');
      this.emitLobby();
    });
    peer.on('connection', conn => this.setupConn(conn));
    peer.on('disconnected', () => {
      if (!this.closed) {
        this.l.status('Lost signaling server — reconnecting…');
        setTimeout(() => !this.closed && peer.reconnect(), 1500);
      }
    });
    peer.on('error', (err: any) => {
      if (err?.type === 'unavailable-id' && attempt < 5) {
        peer.destroy();
        this.openPeer(attempt + 1);
      } else if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
        this.l.status('Network problem talking to the signaling server. Retrying…');
      } else if (err?.type !== 'peer-unavailable') {
        this.l.error(`Connection error: ${err?.type ?? err}`);
      }
    });
  }

  private setupConn(conn: DataConnection) {
    let token: string | null = null;
    conn.on('data', raw => {
      const msg = raw as ClientMsg;
      if (msg.t === 'hello') {
        token = String(msg.token);
        this.onHello(conn, token, String(msg.name || 'Player').slice(0, 20));
      } else if (token) this.onMsg(token, msg);
    });
    const drop = () => {
      if (!token || this.conns.get(token) !== conn) return;
      this.conns.delete(token);
      const seat = this.seatOf(token);
      if (seat < 0) return;
      const s = this.lobby.seats[seat];
      if (this.lobby.started) s.connected = false;
      else this.lobby.seats[seat] = { kind: 'open', name: 'Open' };
      this.runner?.seatsChanged();
      this.emitLobby();
    };
    conn.on('close', drop);
    conn.on('error', drop);
  }

  private send(token: string, msg: HostMsg) {
    const c = this.conns.get(token);
    if (c?.open) c.send(msg);
  }

  private seatOf(token: string) {
    return this.lobby.seats.findIndex(s => s.kind === 'human' && s.token === token);
  }

  private onHello(conn: DataConnection, token: string, name: string) {
    const old = this.conns.get(token);
    if (old && old !== conn) old.close();
    this.conns.set(token, conn);
    let seat = this.seatOf(token);
    if (seat >= 0) {
      this.lobby.seats[seat].connected = true;
      this.lobby.seats[seat].name = name;
    } else if (!this.lobby.started) {
      seat = this.lobby.seats.findIndex(s => s.kind === 'open');
      if (seat < 0) {
        conn.send({ t: 'kicked', msg: 'The room is full.' } as HostMsg);
        setTimeout(() => conn.close(), 300);
        this.conns.delete(token);
        return;
      }
      this.lobby.seats[seat] = { kind: 'human', name, token, connected: true };
    } else {
      conn.send({ t: 'kicked', msg: 'This game has already started.' } as HostMsg);
      setTimeout(() => conn.close(), 300);
      this.conns.delete(token);
      return;
    }
    this.send(token, { t: 'welcome', seat });
    this.runner?.seatsChanged();
    this.emitLobby();
  }

  private onMsg(token: string, msg: ClientMsg) {
    const seat = this.seatOf(token);
    if (seat < 0) return;
    if (msg.t === 'act') {
      const err = this.runner?.act(seat, msg.action);
      if (err) this.send(token, { t: 'error', msg: err });
    } else if (msg.t === 'sit') {
      this.moveSeat(seat, msg.seat);
    } else if (msg.t === 'leave') {
      this.conns.get(token)?.close();
    }
  }

  private moveSeat(from: number, to: number) {
    if (this.lobby.started || to < 0 || to > 3 || from === to) return;
    if (this.lobby.seats[to].kind === 'human') return;
    const seats = this.lobby.seats;
    [seats[from], seats[to]] = [seats[to], seats[from]];
    this.emitLobby();
  }

  // ---------- broadcast ----------
  private emitLobby() {
    if (this.closed) return;
    const pub: LobbyState = { ...this.lobby, seats: this.lobby.seats.map(({ token, ...rest }) => rest) };
    for (const [token] of this.conns) this.send(token, { t: 'lobby', lobby: pub, you: this.seatOf(token) });
    this.l.lobby(pub, this.hostSeat());
  }

  private hostSeat() {
    return this.seatOf(myToken());
  }

  private emitViews() {
    if (!this.runner) return;
    const names = this.runner.names();
    this.lobby.seats.forEach((s, i) => {
      if (s.kind !== 'human') return;
      if (s.token === myToken()) this.l.view(this.runner!.view(i), names);
      else if (s.token && s.connected) this.send(s.token, { t: 'view', view: this.runner!.view(i), names });
    });
  }

  // ---------- Room API ----------
  act(action: Action) {
    const err = this.runner?.act(this.hostSeat(), action);
    if (err) this.l.error(err);
  }

  sit(seat: number) {
    this.moveSeat(this.hostSeat(), seat);
  }

  setGame(id: GameId) {
    if (this.lobby.started) return;
    this.lobby.gameId = id;
    this.lobby.options = loadOptions(id);
    this.emitLobby();
  }

  setOptions(opts: any) {
    if (this.lobby.started) return;
    this.lobby.options = { ...this.lobby.options, ...opts };
    saveOptions(this.lobby.gameId, this.lobby.options);
    this.emitLobby();
  }

  setTurnSeconds(sec: number) {
    if (this.lobby.started) return;
    this.lobby.turnSeconds = Math.max(0, Math.min(300, sec | 0));
    try {
      localStorage.setItem(this.lobby.online ? 'cardtable-timer-online' : 'cardtable-timer-local', String(this.lobby.turnSeconds));
    } catch {}
    this.emitLobby();
  }

  setSeatKind(seat: number, kind: 'bot' | 'open') {
    if (this.lobby.started || seat === this.hostSeat()) return;
    const s = this.lobby.seats[seat];
    if (s.kind === 'human' && s.token) {
      this.send(s.token, { t: 'kicked', msg: 'The host removed you from the table.' });
      const c = this.conns.get(s.token);
      this.conns.delete(s.token);
      setTimeout(() => c?.close(), 300);
    }
    this.lobby.seats[seat] = kind === 'bot' ? { kind: 'bot', name: this.freeBotName() } : { kind: 'open', name: 'Open' };
    this.emitLobby();
  }

  private freeBotName() {
    const used = new Set(this.lobby.seats.map(s => s.name));
    return BOT_NAMES.find(n => !used.has(n)) ?? 'Bot';
  }

  start() {
    if (this.lobby.started) return;
    this.lobby.seats = this.lobby.seats.map(s => (s.kind === 'open' ? { kind: 'bot', name: this.freeBotName() } : s));
    this.lobby.seats = this.lobby.seats.map((s, i, arr) => (s.kind === 'bot' && arr.findIndex(x => x.name === s.name) !== i ? { ...s, name: s.name + ' 2' } : s));
    this.lobby.started = true;
    const engine = ENGINES[this.lobby.gameId];
    this.runner = new GameRunner(engine, { ...engine.defaultOptions, ...this.lobby.options }, this.lobby.seats, () => this.emitViews(), this.lobby.turnSeconds);
    this.runner.schedule();
    this.emitLobby();
    this.emitViews();
  }

  backToLobby() {
    this.runner?.stop();
    this.runner = null;
    this.lobby.started = false;
    // Humans who left during the game free their seats.
    this.lobby.seats = this.lobby.seats.map(s => (s.kind === 'human' && !s.connected ? { kind: 'open', name: 'Open' } : s));
    if (!this.lobby.online) this.lobby.seats = this.lobby.seats.map(s => (s.kind === 'open' ? { kind: 'bot', name: this.freeBotName() } : s));
    this.l.view(null, []);
    for (const [token] of this.conns) this.send(token, { t: 'view', view: null as any, names: [] });
    this.emitLobby();
  }

  leave() {
    this.closed = true;
    this.runner?.stop();
    for (const [, c] of this.conns) {
      try {
        c.send({ t: 'kicked', msg: 'The host closed the room.' } as HostMsg);
      } catch {}
    }
    setTimeout(() => this.peer?.destroy(), 300);
  }
}

function loadOptions(id: GameId) {
  const def = ENGINES[id].defaultOptions;
  try {
    const saved = JSON.parse(localStorage.getItem('cardtable-opts-' + id) || '{}');
    return { ...def, ...saved };
  } catch {
    return { ...def };
  }
}
function saveOptions(id: GameId, o: any) {
  try {
    localStorage.setItem('cardtable-opts-' + id, JSON.stringify(o));
  } catch {}
}

export { HOST_SEAT };
