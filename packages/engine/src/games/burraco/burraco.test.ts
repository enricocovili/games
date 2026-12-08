import { describe, expect, it } from 'vitest';
import {
  burraco, BurState, BurAction, attachBur, botMove, burracoBonus, cardValue, findBurMelds, isBurraco, isPulito, meldOf,
  meldPoints, sideCanClose,
} from './index';
import { simulate, assertHidden } from '../../testing/sim';
import type { Meld } from '../rummy';

const allCards = (s: BurState) => [...s.stock, ...s.discard, ...s.hands.flat(), ...s.pozzetti.flat(), ...s.melds.flatMap((m) => m.cards)];
const conserve = (s: BurState) => {
  const cs = allCards(s);
  expect(cs.length).toBe(108);
  expect(new Set(cs).size).toBe(108);
};
const players = (n: number, bots = true) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: bots }));
const meld = (cards: string[], owner = 0, id = 1): Meld => ({ ...meldOf(cards)!, id, owner });
const fresh = (n: number, seed = 1) => burraco.setup({ players: players(n, false), seed, options: burraco.defaultOptions(n) });
/** A state in the play step for seat 0 with a given hand. */
const playing = (n: number, hand: string[], seed = 1) => {
  const s = fresh(n, seed);
  s.step = 'play';
  s.hands[0] = hand;
  return s;
};
const RUN7 = ['3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0'];

