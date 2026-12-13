import { describe, expect, it } from 'vitest';
import { IllegalAction } from '../../core/types';
import { ALPHABET, impiccato, MAX_MISSES } from './index';

const setup = (count = 1) => impiccato.setup({
  seed: 42,
  options: undefined,
  players: Array.from({ length: count }, (_, i) => ({ name: `Player ${i + 1}`, bot: false })),
});

describe('impiccato', () => {
  it('hides the answer from players and spectators and reveals all copies of a guessed letter', () => {
    const state = { ...setup(), word: 'TARTARUGA' };
    const letter = 'A';
    const next = impiccato.apply(state, 0, { type: 'guess', letter });
    for (const seat of [0, -1]) {
      const view = impiccato.view(next, seat);
      expect(view).not.toHaveProperty('word');
      expect(view).toMatchObject({
        answer: null,
        slots: Array.from(state.word, (ch) => ch === letter ? ch : null),
        misses: 0,
      });
    }
    expect(state.guesses).toEqual([]);
  });

  it('rotates turns and rejects invalid, repeated, and out-of-turn guesses', () => {
    const state = setup(2);
    const action = { type: 'guess', letter: 'A' } as const;
    expect(() => impiccato.apply(state, 1, action)).toThrow(IllegalAction);
    for (const letter of ['', 'AA', '1', 'a', 'é']) {
      expect(() => impiccato.apply(state, 0, { type: 'guess', letter })).toThrow(IllegalAction);
    }
    const next = impiccato.apply(state, 0, action);
    expect(impiccato.toAct(next)).toEqual([1]);
    expect(() => impiccato.apply(next, 1, action)).toThrow(IllegalAction);
    expect(impiccato.toAct(impiccato.apply(next, 1, { type: 'guess', letter: 'B' }))).toEqual([0]);
  });

  it('awards a shared win and reveals the answer when the word is solved', () => {
    const state = setup(3);
    const end = [...new Set(state.word)].reduce((s, letter) =>
      impiccato.apply(s, impiccato.toAct(s)[0], { type: 'guess', letter }), state);
    expect(impiccato.result(end)).toEqual({ coopWin: true, winners: [0, 1, 2] });
    expect(impiccato.view(end, 0).answer).toBe(state.word);
    expect(impiccato.toAct(end)).toEqual([]);
  });

  it('ends the round and reveals the answer on the sixth wrong guess', () => {
    const state = setup();
    const wrong = Array.from(ALPHABET).filter((letter) => !state.word.includes(letter)).slice(0, MAX_MISSES);
    const before = wrong.slice(0, -1).reduce((s, letter) => impiccato.apply(s, 0, { type: 'guess', letter }), state);
    expect(impiccato.result(before)).toBeNull();
    const end = impiccato.apply(before, 0, { type: 'guess', letter: wrong.at(-1)! });
    expect(impiccato.result(end)).toEqual({ coopWin: false, winners: [] });
    expect(impiccato.view(end, -1).answer).toBe(state.word);
    expect(impiccato.toAct(end)).toEqual([]);
    expect(() => impiccato.apply(end, 0, { type: 'guess', letter: state.word[0] })).toThrow(IllegalAction);
  });
});
