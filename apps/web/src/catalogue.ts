import { WEB_GAMES } from './games';
import { PIG_PAL, PIG_ROWS } from './games/pigs/sprite';
import { gallowsPixels } from './games/impiccato/art';

type ThumbCard =
  | { k: 'it'; r: string; s: string }
  | { k: 'fr'; r: string; s: string; joker?: boolean }
  | { k: 'cm'; c: string; r: string }
  | { k: 'back' };

export interface CatalogueGame {
  id: string;
  name: string;
  nameIt?: string;
  cat: 'italian' | 'rummy' | 'poker' | 'shedding' | 'dice' | 'race' | 'coop' | 'words';
  players: string;
  deck?: 'deck.it40' | 'deck.fr2' | 'deck.fr1' | 'deck.color' | 'deck.own' | 'deck.dice';
  minutes: number;
  thumb: ThumbCard[];
  chip?: boolean;
  icon?: 'lighthouse' | 'signals' | 'dice' | 'pigs' | 'impiccato';
}

const it = (r: string, s: string): ThumbCard => ({ k: 'it', r, s });
const fr = (r: string, s: string): ThumbCard => ({ k: 'fr', r, s });
const cm = (c: string, r: string): ThumbCard => ({ k: 'cm', c, r });
const back: ThumbCard = { k: 'back' };
const joker: ThumbCard = { k: 'fr', r: '', s: 'star', joker: true };

export const CATEGORIES = ['italian', 'rummy', 'poker', 'shedding', 'dice', 'race', 'coop', 'words'] as const;

export const GAMES: CatalogueGame[] = [
  { id: 'briscola', name: 'Briscola', cat: 'italian', players: '2–4', deck: 'deck.it40', minutes: 10, thumb: [it('1', 'coppe'), it('3', 'denari')] },
  { id: 'scopa', name: 'Scopa', cat: 'italian', players: '2–4', deck: 'deck.it40', minutes: 15, thumb: [it('7', 'coppe'), it('7', 'denari')] },
  { id: 'tressette', name: 'Tressette', cat: 'italian', players: '2–4', deck: 'deck.it40', minutes: 20, thumb: [it('3', 'spade'), it('1', 'bastoni')] },
  { id: 'setteemezzo', name: 'Sette e mezzo', cat: 'italian', players: '2–8', deck: 'deck.it40', minutes: 10, thumb: [it('7', 'coppe'), it('R', 'denari')] },
  { id: 'scala40', name: 'Scala 40', cat: 'rummy', players: '2–6', deck: 'deck.fr2', minutes: 30, thumb: [fr('3', 'hearts'), fr('4', 'hearts'), fr('5', 'hearts')] },
  { id: 'pinnacola', name: 'Pinnacola', cat: 'rummy', players: '2–4', deck: 'deck.fr2', minutes: 45, thumb: [fr('2', 'clubs'), joker] },
  { id: 'burraco', name: 'Burraco', cat: 'rummy', players: '2–4', deck: 'deck.fr2', minutes: 45, thumb: [back, back, joker] },
  { id: 'rummy', name: 'Rummy', nameIt: 'Ramino', cat: 'rummy', players: '2–6', deck: 'deck.fr1', minutes: 30, thumb: [fr('7', 'spades'), fr('7', 'hearts'), fr('7', 'diamonds')] },
  { id: 'holdem', name: 'Texas Hold’em', cat: 'poker', players: '2–9', deck: 'deck.fr1', minutes: 30, thumb: [fr('A', 'spades'), fr('K', 'diamonds')], chip: true },
  { id: 'omaha', name: 'Omaha', cat: 'poker', players: '2–9', deck: 'deck.fr1', minutes: 30, thumb: [fr('A', 'spades'), fr('A', 'hearts'), fr('K', 'spades'), fr('K', 'hearts')] },
  { id: 'colormatch', name: 'Color match', nameIt: 'Colori', cat: 'shedding', players: '2–8', deck: 'deck.color', minutes: 15, thumb: [cm('teal', '7'), cm('coral', '4'), cm('violet', '+2')] },
  { id: 'crazy8', name: 'Crazy Eights', nameIt: 'Otto matto', cat: 'shedding', players: '2–7', deck: 'deck.fr1', minutes: 15, thumb: [fr('8', 'spades'), fr('8', 'hearts')] },
  { id: 'rabbits', name: 'Rabbits', nameIt: 'Conigli', cat: 'dice', players: '2–7', deck: 'deck.dice', minutes: 20, thumb: [], icon: 'dice' },
  { id: 'pigs', name: 'Hopping Pigs', nameIt: 'Maiali salterini', cat: 'race', players: '2–6', deck: 'deck.own', minutes: 15, thumb: [], icon: 'pigs' },
  { id: 'lighthouse', name: 'Lighthouse', nameIt: 'Il Faro', cat: 'coop', players: '2–4', deck: 'deck.own', minutes: 20, thumb: [], icon: 'lighthouse' },
  { id: 'signals', name: 'Quiet Signals', nameIt: 'Segnali Silenziosi', cat: 'coop', players: '2–5', deck: 'deck.own', minutes: 25, thumb: [], icon: 'signals' },
  { id: 'impiccato', name: 'Hangman', nameIt: 'Impiccato', cat: 'words', players: '1–4', minutes: 5, thumb: [], icon: 'impiccato' },
];