describe('burraco melds', () => {
  it('jokers and every 2 are wild, one wild per meld', () => {
    expect(meldOf(['7h.0', '7c.0', 'Xr.0'])?.kind).toBe('set');
    expect(meldOf(['7h.0', '7c.0', '2d.0'])?.kind).toBe('set');
    expect(meldOf(['7h.0', '7c.0', '2d.0', 'Xr.0'])).toBeNull();
    expect(meldOf(['7h.0', 'Xr.0', 'Xb.0'])).toBeNull();
    expect(meldOf(['5d.0', '2h.1', '7d.0'])?.kind).toBe('run');
    expect(meldOf(['5d.0', '6d.0', '8d.0', '9d.0', 'Xr.0'])?.wilds).toEqual([2]); // the joker fills the 7
    expect(meldOf(['5d.0', '6d.0', '9d.0', 'Xr.0'])).toBeNull(); // two gaps, one wild
    expect(meldOf(['5d.0', '6c.0', '7d.0'])).toBeNull();
    expect(meldOf(['5d.0', '6d.0'])).toBeNull();
  });

  it('sets may repeat suits and grow past four cards; no sets of twos or of wilds', () => {
    expect(meldOf(['7h.0', '7h.1', '7c.0'])?.kind).toBe('set');
    const big = meldOf(['Ks.0', 'Ks.1', 'Kh.0', 'Kh.1', 'Kd.0', 'Kc.0', 'Kc.1'])!;
    expect(big.kind).toBe('set');
    expect(isBurraco(big)).toBe(true);
    expect(isPulito(big)).toBe(true);
    expect(meldOf(['2h.0', '2c.0', '2s.0'])).toBeNull();
  });

  it('a 2 in its natural place in a sequence of its suit is natural', () => {
    const r = meldOf(['Ah.0', '2h.0', '3h.0', 'Xr.0'])!;
    expect(r.kind).toBe('run');
    expect(r.wilds.length).toBe(1);
    expect(r.cards[r.wilds[0]]).toBe('Xr.0');
    const nat = meldOf(['2s.0', '3s.0', '4s.0', '5s.0', '6s.0', '7s.0', '8s.0'])!;
    expect(nat.wilds.length).toBe(0);
    expect(isPulito(nat)).toBe(true);
    // a 2 of another suit is always wild
    const two = meldOf(['Ah.0', '2c.0', '3h.0'])!;
    expect(two.wilds.length).toBe(1);
    // a natural 2 plus a wild 2 of the same suit (two decks)
    const both = meldOf(['Ah.0', '2h.0', '2h.1', '4h.0'])!;
    expect(both.wilds.length).toBe(1);
  });

  it('aces low or high, ace-to-ace allowed', () => {
    expect(meldOf(['Qh.0', 'Kh.0', 'Ah.0'])?.kind).toBe('run');
    expect(meldOf(['Kh.0', 'Ah.0', '2h.0'])?.wilds.length).toBe(1); // K-A-2 only with the 2 as wild for Q
    const full = ['Ah.0', '2h.0', '3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0', '9h.0', 'Th.0', 'Jh.0', 'Qh.0', 'Kh.0', 'Ah.1'];
    expect(meldOf(full)?.cards.length).toBe(14);
  });

  it('attaching keeps kind and suit/rank, a wild moves to an end, never two wilds', () => {
    const run = meldOf(['5d.0', '6d.0', 'Xr.0'])!; // wild stands for 7 (as high as possible)
    const moved = attachBur(run, ['7d.0'])!;
    expect(moved.cards.length).toBe(4);
    expect(moved.wilds.length).toBe(1);
    expect(moved.cards.slice().sort()).toEqual(['5d.0', '6d.0', '7d.0', 'Xr.0'].sort());
    expect(attachBur(run, ['2c.0'])).toBeNull();
    expect(attachBur(run, ['8c.0'])).toBeNull();
    const set = meldOf(['9h.0', '9c.0', '9s.0'])!;
    expect(attachBur(set, ['9h.1'])?.cards.length).toBe(4);
    expect(attachBur(set, ['8h.1'])).toBeNull();
    expect(attachBur(set, ['Xb.0'])?.wilds.length).toBe(1);
    // a natural 2 next to the ace joins cleanly
    expect(attachBur(meldOf(['3s.0', '4s.0', '5s.0'])!, ['2s.1'])?.wilds.length).toBe(0);
  });

  it('burraco classification and card values', () => {
    expect(cardValue('Xr.0')).toBe(30);
    expect(cardValue('2h.0')).toBe(20);
    expect(cardValue('Ah.0')).toBe(15);
    expect(cardValue('8h.0')).toBe(10);
    expect(cardValue('Kh.0')).toBe(10);
    expect(cardValue('7h.0')).toBe(5);
    expect(cardValue('3h.0')).toBe(5);
    const pulito = meldOf(RUN7)!;
    expect(burracoBonus(pulito)).toBe(200);
    const sporco = meldOf(['3h.0', '4h.0', 'Xr.0', '6h.0', '7h.0', '8h.0', '9h.0'])!;
    expect(isBurraco(sporco) && !isPulito(sporco)).toBe(true);
    expect(burracoBonus(sporco)).toBe(100);
    expect(burracoBonus(meldOf(['3h.0', '4h.0', '5h.0', '6h.0', '7h.0', '8h.0'])!)).toBe(0);
    expect(meldPoints(pulito)).toBe(5 * 5 + 10 * 2);
  });

  it('bot search finds long sets and runs with one wild', () => {
    const r = findBurMelds(['7h.0', '7h.1', '7c.0', '7s.0', '3d.0', '4d.0', 'Xr.0', 'Kc.0']);
    const sizes = r.melds.map((m) => m.cards.length).sort();
    expect(sizes).toEqual([3, 4]);
    for (const m of r.melds) expect(meldOf(m.cards)).not.toBeNull();
  });
});

