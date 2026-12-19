import { create } from 'zustand';
import { BaseView, GameId } from './core/types';
import { ClientRoom } from './net/client';
import { HostRoom } from './net/host';
import { LobbyState, Room, RoomListener } from './net/protocol';
import { ServerRoom, hasRoomServer } from './net/server';

interface AppState {
  room: Room | null;
  lobby: LobbyState | null;
  mySeat: number;
  view: BaseView | null;
  names: string[];
  status: string;
  error: string;
  notice: string;
  /** null while checking; true = rooms run on the server; false = peer-to-peer from the host's browser. */
  serverMode: boolean | null;
  startLocal(name: string, game: GameId): void;
  createOnline(name: string, game: GameId): void;
  join(code: string, name: string): void;
  leave(): void;
  clearNotice(): void;
}

let errorTimer: ReturnType<typeof setTimeout> | undefined;
/** Bumped on every room change, so a slow server check can't open a room after the player moved on. */
let attempt = 0;

export const useApp = create<AppState>((set, get) => {
  const listener: RoomListener = {
    lobby: (lobby, mySeat) => set({ lobby, mySeat }),
    view: (view, names) => set({ view, names }),
    status: status => set({ status }),
    error: error => {
      set({ error });
      clearTimeout(errorTimer);
      errorTimer = setTimeout(() => set({ error: '' }), 3500);
    },
    closed: msg => set({ room: null, lobby: null, view: null, status: '', notice: msg }),
  };
  const reset = { lobby: null, view: null, names: [], status: '', error: '', notice: '', mySeat: 0 };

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

  return {
    room: null,
    serverMode: null,
    ...reset,
    startLocal(name, game) {
      get().room?.leave();
      attempt++;
      set({ ...reset, room: new HostRoom(name, game, false, listener) });
    },
    createOnline(name, game) {
      online(server => (server ? new ServerRoom(null, name, listener, game) : new HostRoom(name, game, true, listener)));
    },
    join(code, name) {
      const c = code.trim().toUpperCase();
      online(server => (server ? new ServerRoom(c, name, listener) : new ClientRoom(c, name, listener)));
    },
    leave() {
      get().room?.leave();
      attempt++;
      set({ ...reset, room: null });
      const url = new URL(location.href);
      if (url.searchParams.has('room')) {
        url.searchParams.delete('room');
        history.replaceState(null, '', url.toString());
      }
    },
    clearNotice: () => set({ notice: '' }),
  };
});
