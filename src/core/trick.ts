import { Card, Suit, suitOf } from './cards';

export interface Play { seat: number; card: Card }

/**
 * Index (into plays) of the winning play.
 * trump: suit that beats all others, or null for no trump.
 * strength: higher number = stronger card within a suit.
 */
export function winningIndex(plays: Play[], trump: Suit | null, strength: (c: Card) => number): number {
  if (plays.length === 0) return -1;
  const led = suitOf(plays[0].card);
  let best = 0;
  for (let i = 1; i < plays.length; i++) {
    const c = plays[i].card;
    const b = plays[best].card;
    const cTrump = trump !== null && suitOf(c) === trump;
    const bTrump = trump !== null && suitOf(b) === trump;
    if (cTrump && !bTrump) best = i;
    else if (cTrump === bTrump && suitOf(c) === suitOf(b) && (cTrump || suitOf(c) === led) && strength(c) > strength(b)) best = i;
  }
  return best;
}

export function trickWinner(plays: Play[], trump: Suit | null, strength: (c: Card) => number): number {
  return plays[winningIndex(plays, trump, strength)].seat;
}

/** Would `card` (played by seat) currently be winning if added to the trick? */
export function wouldWin(plays: Play[], card: Card, trump: Suit | null, strength: (c: Card) => number): boolean {
  if (plays.length === 0) return true;
  const next = [...plays, { seat: -1, card }];
  return winningIndex(next, trump, strength) === next.length - 1;
}
