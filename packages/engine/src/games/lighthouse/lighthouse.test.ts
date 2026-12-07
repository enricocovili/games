import { describe, expect, it } from 'vitest';
import { lighthouse, LighthouseState, LighthouseAction, Ship, lightDeck, docks, valOf, GOAL } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: true }));
const fresh = (n = 2, seed = 7) => lighthouse.setup({ players: players(n), seed, options: { difficulty: 'gale' } });
const allCards = (s: LighthouseState) => [...s.deck, ...s.hands.flat(), ...s.discard, ...s.ships.flatMap((x) => (x ? x.beam : []))];
const ship = (lamp: Ship['lamp'], need: number, beam: string[] = [], rocks = 0): Ship => ({ id: 'S1', lamp, need, beam, rocks });

/** Moves `card` from wherever it is into seat's hand (test helper). */
function give(s: LighthouseState, seat: number, card: string) {
  s.deck = s.deck.filter((c) => c !== card);
  s.hands = s.hands.map((h) => h.filter((c) => c !== card));
  s.hands[seat].push(card);
}

function randomLegal(v: ReturnType<typeof lighthouse.view>, rand: () => number): LighthouseAction {
  const slots = v.ships.flatMap((x, i) => (x ? [i] : []));
  const c = v.hand[Math.floor(rand() * v.hand.length)];
  if (!v.hand.length) return { type: 'pass' };
  return { type: 'play', card: c, ship: slots[Math.floor(rand() * slots.length)] };
}

