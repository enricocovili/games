import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { makeRand, randomSeed, GameEngine, GameResult, IllegalAction, PlayerInfo } from '@enri-games/engine';
import { sfx } from '../lib/sfx';

export interface MatchPlayer { name: string; bot: boolean; connected?: boolean }

/** What every game table receives, for solo and online play alike. */
export interface MatchCtl<V = any, A = any> {
  view: V | null;
  seat: number;
  players: MatchPlayer[];
  toAct: number[];
  myTurn: boolean;
  act: (a: A) => void;
  result: GameResult | null;
  /** New match with the same seats. */
  again: () => void;
  canAgain?: boolean;
  online: boolean;
  error: string | null;
  /** Monotonic counter, bumps on every state change (for animations / sounds). */
  tick: number;
  emote?: (e: string) => void;
  emotes?: { seat: number; e: string; at: number }[];
}

const BOT_DELAY = 750;

export function useLocalMatch(engine: GameEngine, players: PlayerInfo[], options: unknown, humanSeat = 0): MatchCtl {
  const [seed, setSeed] = useState(randomSeed);
  const [state, setState] = useState(() => engine.setup({ players, seed, options: options ?? engine.defaultOptions(players.length) }));
  const [tick, setTick] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const rand = useRef(makeRand(seed ^ 0x5bd1e995));

  const commit = useCallback((s: unknown) => { setState(s); setTick((t) => t + 1); }, []);

  // Automatic steps and bot moves
  useEffect(() => {
    if (engine.result(state)) return;
    const p = engine.pending(state);
    if (p) {
      const id = setTimeout(() => commit(engine.step(state)), p.delay);
      return () => clearTimeout(id);
    }
    const botSeat = engine.toAct(state).find((s) => players[s]?.bot);
    if (botSeat === undefined) return;
    const id = setTimeout(() => {
      try {
        const a = engine.bot(engine.view(state, botSeat), botSeat, rand.current);
        commit(engine.apply(state, botSeat, a));
      } catch (e) {
        console.error('bot failed', e);
        setError(String(e));
      }
    }, BOT_DELAY);
    return () => clearTimeout(id);
  }, [state, engine, players, commit]);

  const act = useCallback((a: unknown) => {
    try {
      commit(engine.apply(state, humanSeat, a));
      setError(null);
    } catch (e) {
      if (e instanceof IllegalAction) { setError(e.message); sfx('back'); } else throw e;
    }
  }, [engine, state, humanSeat, commit]);

  const again = useCallback(() => {
    const s = randomSeed();
    setSeed(s);
    rand.current = makeRand(s ^ 0x5bd1e995);
    const ctx = { players, seed: s, options: options ?? engine.defaultOptions(players.length) };
    commit(engine.rematch ? engine.rematch(state, ctx) : engine.setup(ctx));
  }, [engine, players, options, state, commit]);

  // Derived from the state only: stable across re-renders caused by local UI state (selection, hover, timers),
  // so tables' effects keyed on the view don't re-run and the engine isn't re-queried on every render.
  const view = useMemo(() => engine.view(state, humanSeat), [engine, state, humanSeat]);
  const toAct = useMemo(() => engine.toAct(state), [engine, state]);
  const result = useMemo(() => engine.result(state), [engine, state]);
  return {
    view,
    seat: humanSeat,
    players,
    toAct,
    myTurn: toAct.includes(humanSeat),
    act,
    result,
    again,
    online: false,
    error,
    tick,
  };
}
