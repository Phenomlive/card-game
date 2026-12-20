import { useEffect, useState } from 'react';

// Personal preferences, kept in this browser only.

const TWO_TAP_KEY = 'cardtable-two-tap';
const listeners = new Set<(v: boolean) => void>();

/** Touch screens default to "tap a card twice to play it", so a stray tap doesn't throw a card away. */
export function twoTapDefault(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
}

export function getTwoTap(): boolean {
  try {
    const v = localStorage.getItem(TWO_TAP_KEY);
    if (v === '1') return true;
    if (v === '0') return false;
  } catch {}
  return twoTapDefault();
}

export function setTwoTap(on: boolean) {
  try {
    localStorage.setItem(TWO_TAP_KEY, on ? '1' : '0');
  } catch {}
  listeners.forEach(l => l(on));
}

export function useTwoTap(): [boolean, (on: boolean) => void] {
  const [v, setV] = useState(getTwoTap);
  useEffect(() => {
    listeners.add(setV);
    return () => {
      listeners.delete(setV);
    };
  }, []);
  return [v, setTwoTap];
}
