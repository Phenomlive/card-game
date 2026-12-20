import { randomSeed } from '../core/cards';
import { Action, BaseView, BotLevel, GameEngine } from '../core/types';
import { botLevelOf } from '../core/bots';

export interface SeatSlot {
  kind: 'human' | 'bot' | 'open';
  name: string;
  token?: string;
  connected?: boolean;
}

const BOT_DELAY = 700;

/**
 * Authoritative game loop. Runs in the host's browser (or locally for single player):
 * validates actions, drives bots, automatic steps and the turn timer, and notifies on every change.
 */
export class GameRunner {
  state: any;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private turnTimer: ReturnType<typeof setTimeout> | null = null;
  private turnKey = '';
  private deadline = 0;
  private stopped = false;

  constructor(
    public engine: GameEngine,
    options: any,
    public seats: SeatSlot[],
    private onUpdate: () => void,
    /** Seconds a human has to act before a bot moves for them. 0 = no timer. */
    public turnSeconds = 0,
    seed = randomSeed(),
  ) {
    this.state = engine.init(options, seed);
    this.botLevel = botLevelOf(options);
  }

  readonly botLevel: BotLevel;

  names(): string[] {
    return this.seats.map(s => s.name + (s.kind === 'human' && !s.connected ? ' (away)' : ''));
  }

  /** Bots play bot seats, and also stand in for humans who are disconnected. */
  isBot(seat: number) {
    const s = this.seats[seat];
    return s.kind !== 'human' || !s.connected;
  }

  private humansPending(): number[] {
    if (this.stopped || this.engine.isOver(this.state)) return [];
    return this.engine.pending(this.state).filter(s => !this.isBot(s));
  }

  view(seat: number): BaseView {
    const v = this.engine.viewFor(this.state, seat, this.names());
    if (this.turnTimer && this.deadline) {
      v.timer = { seats: this.humansPending(), endsIn: Math.max(0, this.deadline - Date.now()), total: this.turnSeconds * 1000 };
    }
    return v;
  }

  act(seat: number, action: Action): string | null {
    if (this.stopped) return 'Game stopped';
    const res = this.engine.apply(this.state, seat, action);
    if ('error' in res) return res.error;
    this.state = res.state;
    this.schedule();
    this.onUpdate();
    return null;
  }

  schedule() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.scheduleTurnTimer();
    if (this.stopped || this.engine.isOver(this.state)) return;
    // Everyone has left: pause instead of letting bots play out the game to an empty table.
    if (!this.seats.some(s => s.kind === 'human' && s.connected)) return;
    const pending = this.engine.pending(this.state);
    const bot = pending.find(s => this.isBot(s));
    if (bot !== undefined) {
      this.timer = setTimeout(() => this.botMove(bot), BOT_DELAY + Math.random() * 400);
      return;
    }
    if (pending.length === 0) {
      const step = this.engine.systemStep(this.state);
      if (step) {
        this.timer = setTimeout(() => {
          this.state = step.state;
          this.schedule();
          this.onUpdate();
        }, step.delay);
      }
    }
  }

  /**
   * One clock per "turn" (phase + seat to act). Simultaneous phases such as passing in Hearts share
   * a single clock, so the deadline does not restart each time one player finishes.
   */
  private scheduleTurnTimer() {
    const humans = this.humansPending();
    const key = this.turnSeconds > 0 && humans.length ? `${this.state.phase}:${this.state.turn}` : '';
    if (key === this.turnKey) return;
    this.turnKey = key;
    if (this.turnTimer) clearTimeout(this.turnTimer);
    this.turnTimer = null;
    this.deadline = 0;
    if (!key) return;
    this.deadline = Date.now() + this.turnSeconds * 1000;
    this.turnTimer = setTimeout(() => this.onTimeout(), this.turnSeconds * 1000);
  }

  /** Time is up: a bot acts for every human still holding up this turn. */
  private onTimeout() {
    const key = this.turnKey;
    this.turnTimer = null;
    // A few iterations cover multi-step turns (e.g. 29: call for trump, then play a card).
    for (let i = 0; i < 6; i++) {
      const humans = this.humansPending();
      if (!humans.length || this.turnKey !== key) break;
      this.botMove(humans[0]);
    }
    if (this.turnKey === key) {
      // Turn did not change (or nothing pending): allow a fresh clock next time.
      this.turnKey = '';
      this.deadline = 0;
      this.schedule();
      this.onUpdate();
    }
  }

  private botMove(seat: number) {
    const view = this.view(seat);
    // The table's bot level applies to bot seats; a bot standing in for an absent or slow human plays normally.
    const level: BotLevel = this.seats[seat].kind === 'bot' ? this.botLevel : 'normal';
    let action = this.engine.botAct(view, Math.random, level);
    // Easy bots often play any legal card instead of the sensible one.
    if (level === 'easy' && action.type === 'play' && view.legal.length > 1 && Math.random() < 0.45) {
      action = { type: 'play', card: view.legal[Math.floor(Math.random() * view.legal.length)] };
    }
    let err = this.act(seat, action);
    if (err) {
      // Safety net: never let a bot stall the table.
      console.warn('Bot action rejected:', err);
      if (view.legal.length) err = this.act(seat, { type: 'play', card: view.legal[0] });
      if (err && view.prompt?.buttons.length) this.act(seat, view.prompt.buttons[0].action);
    }
  }

  /** Call when a seat's connection status changes so bots can step in or step out. */
  seatsChanged() {
    this.schedule();
    this.onUpdate();
  }

  stop() {
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.turnTimer) clearTimeout(this.turnTimer);
  }
}
