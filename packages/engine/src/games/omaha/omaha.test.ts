import { describe, expect, it } from 'vitest';
import { omaha, OmahaState, OmahaAction, OmahaView, eval5, omahaScore, omahaBest, omahaPoints, omahaEquity } from './index';
import { holdem, legalFor, evalInts, evalCards, cardInt, handCat, potLimitMax } from '../holdem';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand, shuffle } from '../../core/rng';
import { frenchDeck } from '../../core/cards';
import { PlayerInfo } from '../../core/types';

const P = (n: number, humans = 0): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: i >= humans }));
const fresh = (n: number, seed = 1) => omaha.setup({ players: P(n), seed, options: {} });
const act = (s: OmahaState, a: OmahaAction) => omaha.apply(s, s.turn, a);
const L = (s: OmahaState) => legalFor(s, s.turn, 'pl')!;
const cards = (c: string) => c.split(' ');
const cat = (hole: string, board: string) => handCat(omahaScore(cards(hole), cards(board)));

function checkInvariants(s: OmahaState) {
  const all = [...s.deck, ...s.holes.flat(), ...s.board];
  if (all.length !== 52 || new Set(all).size !== 52) throw new Error(`cards not conserved (${all.length})`);
  const inPlay = s.phase === 'show' || s.phase === 'over' ? 0 : s.contrib.reduce((a, b) => a + b, 0);
  const chips = s.stacks.reduce((a, b) => a + b, 0) + inPlay;
  if (chips !== s.n * 1000) throw new Error(`chips not conserved: ${chips}`);
  if (s.stacks.some((x) => x < 0 || !Number.isInteger(x))) throw new Error('bad stack');
  if (s.holes.some((h, i) => h.length !== (s.inHand[i] ? 4 : 0))) throw new Error('hole cards');
  if (s.phase === 'bet' && (s.turn < 0 || s.folded[s.turn] || s.allIn[s.turn] || !s.inHand[s.turn])) throw new Error('bad turn');
  if (s.phase === 'bet') {
    const l = legalFor(s, s.turn, 'pl')!;
    if (l.canRaise && (l.maxTo > potLimitMax(s, s.turn) && l.maxTo > s.curBet + s.minRaise || l.minTo > l.maxTo)) throw new Error('raise bounds');
  }
}

/** Put chosen hole cards and board into a fresh hand (keeps the deck consistent). */
function rig(s: OmahaState, holes: Record<number, string[]>, board: string[]) {
  const used = new Set([...Object.values(holes).flat(), ...board]);
  const rest = frenchDeck(1, 0).filter((c) => !used.has(c));
  s.holes = s.holes.map((h, i) => holes[i] ?? (h.length ? [rest.pop()!, rest.pop()!, rest.pop()!, rest.pop()!] : []));
  s.deck = [...rest, ...board.slice().reverse()];
  return s;
}
const run = (s: OmahaState) => { while (omaha.pending(s) && s.phase === 'deal') s = omaha.step(s); return s; };

