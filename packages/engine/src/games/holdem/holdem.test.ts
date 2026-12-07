import { describe, expect, it } from 'vitest';
import {
  holdem, HoldemState, HoldemAction, HoldemView, evalCards, handCat, buildPots, splitPot, bestFive, chen, equity, legalFor,
} from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';
import { frenchDeck } from '../../core/cards';
import { PlayerInfo } from '../../core/types';

const P = (n: number, humans = 0): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: i >= humans }));
const fresh = (n: number, seed = 1) => holdem.setup({ players: P(n), seed, options: {} });
const act = (s: HoldemState, a: HoldemAction) => holdem.apply(s, s.turn, a);

/** Plain throws (not expect) so 300 games × thousands of steps stay fast. */
function checkInvariants(s: HoldemState) {
  const cards = [...s.deck, ...s.holes.flat(), ...s.board];
  if (cards.length !== 52 || new Set(cards).size !== 52) throw new Error(`cards not conserved (${cards.length})`);
  const inPlay = s.phase === 'show' || s.phase === 'over' ? 0 : s.contrib.reduce((a, b) => a + b, 0);
  const chips = s.stacks.reduce((a, b) => a + b, 0) + inPlay;
  if (chips !== s.n * 1000) throw new Error(`chips not conserved: ${chips}`);
  if (s.stacks.some((x) => x < 0 || !Number.isInteger(x))) throw new Error('bad stack');
  if (s.phase === 'bet' && (s.turn < 0 || s.folded[s.turn] || s.allIn[s.turn] || !s.inHand[s.turn])) throw new Error('bad turn');
}

/** Put chosen hole cards and board into a fresh hand (keeps the deck consistent). */
function rig(s: HoldemState, holes: Record<number, string[]>, board: string[]) {
  const used = new Set([...Object.values(holes).flat(), ...board]);
  for (let i = 0; i < s.n; i++) if (s.holes[i].length && !holes[i]) holes[i] = [];
  const rest = frenchDeck(1, 0).filter((c) => !used.has(c));
  for (let i = 0; i < s.n; i++) if (s.holes[i].length && holes[i].length === 0) holes[i] = [rest.pop()!, rest.pop()!];
  s.holes = s.holes.map((_, i) => holes[i] ?? []);
  // board is popped from the end: flop first
  s.deck = [...rest, ...board.slice().reverse()];
  return s;
}

const run = (s: HoldemState) => { while (holdem.pending(s) && s.phase === 'deal') s = holdem.step(s); return s; };

describe('holdem evaluator', () => {
  const cat = (c: string) => handCat(evalCards(c.split(' ')));
  it('categories', () => {
    expect(cat('Ah Kd 7c 5s 3h 2d 9c')).toBe(0);
    expect(cat('Ah Ad 7c 5s 3h 2d 9c')).toBe(1);
    expect(cat('Ah Ad 7c 7s 3h 2d 9c')).toBe(2);
    expect(cat('Ah Ad Ac 7s 3h 2d 9c')).toBe(3);
    expect(cat('Ah 2d 3c 4s 5h Kd 9c')).toBe(4); // wheel
    expect(cat('Th Jd Qc Ks Ah 2d 3c')).toBe(4); // broadway
    expect(cat('2h 7h 9h Jh Kh 3d 3c')).toBe(5);
    expect(cat('Ah Ad Ac 7s 7h 2d 9c')).toBe(6);
    expect(cat('Ah Ad Ac As 7h 2d 9c')).toBe(7);
    expect(cat('Ah 2h 3h 4h 5h Kd 9c')).toBe(8); // steel wheel
    expect(cat('9s Ts Js Qs Ks As 2c')).toBe(8);
  });
  it('comparisons and kickers', () => {
    const e = (c: string) => evalCards(c.split(' '));
    expect(e('Ah 2d 3c 4s 5h Kd Qc')).toBeLessThan(e('2d 3c 4s 5h 6d Kc Qh')); // wheel < six-high straight
    expect(e('Ah Kd 7c 7s 3h 2d 9c')).toBeGreaterThan(e('Qh Jd 7c 7s 3h 2d 9c')); // kicker
    expect(e('Ah Ad Kc Ks Qh Qd 2c')).toBe(e('Ah Ad Kc Ks Qh 3d 2c')); // two pair: best kicker Q either way
    expect(e('Ah Ad Kc Ks Qh Qd 2c')).toBeGreaterThan(e('Ah Ad Kc Ks Jh 3d 2c'));
    expect(e('Kh Kd Kc 2s 2h 3d 3c')).toBeGreaterThan(e('Qh Qd Qc As Ah 3d 2c')); // full: trips first
    expect(e('Kh Kd Kc 2s 2h 2d 3c')).toBe(e('Kh Kd Kc 2s 2h 4d 3c')); // two trips -> KKK22
    expect(e('Ah 9h 7h 5h 3h Kd Kc')).toBeGreaterThan(e('Kh Qh Jh 9h 2h Ad Ac')); // flush high card
    expect(e('Ah Ad Ac As 2h 3d Kc')).toBeGreaterThan(e('Ah Ad Ac As 2h 3d Qc')); // quads kicker
    expect(e('7h 8d 9c Ts Jh 2d 2c')).toBe(e('7h 8d 9c Ts Jh 3d 4c'));
  });
  it('best five', () => {
    expect(bestFive('Ah 2h 3h 4h 5h Kd 9c'.split(' ')).sort()).toEqual('Ah 2h 3h 4h 5h'.split(' ').sort());
  });
  it('chen formula', () => {
    expect(chen(['Ah', 'As'])).toBe(20);
    expect(chen(['Kh', 'Ks'])).toBe(16);
    expect(chen(['Ah', 'Kh'])).toBe(12);
    expect(chen(['2h', '2s'])).toBe(5);
    expect(chen(['7h', '2s'])).toBeLessThanOrEqual(0);
  });
  it('equity is sensible', () => {
    const r = makeRand(5);
    expect(equity(['Ah', 'As'], [], 1, 2000, r)).toBeGreaterThan(0.8);
    expect(equity(['7h', '2s'], [], 1, 2000, r)).toBeLessThan(0.4);
    expect(equity(['Ah', 'Kh'], ['Qh', 'Jh', 'Th'], 3, 300, r)).toBe(1);
  });
});

