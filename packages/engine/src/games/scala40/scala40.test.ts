import { describe, expect, it } from 'vitest';
import { scala40, Scala40State, rules40, penalty, botMove } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { attachTo, bestMeld, interpretations, points40, swapWild, findMelds } from '../rummy';
import { frenchDeck } from '../../core/cards';

const ALL = frenchDeck(2, 2);
const allCards = (s: Scala40State) => [...s.stock, ...s.discard, ...s.hands.flat(), ...s.melds.flatMap((m) => m.cards)];
const conserve = (s: Scala40State) => {
  const cs = allCards(s);
  expect(cs.length).toBe(108);
  expect(new Set(cs).size).toBe(108);
};
const players = (n: number, bots = true) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: bots }));

describe('scala40 melds', () => {
  it('validates sets and runs, one joker max, no wrap-around', () => {
    expect(bestMeld(['7h.0', '7c.0', '7d.1'], rules40)?.kind).toBe('set');
    expect(bestMeld(['7h.0', '7h.1', '7d.1'], rules40)).toBeNull(); // repeated suit
    expect(bestMeld(['7h.0', '7c.0', '7d.1', '7s.0', '7s.1'], rules40)).toBeNull(); // 5-card set
    expect(bestMeld(['Ah.0', '2h.0', '3h.0'], rules40)?.kind).toBe('run');
    expect(bestMeld(['Qh.0', 'Kh.0', 'Ah.0'], rules40)?.kind).toBe('run');
    expect(bestMeld(['Kh.0', 'Ah.0', '2h.0'], rules40)).toBeNull(); // wrap
    expect(bestMeld(['5h.0', 'Xr.0', '7h.0'], rules40)?.kind).toBe('run');
    expect(bestMeld(['5h.0', 'Xr.0', 'Xb.1', '8h.0'], rules40)).toBeNull(); // two jokers
    expect(bestMeld(['2h.0', '3h.0', '5h.0'], rules40)).toBeNull(); // 2s are not wild
    expect(bestMeld(['5h.0', '6h.0', '7c.0'], rules40)).toBeNull();
  });

  it('opening values: ace 11 high / 1 low, figures 10, joker as the card it replaces', () => {
    expect(points40(bestMeld(['Ah.0', '2h.0', '3h.0'], rules40)!)).toBe(6);
    expect(points40(bestMeld(['Qh.0', 'Kh.0', 'Ah.0'], rules40)!)).toBe(31);
    expect(points40(bestMeld(['Ac.0', 'Ah.0', 'Ad.0'], rules40)!)).toBe(33);
    expect(points40(bestMeld(['Jc.0', 'Jh.0', 'Xr.0'], rules40)!)).toBe(30);
    // joker at the high end counts as the higher card
    expect(points40(bestMeld(['9h.0', 'Th.0', 'Xr.0'], rules40)!)).toBe(9 + 10 + 10);
    expect(interpretations(['9h.0', 'Th.0', 'Xr.0'], rules40).length).toBe(2);
  });

  it('attach keeps the table cards in place; swap returns the joker', () => {
    const run = bestMeld(['5h.0', 'Xr.0', '7h.0'], rules40)!;
    expect(attachTo(run, ['8h.0'], rules40)?.cards).toEqual(['5h.0', 'Xr.0', '7h.0', '8h.0']);
    expect(attachTo(run, ['4h.1'], rules40)?.cards[0]).toBe('4h.1');
    expect(attachTo(run, ['6h.0'], rules40)).toBeNull(); // the joker already is the 6
    expect(attachTo(run, ['Xb.0'], rules40)).toBeNull(); // second joker
    const sw = swapWild(run, '6h.1', rules40)!;
    expect(sw.freed).toBe('Xr.0');
    expect(sw.meld.cards).toEqual(['5h.0', '6h.1', '7h.0']);
    expect(swapWild(run, '6c.0', rules40)).toBeNull();
    const set = bestMeld(['9h.0', '9c.0', 'Xr.0'], rules40)!;
    expect(swapWild(set, '9d.0', rules40)?.freed).toBe('Xr.0');
    expect(swapWild(set, '9h.1', rules40)).toBeNull();
    expect(attachTo(set, ['9s.0'], rules40)?.cards.length).toBe(4);
    expect(attachTo(attachTo(set, ['9s.0'], rules40)!, ['9d.0'], rules40)).toBeNull();
    // Q-K-A is closed at the top
    const top = bestMeld(['Qs.0', 'Ks.0', 'As.0'], rules40)!;
    expect(attachTo(top, ['2s.0'], rules40)).toBeNull();
    expect(attachTo(top, ['Js.0'], rules40)).not.toBeNull();
  });

  it('meld search finds an opening', () => {
    const r = findMelds(['3h.0', '4h.0', '5h.0', '7c.0', '7d.0', '7s.0', 'Kd.0', 'Kc.0', 'Xb.0', '2s.0'], { R: rules40 });
    expect(r.value).toBeGreaterThanOrEqual(12 + 21 + 30);
  });

  it('penalties', () => {
    expect(penalty('Ah.0')).toBe(11);
    expect(penalty('Kh.0')).toBe(10);
    expect(penalty('7h.0')).toBe(7);
    expect(penalty('Xr.1')).toBe(25);
  });
});

