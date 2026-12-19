import { create } from 'zustand';
import { BaseView, GameId } from './core/types';
import { ClientRoom } from './net/client';
import { HostRoom } from './net/host';
import { LobbyState, Room, RoomListener } from './net/protocol';

interface AppState {
  room: Room | null;
  lobby: LobbyState | null;
  mySeat: number;
  view: BaseView | null;
  names: string[];
  status: string;
  error: string;
  notice: string;
  startLocal(name: string, game: GameId): void;
  createOnline(name: string, game: GameId): void;
  join(code: string, name: string): void;
  leave(): void;
  clearNotice(): void;
}

let errorTimer: ReturnType<typeof setTimeout> | undefined;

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
  return {
    room: null,
    ...reset,
    startLocal(name, game) {
      get().room?.leave();
      set({ ...reset, room: new HostRoom(name, game, false, listener) });
    },
    createOnline(name, game) {
      get().room?.leave();
      set({ ...reset, room: new HostRoom(name, game, true, listener) });
    },
    join(code, name) {
      get().room?.leave();
      set({ ...reset, room: new ClientRoom(code.trim().toUpperCase(), name, listener) });
    },
    leave() {
      get().room?.leave();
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
