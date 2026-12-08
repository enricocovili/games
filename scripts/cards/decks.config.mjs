// Per-deck configuration for scripts/cards/build.mjs.
//
// Card codes
//   Italian: suit letter (d=denari, c=coppe, s=spade, b=bastoni) + rank 1..10
//            (8 = Fante/knave, 9 = Cavallo/knight, 10 = Re/king), e.g. d7, b10.
//   French:  rank (A,2..9,T,J,Q,K) + suit (h,d,c,s), e.g. Ah, Ts; jokers Xr / Xb.
//
// Methods
//   files      one Commons file per card; each image is the whole card (resized to the
//              common size of the deck, aspect taken from the first file).
//   frames     a scan of the whole deck on a white background, laid out in a grid. Every
//              card has a thin printed frame (rectangle) around the artwork. For each grid
//              cell the frame rectangle is located by template-matching a rectangle outline
//              (size range `frame.w` x `frame.h`, source pixels) against a dark-pixel map;
//              the card is then cut as the frame plus `margin` (source px) of white on each
//              side, using the median frame size for every card so all cards have the same
//              scale. Everything outside frame+`keep` px is repainted with the card white, so
//              neighbouring cards and the scan's ragged card edges never bleed in. Each cell is
//              de-rotated (search over +-`maxAngle` deg) before cutting. `whiteBalance` scales
//              the paper colour measured just outside the frame to pure white.
//   svg-grid   a vector sheet with cards on an exact grid of `cell` units (SVG user units).
//
// `order` lists the codes row by row as they appear in the source (null = skip cell).

const ITALIAN_SUITS = { d: 'denari', c: 'coppe', s: 'spade', b: 'bastoni' };
const ranks10 = (suit) => Array.from({ length: 10 }, (_, i) => `${suit}${i + 1}`);

// Layout width (the deck's nominal size in decks.json) and the widths actually written: `<code>.webp` is the
// 300px image, other widths go to `<code>-<w>.webp` and are served with srcset, so a small card on a 1x
// screen and a big one on a 3x phone both get an image close to their real pixel size (no browser blur).
// A width is only written when the source has at least that much detail (never upscaled past it).
export const OUTPUT_WIDTH = 300;
export const OUTPUT_WIDTHS = [150, 300, 600];
export const WEBP_QUALITY = 90;

// Napoletane per-card files on Commons: 01-10 denari, 11-20 coppe, 21-30 spade, 31-40 bastoni.
const NAP_NAMES = ['Asso', 'Due', 'Tre', 'Quattro', 'Cinque', 'Sei', 'Sette', 'Otto', 'Nove', 'Dieci'];
const napoletaneFiles = ['d', 'c', 's', 'b'].flatMap((suit, si) =>
  NAP_NAMES.map((name, ri) => {
    const n = si * 10 + ri + 1;
    // the last file on Commons is capitalised differently ("Dieci di Bastoni")
    const suitName = n === 40 ? 'Bastoni' : ITALIAN_SUITS[suit];
    return { code: `${suit}${ri + 1}`, title: `${String(n).padStart(2, '0')} ${name} di ${suitName}.jpg` };
  }),
);

export const decks = {
  napoletane: {
    name: 'Napoletane',
    family: 'italian',
    method: 'files',
    files: napoletaneFiles,
    back: { title: 'Carte Napoletane retro.jpg' },
    // The 40 card files share author and licence: collapse them into one credit line.
    credit: {
      collapse: true,
      title: '01 Asso di denari.jpg … 40 Dieci di Bastoni.jpg (40 files)',
      url: 'https://commons.wikimedia.org/wiki/Category:Naples_deck',
    },
    cornerRadius: 0.05, // fraction of output width
  },

  piacentine: {
    name: 'Piacentine',
    family: 'italian',
    method: 'frames',
    title: 'Carte piacentine al completo.jpg',
    rows: 4,
    cols: 10,
    // Scan layout (verified visually): rows = denari, coppe, bastoni, spade;
    // columns = 1..7, Fante, Cavallo, Re.
    order: [ranks10('d'), ranks10('c'), ranks10('b'), ranks10('s')],
    darkThreshold: 170,
    frame: { w: [262, 286], h: [526, 554], nominal: [272, 538] },
    margin: { x: 32, y: 30 }, // white border around the printed frame (source px)
    keep: 5, // px outside the frame line that are copied from the scan
    whiteBalance: { from: 8, to: 18 },
    cornerRadius: 0.05,
  },

  bergamasche: {
    name: 'Bergamasche',
    family: 'italian',
    method: 'frames',
    title: 'Carte bergamasche.jpg',
    rows: 4,
    cols: 10,
    // Scan layout (verified visually): rows = bastoni, spade, coppe, denari;
    // columns = 1..7, Fante, Cavallo, Re.
    order: [ranks10('b'), ranks10('s'), ranks10('c'), ranks10('d')],
    darkThreshold: 170,
    frame: { w: [236, 262], h: [478, 506], nominal: [248, 492] }, // thin green frame, rounded corners
    margin: { x: 28, y: 28 },
    keep: 5,
    whiteBalance: { from: 8, to: 18 }, // the scan's card stock is slightly tinted/uneven
    cornerRadius: 0.05,
  },

  bresciane: {
    name: 'Bresciane',
    family: 'italian',
    method: 'frames',
    title: 'Carte bresciane al completo.png',
    rows: 4,
    cols: 13,
    // The scan is the full 52-card Brescian deck: rows = denari, bastoni, coppe, spade;
    // columns = 1..10, Fante, Cavallo, Re. We keep the 40-card subset (the 8/9/10 pip
    // cards are skipped) so codes follow the Italian 40-card convention.
    order: ['d', 'b', 'c', 's'].map((s) => [...ranks10(s).slice(0, 7), null, null, null, `${s}8`, `${s}9`, `${s}10`]),
    darkThreshold: 150,
    frame: { w: [140, 166], h: [345, 380], nominal: [152, 360] },
    margin: { x: 15, y: 18 },
    keep: 3,
    whiteBalance: { from: 5, to: 10 },
    slack: 20,
    maxAngle: 3,
    perCardScale: true, // photo with slight perspective: frame sizes vary by ~3%
    cornerRadius: 0.06,
  },

  french: {
    name: 'French (English pattern)',
    family: 'french',
    method: 'svg-grid',
    title: 'English pattern playing cards deck with extra cards.svg',
    // the card faces in the file above come from Dmitry Fomin's CC0 deck
    alsoCredit: ['English pattern playing cards deck.svg'],
    cell: { w: 360, h: 540 }, // SVG user units; sheet is 13 x 5 cells
    density: 216, // 3x supersampling (SVG is 72 dpi nominal): 1080px cells, enough for the 600px variant
    order: [
      ['Ac', '2c', '3c', '4c', '5c', '6c', '7c', '8c', '9c', 'Tc', 'Jc', 'Qc', 'Kc'],
      ['Ad', '2d', '3d', '4d', '5d', '6d', '7d', '8d', '9d', 'Td', 'Jd', 'Qd', 'Kd'],
      ['Ah', '2h', '3h', '4h', '5h', '6h', '7h', '8h', '9h', 'Th', 'Jh', 'Qh', 'Kh'],
      ['As', '2s', '3s', '4s', '5s', '6s', '7s', '8s', '9s', 'Ts', 'Js', 'Qs', 'Ks'],
      // black joker, red joker, red back, blue back, then 4 extra "J" jokers (unused)
      ['Xb', 'Xr', null, 'back', null, null, null, null],
    ],
  },
};
