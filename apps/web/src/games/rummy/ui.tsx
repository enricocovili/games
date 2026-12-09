/** Shared table pieces for the rummy games (Scala 40, Pinnacola). */
import { CSSProperties, ReactNode, useMemo, useState } from 'react';
import { face, frRankChar, frSuit, isJoker, rummyRules } from '@enri-games/engine';
import type { DeckInfo } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import './strings';

type Meld = rummyRules.Meld;
type T = (k: string, v?: Record<string, string | number>) => string;

export const SUIT_SYM: Record<string, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };
export const SUIT_COLOR: Record<string, string> = { h: '#D9262E', d: '#D9262E', c: '#111', s: '#111' };

/** "8♥", "10♠", "Joker". */
export function cardName(c: string, t: T): string {
  const f = face(c);
  if (isJoker(f)) return t('rummy.joker');
  const r = frRankChar(f);
  return `${r === 'T' ? '10' : r}${SUIT_SYM[frSuit(f)]}`;
}

/** What the wild at index i stands for, e.g. "6♥" (run) or "7" (set). */
export function repName(m: Meld, i: number): string {
  const r = rummyRules.repOf(m, i);
  return `${rummyRules.rankLabel(r.rank)}${r.suit ? SUIT_SYM[r.suit] : ''}`;
}

/** Card name for pixel-font buttons: the suit glyph is drawn with the terminal font (the pixel font lacks it). */
export function CardTxt({ c, t }: { c: string; t: T }) {
  const f = face(c);
  if (isJoker(f)) return <>{t('rummy.joker')}</>;
  const r = frRankChar(f);
  return <span>{r === 'T' ? '10' : r}<span style={{ fontFamily: 'var(--term)', fontSize: '1.7em', lineHeight: 0, verticalAlign: '-0.12em' }}>{SUIT_SYM[frSuit(f)]}</span></span>;
}

/** Translate a string containing a {c} card placeholder, rendering the card with CardTxt. */
export function withCard(t: T, key: string, c: string, vars: Record<string, string | number> = {}): ReactNode {
  const parts = t(key, { ...vars, c: '\u0000' }).split('\u0000');
  return <>{parts.map((p, i) => <span key={i}>{p}{i < parts.length - 1 && <CardTxt c={c} t={t} />}</span>)}</>;
}

export const cardsLabel = (n: number, t: T) => (n === 1 ? t('rummy.card1') : t('rummy.cards', { n }));

/** Multi-select over a set of currently allowed cards (stale picks drop out automatically). */
export function useSelection(allowed: string[]) {
  const [sel, setSel] = useState<string[]>([]);
  const selected = useMemo(() => sel.filter((c) => allowed.includes(c)), [sel, allowed]);
  return {
    selected,
    toggle: (c: string) => setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s.filter((x) => allowed.includes(x)), c])),
    clear: () => setSel([]),
    set: (cs: string[]) => setSel(cs),
  };
}

export function useSort() {
  const [byRank, setByRank] = useState(false);
  return { byRank, toggle: () => setByRank((b) => !b) };
}

/* ----------------------------------------------------------------- hand */

export function RummyHand(p: {
  cards: string[]; selected: string[]; onToggle?: (c: string) => void; deck: DeckInfo | null;
  x0: number; x1: number; y: number; cw: number; label: (c: string) => string; fresh?: string[];
}) {
  const n = p.cards.length;
  const span = p.x1 - p.x0;
  const step = n > 1 ? Math.min(p.cw + 8, (span - p.cw) / (n - 1)) : 0;
  const total = p.cw + step * Math.max(0, n - 1);
  const left = p.x0 + (span - total) / 2;
  return (
    <>
      {p.cards.map((c, i) => {
        const on = p.selected.includes(c);
        return (
          <Card key={c} code={c} deck={p.deck} family="french" w={p.cw} x={Math.round(left + i * step)} y={p.y - (on ? 18 : 0)} z={20 + i}
            selected={on} onClick={p.onToggle ? () => p.onToggle!(c) : undefined} disabled={!p.onToggle} label={p.label(c)}
            from={p.fresh?.includes(c) ? { dx: 0, dy: -160 } : undefined} />
        );
      })}
    </>
  );
}

