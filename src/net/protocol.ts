import { Action, BaseView, GameId } from '../core/types';
import { SeatSlot } from '../session/runner';

// Shared by the browser and the Cloudflare server, so nothing here may touch the DOM.

export const PEER_PREFIX = 'cardtable-bd-v1-';

export interface LobbyState {
  code: string | null;
  gameId: GameId;
  options: any;
  seats: SeatSlot[];
  started: boolean;
  online: boolean;
  turnSeconds: number; // 0 = no turn timer
  /** Seat of the player who controls the room (options, kicking, start). -1 = nobody yet. */
  owner: number;
}

/** Settings a player sends when creating a room on the server. */
export interface CreateRoom {
  gameId: GameId;
  options: any;
  turnSeconds: number;
}

export type ClientMsg =
  | { t: 'hello'; name: string; token: string; create?: CreateRoom }
  | { t: 'sit'; seat: number }
  | { t: 'act'; action: Action }
  | { t: 'leave' }
  // Room owner only:
  | { t: 'game'; id: GameId; opts?: any }
  | { t: 'options'; opts: any }
  | { t: 'timer'; sec: number }
  | { t: 'seatKind'; seat: number; kind: 'bot' | 'open' }
  | { t: 'start' }
  | { t: 'toLobby' }
  | { t: 'rematch' };

export type HostMsg =
  | { t: 'welcome'; seat: number }
  | { t: 'lobby'; lobby: LobbyState; you: number }
  | { t: 'view'; view: BaseView | null; names: string[] }
  | { t: 'error'; msg: string }
  /** Something worth telling the player that isn't an error (e.g. a bot played for you while you were away). */
  | { t: 'info'; msg: string }
  | { t: 'kicked'; msg: string; reason?: 'taken' | 'missing' };

export interface RoomListener {
  lobby(lobby: LobbyState, mySeat: number): void;
  view(view: BaseView | null, names: string[]): void;
  status(msg: string): void;
  error(msg: string): void;
  info(msg: string): void;
  closed(msg: string): void;
}

export interface Room {
  /** local = vs bots; host = peer-to-peer host; client = anyone else (including all players on the server). */
  role: 'local' | 'host' | 'client';
  act(action: Action): void;
  sit(seat: number): void;
  leave(): void;
  // room owner only
  setGame?(id: GameId): void;
  setOptions?(opts: any): void;
  setTurnSeconds?(sec: number): void;
  setSeatKind?(seat: number, kind: 'bot' | 'open'): void;
  start?(): void;
  backToLobby?(): void;
  /** After game over: deal a new game at once, same seats and rules. */
  rematch?(): void;
}

export const CODE_RE = /^[ABCDEFGHJKLMNPQRSTUVWXYZ2-9]{5}$/;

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
