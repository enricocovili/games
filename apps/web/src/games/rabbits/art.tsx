import { CSSProperties, memo } from 'react';
import { rabbitsRules } from '@enri-games/engine';
import { Pix } from '../lighthouse/pix';

/** Rabbit head, front view: long ears, pink inner ears, nose and cheeks. */
const RABBIT_ROWS = [
  '.KK...KK.',
  'KWPK.KPWK',
  'KWPK.KPWK',
  'KWPK.KPWK',
  '.KWKKKWK.',
  'KWWWWWWWK',
  'KWKWWWKWK',
  'KWWWPWWWK',
  'KPWWKWWPK',
  '.KWWWWWK.',
  '..KKKKK..',
];
const RABBIT_PAL = { K: '#000000', W: '#FFFFFF', P: '#FF8FB8' };
const RABBIT_PAL_DIM = { K: '#2A2A2A', W: '#5A5A5A', P: '#3A3A3A' };
/** Die face 6 background: meadow green. */
export const RABBIT_DIE = '#2F8A3A';

export function RabbitIcon({ px = 2, style, dim }: { px?: number; style?: CSSProperties; dim?: boolean }) {
  return <Pix rows={RABBIT_ROWS} pal={dim ? RABBIT_PAL_DIM : RABBIT_PAL} px={px} style={style} />;
}

/** Pip positions on a 3×3 grid (col,row) for faces 1–5. */
const PIPS: Record<number, [number, number][]> = {
  1: [[1, 1]],
  2: [[0, 0], [2, 2]],
  3: [[0, 0], [1, 1], [2, 2]],
  4: [[0, 0], [2, 0], [0, 2], [2, 2]],
  5: [[0, 0], [2, 0], [1, 1], [0, 2], [2, 2]],
};

export function DieFace({ face, size }: { face: number; size: number }) {
  if (face === rabbitsRules.RABBIT) {
    const px = Math.max(2, Math.floor((size * 0.7) / 11));
    return (
      <span style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <RabbitIcon px={px} />
      </span>
    );
  }
  const pip = Math.round(size * 0.18);
  const pad = Math.round(size * 0.14);
  const step = (size - 2 * pad - pip) / 2;
  return (
    <>
      {PIPS[face].map(([c, r], i) => (
        <span key={i} style={{ position: 'absolute', left: pad + c * step, top: pad + r * step, width: pip, height: pip, background: '#111' }} />
      ))}
    </>
  );
}

export interface DieProps {
  face: number; size: number; x?: number; y?: number; rot?: number; z?: number;
  onClick?: () => void; onHover?: (on: boolean) => void; disabled?: boolean; dim?: boolean; hot?: boolean; label?: string;
  spin?: boolean; from?: { dx: number; dy: number };
}

export function Die(p: DieProps) {
  const style: CSSProperties = {
    position: p.x !== undefined ? 'absolute' : 'relative', left: p.x, top: p.y, width: p.size, height: p.size, zIndex: p.z,
    background: p.face === rabbitsRules.RABBIT ? RABBIT_DIE : '#F2F2F2', borderRadius: 4, padding: 0, border: 0,
    boxShadow: `0 0 0 2px #000, ${p.hot ? '0 0 0 5px var(--yellow),' : ''} 3px 3px 0 rgba(0,0,0,0.55)`,
    transform: p.rot ? `rotate(${p.rot}deg)` : undefined,
    cursor: p.onClick && !p.disabled ? 'pointer' : 'default', flex: 'none',
    ...(p.from ? ({ '--dx': `${p.from.dx}px`, '--dy': `${p.from.dy}px`, '--r': `${p.rot ?? 0}deg` } as CSSProperties) : {}),
    ...(p.spin ? { animation: 'rb-tumble 90ms steps(2, end) infinite' } : {}),
  };
  // dimming is a plain overlay (.rb-dim::after), cheaper to paint than filter: brightness()
  const cls = [p.from && 'anim-in', p.dim && 'rb-dim'].filter(Boolean).join(' ') || undefined;
  const inner = <DieFace face={p.face} size={p.size} />;
  if (p.onClick) {
    return (
      <button type="button" className={cls} style={style} onClick={p.onClick} disabled={p.disabled} aria-label={p.label}
        onMouseEnter={() => p.onHover?.(true)} onMouseLeave={() => p.onHover?.(false)} onFocus={() => p.onHover?.(true)} onBlur={() => p.onHover?.(false)}>
        {inner}
      </button>
    );
  }
  return <span className={cls} style={style} role={p.label ? 'img' : undefined} aria-label={p.label}>{inner}</span>;
}

export const TW = 52, TH = 86;

export interface TileProps {
  n: number; w?: number; x?: number; y?: number; z?: number; down?: boolean;
  onClick?: () => void; hot?: boolean; label?: string; from?: { dx: number; dy: number }; style?: CSSProperties;
}

/** A burrow tile: number on top, 1–4 rabbits below. Face down = out of the game. */
export const Tile = memo(TileImpl, (a, b) => {
  const ka = Object.keys(a) as (keyof TileProps)[];
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => a[k] === b[k] || ((k === 'from' || k === 'style') && JSON.stringify(a[k]) === JSON.stringify(b[k])));
});

function TileImpl(p: TileProps) {
  const w = p.w ?? TW, h = Math.round(w * (TH / TW)), s = w / TW;
  const rabbits = rabbitsRules.tileRabbits(p.n);
  const style: CSSProperties = {
    position: p.x !== undefined ? 'absolute' : 'relative', left: p.x, top: p.y, width: w, height: h, zIndex: p.z, padding: 0, border: 0,
    borderRadius: 4, flex: 'none', background: p.down ? '#3A2414' : '#F2EBD9',
    backgroundImage: p.down ? 'repeating-linear-gradient(45deg, #4A2E1A 0 4px, #3A2414 4px 8px)' : undefined,
    boxShadow: `0 0 0 2px #000, ${p.hot ? '0 0 0 5px var(--yellow),' : ''} 3px 3px 0 rgba(0,0,0,0.55)`,
    cursor: p.onClick ? 'pointer' : 'default',
    ...(p.from ? ({ '--dx': `${p.from.dx}px`, '--dy': `${p.from.dy}px` } as CSSProperties) : {}),
    ...p.style,
  };
  const px = Math.max(1, Math.round(1.6 * s));
  const face = p.down ? null : (
    <span style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
      <span style={{ fontFamily: 'var(--pix)', fontSize: Math.round(15 * s), lineHeight: 1, color: '#111', marginTop: Math.round(7 * s) }}>{p.n}</span>
      <span style={{ width: '70%', height: Math.max(1, Math.round(2 * s)), background: '#111', margin: `${Math.round(5 * s)}px 0 ${Math.round(4 * s)}px` }} />
      <span style={{ display: 'grid', gridTemplateColumns: rabbits > 1 ? '1fr 1fr' : '1fr', gap: Math.round(3 * s), justifyItems: 'center' }}>
        {Array.from({ length: rabbits }, (_, i) => <RabbitIcon key={i} px={px} />)}
      </span>
    </span>
  );
  const cls = [p.from ? 'anim-in' : '', p.onClick ? 'rb-tile--btn' : ''].filter(Boolean).join(' ') || undefined;
  if (p.onClick) return <button type="button" className={cls} style={style} onClick={p.onClick} aria-label={p.label}>{face}</button>;
  return <span className={cls} style={style} role={p.label ? 'img' : undefined} aria-label={p.label}>{face}</span>;
}
