import { Card, Suit, rankOf, suitOf } from '../../core/cards';

// 29 uses 7..A. Normal order J > 9 > A > 10 > K > Q > 8 > 7.
export const RANKS_29 = [7, 8, 9, 10, 11, 12, 13, 14];
const ORDER: Record<number, number> = { 11: 8, 9: 7, 14: 6, 10: 5, 13: 4, 12: 3, 8: 2, 7: 1 };
const POINTS: Record<number, number> = { 11: 3, 9: 2, 14: 1, 10: 1 };

export const normalStrength = (c: Card) => ORDER[rankOf(c)];
/** Reverse contract: order flips (7 highest, J lowest), points stay the same. */
export const reverseStrength = (c: Card) => 9 - ORDER[rankOf(c)];
export const cardPoints = (c: Card) => POINTS[rankOf(c)] ?? 0;
export const sumPoints = (cs: Card[]) => cs.reduce((a, c) => a + cardPoints(c), 0);

export type ContractKind = 'suit' | 'seventh' | 'nt' | 'reverse';
export const hasSuit = (cards: Card[], s: Suit) => cards.some(c => suitOf(c) === s);
