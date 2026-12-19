import { useEffect, useState } from 'react';
import { BaseView } from '../core/types';

/** Milliseconds left on the turn clock, counted locally from when the view arrived. */
export function useCountdown(view: BaseView | null): number | null {
  const [deadline, setDeadline] = useState<number | null>(null);
  const [, tick] = useState(0);
  useEffect(() => {
    setDeadline(view?.timer ? Date.now() + view.timer.endsIn : null);
  }, [view]);
  useEffect(() => {
    if (deadline === null) return;
    const id = setInterval(() => tick(t => t + 1), 250);
    return () => clearInterval(id);
  }, [deadline]);
  return deadline === null ? null : Math.max(0, deadline - Date.now());
}
