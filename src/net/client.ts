import { Peer, type DataConnection } from 'peerjs';
import { Action } from '../core/types';
import { ClientMsg, HostMsg, PEER_PREFIX, Room, RoomListener } from './protocol';
import { myToken } from './identity';
import { ICE_SERVERS } from './ice';

export class ClientRoom implements Room {
  role: 'client' = 'client';
  private peer: Peer;
  private conn: DataConnection | null = null;
  private closed = false;
  private mySeat = -1;
  private retries = 0;
  private everConnected = false;

  constructor(private code: string, private name: string, private l: RoomListener) {
    this.l.status('Connecting…');
    this.peer = new Peer({ debug: 1, config: { iceServers: ICE_SERVERS } });
    this.peer.on('open', () => this.connect());
    this.peer.on('error', (err: any) => {
      if (err?.type === 'peer-unavailable') {
        if (this.everConnected) this.retryLater();
        else this.fail(`Room ${this.code} was not found. Check the code, and make sure the host still has the page open.`);
      } else if (err?.type === 'network' || err?.type === 'server-error' || err?.type === 'socket-error') {
        this.l.status('Network problem — retrying…');
        this.retryLater();
      } else this.l.error(`Connection error: ${err?.type ?? err}`);
    });
    this.peer.on('disconnected', () => {
      if (!this.closed) setTimeout(() => !this.closed && this.peer.reconnect(), 1500);
    });
  }

  private connect() {
    if (this.closed) return;
    const conn = this.peer.connect(PEER_PREFIX + this.code, { reliable: true, serialization: 'json' });
    this.conn = conn;
    const timeout = setTimeout(() => {
      if (!conn.open && !this.closed) {
        conn.close();
        if (!this.everConnected && this.retries >= 2) this.fail('Could not reach the host. One of you may be behind a strict firewall.');
        else this.retryLater();
      }
    }, 12000);
    conn.on('open', () => {
      clearTimeout(timeout);
      this.retries = 0;
      this.everConnected = true;
      this.l.status('');
      this.send({ t: 'hello', name: this.name, token: myToken() });
    });
    conn.on('data', raw => this.onMsg(raw as HostMsg));
    conn.on('close', () => {
      if (this.closed || this.conn !== conn) return;
      this.l.status('Connection to host lost — reconnecting…');
      this.retryLater();
    });
  }

  private retryLater() {
    if (this.closed) return;
    this.retries++;
    if (this.retries > 15) return this.fail('Lost connection to the host.');
    setTimeout(() => this.connect(), Math.min(1000 * this.retries, 5000));
  }

  private fail(msg: string) {
    this.closed = true;
    this.l.closed(msg);
    this.peer.destroy();
  }

  private onMsg(m: HostMsg) {
    switch (m.t) {
      case 'welcome':
        this.mySeat = m.seat;
        break;
      case 'lobby':
        this.mySeat = m.you;
        this.l.lobby(m.lobby, m.you);
        break;
      case 'view':
        if (m.view) this.mySeat = m.view.seat;
        this.l.view(m.view, m.names);
        break;
      case 'error':
        this.l.error(m.msg);
        break;
      case 'info':
        this.l.info(m.msg);
        break;
      case 'kicked':
        this.fail(m.msg);
        break;
    }
  }

  private send(msg: ClientMsg) {
    if (this.conn?.open) this.conn.send(msg);
  }

  act(action: Action) {
    this.send({ t: 'act', action });
  }
  sit(seat: number) {
    this.send({ t: 'sit', seat });
  }
  leave() {
    this.send({ t: 'leave' });
    this.closed = true;
    setTimeout(() => this.peer.destroy(), 200);
  }
}
