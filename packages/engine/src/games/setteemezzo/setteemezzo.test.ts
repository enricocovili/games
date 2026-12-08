import { describe, expect, it } from 'vitest';
import {
  setteemezzo, SmState, SmAction, SmView, handValue, mattaValue, isNatural, isBust, bankerWins, fmtPts, legalFor, TOP,
} from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand } from '../../core/rng';
import { italianDeck } from '../../core/cards';
import { PlayerInfo } from '../../core/types';

const P = (n: number, humans = 0): PlayerInfo[] => Array.from({ length: n }, (_, i) => ({ name: `P${i}`, bot: i >= humans }));
const fresh = (n: number, seed = 1) => setteemezzo.setup({ players: P(n, n), seed, options: setteemezzo.defaultOptions(n) });
const act = (s: SmState, a: SmAction) => setteemezzo.apply(s, s.turn, a);

/** Plain throws (not expect) so thousands of steps stay fast. */
function checkInvariants(s: SmState) {
  const cards = [...s.deck, ...s.cards.flat()];
  if (cards.length !== 40 || new Set(cards).size !== 40) throw new Error(`cards not conserved (${cards.length})`);
  const chips = s.chips.reduce((a, b) => a + b, 0) + s.bets.reduce((a, b) => a + b, 0);
  if (chips !== s.n * s.opts.start) throw new Error(`chips not conserved: ${chips}`);
  if (s.chips.some((x) => x < 0 || !Number.isInteger(x))) throw new Error('bad stack');
  if (s.phase === 'bet' || s.phase === 'play') {
    if (s.turn === s.banker || s.st[s.turn] !== 'wait') throw new Error('bad punter turn');
  }
  if (s.phase === 'bank' && s.turn !== s.banker) throw new Error('bad banker turn');
  if (s.phase === 'show' || s.phase === 'over') {
    if (s.bets.some((b) => b !== 0)) throw new Error('bets left on the table');
  }
  if (s.phase === 'show') {
    const sum = s.summary!.seats.reduce((a, o) => a + o.delta, 0);
    if (sum !== 0) throw new Error(`deltas do not add up: ${sum}`);
  }
}

/**
 * Fresh hand with chosen cards: first[i] is seat i's face-down card, then `draws` come off the deck in order.
 */
function rig(s: SmState, first: Record<number, string>, draws: string[]) {
  const used = new Set([...Object.values(first), ...draws]);
  const rest = italianDeck().filter((c) => !used.has(c));
  s.cards = s.cards.map((h, i) => (h.length ? [first[i] ?? rest.pop()!] : []));
  s.deck = [...rest, ...draws.slice().reverse()];
  return s;
}

describe('setteemezzo scoring', () => {
  it('card values, halves and the matta', () => {
    expect(handValue(['c7'])).toBe(14);
    expect(handValue(['c8', 's9', 'b10'])).toBe(3);
    expect(handValue(['c7', 's9'])).toBe(TOP);
    expect(handValue(['c5', 'c4'])).toBe(18);
    // matta takes the best value: 7 alone, 7 with a figure, ½ with a 7
    expect(handValue(['d10'])).toBe(14);
    expect(mattaValue(['d10'])).toBe(14);
    expect(handValue(['d10', 'c8'])).toBe(TOP);
    expect(mattaValue(['d10', 'c8'])).toBe(14);
    expect(handValue(['c7', 'd10'])).toBe(TOP);
    expect(mattaValue(['c7', 'd10'])).toBe(1);
    // with a 3 the matta can only be 4 (no 4½): total 7
    expect(handValue(['c3', 'd10'])).toBe(14);
    expect(mattaValue(['c3', 'd10'])).toBe(8);
    expect(handValue(['b8', 'c8', 's8', 'd10'])).toBe(TOP);
    // matta can't save a hand already over: counts ½ and busts
    expect(handValue(['c7', 's1', 'd10'])).toBe(17);
    expect(isBust(['c7', 's1', 'd10'])).toBe(true);
    expect(mattaValue(['c3'])).toBeNull();
    expect(fmtPts(15)).toBe('7½');
    expect(fmtPts(1)).toBe('½');
    expect(fmtPts(8)).toBe('4');
  });

  it('naturals are two-card 7½ only', () => {
    expect(isNatural(['c7', 'b9'])).toBe(true);
    expect(isNatural(['d10', 'b9'])).toBe(true);
    expect(isNatural(['s7', 'd10'])).toBe(true);
    expect(isNatural(['c3', 'c4', 'b9'])).toBe(false);
    expect(isNatural(['c7'])).toBe(false);
  });

  it('ties go to the banker; a punter natural beats a plain 7½', () => {
    expect(bankerWins(10, false, 10, false)).toBe(true);
    expect(bankerWins(10, false, 11, false)).toBe(false);
    expect(bankerWins(TOP, false, TOP, true)).toBe(false);
    expect(bankerWins(TOP, true, TOP, true)).toBe(true);
    expect(bankerWins(TOP, true, TOP, false)).toBe(true);
    expect(bankerWins(16, false, 2, false)).toBe(false);
  });
});

