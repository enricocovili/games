import { describe, expect, it } from 'vitest';
import { pinnacola, PinState, rulesPin, cardValue, meldScore, isPoker, isPinnacola, botMove, teamCanClose } from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { attachTo, bestMeld, swapWild, Meld } from '../rummy';

const allCards = (s: PinState) => [...s.stock, ...s.pozzo, ...s.hands.flat(), ...s.melds.flatMap((m) => m.cards)];
const conserve = (s: PinState) => {
  const cs = allCards(s);
  expect(cs.length).toBe(108);
  expect(new Set(cs).size).toBe(108);
};
const players = (n: number, bots = true) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: bots }));
const meld = (cards: string[], owner = 0, id = 1): Meld => ({ ...bestMeld(cards, rulesPin, meldScore)!, id, owner });

describe('pinnacola melds and scoring', () => {
  it('jokers and black twos are wild, one per meld; red twos are natural', () => {
    expect(bestMeld(['7h.0', '7c.0', '2s.0'], rulesPin)?.kind).toBe('set');
    expect(bestMeld(['7h.0', '7c.0', '2h.0'], rulesPin)).toBeNull();
    expect(bestMeld(['7h.0', 'Xr.0', '2c.0'], rulesPin)).toBeNull();
    expect(bestMeld(['5d.0', '2c.1', '7d.0'], rulesPin)?.kind).toBe('run');
    // pinella in its natural place is natural, so a joker may join
    const r = bestMeld(['As.0', '2s.0', '3s.0', 'Xr.0'], rulesPin)!;
    expect(r.kind).toBe('run');
    expect(r.wilds.length).toBe(1);
    expect(r.cards[r.wilds[0]]).toBe('Xr.0');
  });

  it('card values and meld multipliers', () => {
    expect(cardValue('Xr.0')).toBe(25);
    expect(cardValue('2s.0')).toBe(20);
    expect(cardValue('2h.0')).toBe(5);
    expect(cardValue('Ah.0')).toBe(15);
    expect(cardValue('6h.0')).toBe(10);
    expect(cardValue('5h.0')).toBe(5);
    const poker = meld(['9h.0', '9c.0', '9d.0', '9s.0']);
    expect(isPoker(poker)).toBe(true);
    expect(meldScore(poker)).toBe(80);
    expect(meldScore(meld(['Ah.0', 'Ac.0', 'Ad.0', 'As.0']))).toBe(120);
    const pin = meld(['3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0']);
    expect(isPinnacola(pin)).toBe(true);
    expect(meldScore(pin)).toBe((5 * 3 + 10 * 4) * 2);
    // a joker at the end does not spoil it; in the middle it does
    expect(isPinnacola(meld(['3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0', 'Xr.0']))).toBe(true);
    expect(isPinnacola(meld(['3h.0', '4h.0', '5h.0', 'Xr.0', '7h.0', '8h.0', '9h.0']))).toBe(false);
    const ten = meld(['3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0', 'Th.0', 'Jh.0', 'Qh.0']);
    expect(meldScore(ten)).toBe((15 + 70) * 3);
  });

  it('ace-to-ace run is allowed; swap only jokers', () => {
    const full = ['Ah.0', '2h.0', '3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0', 'Th.0', 'Jh.0', 'Qh.0', 'Kh.0', 'Ah.1'];
    expect(bestMeld(full, rulesPin)?.cards.length).toBe(14);
    const withPin = meld(['5d.0', '2c.1', '7d.0']);
    expect(swapWild(withPin, '6d.0', rulesPin)).toBeNull();
    const withJ = meld(['5d.0', 'Xb.1', '7d.0']);
    expect(swapWild(withJ, '6d.0', rulesPin)?.freed).toBe('Xb.1');
    expect(attachTo(withJ, ['2s.1'], rulesPin)).toBeNull();
  });
});

