import { describe, expect, it } from 'vitest';
import {
  tressette, trickWinner, legalCards, findAccusi, scoreHand, strength, thirdsOf, chooseCard,
  TressetteState, TressetteOptions,
} from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { italianDeck } from '../../core/cards';
import { makeRand } from '../../core/rng';

const players = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const all = (s: TressetteState) => [...s.deck, ...s.hands.flat(), ...s.trick.map((p) => p.card), ...s.piles.flat()];

describe('tressette rules', () => {
  it('strength order: 3 > 2 > Asso > Re > Cavallo > Fante > 7 > 6 > 5 > 4', () => {
    const order = ['d3', 'd2', 'd1', 'd10', 'd9', 'd8', 'd7', 'd6', 'd5', 'd4'];
    for (let i = 1; i < order.length; i++) expect(strength(order[i - 1])).toBeGreaterThan(strength(order[i]));
  });

  it('card values in thirds; a full deck plus last trick is 35 thirds', () => {
    expect(thirdsOf('c1')).toBe(3);
    for (const c of ['c2', 'c3', 'c8', 'c9', 'c10']) expect(thirdsOf(c)).toBe(1);
    for (const c of ['c4', 'c5', 'c6', 'c7']) expect(thirdsOf(c)).toBe(0);
    expect(italianDeck().reduce((a, c) => a + thirdsOf(c), 0) + 3).toBe(35);
  });

  it('trick winner: highest card of the suit led, other suits never win', () => {
    expect(trickWinner([{ seat: 0, card: 'd1' }, { seat: 1, card: 'd3' }])).toBe(1);
    expect(trickWinner([{ seat: 0, card: 'd4' }, { seat: 1, card: 'c3' }, { seat: 2, card: 'b3' }, { seat: 3, card: 's3' }])).toBe(0);
    expect(trickWinner([{ seat: 2, card: 'd10' }, { seat: 3, card: 'd2' }, { seat: 0, card: 'd1' }, { seat: 1, card: 'd9' }])).toBe(3);
  });

  it('must follow suit if possible', () => {
    const hand = ['d4', 'd1', 'c3', 'b10'];
    expect(legalCards(hand, []).sort()).toEqual(hand.slice().sort());
    expect(legalCards(hand, [{ seat: 0, card: 'd9' }]).sort()).toEqual(['d1', 'd4']);
    expect(legalCards(hand, [{ seat: 0, card: 's9' }]).sort()).toEqual(hand.slice().sort());
  });

  it('hand scoring rounds each side down and always totals 11', () => {
    const deck = italianDeck();
    const a = deck.filter((c) => c[0] === 'd' || c[0] === 'c');
    const b = deck.filter((c) => c[0] === 's' || c[0] === 'b');
    const r = scoreHand([a, b], 0);
    expect(r[0].thirds).toBe(16);
    expect(r[0].cardPoints).toBe(6); // (16 + 3) / 3
    expect(r[1].cardPoints).toBe(5); // 16 / 3
    expect(r[0].points + r[1].points).toBe(11);
    // All aces on one side, everything else on the other.
    const aces = deck.filter((c) => c.endsWith('1') && c.length === 2);
    const rest = deck.filter((c) => !aces.includes(c));
    const r2 = scoreHand([aces, rest], 1, [3, 0]);
    expect(r2[0].points).toBe(4 + 3);
    expect(r2[1].points).toBe(Math.floor((20 + 3) / 3));
  });

  it('finds accusi', () => {
    expect(findAccusi(['s1', 's2', 's3', 'c4'])).toEqual([{ seat: 0, kind: 'napoletana', suit: 's', cards: ['s1', 's2', 's3'], points: 3 }]);
    const four = findAccusi(['d3', 'c3', 's3', 'b3', 'b2', 'b1'], 2);
    expect(four.map((a) => [a.kind, a.suit ?? a.rank, a.points])).toEqual([['napoletana', 'b', 3], ['four', 3, 4]]);
    expect(findAccusi(['d2', 'c2', 's2', 'd1']).map((a) => [a.kind, a.rank])).toEqual([['three', 2]]);
    expect(findAccusi(['d2', 'c2', 'd1', 'c1', 'd10'])).toEqual([]);
  });

  it('rejects illegal actions', () => {
    const s = tressette.setup({ players: players(4), seed: 3, options: {} });
    expect(s.turn).toBe(0);
    expect(() => tressette.apply(s, 1, { card: s.hands[1][0] })).toThrow();
    expect(() => tressette.apply(s, 0, { card: s.hands[1][0] })).toThrow();
    expect(() => tressette.apply(s, 0, {} as never)).toThrow();
    const s1 = tressette.apply(s, 0, { card: s.hands[0][0] });
    const led = s.hands[0][0][0];
    const off = s1.hands[1].find((c) => c[0] !== led);
    const on = s1.hands[1].find((c) => c[0] === led);
    if (on && off) expect(() => tressette.apply(s1, 1, { card: off })).toThrow(/follow suit/);
  });

  it('a player who does not follow suit is recorded as void', () => {
    const s = tressette.setup({ players: players(4), seed: 1, options: {} });
    const fixed: TressetteState = { ...s, hands: [['d4', ...s.hands[0].slice(1)], ['c5', 'c6'], s.hands[2], s.hands[3]] };
    const t = tressette.apply(tressette.apply(fixed, 0, { card: 'd4' }), 1, { card: 'c5' });
    expect(t.voids[1]).toEqual(['d']);
  });

  it('accusi are revealed with the first card and scored at the end of the hand', () => {
    const base = tressette.setup({ players: players(4), seed: 5, options: { accusi: true } });
    const deck = italianDeck();
    const h0 = ['d1', 'd2', 'd3', 'c3', 's3', 'b4', 'b5', 'b6', 'b7', 'c4'];
    const rest = deck.filter((c) => !h0.includes(c));
    const hands = [h0, rest.slice(0, 10), rest.slice(10, 20), rest.slice(20, 30)];
    const s: TressetteState = {
      ...base, hands,
      accusi: hands.flatMap((h, seat) => findAccusi(h, seat).map((a) => ({ ...a, declared: false }))),
    };
    expect(s.accusi.filter((a) => a.seat === 0).map((a) => a.kind).sort()).toEqual(['napoletana', 'three']);
    // Before playing, others don't see them; the owner does.
    expect(tressette.view(s, 1).accusi.filter((a) => a.seat === 0)).toEqual([]);
    expect(tressette.view(s, 0).accusi.filter((a) => a.seat === 0)).toHaveLength(2);
    const t = tressette.apply(s, 0, { card: 'b4' });
    expect(tressette.view(t, 1).accusi.filter((a) => a.seat === 0)).toHaveLength(2);
    expect(t.shown[0].sort()).toEqual(['c3', 'd1', 'd2', 'd3', 's3']);
    // Play the hand out with bots and check the summary includes the 6 points.
    let x = t;
    const rand = makeRand(1);
    while (x.phase !== 'summary') {
      if (tressette.pending(x)) { x = tressette.step(x); continue; }
      const seat = tressette.toAct(x)[0];
      x = tressette.apply(x, seat, tressette.bot(tressette.view(x, seat), seat, rand));
    }
    const sm = x.summary!;
    expect(sm.sides[0].accusi).toBe(6 + s.accusi.filter((a) => a.seat === 2).reduce((a, b) => a + b.points, 0));
    expect(sm.sides[0].cardPoints + sm.sides[1].cardPoints).toBe(11);
  });

  it('2 players: 10 cards each, winner draws first, drawn cards are shown', () => {
    const s = tressette.setup({ players: players(2), seed: 9, options: {} });
    expect(s.hands.map((h) => h.length)).toEqual([10, 10]);
    expect(s.deck).toHaveLength(20);
    let t = tressette.apply(s, 0, { card: s.hands[0][0] });
    t = tressette.apply(t, 1, { card: tressette.view(t, 1).legal[0] });
    const winner = trickWinner(t.trick);
    const top = t.deck[t.deck.length - 1], next = t.deck[t.deck.length - 2];
    t = tressette.step(t);
    expect(t.turn).toBe(winner);
    expect(t.draws).toEqual([{ seat: winner, card: top }, { seat: 1 - winner, card: next }]);
    expect(t.hands[winner]).toContain(top);
    expect(t.shown[winner]).toContain(top);
    expect(t.hands.map((h) => h.length)).toEqual([10, 10]);
  });
});