describe('burraco engine', () => {
  it('deals 11 each, one pozzetto per side, one card up', () => {
    for (const n of [2, 3, 4]) {
      const s = fresh(n);
      conserve(s);
      expect(s.hands.every((h) => h.length === 11)).toBe(true);
      expect(s.pozzetti.length).toBe(n === 4 ? 2 : n);
      expect(s.pozzetti.every((p) => p.length === 11)).toBe(true);
      expect(s.discard.length).toBe(1);
      expect(burraco.teams!(n)).toEqual(n === 4 ? [[0, 2], [1, 3]] : null);
      expect(s.target).toBe(n === 4 ? 2005 : 1005);
    }
    expect(burraco.setup({ players: players(2), seed: 1, options: { target: 1505 } }).target).toBe(1505);
  });

  it('rejects illegal actions', () => {
    const s = fresh(2, 3);
    expect(() => burraco.apply(s, 1, { t: 'draw' })).toThrow();
    expect(() => burraco.apply(s, 0, { t: 'discard', card: s.hands[0][0] })).toThrow();
    expect(() => burraco.apply(s, 0, { t: 'nope' } as unknown as BurAction)).toThrow();
    const d = burraco.apply(s, 0, { t: 'draw' });
    expect(() => burraco.apply(d, 0, { t: 'draw' })).toThrow();
    expect(() => burraco.apply(d, 0, { t: 'pick' })).toThrow();
    expect(() => burraco.apply(d, 0, { t: 'meld', cards: d.hands[1].slice(0, 3) })).toThrow();
  });

  it('taking the pile takes all of it; a single taken card cannot be discarded this turn', () => {
    const s = fresh(2, 5);
    s.discard = ['3d.0', '7d.0', 'Jc.0'];
    const t = burraco.apply(s, 0, { t: 'pick' });
    expect(t.discard).toEqual([]);
    expect(t.hands[0].length).toBe(14);
    expect(t.step).toBe('play');
    const u = fresh(2, 5);
    const top = u.discard[0];
    const w = burraco.apply(u, 0, { t: 'pick' });
    expect(() => burraco.apply(w, 0, { t: 'discard', card: top })).toThrow();
    expect(burraco.apply(w, 0, { t: 'discard', card: w.hands[0][0] }).turn).toBe(1);
  });

  it('melds go to your side only; partners share them', () => {
    const s = playing(4, ['8h.0', '8c.0', 'Kd.0', 'Qd.0']);
    s.melds = [meld(['5h.0', '6h.0', '7h.0'], 2, 1), meld(['5c.0', '6c.0', '7c.0'], 1, 2)];
    s.nextId = 3;
    expect(burraco.apply(s, 0, { t: 'attach', meld: 1, cards: ['8h.0'] }).melds[0].cards.length).toBe(4);
    expect(() => burraco.apply(s, 0, { t: 'attach', meld: 2, cards: ['8c.0'] })).toThrow();
  });

  it('pozzetto al volo: emptying the hand by melding takes it at once and play goes on', () => {
    const s = playing(4, ['7h.0', '7c.0', '7d.0']);
    const t = burraco.apply(s, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] });
    expect(t.pozTaken[0]).toBe(true);
    expect(t.pozBy[0]).toBe(0);
    expect(t.hands[0].length).toBe(11);
    expect(t.pozzetti.length).toBe(1);
    expect(t.step).toBe('play');
    expect(t.turn).toBe(0);
    expect(t.lastAct?.poz).toBe(true);
  });

  it('pozzetto by discarding: taken now, played from the next turn', () => {
    const s = playing(2, ['Kd.0']);
    const t = burraco.apply(s, 0, { t: 'discard', card: 'Kd.0' });
    expect(t.pozTaken[0]).toBe(true);
    expect(t.hands[0].length).toBe(11);
    expect(t.turn).toBe(1);
    expect(t.step).toBe('draw');
    expect(t.phase).toBe('play');
  });

  it('after the pozzetto: keep two cards without a burraco, one with; closing needs a discard', () => {
    const s = playing(2, ['7h.0', '7c.0', '7d.0', 'Kd.0']);
    s.pozTaken[0] = true;
    expect(() => burraco.apply(s, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] })).toThrow();
    // with a burraco the player may go down to one card, but never to zero by melding
    s.melds = [meld(RUN7, 0, 1)];
    s.nextId = 2;
    expect(sideCanClose(s, 0)).toBe(true);
    const t = burraco.apply(s, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] });
    expect(t.hands[0]).toEqual(['Kd.0']);
    const all = playing(2, ['7h.0', '7c.0', '7d.0']);
    all.pozTaken[0] = true;
    all.melds = [meld(RUN7, 0, 1)];
    expect(() => burraco.apply(all, 0, { t: 'meld', cards: ['7h.0', '7c.0', '7d.0'] })).toThrow();
    const w = burraco.apply(t, 0, { t: 'discard', card: 'Kd.0' });
    expect(w.phase).toBe('handEnd');
    expect(w.last!.closer).toBe(0);
  });

  it('closing needs a burraco even with the pozzetto taken, and the pozzetto even with a burraco', () => {
    const a = playing(2, ['Kd.0']);
    a.pozTaken[0] = true;
    expect(() => burraco.apply(a, 0, { t: 'discard', card: 'Kd.0' })).toThrow();
    // with a burraco but no pozzetto the last discard takes the pozzetto instead of closing
    const b = playing(2, ['Kd.0']);
    b.melds = [meld(RUN7, 0, 1)];
    const t = burraco.apply(b, 0, { t: 'discard', card: 'Kd.0' });
    expect(t.phase).toBe('play');
    expect(t.pozTaken[0]).toBe(true);
  });

  it('scoring at closing: table, burraco bonuses, closing, pozzetto not taken, cards in hand', () => {
    const s = playing(2, ['Kd.0']);
    s.pozTaken[0] = true;
    s.pozzetti.pop();
    const sporco = ['Ts.0', 'Js.0', 'Qs.0', 'Ks.0', 'As.0', '8s.0', 'Xb.0'];
    s.melds = [meld(RUN7, 0, 1), meld(sporco, 0, 2), meld(['5c.0', '5d.0', '5s.0'], 1, 3)];
    s.hands[1] = ['Xr.1', '2c.1', 'Ac.1', '9c.1', '4c.1'];
    // keep the card multiset intact: remove the cards we invented from wherever they were
    const used = new Set([...RUN7, ...sporco, '5c.0', '5d.0', '5s.0', 'Kd.0', 'Xr.1', '2c.1', 'Ac.1', '9c.1', '4c.1']);
    s.stock = s.stock.filter((c) => !used.has(c));
    const t = burraco.apply(s, 0, { t: 'discard', card: 'Kd.0' });
    expect(t.phase).toBe('handEnd');
    const [us, them] = t.last!.teams;
    expect(us.melded).toBe(45 + (10 * 4 + 15 + 10 + 30));
    expect(us.pulito).toBe(1);
    expect(us.sporco).toBe(1);
    expect(us.burraco).toBe(300);
    expect(us.close).toBe(100);
    expect(us.pozzetto).toBe(0);
    expect(us.inHand).toBe(0);
    expect(us.total).toBe(us.melded + 300 + 100);
    expect(them.melded).toBe(15);
    expect(them.pozzetto).toBe(-100);
    expect(them.inHand).toBe(30 + 20 + 15 + 10 + 5);
    expect(them.total).toBe(15 - 100 - 80);
    expect(t.totals).toEqual([us.total, them.total]);
  });

  it('stock down to two cards ends the hand without a closing bonus; match to the target', () => {
    const s = playing(2, ['Kd.0', 'Qd.0']);
    s.stock = s.stock.slice(0, 2);
    s.totals = [1000, 0];
    s.melds = [meld(['9h.0', '9c.0', '9d.0'], 0, 1)];
    const t = burraco.apply(s, 0, { t: 'discard', card: 'Kd.0' });
    expect(t.phase).toBe('handEnd');
    expect(t.last!.closer).toBeNull();
    expect(t.last!.teams.every((x) => x.close === 0)).toBe(true);
    expect(t.last!.teams[0].pozzetto).toBe(-100);
    const u = burraco.step(t);
    if (t.totals[0] >= 1005 && t.totals[0] > t.totals[1]) expect(burraco.result(u)?.winners).toEqual([0]);
    else expect(u.phase).toBe('play');
  });

  it('a tie at the top above the target plays another hand', () => {
    const s = playing(2, ['Kd.0', 'Qd.0']);
    s.stock = s.stock.slice(0, 2);
    const t = burraco.apply(s, 0, { t: 'discard', card: 'Kd.0' });
    t.totals = [1200, 1200];
    const u = burraco.step(t);
    expect(u.phase).toBe('play');
    expect(u.handNo).toBe(2);
    expect(burraco.result(u)).toBeNull();
  });

  for (const n of [2, 3, 4]) {
    it(`${n} players: 60 bot games finish, conserve cards and close hands`, () => {
      let hands = 0, closes = 0, burs = 0, volo = 0, prev = '';
      for (let seed = 1; seed <= 60; seed++) {
        const { result, state } = simulate(burraco, {
          players: n, seed, maxSteps: 100000,
          check: (s) => {
            conserve(s);
            for (const m of s.melds) expect(meldOf(m.cards)).not.toBeNull();
            if (s.lastAct?.poz && s.lastAct.t !== 'discard') volo++;
            if (s.phase === 'handEnd' && prev !== 'handEnd') {
              if (s.last!.closer !== null) closes++;
              burs += s.last!.teams.reduce((a, x) => a + x.pulito + x.sporco, 0);
            }
            prev = s.phase;
          },
        });
        expect(result.winners.length).toBe(n === 4 ? 2 : 1);
        hands += state.handNo;
      }
      expect(hands).toBeGreaterThan(60);
      expect(closes / hands).toBeGreaterThan(0.3);
      expect(burs).toBeGreaterThan(hands);
      expect(volo).toBeGreaterThan(0);
    });
  }

  it('views never leak other hands, the stock or the pozzetti', () => {
    for (const n of [2, 3, 4]) {
      for (let seed = 1; seed <= 6; seed++) {
        // cards that have been face up (discards, table) are public knowledge even once back in a hand
        let seen = new Set<string>();
        let hand = 0;
        simulate(burraco, {
          players: n, seed, maxSteps: 100000,
          check: (s) => {
            if (s.handNo !== hand) { hand = s.handNo; seen = new Set(); }
            for (const c of [...s.discard, ...s.melds.flatMap((m) => m.cards)]) seen.add(c);
            if (s.phase !== 'play') return;
            for (let me = -1; me < n; me++) {
              const others = s.hands.filter((_, i) => i !== me).flat().filter((c) => !seen.has(c));
              const v = burraco.view(s, me);
              assertHidden(v, [...others, ...s.stock, ...s.pozzetti.flat()], `n${n} seat ${me}`);
              if (me >= 0) expect(v.hand.length).toBe(s.hands[me].length);
            }
          },
        });
      }
    }
  });

  it('bot beats a draw-and-discard-at-random player', () => {
    let wins = 0;
    const N = 40;
    for (let seed = 1; seed <= N; seed++) {
      let s = burraco.setup({ players: players(2), seed, options: { target: 1005 } });
      let r = seed;
      const rnd = () => ((r = (r * 1103515245 + 12345) >>> 0) / 4294967296);
      let guard = 0;
      while (!burraco.result(s) && guard++ < 100000) {
        if (burraco.pending(s)) { s = burraco.step(s); continue; }
        const seat = burraco.toAct(s)[0];
        const v = burraco.view(s, seat);
        if (seat === 0) s = burraco.apply(s, seat, botMove(v, seat));
        else if (v.step === 'draw') s = burraco.apply(s, seat, { t: 'draw' });
        else {
          const ok = v.hand.filter((c) => c !== v.noDiscard);
          let a: BurAction = { t: 'discard', card: ok[Math.floor(rnd() * ok.length)] };
          try { s = burraco.apply(s, seat, a); } catch { a = botMove(v, seat); s = burraco.apply(s, seat, a); }
        }
      }
      if (burraco.result(s)?.winners.includes(0)) wins++;
    }
    expect(wins / N).toBeGreaterThan(0.9);
  });
});