describe('omaha evaluator: exactly two hole cards and three board cards', () => {
  it('five-card evaluator agrees with the Hold’em evaluator', () => {
    let st = 99;
    for (let k = 0; k < 5000; k++) {
      const [d, ns] = shuffle(frenchDeck(1, 0), st); st = ns;
      const x = d.slice(0, 5).map(cardInt);
      expect(eval5(x[0], x[1], x[2], x[3], x[4])).toBe(evalInts(x));
    }
  });
  it('four suited hole cards and one on the board are not a flush', () => {
    expect(cat('Ah Kh Qh Jh', '2h 7c 9d 3s 4c')).toBe(0);
    expect(handCat(evalCards(cards('Ah Kh Qh Jh 2h 7c 9d 3s 4c')))).toBe(5); // what a Hold'em reading would say
  });
  it('a board flush needs two hole cards of the suit', () => {
    expect(cat('9c 9d 8s 7c', 'Ah Kh Qh Jh 2h')).toBe(1);
    expect(cat('Th 9c 8d 7s', 'Ah Kh Qh Jh 5c')).toBe(4); // one heart only: K-high straight, no flush
    expect(cat('Th 3h 8d 7s', 'Ah Kh Qh Jh 5c')).toBe(5); // two hearts: flush, but no royal (it would need Jh too)
    expect(cat('Th 9h 8d 7s', 'Ah Kh Qh Jh 5c')).toBe(8); // T9 of hearts + KQJ: king-high straight flush
    expect(cat('3h 2h 8d 7s', 'Ah Kh Qh 9c 5c')).toBe(5);
  });
  it('a board straight is not usable without two hole cards', () => {
    expect(cat('Ah Ad Kc Ks', '5c 6d 7h 8s 9c')).toBe(1);
    expect(cat('Ah Td Kc Ks', '5c 6d 7h 8s 9c')).toBe(1); // T alone cannot extend it: pair of kings
    expect(cat('Ah Td Jc Ks', '5c 6d 7h 8s 9c')).toBe(4); // JT + 987
    expect(cat('Ah 2d Kc Kd', '3c 4s 5h 9d Jc')).toBe(4); // wheel with A-2
  });
  it('board quads, trips and two pair play only three board cards', () => {
    expect(cat('Ah Kd Qc Js', '7c 7d 7h 7s 2c')).toBe(3); // trips, not quads
    expect(cat('Ah Ad Kc Qd', '7c 7d 7h 7s 2c')).toBe(6); // 777AA
    expect(cat('Ah 9d 8c 3s', 'Kc Kd 5h 5s 2c')).toBe(1); // only one board pair can play
    expect(cat('Ah Ad 8c 3s', 'Kc Kd 5h 5s 2c')).toBe(2); // AA KK
    expect(cat('5c Kh 8c 3s', 'Kc Kd 5h 5s 2c')).toBe(6); // KKK55 / 555KK
  });
  it('straight flush with exactly two', () => {
    expect(cat('9h 8h 2c 2d', '7h 6h 5h Ks Kc')).toBe(8);
    expect(cat('9h 2c 2d 2s', '7h 6h 5h 8h Kc')).toBe(1); // four hearts on board, one in hand: just a pair of deuces
  });
  it('best five are two hole and three board cards', () => {
    const hole = cards('9h 8h 2c 2d'), board = cards('7h 6h 5h Ks Kc');
    const b = omahaBest(hole, board);
    expect(b.filter((c) => hole.includes(c)).sort()).toEqual(['8h', '9h']);
    expect(b.filter((c) => board.includes(c)).sort()).toEqual(['5h', '6h', '7h']);
    expect(omahaScore(hole, cards('7h 6h 5h'))).toBe(omahaScore(hole, board)); // flop-only board works too
  });
});

describe('omaha pot limit', () => {
  it('pre-flop: raise up to the pot after calling', () => {
    let s = fresh(4, 3);
    expect(s.holes.every((h) => h.length === 4)).toBe(true);
    expect(L(s)).toMatchObject({ toCall: 20, canRaise: true, minTo: 40, maxTo: 70 });
    expect(() => act(s, { t: 'raise', to: 71 })).toThrow();
    s = act(s, { t: 'raise', to: 70 }); // pot is now 100
    expect(L(s)).toMatchObject({ toCall: 70, minTo: 120, maxTo: 240 });
    s = act(s, { t: 'call' }); // pot 170
    expect(s.turn).toBe(s.sbSeat);
    expect(L(s)).toMatchObject({ toCall: 60, minTo: 120, maxTo: 300 });
    s = act(s, { t: 'fold' });
    s = act(s, { t: 'call' }); // bb: pot 10 + 3 * 70 = 220
    expect(s.phase).toBe('deal');
    s = omaha.step(s);
    expect(L(s)).toMatchObject({ canCheck: true, minTo: 20, maxTo: 220 });
    s = act(s, { t: 'raise', to: 100 }); // pot 320
    expect(L(s)).toMatchObject({ toCall: 100, minTo: 200, maxTo: 520 });
  });
  it('heads-up: the button can raise to three big blinds', () => {
    const s = fresh(2, 7);
    expect(s.turn).toBe(s.button);
    expect(L(s)).toMatchObject({ toCall: 10, minTo: 40, maxTo: 60 });
  });
  it('the pot limit is capped by the stack (all-in for less is fine)', () => {
    const s = fresh(3, 2);
    s.stacks[s.turn] = 55;
    expect(L(s)).toMatchObject({ minTo: 40, maxTo: 55 });
    expect(act(s, { t: 'raise', to: 55 }).allIn[s.turn]).toBe(true);
    s.stacks[s.turn] = 30;
    expect(L(s)).toMatchObject({ minTo: 30, maxTo: 30 });
  });
  it('the engine view exposes pot-limit bounds; Hold’em stays no-limit', () => {
    const s = fresh(4, 3);
    expect(omaha.view(s, s.turn).legal).toMatchObject({ maxTo: 70 });
    const h = holdem.setup({ players: P(4), seed: 3, options: {} });
    expect(holdem.view(h, h.turn).legal).toMatchObject({ maxTo: 1000 });
    expect(h.holes.filter((x) => x.length).every((x) => x.length === 2)).toBe(true);
  });
});

