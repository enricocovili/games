import { describe, expect, it } from 'vitest';
import {
  crazy8, C8State, C8Action, matches, legalPlays, points, handPoints, handSize, defaultTarget, botMove, bestSuit, MAX_PLAYS,
} from './index';
import { simulate, assertHidden } from '../../testing/sim';
import { makeRand, nextRand, shuffle } from '../../core/rng';
import { frenchDeck } from '../../core/cards';

const P = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `p${i}`, bot: false }));
const fresh = (n = 2, seed = 1, options = crazy8.defaultOptions(n)) => crazy8.setup({ players: P(n), seed, options });
/** A hand-built state: seat 0 to play on the 5 of hearts. */
const base = (over: Partial<C8State> = {}, n = 2): C8State => ({
  ...fresh(n), turn: 0, suit: 'h', discard: ['5h'],
  stock: ['2c', '3c', '4c', '6c', '7c', '9c', 'Tc', 'Jc', 'Qc', 'Kc'], ...over,
});
const DECK = frenchDeck().slice().sort().join();
const allCards = (s: C8State) => [...s.stock, ...s.discard, ...s.hands.flat()].sort().join();

describe('crazy8', () => {
  it('points: eights 50, figures 10, aces 1, others face value', () => {
    expect(points('8s')).toBe(50);
    expect(points('Kh')).toBe(10);
    expect(points('Qd')).toBe(10);
    expect(points('Jc')).toBe(10);
    expect(points('Ts')).toBe(10);
    expect(points('Ah')).toBe(1);
    expect(points('7c')).toBe(7);
    expect(handPoints(frenchDeck())).toBe(4 * (50 + 1 + 2 + 3 + 4 + 5 + 6 + 7 + 9 + 10 + 30));
  });

  it('setup: hand sizes by player count, a starter that is not an eight, all 52 cards', () => {
    for (const n of [2, 3, 4, 5, 6, 7]) {
      expect(crazy8.defaultOptions(n)).toEqual({ target: defaultTarget(n), draw: 'one' });
      for (let seed = 1; seed < 40; seed++) {
        const s = fresh(n, seed);
        expect(s.hands.every((h) => h.length === handSize(n))).toBe(true);
        expect(s.stock).toHaveLength(52 - handSize(n) * n - 1);
        expect(s.discard).toHaveLength(1);
        expect(s.discard[0][0]).not.toBe('8');
        expect(s.suit).toBe(s.discard[0][1]);
        expect(s.turn).toBe((s.dealer + 1) % n);
        expect(allCards(s)).toBe(DECK);
      }
    }
    expect(handSize(2)).toBe(5);
    expect(handSize(3)).toBe(7);
    expect(handSize(4)).toBe(7);
    expect(handSize(5)).toBe(5);
    expect(() => fresh(1)).toThrow();
    expect(() => fresh(8)).toThrow();
  });

  it('starter eight: buried in the stock and the next card turned', () => {
    let hits = 0;
    for (let seed = 1; seed < 600; seed++) {
      // replay the deal: dealer draw, then the shuffle; the starter would be the first card after the hands
      let rng = seed >>> 0;
      [, rng] = nextRand(rng);
      const [deck] = shuffle(frenchDeck(), rng);
      const k = handSize(3) * 3;
      const s = fresh(3, seed);
      expect(s.hands.flat()).toEqual(deck.slice(0, k));
      if (deck[k][0] !== '8') { expect(s.discard).toEqual([deck[k]]); continue; }
      hits++;
      expect(s.discard[0][0]).not.toBe('8');
      expect(s.stock).toContain(deck[k]);
      expect(s.stock[0]).not.toBe(deck[k]); // buried, not left on top
      if (deck[k + 1][0] !== '8') expect(s.discard).toEqual([deck[k + 1]]);
      expect(allCards(s)).toBe(DECK);
    }
    expect(hits).toBeGreaterThan(10);
  });

  it('matching: suit or rank; eights always; after an eight only the named suit', () => {
    expect(matches('2h', '5h', 'h')).toBe(true);
    expect(matches('5c', '5h', 'h')).toBe(true);
    expect(matches('6c', '5h', 'h')).toBe(false);
    expect(matches('8c', '5h', 'h')).toBe(true);
    expect(matches('Ks', '8h', 's')).toBe(true);
    expect(matches('Kh', '8h', 's')).toBe(false);
    expect(matches('8d', '8h', 's')).toBe(true);
    expect(legalPlays(['2h', '6c', '5d', '8s', 'Kc'], '5h', 'h')).toEqual(['2h', '5d', '8s']);
  });

  it('playing a card: discards, passes the turn, keeps the input untouched', () => {
    const s = base({ hands: [['2h', '6c', '9d'], ['Ac']] });
    const t = crazy8.apply(s, 0, { type: 'play', card: '2h' });
    expect(t.hands[0]).toEqual(['6c', '9d']);
    expect(t.discard).toEqual(['5h', '2h']);
    expect(t.turn).toBe(1);
    expect(t.suit).toBe('h');
    expect(s.hands[0]).toHaveLength(3);
    expect(s.discard).toEqual(['5h']);
    // rank match changes the suit
    expect(crazy8.apply(base({ hands: [['5c', '6c'], ['Ac']] }), 0, { type: 'play', card: '5c' }).suit).toBe('c');
    expect(() => crazy8.apply(s, 0, { type: 'play', card: '6c' })).toThrow(/match/);
    expect(() => crazy8.apply(s, 1, { type: 'play', card: 'Ac' })).toThrow(/turn/);
    expect(() => crazy8.apply(s, 0, { type: 'play', card: 'Ac' })).toThrow(/hand/);
    expect(() => crazy8.apply(s, 0, { type: 'nope' } as unknown as C8Action)).toThrow();
    expect(() => crazy8.apply(s, 0, null as unknown as C8Action)).toThrow();
    expect(() => crazy8.apply(s, 0, { type: 'pass' })).toThrow(/draw first/);
  });

  it('eights are wild and must name a valid suit, which is then in force', () => {
    const s = base({ hands: [['8c', '6c', '9d'], ['Ac', '2d']] });
    expect(() => crazy8.apply(s, 0, { type: 'play', card: '8c' })).toThrow(/suit/);
    expect(() => crazy8.apply(s, 0, { type: 'play', card: '8c', suit: 'x' as never })).toThrow(/suit/);
    expect(() => crazy8.apply(s, 0, { type: 'play', card: '8c', suit: 'r' as never })).toThrow(/suit/);
    expect(() => crazy8.apply(s, 0, { type: 'play', card: '8c', suit: 3 as never })).toThrow(/suit/);
    const t = crazy8.apply(s, 0, { type: 'play', card: '8c', suit: 'd' });
    expect(t.suit).toBe('d');
    expect(t.turn).toBe(1);
    expect(t.last).toEqual({ type: 'play', seat: 0, card: '8c', suit: 'd' });
    // the next player must follow diamonds (the club ace does not fit, nor does it match the eight's rank)
    expect(crazy8.view(t, 1).playable).toEqual(['2d']);
    expect(() => crazy8.apply(t, 1, { type: 'play', card: 'Ac' })).toThrow(/match/);
    // an eight may name its own suit
    expect(crazy8.apply(s, 0, { type: 'play', card: '8c', suit: 'c' }).suit).toBe('c');
  });

  it('draw one: a fitting card may be played or kept, otherwise the turn passes', () => {
    const s = base({ hands: [['Ac'], ['2d']], stock: ['Kh', '2c'] });
    const t = crazy8.apply(s, 0, { type: 'draw' });
    expect(t.phase).toBe('drawn');
    expect(t.drawn).toBe('Kh');
    expect(t.turn).toBe(0);
    expect(crazy8.view(t, 0).playable).toEqual(['Kh']);
    expect(crazy8.view(t, 1).drawn).toBeNull();
    expect(() => crazy8.apply(t, 0, { type: 'draw' })).toThrow();
    expect(() => crazy8.apply(t, 0, { type: 'play', card: 'Ac' })).toThrow(/drawn/);
    const p = crazy8.apply(t, 0, { type: 'play', card: 'Kh' });
    expect(p.turn).toBe(1);
    expect(p.phase).toBe('play');
    const k = crazy8.apply(t, 0, { type: 'pass' });
    expect(k.turn).toBe(1);
    expect(k.hands[0]).toEqual(['Ac', 'Kh']);
    expect(k.last).toEqual({ type: 'pass', seat: 0, kept: true });
    // unplayable draw: straight to the next player
    const u = crazy8.apply(base({ hands: [['Ac'], ['2d']], stock: ['2c', 'Kh'] }), 0, { type: 'draw' });
    expect(u.turn).toBe(1);
    expect(u.phase).toBe('play');
    expect(u.last).toEqual({ type: 'draw', seat: 0, n: 1, kept: false });
    expect(u.drewOn[0]).toBe('h');
    // drawing is allowed even with a playable card in hand
    const v = crazy8.apply(base({ hands: [['2h'], ['2d']] }), 0, { type: 'draw' });
    expect(v.hands[0]).toHaveLength(2);
  });

  it('draw until: keeps drawing until a card fits', () => {
    const opts = { target: 100, draw: 'until' as const };
    const s = base({ opts, hands: [['Ac'], ['2d']], stock: ['2c', '3c', '4s', 'Qh', 'Kh'] });
    const t = crazy8.apply(s, 0, { type: 'draw' });
    expect(t.last).toEqual({ type: 'draw', seat: 0, n: 4, kept: true });
    expect(t.drawn).toBe('Qh');
    expect(t.hands[0]).toEqual(['Ac', '2c', '3c', '4s', 'Qh']);
    expect(t.stock).toEqual(['Kh']);
    expect(crazy8.view(t, 0).drawMode).toBe('until');
    // an eight stops the draw too
    const e = crazy8.apply(base({ opts, hands: [['Ac'], ['2d']], stock: ['2c', '8d', 'Kh'] }), 0, { type: 'draw' });
    expect(e.drawn).toBe('8d');
    // nothing fits: draws everything and passes
    const n = crazy8.apply(base({ opts, hands: [['Ac'], ['2d']], stock: ['2c', '3c'] }), 0, { type: 'draw' });
    expect(n.last).toEqual({ type: 'draw', seat: 0, n: 2, kept: false });
    expect(n.turn).toBe(1);
  });

  it('empty stock: the discards are shuffled back, the top card stays', () => {
    const s = base({ hands: [['Ac'], ['2d']], stock: [], discard: ['2c', '3c', '5h'] });
    expect(crazy8.view(s, 0).canDraw).toBe(true);
    const t = crazy8.apply(s, 0, { type: 'draw' });
    expect(t.reshuffles).toBe(1);
    expect(t.discard).toEqual(['5h']);
    expect(t.hands[0]).toHaveLength(2);
    expect(t.stock).toHaveLength(1);
    expect(t.last).toMatchObject({ type: 'draw', reshuffled: true });
  });

  it('nothing to draw: play if you can, else pass; a full round of passes blocks the hand', () => {
    const empty = { stock: [], discard: ['5h'] };
    // can play: must play
    const c = base({ ...empty, hands: [['2h', 'Kc'], ['2d']] });
    expect(crazy8.view(c, 0).canDraw).toBe(false);
    expect(() => crazy8.apply(c, 0, { type: 'draw' })).toThrow(/nothing to draw/);
    expect(() => crazy8.apply(c, 0, { type: 'pass' })).toThrow(/can play/);
    // nobody can play: blocked, lowest count wins the difference
    let s = base({ ...empty, hands: [['Kc', 'Qc'], ['2d', '3s']] });
    s = crazy8.apply(s, 0, { type: 'pass' });
    expect(s.last).toEqual({ type: 'pass', seat: 0, kept: false });
    expect(s.stuck).toBe(1);
    expect(s.phase).toBe('play');
    s = crazy8.apply(s, 1, { type: 'pass' });
    expect(s.phase).toBe('handEnd');
    expect(s.summary).toMatchObject({ winner: 1, blocked: true, points: [20, 5], gained: 15 });
    expect(s.totals).toEqual([0, 15]);
    // a tie for lowest scores nothing
    let tie = base({ ...empty, hands: [['Kc'], ['Qd']] });
    tie = crazy8.apply(crazy8.apply(tie, 0, { type: 'pass' }), 1, { type: 'pass' });
    expect(tie.summary).toMatchObject({ winner: -1, blocked: true, gained: 0 });
    expect(tie.totals).toEqual([0, 0]);
  });

  it('a play resets the blocked count', () => {
    let s = base({ stock: [], discard: ['5h'], hands: [['Kc', 'Qc'], ['2h', '3s'], ['9c']] }, 3);
    s = crazy8.apply(s, 0, { type: 'pass' });
    expect(s.stuck).toBe(1);
    s = crazy8.apply(s, 1, { type: 'play', card: '2h' });
    expect(s.stuck).toBe(0);
    expect(crazy8.view(s, 2).canDraw).toBe(true);
  });

  it('going out wins the hand and scores the other hands; next hand dealt by the next dealer', () => {
    const s = base({ hands: [['Kh'], ['8c', 'Qs', 'Ad', '7c']] }, 2);
    let t = crazy8.apply(s, 0, { type: 'play', card: 'Kh' });
    expect(t.phase).toBe('handEnd');
    expect(crazy8.toAct(t)).toEqual([]);
    expect(crazy8.result(t)).toBeNull();
    expect(crazy8.pending(t)).toBeTruthy();
    expect(t.summary).toEqual({ winner: 0, blocked: false, points: [0, 68], gained: 68, hands: [[], ['8c', 'Qs', 'Ad', '7c']] });
    expect(t.totals).toEqual([68, 0]);
    expect(crazy8.view(t, 1).summary!.hands![1]).toEqual(['8c', 'Qs', 'Ad', '7c']);
    expect(() => crazy8.apply(t, 1, { type: 'draw' })).toThrow();
    t = crazy8.step(t);
    expect(t.phase).toBe('play');
    expect(t.handNo).toBe(s.handNo + 1);
    expect(t.dealer).toBe((s.dealer + 1) % 2);
    expect(t.turn).toBe((t.dealer + 1) % 2);
    expect(t.summary!.hands).toBeNull();
    expect(t.hands.every((h) => h.length === 5)).toBe(true);
    expect(allCards(t)).toBe(DECK);
  });

  it('the match ends when someone reaches the target; highest total wins', () => {
    const s = base({ totals: [90, 40], hands: [['Kh'], ['Qs']] });
    let t = crazy8.apply(s, 0, { type: 'play', card: 'Kh' });
    expect(t.totals).toEqual([100, 40]);
    t = crazy8.step(t);
    expect(t.phase).toBe('over');
    expect(crazy8.result(t)).toEqual({ winners: [0], scores: [100, 40], detail: { target: 100, hands: 1 } });
    expect(crazy8.view(t, 1).summary!.hands).toEqual([[], ['Qs']]);
    // custom target
    const c = fresh(2, 3, { target: 30, draw: 'one' });
    expect(c.opts.target).toBe(30);
    expect(fresh(2, 3, { target: -4, draw: 'x' as never }).opts).toEqual({ target: 100, draw: 'one' });
  });

  it('safety cap: an endless hand is scored as blocked', () => {
    const s = base({ handPlays: MAX_PLAYS - 1, hands: [['Ac', 'Kc'], ['2d']] });
    const t = crazy8.apply(s, 0, { type: 'draw' });
    expect(t.phase).toBe('handEnd');
    expect(t.summary!.blocked).toBe(true);
  });

  it('view: own hand only, nothing hidden leaks, everything revealed at hand end', () => {
    for (const n of [2, 4, 7]) {
      const s = fresh(n, 50 + n);
      for (let seat = -1; seat < n; seat++) {
        const v = crazy8.view(s, seat);
        const json = JSON.stringify(v);
        expect(json).not.toMatch(/"rng"|"stock"|"hands"/);
        const hidden = [...s.stock, ...s.hands.filter((_, i) => i !== seat).flat()];
        assertHidden(v, hidden, `seat ${seat}`);
        expect(v.hand).toEqual(seat >= 0 ? s.hands[seat] : []);
        expect(v.handCounts).toEqual(s.hands.map(() => handSize(n)));
        expect(v.stockCount).toBe(s.stock.length);
        expect(v.summary).toBeNull();
        if (seat !== s.turn) expect(v.playable).toEqual([]);
      }
    }
    // a drawn card is visible to its owner only
    const d = crazy8.apply(base({ hands: [['Ac'], ['2d']], stock: ['Kh', '2c'] }), 0, { type: 'draw' });
    assertHidden(crazy8.view(d, 1), ['Kh', 'Ac', '2c'], 'opponent after draw');
    assertHidden(crazy8.view(d, -1), ['Kh', 'Ac', '2d', '2c'], 'spectator after draw');
  });

  it('privacy holds through whole bot games', () => {
    for (let seed = 1; seed <= 20; seed++) {
      simulate(crazy8, {
        players: 3, seed,
        check: (s) => {
          if (s.phase !== 'play' && s.phase !== 'drawn') return;
          for (let seat = -1; seat < s.n; seat++) {
            assertHidden(crazy8.view(s, seat), [...s.stock, ...s.hands.filter((_, i) => i !== seat).flat()], `seed ${seed} seat ${seat}`);
          }
        },
      });
    }
  });

  it('bot: plays a legal card, keeps eights, draws or passes when stuck', () => {
    // plain card fits: keeps the eight
    const v0 = crazy8.view(base({ hands: [['8s', '2h', '9c', 'Tc'], ['Ac', '2c', '3c', '4c', '5c']] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v0, makeRand(i))).toEqual({ type: 'play', card: '2h' });
    // only the eight fits: plays it and names the suit it holds most of
    const v1 = crazy8.view(base({ hands: [['8s', '9c', 'Tc', '2d'], ['Ac', '2c', '3c', '4c', '5c']] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v1, makeRand(i))).toEqual({ type: 'play', card: '8s', suit: 'c' });
    // nothing fits: draw; nothing to draw: pass
    const v2 = crazy8.view(base({ hands: [['9c'], ['Ac', '2c']] }), 0);
    expect(botMove(v2, makeRand(1))).toEqual({ type: 'draw' });
    const v3 = crazy8.view(base({ stock: [], hands: [['9c'], ['Ac', '2c']] }), 0);
    expect(botMove(v3, makeRand(1))).toEqual({ type: 'pass' });
    // drawn an eight with a big hand and no threat: keeps it
    const d = crazy8.apply(base({ hands: [['9c', 'Tc', 'Jc', 'Qd'], ['Ac', '2c', '3c', '4c', '5c']], stock: ['8d'] }), 0, { type: 'draw' });
    expect(botMove(crazy8.view(d, 0), makeRand(1))).toEqual({ type: 'pass' });
    // prefers the suit it is long in
    const v4 = crazy8.view(base({ hands: [['5c', '2h', 'Tc', 'Jc'], ['Ac', '2c', '3c', '4c', '5d']] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v4, makeRand(i))).toEqual({ type: 'play', card: '5c' });
  });

  it('bot: moves the suit away from a player about to go out', () => {
    // next player has one card and was seen drawing on spades
    const v = crazy8.view(base({ hands: [['2h', '5s', 'Kd'], ['Ac']], drewOn: [null, 's'] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(v, makeRand(i))).toEqual({ type: 'play', card: '5s' });
    // with only same-suit plain plays, an eight switches the suit (to the one the player lacks)
    const w = crazy8.view(base({ hands: [['2h', '8c', 'Kd'], ['Ac']], drewOn: [null, 's'] }), 0);
    for (let i = 0; i < 20; i++) expect(botMove(w, makeRand(i))).toEqual({ type: 'play', card: '8c', suit: 's' });
    expect(bestSuit(['2c', '3c', '4d'], makeRand(1))).toBe('c');
    expect(bestSuit(['2c', '4d'], makeRand(1), 'd')).toBe('d');
  });

  for (const n of [2, 3, 4, 5, 6, 7]) {
    for (const draw of ['one', 'until'] as const) {
      const N = draw === 'one' ? (n === 2 ? 200 : 80) : 40;
      it(`${n} players, draw ${draw}: ${N} seeded bot matches finish and conserve cards`, () => {
        let total = 0, hands = 0, reshuffled = 0, blocked = 0;
        for (let seed = 1; seed <= N; seed++) {
          const { result, state, steps } = simulate(crazy8, {
            players: n, seed, maxSteps: 60000, options: { target: defaultTarget(n), draw },
            check: (s) => {
              if (allCards(s) !== DECK) throw new Error(`seed ${seed}: cards not conserved`);
              const top = s.discard[s.discard.length - 1];
              if (top[0] !== '8' && top[1] !== s.suit) throw new Error(`seed ${seed}: suit out of step`);
              if ((s.phase === 'play' || s.phase === 'drawn') && s.hands.some((h) => h.length === 0)) throw new Error(`seed ${seed}: empty hand in play`);
              if (s.phase === 'drawn' && !s.hands[s.turn].includes(s.drawn!)) throw new Error(`seed ${seed}: drawn card lost`);
              if (s.phase === 'handEnd' && s.summary!.blocked) blocked++;
            },
          });
          const hi = Math.max(...state.totals);
          expect(hi).toBeGreaterThanOrEqual(defaultTarget(n));
          expect(result.winners).toEqual(state.totals.map((p, i) => (p === hi ? i : -1)).filter((i) => i >= 0));
          total += steps;
          hands += state.handNo;
          if (state.reshuffles) reshuffled++;
        }
        console.log(`crazy8 ${n}p ${draw}: avg ${(total / N).toFixed(0)} steps, ${(hands / N).toFixed(1)} hands/match, ${blocked} blocked hands, ${reshuffled}/${N} reshuffled`);
      });
    }
  }

  it('bot beats random play most of the time', () => {
    let wins = 0;
    const N = 200;
    for (let seed = 1; seed <= N; seed++) {
      let s = fresh(2, seed);
      const rnd = makeRand(seed * 7919);
      const suits = ['h', 'd', 'c', 's'] as const;
      while (!crazy8.result(s)) {
        if (crazy8.pending(s)) { s = crazy8.step(s); continue; }
        const seat = crazy8.toAct(s)[0];
        const v = crazy8.view(s, seat);
        let a: C8Action;
        if (seat === 0) a = crazy8.bot(v, seat, rnd);
        else if (v.phase === 'drawn') a = rnd() < 0.5 ? { type: 'pass' } : { type: 'play', card: v.drawn!, suit: suits[Math.floor(rnd() * 4)] };
        else {
          const ok = v.hand.filter((c) => v.playable.includes(c));
          const c = ok[Math.floor(rnd() * ok.length)];
          a = c ? { type: 'play', card: c, suit: suits[Math.floor(rnd() * 4)] } : v.canDraw ? { type: 'draw' } : { type: 'pass' };
        }
        s = crazy8.apply(s, seat, a);
      }
      if (crazy8.result(s)!.winners.includes(0)) wins++;
    }
    console.log('crazy8 bot vs random', wins / N);
    expect(wins / N).toBeGreaterThan(0.6);
  });
});
