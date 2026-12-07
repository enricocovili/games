import { CSSProperties, ReactElement } from 'react';

/**
 * Tiny pixel-art renderer: each string is a row, each char a palette key
 * ('.' or ' ' = transparent). Rendered as crisp SVG rects, so it scales cleanly.
 */
export function Pix({ rows, pal, px, style, title }: { rows: string[]; pal: Record<string, string>; px: number; style?: CSSProperties; title?: string }) {
  const w = Math.max(...rows.map((r) => r.length));
  const h = rows.length;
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
  return (
    <svg width={w * px} height={h * px} viewBox={`0 0 ${w} ${h}`} shapeRendering="crispEdges" style={{ display: 'block', ...style }} aria-hidden={title ? undefined : true} role={title ? 'img' : undefined}>
      {title && <title>{title}</title>}
      {rects}
    </svg>
  );
}

/** Pixel font-free big number using the arcade font, with a hard drop shadow. */
export function BigNum({ n, size, color, shadow = '#000' }: { n: number | string; size: number; color: string; shadow?: string }) {
  return (
    <span style={{ fontFamily: 'var(--pix)', fontSize: size, lineHeight: 1, color, textShadow: `${Math.max(2, size / 12)}px ${Math.max(2, size / 12)}px 0 ${shadow}` }}>{n}</span>
  );
}
