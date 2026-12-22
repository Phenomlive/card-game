import { Action, GameId } from '../core/types';
import { loadOptions, loadTurnSeconds, myToken, saveOptions, saveTurnSeconds } from './identity';
import { ClientMsg, CreateRoom, HostMsg, LobbyState, Room, RoomListener, makeCode } from './protocol';

/**
 * Where the room server lives. Same site by default (Cloudflare Worker + Durable Objects, see
 * worker/). Set VITE_ROOM_SERVER at build time to use a server deployed elsewhere.
 */
const SERVER = ((import.meta.env.VITE_ROOM_SERVER as string | undefined) || location.origin).replace(/\/$/, '');

let check: Promise<boolean> | null = null;

/** True when a room server answers. On a plain static host there is none, so play falls back to peer-to-peer. */
export function hasRoomServer(): Promise<boolean> {
  check ??= (async () => {
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 4000);
      const res = await fetch(SERVER + '/api/health', { signal: ctl.signal, cache: 'no-store' });
      clearTimeout(t);
      // A static host answers unknown paths with index.html, so check the body, not just the status.
      return res.ok && (await res.text()).trim() === 'ok';
    } catch {
      return false;
    }
  })();
  return check;
}

/**
 * A room on the server. The game runs there, so no player, not even the one who created the room,
 * ever receives another player's cards.
 */
export class ServerRoom implements Room {
  role = 'client' as const;
  private ws: WebSocket | null = null;
  private closed = false;
  private retries = 0;
  private everJoined = false;
  private lobby: LobbyState | null = null;
  private create: CreateRoom | undefined;
  private code: string;

  constructor(code: string | null, private name: string, private l: RoomListener, gameId?: GameId) {
    this.code = code ?? makeCode();
    if (!code && gameId) this.create = { gameId, options: loadOptions(gameId), turnSeconds: loadTurnSeconds(true) };
    this.l.status(this.create ? 'Creating room…' : 'Connecting…');
    this.connect();
  }

  private connect() {
    if (this.closed) return;
    const url = SERVER.replace(/^http/, 'ws') + '/api/room/' + this.code;
    const ws = new WebSocket(url);
    this.ws = ws;
    ws.onopen = () => {
      this.send({ t: 'hello', name: this.name, token: myToken(), create: this.everJoined ? undefined : this.create });
    };
    ws.onmessage = e => {
      let m: HostMsg;
      try {
        m = JSON.parse(String(e.data));
      } catch {
        return;
      }
      this.onMsg(m);
    };
    ws.onclose = () => {
      if (this.closed || this.ws !== ws) return;
      this.retries++;
      if (this.retries > 20) return this.fail('Lost connection to the game server.');
      this.l.status(this.everJoined ? 'Connection lost — reconnecting…' : 'Connecting…');
      setTimeout(() => this.connect(), Math.min(800 * this.retries, 5000));
    };
  }

  private onMsg(m: HostMsg) {
    switch (m.t) {
      case 'welcome':
        this.everJoined = true;
        this.retries = 0;
        this.l.status('');
        break;
      case 'lobby':
        this.lobby = m.lobby;
        this.l.lobby(m.lobby, m.you);
        break;
      case 'view':
        this.l.view(m.view, m.names);
        break;
      case 'error':
        this.l.error(m.msg);
        break;
      case 'info':
        this.l.info(m.msg);
        break;
      case 'kicked':
        if (m.reason === 'taken' && this.create && !this.everJoined) {
          // Someone already uses this code: pick another.
          this.code = makeCode();
          const old = this.ws;
          this.ws = null;
          old?.close();
          this.connect();
        } else this.fail(m.msg);
        break;
    }
  }

  private fail(msg: string) {
    this.closed = true;
    this.ws?.close();
    this.l.closed(msg);
  }

  private send(msg: ClientMsg) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
  }

  act(action: Action) {
    this.send({ t: 'act', action });
  }
  sit(seat: number) {
    this.send({ t: 'sit', seat });
  }
  setGame(id: GameId) {
    this.send({ t: 'game', id, opts: loadOptions(id) });
  }
  setOptions(opts: any) {
    if (this.lobby) saveOptions(this.lobby.gameId, { ...this.lobby.options, ...opts });
    this.send({ t: 'options', opts });
  }
  setTurnSeconds(sec: number) {
    saveTurnSeconds(true, sec);
    this.send({ t: 'timer', sec });
  }
  setSeatKind(seat: number, kind: 'bot' | 'open') {
    this.send({ t: 'seatKind', seat, kind });
  }
  start() {
    this.send({ t: 'start' });
  }
  backToLobby() {
    this.send({ t: 'toLobby' });
  }
  rematch() {
    this.send({ t: 'rematch' });
  }
  leave() {
    this.send({ t: 'leave' });
    this.closed = true;
    const ws = this.ws;
    setTimeout(() => ws?.close(), 200);
  }
}
