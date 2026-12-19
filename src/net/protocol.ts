import { Action, BaseView, GameId } from '../core/types';
import { SeatSlot } from '../session/runner';

export const PEER_PREFIX = 'cardtable-bd-v1-';

export interface LobbyState {
  code: string | null;
  gameId: GameId;
  options: any;
  seats: SeatSlot[];
  started: boolean;
  online: boolean;
  turnSeconds: number; // 0 = no turn timer
}

export type ClientMsg =
  | { t: 'hello'; name: string; token: string }
  | { t: 'sit'; seat: number }
  | { t: 'act'; action: Action }
  | { t: 'leave' };

export type HostMsg =
  | { t: 'welcome'; seat: number }
  | { t: 'lobby'; lobby: LobbyState; you: number }
  | { t: 'view'; view: BaseView | null; names: string[] }
  | { t: 'error'; msg: string }
  | { t: 'kicked'; msg: string };

export interface RoomListener {
  lobby(lobby: LobbyState, mySeat: number): void;
  view(view: BaseView | null, names: string[]): void;
  status(msg: string): void;
  error(msg: string): void;
  closed(msg: string): void;
}

export interface Room {
  role: 'local' | 'host' | 'client';
  act(action: Action): void;
  sit(seat: number): void;
  leave(): void;
  // host only
  setGame?(id: GameId): void;
  setOptions?(opts: any): void;
  setTurnSeconds?(sec: number): void;
  setSeatKind?(seat: number, kind: 'bot' | 'open'): void;
  start?(): void;
  backToLobby?(): void;
}

export function makeCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  const a = new Uint32Array(5);
  crypto.getRandomValues(a);
  for (const n of a) s += chars[n % chars.length];
  return s;
}

export function makeToken(): string {
  const a = new Uint32Array(4);
  crypto.getRandomValues(a);
  return Array.from(a, n => n.toString(36)).join('');
}

/** Per-tab identity so a refresh reconnects to the same seat, while two tabs are two players. */
export function myToken(): string {
  let t = sessionStorage.getItem('cardtable-token');
  if (!t) {
    t = makeToken();
    sessionStorage.setItem('cardtable-token', t);
  }
  return t;
}
