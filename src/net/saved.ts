import { ENGINES } from '../games';
import { storage } from '../ui/storage';
import type { RoomSnapshot } from './core';

/**
 * A game against bots, saved in this browser while it's played, so a refresh, a closed tab or a phone
 * reloading the page doesn't lose it. One saved game at a time: starting a new one replaces it.
 */

const KEY = 'cardtable-saved-game';

export interface SavedGame {
  snap: RoomSnapshot;
  savedAt: number;
  gameName: string;
}

export function saveGame(snap: RoomSnapshot) {
  storage.local.set(KEY, JSON.stringify({ v: 1, savedAt: Date.now(), snap }));
}

export function clearSavedGame() {
  storage.local.remove(KEY);
}

export function loadSavedGame(): SavedGame | null {
  try {
    const raw = storage.local.get(KEY);
    if (!raw) return null;
    const d = JSON.parse(raw);
    const snap: RoomSnapshot | undefined = d?.snap;
    if (d?.v !== 1 || !snap?.lobby?.started || !snap.game || !Object.hasOwn(ENGINES, snap.lobby.gameId)) return null;
    return { snap, savedAt: Number(d.savedAt) || 0, gameName: ENGINES[snap.lobby.gameId].name };
  } catch {
    return null;
  }
}
