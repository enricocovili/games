import { describe, expect, it } from 'vitest';
import { ramino, RaminoState, raminoRules as R, penalty, raminoBot, handSize } from './ramino';
import { simulate, assertHidden } from '../../testing/sim';
import { attachTo, bestMeld, swapWild } from './index';
import { frenchDeck } from '../../core/cards';

const ALL = frenchDeck(1, 2);
const allCards = (s: RaminoState) => [...s.stock, ...s.discard, ...s.hands.flat(), ...s.melds.flatMap((m) => m.cards)];
const conserve = (s: RaminoState) => {
  const cs = allCards(s);
  expect(cs.length).toBe(54);
  expect(new Set(cs).size).toBe(54);
};
const players = (n: number, bots = true) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: bots }));
const fresh = (n: number, seed = 1) => ramino.setup({ players: players(n, false), seed, options: {} });

describe('ramino melds', () => {
  it('uses one 54-card deck with plain codes', () => {
    expect(ALL.length).toBe(54);
    expect(ALL).toContain('Ah');
    expect(ALL).toContain('Xr');
    expect(ALL).toContain('Xb');
  });

  it('validates sets and runs, one joker max, ace low or high but no wrap', () => {
    expect(bestMeld(['7h', '7c', '7d'], R)?.kind).toBe('set');
    expect(bestMeld(['7h', '7c', '7d', '7s'], R)?.kind).toBe('set');
    expect(bestMeld(['7h', '7c', 'Xr'], R)?.kind).toBe('set');
    expect(bestMeld(['7h', '7c'], R)).toBeNull();
    expect(bestMeld(['Ah', '2h', '3h'], R)?.kind).toBe('run');
    expect(bestMeld(['Qh', 'Kh', 'Ah'], R)?.kind).toBe('run');
    expect(bestMeld(['Kh', 'Ah', '2h'], R)).toBeNull();
    expect(bestMeld(['5h', 'Xr', '7h'], R)?.kind).toBe('run');
    expect(bestMeld(['5h', 'Xr', 'Xb', '8h'], R)).toBeNull();
    expect(bestMeld(['Xr', 'Xb', '8h'], R)).toBeNull();
    expect(bestMeld(['5h', '6h', '7c'], R)).toBeNull();
    expect(bestMeld(['5h', '6h', '8h'], R)).toBeNull();
  });

  it('lay-off keeps table cards in place; joker swap returns the joker', () => {
    const run = bestMeld(['5h', 'Xr', '7h'], R)!;
    expect(attachTo(run, ['8h'], R)?.cards).toEqual(['5h', 'Xr', '7h', '8h']);
    expect(attachTo(run, ['4h'], R)?.cards[0]).toBe('4h');
    expect(attachTo(run, ['6h'], R)).toBeNull();
    expect(attachTo(run, ['Xb'], R)).toBeNull();
    const sw = swapWild(run, '6h', R)!;
    expect(sw.freed).toBe('Xr');
    expect(sw.meld.cards).toEqual(['5h', '6h', '7h']);
    expect(swapWild(run, '6c', R)).toBeNull();
    const set = bestMeld(['9h', '9c', 'Xr'], R)!;
    expect(swapWild(set, '9d', R)?.freed).toBe('Xr');
    expect(attachTo(set, ['9s'], R)?.cards.length).toBe(4);
    const top = bestMeld(['Qs', 'Ks', 'As'], R)!;
    expect(attachTo(top, ['2s'], R)).toBeNull();
    expect(attachTo(top, ['Js'], R)).not.toBeNull();
  });

  it('penalties and hand sizes', () => {
    expect(penalty('Ah')).toBe(11);
    expect(penalty('Kh')).toBe(10);
    expect(penalty('Th')).toBe(10);
    expect(penalty('7h')).toBe(7);
    expect(penalty('Xb')).toBe(25);
    expect([2, 3, 4, 5, 6].map(handSize)).toEqual([10, 7, 7, 6, 6]);
    for (const n of [2, 3, 4, 5, 6]) {
      const s = fresh(n);
      expect(s.hands.every((h) => h.length === handSize(n))).toBe(true);
      expect(s.discard.length).toBe(1);
      conserve(s);
    }
  });
});

