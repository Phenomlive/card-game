import { create } from 'zustand';
import { BaseView, GameId } from './core/types';
import { ClientRoom } from './net/client';
import { HostRoom } from './net/host';
import { CODE_RE, LobbyState, Room, RoomListener } from './net/protocol';
import { ServerRoom, hasRoomServer } from './net/server';
import { SavedGame, clearSavedGame, loadSavedGame } from './net/saved';
import { storage } from './ui/storage';

interface AppState {
  room: Room | null;
  lobby: LobbyState | null;
  mySeat: number;
  view: BaseView | null;
  names: string[];
  status: string;
  error: string;
  /** A short message that isn't an error (e.g. a bot played for you while you were away). */
  info: string;
  notice: string;
  /** null while checking; true = rooms run on the server; false = peer-to-peer from the host's browser. */
  serverMode: boolean | null;
  /** A game against bots saved in this browser, which can be resumed. */
  saved: SavedGame | null;
  startLocal(name: string, game: GameId): void;
  resumeLocal(name: string): void;
  discardSaved(): void;
  createOnline(name: string, game: GameId): void;
  join(code: string, name: string): void;
  leave(): void;
  clearNotice(): void;
}

let errorTimer: ReturnType<typeof setTimeout> | undefined;
let infoTimer: ReturnType<typeof setTimeout> | undefined;
/** Bumped on every room change, so a slow server check can't open a room after the player moved on. */
let attempt = 0;

/** The online room this tab is in, so a refresh can rejoin it (sessionStorage: one per tab, like the player token). */
const ROOM_KEY = 'cardtable-room';

/** Keep ?room=CODE in the address bar while in an online room, so a refresh or a shared link finds it again. */
function showRoomInUrl(code: string | null) {
  try {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    if (url.toString() !== location.href) history.replaceState(null, '', url.toString());
  } catch {}
}

export const useApp = create<AppState>((set, get) => {
  const listener: RoomListener = {
    lobby: (lobby, mySeat) => {
      set({ lobby, mySeat });
      if (lobby.online && lobby.code) {
        showRoomInUrl(lobby.code);
        storage.session.set(ROOM_KEY, lobby.code);
      }
    },
    view: (view, names) => set({ view, names }),
    status: status => set({ status }),
    error: error => {
      set({ error });
      clearTimeout(errorTimer);
      errorTimer = setTimeout(() => set({ error: '' }), 3500);
    },
    info: info => {
      set({ info });
      clearTimeout(infoTimer);
      infoTimer = setTimeout(() => set({ info: '' }), 6000);
    },
    closed: msg => {
      storage.session.remove(ROOM_KEY);
      set({ room: null, lobby: null, view: null, status: '', notice: msg, saved: loadSavedGame() });
    },
  };
  const reset = { lobby: null, view: null, names: [], status: '', error: '', info: '', notice: '', mySeat: 0 };

  /** Use the room server when there is one, otherwise peer-to-peer. */
  const online = (make: (server: boolean) => Room) => {
    get().room?.leave();
    const mine = ++attempt;
    set({ ...reset, room: null, status: 'Connecting…' });
    hasRoomServer().then(server => {
      if (mine !== attempt) return;
      set({ status: '' });
      const room = make(server); // may report a status straight away, so don't reset after this
      set({ serverMode: server, room });
    });
  };

  hasRoomServer().then(serverMode => set({ serverMode }));

  const api: AppState = {
    room: null,
    serverMode: null,
    saved: loadSavedGame(),
    ...reset,
    startLocal(name, game) {
      get().room?.leave();
      attempt++;
      set({ ...reset, room: new HostRoom(name, game, false, listener) });
    },
    resumeLocal(name) {
      const saved = loadSavedGame();
      if (!saved) return set({ saved: null });
      get().room?.leave();
      attempt++;
      set({ ...reset, room: new HostRoom(name, saved.snap.lobby.gameId, false, listener, saved.snap) });
    },
    discardSaved() {
      clearSavedGame();
      set({ saved: null });
    },
    createOnline(name, game) {
      online(server => (server ? new ServerRoom(null, name, listener, game) : new HostRoom(name, game, true, listener)));
    },
    join(code, name) {
      const c = code.trim().toUpperCase();
      if (!CODE_RE.test(c)) {
        set({ notice: `“${c}” isn’t a room code. Codes have 5 letters and digits, and never use 0, O, 1 or I.` });
        return;
      }
      online(server => (server ? new ServerRoom(c, name, listener) : new ClientRoom(c, name, listener)));
    },
    leave() {
      get().room?.leave();
      attempt++;
      storage.session.remove(ROOM_KEY);
      set({ ...reset, room: null, saved: loadSavedGame() });
      showRoomInUrl(null);
    },
    clearNotice: () => set({ notice: '' }),
  };

  // A refresh while in an online room: go straight back in (the player token is kept per tab, so the seat is ours).
  queueMicrotask(() => {
    const code = new URL(location.href).searchParams.get('room')?.toUpperCase() ?? '';
    if (code && storage.session.get(ROOM_KEY) === code) {
      const name = (storage.local.get('cardtable-name') || '').trim() || 'Player';
      api.join(code, name);
    }
  });

  return api;
});