describe('scala40 engine', () => {
  it('rejects illegal actions', () => {
    const s = scala40.setup({ players: players(2, false), seed: 3, options: {} });
    expect(() => scala40.apply(s, 1, { t: 'draw' })).toThrow();
    expect(() => scala40.apply(s, 0, { t: 'take' })).toThrow(); // not opened
    expect(() => scala40.apply(s, 0, { t: 'discard', card: s.hands[0][0] })).toThrow(); // must draw
    const d = scala40.apply(s, 0, { t: 'draw' });
    expect(() => scala40.apply(d, 0, { t: 'draw' })).toThrow();
    expect(() => scala40.apply(d, 0, { t: 'meld', cards: d.hands[0].slice(0, 3) })).toThrow(); // not opened
    expect(() => scala40.apply(d, 0, { t: 'discard', card: d.hands[1][0] })).toThrow();
    expect(() => scala40.apply(d, 0, { t: 'open', melds: [d.hands[0].slice(0, 3)] })).toThrow();
  });

  it('opening needs 40 points and a card left to discard; took card cannot be discarded', () => {
    const s = scala40.setup({ players: players(2, false), seed: 1, options: {} });
    s.hands[0] = ['Qh.0', 'Kh.0', 'Ah.0', '7c.0', '7d.0', '7s.0', '4c.0'];
    s.discard = ['9s.0'];
    s.step = 'play';
    expect(() => scala40.apply(s, 0, { t: 'open', melds: [['Qh.0', 'Kh.0', 'Ah.0']] })).toThrow(); // 31
    const o = scala40.apply(s, 0, { t: 'open', melds: [['Qh.0', 'Kh.0', 'Ah.0'], ['7c.0', '7d.0', '7s.0']] });
    expect(o.opened[0]).toBe(true);
    expect(o.hands[0]).toEqual(['4c.0']);
    expect(() => scala40.apply(o, 0, { t: 'attach', meld: o.melds[0].id, cards: ['4c.0'] })).toThrow();
    // take-open with the discard
    const s2 = scala40.setup({ players: players(2, false), seed: 1, options: {} });
    s2.hands[0] = ['Qh.0', 'Kh.0', '7c.0', '7d.0', '7s.0', '4c.0'];
    s2.discard = ['Ah.1'];
    expect(() => scala40.apply(s2, 0, { t: 'takeOpen', melds: [['7c.0', '7d.0', '7s.0']] })).toThrow();
    const t2 = scala40.apply(s2, 0, { t: 'takeOpen', melds: [['Qh.0', 'Kh.0', 'Ah.1'], ['7c.0', '7d.0', '7s.0']] });
    expect(t2.discard.length).toBe(0);
    expect(t2.step).toBe('play');
    // opened player takes the discard: may not throw it straight back
    const s3 = structuredClone(t2);
    s3.turn = 0; s3.step = 'draw'; s3.discard = ['5d.0'];
    const t3 = scala40.apply(s3, 0, { t: 'take' });
    expect(() => scala40.apply(t3, 0, { t: 'discard', card: '5d.0' })).toThrow();
    expect(scala40.apply(t3, 0, { t: 'discard', card: '4c.0' }).turn).toBe(1);
  });

  it('going out ends the hand with penalties; 100 for not opened', () => {
    const s = scala40.setup({ players: players(3, false), seed: 9, options: {} });
    s.opened = [true, true, false];
    s.hands[0] = ['4c.0'];
    s.hands[1] = ['Ah.0', 'Kd.0', 'Xr.0'];
    s.step = 'play';
    const t = scala40.apply(s, 0, { t: 'discard', card: '4c.0' });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.penalties).toEqual([0, 46, 100]);
    expect(scala40.pending(t)).not.toBeNull();
    const u = scala40.step(t);
    expect(u.phase).toBe('play');
    expect(u.totals).toEqual([0, 46, 100]);
    expect(u.hands.every((h) => h.length === 13)).toBe(true);
  });

  it('stock exhausted: discard pile is reshuffled except its top', () => {
    const s = scala40.setup({ players: players(2, false), seed: 4, options: {} });
    const moved = s.stock.splice(0);
    s.discard = [...moved, ...s.discard];
    const top = s.discard[s.discard.length - 1];
    s.step = 'draw';
    const t = scala40.apply(s, 0, { t: 'draw' });
    expect(t.discard).toEqual([top]);
    expect(t.stock.length).toBe(moved.length - 1);
    conserve(t);
  });

  it('eliminated players are skipped; last one standing wins', () => {
    const s = scala40.setup({ players: players(3), seed: 2, options: {} });
    s.totals = [0, 90, 95];
    s.opened = [true, false, true];
    s.hands[0] = ['4c.0'];
    s.hands[2] = ['4d.0'];
    s.step = 'play';
    let t = scala40.apply(s, 0, { t: 'discard', card: '4c.0' });
    expect(t.out).toEqual([false, true, false]);
    t = scala40.step(t);
    expect(t.hands[1].length).toBe(0);
    expect(scala40.result(t)).toBeNull();
  });

  for (const n of [2, 3, 4, 5, 6]) {
    it(`${n} players: 300 bot games finish and conserve cards`, () => {
      let hands = 0;
      for (let seed = 1; seed <= 300; seed++) {
        const { result, state } = simulate(scala40, { players: n, seed, maxSteps: 60000, check: conserve });
        expect(result.winners.length).toBeGreaterThanOrEqual(1);
        expect(state.out.filter((o) => !o).length).toBe(1);
        hands += state.handNo;
      }
      expect(hands).toBeGreaterThan(300);
    });
  }

  it('views never leak other hands or the stock', () => {
    for (let seed = 1; seed <= 30; seed++) {
      simulate(scala40, {
        players: 4, seed,
        check: (s) => {
          if (s.phase !== 'play') return;
          for (let me = -1; me < 4; me++) {
            // a card taken from the discard pile is public knowledge
            const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => c !== s.took);
            assertHidden(scala40.view(s, me), [...others, ...s.stock, ...s.discard.slice(0, -1)], `seat ${me}`);
          }
        },
      });
    }
  });

  it('bot beats a random-legal-move player', () => {
    let wins = 0;
    const N = 100;
    for (let seed = 1; seed <= N; seed++) {
      let s = scala40.setup({ players: players(2), seed, options: {} });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (!scala40.result(s) && guard++ < 50000) {
        if (scala40.pending(s)) { s = scala40.step(s); continue; }
        const seat = scala40.toAct(s)[0];
        const v = scala40.view(s, seat);
        if (seat === 0) s = scala40.apply(s, seat, botMove(v, seat));
        else if (v.step === 'draw') s = scala40.apply(s, seat, { t: 'draw' });
        else {
          const opts = v.hand.filter((c) => c !== v.took);
          s = scala40.apply(s, seat, { t: 'discard', card: opts[Math.floor(rnd() * opts.length)] });
        }
      }
      if (scala40.result(s)?.winners.includes(0)) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.9);
  });
});
