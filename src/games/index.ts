import { GameEngine, GameId } from '../core/types';
import { heartsEngine } from './hearts/engine';
import { callBridgeEngine } from './callbridge/engine';
import { twentyNineEngine } from './twentynine/engine';
import { bridgeEngine } from './bridge/engine';
import { rummyEngine } from './rummy500/engine';
import { holdemEngine } from './holdem/engine';

export const ENGINES: Record<GameId, GameEngine> = {
  callbridge: callBridgeEngine,
  twentynine: twentyNineEngine,
  hearts: heartsEngine,
  bridge: bridgeEngine,
  rummy500: rummyEngine,
  holdem: holdemEngine,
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
  {
    id: 'rummy500',
    name: 'Rummy 500',
    blurb: 'Meld sets and runs. Dig deep into the discard pile for the card you need, but you must use it at once. First to 500 wins.',
    teams: false,
    art: ['H7', 'H8', 'H9'],
    tags: ['2–8 players', 'Every player for themselves', 'Melds & discard pile'],
  },
  {
    id: 'holdem',
    name: 'Texas Hold’em',
    blurb: 'Two cards each, five on the board, and the best five-card hand wins. Bet, bluff and fold your way to every chip.',
    teams: false,
    art: ['S14', 'H14', 'C13'],
    tags: ['2–8 players', 'Play chips', 'Betting & bluffing'],
  },
];