describe('setteemezzo hands', () => {
  it('order: punters left of the banker bet then play, banker last', () => {
    let s = fresh(3, 4);
    const b = s.banker;
    expect(s.phase).toBe('bet');
    expect(s.turn).toBe((b + 1) % 3);
    expect(s.cards.every((h) => h.length === 1)).toBe(true);
    expect(legalFor(s, s.turn)).toMatchObject({ minBet: 5, maxBet: 50 });
    expect(() => act(s, { t: 'card' })).toThrow();
    expect(() => act(s, { t: 'bet', amount: 4 })).toThrow();
    expect(() => act(s, { t: 'bet', amount: 51 })).toThrow();
    expect(() => setteemezzo.apply(s, b, { t: 'bet', amount: 10 })).toThrow();
    s = act(s, { t: 'bet', amount: 10 });
    expect(s.phase).toBe('play');
    expect(s.chips[(b + 1) % 3]).toBe(90);
    s = act(s, { t: 'stand' });
    expect(s.turn).toBe((b + 2) % 3);
    expect(s.phase).toBe('bet');
    s = act(s, { t: 'bet', amount: 20 });
    s = act(s, { t: 'stand' });
    expect(s.phase).toBe('bank');
    expect(s.turn).toBe(b);
    expect(s.revealed[b]).toBe(true);
  });

  it('a bust loses the bet immediately and reveals the card', () => {
    let s = fresh(2, 1);
    const b = s.banker, p = 1 - b;
    s = rig(s, { [p]: 'c5', [b]: 'c2' }, ['s4']);
    s = act(s, { t: 'bet', amount: 25 });
    s = act(s, { t: 'card' });
    expect(s.st[p]).toBe('bust');
    expect(s.chips[b]).toBe(125);
    expect(s.chips[p]).toBe(75);
    expect(s.bets[p]).toBe(0);
    // nobody left standing: the banker does not play
    expect(s.phase).toBe('show');
    expect(s.summary!.seats[p]).toMatchObject({ res: 'lose', delta: -25, bust: true });
    expect(s.summary!.seats[b].delta).toBe(25);
  });

  it('a busted punter shows the face-down card to everyone at once', () => {
    let s = fresh(3, 1);
    const b = s.banker, p1 = (b + 1) % 3, p2 = (b + 2) % 3;
    s = rig(s, { [p1]: 'c5', [p2]: 'c2', [b]: 's2' }, ['s4']);
    expect(setteemezzo.view(s, p2).cards[p1]).toEqual([null]);
    s = act(s, { t: 'bet', amount: 5 });
    s = act(s, { t: 'card' });
    expect(s.phase).toBe('bet');
    expect(setteemezzo.view(s, p2).cards[p1]).toEqual(['c5', 's4']);
    expect(setteemezzo.view(s, p1).cards[p2]).toEqual([null]);
  });

  it('ties go to the banker', () => {
    let s = fresh(2, 2);
    const b = s.banker, p = 1 - b;
    s = rig(s, { [p]: 'c5', [b]: 's5' }, ['c1', 's1']);
    s = act(s, { t: 'bet', amount: 10 });
    s = act(s, { t: 'card' }); // 6
    s = act(s, { t: 'stand' });
    s = act(s, { t: 'card' }); // banker 6
    s = act(s, { t: 'stand' });
    expect(s.phase).toBe('show');
    expect(s.summary!.seats[p]).toMatchObject({ res: 'lose', delta: -10, pts: 12 });
    expect(s.chips[b]).toBe(110);
  });

  it('a punter natural is paid double and auto-stands', () => {
    let s = fresh(2, 3);
    const b = s.banker, p = 1 - b;
    s = rig(s, { [p]: 'c7', [b]: 's6' }, ['b9', 'b1']);
    s = act(s, { t: 'bet', amount: 20 });
    s = act(s, { t: 'card' });
    expect(s.st[p]).toBe('stand');
    expect(s.phase).toBe('bank');
    s = act(s, { t: 'card' }); // banker 7, plain
    expect(s.phase).toBe('bank');
    s = act(s, { t: 'stand' });
    expect(s.summary!.seats[p]).toMatchObject({ res: 'win', delta: 40, natural: true });
    expect(s.chips[p]).toBe(140);
    expect(s.chips[b]).toBe(60);
  });

  it('a natural also beats a banker 7½ made with three cards', () => {
    let s = fresh(2, 3);
    const b = s.banker, p = 1 - b;
    s = rig(s, { [p]: 'c7', [b]: 's3' }, ['b9', 'b4', 'c8']);
    s = act(s, { t: 'bet', amount: 10 });
    s = act(s, { t: 'card' });
    s = act(s, { t: 'card' }); // 7
    s = act(s, { t: 'card' }); // 7½ in three cards: auto-stand
    expect(s.phase).toBe('show');
    expect(s.summary!.seats[p]).toMatchObject({ res: 'win', delta: 20 });
  });

  it('banker natural beats a punter natural', () => {
    let s = fresh(2, 5);
    const b = s.banker, p = 1 - b;
    s = rig(s, { [p]: 'c7', [b]: 'd10' }, ['b9', 'c8']);
    s = act(s, { t: 'bet', amount: 10 });
    s = act(s, { t: 'card' });
    s = act(s, { t: 'card' });
    expect(s.phase).toBe('show');
    expect(s.summary!.seats[b]).toMatchObject({ natural: true, pts: TOP });
    expect(s.summary!.seats[p]).toMatchObject({ res: 'lose', delta: -10 });
  });

  it('banker bust pays everyone still standing; the bank pays as far as it can', () => {
    let s = fresh(3, 6);
    const b = s.banker, p1 = (b + 1) % 3, p2 = (b + 2) % 3;
    s.chips[b] = 30;
    s = rig(s, { [p1]: 'c6', [p2]: 's9', [b]: 'b6' }, ['b8', 'c5', 'c4']);
    s = act(s, { t: 'bet', amount: 20 });
    s = act(s, { t: 'stand' });
    s = act(s, { t: 'bet', amount: 20 });
    s = act(s, { t: 'card' }); // figure + figure = 1
    s = act(s, { t: 'stand' });
    s = act(s, { t: 'card' }); // banker 6 + 5: bust
    expect(s.phase).toBe('show');
    expect(s.summary!.bankerBust).toBe(true);
    expect(s.summary!.seats[p1]).toMatchObject({ res: 'win', delta: 20, short: false });
    expect(s.summary!.seats[p2]).toMatchObject({ res: 'win', delta: 10, short: true });
    expect(s.summary!.broke).toBe(true);
    expect(s.chips[b]).toBe(0);
    expect(s.chips[p1]).toBe(120);
    expect(s.chips[p2]).toBe(110);
  });

  it('the bank rotates every hand, skipping broke players', () => {
    let s = fresh(4, 8);
    const b0 = s.banker;
    s.chips[(b0 + 1) % 4] = 0;
    s = { ...s, phase: 'show', summary: { seats: [], bankerBust: false, broke: false }, bets: [0, 0, 0, 0] };
    s = setteemezzo.step(s);
    expect(s.banker).toBe((b0 + 2) % 4);
    expect(s.st[(b0 + 1) % 4]).toBe('out');
    expect(s.cards[(b0 + 1) % 4]).toEqual([]);
    expect(s.handNo).toBe(2);
  });

  it('a short stack may bet everything it has', () => {
    let s = fresh(2, 9);
    s.chips[s.turn] = 3;
    expect(legalFor(s, s.turn)).toMatchObject({ minBet: 3, maxBet: 3 });
    s = act(s, { t: 'bet', amount: 3 });
    expect(s.chips[s.turn]).toBe(0);
  });

  it('match ends after the set number of hands; most chips wins', () => {
    const opts = { ...setteemezzo.defaultOptions(3), hands: 2 };
    const { result, state } = simulate(setteemezzo, { players: 3, seed: 11, options: opts });
    expect(state.handNo).toBeLessThanOrEqual(2);
    const best = Math.max(...state.chips);
    expect(result.winners.length).toBeGreaterThan(0);
    for (const w of result.winners) expect(state.chips[w]).toBe(best);
    expect(result.scores).toEqual(state.chips);
  });
});

