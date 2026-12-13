import { ComponentType, useEffect, useState } from 'react';
import type { GameEngine } from '@enri-games/engine';
import { MatchCtl } from './match';

export interface RulesText { en: string[]; it: string[] }

/** What a game's chunk exports (each games/<id>/index.ts). */
export interface GameModule {
  Table: ComponentType<{ m: MatchCtl }>;
  rules: RulesText;
  engine: GameEngine;
}

export interface WebGame {
  /** Table, rules and engine are code-split: the menu never downloads a game you don't open. */
  load: () => Promise<GameModule>;
  italian?: boolean;
  /** Default player count for solo play. */
  defaultCount: number;
}

// To add a game: create games/<id>/index.ts exporting { Table, rules, engine } and add a line here.

export const WEB_GAMES: Record<string, WebGame> = {
  scala40: { load: () => import('./scala40'), defaultCount: 3 },
  pinnacola: { load: () => import('./pinnacola'), defaultCount: 2 },
  holdem: { load: () => import('./holdem'), defaultCount: 4 },
  briscola: { load: () => import('./briscola'), italian: true, defaultCount: 2 },
  scopa: { load: () => import('./scopa'), italian: true, defaultCount: 2 },
  lighthouse: { load: () => import('./lighthouse'), defaultCount: 2 },
  signals: { load: () => import('./signals'), defaultCount: 3 },
  rabbits: { load: () => import('./rabbits'), defaultCount: 3 },
  pigs: { load: () => import('./pigs'), defaultCount: 3 },
  colormatch: { load: () => import('./colormatch'), defaultCount: 4 },
  rummy: { load: () => import('./rummy'), defaultCount: 3 },
  crazy8: { load: () => import('./crazy8'), defaultCount: 4 },
  setteemezzo: { load: () => import('./setteemezzo'), italian: true, defaultCount: 4 },
  tressette: { load: () => import('./tressette'), italian: true, defaultCount: 4 },
  omaha: { load: () => import('./omaha'), defaultCount: 4 },
  burraco: { load: () => import('./burraco'), defaultCount: 4 },
  impiccato: { load: () => import('./impiccato'), defaultCount: 1 },
};

const loaded = new Map<string, GameModule>();
const loading = new Map<string, Promise<GameModule>>();

/** Start (or reuse) the download of a game's chunk. */
export function loadGame(id: string): Promise<GameModule> | null {
  const g = WEB_GAMES[id];
  if (!g) return null;
  let p = loading.get(id);
  if (!p) {
    p = g.load().then((m) => { loaded.set(id, m); return m; });
    p.catch(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

/** Warm the cache for a game the player is likely to open (menu selection). */
export function prefetchGame(id: string) {
  loadGame(id)?.catch(() => { /* retried on open */ });
}

/**
 * The game's module once its chunk is in, null while loading.
 * A failed load (typically a stale tab after a deploy replaced the hashed chunks) reloads the page once.
 */
export function useGameModule(id: string | undefined): GameModule | null {
  const [, bump] = useState(0);
  useEffect(() => {
    if (!id || loaded.has(id)) return;
    let live = true;
    loadGame(id)?.then(
      () => { if (live) bump((x) => x + 1); },
      () => {
        if (!live) return;
        const k = 'games.chunkReload';
        if (sessionStorage.getItem(k) !== id) { sessionStorage.setItem(k, id); location.reload(); }
      },
    );
    return () => { live = false; };
  }, [id]);
  return (id && loaded.get(id)) || null;
}
