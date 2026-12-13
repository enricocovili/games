import { describe, expect, it } from 'vitest';
import { IllegalAction } from '../../core/types';
import { ALPHABET, impiccato, MAX_MISSES, MAX_WORD_LENGTH } from './index';

const setupCtx = (count: number, seed = 42) => ({
  seed,
  options: undefined,
  players: Array.from({ length: count }, (_, i) => ({ name: `Player ${i + 1}`, bot: false })),
});

describe('impiccato', () => {
  it('starts a seeded random word immediately in solo play and hides the answer', () => {
    const state = impiccato.setup(setupCtx(1));
    expect(impiccato.view(state, 0)).toMatchObject({
      phase: 'guess', setter: null, answer: null, slots: Array(state.word!.length).fill(null),
    });
    expect(state.category).not.toBeNull();
    expect(impiccato.toAct(state)).toEqual([0]);
    expect(impiccato.rematch!(state, setupCtx(1, 21)).word).not.toBe(state.word);
  });

  it('asks the setter for a valid word and keeps it private from guessers and spectators', () => {
    const state = impiccato.setup(setupCtx(3));
    expect(impiccato.view(state, -1)).toMatchObject({ phase: 'choose', slots: [], answer: null });
    expect(impiccato.toAct(state)).toEqual([0]);
    expect(() => impiccato.apply(state, 1, { type: 'chooseWord', word: 'TARTARUGA' })).toThrow(IllegalAction);
    for (const word of ['', 'due parole', 'PAR0LA', 'a'.repeat(MAX_WORD_LENGTH + 1)]) {
      expect(() => impiccato.apply(state, 0, { type: 'chooseWord', word })).toThrow(IllegalAction);
    }

    const chosen = impiccato.apply(state, 0, { type: 'chooseWord', word: '  tartaruga  ' });
    expect(impiccato.view(chosen, 0).slots.join('')).toBe('TARTARUGA');
    expect(impiccato.toAct(chosen)).toEqual([1]);
    const next = impiccato.apply(chosen, 1, { type: 'guess', letter: 'A' });
    for (const seat of [1, 2, -1]) {
      const view = impiccato.view(next, seat);
      expect(view).not.toHaveProperty('word');
      expect(view).toMatchObject({
        phase: 'guess', answer: null, misses: 0,
        slots: Array.from('TARTARUGA', (ch) => ch === 'A' ? ch : null),
      });
    }
    expect(chosen.guesses).toEqual([]);
  });

  it('rotates guesses past the setter and charges exactly one error for a wrong whole word', () => {
    const state = impiccato.apply(impiccato.setup(setupCtx(3)), 0, { type: 'chooseWord', word: 'TARTARUGA' });
    const wrong = { type: 'guessWord', word: 'VOLPE' } as const;
    expect(() => impiccato.apply(state, 0, wrong)).toThrow(IllegalAction);
    expect(() => impiccato.apply(state, 2, wrong)).toThrow(IllegalAction);
    const next = impiccato.apply(state, 1, wrong);
    expect(impiccato.toAct(next)).toEqual([2]);
    expect(next.misses).toBe(1);
    expect(next.guesses).toEqual([{ seat: 1, letter: null, hit: false }]);
    expect(impiccato.view(next, 2).slots.every((slot) => slot === null)).toBe(true);

    const letter = { type: 'guess', letter: 'A' } as const;
    const third = impiccato.apply(next, 2, letter);
    expect(impiccato.toAct(third)).toEqual([1]);
    expect(() => impiccato.apply(third, 1, letter)).toThrow(IllegalAction);
  });

  it('accepts a whole-word solution without accents and rotates the setter for every new round', () => {
    const ctx = setupCtx(3);
    const state = impiccato.apply(impiccato.setup(ctx), 0, { type: 'chooseWord', word: 'caffe\u0300' });
    const partial = impiccato.apply(state, 1, { type: 'guess', letter: 'E' });
    expect(impiccato.view(partial, 1).slots.at(-1)).toBe('È');
    const solved = impiccato.apply(partial, 2, { type: 'guessWord', word: 'caffe' });
    expect(impiccato.result(solved)).toEqual({ winners: [1, 2] });
    expect(impiccato.view(solved, -1).answer).toBe('CAFFÈ');
    expect(impiccato.toAct(solved)).toEqual([]);
    let round = solved;
    for (const setter of [1, 2, 0]) {
      const newRound = impiccato.rematch!(round, ctx);
      expect(impiccato.toAct(newRound)).toEqual([setter]);
      expect(impiccato.view(newRound, -1)).toMatchObject({ phase: 'choose', slots: [], answer: null, misses: 0, guesses: [] });
      const next = impiccato.apply(newRound, setter, { type: 'chooseWord', word: 'MARE' });
      round = impiccato.apply(next, (setter + 1) % 3, { type: 'guessWord', word: 'MARE' });
    }
  });

  it('ends the round on the sixth mistake, including whole-word attempts', () => {
    const state = impiccato.apply(impiccato.setup(setupCtx(2)), 0, { type: 'chooseWord', word: 'TARTARUGA' });
    const wrong = Array.from(ALPHABET).filter((letter) => !state.word!.includes(letter)).slice(0, MAX_MISSES - 1);
    const before = wrong.reduce((s, letter) => impiccato.apply(s, 1, { type: 'guess', letter }), state);
    expect(impiccato.result(before)).toBeNull();
    const end = impiccato.apply(before, 1, { type: 'guessWord', word: 'SOLE' });
    expect(impiccato.result(end)).toEqual({ winners: [0] });
    expect(impiccato.view(end, -1).answer).toBe('TARTARUGA');
    expect(impiccato.toAct(end)).toEqual([]);
    expect(() => impiccato.apply(end, 1, { type: 'guess', letter: 'A' })).toThrow(IllegalAction);
  });
});