describe('holdem pots', () => {
  it('side pots from contributions', () => {
    expect(buildPots([100, 300, 300], [false, false, false])).toEqual([
      { amount: 300, eligible: [0, 1, 2] },
      { amount: 400, eligible: [1, 2] },
    ]);
    // folded money stays in the pots, folded player not eligible
    expect(buildPots([50, 200, 100, 200], [true, false, false, false])).toEqual([
      { amount: 350, eligible: [1, 2, 3] },
      { amount: 200, eligible: [1, 3] },
    ]);
  });
  it('odd chips go to the first winner left of the button', () => {
    expect(splitPot(101, [1, 3], 2, 4)).toEqual([0, 50, 0, 51]);
    expect(splitPot(101, [1, 3], 0, 4)).toEqual([0, 51, 0, 50]);
    expect(splitPot(100, [0, 1, 2], 2, 4)).toEqual([34, 33, 33, 0]);
  });
});

describe('holdem betting', () => {
  it('blinds and order with 4 players', () => {
    const s = fresh(4, 3);
    expect(s.sbSeat).toBe((s.button + 1) % 4);
    expect(s.bbSeat).toBe((s.button + 2) % 4);
    expect(s.turn).toBe((s.button + 3) % 4);
    expect(s.bet[s.sbSeat]).toBe(10);
    expect(s.bet[s.bbSeat]).toBe(20);
    expect(legalFor(s, s.turn)).toMatchObject({ toCall: 20, canCheck: false, canRaise: true, minTo: 40, maxTo: 1000 });
  });

  it('heads-up: dealer posts small blind, acts first preflop and last after', () => {
    let s = fresh(2, 7);
    expect(s.sbSeat).toBe(s.button);
    expect(s.turn).toBe(s.button);
    s = act(s, { t: 'call' });
    expect(s.turn).toBe(s.bbSeat); // big blind option
    expect(legalFor(s, s.turn)!.canRaise).toBe(true);
    s = act(s, { t: 'check' });
    expect(s.phase).toBe('deal');
    s = holdem.step(s);
    expect(s.board.length).toBe(3);
    expect(s.turn).toBe(s.bbSeat);
    s = act(s, { t: 'check' });
    expect(s.turn).toBe(s.button);
  });

  it('min bet is the big blind, min raise is the last raise size', () => {
    let s = fresh(3, 2);
    s = act(s, { t: 'raise', to: 70 }); // raise of 50
    expect(legalFor(s, s.turn)!.minTo).toBe(120);
    expect(() => act(s, { t: 'raise', to: 119 })).toThrow();
    s = act(s, { t: 'raise', to: 120 });
    expect(legalFor(s, s.turn)!.minTo).toBe(170);
    s = act(s, { t: 'call' });
    s = act(s, { t: 'call' });
    expect(s.phase).toBe('deal');
    s = holdem.step(s);
    expect(legalFor(s, s.turn)).toMatchObject({ canCheck: true, minTo: 20 });
    expect(() => act(s, { t: 'raise', to: 10 })).toThrow();
    s = act(s, { t: 'raise', to: 20 });
    expect(legalFor(s, s.turn)!.minTo).toBe(40);
  });

  it('incomplete all-in raise does not reopen betting for players who already acted', () => {
    let s = fresh(3, 11);
    const btn = s.button, sb = s.sbSeat, bb = s.bbSeat;
    s.stacks[sb] = 120; // 130 in total with the posted blind
    expect(s.turn).toBe(btn);
    s = act(s, { t: 'raise', to: 100 }); // full raise of 80
    s = act(s, { t: 'raise', to: 130 }); // sb all-in: +30 only
    expect(s.allIn[sb]).toBe(true);
    expect(s.turn).toBe(bb);
    expect(legalFor(s, bb)!.canRaise).toBe(true); // bb had not acted yet
    s = act(s, { t: 'call' });
    expect(s.turn).toBe(btn);
    const L = legalFor(s, btn)!;
    expect(L.canRaise).toBe(false);
    expect(L.toCall).toBe(30);
    expect(() => act(s, { t: 'raise', to: 300 })).toThrow();
    s = act(s, { t: 'call' });
    expect(s.phase).toBe('deal');
  });

  it('two short all-ins adding up to a full raise do reopen betting', () => {
    let s = fresh(3, 11);
    const btn = s.button, sb = s.sbSeat, bb = s.bbSeat;
    s.stacks[sb] = 120; // to 130
    s.stacks[bb] = 170; // to 190
    s = act(s, { t: 'raise', to: 100 });
    s = act(s, { t: 'raise', to: 130 });
    s = act(s, { t: 'raise', to: 190 });
    expect(s.turn).toBe(btn);
    // nobody left to bet against: everyone else is all-in
    expect(legalFor(s, btn)!.canRaise).toBe(false);
    expect(legalFor(s, btn)!.toCall).toBe(90);
  });

  it('reopen with a fourth player still behind', () => {
    let s = fresh(4, 5);
    const btn = s.button, utg = s.turn, sb = s.sbSeat, bb = s.bbSeat;
    s.stacks[sb] = 120; // to 130
    s.stacks[bb] = 170; // to 190
    s = act(s, { t: 'raise', to: 100 }); // utg
    s = act(s, { t: 'call' }); // btn
    s = act(s, { t: 'raise', to: 130 }); // sb short
    s = act(s, { t: 'raise', to: 190 }); // bb short, cumulative +90 >= 80
    expect(s.turn).toBe(utg);
    expect(legalFor(s, utg)!.canRaise).toBe(true);
    s = act(s, { t: 'call' });
    expect(s.turn).toBe(btn);
    expect(legalFor(s, btn)!.canRaise).toBe(true);
  });

  it('everyone folds to one player: wins without showdown', () => {
    let s = fresh(3, 4);
    const bb = s.bbSeat;
    s = act(s, { t: 'fold' });
    s = act(s, { t: 'fold' });
    expect(s.phase).toBe('show');
    expect(s.summary!.showdown).toBe(false);
    expect(s.stacks[bb]).toBe(1010);
    expect(s.summary!.pots).toEqual([{ amount: 20, winners: [bb], cat: null }, { amount: 10, winners: [bb], cat: null, returned: true }]);
    expect(s.summary!.won[bb]).toBe(20);
    for (let i = 0; i < 3; i++) if (i !== bb) expect(holdem.view(s, i).holes[bb]).toBeNull();
    s = holdem.step(s);
    expect(s.handNo).toBe(2);
    checkInvariants(s);
  });

  it('side pots and showdown: shorter all-in wins the main pot only', () => {
    let s = fresh(3, 9);
    const btn = s.button, sb = s.sbSeat, bb = s.bbSeat;
    rig(s, { [sb]: ['Ah', 'Ad'], [bb]: ['Kh', 'Kd'], [btn]: ['Qh', 'Qd'] }, ['2c', '7s', '9d', '3c', '4s']);
    s.stacks[sb] = 90; // 100 total
    s.stacks[bb] = 280; // 300 total
    s.stacks[btn] = 300;
    s = act(s, { t: 'raise', to: 300 }); // btn all-in
    s = act(s, { t: 'call' }); // sb all-in for 100
    s = act(s, { t: 'call' }); // bb all-in for 300
    expect(s.phase).toBe('deal');
    s = run(s);
    expect(s.phase).toBe('show');
    expect(s.board).toEqual(['2c', '7s', '9d', '3c', '4s']);
    expect(s.stacks[sb]).toBe(300);
    expect(s.stacks[bb]).toBe(400);
    expect(s.stacks[btn]).toBe(0);
    expect(s.summary!.pots.map((p) => [p.amount, p.winners])).toEqual([[300, [sb]], [400, [bb]]]);
    expect(s.summary!.busted).toEqual([btn]);
    // all three showed
    expect(holdem.view(s, sb).holes[btn]).toEqual(['Qh', 'Qd']);
  });

  it('uncalled chips go back to the bettor', () => {
    let s = fresh(2, 9);
    const btn = s.button, bb = s.bbSeat;
    rig(s, { [btn]: ['2h', '7d'], [bb]: ['Ah', 'Ad'] }, ['Kc', 'Ks', '9d', '3c', '4s']);
    s.stacks[bb] = 80; // 100 total
    s = act(s, { t: 'raise', to: 500 });
    s = act(s, { t: 'call' });
    s = run(s);
    expect(s.phase).toBe('show');
    expect(s.stacks[bb]).toBe(200);
    expect(s.stacks[btn]).toBe(1000 - 500 + 400);
    expect(s.summary!.pots.find((p) => p.returned)!.amount).toBe(400);
  });

  it('split pot with odd chip', () => {
    let s = fresh(3, 21);
    const btn = s.button, sb = s.sbSeat, bb = s.bbSeat;
    rig(s, { [sb]: ['2h', '3d'], [bb]: ['2d', '3h'], [btn]: ['4h', '5d'] }, ['Ac', 'Kc', 'Qc', 'Jc', 'Tc']);
    s.bet[sb] = 11; s.contrib[sb] = 11; s.stacks[sb] = 989; // odd blind so the pot is odd
    s = act(s, { t: 'call' }); // btn 20
    s = act(s, { t: 'fold' }); // sb folds 11 -> pot 51
    s = act(s, { t: 'check' });
    for (let k = 0; k < 3; k++) {
      s = holdem.step(s);
      s = act(s, { t: 'check' });
      s = act(s, { t: 'check' });
    }
    expect(s.phase).toBe('show');
    expect(s.summary!.pots[0]).toMatchObject({ amount: 51, winners: [bb, btn].sort((a, b) => a - b), cat: 8 });
    // first winner left of the button is the big blind (sb folded)
    expect(s.stacks[bb]).toBe(1000 - 20 + 26);
    expect(s.stacks[btn]).toBe(1000 - 20 + 25);
    expect(s.stacks[sb]).toBe(989);
  });

  it('rejects illegal actions', () => {
    const s = fresh(4, 8);
    const other = (s.turn + 1) % 4;
    expect(() => holdem.apply(s, other, { t: 'fold' })).toThrow();
    expect(() => act(s, { t: 'check' })).toThrow();
    expect(() => act(s, { t: 'raise', to: 39 })).toThrow();
    expect(() => act(s, { t: 'raise', to: 1001 })).toThrow();
    expect(() => act(s, { t: 'raise', to: 50.5 })).toThrow();
    expect(() => act(s, { t: 'raise', to: '60' as unknown as number })).toThrow();
    expect(() => act(s, { t: 'shove' } as unknown as HoldemAction)).toThrow();
    expect(() => act(s, null as unknown as HoldemAction)).toThrow();
    let t = act(s, { t: 'call' });
    t = act(t, { t: 'call' });
    t = act(t, { t: 'call' });
    expect(() => act(t, { t: 'call' })).toThrow(); // big blind: nothing to call
    t = act(t, { t: 'check' });
    expect(t.phase).toBe('deal');
    expect(() => holdem.apply(t, 0, { t: 'check' })).toThrow();
    // all-in for less than a min raise is allowed
    const u = structuredClone(s);
    u.stacks[u.turn] = 30;
    expect(act(u, { t: 'raise', to: 30 }).allIn[u.turn]).toBe(true);
  });
});