describe('omaha showdown and side pots', () => {
  it('short all-in wins the main pot, the side pot goes to a real pair over a fake flush', () => {
    let s = fresh(3, 9);
    const btn = s.button, sb = s.sbSeat, bb = s.bbSeat;
    rig(s, { [sb]: cards('9s 9c 6d 5c'), [bb]: cards('Kc 8d 8s 3d'), [btn]: cards('Ah Qh Jh Th') }, cards('2h 7c 9d Ks 4c'));
    s.stacks[sb] = 30; // 40 in total
    s.stacks[bb] = 40; // 60 in total
    s.stacks[btn] = 60;
    expect(L(s)).toMatchObject({ maxTo: 60 });
    s = act(s, { t: 'raise', to: 60 }); // btn all-in
    s = act(s, { t: 'call' }); // sb all-in for 40
    s = act(s, { t: 'call' }); // bb all-in for 60
    s = run(s);
    expect(s.phase).toBe('show');
    expect(s.summary!.pots.map((p) => [p.amount, p.winners, p.cat])).toEqual([[120, [sb], 3], [40, [bb], 1]]);
    expect(s.summary!.cats[btn]).toBe(0);
    expect(s.stacks[sb]).toBe(120);
    expect(s.stacks[bb]).toBe(40);
    expect(s.stacks[btn]).toBe(0);
    expect(s.summary!.busted).toEqual([btn]);
    expect(s.summary!.best[sb].sort()).toEqual(cards('9s 9c 9d Ks 7c').sort());
    expect(omaha.view(s, bb).holes[btn]).toEqual(cards('Ah Qh Jh Th'));
  });
  it('split pot when both play the same two-plus-three hand', () => {
    let s = fresh(2, 5);
    const btn = s.button, bb = s.bbSeat;
    rig(s, { [btn]: cards('Ah Kd 2c 3c'), [bb]: cards('As Kc 2d 3d') }, cards('Qh Js Th 7s 4d'));
    s = act(s, { t: 'call' });
    s = act(s, { t: 'check' });
    for (let k = 0; k < 3; k++) {
      s = omaha.step(s);
      s = act(s, { t: 'check' });
      s = act(s, { t: 'check' });
    }
    expect(s.phase).toBe('show');
    expect(s.summary!.pots[0]).toMatchObject({ amount: 40, cat: 4 });
    expect(s.summary!.pots[0].winners.length).toBe(2);
    expect(s.stacks[btn]).toBe(1000);
    expect(s.stacks[bb]).toBe(1000);
  });
});

describe('omaha bots', () => {
  it('pre-flop points rank four-card hands sensibly', () => {
    const p = (h: string) => omahaPoints(cards(h));
    const order = ['Ah Ad Kh Kd', 'Ah Kh Qd Jd', 'Jh Ts 9h 8s', '9h 8h 7d 6d', 'Ah Ad 7c 2s', 'Ks 8d 4c 2h'];
    for (let i = 1; i < order.length; i++) expect(p(order[i - 1])).toBeGreaterThan(p(order[i]));
    expect(p('Ah As Ac Ad')).toBeLessThan(p('Ah Ad 7c 2s'));
  });
  it('equity uses Omaha hands: four hearts plus one on the board is not a flush', () => {
    const r = makeRand(4);
    const board = cards('2h 7c 9d Ks 4c');
    expect(omahaEquity(cards('Ah Qh Jh Th'), board, 1, 1500, r)).toBeLessThan(0.4);
    expect(omahaEquity(cards('Ah Qh 3c 3d'), cards('2h 7h 9h Ks 4c'), 1, 1500, r)).toBeGreaterThan(0.95);
    const aakk = omahaEquity(cards('Ah Ad Kh Kd'), [], 1, 3000, r);
    expect(aakk).toBeGreaterThan(0.64);
    expect(aakk).toBeLessThan(0.76);
  });
  it('a bot holding four hearts with one heart on the river does not value-bet a flush', () => {
    const s = fresh(2, 13);
    const btn = s.button;
    rig(s, { [btn]: cards('Ah Qh Jh Th') }, cards('2h 7c 9d Ks 4c'));
    let t = act(s, { t: 'call' });
    t = act(t, { t: 'check' });
    for (let k = 0; k < 3; k++) {
      t = omaha.step(t);
      t = act(t, { t: 'check' }); // bb checks
      if (k < 2) t = act(t, { t: 'check' });
    }
    expect(t.turn).toBe(btn);
    let bets = 0;
    for (let k = 0; k < 200; k++) {
      const a = omaha.bot(omaha.view(t, btn), btn, makeRand(k + 1));
      if (a.t === 'raise') bets++;
    }
    expect(bets / 200).toBeLessThan(0.3); // checks back, bluffing occasionally
  });
});

