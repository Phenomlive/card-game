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
    else if (view.poker && p.poker) {
      // Poker: the board being dealt, or chips going in.
      if (view.poker.board.length > p.poker.board.length) play('deal', view.poker.board.length - p.poker.board.length);
      else if (view.poker.pot > p.poker.pot) play('play');
    } else if (view.rummy && p.rummy) {
      // Rummy: a discard or a meld/lay-off by anyone.
      const size = (r: NonNullable<BaseView['rummy']>) => r.discard.length * 100 + r.melds.reduce((n, m) => n + m.cards.length, 0);
      if (size(view.rummy) > size(p.rummy)) play('play');
    }

    if (view.trickWinner !== null && p.trickWinner === null) {
      const w = view.trickWinner;
      setTimeout(() => play(mine(w) ? 'trickMine' : 'trick'), 300);
    }

    // My turn, or (bridge) my turn to play from dummy.
    const myTurnNow = (view.turn === me && p.turn !== me) || (view.actingFor != null && view.actingFor !== p.actingFor);
    const newPrompt = !!view.prompt && !p.prompt && view.turn !== me;
    if (myTurnNow || newPrompt) play('turn');

    // A table moment (trump revealed, pair, hearts broken), or the 29 bid doubled.
    const newSplash = !!view.splash && view.splash.key !== p.splash?.key;
    if (newSplash || ((view as any).mult ?? 1) > ((p as any).mult ?? 1)) play('reveal');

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
