import { Card, suitOf } from './cards';
import { BotLevel, OptionField } from './types';

/** Shared by every game: how well the bots play. Shown in the lobby's Table section. */
export const BOT_LEVEL_FIELD: OptionField = {
  key: 'botLevel',
  label: 'Bots',
  type: 'select',
  group: 'Table',
  choices: [
    { value: 'easy', label: 'Easy' },
    { value: 'normal', label: 'Normal' },
    { value: 'hard', label: 'Hard' },
  ],
  help: 'Easy bots often play a random card. Hard bots remember every card played.',
};

export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

export function botLevelOf(opts: any): BotLevel {
  return BOT_LEVELS.includes(opts?.botLevel) ? opts.botLevel : 'normal';
}

/**
 * Card memory for hard bots: `card` is a "master" when every higher card of its suit has already
 * been played or is in our own hand, so nobody else can beat it in that suit.
 */
export function isMaster(card: Card, hand: Card[], played: Card[], deck: Card[], strength: (c: Card) => number): boolean {
  const s = suitOf(card);
  const st = strength(card);
  return deck.every(c => suitOf(c) !== s || strength(c) <= st || hand.includes(c) || played.includes(c));
}

/** How many cards of a suit are still in other players' hands (not played, not ours). */
export function outstanding(suit: string, hand: Card[], played: Card[], deck: Card[]): number {
  return deck.filter(c => suitOf(c) === suit && !hand.includes(c) && !played.includes(c)).length;
}
