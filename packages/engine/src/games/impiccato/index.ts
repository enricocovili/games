import { nextRand } from '../../core/rng';
import { IllegalAction, type GameEngine } from '../../core/types';

const words = {
  animal: 'AQUILA BALENA CANGURO CASTORO CAVALLO DELFINO FARFALLA FORMICA GHEPARDO GIRAFFA IPPOPOTAMO LUCERTOLA ORSETTO PANTERA PINGUINO RINOCERONTE SCOIATTOLO TARTARUGA VOLPE ZEBRA',
  food: 'ALBICOCCA ARANCIA BASILICO BISCOTTO CASTAGNA CILIEGIA CIOCCOLATO FOCACCIA FRAGOLA GELATO LENTICCHIA MANDARINO MELANZANA MOZZARELLA NOCCIOLA PANETTONE PISTACCHIO POMODORO RICOTTA ZUCCHINA',
  nature: 'ARCOBALENO BRINA CASCATA COLLINA CRISTALLO DESERTO FOGLIA FORESTA GHIACCIAIO GINESTRA GIRASOLE LAVANDA MARMO MONTAGNA NUVOLA QUERCIA SORGENTE TEMPESTA TULIPANO VULCANO',
  music: 'ARMONICA BATTERIA CAMPANA CANZONE CHITARRA CLARINETTO CONTRABBASSO CORNAMUSA FISARMONICA FLAUTO MANDOLINO MARACAS MUSICA OCARINA PIANOFORTE SASSOFONO TAMBURO TROMBA VIOLINO XILOFONO',
  travel: 'AEROPORTO ALBERGO AUTOBUS BAGAGLIO BIGLIETTO BINARIO BICICLETTA BUSSOLA CROCIERA FUNIVIA GALLERIA GONDOLA MAPPA PASSAPORTO SEMAFORO STAZIONE TRAGHETTO TRAM VALIGIA VIADOTTO',
};

type Category = keyof typeof words;
const bank = (Object.keys(words) as Category[]).flatMap((category) =>
  words[category].split(' ').map((word) => ({ word, category })),
);

export const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
export const MAX_MISSES = 6;
export const MAX_WORD_LENGTH = 20;

export type ImpiccatoAction =
  | { type: 'chooseWord'; word: string }
  | { type: 'guessWord'; word: string }
  | { type: 'guess'; letter: string };

interface Guess {
  seat: number;
  letter: string | null;
  hit: boolean;
}

interface State {
  word: string | null;
  category: Category | null;
  setter: number | null;
  count: number;
  turn: number;
  guesses: Guess[];
  misses: number;
  outcome: 'win' | 'loss' | null;
}

export interface ImpiccatoView {
  phase: 'choose' | 'guess' | 'over';
  setter: number | null;
  slots: (string | null)[];
  category: Category | null;
  guesses: Guess[];
  misses: number;
  answer: string | null;
  solved: boolean;
}

export function normalizeWord(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const word = value.trim().normalize('NFC');
  if (word.length > MAX_WORD_LENGTH || !/^[a-zàèéìòóù]+$/i.test(word)) return null;
  return word.toUpperCase();
}

const foldAccents = (word: string) => word.normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function startRound(count: number, seed: number, setter = 0): State {
  const [draw] = nextRand(seed);
  const entry = count === 1 ? bank[Math.floor(draw * bank.length)] : { word: null, category: null };
  return { ...entry, count, setter: count === 1 ? null : setter, turn: setter, guesses: [], misses: 0, outcome: null };
}

export const impiccato: GameEngine<State, ImpiccatoAction, ImpiccatoView, undefined> = {
  id: 'impiccato',
  counts: [1, 2, 3, 4],
  coop: false,
  defaultOptions: () => undefined,

  setup({ players, seed }) {
    return startRound(players.length, seed);
  },

  rematch(s, { players, seed }) {
    const setter = ((s.setter ?? -1) + 1) % players.length;
    return startRound(players.length, seed, setter);
  },

  toAct: (s) => s.outcome ? [] : [s.turn],

  apply(s, seat, action) {
    if (s.outcome || seat !== s.turn) throw new IllegalAction('Not your turn');
    let turn = (seat + 1) % s.count;
    if (s.word === null) {
      if (action?.type !== 'chooseWord') throw new IllegalAction('Choose the secret word first');
      const word = normalizeWord(action.word);
      if (!word) throw new IllegalAction('Enter a single word using letters only');
      return { ...s, word, turn };
    }

    const answer = foldAccents(s.word);
    let letter: string | null = null;
    let hit: boolean;
    if (action?.type === 'guessWord') {
      const word = normalizeWord(action.word);
      if (!word) throw new IllegalAction('Enter a single word using letters only');
      hit = foldAccents(word) === answer;
    } else {
      if (action?.type !== 'guess' || typeof action.letter !== 'string' ||
          action.letter.length !== 1 || !ALPHABET.includes(action.letter)) {
        throw new IllegalAction('Choose a letter from A to Z');
      }
      letter = action.letter;
      if (s.guesses.some((guess) => guess.letter === letter)) throw new IllegalAction('Letter already guessed');
      hit = answer.includes(letter);
    }

    const guesses = [...s.guesses, { seat, letter, hit }];
    const misses = s.misses + Number(!hit);
    const solved = letter === null ? hit : Array.from(answer).every((ch) => guesses.some((guess) => guess.letter === ch));
    const outcome = solved ? 'win' : misses === MAX_MISSES ? 'loss' : null;
    if (turn === s.setter) turn = (turn + 1) % s.count;
    return { ...s, guesses, misses, outcome, turn };
  },

  pending: () => null,
  step: (s) => s,

  view(s, seat) {
    const guessed = new Set(s.guesses.map((guess) => guess.letter));
    const visible = s.outcome !== null || s.setter === seat;
    return {
      phase: s.outcome ? 'over' : s.word ? 'guess' : 'choose',
      setter: s.setter,
      slots: Array.from(s.word ?? '', (letter) => visible || guessed.has(foldAccents(letter)) ? letter : null),
      category: s.category,
      guesses: s.guesses,
      misses: s.misses,
      answer: s.outcome ? s.word : null,
      solved: s.outcome === 'win',
    };
  },

  result(s) {
    if (!s.outcome) return null;
    const winners = s.outcome === 'win'
      ? Array.from({ length: s.count }, (_, i) => i).filter((seat) => seat !== s.setter)
      : s.setter === null ? [] : [s.setter];
    return { winners };
  },

  bot(v, _seat, rand) {
    if (v.phase === 'choose') {
      return { type: 'chooseWord', word: bank[Math.floor(rand() * bank.length)].word };
    }
    // Sample from the most common remaining Italian letters without using the answer.
    const frequency = 'EAIONLRTSCUDPMVGHFBZQJKWXY';
    const tried = new Set(v.guesses.map((guess) => guess.letter));
    const choices = Array.from(frequency).filter((letter) => !tried.has(letter)).slice(0, 3);
    return { type: 'guess', letter: choices[Math.floor(rand() * choices.length)] };
  },
};
