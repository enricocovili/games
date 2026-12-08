import { describe, expect, it } from 'vitest';
import { colormatch, CmState, CmAction, Card, makeDeck, matches, legalPlays, points, botMove, HAND } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const fresh = (n = 2, seed = 1) => colormatch.setup({ players: P(n), seed, options: {} });
const num = (id: string, c: number, n: number): Card => ({ id, c, k: 'num', n });
const act = (id: string, c: number, k: Card['k']): Card => ({ id, c, k });
const wild = (id: string, k: 'wild' | 'w4' = 'wild'): Card => ({ id, c: -1, k });
/** A hand-built state: seat 0 to play on a teal 5. */
const base = (over: Partial<CmState> = {}, n = 2): CmState => ({
  ...fresh(n), turn: 0, dir: 1, color: 1, discard: [num('top', 1, 5)],
  deck: Array.from({ length: 20 }, (_, i) => num(`d${i}`, 2, (i % 9) + 1)), ...over,
});
const allIds = (s: CmState) => [...s.deck, ...s.discard, ...s.hands.flat()].map((c) => c.id).sort();

describe('colormatch', () => {
  it('deck: 108 cards, 25 per colour, 4 wild, 4 wild +4', () => {
    const d = makeDeck();
    expect(d).toHaveLength(108);
    expect(new Set(d.map((c) => c.id)).size).toBe(108);
    for (let c = 0; c < 4; c++) {
      const cs = d.filter((x) => x.c === c);
      expect(cs).toHaveLength(25);
      expect(cs.filter((x) => x.k === 'num' && x.n === 0)).toHaveLength(1);
      for (let n = 1; n <= 9; n++) expect(cs.filter((x) => x.k === 'num' && x.n === n)).toHaveLength(2);
      for (const k of ['skip', 'rev', 'd2']) expect(cs.filter((x) => x.k === k)).toHaveLength(2);
    }
    expect(d.filter((x) => x.k === 'wild')).toHaveLength(4);
    expect(d.filter((x) => x.k === 'w4')).toHaveLength(4);
    expect(d.reduce((a, c) => a + points(c), 0)).toBe(4 * (90 + 120) + 8 * 50);
  });

  it('setup: 7 cards each, a number card turned up, valid start seat', () => {
    for (const n of [2, 3, 5, 8]) {
      for (let seed = 1; seed < 30; seed++) {
        const s = fresh(n, seed);
        expect(s.hands.every((h) => h.length === HAND)).toBe(true);
        expect(s.deck).toHaveLength(108 - 7 * n - 1);
        expect(s.discard).toHaveLength(1);
        expect(s.discard[0].k).toBe('num');
        expect(s.color).toBe(s.discard[0].c);
        expect(s.turn).toBeGreaterThanOrEqual(0);
        expect(s.turn).toBeLessThan(n);
      }
    }
    expect(() => fresh(1)).toThrow();
    expect(() => fresh(9)).toThrow();
  });

  it('matching: colour, number, symbol, wilds; wild +4 only without the colour', () => {
    const top = num('t', 1, 5);
    expect(matches(num('a', 1, 2), top, 1)).toBe(true);
    expect(matches(num('a', 3, 5), top, 1)).toBe(true);
    expect(matches(num('a', 3, 4), top, 1)).toBe(false);
    expect(matches(act('a', 3, 'skip'), act('t', 1, 'skip'), 1)).toBe(true);
    expect(matches(act('a', 3, 'skip'), act('t', 1, 'rev'), 1)).toBe(false);
    expect(matches(wild('w'), top, 1)).toBe(true);
    // after a wild, only the chosen colour (or another wild) fits
    expect(matches(num('a', 2, 5), wild('t'), 3)).toBe(false);
    expect(matches(num('a', 3, 5), wild('t'), 3)).toBe(true);
    expect(legalPlays([num('a', 1, 2), wild('b', 'w4'), num('c', 3, 5)], top, 1)).toEqual(['a', 'c']);
    expect(legalPlays([num('a', 2, 2), wild('b', 'w4'), num('c', 3, 5)], top, 1)).toEqual(['b', 'c']);
  });

  it('playing a number card: discards, passes the turn, keeps the input untouched', () => {
    const s = base({ hands: [[num('a', 1, 2), num('b', 3, 3), num('c', 0, 9)], [num('e', 0, 1)]] });
    const t = colormatch.apply(s, 0, { type: 'play', card: 'a' });
    expect(t.hands[0].map((c) => c.id)).toEqual(['b', 'c']);
    expect(t.discard.map((c) => c.id)).toEqual(['top', 'a']);
    expect(t.turn).toBe(1);
    expect(t.color).toBe(1);
    expect(s.hands[0]).toHaveLength(3);
    expect(() => colormatch.apply(s, 0, { type: 'play', card: 'b' })).toThrow(/match/);
    expect(() => colormatch.apply(s, 1, { type: 'play', card: 'e' })).toThrow(/turn/);
    expect(() => colormatch.apply(s, 0, { type: 'play', card: 'e' })).toThrow(/hand/);
    expect(() => colormatch.apply(s, 0, { type: 'nope' } as unknown as CmAction)).toThrow();
    expect(() => colormatch.apply(s, 0, { type: 'pass' })).toThrow();
  });

  it('wilds need a colour; the chosen colour is in force', () => {
    const s = base({ hands: [[wild('w'), wild('f', 'w4'), num('c', 0, 9)], [num('e', 0, 1), num('g', 0, 2)]] });
    expect(() => colormatch.apply(s, 0, { type: 'play', card: 'w' })).toThrow(/colour/);
    expect(() => colormatch.apply(s, 0, { type: 'play', card: 'w', color: 4 })).toThrow(/colour/);
    const t = colormatch.apply(s, 0, { type: 'play', card: 'w', color: 3 });
    expect(t.color).toBe(3);
    expect(t.turn).toBe(1);
    // wild +4: next player draws four and is skipped
    const u = colormatch.apply(s, 0, { type: 'play', card: 'f', color: 0 });
    expect(u.hands[1]).toHaveLength(6);
    expect(u.turn).toBe(0);
    expect(u.last).toMatchObject({ type: 'play', penalty: { seat: 1, n: 4 }, skipped: 1, color: 0 });
    // with a teal card in hand the wild +4 is not allowed
    const v = base({ hands: [[wild('f', 'w4'), num('c', 1, 9)], [num('e', 0, 1)]] });
    expect(() => colormatch.apply(v, 0, { type: 'play', card: 'f', color: 0 })).toThrow(/without/);
  });

  it('skip, reverse and +2 with three players; reverse is a skip with two', () => {
    const hands = [[act('s', 1, 'skip'), act('r', 1, 'rev'), act('d', 1, 'd2'), num('x', 0, 1)], [num('e', 0, 1)], [num('g', 0, 2)]];
    const s = base({ hands }, 3);
    const sk = colormatch.apply(s, 0, { type: 'play', card: 's' });
    expect(sk.turn).toBe(2);
    expect(sk.last).toMatchObject({ skipped: 1 });
    const rv = colormatch.apply(s, 0, { type: 'play', card: 'r' });
    expect(rv.dir).toBe(-1);
    expect(rv.turn).toBe(2);
    expect(rv.last).toMatchObject({ reversed: true });
    const d2 = colormatch.apply(s, 0, { type: 'play', card: 'd' });
    expect(d2.turn).toBe(2);
    expect(d2.hands[1]).toHaveLength(3);
    expect(d2.last).toMatchObject({ penalty: { seat: 1, n: 2 }, skipped: 1 });
    // backwards: seat 2 plays a +2 on seat 1
    const back = colormatch.apply(base({ hands: [[num('x', 0, 1)], [num('e', 0, 1)], [act('d', 1, 'd2'), num('y', 0, 3)]], turn: 2, dir: -1 }, 3), 2, { type: 'play', card: 'd' });
    expect(back.hands[1]).toHaveLength(3);
    expect(back.turn).toBe(0);
    const two = colormatch.apply(base({ hands: [[act('r', 1, 'rev'), num('x', 0, 1)], [num('e', 0, 1)]] }), 0, { type: 'play', card: 'r' });
    expect(two.turn).toBe(0);
    expect(two.dir).toBe(1);
    expect(two.last).toMatchObject({ skipped: 1 });
  });

  it('drawing: a playable card may be played or kept, otherwise the turn passes', () => {
    const s = base({ hands: [[num('x', 0, 1)], [num('e', 0, 1)]], deck: [num('k', 1, 7), num('z', 2, 2)] });
    const t = colormatch.apply(s, 0, { type: 'draw' });
    expect(t.phase).toBe('drawn');
    expect(t.drawn).toBe('k');
    expect(t.turn).toBe(0);
    expect(colormatch.view(t, 0).playable).toEqual(['k']);
    expect(colormatch.view(t, 1).drawn).toBeNull();
    expect(() => colormatch.apply(t, 0, { type: 'draw' })).toThrow();
    expect(() => colormatch.apply(t, 0, { type: 'play', card: 'x' })).toThrow(/drawn/);
    const p = colormatch.apply(t, 0, { type: 'play', card: 'k', call: true });
    expect(p.turn).toBe(1);
    expect(p.phase).toBe('play');
    const k = colormatch.apply(t, 0, { type: 'pass' });
    expect(k.turn).toBe(1);
    expect(k.hands[0]).toHaveLength(2);
    expect(k.last).toEqual({ type: 'pass', seat: 0 });
    // unplayable draw: straight to the next player
    const u = colormatch.apply(base({ hands: [[num('x', 0, 1)], [num('e', 0, 1)]], deck: [num('z', 2, 2)] }), 0, { type: 'draw' });
    expect(u.turn).toBe(1);
    expect(u.phase).toBe('play');
    expect(u.last).toEqual({ type: 'draw', seat: 0, n: 1, kept: false });
  });

  it('last card: call it, or draw two', () => {
    const s = base({ hands: [[num('a', 1, 2), num('b', 0, 3)], [num('e', 0, 1), num('g', 0, 2)]] });
    const ok = colormatch.apply(s, 0, { type: 'play', card: 'a', call: true });
    expect(ok.hands[0]).toHaveLength(1);
    expect(ok.called[0]).toBe(true);
    expect(ok.last).toMatchObject({ called: true });
    const bad = colormatch.apply(s, 0, { type: 'play', card: 'a' });
    expect(bad.hands[0]).toHaveLength(3);
    expect(bad.called[0]).toBe(false);
    expect(bad.last).toMatchObject({ caught: 2 });
    // the call is cleared once the hand grows again
    const again = colormatch.apply({ ...ok, turn: 0, discard: [num('t2', 3, 8)], color: 3 }, 0, { type: 'draw' });
    expect(again.called[0]).toBe(false);
  });

  it('going out ends the game; the others’ cards count as points', () => {
    const s = base({ hands: [[act('d', 1, 'd2')], [num('e', 0, 7), wild('w'), act('s', 2, 'skip')]] });
    let t = colormatch.apply(s, 0, { type: 'play', card: 'd' });
    expect(t.phase).toBe('finish');
    expect(t.hands[1]).toHaveLength(3); // no draw once the game is over
    expect(colormatch.toAct(t)).toEqual([]);
    expect(colormatch.result(t)).toBeNull();
    expect(colormatch.pending(t)).toBeTruthy();
    t = colormatch.step(t);
    expect(colormatch.result(t)).toEqual({ winners: [0], scores: [0, 77], detail: { points: 77 } });
    expect(colormatch.view(t, 0).reveal![1].map((c) => c.id)).toEqual(['e', 'w', 's']);
    expect(() => colormatch.apply(t, 1, { type: 'draw' })).toThrow();
  });

  it('empty deck: the discards are shuffled back, the top card stays', () => {
    const s = base({ hands: [[num('x', 0, 1)], [num('e', 0, 1)]], deck: [], discard: [num('a', 2, 2), num('b', 2, 3), num('top', 1, 5)] });
    const t = colormatch.apply(s, 0, { type: 'draw' });
    expect(t.reshuffles).toBe(1);
    expect(t.discard.map((c) => c.id)).toEqual(['top']);
    expect(t.hands[0]).toHaveLength(2);
    expect(t.deck).toHaveLength(1);
  });

  it('a blocked table ends: lowest hand in points wins', () => {
    let s = base({ hands: [[num('x', 0, 9), num('y', 0, 8)], [num('e', 0, 1)]], deck: [], discard: [num('top', 1, 5)] });
    s = colormatch.apply(s, 0, { type: 'draw' });
    expect(s.turn).toBe(1);
    s = colormatch.apply(s, 1, { type: 'draw' });
    expect(s.phase).toBe('finish');
    expect(colormatch.result(colormatch.step(s))!.winners).toEqual([1]);
  });

  it('view: own hand only, nothing hidden leaks, hands revealed at the end', () => {
    for (const n of [2, 4, 8]) {
      const s = fresh(n, 50 + n);
      for (let seat = -1; seat < n; seat++) {
        const v = colormatch.view(s, seat);
        const json = JSON.stringify(v);
        expect(json).not.toMatch(/"rng"|"deck"|"hands"/);
        const hidden = [...s.deck, ...s.hands.filter((_, i) => i !== seat).flat()].map((c) => c.id);
        assertHidden(v, hidden, `seat ${seat}`);
        expect(v.hand).toEqual(seat >= 0 ? s.hands[seat] : []);
        expect(v.handCounts).toEqual(s.hands.map(() => HAND));
        expect(v.reveal).toBeNull();
        if (seat !== s.turn) expect(v.playable).toEqual([]);
      }
    }
  });

  it('bot: plays a legal card, draws when stuck, piles on a player about to go out', () => {
    const v0 = colormatch.view(base({ hands: [[num('a', 1, 2), act('d', 1, 'd2'), num('b', 0, 3), num('c', 0, 4)], [num('e', 0, 1)]] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v0, makeRand(i))).toMatchObject({ card: 'd' });
    const v1 = colormatch.view(base({ hands: [[num('b', 0, 3)], [num('e', 0, 1)]] }), 0);
    expect(botMove(v1, makeRand(1))).toEqual({ type: 'draw' });
    // keeps the wild when a plain card fits
    const v2 = colormatch.view(base({ hands: [[wild('w'), num('a', 1, 2), num('b', 0, 3)], [num('e', 0, 1), num('f', 0, 1), num('g', 0, 1), num('h', 0, 1), num('i', 0, 1), num('j', 0, 1)]] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v2, makeRand(i))).toMatchObject({ card: 'a' });
    // a wild picks the colour it holds most of
    const v3 = colormatch.view(base({ hands: [[wild('w'), num('a', 3, 2), num('b', 3, 3), num('c', 0, 3)], [num('e', 0, 1)]] }), 0);
    expect(botMove(v3, makeRand(3))).toMatchObject({ card: 'w', color: 3 });
  });

  for (const n of [2, 3, 4, 6, 8]) {
    const N = n === 2 ? 800 : 300;
    it(`${n} players: ${N} seeded bot games finish and conserve cards`, () => {
      const ids = makeDeck().map((c) => c.id).sort().join();
      let total = 0, reshuffled = 0;
      for (let seed = 1; seed <= N; seed++) {
        const { result, state, steps } = simulate(colormatch, {
          players: n, seed, maxSteps: 5000,
          check: (s) => {
            if (allIds(s).join() !== ids) throw new Error(`seed ${seed}: cards not conserved`);
            const top = s.discard[s.discard.length - 1];
            if (top.k !== 'num' && top.k !== 'wild' && top.k !== 'w4' && top.c !== s.color) throw new Error(`seed ${seed}: colour out of step`);
            if (s.phase === 'play' && s.hands.some((h, i) => h.length === 0 && i !== s.winner)) throw new Error(`seed ${seed}: empty hand in play`);
          },
        });
        expect(result.winners).toHaveLength(1);
        if (state.hands[result.winners[0]].length) expect(state.stuck).toBeGreaterThanOrEqual(n);
        total += steps;
        if (state.reshuffles) reshuffled++;
      }
      console.log(`colormatch ${n}p: avg ${(total / N).toFixed(1)} steps, ${reshuffled}/${N} games reshuffled`);
    });
  }

  it('bot beats random play most of the time', () => {
    let wins = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      let s = colormatch.setup({ players: P(2), seed, options: {} });
      const rnd = makeRand(seed * 7919);
      while (!colormatch.result(s)) {
        if (colormatch.pending(s)) { s = colormatch.step(s); continue; }
        const seat = colormatch.toAct(s)[0];
        const v = colormatch.view(s, seat);
        let a: CmAction;
        if (seat === 0) a = colormatch.bot(v, seat, rnd);
        else if (v.phase === 'drawn') a = rnd() < 0.5 ? { type: 'pass' } : { type: 'play', card: v.drawn!, color: Math.floor(rnd() * 4), call: true };
        else {
          const ok = v.hand.filter((c) => v.playable.includes(c.id));
          const c = ok[Math.floor(rnd() * ok.length)];
          a = c ? { type: 'play', card: c.id, color: Math.floor(rnd() * 4), call: true } : { type: 'draw' };
        }
        s = colormatch.apply(s, seat, a);
      }
      if (colormatch.result(s)!.winners[0] === 0) wins++;
    }
    console.log('colormatch bot vs random', wins / N);
    expect(wins / N).toBeGreaterThan(0.55);
  });
});