export const isReady = (id: string) => id in WEB_GAMES;
export const gameName = (g: CatalogueGame, lang: string) => (lang === 'it' && g.nameIt) || g.name;
export const findGame = (id: string) => GAMES.find((g) => g.id === id);

/* ---------------------------------------------- pixel thumbnails (from the mockup) */

export interface PixelPath { d: string; f: string }

const thumbs = new Map<string, PixelPath[]>();

/** Pixel art for a catalogue entry, computed once per game. */
export function pixelThumb(game: CatalogueGame): PixelPath[] {
  let p = thumbs.get(game.id);
  if (!p) { p = drawThumb(game); thumbs.set(game.id, p); }
  return p;
}

function drawThumb(game: CatalogueGame): PixelPath[] {
  const W = 40, H = 28;
  const g: (string | null)[][] = Array.from({ length: H }, () => Array<string | null>(W).fill(null));
  const put = (x: number, y: number, c: string) => { if (x >= 0 && y >= 0 && x < W && y < H) g[y][x] = c; };
  const rect = (x: number, y: number, w: number, h: number, c: string) => { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) put(x + i, y + j, c); };
  const blit = (rows: string[], x: number, y: number, c: string | null, pal: Record<string, string> = {}) => {
    rows.forEach((r, j) => { for (let i = 0; i < r.length; i++) { const ch = r[i]; if (ch !== '.') put(x + i, y + j, ch === 'X' ? c! : pal[ch]); } });
  };
  const F: Record<string, string[]> = {
    '0': ['XXX', 'X.X', 'X.X', 'X.X', 'XXX'], '1': ['.X.', 'XX.', '.X.', '.X.', 'XXX'], '2': ['XXX', '..X', 'XXX', 'X..', 'XXX'],
    '3': ['XXX', '..X', 'XXX', '..X', 'XXX'], '4': ['X.X', 'X.X', 'XXX', '..X', '..X'], '5': ['XXX', 'X..', 'XXX', '..X', 'XXX'],
    '7': ['XXX', '..X', '.X.', '.X.', '.X.'], '8': ['XXX', 'X.X', 'XXX', 'X.X', 'XXX'], '9': ['XXX', 'X.X', 'XXX', '..X', 'XXX'],
    A: ['.X.', 'X.X', 'XXX', 'X.X', 'X.X'], K: ['X.X', 'X.X', 'XX.', 'X.X', 'X.X'], R: ['XX.', 'X.X', 'XX.', 'X.X', 'X.X'],
    '+': ['...', '.X.', 'XXX', '.X.', '...'],
  };
  const S: Record<string, string[]> = {
    hearts: ['.X.X.', 'XXXXX', 'XXXXX', '.XXX.', '..X..'], diamonds: ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
    spades: ['..X..', '.XXX.', 'XXXXX', '..X..', '.XXX.'], clubs: ['.XXX.', 'XXXXX', '.XXX.', '..X..', '.XXX.'],
    denari: ['.XXX.', 'X...X', 'X.X.X', 'X...X', '.XXX.'], coppe: ['XXXXX', 'XXXXX', '.XXX.', '..X..', '.XXX.'],
    spade: ['..X..', '..X..', '..X..', 'XXXXX', '..X..'], bastoni: ['...XX', '..XX.', '.XX..', 'XX...', 'X....'],
    star: ['..X..', 'XXXXX', '.XXX.', '.X.X.', 'X...X'],
  };
  const IT: Record<string, string> = { denari: '#E0A800', coppe: '#D9262E', spade: '#1E6FD9', bastoni: '#1F9E4A' };
  const CM: Record<string, string> = { coral: '#E0532E', teal: '#0F9E88', violet: '#7B5CFF', ochre: '#C99A1E' };

  if (game.icon === 'impiccato') {
    rect(0, 0, W, H, '#0B3D1E');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x * 3 + y * 5) % 11 === 0) put(x, y, '#14592E');
    for (const [x, y, w, h, color] of gallowsPixels(4)) rect(x + 1, y + 2, w, h, color);
    rect(25, 16, 14, 9, '#000000');
    rect(26, 17, 5, 7, '#F2EBD9');
    blit(F.A, 27, 18, '#111111');
    rect(33, 17, 5, 7, '#14592E');
    rect(34, 22, 3, 1, '#FFD400');
  } else if (game.icon === 'pigs') {
    // grass, a dirt lane with a chequered finish line, two pigs racing (the back one mid-hop)
    rect(0, 0, W, H, '#14532D');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x * 3 + y * 5) % 11 === 0) put(x, y, '#1C6B3A');
    rect(0, 13, W, 13, '#7A4A22');
    for (let x = 0; x < W; x += 6) rect(x, 13, 3, 13, '#6A3E1A');
    for (let y = 13; y < 26; y++) for (let x = 35; x < 39; x++) put(x, y, (x + y) % 2 ? '#FFFFFF' : '#111111');
    blit(PIG_ROWS, 16, 14, null, PIG_PAL[0]);
    blit(PIG_ROWS, 1, 4, null, PIG_PAL[4]);
  } else if (game.icon === 'dice') {
    rect(0, 0, W, H, '#0B3D1E');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x * 3 + y * 5) % 11 === 0) put(x, y, '#14592E');
    const pal = { K: '#000000', W: '#FFFFFF', P: '#111111', B: '#F2EBD9', D: '#6E6E6E', G: '#2F8A3A', R: '#FF8FB8' };
    // burrow tile 27 with two rabbits
    const bun = ['D...D', 'D...D', 'DDDDD', 'DBDBD', 'BDDDB'].map((r) => 'KBB' + r.replace(/\./g, 'B') + 'BBK');
    blit(['KKKKKKKKKKK', 'KBBBBBBBBBK', 'KBPPPBPPPBK', 'KBBBPBBBPBK', 'KBPPPBBPBBK', 'KBPBBBBPBBK', 'KBPPPBBPBBK', 'KBBBBBBBBBK', 'KBPPPPPPPBK', 'KBBBBBBBBBK',
      ...bun, 'KBBBBBBBBBK', ...bun, 'KKKKKKKKKKK'], 3, 3, null, pal);
    // die showing 5
    blit(['KKKKKKKKK', 'KWWWWWWWK', 'KWPWWWPWK', 'KWWWWWWWK', 'KWWWPWWWK', 'KWWWWWWWK', 'KWPWWWPWK', 'KWWWWWWWK', 'KKKKKKKKK'], 16, 16, null, pal);
    // die showing a rabbit
    const head = ['.KK...KK.', 'KWRK.KRWK', 'KWRK.KRWK', 'KWRK.KRWK', '.KWKKKWK.', 'KWWWWWWWK', 'KWKWWWKWK', 'KWWWRWWWK', 'KRWWKWWRK', '.KWWWWWK.', '..KKKKK..'];
    blit(['KKKKKKKKKKKKK', 'KGGGGGGGGGGGK', ...head.map((r) => 'KG' + r.replace(/\./g, 'G') + 'GK'), 'KGGGGGGGGGGGK', 'KKKKKKKKKKKKK'], 26, 5, null, pal);
  } else if (game.icon) {
    rect(0, 0, W, H, '#000000');
    [[3, 3], [35, 5], [8, 22], [31, 24], [22, 2]].forEach((p) => put(p[0], p[1], '#5A5A5A'));
    const pal = { W: '#F2F2F2', R: '#D9262E', Y: '#FFD400', K: '#3A3A3A', G: '#5A5A5A', B: '#1E6FD9' };
    if (game.icon === 'lighthouse') {
      blit(['....YYY....', '...KKKKK...', '...KYYYK...', '...KKKKK...', '....WWW....', '....RRR....', '....WWW....', '...RRRRR...', '...WWWWW...', '...RRRRR...', '...WWWWW...', '..RRRRRRR..', '..WWWWWWW..', '..RRRRRRR..', '..WWWWWWW..', '.GGGGGGGGG.', 'GGGGGGGGGGG'], 9, 7, null, pal);
      for (let k = 0; k < 14; k++) { put(21 + k, 8 - Math.floor(k / 3), '#FFD400'); put(21 + k, 9 + Math.floor(k / 3), '#FFD400'); }
      rect(0, 24, W, 4, '#1E6FD9');
    } else {
      blit(['WW.......W..............Y.......YY', 'WW....W...W..........Y...Y....YY.', '.....W..W..W........Y..Y..Y......'], 3, 12, null, pal);
      rect(3, 9, 2, 2, '#F2F2F2'); rect(35, 9, 2, 2, '#FFD400');
    }
  } else {
    rect(0, 0, W, H, '#0B3D1E');
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if ((x * 3 + y * 5) % 11 === 0) put(x, y, '#14592E');
    const n = game.thumb.length;
    const total = 11 + (n - 1) * 8;
    const x0 = Math.floor((W - total) / 2);
    game.thumb.forEach((c, i) => {
      const cx = x0 + i * 8, cy = 6 + (i % 2);
      rect(cx, cy, 11, 15, '#000000');
      if (c.k === 'back') {
        rect(cx + 1, cy + 1, 9, 13, '#C0182B');
        for (let j = 0; j < 13; j++) for (let q = 0; q < 9; q++) if ((q + j) % 2) put(cx + 1 + q, cy + 1 + j, '#7A0E1B');
        return;
      }
      if (c.k === 'cm') {
        rect(cx + 1, cy + 1, 9, 13, CM[c.c]);
        if (c.r === '+2') { blit(F['+'], cx + 2, cy + 5, '#FFFFFF'); blit(F['2'], cx + 6, cy + 5, '#FFFFFF'); }
        else blit(F[c.r], cx + 4, cy + 5, '#FFFFFF');
        return;
      }
      const col = c.k === 'it' ? IT[c.s] : c.joker ? '#7B5CFF' : c.s === 'hearts' || c.s === 'diamonds' ? '#D9262E' : '#111111';
      rect(cx + 1, cy + 1, 9, 13, c.k === 'it' ? '#F2EBD9' : '#F2F2F2');
      if (c.r) blit(F[c.r], cx + 2, cy + 2, c.k === 'it' ? '#111111' : col);
      blit(S[c.s], cx + 3, c.r ? cy + 8 : cy + 5, col);
    });
    if (game.chip) blit(['.XXX.', 'XX.XX', 'X...X', 'XX.XX', '.XXX.'], 32, 20, '#FFD400');
  }
  const paths: Record<string, string> = {};
  const order: string[] = [];
  for (let r = 0; r < H; r++) {
    let c0 = 0;
    while (c0 < W) {
      const col = g[r][c0];
      if (!col) { c0++; continue; }
      let c1 = c0;
      while (c1 < W && g[r][c1] === col) c1++;
      if (!paths[col]) { paths[col] = ''; order.push(col); }
      paths[col] += `M${c0} ${r}h${c1 - c0}v1h-${c1 - c0}z`;
      c0 = c1;
    }
  }
  return order.map((f) => ({ d: paths[f], f }));
}
