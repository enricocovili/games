export * from './melds';
export * from './search';

import { IllegalAction } from '../../core/types';

/** Remove `cards` from `from` (each must be present). Throws IllegalAction otherwise. */
export function takeOut(from: string[], cards: string[]): string[] {
  if (!Array.isArray(cards) || !cards.length) throw new IllegalAction('no cards');
  if (new Set(cards).size !== cards.length) throw new IllegalAction('duplicate cards');
  const rest = from.slice();
  for (const c of cards) {
    const i = rest.indexOf(c);
    if (i < 0) throw new IllegalAction('card not available');
    rest.splice(i, 1);
  }
  return rest;
}

/** Last public action, for the status line and sounds. */
export interface RummyAct {
  seat: number;
  t: 'draw' | 'take' | 'takeOpen' | 'pick' | 'open' | 'meld' | 'attach' | 'swap' | 'discard';
  cards?: string[];
  /** pick: how many cards were taken from the pile */
  n?: number;
}
