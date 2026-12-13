type PixelRect = [x: number, y: number, w: number, h: number, color: string];

export const ART_WIDTH = 26;
export const ART_HEIGHT = 24;

const wood = '#A96532';
const light = '#E4A759';
const shadow = '#512D1B';
const paper = '#F2EBD9';
const red = '#D9262E';

const frame: PixelRect[] = [
  [0, 22, 26, 2, '#062A15'],
  [1, 21, 22, 2, shadow], [2, 20, 20, 2, wood], [2, 20, 20, 1, light],
  [5, 2, 3, 18, wood], [5, 2, 1, 18, light], [7, 4, 1, 16, shadow],
  [7, 5, 4, 2, wood], [7, 7, 2, 2, wood],
  [5, 1, 16, 3, wood], [5, 1, 16, 1, light], [6, 3, 15, 1, shadow],
  [18, 4, 1, 3, light],
];

const figure: PixelRect[][] = [
  [[17, 7, 3, 1, paper], [16, 8, 5, 3, paper], [17, 11, 3, 1, paper],
    [17, 9, 1, 1, shadow], [19, 9, 1, 1, shadow]],
  [[18, 12, 1, 5, paper], [17, 12, 3, 1, red]],
  [[16, 13, 2, 1, paper], [15, 14, 2, 1, paper]],
  [[19, 13, 2, 1, paper], [20, 14, 2, 1, paper]],
  [[17, 16, 1, 2, paper], [16, 18, 1, 2, paper]],
  [[19, 16, 1, 2, paper], [20, 18, 1, 2, paper]],
];

export const gallowsPixels = (misses: number): PixelRect[] => [...frame, ...figure.slice(0, misses).flat()];
