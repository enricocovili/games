import { describe, expect, it } from 'vitest';
import { signals, SignalsState, allowedCards, convoyPlan, signalDeck, toleranceFor, valOf, LANTERNS, GOAL } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: true }));
const fresh = (n = 3, seed = 11) => signals.setup({ players: players(n), seed, options: {} });
const allCards = (s: SignalsState) => [...s.deck, ...s.discard, ...s.hands.flat(), ...s.picks.filter((p): p is string => !!p)];

/** Plays a whole game with a mix of strategies; returns the final state. */
function play(n: number, seed: number, random: boolean) {
  let s = fresh(n, seed);
  const rand = makeRand(seed * 31);
  while (!signals.result(s)) {
    if (signals.pending(s)) { s = signals.step(s); continue; }
    for (const seat of signals.toAct(s)) {
      const v = signals.view(s, seat);
      let a;
      if (!random) a = signals.bot(v, seat, rand);
      else if (v.phase === 'lantern') a = { lantern: LANTERNS[Math.floor(rand() * 3)] };
      else a = { card: v.allowed[Math.floor(rand() * v.allowed.length)] };
      s = signals.apply(s, seat, a);
    }
  }
  return s;
}

describe('signals', () => {
  it('deck, hands, first voyage', () => {
    expect(new Set(signalDeck()).size).toBe(60);
    const s = fresh(4);
    expect(s.hands.every((h) => h.length === 5)).toBe(true);
    expect(s.voyage).toBe(1);
    expect(s.tolerance).toBe(toleranceFor(1, 4));
    expect(signals.toAct(s)).toEqual([0, 1, 2, 3]);
  });

  it('tolerance shrinks after voyages 3 and 6', () => {
    expect([1, 3, 4, 6, 7, 10].map((v) => toleranceFor(v, 2))).toEqual([3, 3, 2, 2, 1, 1]);
    for (const n of [3, 4, 5]) expect(toleranceFor(1, n)).toBeGreaterThan(toleranceFor(7, n));
  });

  it('target is always within reach of the hands', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const s = fresh(3, seed);
      const best = s.hands.reduce((a, h) => a + Math.max(...h.map(valOf)), 0);
      const worst = s.hands.reduce((a, h) => a + Math.min(...h.map(valOf)), 0);
      expect(s.target).toBeGreaterThanOrEqual(worst - 1);
      expect(s.target).toBeLessThanOrEqual(best + 1);
    }
  });

  it('honest lantern: must play inside the band when holding such a card', () => {
    expect(allowedCards(['n2.1', 'n7.1', 'n12.1'], 'amber')).toEqual(['n7.1']);
    expect(allowedCards(['n2.1', 'n3.1'], 'green')).toEqual(['n2.1', 'n3.1']);
    let s = fresh(2);
    s.hands[0] = ['n2.1', 'n7.1', 'n12.1', 'n13.1', 'n14.1'];
    s = signals.apply(s, 0, { lantern: 'amber' });
    s = signals.apply(s, 1, { lantern: 'red' });
    expect(s.phase).toBe('card');
    expect(() => signals.apply(s, 0, { card: 'n12.1' })).toThrow(/honest/);
    const t = signals.apply(s, 0, { card: 'n7.1' });
    expect(t.picks[0]).toBe('n7.1');
    expect(signals.toAct(t)).toEqual([1]);
  });

  it('reveal: success within tolerance, damage outside, then refill', () => {
    let s = fresh(2);
    s.hands = [['n5.1', 'n9.1', 'n1.1', 'n2.1', 'n3.1'], ['n10.1', 'n15.1', 'n4.1', 'n6.1', 'n7.1']];
    s.target = 20; s.tolerance = 1;
    s = signals.apply(s, 0, { lantern: 'amber' });
    s = signals.apply(s, 1, { lantern: 'amber' });
    const ok = signals.apply(signals.apply(s, 0, { card: 'n9.1' }), 1, { card: 'n10.1' });
    expect(ok.phase).toBe('reveal');
    expect(ok.last).toMatchObject({ sum: 19, success: true });
    expect(ok.successes).toBe(1);
    const next = signals.step(ok);
    expect(next.phase).toBe('lantern');
    expect(next.voyage).toBe(2);
    expect(next.hands.every((h) => h.length === 5)).toBe(true);
    const bad = signals.apply(signals.apply(s, 0, { card: 'n9.1' }), 1, { card: 'n6.1' });
    expect(bad.last).toMatchObject({ sum: 15, success: false });
    expect(bad.damage).toBe(1);
  });

  it('game ends on 8 successes (win) or 3 damage (loss)', () => {
    const s = fresh(2);
    s.phase = 'reveal'; s.picks = ['n1.1', 'n2.1']; s.hands[0] = s.hands[0].slice(1); s.hands[1] = s.hands[1].slice(1);
    const w = signals.step({ ...structuredClone(s), successes: GOAL });
    expect(signals.result(w)).toMatchObject({ winners: [0, 1], coopWin: true });
    const l = signals.step({ ...structuredClone(s), damage: 3 });
    expect(signals.result(l)).toMatchObject({ winners: [], coopWin: false });
  });

  it('rejects illegal actions', () => {
    let s = fresh(3);
    expect(() => signals.apply(s, 0, { card: s.hands[0][0] })).toThrow();
    expect(() => signals.apply(s, 0, { lantern: 'purple' } as never)).toThrow();
    s = signals.apply(s, 0, { lantern: 'red' });
    expect(() => signals.apply(s, 0, { lantern: 'green' })).toThrow();
    s = signals.apply(signals.apply(s, 1, { lantern: 'red' }), 2, { lantern: 'red' });
    expect(() => signals.apply(s, 0, { card: s.hands[1][0] })).toThrow();
    expect(() => signals.apply(s, 0, { lantern: 'red' })).toThrow();
    expect(() => signals.apply(s, 7, { card: s.hands[0][0] })).toThrow();
  });

  it('lanterns and cards never leak before the reveal; fog hides one teammate per player', () => {
    for (const n of [2, 3, 5]) {
      for (let seed = 1; seed <= 30; seed++) {
        let sawFog = false;
        simulate(signals, {
          players: n, seed,
          check: (s) => {
            for (let me = -1; me < n; me++) {
              const v = signals.view(s, me);
              if (s.phase === 'lantern') {
                v.lanterns.forEach((l, i) => { if (i !== me) expect(l).toBeNull(); });
              }
              if (s.phase === 'card') {
                v.lanterns.forEach((l, i) => {
                  if (i === me) return;
                  if (me >= 0 && s.fog[me] === i) { expect(l).toBe('fog'); sawFog = true; } else expect(l).toBe(s.lanterns[i]);
                });
              }
              if (s.phase === 'lantern' || s.phase === 'card') {
                const others = [...s.hands.filter((_, i) => i !== me).flat(), ...s.picks.filter((p, i) => p && i !== me) as string[]];
                // the previous voyage's cards were shown to everyone; they may be back in play after a reshuffle
                const seen = new Set(s.last?.cards ?? []);
                assertHidden(v, [...others, ...s.deck].filter((c) => !seen.has(c)), `seat ${me} (${s.phase})`);
                expect(JSON.stringify(v)).not.toContain('"fog":[');
              }
            }
            if (s.phase === 'lantern' || s.phase === 'card') {
              if (s.voyage % 3 === 0) expect(s.fog.every((f, i) => f >= 0 && f !== i)).toBe(true);
              else expect(s.fog.every((f) => f === -1)).toBe(true);
            }
          },
        });
        if (n > 1 && seed === 30) expect(sawFog).toBe(true);
      }
    }
  });

  for (const n of [2, 3, 4, 5]) {
    it(`${n} lanterns: 400 bot games finish and conserve the 60 cards`, () => {
      let wins = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const { result } = simulate(signals, {
          players: n, seed,
          check: (s) => {
            const all = allCards(s);
            expect(all.length).toBe(60);
            expect(new Set(all).size).toBe(60);
            expect(s.successes + s.damage).toBeLessThanOrEqual(GOAL + 2);
          },
        });
        expect(result.winners.length === 0 || result.winners.length === n).toBe(true);
        if (result.coopWin) wins++;
      }
      expect(wins / 400).toBeGreaterThan(0.35);
      expect(wins / 400).toBeLessThan(0.65);
    });
  }

  it('the shared plan splits the target inside the announced bands', () => {
    const p = convoyPlan(30, ['red', 'amber', 'green']);
    expect(p.reduce((a, b) => a + b, 0)).toBeCloseTo(30);
    expect(p[0]).toBeLessThanOrEqual(5);
    expect(p[2]).toBeGreaterThanOrEqual(11);
  });

  it('bots clearly beat a random convoy', () => {
    let bots = 0, rnd = 0;
    for (let seed = 1; seed <= 150; seed++) {
      if (play(3, seed, false).successes >= GOAL) bots++;
      if (play(3, seed, true).successes >= GOAL) rnd++;
    }
    expect(bots).toBeGreaterThan(rnd * 3 + 20);
  });
});
