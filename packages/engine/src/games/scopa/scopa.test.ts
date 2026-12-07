import { describe, expect, it } from 'vitest';
import { scopa, captureOptions, legalActions, primieraOf, scoreHand, ScopaState, ScopaAction } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { italianDeck } from '../../core/cards';

const all = (s: ScopaState) => [...s.deck, ...s.hands.flat(), ...s.table, ...s.piles.flat(), ...(s.capture ? [s.capture.card] : [])];
const players = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const sorted = (x: string[][]) => x.map((o) => o.slice().sort().join(',')).sort();

/** A state in play with a chosen table and hands. */
function fixture(table: string[], hand0: string[], hand1: string[] = ['b2', 'b3', 'b4'], deck?: string[]): ScopaState {
  const s = scopa.setup({ players: players(2), seed: 1, options: {} });
  const used = new Set([...table, ...hand0, ...hand1]);
  return {
    ...s, table, hands: [hand0, hand1], turn: 0, piles: [[], []], scope: [[], []],
    deck: deck ?? italianDeck().filter((c) => !used.has(c)),
  };
}

describe('scopa rules', () => {
  it('capture options: same rank takes precedence over sums', () => {
    expect(sorted(captureOptions(['c7', 'd3', 'b4'], 's7'))).toEqual(['c7']);
    expect(sorted(captureOptions(['c7', 'b7', 'd3', 'b4'], 's7'))).toEqual(['b7', 'c7']);
    expect(sorted(captureOptions(['d3', 'b4', 'c2', 'c5', 's1'], 's7'))).toEqual(sorted([['d3', 'b4'], ['c2', 'c5'], ['b4', 'c2', 's1']]));
    expect(captureOptions(['d3', 'b4'], 's1')).toEqual([]);
    expect(captureOptions([], 's10')).toEqual([]);
  });

  it('sum options enumerate every subset', () => {
    // 1+2+3+4 = 10, 2+3+5? (no 5) ; targets 6: 1+2+3, 2+4
    expect(sorted(captureOptions(['d1', 'd2', 'd3', 'd4'], 'c6'))).toEqual(sorted([['d1', 'd2', 'd3'], ['d2', 'd4']]));
    expect(sorted(captureOptions(['d1', 'd2', 'd3', 'd4'], 'c10'))).toEqual(sorted([['d1', 'd2', 'd3', 'd4']]));
  });

  it('primiera needs all four suits', () => {
    expect(primieraOf(['d7', 'c7', 's7', 'b7'])).toBe(84);
    expect(primieraOf(['d7', 'c6', 's1', 'b10'])).toBe(21 + 18 + 16 + 10);
    expect(primieraOf(['d7', 'c7', 's7', 'd6'])).toBe(0);
  });

  it('hand scoring: carte, denari, settebello, primiera, scope; ties give nothing', () => {
    const deck = italianDeck();
    const a = deck.filter((c) => c[0] === 'd' || c[0] === 'c'); // 20 cards: 10 denari incl. settebello, no s/b → no primiera
    const b = deck.filter((c) => c[0] === 's' || c[0] === 'b');
    const r = scoreHand([a, b], [['x', 'y'], []]);
    expect(r.award).toEqual({ carte: null, denari: 0, settebello: 0, primiera: null });
    expect(r.sides[0].points).toBe(2 + 2);
    expect(r.sides[1].points).toBe(0);
    const c = [...a.slice(0, 15), ...b.slice(0, 6)];
    const d = deck.filter((x) => !c.includes(x));
    const r2 = scoreHand([c, d], [[], ['z']]);
    expect(r2.sides[0].cards).toBe(21);
    expect(r2.award.carte).toBe(0);
  });

  it('must capture when possible; strict validation', () => {
    const s = fixture(['c7', 'd3', 'b4'], ['s7', 's3', 'c1']);
    expect(() => scopa.apply(s, 0, { card: 's7', take: [] })).toThrow();
    expect(() => scopa.apply(s, 0, { card: 's7', take: ['d3', 'b4'] })).toThrow(); // single takes precedence
    expect(() => scopa.apply(s, 0, { card: 's7', take: ['c7', 'c7'] })).toThrow();
    expect(() => scopa.apply(s, 0, { card: 'c1', take: ['d3'] })).toThrow();
    expect(() => scopa.apply(s, 0, { card: 'b2', take: [] })).toThrow(); // not in hand
    expect(() => scopa.apply(s, 1, { card: 'b2', take: [] })).toThrow(); // not your turn
    expect(() => scopa.apply(s, 0, { card: 's7' } as unknown as ScopaAction)).toThrow();
    const ok = scopa.apply(s, 0, { card: 's7', take: ['c7'] });
    expect(ok.phase).toBe('capture');
    const after = scopa.step(ok);
    expect(after.table.sort()).toEqual(['b4', 'd3']);
    expect(after.piles[0].sort()).toEqual(['c7', 's7']);
    expect(after.turn).toBe(1);
    const lay = scopa.apply(s, 0, { card: 'c1', take: [] });
    expect(lay.table).toContain('c1');
    expect(lay.turn).toBe(1);
  });

  it('clearing the table is a scopa, but not on the last play of the hand', () => {
    let s = fixture(['d3', 'b4'], ['s7', 'c1', 'c2']);
    s = scopa.step(scopa.apply(s, 0, { card: 's7', take: ['d3', 'b4'] }));
    expect(s.scope[0]).toEqual(['s7']);
    expect(s.lastCapturer).toBe(0);

    // last play: deck empty, opponent has no cards
    let e = fixture(['d3', 'b4'], ['s7'], [], []);
    e = scopa.apply(e, 0, { card: 's7', take: ['d3', 'b4'] });
    expect(e.capture!.scopa).toBe(false);
    e = scopa.step(e);
    expect(e.phase).toBe('summary');
    expect(e.scope[0]).toEqual([]);
  });

  it('remaining table goes to the last capturer at hand end', () => {
    let s = fixture(['d5', 'b9'], ['c5'], ['s1'], []);
    s = scopa.step(scopa.apply(s, 0, { card: 'c5', take: ['d5'] }));
    s = scopa.apply(s, 1, { card: 's1', take: [] });
    expect(s.phase).toBe('summary');
    expect(s.table).toEqual([]);
    expect(s.piles[0].sort()).toEqual(['b9', 'c5', 'd5', 's1']);
    expect(s.summary!.sweptBy).toBe(0);
  });

  it('deals 3 more each when hands are empty, rotates the dealer each hand, re-deals on 3+ kings', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const s = scopa.setup({ players: players(4), seed, options: {} });
      expect(s.table.length).toBe(4);
      expect(s.table.filter((c) => c.endsWith('10')).length).toBeLessThan(3);
      expect(s.hands.every((h) => h.length === 3)).toBe(true);
      expect(s.turn).toBe((s.dealer + 1) % 4);
    }
    const { state } = simulate(scopa, { players: 2, seed: 3, check: (s) => { if (s.phase === 'deal') expect(s.hands.flat().length).toBe(0); } });
    expect(state.handNo).toBeGreaterThan(1);
  });

  it('match continues while tied at or over 11', () => {
    let s = fixture(['d5'], ['c5'], [], []);
    s = { ...s, scores: [10, 11] };
    s = scopa.step(scopa.apply(s, 0, { card: 'c5', take: ['d5'] }));
    expect(s.phase).toBe('summary');
    const sum = s.summary!;
    const next = scopa.step(s);
    if (sum.totals[0] === sum.totals[1]) expect(next.phase).toBe('play');
    else expect(next.phase).toBe('over');
  });

  for (const n of [2, 4]) {
    it(`${n} players: 400 bot games finish and conserve the 40 cards`, () => {
      for (let seed = 1; seed <= 400; seed++) {
        const { result, state } = simulate(scopa, {
          players: n, seed,
          check: (s) => {
            const c = all(s);
            expect(c.length).toBe(40);
            expect(new Set(c).size).toBe(40);
            for (const seat of scopa.toAct(s)) expect(legalActions(s.hands[seat], s.table).length).toBeGreaterThan(0);
          },
        });
        expect(Math.max(...state.scores)).toBeGreaterThanOrEqual(11);
        expect(state.scores[0]).not.toBe(state.scores[1]);
        expect(result.winners.length).toBe(n / 2);
      }
    });
  }

  it('views never leak other hands or the deck', () => {
    for (let seed = 1; seed <= 40; seed++) {
      simulate(scopa, {
        players: 4, seed,
        check: (s) => {
          for (let me = -1; me < 4; me++) {
            const others = s.hands.filter((_, i) => i !== me).flat();
            assertHidden(scopa.view(s, me), [...others, ...s.deck], `seat ${me}`);
          }
        },
      });
    }
  });

  for (const n of [2, 4]) {
    it(`${n} players: bot clearly beats random legal moves`, () => {
      let wins = 0;
      const N = 200;
      for (let seed = 1; seed <= N; seed++) {
        let s = scopa.setup({ players: players(n), seed, options: {} });
        let r = seed * 7919;
        const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
        const botSide = seed % 2;
        while (!scopa.result(s)) {
          if (scopa.pending(s)) { s = scopa.step(s); continue; }
          const seat = scopa.toAct(s)[0];
          const v = scopa.view(s, seat);
          let a: ScopaAction;
          if (seat % 2 === botSide) a = scopa.bot(v, seat, rnd);
          else { const acts = legalActions(v.hand, v.table); a = acts[Math.floor(rnd() * acts.length)]; }
          s = scopa.apply(s, seat, a);
        }
        if (scopa.result(s)!.winners.includes(botSide)) wins++;
      }
      expect(wins / N).toBeGreaterThan(0.8);
    });
  }
});
