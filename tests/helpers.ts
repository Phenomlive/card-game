import { mulberry32 } from '../src/core/cards';
import { BotLevel, GameEngine } from '../src/core/types';

/**
 * Play a whole game with 4 bots, asserting every bot action is legal. `levels` gives each seat's bot
 * level (default all normal).
 */
export function simulate(engine: GameEngine, options: any, seed: number, maxSteps = 20000, levels: BotLevel[] = ['normal', 'normal', 'normal', 'normal']) {
  let s = engine.init({ ...engine.defaultOptions, ...options }, seed);
  const rand = mulberry32(seed ^ 0xabcdef);
  const names = ['A', 'B', 'C', 'D'];
  let steps = 0;
  while (!engine.isOver(s)) {
    if (++steps > maxSteps) throw new Error('Game did not finish');
    const pending = engine.pending(s);
    if (pending.length === 0) {
      const step = engine.systemStep(s);
      if (!step) throw new Error('Stuck: no pending seat and no system step in phase ' + (s as any).phase);
      s = step.state;
      continue;
    }
    const seat = pending[0];
    const view = engine.viewFor(s, seat, names);
    let action = engine.botAct(view, rand, levels[seat]);
    // Same as the runner: easy bots often play any legal card.
    if (levels[seat] === 'easy' && action.type === 'play' && view.legal.length > 1 && rand() < 0.45) {
      action = { type: 'play', card: view.legal[Math.floor(rand() * view.legal.length)] };
    }
    const res = engine.apply(s, seat, action);
    if ('error' in res) throw new Error(`Illegal bot action ${JSON.stringify(action)} in ${view.phase}: ${res.error}`);
    s = res.state;
  }
  return s;
}
