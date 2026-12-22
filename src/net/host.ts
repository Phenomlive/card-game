import { Peer, type DataConnection } from 'peerjs';
import { Action, GameId } from '../core/types';
import { CoreHooks, RoomCore, RoomSnapshot, Sink, newLobby } from './core';
import { clearSavedGame, saveGame } from './saved';
import { loadOptions, loadTurnSeconds, myToken, saveOptions, saveTurnSeconds } from './identity';
import { ClientMsg, HostMsg, PEER_PREFIX, Room, RoomListener, makeCode } from './protocol';
import { ICE_SERVERS } from './ice';

/**
 * A room that runs in this browser: vs bots (online = false), or as a peer-to-peer host that friends
 * connect to. Used when no room server is deployed.
 */
export class HostRoom implements Room {
  role: 'local' | 'host';
  core: RoomCore;
  private peer: Peer | null = null;
  private closed = false;
  private me = myToken();

  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  /** `resume`: a game against bots saved in this browser, to carry on with. */
  constructor(name: string, gameId: GameId, online: boolean, private l: RoomListener, resume?: RoomSnapshot) {
    this.role = online ? 'host' : 'local';
    const hooks: CoreHooks = {
      optionsFor: loadOptions,
      settings: lobby => {
        saveOptions(lobby.gameId, lobby.options);
        saveTurnSeconds(online, lobby.turnSeconds);
      },
      // Games against bots are saved as they go, so a refresh or a closed tab doesn't lose them.
      changed: online ? undefined : () => this.scheduleSave(),
    };
    if (resume && !online) {
      // This tab may have a new player token: the saved game's human seat is ours.
      for (const s of resume.lobby.seats) if (s.kind === 'human') s.token = this.me;
      this.core = RoomCore.restore({ ...resume, owner: this.me }, hooks);
      this.core.resume();
    } else {
      this.core = new RoomCore(newLobby(gameId, loadOptions(gameId), loadTurnSeconds(online), online, null), this.me, hooks);
    }
    // The host is just another player whose messages arrive without a network in between.
    const local: Sink = { id: 'local', send: m => this.toListener(m), close() {} };
    queueMicrotask(() => this.core.hello(this.me, name, local));
    if (online) this.openPeer();
  }

  private scheduleSave() {
    if (this.saveTimer || this.closed) return;
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      const r = this.core.runner;
      if (!this.core.lobby.started || !r) return;
      if (r.engine.isOver(r.state)) clearSavedGame();
      else saveGame(this.core.snapshot());
    }, 800);
  }

  private toListener(m: HostMsg) {
    if (m.t === 'lobby') this.l.lobby(m.lobby, m.you);
    else if (m.t === 'view') this.l.view(m.view, m.names);
    else if (m.t === 'error') this.l.error(m.msg);
    else if (m.t === 'info') this.l.info(m.msg);
  }

  // ---------- networking ----------
  private openPeer(attempt = 0) {
    const code = makeCode();
    this.l.status('Creating room…');
    const peer = new Peer(PEER_PREFIX + code, { debug: 1, config: { iceServers: ICE_SERVERS } });
    this.peer = peer;
    peer.on('open', () => {
      this.core.lobby.code = code;
      this.l.status('');
      this.core.emitLobby();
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
    const sink: Sink = {
      id: conn.connectionId,
      send: m => {
        if (conn.open) conn.send(m);
      },
      close: () => conn.close(),
    };
    conn.on('data', raw => {
      const msg = raw as ClientMsg;
      if (msg?.t === 'hello') {
        if (typeof msg.token !== 'string' || (token && token !== msg.token)) return; // one connection, one player
        token = msg.token.slice(0, 64);
        this.core.hello(token, msg.name, sink);
      } else if (token) this.core.message(token, msg);
    });
    const drop = () => token && this.core.drop(token, sink.id);
    conn.on('close', drop);
    conn.on('error', drop);
  }

  // ---------- Room API ----------
  act(action: Action) {
    this.core.act(this.me, action);
  }
  sit(seat: number) {
    this.core.sit(this.me, seat);
  }
  setGame(id: GameId) {
    this.core.setGame(this.me, id);
  }
  setOptions(opts: any) {
    this.core.setOptions(this.me, opts);
  }
  setTurnSeconds(sec: number) {
    this.core.setTurnSeconds(this.me, sec);
  }
  setSeatKind(seat: number, kind: 'bot' | 'open') {
    this.core.setSeatKind(this.me, seat, kind);
  }
  start() {
    this.core.start(this.me);
  }
  backToLobby() {
    this.core.backToLobby(this.me);
  }
  rematch() {
    this.core.rematch(this.me);
  }

  leave() {
    this.closed = true;
    this.core.closeAll('The host closed the room.');
    setTimeout(() => this.peer?.destroy(), 300);
  }
}