/* ----------------------------------------------------------------- melds */

export interface MeldGroup { key: string; label: string; active?: boolean; color?: string; melds: Meld[] }
export type MeldTarget = 'attach' | 'swap' | null;

interface Placed { m: Meld; x: number; y: number; w: number }

function layoutMelds(groups: MeldGroup[], box: { x: number; y: number; w: number; h: number }, labelW: number, cw: number, ch: number) {
  const step = Math.round(cw * 0.36);
  const tagH = 15;
  const rowH = ch + tagH + 8;
  const placed: Placed[] = [];
  const labels: { g: MeldGroup; y: number }[] = [];
  let y = box.y;
  for (const g of groups) {
    if (!g.melds.length) continue;
    labels.push({ g, y });
    let x = box.x + labelW;
    for (const m of g.melds) {
      const w = cw + (m.cards.length - 1) * step;
      if (x + w > box.x + box.w && x > box.x + labelW) { x = box.x + labelW; y += rowH; }
      placed.push({ m, x, y, w });
      x += w + 14;
    }
    y += rowH;
  }
  return { placed, labels, height: y - box.y, step, tagH };
}

export function MeldsArea(p: {
  groups: MeldGroup[]; box: { x: number; y: number; w: number; h: number }; deck: DeckInfo | null; t: T;
  target?: (m: Meld) => MeldTarget; onPick?: (m: Meld) => void; labelW?: number; empty?: string;
}) {
  const labelW = p.labelW ?? 118;
  const ar = aspect(p.deck, 'french');
  let L = null as ReturnType<typeof layoutMelds> | null, cw = 54;
  for (const w of [56, 50, 45, 40, 36, 32, 28]) {
    cw = w;
    L = layoutMelds(p.groups, p.box, labelW, w, Math.round(w * ar));
    if (L.height <= p.box.h) break;
  }
  const ch = Math.round(cw * ar);
  if (!L || !L.placed.length) {
    return p.empty ? <div className="muted" style={{ position: 'absolute', left: p.box.x + p.box.w / 2, top: p.box.y + p.box.h / 2 - 12, transform: 'translateX(-50%)', fontSize: 22 }}>{p.empty}</div> : null;
  }
  return (
    <>
      {L.labels.map(({ g, y }) => (
        <div key={`l${g.key}`} style={{ position: 'absolute', left: p.box.x, top: y + L!.tagH + ch / 2 - 13, width: labelW - 10, zIndex: 4 }}>
          <span className={`tag ${g.active ? 'tag--turn' : ''}`} style={{ display: 'inline-block', maxWidth: labelW - 10, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 20, color: g.active ? undefined : g.color }}>{g.label}</span>
        </div>
      ))}
      {L.placed.map(({ m, x, y, w }) => {
        const tg = p.target?.(m) ?? null;
        const ring: CSSProperties = tg ? { boxShadow: `0 0 0 3px ${tg === 'swap' ? 'var(--cyan)' : 'var(--yellow)'}`, background: 'rgba(0,0,0,0.25)' } : {};
        return (
          <div key={m.id} style={{ position: 'absolute', left: x, top: y, width: w, height: ch + L!.tagH, zIndex: 6, ...ring }}>
            {m.cards.map((c, i) => (
              <Card key={c} code={c} deck={p.deck} family="french" w={cw} x={i * L!.step} y={L!.tagH} z={i} label={cardName(c, p.t)} />
            ))}
            {m.wilds.map((i) => (
              <span key={`w${i}`} aria-hidden="true" style={{ position: 'absolute', left: i * L!.step - 2, top: -2, zIndex: 30, fontFamily: 'var(--term)', fontSize: 17, lineHeight: '14px', padding: '0 3px', background: 'var(--yellow)', color: '#000', boxShadow: '0 0 0 2px #000', whiteSpace: 'nowrap' }}>
                ={repName(m, i)}
              </span>
            ))}
            {tg && p.onPick && (
              <button type="button" onClick={() => p.onPick!(m)} aria-label={`${tg === 'swap' ? p.t('rummy.swapIn') : p.t('rummy.attachTo')}: ${m.cards.map((c) => cardName(c, p.t)).join(' ')}`}
                style={{ position: 'absolute', inset: -4, zIndex: 40, background: 'transparent', border: 0, cursor: 'pointer' }} />
            )}
          </div>
        );
      })}
    </>
  );
}

