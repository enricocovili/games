/**
 * Card codes are short strings so states stay small and comparable.
 *
 * Italian 40: suit letter + rank 1..10   (d=denari, c=coppe, s=spade, b=bastoni; 8 fante, 9 cavallo, 10 re)
 *   e.g. "d7" (settebello), "b10" (re di bastoni)
 * French: rank (A 2-9 T J Q K) + suit (h d c s), e.g. "Ah", "Ts". Jokers: "Xr" / "Xb".
 *   Multi-deck games append a copy index: "Ah.1", "Xr.0".
 */

export const IT_SUITS = ['d', 'c', 's', 'b'] as const;
export type ItSuit = (typeof IT_SUITS)[number];

export const FR_SUITS = ['h', 'd', 'c', 's'] as const;
export type FrSuit = (typeof FR_SUITS)[number];
export const FR_RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', 'T', 'J', 'Q', 'K'] as const;

export function italianDeck(): string[] {
  const out: string[] = [];
  for (const s of IT_SUITS) for (let r = 1; r <= 10; r++) out.push(s + r);
  return out;
}

export const itSuit = (c: string) => c[0] as ItSuit;
export const itRank = (c: string) => parseInt(c.slice(1), 10);

/** French deck(s). copies=2 + jokers=2 per copy gives the 108-card rummy deck. */
export function frenchDeck(copies = 1, jokersPerCopy = 0): string[] {
  const out: string[] = [];
  for (let k = 0; k < copies; k++) {
    for (const s of FR_SUITS) for (const r of FR_RANKS) out.push(copies > 1 ? `${r}${s}.${k}` : `${r}${s}`);
    for (let j = 0; j < jokersPerCopy; j++) {
      const face = j % 2 === 0 ? 'Xr' : 'Xb';
      out.push(copies > 1 || jokersPerCopy > 2 ? `${face}.${k * jokersPerCopy + j}` : face);
    }
  }
  return out;
}

/** Strip the copy index: "Ah.1" -> "Ah" (used for images and comparisons). */
export const face = (c: string) => {
  const i = c.indexOf('.');
  return i < 0 ? c : c.slice(0, i);
};
export const isJoker = (c: string) => c[0] === 'X';
export const frRankChar = (c: string) => c[0];
export const frSuit = (c: string) => c[1] as FrSuit;
/** 1 (ace) .. 13 (king); 0 for jokers. */
export function frRank(c: string): number {
  if (isJoker(c)) return 0;
  return FR_RANKS.indexOf(c[0] as (typeof FR_RANKS)[number]) + 1;
}
export const isRed = (c: string) => (isJoker(c) ? c[1] === 'r' : c[1] === 'h' || c[1] === 'd');
