import { GameEngine, PlayerInfo } from '../core/types';
import { makeRand } from '../core/rng';

export interface SimOpts<S> {
  players: number;
  seed: number;
  maxSteps?: number;
  options?: unknown;
  /** Called after every state transition. Throw to fail. */
  check?: (s: S) => void;
}

/** Plays a full bot-only game; returns the final state and number of actions. */
export function simulate<S>(engine: GameEngine<S>, o: SimOpts<S>) {
  const players: PlayerInfo[] = Array.from({ length: o.players }, (_, i) => ({ name: `Bot ${i}`, bot: true }));
  const rand = makeRand(o.seed ^ 0x9e3779b9);
  let s = engine.setup({ players, seed: o.seed, options: (o.options ?? engine.defaultOptions(o.players)) as never });
  o.check?.(s);
  let steps = 0;
  const max = o.maxSteps ?? 20000;
  while (!engine.result(s)) {
    if (++steps > max) throw new Error(`${engine.id}: no result after ${max} steps (seed ${o.seed})`);
    if (engine.pending(s)) {
      s = engine.step(s);
    } else {
      const seats = engine.toAct(s);
      if (!seats.length) throw new Error(`${engine.id}: stuck, nobody to act (seed ${o.seed})`);
      for (const seat of seats) {
        const a = engine.bot(engine.view(s, seat), seat, rand);
        s = engine.apply(s, seat, a);
        if (!engine.toAct(s).includes(seats[seats.length - 1]) && seats.length > 1) {
          // simultaneous phase may have resolved; continue outer loop
        }
      }
    }
    o.check?.(s);
  }
  return { state: s, steps, result: engine.result(s)! };
}

/** Asserts JSON of a view contains none of the given secret card codes. */
export function assertHidden(view: unknown, secrets: string[], label: string) {
  const json = JSON.stringify(view);
  for (const c of secrets) {
    if (new RegExp(`"${c.replace('.', '\\.')}"`).test(json)) throw new Error(`${label}: view leaks ${c}`);
  }
}
