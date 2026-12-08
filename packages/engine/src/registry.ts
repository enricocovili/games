import type { GameEngine } from './core/types';
import { scala40 } from './games/scala40';
import { pinnacola } from './games/pinnacola';
import { holdem } from './games/holdem';
import { briscola } from './games/briscola';
import { lighthouse } from './games/lighthouse';
import { signals } from './games/signals';
import { scopa } from './games/scopa';
import { rabbits } from './games/rabbits';
import { pigs } from './games/pigs';
import { colormatch } from './games/colormatch';

export const registry = {
  scala40,
  pinnacola,
  holdem,
  briscola,
  lighthouse,
  signals,
  scopa,
  rabbits,
  pigs,
  colormatch,
} satisfies Record<string, GameEngine>;

export type GameId = keyof typeof registry;

export function getEngine(id: string): GameEngine | null {
  return (registry as Record<string, GameEngine>)[id] ?? null;
}
