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

export type ImpiccatoAction = { type: 'guess'; letter: string };

interface Guess {
  seat: number;
  letter: string;
  hit: boolean;
}

interface State {
  word: string;
  category: Category;
  count: number;
  turn: number;
  guesses: Guess[];
  misses: number;
  outcome: 'win' | 'loss' | null;
}

export interface ImpiccatoView {
  slots: (string | null)[];
  category: Category;
  guesses: Guess[];
  misses: number;
  answer: string | null;
}

export const impiccato: GameEngine<State, ImpiccatoAction, ImpiccatoView, undefined> = {
  id: 'impiccato',
  counts: [1, 2, 3, 4],
  coop: true,
  defaultOptions: () => undefined,

  setup({ players, seed }) {
    const [draw] = nextRand(seed);
    const entry = bank[Math.floor(draw * bank.length)];
    return { ...entry, count: players.length, turn: 0, guesses: [], misses: 0, outcome: null };
  },

  toAct: (s) => s.outcome ? [] : [s.turn],

  apply(s, seat, action) {
    if (s.outcome || seat !== s.turn) throw new IllegalAction('Not your turn');
    const letter = action?.letter;
    if (action?.type !== 'guess' || typeof letter !== 'string' || letter.length !== 1 || !ALPHABET.includes(letter)) {
      throw new IllegalAction('Choose a letter from A to Z');
    }
    if (s.guesses.some((guess) => guess.letter === letter)) throw new IllegalAction('Letter already guessed');

    const hit = s.word.includes(letter);
    const guesses = [...s.guesses, { seat, letter, hit }];
    const misses = s.misses + Number(!hit);
    const solved = Array.from(s.word).every((ch) => guesses.some((guess) => guess.letter === ch));
    const outcome = solved ? 'win' : misses === MAX_MISSES ? 'loss' : null;
    return { ...s, guesses, misses, outcome, turn: (seat + 1) % s.count };
  },

  pending: () => null,
  step: (s) => s,

  view(s) {
    const guessed = new Set(s.guesses.map((guess) => guess.letter));
    return {
      slots: Array.from(s.word, (letter) => guessed.has(letter) ? letter : null),
      category: s.category,
      guesses: s.guesses,
      misses: s.misses,
      answer: s.outcome ? s.word : null,
    };
  },

  result(s) {
    if (!s.outcome) return null;
    const coopWin = s.outcome === 'win';
    return { coopWin, winners: coopWin ? Array.from({ length: s.count }, (_, i) => i) : [] };
  },

  bot(v, _seat, rand) {
    // Sample from the most common remaining Italian letters without using the answer.
    const frequency = 'EAIONLRTSCUDPMVGHFBZQJKWXY';
    const tried = new Set(v.guesses.map((guess) => guess.letter));
    const choices = Array.from(frequency).filter((letter) => !tried.has(letter)).slice(0, 3);
    return { type: 'guess', letter: choices[Math.floor(rand() * choices.length)] };
  },
};