describe('pinnacola engine', () => {
  it('rejects illegal actions', () => {
    const s = pinnacola.setup({ players: players(2, false), seed: 3, options: {} });
    expect(() => pinnacola.apply(s, 1, { t: 'draw' })).toThrow();
    expect(() => pinnacola.apply(s, 0, { t: 'discard', card: s.hands[0][0] })).toThrow();
    expect(() => pinnacola.apply(s, 0, { t: 'pick', from: 0, cards: [s.pozzo[0]] })).toThrow(); // single card is no meld
    const d = pinnacola.apply(s, 0, { t: 'draw' });
    expect(() => pinnacola.apply(d, 0, { t: 'draw' })).toThrow();
    expect(() => pinnacola.apply(d, 0, { t: 'meld', cards: d.hands[1].slice(0, 3) })).toThrow();
  });

  it('pick from the pozzo takes that card and all later ones, chosen card must be melded', () => {
    const s = pinnacola.setup({ players: players(2, false), seed: 5, options: {} });
    s.hands[0] = ['7h.0', '7c.0', 'Kd.0', '4s.0'];
    s.pozzo = ['3d.0', '7d.0', 'Jc.0', '9h.1'];
    expect(() => pinnacola.apply(s, 0, { t: 'pick', from: 1, cards: ['7h.0', '7c.0', 'Kd.0'] })).toThrow();
    const t = pinnacola.apply(s, 0, { t: 'pick', from: 1, cards: ['7h.0', '7c.0', '7d.0'] });
    expect(t.pozzo).toEqual(['3d.0']);
    expect(t.hands[0].sort()).toEqual(['4s.0', '9h.1', 'Jc.0', 'Kd.0']);
    expect(t.opened[0]).toBe(true);
    expect(t.step).toBe('play');

  });

  it('must keep two cards unless the side can close; closing scores', () => {
    const s = pinnacola.setup({ players: players(2, false), seed: 6, options: {} });
    s.step = 'play';
    s.hands[0] = ['7h.0', '7c.0', '7d.0', 'Kd.0'];
    expect(() => pinnacola.apply(s, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] })).toThrow();
    s.hands[0] = ['7h.0', '7c.0', '7d.0', 'Kd.0', '4c.0'];
    const t = pinnacola.apply(s, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] });
    expect(t.hands[0].length).toBe(2);
    // with a poker and a pinnacola on the table, the player may go down to one card and close
    const u = structuredClone(s);
    u.melds = [meld(['9h.0', '9c.0', '9d.0', '9s.0'], 0, 1), meld(['3s.0', '4s.0', '5s.0', '6s.0', '7s.0', '8s.0', '9s.1'], 0, 2)];
    u.opened[0] = true;
    expect(teamCanClose(u.melds, 2, 0)).toBe(true);
    u.hands[0] = ['7h.0', '7c.0', '7d.0', 'Kd.0'];
    let w = pinnacola.apply(u, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] });
    w = pinnacola.apply(w, 0, { t: 'discard', card: 'Kd.0' });
    expect(w.phase).toBe('handEnd');
    const sum = w.last!.teams[0];
    expect(sum.close).toBe(100);
    expect(sum.melded).toBe(80 + (5 * 3 + 10 * 4) * 2 + 30);
    // opponent never opened: double penalty
    const opp = w.hands[1].reduce((a, c) => a + cardValue(c), 0) * 2;
    expect(w.last!.teams[1].inHand).toBe(opp);
    expect(w.totals[1]).toBe(-opp);
  });

  it('cannot discard the last card without poker and pinnacola', () => {
    const s = pinnacola.setup({ players: players(2, false), seed: 7, options: {} });
    s.step = 'play';
    s.hands[0] = ['Kd.0'];
    expect(() => pinnacola.apply(s, 0, { t: 'discard', card: 'Kd.0' })).toThrow();
  });

  it('teams share melds; attaching to partner needs own opening', () => {
    const s = pinnacola.setup({ players: players(4, false), seed: 8, options: {} });
    s.melds = [meld(['5h.0', '6h.0', '7h.0'], 2, 1), meld(['5c.0', '6c.0', '7c.0'], 1, 2)];
    s.nextId = 3;
    s.step = 'play';
    s.hands[0] = ['8h.0', '8c.0', 'Kd.0', 'Qd.0'];
    expect(() => pinnacola.apply(s, 0, { t: 'attach', meld: 1, cards: ['8h.0'] })).toThrow(); // not opened
    s.opened[0] = true;
    expect(pinnacola.apply(s, 0, { t: 'attach', meld: 1, cards: ['8h.0'] }).melds[0].cards.length).toBe(4);
    expect(() => pinnacola.apply(s, 0, { t: 'attach', meld: 2, cards: ['8c.0'] })).toThrow(); // opponents' meld
  });

  it('stock exhausted ends the hand; match to the target', () => {
    const s = pinnacola.setup({ players: players(2, false), seed: 9, options: {} });
    s.step = 'play';
    s.stock = [];
    s.totals = [990, 0];
    s.melds = [meld(['9h.0', '9c.0', '9d.0'], 0, 1)];
    s.opened[0] = true;
    const t = pinnacola.apply(s, 0, { t: 'discard', card: s.hands[0][0] });
    expect(t.phase).toBe('handEnd');
    const u = pinnacola.step(t);
    expect(t.totals[0]).toBe(990 + t.last!.teams[0].total);
    if (t.totals[0] >= 1000 && t.totals[0] > t.totals[1]) expect(pinnacola.result(u)?.winners).toEqual([0]);
  });

  for (const n of [2, 4]) {
    it(`${n} players: 300 bot games finish and conserve cards`, () => {
      let hands = 0, closes = 0, prev = '';
      for (let seed = 1; seed <= 300; seed++) {
        const { result, state } = simulate(pinnacola, {
          players: n, seed, maxSteps: 100000,
          check: (s) => {
            conserve(s);
            if (s.phase === 'handEnd' && prev !== 'handEnd' && s.last!.closer !== null) closes++;
            prev = s.phase;
          },
        });
        expect(result.winners.length).toBe(n === 4 ? 2 : 1);
        hands += state.handNo;
      }
      expect(hands).toBeGreaterThan(300);
      expect(closes).toBeGreaterThan(0);
    });
  }

  it('views never leak other hands or the stock', () => {
    for (let seed = 1; seed <= 20; seed++) {
      // cards that have been face up (pozzo, table) are public knowledge even once back in a hand
      let seen = new Set<string>();
      let hand = 0;
      simulate(pinnacola, {
        players: 4, seed, maxSteps: 100000,
        check: (s) => {
          if (s.handNo !== hand) { hand = s.handNo; seen = new Set(); }
          for (const c of [...s.pozzo, ...s.melds.flatMap((m) => m.cards)]) seen.add(c);
          if (s.phase !== 'play') return;
          for (let me = -1; me < 4; me++) {
            const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => !seen.has(c));
            assertHidden(pinnacola.view(s, me), [...others, ...s.stock], `seat ${me}`);
          }
        },
      });
    }
  });

  it('bot beats a random-legal-move player', () => {
    let wins = 0;
    const N = 60;
    for (let seed = 1; seed <= N; seed++) {
      let s = pinnacola.setup({ players: players(2), seed, options: {} });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (!pinnacola.result(s) && guard++ < 100000) {
        if (pinnacola.pending(s)) { s = pinnacola.step(s); continue; }
        const seat = pinnacola.toAct(s)[0];
        const v = pinnacola.view(s, seat);
        if (seat === 0) s = pinnacola.apply(s, seat, botMove(v, seat));
        else if (v.step === 'draw') s = pinnacola.apply(s, seat, { t: 'draw' });
        else s = pinnacola.apply(s, seat, { t: 'discard', card: v.hand[Math.floor(rnd() * v.hand.length)] });
      }
      if (pinnacola.result(s)?.winners.includes(0)) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.9);
  });
});
