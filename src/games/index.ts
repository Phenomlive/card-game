import { GameEngine, GameId } from '../core/types';
import { heartsEngine } from './hearts/engine';
import { callBridgeEngine } from './callbridge/engine';
import { twentyNineEngine } from './twentynine/engine';

export const ENGINES: Record<GameId, GameEngine> = {
  callbridge: callBridgeEngine,
  twentynine: twentyNineEngine,
  hearts: heartsEngine,
};

export const GAME_LIST: { id: GameId; name: string; blurb: string; teams: boolean }[] = [
  { id: 'callbridge', name: 'Call Bridge', blurb: 'Spades are trump. Call your tricks and make them — no more, no less.', teams: false },
  { id: 'twentynine', name: '29', blurb: 'Partnership game with bidding, hidden trump, pairs and single hands.', teams: true },
  { id: 'hearts', name: 'Hearts', blurb: 'Avoid hearts and the Queen of spades — or shoot the moon.', teams: false },
];