describe('ramino engine', () => {
  it('rejects illegal actions', () => {
    const s = fresh(2, 3);
    expect(() => ramino.apply(s, 1, { t: 'draw' })).toThrow();
    expect(() => ramino.apply(s, 0, { t: 'discard', card: s.hands[0][0] })).toThrow();
    expect(() => ramino.apply(s, 0, { t: 'meld', cards: s.hands[0].slice(0, 3) })).toThrow();
    const d = ramino.apply(s, 0, { t: 'draw' });
    expect(() => ramino.apply(d, 0, { t: 'draw' })).toThrow();
    expect(() => ramino.apply(d, 0, { t: 'take' })).toThrow();
    expect(() => ramino.apply(d, 0, { t: 'discard', card: d.hands[1][0] })).toThrow();
    expect(() => ramino.apply(d, 0, { t: 'meld', cards: ['Ah', 'Ah', 'Ah'] })).toThrow();
    expect(() => ramino.apply(d, 0, { t: 'attach', meld: 99, cards: [d.hands[0][0]] })).toThrow();
    expect(() => ramino.apply(d, 0, { t: 'bogus' } as never)).toThrow();
  });

  it('take the discard, meld, lay off, swap a joker; the taken card cannot be thrown back', () => {
    const s = fresh(2, 1);
    s.hands[0] = ['7c', '7d', '4h', '5h', 'Kc', '2s'];
    s.hands[1] = ['6h', '8h', 'Qd', 'Jd', '3c'];
    s.discard = ['7s'];
    let t = ramino.apply(s, 0, { t: 'take' });
    expect(t.took).toBe('7s');
    expect(() => ramino.apply(t, 0, { t: 'discard', card: '7s' })).toThrow();
    expect(() => ramino.apply(t, 0, { t: 'meld', cards: ['4h', '5h', 'Kc'] })).toThrow();
    t = ramino.apply(t, 0, { t: 'meld', cards: ['7c', '7d', '7s'] });
    expect(t.melds.length).toBe(1);
    expect(t.hands[0]).toEqual(['4h', '5h', 'Kc', '2s']);
    t = ramino.apply(t, 0, { t: 'discard', card: '2s' });
    expect(t.turn).toBe(1);
    expect(t.laid).toEqual([true, false]);
    // player 1 makes a run with a joker; player 0 swaps it out
    t.hands[1].push('Xr');
    t = ramino.apply(t, 1, { t: 'draw' });
    t = ramino.apply(t, 1, { t: 'meld', cards: ['6h', 'Xr', '8h'] });
    const runId = t.melds[1].id;
    t = ramino.apply(t, 1, { t: 'discard', card: '3c' });
    t = ramino.apply(t, 0, { t: 'draw' });
    const drew = t.hands[0][t.hands[0].length - 1];
    t.hands[0] = ['4h', '5h', 'Kc', '7h', drew];
    expect(() => ramino.apply(t, 0, { t: 'swap', meld: runId, card: '4h' })).toThrow();
    t = ramino.apply(t, 0, { t: 'swap', meld: runId, card: '7h' });
    expect(t.melds[1].cards).toEqual(['6h', '7h', '8h']);
    expect(t.hands[0]).toContain('Xr');
    // lay off 4h 5h at the bottom of the run
    t = ramino.apply(t, 0, { t: 'attach', meld: runId, cards: ['4h', '5h'] });
    expect(t.melds[1].cards).toEqual(['4h', '5h', '6h', '7h', '8h']);
    expect(() => ramino.apply(t, 0, { t: 'attach', meld: runId, cards: ['Kc'] })).toThrow();
  });

  it('going out by laying the last card ends the hand without a discard', () => {
    const s = fresh(3, 9);
    s.laid = [true, false, false];
    s.melds = [{ ...bestMeld(['9h', '9c', '9d'], R)!, id: 1, owner: 1 }];
    s.hands[0] = ['9s'];
    s.hands[1] = ['Ah', 'Kd', 'Xr'];
    s.hands[2] = ['2c', '3d'];
    s.step = 'play';
    const t = ramino.apply(s, 0, { t: 'attach', meld: 1, cards: ['9s'] });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.winner).toBe(0);
    expect(t.last!.rummy).toBe(false);
    expect(t.last!.penalties).toEqual([0, 46, 5]);
    expect(ramino.toAct(t)).toEqual([]);
    expect(ramino.pending(t)).not.toBeNull();
    const u = ramino.step(t);
    expect(u.phase).toBe('play');
    expect(u.totals).toEqual([0, 46, 5]);
    expect(u.last!.hands).toBeNull();
    expect(u.hands.every((h) => h.length === 7)).toBe(true);
    expect(u.dealer).toBe(0);
    expect(u.turn).toBe(1);
  });

  it('rummy: going out in one go doubles the penalties', () => {
    const s = fresh(2, 5);
    s.hands[0] = ['3h', '4h', '5h', '9c', '9d', '9s', 'Js', 'Qs', 'Ks', '2d'];
    s.hands[1] = ['Ah', 'Kd'];
    s.step = 'play';
    let t = ramino.apply(s, 0, { t: 'meld', cards: ['3h', '4h', '5h'] });
    t = ramino.apply(t, 0, { t: 'meld', cards: ['9c', '9d', '9s'] });
    t = ramino.apply(t, 0, { t: 'meld', cards: ['Js', 'Qs', 'Ks'] });
    t = ramino.apply(t, 0, { t: 'discard', card: '2d' });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.rummy).toBe(true);
    expect(t.last!.penalties).toEqual([0, 42]);
    // same, but after laying in an earlier turn: no bonus
    const s2 = fresh(2, 5);
    s2.laid = [true, false];
    s2.hands[0] = ['2d'];
    s2.hands[1] = ['Ah', 'Kd'];
    s2.step = 'play';
    const t2 = ramino.apply(s2, 0, { t: 'discard', card: '2d' });
    expect(t2.last!.rummy).toBe(false);
    expect(t2.last!.penalties).toEqual([0, 21]);
  });

  it('may discard the taken card when it is the last one', () => {
    const s = fresh(2, 6);
    s.hands[0] = ['4c', '5c', '6c'];
    s.discard = ['Kh'];
    let t = ramino.apply(s, 0, { t: 'take' });
    t = ramino.apply(t, 0, { t: 'meld', cards: ['4c', '5c', '6c'] });
    t = ramino.apply(t, 0, { t: 'discard', card: 'Kh' });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.winner).toBe(0);
  });

  it('stock exhausted: discard pile is reshuffled except its top', () => {
    const s = fresh(2, 4);
    const moved = s.stock.splice(0);
    s.discard = [...moved, ...s.discard];
    const top = s.discard[s.discard.length - 1];
    const t = ramino.apply(s, 0, { t: 'draw' });
    expect(t.discard).toEqual([top]);
    expect(t.stock.length).toBe(moved.length - 1);
    expect(t.reshuffles).toBe(1);
    conserve(t);
  });

  it('stock and pile both empty: the hand ends with no winner', () => {
    const s = fresh(2, 4);
    const moved = s.stock.splice(0);
    s.hands[1].push(...moved);
    const t = ramino.apply(s, 0, { t: 'draw' });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.winner).toBeNull();
    expect(t.last!.penalties.every((p) => p > 0)).toBe(true);
  });

  it('eliminated players are skipped and dealt out; last one standing wins', () => {
    const s = ramino.setup({ players: players(3), seed: 2, options: {} });
    s.totals = [0, 90, 95];
    s.laid = [true, false, false];
    s.hands[0] = ['4c'];
    s.hands[1] = ['Kd', 'Qd'];
    s.hands[2] = ['2d'];
    s.step = 'play';
    let t = ramino.apply(s, 0, { t: 'discard', card: '4c' });
    expect(t.out).toEqual([false, true, false]);
    expect(t.last!.eliminated).toEqual([1]);
    t = ramino.step(t);
    expect(t.hands[1].length).toBe(0);
    expect(t.hands[0].length).toBe(10); // two players left
    expect(ramino.result(t)).toBeNull();
    expect(t.turn).not.toBe(1);
    // finish: seat 2 crosses the limit
    t.totals = [0, 110, 99];
    t.turn = 0; t.step = 'play'; t.laid = [true, false, false];
    t.hands[0] = ['5c'];
    t = ramino.apply(t, 0, { t: 'discard', card: '5c' });
    t = ramino.step(t);
    expect(t.phase).toBe('over');
    expect(ramino.result(t)!.winners).toEqual([0]);
  });

  it('nobody is left: the lowest total stays in', () => {
    const s = ramino.setup({ players: players(2), seed: 2, options: {} });
    s.totals = [95, 99];
    s.stock = [];
    s.hands[1].push(...s.discard.splice(0, s.discard.length - 1));
    const t = ramino.apply(s, 0, { t: 'draw' }); // nothing to reshuffle: hand ends, no winner
    expect(t.last!.winner).toBeNull();
    expect(t.out.filter((o) => !o).length).toBe(1);
    expect(ramino.result(ramino.step(t))!.winners.length).toBe(1);
  });

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} players: 150 bot games finish and conserve cards`, () => {
      let hands = 0, noWinner = 0, rummies = 0;
      for (let seed = 1; seed <= 150; seed++) {
        const { result, state } = simulate(ramino, {
          players: n, seed, maxSteps: 60000,
          check: (s) => {
            conserve(s);
            if (s.phase === 'handEnd' && s.last!.hands) {
              if (s.last!.winner === null) noWinner++;
              if (s.last!.rummy) rummies++;
            }
          },
        });
        expect(result.winners.length).toBe(1);
        expect(state.out.filter((o) => !o).length).toBe(1);
        hands += state.handNo;
      }
      expect(hands).toBeGreaterThan(150 * 3);
      expect(rummies).toBeGreaterThan(0); // the doubling bonus does come up
      expect(noWinner / hands).toBeLessThan(0.05);
    });
  }

  it('views never leak other hands or the stock', () => {
    for (const n of [2, 4, 6]) {
      for (let seed = 1; seed <= 15; seed++) {
        simulate(ramino, {
          players: n, seed,
          check: (s) => {
            if (s.phase !== 'play') return;
            for (let me = -1; me < n; me++) {
              const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => c !== s.took);
              const v = ramino.view(s, me);
              assertHidden(v, [...others, ...s.stock, ...s.discard.slice(0, -1)], `seat ${me}`);
              if (me >= 0) expect(v.hand).toEqual(s.hands[me]);
            }
          },
        });
      }
    }
  });

  it('bot plays legally from its own view and beats a draw-and-discard player', () => {
    let wins = 0;
    const N = 100;
    for (let seed = 1; seed <= N; seed++) {
      let s = ramino.setup({ players: players(2), seed, options: {} });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (!ramino.result(s) && guard++ < 50000) {
        if (ramino.pending(s)) { s = ramino.step(s); continue; }
        const seat = ramino.toAct(s)[0];
        const v = ramino.view(s, seat);
        if (seat === 0) s = ramino.apply(s, seat, raminoBot(v, seat));
        else if (v.step === 'draw') s = ramino.apply(s, seat, { t: 'draw' });
        else {
          const opts = v.hand.filter((c) => c !== v.took);
          s = ramino.apply(s, seat, { t: 'discard', card: opts[Math.floor(rnd() * opts.length)] });
        }
      }
      if (ramino.result(s)?.winners.includes(0)) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.9);
  });
});
