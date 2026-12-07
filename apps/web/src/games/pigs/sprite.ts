/**
 * Pixel pig, side view, running right (19×12). Plain data, no React, so the menu thumbnail can share it.
 * K outline · B body · S shade · O spots (body colour unless spotted) · P inner ear · E eye
 * N snout · D nostril · T curly tail · H hooves.
 */
export const PIG_ROWS = [
  '............KK.....',
  '...........KPPK....',
  '...KKKKKKKKKPBBK...',
  '.TKBBBBBOBBBBBBBK..',
  'TTKBBOOBBBBBBBBEBK.',
  'T.KBBOBBBBOOBBBBNDK',
  '..KBBBBBBBOOBBBBNNK',
  '..KSBBBOOBBBBBBBBK.',
  '...KSSSSSSSSSSSSK..',
  '...KBKBK....KBKBK..',
  '...KHKHK....KHKHK..',
  '...KKKKK....KKKKK..',
];
export const PIG_W = 19, PIG_H = 12;

type Pal = Record<string, string>;
const pal = (B: string, S: string, N: string, D: string, P: string, H: string, extra: Partial<Pal> = {}): Pal =>
  ({ K: '#000000', B, S, O: B, N, D, P, H, T: S, E: '#000000', ...extra });

/** Palette per pig, in engine order: pink, black, brown, white, spotted, ginger. */
export const PIG_PAL: Pal[] = [
  pal('#FF9EC4', '#E06A9A', '#FF77AE', '#9E2A58', '#E0558F', '#5A2A3A'),
  pal('#3E3E4A', '#2A2A33', '#6A6A78', '#111111', '#6A6A78', '#111111', { E: '#FFFFFF', T: '#6A6A78' }),
  pal('#A0632F', '#784320', '#C98A5A', '#4A2410', '#784320', '#3A1A08'),
  pal('#F4F1EA', '#C9C1B2', '#FFC2D6', '#B5627F', '#FFC2D6', '#6E6E6E'),
  pal('#F4F1EA', '#C9C1B2', '#FFC2D6', '#B5627F', '#2A2A2A', '#6E6E6E', { O: '#2A2A2A' }),
  pal('#EE8A34', '#BE5F16', '#F7AE6B', '#7A3A0A', '#BE5F16', '#5A2A08'),
];

/** Flat swatch colour per pig (chips, card stripes). */
export const PIG_CHIP = ['#FF77AE', '#3E3E4A', '#A0632F', '#F4F1EA', '#F4F1EA', '#EE8A34'];
