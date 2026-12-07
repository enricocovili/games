import { describe, expect, it } from 'vitest';
import { briscola, trickWinner, BriscolaState } from './index';
import { simulate, assertHidden } from '../../testing/sim';

const total = (s: BriscolaState) => s.deck.length + s.hands.flat().length + s.trick.length + s.piles.flat().length;

describe('briscola', () => {
  it('trick winner: higher same suit, trump beats, off-suit loses', () => {
    expect(trickWinner([{ seat: 0, card: 'd3' }, { seat: 1, card: 'd1' }], 'b')).toBe(1);
    expect(trickWinner([{ seat: 0, card: 'd1' }, { seat: 1, card: 'b2' }], 'b')).toBe(1);
    expect(trickWinner([{ seat: 0, card: 'd2' }, { seat: 1, card: 'c1' }], 'b')).toBe(0);
    expect(trickWinner([{ seat: 0, card: 'd10' }, { seat: 1, card: 'd3' }], 'b')).toBe(1);
  });

  for (const n of [2, 3, 4]) {
    it(`${n} players: 500 bot games finish, conserve cards, total 120 points`, () => {
      const deckSize = n === 3 ? 39 : 40;
      for (let seed = 1; seed <= 500; seed++) {
        const { result, state } = simulate(briscola, {
          players: n, seed,
          check: (s) => {
            expect(total(s)).toBe(deckSize);
            expect(new Set([...s.deck, ...s.hands.flat(), ...s.trick.map((p) => p.card), ...s.piles.flat()]).size).toBe(deckSize);
          },
        });
        const pts = briscola.view(state, 0).points!;
        expect(pts.reduce((a, b) => a + b, 0)).toBe(n === 3 ? 120 : 120);
        expect(result.winners.length === 0 || result.winners.length === (n === 4 ? 2 : 1)).toBe(true);
      }
    });
  }

  it('views never leak other hands or the deck order', () => {
    for (let seed = 1; seed <= 50; seed++) {
      simulate(briscola, {
        players: 4, seed,
        check: (s) => {
          for (let me = 0; me < 4; me++) {
            const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => c !== s.trump); // trump card is public
            const hiddenDeck = s.deck.slice(1); // deck[0] is the face-up trump
            assertHidden(briscola.view(s, me), [...others, ...hiddenDeck], `seat ${me}`);
          }
        },
      });
    }
  });

  it('rejects illegal actions', () => {
    const s = briscola.setup({ players: [{ name: 'a', bot: false }, { name: 'b', bot: false }], seed: 7, options: {} });
    expect(() => briscola.apply(s, 1, { card: s.hands[1][0] })).toThrow();
    expect(() => briscola.apply(s, 0, { card: s.hands[1][0] })).toThrow();
  });

  it('bot beats a random player most of the time', () => {
    let wins = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      let s = briscola.setup({ players: [{ name: 'bot', bot: true }, { name: 'rnd', bot: true }], seed, options: {} });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      while (!briscola.result(s)) {
        if (briscola.pending(s)) { s = briscola.step(s); continue; }
        const seat = briscola.toAct(s)[0];
        const v = briscola.view(s, seat);
        const a = seat === 0 ? briscola.bot(v, seat, rnd) : { card: v.hand[Math.floor(rnd() * v.hand.length)] };
        s = briscola.apply(s, seat, a);
      }
      if (briscola.result(s)!.winners.includes(0)) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.6);
  });
});