describe('tressette simulations', () => {
  const configs: { n: number; options?: TressetteOptions; games: number }[] = [
    { n: 4, games: 300 },
    { n: 2, games: 300 },
    { n: 4, options: { target: 31, accusi: true }, games: 100 },
    { n: 2, options: { target: 31, accusi: true }, games: 100 },
  ];
  for (const { n, options, games } of configs) {
    it(`${n} players ${JSON.stringify(options ?? {})}: ${games} bot games finish, conserve cards, hands total 11`, () => {
      for (let seed = 1; seed <= games; seed++) {
        const { result, state } = simulate(tressette, {
          players: n, seed, options,
          check: (s) => {
            // plain asserts: expect() on every step is slow
            const cards = all(s);
            if (cards.length !== 40 || new Set(cards).size !== 40) throw new Error(`cards not conserved (seed ${seed})`);
            for (let i = 0; i < n; i++) for (const c of s.shown[i]) if (!s.hands[i].includes(c)) throw new Error(`shown ${c} not in hand`);
            if (s.phase === 'summary') {
              const sm = s.summary!;
              const acc = s.accusi.reduce((a, b) => a + b.points, 0);
              if (sm.sides[0].cardPoints + sm.sides[1].cardPoints !== 11) throw new Error(`hand not worth 11 (seed ${seed})`);
              if (sm.sides[0].points + sm.sides[1].points !== 11 + acc) throw new Error(`accusi miscounted (seed ${seed})`);
              if (!options?.accusi && acc !== 0) throw new Error('accusi while disabled');
            }
          },
        });
        const target = options?.target ?? 21;
        expect(Math.max(...state.scores)).toBeGreaterThanOrEqual(target);
        expect(state.scores[0]).not.toBe(state.scores[1]);
        expect(result.winners.length).toBe(n / 2);
        expect(result.winners.every((w) => w % 2 === result.winners[0] % 2)).toBe(true);
      }
    });
  }

  it('views never leak hidden cards (other hands, the stock)', () => {
    for (const n of [2, 4]) {
      for (let seed = 1; seed <= 40; seed++) {
        simulate(tressette, {
          players: n, seed, options: { accusi: true },
          check: (s) => {
            for (let me = -1; me < n; me++) {
              const others = s.hands.flatMap((h, i) => (i === me ? [] : h.filter((c) => !s.shown[i].includes(c))));
              assertHidden(tressette.view(s, me), [...others, ...s.deck], `seat ${me}`);
            }
          },
        });
      }
    }
  });

  it('bot only ever plays legal cards from its view', () => {
    const s = tressette.setup({ players: players(4), seed: 11, options: {} });
    const t = tressette.apply(s, 0, { card: s.hands[0][0] });
    const v = tressette.view(t, 1);
    const rand = makeRand(3);
    for (let i = 0; i < 20; i++) expect(v.legal).toContain(chooseCard(v, 1, rand));
  });

  const vsRandom = (n: number) => {
    let wins = 0;
    const N = 100;
    for (let seed = 1; seed <= N; seed++) {
      let s = tressette.setup({ players: players(n), seed, options: {} });
      const rnd = makeRand(seed * 7919);
      while (!tressette.result(s)) {
        if (tressette.pending(s)) { s = tressette.step(s); continue; }
        const seat = tressette.toAct(s)[0];
        const v = tressette.view(s, seat);
        const a = seat % 2 === 0 ? tressette.bot(v, seat, rnd) : { card: v.legal[Math.floor(rnd() * v.legal.length)] };
        s = tressette.apply(s, seat, a);
      }
      if (tressette.result(s)!.winners.includes(0)) wins++;
    }
    return wins / N;
  };

  it('bot team beats a random team most of the time (4 players)', () => {
    expect(vsRandom(4)).toBeGreaterThan(0.75);
  });

  it('bot beats a random player most of the time (2 players)', () => {
    expect(vsRandom(2)).toBeGreaterThan(0.7);
  });
});