describe('holdem simulations', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8, 9]) {
    it(`${n} players: 300 bot matches finish, conserve cards and chips`, () => {
      for (let seed = 1; seed <= 300; seed++) {
        const { result, state } = simulate(holdem, { players: n, seed, maxSteps: 60000, check: checkInvariants });
        expect(result.winners.length).toBe(1);
        expect(state.stacks[result.winners[0]]).toBe(n * 1000);
        expect([...result.scores!].sort((a, b) => b - a)[1]).toBe(0);
        expect(new Set(state.places).size).toBe(n);
      }
    }, 600_000);
  }

  it('views never leak hidden hole cards or the deck', () => {
    for (let seed = 1; seed <= 40; seed++) {
      simulate(holdem, {
        players: 6, seed,
        check: (s) => {
          for (let me = -1; me < 6; me++) {
            const hidden = s.holes.flatMap((h, i) => (i === me || (s.revealed[i] && !s.folded[i]) ? [] : h));
            assertHidden(holdem.view(s, me), [...hidden, ...s.deck], `seat ${me}`);
          }
        },
      });
    }
  });

  it('ends early when every human is busted', () => {
    let early = 0;
    for (let seed = 1; seed <= 30; seed++) {
      let s = holdem.setup({ players: P(4, 1), seed, options: {} });
      const rand = makeRand(seed);
      while (!holdem.result(s)) {
        if (holdem.pending(s)) { s = holdem.step(s); continue; }
        const seat = s.turn;
        s = holdem.apply(s, seat, holdem.bot(holdem.view(s, seat), seat, rand));
      }
      const r = holdem.result(s)!;
      if (s.stacks[0] === 0 && s.stacks.filter((x) => x > 0).length > 1) {
        early++;
        expect(r.winners[0]).toBe(s.stacks.indexOf(Math.max(...s.stacks)));
        expect(s.places![0]).toBeGreaterThan(1);
      }
    }
    expect(early).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ bot strength */

type Policy = (v: HoldemView, seat: number, rand: () => number) => HoldemAction;
const randomPolicy: Policy = (v, _seat, rand) => {
  const L = v.legal!;
  const opts: HoldemAction[] = [{ t: 'fold' }, L.canCheck ? { t: 'check' } : { t: 'call' }];
  if (L.canRaise) opts.push({ t: 'raise', to: L.minTo + Math.floor(rand() * (L.maxTo - L.minTo + 1)) });
  return opts[Math.floor(rand() * opts.length)];
};
const maniac: Policy = (v) => {
  const L = v.legal!;
  return L.canRaise ? { t: 'raise', to: L.maxTo } : L.canCheck ? { t: 'check' } : { t: 'call' };
};
const station: Policy = (v) => (v.legal!.canCheck ? { t: 'check' } : { t: 'call' });

function duel(n: number, other: Policy, games: number) {
  let wins = 0;
  for (let seed = 1; seed <= games; seed++) {
    let s = holdem.setup({ players: P(n), seed, options: {} });
    const rand = makeRand(seed * 7919);
    while (!holdem.result(s)) {
      if (holdem.pending(s)) { s = holdem.step(s); continue; }
      const seat = s.turn;
      const v = holdem.view(s, seat);
      const a = seat === 0 ? holdem.bot(v, seat, rand) : other(v, seat, rand);
      s = holdem.apply(s, seat, a);
    }
    if (holdem.result(s)!.winners[0] === 0) wins++;
  }
  return wins / games;
}

describe('holdem bot strength', () => {
  it('beats a random player heads-up', () => {
    expect(duel(2, randomPolicy, 200)).toBeGreaterThan(0.75);
  }, 120_000);
  it('beats a random player at a 4-player table (wins far more than 1/4)', () => {
    expect(duel(4, randomPolicy, 100)).toBeGreaterThan(0.45);
  }, 120_000);
  it('beats an always-all-in maniac heads-up', () => {
    // pure coin-flip variance: even a perfect equity-based caller wins only ~59% of these matches
    expect(duel(2, maniac, 400)).toBeGreaterThan(0.54);
  }, 120_000);
  it('beats a calling station heads-up', () => {
    expect(duel(2, station, 200)).toBeGreaterThan(0.6);
  }, 120_000);
  it('does not always fold to a raise', () => {
    let faced = 0, folded = 0;
    for (let seed = 1; seed <= 60; seed++) {
      simulate(holdem, {
        players: 4, seed,
        check: (s) => {
          if (s.phase !== 'bet') return;
          const L = legalFor(s, s.turn)!;
          if (L.toCall > 0 && s.curBet > s.bb) {
            faced++;
            if (holdem.bot(holdem.view(s, s.turn), s.turn, makeRand(seed + faced)).t === 'fold') folded++;
          }
        },
      });
    }
    expect(faced).toBeGreaterThan(100);
    expect(folded / faced).toBeLessThan(0.85);
    expect(folded / faced).toBeGreaterThan(0.2);
  }, 120_000);
});
