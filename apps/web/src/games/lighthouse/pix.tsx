import { CSSProperties, ReactElement, memo } from 'react';

/**
 * Tiny pixel-art renderer: each string is a row, each char a palette key
 * ('.' or ' ' = transparent). Rendered as crisp SVG rects, so it scales cleanly.
 */
type PixProps = { rows: string[]; pal: Record<string, string>; px: number; style?: CSSProperties; title?: string };

/** Shallow equality for plain objects (palettes and styles are usually written inline). */
function sameObj(a?: object, b?: object) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => (a as Record<string, unknown>)[k] === (b as Record<string, unknown>)[k]);
}

/** Pure: re-render only when the picture actually changes (tables re-render often, e.g. while dice tumble). */
export const Pix = memo(PixImpl, (a, b) => (a.rows === b.rows || a.rows.join() === b.rows.join()) && a.px === b.px && a.title === b.title && sameObj(a.pal, b.pal) && sameObj(a.style, b.style));

const rectCache = new Map<string, ReactElement[]>();

function PixImpl({ rows, pal, px, style, title }: PixProps) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
  // The same sprite + palette is drawn many times (rabbits on every tile): build its rects once.
  const key = rows.join('/') + '#' + Object.entries(pal).map(([k, v]) => k + v).join();
  let rects = rectCache.get(key);
  if (!rects) { rects = buildRects(rows, pal); rectCache.set(key, rects); }
  return (
    <svg width={w * px} height={h * px} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" style={{ display: 'block', ...style }} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {rects}
    </svg>
  );
}

function buildRects(rows: string[], pal: Record<string, string>): ReactElement[] {
  const rects: ReactElement[] = [];
  rows.forEach((r, y) => {
    let x = 0;
    while (x < r.length) {
      const ch = r[x];
      if (ch === '.' || ch === ' ' || !pal[ch]) { x++; continue; }
      let run = 1;
      while (x + run < r.length && r[x + run] === ch) run++;
      rects.push(<rect key={`${x}-${y}`} x={x} y={y} width={run} height={1} fill={pal[ch]} />);
      x += run;
    }
  });
  return rects;
}

/** Pixel font-free big number using the arcade font, with a hard drop shadow. */
export function BigNum({ n, size, color, shadow = '#000' }: { n: number | string; size: number; color: string; shadow?: string }) {
  return (
    <span style={{ fontFamily: 'var(--pix)', fontSize: size, lineHeight: 1, color, textShadow: `${Math.max(2, size / 12)}px ${Math.max(2, size / 12)}px 0 ${shadow}` }}>{n}</span>
  );
}
