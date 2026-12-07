import { describe, expect, it } from 'vitest';
import { rabbits, RabbitsState, RabbitsAction, claimsFor, tileRabbits, TILES, DICE, keptDice } from './index';
import { simulate } from '../../testing/sim';

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const base = (over: Partial<RabbitsState> = {}): RabbitsState => ({ ...rabbits.setup({ players: P(2), seed: 1, options: {} }), ...over });

describe('rabbits', () => {
  it('tile rabbits: 21–24 one, 25–28 two, 29–32 three, 33–36 four (40 in all)', () => {
    expect([21, 24, 25, 28, 29, 32, 33, 36].map(tileRabbits)).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(TILES.reduce((a, t) => a + tileRabbits(t), 0)).toBe(40);
  });

  it('claims: exact or next lower from the grill, exact top of others, rabbit required', () => {
    const grill = [21, 22, 25, 30];
    const stacks = [[23], [26, 24], [27]];
    expect(claimsFor(grill, stacks, 0, 24, true)).toEqual([{ from: 'grill', tile: 22 }, { from: 'steal', seat: 1, tile: 24 }]);
    expect(claimsFor(grill, stacks, 0, 29, true)).toEqual([{ from: 'grill', tile: 25 }]);
    expect(claimsFor(grill, stacks, 0, 23, true)).toEqual([{ from: 'grill', tile: 22 }]); // own top is not stealable
    expect(claimsFor(grill, stacks, 0, 20, true)).toEqual([]);
    expect(claimsFor(grill, stacks, 0, 30, false)).toEqual([]);
    expect(claimsFor([25], [[], [22]], 0, 22, true)).toEqual([{ from: 'steal', seat: 1, tile: 22 }]);
  });

  it('bust returns the top tile and flips the highest grill tile, unless it is the returned one', () => {
    // all six faces already kept with 2 dice left: any roll busts
    const all = [1, 2, 3, 4, 5, 6].map((f) => ({ face: f, count: 1 }));
    const t = rabbits.apply(base({ grill: [21, 30, 35], stacks: [[25, 28], []], kept: all }), 0, { type: 'roll' });
    expect(t.last).toEqual({ kind: 'bust', seat: 0, returned: 28, flipped: 35, why: 'noFace' });
    expect(t.grill).toEqual([21, 28, 30]);
    expect(t.dead).toEqual([35]);
    expect(t.stacks[0]).toEqual([25]);

    const u = rabbits.apply(base({ grill: [21, 30], stacks: [[33], []], kept: all }), 0, { type: 'roll' });
    expect(u.last).toMatchObject({ returned: 33, flipped: null });
    expect(u.grill).toEqual([21, 30, 33]);

    const w = rabbits.apply(base({ grill: [21, 30], stacks: [[], []], kept: all }), 0, { type: 'roll' });
    expect(w.last).toMatchObject({ returned: null, flipped: 30 });
  });

  it('using all dice without a claim busts; claiming moves the tile and passes the turn', () => {
    let s = base({ kept: [{ face: 1, count: 7 }], rolled: [2] });
    s = rabbits.apply(s, 0, { type: 'keep', face: 2 });
    expect(s.last).toMatchObject({ kind: 'bust', why: 'noClaim' });

    let c = base({ kept: [{ face: 6, count: 4 }, { face: 1, count: 1 }], rolled: null });
    expect(rabbits.view(c, 0).claims).toEqual([{ from: 'grill', tile: 21 }]);
    expect(() => rabbits.apply(c, 0, { type: 'claim', claim: { from: 'grill', tile: 22 } })).toThrow();
    c = rabbits.apply(c, 0, { type: 'claim', claim: { from: 'grill', tile: 21 } });
    expect(c.stacks[0]).toEqual([21]);
    expect(rabbits.pending(c)).toBeTruthy();
    c = rabbits.step(c);
    expect(c.turn).toBe(1);
    expect(c.kept).toEqual([]);
  });

  it('rejects illegal actions', () => {
    const s = base();
    expect(() => rabbits.apply(s, 1, { type: 'roll' })).toThrow();
    expect(() => rabbits.apply(s, 0, { type: 'keep', face: 3 })).toThrow();
    const r = rabbits.apply(s, 0, { type: 'roll' });
    expect(() => rabbits.apply(r, 0, { type: 'roll' })).toThrow();
    const face = r.rolled![0];
    const k = rabbits.apply(r, 0, { type: 'keep', face });
    if (k.phase === 'play' && k.kept.length < DICE) {
      const r2 = rabbits.apply(k, 0, { type: 'roll' });
      if (r2.rolled && r2.phase === 'play' && r2.rolled.includes(face)) expect(() => rabbits.apply(r2, 0, { type: 'keep', face })).toThrow();
    }
  });

  for (const n of [2, 4, 7]) {
    it(`${n} players: bot games finish and conserve tiles`, () => {
      for (let seed = 1; seed <= 25; seed++) {
        const { result, state } = simulate(rabbits, {
          players: n, seed,
          check: (s) => {
            const all = [...s.grill, ...s.dead, ...s.stacks.flat()].sort((a, b) => a - b);
            expect(all).toEqual(TILES);
            expect(keptDice(s.kept)).toBeLessThanOrEqual(DICE);
          },
        });
        expect(state.grill).toEqual([]);
        expect(result.scores!.reduce((a, b) => a + b, 0)).toBe(state.stacks.flat().reduce((a, t) => a + tileRabbits(t), 0));
      }
    });
  }

  it('bot beats a random-ish player most of the time', () => {
    let wins = 0;
    const N = 60;
    for (let seed = 1; seed <= N; seed++) {
      let s = rabbits.setup({ players: P(2), seed, options: {} });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      while (!rabbits.result(s)) {
        if (rabbits.pending(s)) { s = rabbits.step(s); continue; }
        const seat = rabbits.toAct(s)[0];
        const v = rabbits.view(s, seat);
        let a: RabbitsAction;
        if (seat === 0) a = rabbits.bot(v, seat, rnd);
        else {
          // naive: keep the face with the biggest total, stop as soon as anything can be taken
          if (v.rolled) {
            const f = v.keepable.slice().sort((x, y) => v.rolled!.filter((d) => d === y).length * Math.min(y, 5) - v.rolled!.filter((d) => d === x).length * Math.min(x, 5))[0];
            a = { type: 'keep', face: f };
          } else a = v.claims.length ? { type: 'claim', claim: v.claims[0] } : { type: 'roll' };
        }
        s = rabbits.apply(s, seat, a);
      }
      if (rabbits.result(s)!.winners.includes(0)) wins++;
    }
    console.log('rabbits bot vs naive', wins / N);
    expect(wins / N).toBeGreaterThan(0.6);
  });
});