describe('lighthouse', () => {
  it('has 72 light cards, 12 ships, a full table at the start', () => {
    expect(new Set(lightDeck()).size).toBe(72);
    const s = fresh(2);
    expect(s.hands.every((h) => h.length === 5)).toBe(true);
    expect(fresh(4).hands.every((h) => h.length === 4)).toBe(true);
    expect(s.ships.filter(Boolean).length).toBe(3);
    expect(s.shipDeck.length).toBe(9);
  });

  it('docks only with enough light AND the ship colour in the beam', () => {
    expect(docks(ship('b', 9, ['r6.1', 'y4.1']))).toBe(false);
    expect(docks(ship('b', 9, ['r6.1', 'b2.1']))).toBe(false);
    expect(docks(ship('b', 9, ['r6.1', 'b3.1']))).toBe(true);
  });

  it('playing the last light docks the ship, discards the beam and reveals the next', () => {
    const s = fresh(2);
    s.ships[0] = ship('b', 9, ['r6.1']);
    give(s, 0, 'b3.2');
    const next = s.shipDeck[0].id;
    const t = lighthouse.apply(s, 0, { type: 'play', card: 'b3.2', ship: 0 });
    expect(t.docked).toEqual(['S1']);
    expect(t.discard).toEqual(expect.arrayContaining(['r6.1', 'b3.2']));
    expect(t.ships[0]!.id).toBe(next);
    expect(t.hands[0].length).toBe(5); // refilled
    expect(t.turn).toBe(1);
  });

  it('give and trade', () => {
    const s = fresh(2);
    const c = s.hands[0][0];
    const g = lighthouse.apply(s, 0, { type: 'give', card: c, to: 1 });
    expect(g.hands[1]).toContain(c);
    expect(g.hands[1].length).toBe(6);
    expect(g.hands[0].length).toBe(5);
    const [a, b] = s.hands[0];
    const tr = lighthouse.apply(s, 0, { type: 'trade', cards: [a, b] });
    expect(tr.discard).toEqual([a, b]);
    expect(tr.deck.length).toBe(s.deck.length - 2); // one for the trade, one for the refill
  });

  it('storm: wind wrecks a ship at the end of its track, gust blows out the highest light', () => {
    const s = fresh(2);
    s.ships = [ship('r', 14, ['w5.1', 'r2.1'], 2), { ...ship('y', 9, ['y6.1', 'w1.1'], 0), id: 'S7' }, null];
    s.phase = 'storm'; s.flips = 1; s.lastStorm = [];
    s.storm = [...s.storm.filter((c) => !c.startsWith('W.')), 'W.1'];
    let t = lighthouse.step(s);
    expect(t.wrecked).toEqual(['S1']);
    expect(t.discard).toEqual(expect.arrayContaining(['w5.1', 'r2.1']));
    expect(t.ships[1]!.rocks).toBe(1);
    expect(t.phase).toBe('play');
    const g = structuredClone(s);
    g.storm = [...g.storm.filter((c) => c !== 'G.1'), 'G.1'];
    t = lighthouse.step(g);
    expect(t.ships[0]!.beam).toEqual(['r2.1']);
    expect(t.ships[1]!.beam).toEqual(['w1.1']);
    const g1 = structuredClone(s);
    g1.storm = [...g1.storm.filter((c) => c !== 'G1.1'), 'G1.1'];
    t = lighthouse.step(g1);
    expect(t.ships[0]!.beam).toEqual(['w5.1', 'r2.1']);
    expect(t.ships[1]!.beam).toEqual(['w1.1']);
  });

  it('three wrecks sink the night; an empty light deck at the storm too', () => {
    const s = fresh(2);
    s.wrecked = ['S10', 'S11'];
    s.ships[0] = ship('r', 14, [], 2);
    s.phase = 'storm'; s.flips = 1; s.lastStorm = [];
    s.storm.push('W.1');
    const t = lighthouse.step(s);
    expect(t.phase).toBe('over');
    expect(lighthouse.result(t)).toEqual({ winners: [], coopWin: false, detail: { docked: 0, wrecked: 3 } });
    const d = fresh(2);
    d.discard.push(...d.deck); d.deck = [];
    d.phase = 'storm'; d.flips = 1; d.lastStorm = [];
    d.storm.push('C.1');
    expect(lighthouse.step(d).outcome).toBe('dark');
  });

  it('docking the 8th ship wins for everyone', () => {
    const s = fresh(3);
    s.docked = ['S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8'];
    s.ships[1] = ship('w', 7, ['w6.1']);
    give(s, 0, 'r1.1');
    const t = lighthouse.apply(s, 0, { type: 'play', card: 'r1.1', ship: 1 });
    expect(t.docked.length).toBe(GOAL);
    expect(lighthouse.result(t)).toMatchObject({ winners: [0, 1, 2], coopWin: true });
  });

  it('rejects illegal actions', () => {
    const s = fresh(2);
    expect(() => lighthouse.apply(s, 1, { type: 'play', card: s.hands[1][0], ship: 0 })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'play', card: s.hands[1][0], ship: 0 })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'play', card: s.hands[0][0], ship: 5 })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'give', card: s.hands[0][0], to: 0 })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'trade', cards: [s.hands[0][0], s.hands[0][0]] })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'pass' })).toThrow();
    expect(() => lighthouse.apply(s, 0, { type: 'nope' } as never)).toThrow();
  });

  for (const n of [2, 3, 4]) {
    it(`${n} keepers: 400 bot games finish and conserve the 72 light cards`, () => {
      let wins = 0;
      for (let seed = 1; seed <= 400; seed++) {
        const { result } = simulate(lighthouse, {
          players: n, seed,
          check: (s) => {
            const all = allCards(s);
            expect(all.length).toBe(72);
            expect(new Set(all).size).toBe(72);
            expect(s.docked.length + s.wrecked.length + s.shipDeck.length + s.ships.filter(Boolean).length).toBe(12);
          },
        });
        expect(result.winners.length === 0 || result.winners.length === n).toBe(true);
        if (result.coopWin) wins++;
      }
      // tuned for Gale: a decent bot crew should win about half to two thirds of the nights
      expect(wins / 400).toBeGreaterThan(0.45);
      expect(wins / 400).toBeLessThan(0.75);
    });
  }

  it('views never leak other hands, deck order, the ship or storm deck order', () => {
    for (let seed = 1; seed <= 40; seed++) {
      simulate(lighthouse, {
        players: 4, seed,
        check: (s) => {
          for (let me = -1; me < 4; me++) {
            const v = lighthouse.view(s, me);
            const known = new Set(v.events.flatMap((e) => (e.kind === 'give' && e.seat === me ? [e.card] : [])));
            const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => !known.has(c));
            assertHidden(v, [...others, ...s.deck, ...s.storm, ...s.shipDeck.map((x) => x.id)], `seat ${me}`);
          }
        },
      });
    }
  });

  it('the bot crew clearly beats a random crew', () => {
    const N = 200;
    let bots = 0, rnd = 0;
    for (let seed = 1; seed <= N; seed++) {
      for (const random of [false, true]) {
        let s = fresh(2, seed);
        const rand = makeRand(seed);
        while (!lighthouse.result(s)) {
          if (lighthouse.pending(s)) { s = lighthouse.step(s); continue; }
          const seat = lighthouse.toAct(s)[0];
          const v = lighthouse.view(s, seat);
          s = lighthouse.apply(s, seat, random ? randomLegal(v, rand) : lighthouse.bot(v, seat, rand));
        }
        if (lighthouse.result(s)!.coopWin) { if (random) rnd++; else bots++; }
      }
    }
    expect(bots / N).toBeGreaterThan(rnd / N + 0.3);
  });

  it('light values parse', () => {
    expect(valOf('b5.2')).toBe(5);
    expect(valOf('w6.3')).toBe(6);
  });
});
