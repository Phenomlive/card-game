import { GameId } from '../core/types';
import { ENGINES } from '../games';
import { makeToken } from './protocol';

/** Per-tab identity so a refresh reconnects to the same seat, while two tabs are two players. */
export function myToken(): string {
  let t = sessionStorage.getItem('cardtable-token');
  if (!t) {
    t = makeToken();
    sessionStorage.setItem('cardtable-token', t);
  }
  return t;
}

/** The options this browser last used for a game. */
export function loadOptions(id: GameId) {
  const def = ENGINES[id].defaultOptions;
  try {
    const saved = JSON.parse(localStorage.getItem('cardtable-opts-' + id) || '{}');
    return { ...def, ...saved };
  } catch {
    return { ...def };
  }
}

export function saveOptions(id: GameId, o: any) {
  try {
    localStorage.setItem('cardtable-opts-' + id, JSON.stringify(o));
  } catch {}
}

export function loadTurnSeconds(online: boolean): number {
  return Number(localStorage.getItem(online ? 'cardtable-timer-online' : 'cardtable-timer-local') ?? (online ? 30 : 0)) || 0;
}

export function saveTurnSeconds(online: boolean, sec: number) {
  try {
    localStorage.setItem(online ? 'cardtable-timer-online' : 'cardtable-timer-local', String(sec));
  } catch {}
}
