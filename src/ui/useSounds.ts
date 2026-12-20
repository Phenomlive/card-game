import { useEffect, useRef, useState } from 'react';
import { BaseView } from '../core/types';
import { isMuted, onMuteChange, play, setMuted } from './sound';

/** Plays sound effects for what changed between one view of the table and the next. */
export function useSounds(view: BaseView | null, teams: boolean, error: string, secondsLeftOnMyClock: number | null) {
  const prev = useRef<BaseView | null>(null);

  useEffect(() => {
    const p = prev.current;
    prev.current = view;
    if (!view) return;
    if (!p) {
      if (view.hand.length) play('deal', view.hand.length);
      return;
    }
    const me = view.seat;
    const mine = (seat: number) => seat === me || (teams && seat % 2 === me % 2);

    if (view.hand.length > p.hand.length) play('deal', view.hand.length - p.hand.length);
    else if (view.trick.length > p.trick.length) play('play');

    if (view.trickWinner !== null && p.trickWinner === null) {
      const w = view.trickWinner;
      setTimeout(() => play(mine(w) ? 'trickMine' : 'trick'), 300);
    }

    const myTurnNow = view.turn === me && p.turn !== me;
    const newPrompt = !!view.prompt && !p.prompt && view.turn !== me;
    if (myTurnNow || newPrompt) play('turn');

    // 29: trump revealed, or the bid doubled.
    const v = view as any;
    const q = p as any;
    if ((v.revealed && !q.revealed && view.phase === 'play') || (v.mult ?? 1) > (q.mult ?? 1)) play('reveal');

    if (view.over && !p.over) {
      const leader = view.scoreboard?.lines.find(l => l.leading);
      play(leader?.seats.includes(me) ? 'win' : 'lose');
    } else if (view.phase === 'roundDone' && p.phase !== 'roundDone') play('handOver');
  }, [view, teams]);

  useEffect(() => {
    if (error) play('error');
  }, [error]);

  useEffect(() => {
    if (secondsLeftOnMyClock !== null && secondsLeftOnMyClock <= 5 && secondsLeftOnMyClock > 0) play('tick');
  }, [secondsLeftOnMyClock]);
}

export function useMuted(): [boolean, (m: boolean) => void] {
  const [m, setM] = useState(isMuted());
  useEffect(() => {
    const off = onMuteChange(setM);
    return () => {
      off();
    };
  }, []);
  return [m, setMuted];
}
