export type Seat = number;

export interface PlayerInfo {
  name: string;
  bot: boolean;
}

export interface SetupCtx<O> {
  players: PlayerInfo[];
  seed: number;
  options: O;
}

/** Final outcome of a match. For co-op games `winners` is everyone or nobody. */
export interface GameResult {
  winners: Seat[];
  /** Per-seat final score, if the game has one. */
  scores?: number[];
  /** Co-op: did the team win? */
  coopWin?: boolean;
  /** Short machine-friendly summary, e.g. { you: 72, them: 48 } */
  detail?: Record<string, string | number>;
}

export class IllegalAction extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'IllegalAction';
  }
}

/**
 * Every game implements this. States are plain JSON (they travel through
 * structuredClone / the network), and `apply` never mutates its input.
 */
export interface GameEngine<S = any, A = any, V = any, O = any> {
  id: string;
  /** Allowed player counts. */
  counts: number[];
  coop: boolean;
  /** Seats grouped into teams (e.g. 4-player Briscola). Optional. */
  teams?(n: number): Seat[][] | null;
  defaultOptions(n: number): O;
  setup(ctx: SetupCtx<O>): S;
  /** Start another round with the same seats, carrying over game-specific state. */
  rematch?(s: S, ctx: SetupCtx<O>): S;
  /** Seats that must act now (several for simultaneous phases, empty while pending/finished). */
  toAct(s: S): Seat[];
  /** Throws IllegalAction when the action is not allowed. */
  apply(s: S, seat: Seat, a: A): S;
  /** Automatic step (e.g. collect a finished trick, deal the next hand), with a delay for the UI. */
  pending(s: S): { delay: number } | null;
  step(s: S): S;
  /** What `seat` is allowed to see. seat = -1 for spectators. */
  view(s: S, seat: Seat): V;
  result(s: S): GameResult | null;
  /** Bot decision from the bot's own view only (no peeking). */
  bot(v: V, seat: Seat, rand: () => number): A;
}
