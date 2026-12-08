import { CSSProperties, useState } from 'react';
import { DeckInfo, DECK_STYLE, cardName, checker, fallbackLabel, imageFor, srcSetFor } from '../cards/decks';
import { useTableScale } from './tableScale';
import { currentLang } from '../i18n';

export interface CardProps {
  code: string | null; // null = face down
  deck: DeckInfo | null;
  family: 'italian' | 'french';
  w: number;
  x?: number;
  y?: number;
  rot?: number;
  z?: number;
  onClick?: () => void;
  disabled?: boolean;
  selected?: boolean;
  dim?: boolean;
  label?: string;
  className?: string;
  style?: CSSProperties;
  /** animate in from this offset */
  from?: { dx: number; dy: number };
}

export function aspect(deck: DeckInfo | null, family: 'italian' | 'french') {
  if (deck && deck.width && deck.height) return deck.height / deck.width;
  return family === 'italian' ? 1.65 : 1.45;
}

export function Card(p: CardProps) {
  const h = Math.round(p.w * aspect(p.deck, p.family));
  const [broken, setBroken] = useState(false);
  const tableScale = useTableScale();
  const style: CSSProperties = {
    width: p.w, height: h,
    ...(p.x !== undefined ? { left: p.x, top: p.y } : { position: 'relative' }),
    transform: p.rot ? `rotate(${p.rot}deg)` : undefined,
    zIndex: p.z,
    ...(p.from ? ({ '--dx': `${p.from.dx}px`, '--dy': `${p.from.dy}px`, '--r': `${p.rot ?? 0}deg` } as CSSProperties) : {}),
    ...p.style,
  };
  const cls = ['card', p.onClick && 'card--btn', p.selected && 'card--pick', p.dim && 'card--dim', p.from && 'anim-in', p.className].filter(Boolean).join(' ');
  const label = p.label ?? (p.code ? cardName(p.code, p.family, currentLang()) : undefined);
  // the size the card really has on screen (CSS px; the browser multiplies by devicePixelRatio for srcset)
  const sizes = `${Math.ceil(p.w * tableScale)}px`;
  const body = p.code ? <Face code={p.code} deck={p.deck} family={p.family} w={p.w} sizes={sizes} broken={broken} onError={() => setBroken(true)} /> : <Back deck={p.deck} family={p.family} sizes={sizes} />;
  if (p.onClick) {
    return (
      <button type="button" className={cls} style={style} onClick={p.onClick} disabled={p.disabled} aria-label={label} aria-pressed={p.selected}>
        {body}
      </button>
    );
  }
  return <div className={cls} style={style} role={label ? 'img' : undefined} aria-label={label}>{body}</div>;
}

function Face({ code, deck, family, w, sizes, broken, onError }: { code: string; deck: DeckInfo | null; family: 'italian' | 'french'; w: number; sizes?: string; broken: boolean; onError: () => void }) {
  const src = imageFor(deck, code);
  const srcSet = srcSetFor(deck, code);
  if (src && !broken) return <img src={src} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt="" width={deck?.width} height={deck?.height} decoding="async" draggable={false} onError={onError} />;
  const f = fallbackLabel(code, family);
  const s = w / 64;
  return (
    <div style={{ position: 'absolute', inset: 0, background: family === 'italian' ? '#F2EBD9' : '#F2F2F2', color: f.color }}>
      <span style={{ position: 'absolute', left: 6 * s, top: 6 * s, fontFamily: 'var(--pix)', fontSize: Math.max(9, 11 * s), lineHeight: 1 }}>{f.rank}</span>
      <span style={{ position: 'absolute', left: '50%', top: '55%', transform: 'translate(-50%,-50%)', fontSize: f.suit.length > 2 ? 10 * s : 34 * s, lineHeight: 1, fontFamily: f.suit.length > 2 ? 'var(--pix)' : undefined }}>{f.suit}</span>
    </div>
  );
}

export function Back({ deck, family, sizes }: { deck: DeckInfo | null; family: 'italian' | 'french'; sizes?: string }) {
  const [broken, setBroken] = useState(false);
  if (deck?.hasBack && !broken) {
    const srcSet = srcSetFor(deck, 'back');
    return <img src={`/cards/${deck.id}/back.webp`} srcSet={srcSet} sizes={srcSet ? sizes : undefined} alt="" width={deck.width} height={deck.height} decoding="async" draggable={false} onError={() => setBroken(true)} />;
  }
  const st = DECK_STYLE[deck?.id ?? (family === 'italian' ? 'napoletane' : 'french')] ?? DECK_STYLE.napoletane;
  return <div style={{ position: 'absolute', inset: 0, ...cssText(checker(st.back[0], st.back[1])) }} />;
}

function cssText(s: string): CSSProperties {
  const out: Record<string, string> = {};
  s.split(';').forEach((decl) => {
    const i = decl.indexOf(':');
    if (i < 0) return;
    const k = decl.slice(0, i).trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase());
    out[k] = decl.slice(i + 1).trim();
  });
  return out as CSSProperties;
}
