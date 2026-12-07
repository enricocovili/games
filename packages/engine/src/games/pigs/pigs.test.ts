import { describe, expect, it } from 'vitest';
import { pigs, PigsState, PigsAction, Card, makeDeck, landing, rankPigs, winnersOf, botMove, PIGS, FINISH, HAND, pigsPerPlayer } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const fresh = (n = 2, seed = 1) => pigs.setup({ players: P(n), seed, options: {} });
const base = (over: Partial<PigsState> = {}, n = 2): PigsState => ({ ...fresh(n), ...over });
const pc = (id: string, pig: number, n: 1 | 2): Card => ({ id, kind: 'pig', pig, n });
const jolly = (id: string): Card => ({ id, kind: 'jolly' });
const mud = (id: string): Card => ({ id, kind: 'mud' });
const allIds = (s: PigsState) => [...s.deck, ...s.discard, ...s.hands.flat()].map((c) => c.id).sort();

describe('pigs', () => {
  it('deck: 42 cards, per pig three +1 and two +2, six jolly, six mud', () => {
    const d = makeDeck();
    expect(d).toHaveLength(42);
    expect(new Set(d.map((c) => c.id)).size).toBe(42);
    PIGS.forEach((_, p) => {
      expect(d.filter((c) => c.kind === 'pig' && c.pig === p && c.n === 1)).toHaveLength(3);
      expect(d.filter((c) => c.kind === 'pig' && c.pig === p && c.n === 2)).toHaveLength(2);
    });
    expect(d.filter((c) => c.kind === 'jolly')).toHaveLength(6);
    expect(d.filter((c) => c.kind === 'mud')).toHaveLength(6);
  });

  it('setup: hands of 4, secret pigs 2 each for 2–3 players and 1 each for 4–6, all distinct', () => {
    for (const n of [2, 3, 4, 5, 6]) {
      const s = fresh(n, 7 + n);
      expect(s.hands.every((h) => h.length === HAND)).toBe(true);
      expect(s.deck).toHaveLength(42 - HAND * n);
      expect(s.secret.every((ps) => ps.length === pigsPerPlayer(n))).toBe(true);
      const all = s.secret.flat();
      expect(new Set(all).size).toBe(all.length);
      expect(s.pos).toEqual([0, 0, 0, 0, 0, 0]);
    }
    expect(pigsPerPlayer(3)).toBe(2);
    expect(pigsPerPlayer(4)).toBe(1);
    expect(() => fresh(1)).toThrow();
    expect(() => fresh(7)).toThrow();
  });

  it('hopping forward: an occupied space is hopped, a pack is crossed, start and finish hold many', () => {
    // pig 0 at 2, others at 3 and 4: +1 lands on 3 (taken) → 4 (taken) → 5
    expect(landing([2, 3, 4, 0, 0, 0], 0, 1)).toEqual({ to: 5, hops: 2 });
    // +2 from 1 to 3 which is free
    expect(landing([1, 3, 2, 0, 0, 0], 0, 2)).toEqual({ to: 4, hops: 1 });
    expect(landing([1, 5, 2, 0, 0, 0], 0, 2)).toEqual({ to: 3, hops: 0 });
    // from start onto a free space; several pigs at start do not block each other
    expect(landing([0, 0, 0, 0, 0, 0], 2, 1)).toEqual({ to: 1, hops: 0 });
    // pack 8, 9, 10: a pig on 7 moving +1 hops through to the finish
    expect(landing([7, 8, 9, 10, 0, 0], 0, 1)).toEqual({ to: FINISH, hops: 3 });
    // overshooting the line is just the finish
    expect(landing([10, 0, 0, 0, 0, 0], 0, 2)).toEqual({ to: FINISH, hops: 0 });
  });

  it('mud: back to the first free space behind, or the start', () => {
    expect(landing([5, 3, 0, 0, 0, 0], 0, -1)).toEqual({ to: 4, hops: 0 });
    expect(landing([5, 4, 3, 0, 0, 0], 0, -1)).toEqual({ to: 2, hops: 2 });
    expect(landing([3, 2, 1, 0, 0, 0], 0, -1)).toEqual({ to: 0, hops: 2 });
    expect(landing([1, 0, 0, 0, 0, 0], 0, -1)).toEqual({ to: 0, hops: 0 });
    expect(landing([0, 0, 0, 0, 0, 0], 0, -1)).toEqual({ to: 0, hops: 0 });
  });

  it('playing a card: moves the pig, discards, draws, passes the turn', () => {
    const s = base({ hands: [[pc('a', 0, 2), jolly('b'), mud('c'), pc('d', 3, 1)], [pc('e', 1, 1)]], deck: [pc('f', 5, 1)], discard: [], pos: [0, 2, 0, 0, 0, 0] });
    const t = pigs.apply(s, 0, { type: 'play', card: 'a' });
    expect(t.pos[0]).toBe(3); // 0 +2 → 2 taken → 3
    expect(t.last).toMatchObject({ seat: 0, pig: 0, from: 0, to: 3, hops: 1 });
    expect(t.hands[0].map((c) => c.id)).toEqual(['b', 'c', 'd', 'f']);
    expect(t.discard.map((c) => c.id)).toEqual(['a']);
    expect(t.turn).toBe(1);
    expect(s.pos[0]).toBe(0); // input untouched

    const j = pigs.apply(s, 0, { type: 'play', card: 'b', pig: 4 });
    expect(j.pos[4]).toBe(1);
    const m = pigs.apply(s, 0, { type: 'play', card: 'c', pig: 1 });
    expect(m.pos[1]).toBe(1);
  });

  it('rejects illegal actions', () => {
    const s = base({ hands: [[pc('a', 0, 1), jolly('b'), mud('c'), pc('d', 3, 1)], [pc('e', 1, 1)]] });
    expect(() => pigs.apply(s, 1, { type: 'play', card: 'e' })).toThrow();
    expect(() => pigs.apply(s, 0, { type: 'play', card: 'e' })).toThrow(); // not in my hand
    expect(() => pigs.apply(s, 0, { type: 'play', card: 'b' })).toThrow(); // jolly needs a target
    expect(() => pigs.apply(s, 0, { type: 'play', card: 'c', pig: 6 })).toThrow();
    expect(() => pigs.apply(s, 0, { type: 'play', card: 'a', pig: 2 })).toThrow(); // colour card moves its own pig
    expect(() => pigs.apply(s, 0, { type: 'nope' } as unknown as PigsAction)).toThrow();
    expect(pigs.apply(s, 0, { type: 'play', card: 'a', pig: 0 }).pos[0]).toBe(1);
  });

  it('an empty deck takes the shuffled discards, the played card included', () => {
    const s = base({ hands: [[pc('a', 0, 1), jolly('b'), mud('c'), pc('d', 3, 1)], [pc('e', 1, 1)]], deck: [], discard: [pc('x', 2, 1), pc('y', 2, 2)] });
    const t = pigs.apply(s, 0, { type: 'play', card: 'a' });
    expect(t.reshuffles).toBe(1);
    expect(t.hands[0]).toHaveLength(4);
    expect([...t.deck, t.hands[0][3]].map((c) => c.id).sort()).toEqual(['a', 'x', 'y']);
    expect(t.discard).toEqual([]);
    // nothing left anywhere: just play on with a smaller hand
    const u = pigs.apply(base({ hands: [[pc('a', 0, 1)], [pc('e', 1, 1)]], deck: [], discard: [] }), 0, { type: 'play', card: 'a' });
    expect(u.hands[0]).toHaveLength(1); // the played card came straight back
    expect(u.turn).toBe(1);
  });

  it('reaching the finish ends the race at once; the furthest owned pig wins', () => {
    const s = base({ pos: [10, 9, 3, 0, 0, 0], secret: [[2, 5], [0, 4]], hands: [[pc('a', 0, 1), jolly('b'), mud('c'), pc('d', 3, 1)], [pc('e', 1, 1)]] });
    let t = pigs.apply(s, 0, { type: 'play', card: 'a' });
    expect(t.phase).toBe('finish');
    expect(pigs.toAct(t)).toEqual([]);
    expect(pigs.result(t)).toBeNull();
    expect(t.hands[0]).toHaveLength(3); // no draw after the race is over
    expect(pigs.pending(t)).toBeTruthy();
    t = pigs.step(t);
    expect(t.phase).toBe('over');
    expect(pigs.result(t)).toMatchObject({ winners: [1], scores: [3, FINISH], detail: { finisher: 'pink' } });
    expect(() => pigs.apply(t, 1, { type: 'play', card: 'e' })).toThrow();

    // an unowned pig finishing: the furthest owned pig still decides
    const u = pigs.step(pigs.apply(base({ pos: [10, 9, 3, 2, 0, 0], secret: [[1, 4], [2, 3]], hands: s.hands }), 0, { type: 'play', card: 'a' }));
    expect(pigs.result(u)!.winners).toEqual([0]);
  });

  it('ranking and ties: pigs ordered by position, owners tied at the start share the win', () => {
    expect(rankPigs([3, 11, 0, 5, 0, 2])).toEqual([1, 3, 0, 5, 2, 4]);
    expect(winnersOf([11, 5, 0, 0, 0, 0], [[2], [3], [4], [5]])).toEqual([0, 1, 2, 3]);
    expect(winnersOf([11, 5, 0, 0, 0, 0], [[2, 1], [3, 4]])).toEqual([0]);
    expect(winnersOf([11, 5, 0, 0, 0, 0], [[2, 3], [4, 5]])).toEqual([0, 1]);
  });

  it('view: own hand and pigs only, everything revealed when the race is over', () => {
    for (const n of [2, 4, 6]) {
      const s = fresh(n, 99 + n);
      for (let seat = -1; seat < n; seat++) {
        const v = pigs.view(s, seat);
        const json = JSON.stringify(v);
        expect(json).not.toMatch(/"rng"|"deck"|"hands"|"secret"/);
        // other hands and the deck never appear
        const hidden = [...s.deck, ...s.hands.filter((_, i) => i !== seat).flat()].map((c) => c.id);
        assertHidden(v, hidden, `seat ${seat}`);
        expect(v.hand).toEqual(seat >= 0 ? s.hands[seat] : []);
        expect(v.mine).toEqual(seat >= 0 ? s.secret[seat] : []);
        v.secrets.forEach((x, i) => expect(x).toEqual(i === seat ? s.secret[i] : null));
        expect(v.handCounts).toEqual(s.hands.map(() => HAND));
      }
    }
    const end = pigs.step(pigs.apply(base({ pos: [10, 0, 0, 0, 0, 0], secret: [[0, 1], [2, 3]], hands: [[pc('a', 0, 1)], [pc('e', 1, 1)]] }), 0, { type: 'play', card: 'a' }));
    expect(pigs.view(end, 1).secrets).toEqual([[0, 1], [2, 3]]);
    expect(pigs.view(end, -1).secrets).toEqual([[0, 1], [2, 3]]);
  });

  it('bot: finishes with its own pig, muds a leading rival, never hands a rival the win', () => {
    const v0 = pigs.view(base({ pos: [10, 6, 0, 0, 0, 0], secret: [[0, 2], [1, 3]], hands: [[jolly('j'), pc('a', 1, 1), mud('m'), pc('b', 2, 1)], []] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v0, makeRand(i))).toEqual({ type: 'play', card: 'j', pig: 0 });

    const v1 = pigs.view(base({ pos: [10, 3, 0, 0, 0, 0], secret: [[1, 2], [0, 3]], hands: [[mud('m'), pc('a', 0, 1), pc('b', 0, 2), pc('c', 2, 1)], []] }), 0);
    for (let i = 0; i < 20; i++) {
      const a = botMove(v1, makeRand(i));
      expect(a.card).not.toBe('a');
      expect(a.card).not.toBe('b');
    }
    expect(botMove(v1, makeRand(1))).toEqual({ type: 'play', card: 'm', pig: 0 });
  });

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} players: ${n === 2 ? 1000 : 400} seeded bot games finish and conserve cards`, () => {
      let totalTurns = 0, reshuffled = 0;
      const ids = makeDeck().map((c) => c.id).sort().join();
      const N = n === 2 ? 1000 : 400;
      for (let seed = 1; seed <= N; seed++) {
        const { result, state, steps } = simulate(pigs, {
          players: n, seed, maxSteps: 3000,
          check: (s) => {
            // plain throws: expect() per step is slow over thousands of games
            if (allIds(s).join() !== ids) throw new Error(`seed ${seed}: cards not conserved`);
            const track = s.pos.filter((x) => x > 0 && x < FINISH);
            if (new Set(track).size !== track.length) throw new Error(`seed ${seed}: two pigs share a space ${s.pos}`);
            if (s.phase === 'play' && s.hands.some((h) => h.length !== HAND)) throw new Error(`seed ${seed}: hand size`);
          },
        });
        expect(state.pos.filter((p) => p === FINISH)).toHaveLength(1);
        expect(result.winners.length).toBeGreaterThan(0);
        totalTurns += steps;
        if (state.reshuffles) reshuffled++;
      }
      console.log(`pigs ${n}p: avg ${(totalTurns / N).toFixed(1)} steps, ${reshuffled}/${N} games reshuffled`);
    });
  }

  it('bot beats random play most of the time', () => {
    let wins = 0, shared = 0;
    const N = 300;
    for (let seed = 1; seed <= N; seed++) {
      let s = pigs.setup({ players: P(2), seed, options: {} });
      const rnd = makeRand(seed * 7919);
      while (!pigs.result(s)) {
        if (pigs.pending(s)) { s = pigs.step(s); continue; }
        const seat = pigs.toAct(s)[0];
        const v = pigs.view(s, seat);
        let a: PigsAction;
        if (seat === 0) a = pigs.bot(v, seat, rnd);
        else {
          const c = v.hand[Math.floor(rnd() * v.hand.length)];
          a = c.kind === 'pig' ? { type: 'play', card: c.id } : { type: 'play', card: c.id, pig: Math.floor(rnd() * 6) };
        }
        s = pigs.apply(s, seat, a);
      }
      const w = pigs.result(s)!.winners;
      if (w.length === 1 && w[0] === 0) wins++;
      if (w.length > 1) shared++;
    }
    console.log('pigs bot vs random', wins / N, 'shared', shared / N);
    expect(wins / N).toBeGreaterThan(0.65);
  });
});