describe('setteemezzo simulations', () => {
  for (const n of [2, 3, 4, 5, 6, 7, 8]) {
    it(`${n} players: 200 bot matches finish, conserve cards and chips`, () => {
      for (let seed = 1; seed <= 200; seed++) {
        const { result, state } = simulate(setteemezzo, { players: n, seed, check: checkInvariants });
        expect(result.winners.length).toBeGreaterThan(0);
        expect(state.handNo).toBeLessThanOrEqual(setteemezzo.defaultOptions(n).hands);
      }
    }, 120_000);
  }

  it('long matches with low stacks end when players go broke', () => {
    let early = 0;
    for (let seed = 1; seed <= 60; seed++) {
      const opts = { hands: 200, start: 30, minBet: 5, maxBet: 30 };
      const { state } = simulate(setteemezzo, { players: 3, seed, options: opts, check: checkInvariants });
      if (state.handNo < 200) {
        early++;
        expect(state.chips.filter((c) => c > 0).length).toBe(1);
      }
    }
    expect(early).toBeGreaterThan(30);
  });

  it('views never leak face-down cards or the deck', () => {
    for (const n of [2, 5, 8]) {
      for (let seed = 1; seed <= 30; seed++) {
        simulate(setteemezzo, {
          players: n, seed,
          check: (s) => {
            for (let me = -1; me < n; me++) {
              const hidden = s.cards.filter((h, i) => i !== me && h.length && !s.revealed[i]).map((h) => h[0]);
              assertHidden(setteemezzo.view(s, me), [...hidden, ...s.deck], `seat ${me}`);
            }
          },
        });
      }
    }
  });

  it('ends early when every human is broke', () => {
    let early = 0;
    for (let seed = 1; seed <= 80; seed++) {
      let s = setteemezzo.setup({ players: P(3, 1), seed, options: { hands: 100, start: 20, minBet: 5, maxBet: 20 } });
      const rand = makeRand(seed);
      while (!setteemezzo.result(s)) {
        if (setteemezzo.pending(s)) { s = setteemezzo.step(s); continue; }
        const seat = s.turn;
        const v = setteemezzo.view(s, seat);
        // the human always bets the most and draws to 6
        const a: SmAction = seat === 0
          ? (v.phase === 'bet' ? { t: 'bet', amount: v.legal!.maxBet } : handValue(v.cards[0] as string[]) < 12 && v.legal!.canCard ? { t: 'card' } : { t: 'stand' })
          : setteemezzo.bot(v, seat, rand);
        s = setteemezzo.apply(s, seat, a);
      }
      if (s.chips[0] === 0 && s.chips.filter((x) => x > 0).length > 1) {
        early++;
        expect(setteemezzo.result(s)!.winners).not.toContain(0);
      }
    }
    expect(early).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ bot strength */

type Policy = (v: SmView, seat: number, rand: () => number) => SmAction;
const randomPolicy: Policy = (v, _seat, rand) => {
  const L = v.legal!;
  if (v.phase === 'bet') return { t: 'bet', amount: L.minBet + Math.floor(rand() * (L.maxBet - L.minBet + 1)) };
  return L.canCard && rand() < 0.5 ? { t: 'card' } : { t: 'stand' };
};
/** Never draws: stands on the face-down card. */
const timid: Policy = (v) => (v.phase === 'bet' ? { t: 'bet', amount: v.legal!.maxBet } : { t: 'stand' });

function duel(n: number, other: Policy, games: number) {
  let wins = 0;
  for (let seed = 1; seed <= games; seed++) {
    let s = setteemezzo.setup({ players: P(n), seed, options: setteemezzo.defaultOptions(n) });
    const rand = makeRand(seed * 7919);
    while (!setteemezzo.result(s)) {
      if (setteemezzo.pending(s)) { s = setteemezzo.step(s); continue; }
      const seat = s.turn;
      const v = setteemezzo.view(s, seat);
      s = setteemezzo.apply(s, seat, seat === 0 ? setteemezzo.bot(v, seat, rand) : other(v, seat, rand));
    }
    if (setteemezzo.result(s)!.winners.includes(0)) wins++;
  }
  return wins / games;
}

describe('setteemezzo bot strength', () => {
  it('beats a random player heads-up', () => {
    expect(duel(2, randomPolicy, 400)).toBeGreaterThan(0.6);
  });
  it('beats a player who never draws heads-up', () => {
    expect(duel(2, timid, 400)).toBeGreaterThan(0.6);
  });
  it('beats random players at a 4-player table (wins far more than 1/4)', () => {
    expect(duel(4, randomPolicy, 300)).toBeGreaterThan(0.4);
  });
  it('stands at sensible totals', () => {
    let low = 0, high = 0, stands = 0;
    for (let seed = 1; seed <= 100; seed++) {
      simulate(setteemezzo, {
        players: 4, seed,
        check: (s) => {
          if (s.phase !== 'play' && s.phase !== 'bank') return;
          const a = setteemezzo.bot(setteemezzo.view(s, s.turn), s.turn, makeRand(seed));
          if (a.t !== 'stand') return;
          stands++;
          const v = handValue(s.cards[s.turn]);
          if (v <= 6) low++;
          if (v >= 10) high++;
        },
      });
    }
    expect(stands).toBeGreaterThan(200);
    expect(low / stands).toBeLessThan(0.1);
    expect(high / stands).toBeGreaterThan(0.6);
  });
});
