import { GameEngine, GameId } from '../core/types';
import { heartsEngine } from './hearts/engine';
import { callBridgeEngine } from './callbridge/engine';
import { twentyNineEngine } from './twentynine/engine';
import { bridgeEngine } from './bridge/engine';

export const ENGINES: Record<GameId, GameEngine> = {
  callbridge: callBridgeEngine,
  twentynine: twentyNineEngine,
  hearts: heartsEngine,
  bridge: bridgeEngine,
};

export interface GameMeta {
  id: GameId;
  name: string;
  blurb: string;
  teams: boolean;
  /** A few cards that show what the game is about, for the game picker. */
  art: string[];
  tags: string[];
}

export const GAME_LIST: GameMeta[] = [
  {
    id: 'callbridge',
    name: 'Call Bridge',
    blurb: 'Spades are always trump. Call how many tricks you’ll win, then make exactly that.',
    teams: false,
    art: ['S14', 'S13', 'S12'],
    tags: ['4 players', 'Every player for themselves', 'Spades trump'],
  },
  {
    id: 'twentynine',
    name: '29',
    blurb: 'Bid for points with your partner. Hidden trump, pairs, doubles and single hands.',
    teams: true,
    art: ['H11', 'H9', 'H14'],
    tags: ['4 players', '2 teams of 2', 'Bidding'],
  },
  {
    id: 'hearts',
    name: 'Hearts',
    blurb: 'Dodge every heart and the Queen of spades, or take them all and shoot the moon.',
    teams: false,
    art: ['S12', 'H14', 'C2'],
    tags: ['4 players', 'Every player for themselves', 'Lowest score wins'],
  },
  {
    id: 'bridge',
    name: 'Bridge',
    blurb: 'International contract bridge. Bid with your partner, then the declarer plays both hands with dummy face up.',
    teams: true,
    art: ['S14', 'H13', 'D12'],
    tags: ['4 players', '2 teams of 2', 'Auction & dummy'],
  },
];