describe('omaha simulations', () => {
  for (const n of [2, 3, 4, 6, 9]) {
    it(`${n} players: bot matches finish, conserve cards and chips, respect the pot limit`, () => {
      const games = n <= 4 ? 40 : 20;
      for (let seed = 1; seed <= games; seed++) {
        const { result, state } = simulate(omaha, { players: n, seed, maxSteps: 60000, check: checkInvariants });
        expect(result.winners.length).toBe(1);
        expect(state.stacks[result.winners[0]]).toBe(n * 1000);
        expect(new Set(state.places).size).toBe(n);
      }
    }, 600_000);
  }

  it('views never leak hidden hole cards or the deck', () => {
    for (let seed = 1; seed <= 12; seed++) {
      simulate(omaha, {
        players: 6, seed, maxSteps: 60000,
        check: (s) => {
          for (let me = -1; me < 6; me++) {
            const hidden = s.holes.flatMap((h, i) => (i === me || (s.revealed[i] && !s.folded[i]) ? [] : h));
            const v = omaha.view(s, me);
            assertHidden(v, [...hidden, ...s.deck], `seat ${me}`);
            if (me >= 0 && s.inHand[me]) expect(v.holes[me]!.length).toBe(4);
          }
        },
      });
    }
  }, 600_000);

  it('plays a reasonable range: neither folds every raise nor calls them all', () => {
    let faced = 0, folded = 0, vpip = 0, decisions = 0;
    for (let seed = 1; seed <= 25; seed++) {
      simulate(omaha, {
        players: 5, seed, maxSteps: 60000,
        check: (s) => {
          if (s.phase !== 'bet' || s.street !== 0) return;
          const l = legalFor(s, s.turn, 'pl')!;
          const a = omaha.bot(omaha.view(s, s.turn), s.turn, makeRand(seed * 1000 + decisions));
          decisions++;
          if (a.t !== 'fold' && a.t !== 'check') vpip++;
          if (l.toCall > 0 && s.curBet > s.bb) { faced++; if (a.t === 'fold') folded++; }
        },
      });
    }
    expect(faced).toBeGreaterThan(50);
    expect(folded / faced).toBeLessThan(0.85);
    expect(folded / faced).toBeGreaterThan(0.2);
    expect(vpip / decisions).toBeGreaterThan(0.15);
    expect(vpip / decisions).toBeLessThan(0.7);
  }, 300_000);

  it('beats a random player heads-up', () => {
    const randomPolicy = (v: OmahaView, rand: () => number): OmahaAction => {
      const l = v.legal!;
      const opts: OmahaAction[] = [{ t: 'fold' }, l.canCheck ? { t: 'check' } : { t: 'call' }];
      if (l.canRaise) opts.push({ t: 'raise', to: l.minTo + Math.floor(rand() * (l.maxTo - l.minTo + 1)) });
      return opts[Math.floor(rand() * opts.length)];
    };
    let wins = 0;
    const games = 80;
    for (let seed = 1; seed <= games; seed++) {
      let s = omaha.setup({ players: P(2), seed, options: {} });
      const rand = makeRand(seed * 7919);
      while (!omaha.result(s)) {
        if (omaha.pending(s)) { s = omaha.step(s); continue; }
        const v = omaha.view(s, s.turn);
        s = omaha.apply(s, s.turn, s.turn === 0 ? omaha.bot(v, 0, rand) : randomPolicy(v, rand));
      }
      if (omaha.result(s)!.winners[0] === 0) wins++;
    }
    expect(wins / games).toBeGreaterThan(0.7);
  }, 300_000);
});
