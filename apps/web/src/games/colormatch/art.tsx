import { CSSProperties, memo } from 'react';
import type { Card } from '@enri-games/engine/src/games/colormatch';
import { Pix } from '../lighthouse/pix';

/** Card body colours (same as the menu thumbnail) and brighter tints for glyphs on black. */
export const CM_BODY = ['#E0532E', '#0F9E88', '#7B5CFF', '#C99A1E'];
export const CM_TINT = ['#FF8A5C', '#3FE0C2', '#B39CFF', '#FFD45A'];

/** A shape per colour, so the cards read without telling colours apart. */
export const SHAPES = [
  ['..X..', '..X..', '.XXX.', '.XXX.', 'XXXXX'],
  ['.XXX.', 'XXXXX', 'XXXXX', 'XXXXX', '.XXX.'],
  ['..X..', '.XXX.', 'XXXXX', '.XXX.', '..X..'],
  ['XXXXX', 'XXXXX', 'XXXXX', 'XXXXX', 'XXXXX'],
];

const SKIP = ['..XXXXX..', '.XX...XXX', 'XX...XXXX', 'X...XXX.X', 'X..XXX..X', 'X.XXX...X', 'XXXX...XX', 'XXX...XX.', '..XXXXX..'];
const REV = ['......X..', '......XX.', 'XXXXXXXXX', 'X.....XX.', 'X.....X..', '..X.....X', '.XX.....X', 'XXXXXXXXX', '.XX......', '..X......'];
const DIAMOND = ['...AB...', '..AABB..', '.AAABBB.', 'AAAABBBB', 'DDDDCCCC', '.DDDCCC.', '..DDCC..', '...DC...'];
const RAINBOW = { A: CM_TINT[0], B: CM_TINT[1], C: CM_TINT[2], D: CM_TINT[3] };

export const CW = 80, CH = 118;

export function ColorShape({ c, px, color = '#000000', style }: { c: number; px: number; color?: string; style?: CSSProperties }) {
  return <Pix rows={SHAPES[c]} pal={{ X: color }} px={px} style={style} />;
}

/** The big symbol in the card's window, and the small one in its corners. */
function Glyph({ card, s, small }: { card: Card; s: number; small?: boolean }) {
  const tint = card.c >= 0 ? CM_TINT[card.c] : '#FFFFFF';
  const font = (txt: string, size: number, color: string) => (
    <span style={{ fontFamily: 'var(--pix)', fontSize: Math.max(6, Math.round(size * s)), lineHeight: 1, color, whiteSpace: 'nowrap',
      textShadow: small ? undefined : `${Math.max(1, Math.round(2 * s))}px ${Math.max(1, Math.round(2 * s))}px 0 #000` }}>{txt}</span>
  );
  const px = Math.max(1, Math.round((small ? 1.1 : 3.2) * s));
  const ink = small ? '#000000' : tint;
  switch (card.k) {
    case 'num': return font(String(card.n), small ? 10 : 34, ink);
    case 'd2': return font('+2', small ? 9 : 24, ink);
    case 'w4': return small ? font('+4', 9, '#FFFFFF') : (
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: Math.round(4 * s) }}>
        <Pix rows={DIAMOND} pal={RAINBOW} px={Math.max(1, Math.round(2 * s))} />
        {font('+4', 22, '#FFFFFF')}
      </span>
    );
    case 'wild': return <Pix rows={DIAMOND} pal={RAINBOW} px={Math.max(1, Math.round((small ? 1.1 : 4) * s))} />;
    case 'skip': return <Pix rows={SKIP} pal={{ X: ink }} px={px} />;
    case 'rev': return <Pix rows={REV} pal={{ X: ink }} px={px} />;
  }
}

/**
 * Card face: a coloured body with a black "screen" holding the symbol, the symbol again in two corners and the
 * colour's shape in the other two. Wilds have a four-colour body.
 */
export const CardFace = memo(function CardFace({ card, w }: { card: Card; w: number }) {
  const s = w / CW;
  const wild = card.c < 0;
  const pad = Math.round(5 * s);
  const body: CSSProperties = wild
    ? { background: `conic-gradient(${CM_BODY[1]} 0 25%, ${CM_BODY[2]} 0 50%, ${CM_BODY[3]} 0 75%, ${CM_BODY[0]} 0)` }
    : { background: CM_BODY[card.c], backgroundImage: 'repeating-linear-gradient(135deg, rgba(255,255,255,0.10) 0 3px, transparent 3px 9px)' };
  const corner = (pos: CSSProperties, content: JSX.Element, flip?: boolean) => (
    <span style={{ position: 'absolute', ...pos, display: 'flex', transform: flip ? 'rotate(180deg)' : undefined }}>{content}</span>
  );
  const shapePx = Math.max(1, Math.round(1.6 * s));
  return (
    <span aria-hidden="true" style={{ position: 'absolute', inset: 0, ...body }}>
      <span style={{ position: 'absolute', left: Math.round(12 * s), right: Math.round(12 * s), top: Math.round(22 * s), bottom: Math.round(22 * s), background: '#000',
        boxShadow: `inset 0 0 0 ${Math.max(1, Math.round(2 * s))}px ${wild ? '#FFFFFF' : 'rgba(255,255,255,0.85)'}`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <span style={{ position: 'absolute', inset: 0, background: 'repeating-linear-gradient(to bottom, rgba(255,255,255,0.06) 0 1px, transparent 1px 3px)' }} />
        <Glyph card={card} s={s} />
      </span>
      {corner({ left: pad, top: pad }, <Glyph card={card} s={s} small />)}
      {corner({ right: pad, bottom: pad }, <Glyph card={card} s={s} small />, true)}
      {!wild && corner({ right: pad, top: pad }, <ColorShape c={card.c} px={shapePx} />)}
      {!wild && corner({ left: pad, bottom: pad }, <ColorShape c={card.c} px={shapePx} />)}
    </span>
  );
});

/** Deck back: the four-colour diamond on black stripes. */
export const CardBack = memo(function CardBack({ w }: { w: number }) {
  const s = w / CW;
  return (
    <span aria-hidden="true" style={{ position: 'absolute', inset: 0, background: '#141414', backgroundImage: 'repeating-linear-gradient(45deg, #262626 0 5px, #141414 5px 10px)',
      boxShadow: `inset 0 0 0 ${Math.max(2, Math.round(4 * s))}px #000, inset 0 0 0 ${Math.max(3, Math.round(6 * s))}px #3A3A3A`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Pix rows={DIAMOND} pal={RAINBOW} px={Math.max(1, Math.round(4 * s))} />
    </span>
  );
});

export function cardShell(w: number, h: number, extra?: CSSProperties): CSSProperties {
  return { position: 'relative', display: 'block', width: w, height: h, borderRadius: Math.max(3, Math.round(w / 16)), overflow: 'hidden', padding: 0, border: 0,
    boxShadow: '0 0 0 2px #000, 3px 3px 0 rgba(0,0,0,0.55)', flex: 'none', ...extra };
}