/* ----------------------------------------------------------------- piles + seats */

export function StockPile({ x, y, cw, count, deck, label, onClick, disabled }: { x: number; y: number; cw: number; count: number; deck: DeckInfo | null; label: string; onClick?: () => void; disabled?: boolean }) {
  const layers = Math.max(count > 0 ? 1 : 0, Math.min(4, Math.ceil(count / 15)));
  const ch = Math.round(cw * aspect(deck, 'french'));
  return (
    <>
      {count === 0 && <div className="slot" style={{ position: 'absolute', left: x, top: y, width: cw, height: ch }} />}
      {Array.from({ length: layers }, (_, i) => {
        const top = i === layers - 1;
        return <Card key={`s${i}`} code={null} deck={deck} family="french" w={cw} x={x - i * 2} y={y - i * 2} z={3 + i}
          onClick={top && onClick ? onClick : undefined} disabled={disabled} label={top ? label : undefined} />;
      })}
      <span className="tag" style={{ position: 'absolute', left: x + cw / 2, top: y + ch + 8, transform: 'translateX(-50%)', color: '#9CFFB5', background: 'transparent', fontSize: 20 }}>{label}</span>
    </>
  );
}

/** Opponent: name tag, face-down mini fan and a status line. */
export function OppSeat({ x, y, name, active, count, sub, deck, compact }: { x: number; y: number; name: string; active: boolean; count: number; sub?: ReactNode; deck: DeckInfo | null; compact?: boolean }) {
  const w = 24, shown = Math.min(count, 16), step = compact ? 4 : 6;
  const h = Math.round(w * aspect(deck, 'french'));
  const fanW = w + Math.max(0, shown - 1) * step;
  return (
    <div style={{ position: 'absolute', left: x, top: y, transform: 'translateX(-50%)', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, zIndex: 8 }}>
      <span className={`tag ${active ? 'tag--turn' : ''}`}>{active ? '▶ ' : ''}{name}</span>
      <div style={{ display: 'flex', flexDirection: compact ? 'column' : 'row', alignItems: 'center', gap: compact ? 2 : 8 }}>
        <div style={{ position: 'relative', width: fanW, height: h }}>
          {Array.from({ length: shown }, (_, i) => <Card key={i} code={null} deck={deck} family="french" w={w} x={i * step} y={0} z={i} />)}
        </div>
        {sub && <span style={{ fontSize: 20, color: '#9CFFB5', whiteSpace: 'nowrap' }}>{sub}</span>}
      </div>
    </div>
  );
}

/** Centered panel on the felt (end-of-hand summary). */
export function FeltPanel({ children, w = 560 }: { children: ReactNode; w?: number }) {
  return (
    <div className="anim-fade" role="dialog" aria-live="polite" style={{ position: 'absolute', left: '50%', top: '46%', transform: 'translate(-50%,-50%)', zIndex: 45, width: w, maxWidth: '90%', background: '#000', boxShadow: 'var(--frame), 0 0 0 12px var(--cyan)', padding: '18px 22px', display: 'flex', flexDirection: 'column', gap: 10 }}>
      {children}
    </div>
  );
}

/** Small button styled like the mockup's action buttons. */
export function ActBtn({ children, onClick, disabled, fill, color, title }: { children: ReactNode; onClick: () => void; disabled?: boolean; fill?: boolean; color?: string; title?: string }) {
  return (
    <button type="button" className={`btn ${fill ? 'btn--fill' : ''}`} onClick={onClick} disabled={disabled} title={title}
      style={color ? ({ ['--c' as string]: color } as CSSProperties) : undefined}>
      <span>{children}</span>{/* one flex item, so a label that wraps on phones flows as one line of text */}
    </button>
  );
}
