import { CSSProperties, useEffect, useRef, useState } from 'react';
import type { C8Action, C8View } from '@enri-games/engine/src/games/crazy8';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { Card, aspect } from '../../ui/Card';
import { frenchDeck, cardName as spokenCard } from '../../cards/decks';
import { sfx } from '../../lib/sfx';
import './strings';

type Suit = C8View['suit'];
const SUITS: Suit[] = ['h', 'd', 'c', 's'];
const SUIT_GLYPH: Record<Suit, string> = { h: '♥', d: '♦', c: '♣', s: '♠' };
const SUIT_INK: Record<Suit, string> = { h: '#D9262E', d: '#D9262E', c: '#111111', s: '#111111' };
const isEight = (c: string) => c[0] === '8';
const RANK_ORDER = 'A23456789TJQK';

/* ------------------------------------------------------------------ geometry
 * Two stages, like Color match: a wide one (opponents in a row on top, hand along the bottom) for desktops and
 * landscape, and a tall one (opponents in a grid) for portrait phones.
 */

interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number;
  /** Box of the k-th of `count` opponents. */
  opp: (k: number, count: number) => Box;
  back: number;
  deck: Box; discard: Box; plate: Box; info: Box; ticker: Box; me: Box;
  hand: { x: number; y: number; aw: number; w: number; minStep: number; rows: number; rowDy: number };
  pick: Box;
  font: number;
}

const DECK = frenchDeck();
const ratio = aspect(DECK, 'french');

const WIDE: Geo = (() => {
  const W = 1120, CX = W / 2, pw = 100, ph = Math.round(pw * ratio), hw = 86;
  return {
    tall: false, W, H: 620, font: 22,
    opp: (k, count) => {
      const w = Math.min(220, 1040 / count);
      const x0 = CX - (w * count) / 2;
      return { x: x0 + k * w, y: 16, w, h: 124 };
    },
    back: 40,
    deck: { x: CX - pw - 24, y: 168, w: pw, h: ph },
    discard: { x: CX + 24, y: 168, w: pw, h: ph },
    plate: { x: CX + 24 + pw + 26, y: 168, w: 200, h: ph },
    info: { x: 40, y: 168, w: CX - pw - 24 - 40 - 30, h: ph },
    ticker: { x: 40, y: 340, w: 1040, h: 30 },
    me: { x: 40, y: 380, w: 1040, h: 30 },
    hand: { x: 40, y: 426, aw: 1040, w: hw, minStep: 34, rows: 2, rowDy: 58 },
    pick: { x: CX - 300, y: 158, w: 600, h: ph + 24 },
  };
})();

const TALL: Geo = (() => {
  const W = 400, CX = W / 2, pw = 78, ph = Math.round(pw * ratio), hw = 70;
  return {
    tall: true, W, H: 640, font: 17,
    opp: (k, count) => {
      const cols = count <= 4 ? count : Math.ceil(count / 2);
      const rows = Math.ceil(count / cols);
      const row = Math.floor(k / cols), inRow = row < rows - 1 ? cols : count - cols * (rows - 1);
      const w = 376 / cols;
      const x0 = CX - (w * inRow) / 2;
      return { x: x0 + (k % cols) * w, y: 8 + row * 70, w, h: 66 };
    },
    back: 22,
    deck: { x: CX - pw - 14, y: 162, w: pw, h: ph },
    discard: { x: CX + 14, y: 162, w: pw, h: ph },
    plate: { x: CX + 14 + pw + 10, y: 162, w: W - (CX + 14 + pw + 10) - 8, h: ph },
    info: { x: 8, y: 162, w: CX - pw - 14 - 8 - 26, h: ph },
    ticker: { x: 12, y: 162 + ph + 8, w: 376, h: 22 },
    me: { x: 12, y: 162 + ph + 34, w: 376, h: 24 },
    hand: { x: 12, y: 162 + ph + 70, aw: 376, w: hw, minStep: 30, rows: 3, rowDy: 58 },
    pick: { x: 12, y: 156, w: 376, h: ph + 12 },
  };
})();

/** Pick the stage that ends up bigger on this screen (the felt then scales it to the exact space left). */
function useTall() {
  const calc = () => {
    if (typeof window === 'undefined') return false;
    const aw = Math.min(window.innerWidth, 1196) - 20, ah = window.innerHeight - 190;
    const fit = (g: Geo) => Math.min(1, aw / (g.W + 44), ah / (g.H + 44));
    return fit(TALL) > fit(WIDE) * 1.25;
  };
  const [tall, setTall] = useState(calc);
  useEffect(() => {
    const on = () => setTall(calc());
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  return tall;
}

/** Hand order: by suit (hearts, clubs, diamonds, spades: colours alternate), then rank; eights last. */
const SORT_SUIT: Record<string, number> = { h: 0, c: 1, d: 2, s: 3 };
const sortHand = (h: readonly string[]) => h.slice().sort((a, b) =>
  (isEight(a) ? 1 : 0) - (isEight(b) ? 1 : 0) || SORT_SUIT[a[1]] - SORT_SUIT[b[1]] || RANK_ORDER.indexOf(a[0]) - RANK_ORDER.indexOf(b[0]));

/** Card positions in one to `rows` rows, spread over the available width. */
function layoutHand(k: number, g: Geo['hand']) {
  const h = Math.round(g.w * ratio);
  let rows = 1;
  const stepFor = (per: number) => (per > 1 ? Math.min(g.w + 8, (g.aw - g.w) / (per - 1)) : 0);
  while (rows < g.rows && stepFor(Math.ceil(k / rows)) < g.minStep) rows++;
  const per = Math.ceil(k / rows) || 1;
  const step = stepFor(per);
  return Array.from({ length: k }, (_, i) => {
    const row = Math.floor(i / per), col = i % per;
    const inRow = row < rows - 1 ? per : k - per * (rows - 1);
    const span = g.w + step * (inRow - 1);
    return { x: g.x + (g.aw - span) / 2 + col * step, y: g.y + row * g.rowDy, w: g.w, h };
  });
}

/** A suit symbol on a white tile (black suits stay readable on the felt). */
function SuitTile({ s, size, style }: { s: Suit; size: number; style?: CSSProperties }) {
  return (
    <span aria-hidden="true" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: size, height: size, background: '#F2F2F2', color: SUIT_INK[s],
      fontSize: Math.round(size * 0.72), lineHeight: 1, boxShadow: '0 0 0 2px #000, 3px 3px 0 rgba(0,0,0,0.5)', ...style }}>
      {SUIT_GLYPH[s]}
    </span>
  );
}

/* ------------------------------------------------------------------ table */

export function Crazy8Table({ m }: { m: MatchCtl<C8View, C8Action> }) {
  const { t, lang } = useI18n();
  const v = m.view;
  const tall = useTall();
  const g = tall ? TALL : WIDE;
  const [pick, setPick] = useState<string | null>(null);
  const prev = useRef<C8View | null>(null);
  const handMemo = useRef<{ view: C8View | null; ids: Set<string> | null; hand: number; arrived: Set<string> }>({ view: null, ids: null, hand: 0, arrived: new Set() });

  const name = (seat: number) => (v && seat === v.me ? t('common.you') : v?.names[seat] ?? '');
  const suitName = (s: Suit) => t(`c8.s.${s}`);
  const cardName = (c: string) => spokenCard(c, 'french', lang);

  // sounds
  useEffect(() => {
    if (!v) return;
    const p = prev.current;
    prev.current = v;
    if (!p || v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', Array.from({ length: 5 }, (_, i) => 500 + i * 110)); return; }
    if (v.plays === p.plays || !v.last) return;
    const l = v.last;
    if (l.type === 'play') {
      sfx('play');
      if (isEight(l.card)) sfx('select');
    } else if (l.type === 'draw') {
      if (l.reshuffled) sfx('shuffle');
      sfx('deal', Array.from({ length: Math.max(1, Math.min(l.n, 6)) }, (_, i) => i * 110));
    } else sfx('move');
    if (v.phase === 'handEnd' && p.phase !== 'handEnd') sfx('coin');
  }, [v]);

  // reset the local choice on every state change
  useEffect(() => { setPick(null); }, [m.tick]);

  // cards that just arrived in my hand slide in from the stock
  // (kept per view object, so a double render of the same view does not lose the animation)
  const hm = handMemo.current;
  if (hm.view !== v) {
    const ids = new Set(v?.hand ?? []);
    const newHand = !!v && v.handNo !== hm.hand;
    hm.arrived = hm.ids && !newHand ? new Set([...ids].filter((id) => !hm.ids!.has(id))) : newHand && hm.ids ? ids : new Set();
    hm.ids = ids;
    hm.hand = v?.handNo ?? 0;
    hm.view = v;
  }
  const arrived = hm.arrived;

  if (!v) return null;
  const playing = v.phase === 'play' || v.phase === 'drawn';
  const myTurn = m.myTurn && playing;
  const playable = new Set(myTurn ? v.playable : []);
  const act = (a: C8Action) => { setPick(null); m.act(a); };
  const playCard = (c: string) => {
    if (isEight(c)) { sfx('move'); setPick(pick === c ? null : c); return; }
    act({ type: 'play', card: c });
  };
  const pickCard = pick && myTurn && v.hand.includes(pick) ? pick : null;

  /* ---------- seats */
  const opponents = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i + (v.me >= 0 ? 1 : 0)) % v.n).slice(0, v.me >= 0 ? v.n - 1 : v.n);
  const last = v.last;
  const active = (seat: number) => (playing ? v.turn === seat : v.summary?.winner === seat);
  const anchor = (seat: number) => {
    const k = opponents.indexOf(seat);
    if (k < 0) return { x: g.hand.x + g.hand.aw / 2, y: g.hand.y + 40 };
    const b = g.opp(k, opponents.length);
    return { x: b.x + b.w / 2, y: b.y + b.h / 2 };
  };

  const oppEls = opponents.map((seat, k) => {
    const b = g.opp(k, opponents.length);
    const count = v.handCounts[seat];
    const shown = Math.min(count, g.tall ? 5 : 12);
    const bw = g.back, bh = Math.round(bw * ratio);
    const fanW = g.tall ? 40 : b.w - 90;
    const step = shown > 1 ? Math.min(bw * 0.45, (fanW - bw) / (shown - 1)) : 0;
    const on = active(seat);
    const dealer = v.dealer === seat;
    return (
      <div key={seat} role="listitem" aria-label={`${name(seat)}: ${t(count === 1 ? 'c8.cards.one' : 'c8.cards', { n: count })} · ${t('c8.pts', { n: v.totals[seat] })}`}
        style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, zIndex: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 3 : 8 }}>
        <span className={`tag ${on ? 'tag--turn' : ''}`} aria-hidden="true"
          style={{ fontSize: g.font, lineHeight: `${g.font + 2}px`, maxWidth: b.w - 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {on ? '▶ ' : ''}{name(seat)}{dealer && !g.tall ? ' ·D' : ''}
        </span>
        <div aria-hidden="true" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: g.tall ? 5 : 10 }}>
          <span style={{ position: 'relative', width: bw + step * Math.max(0, shown - 1), height: bh }}>
            {Array.from({ length: shown }, (_, i) => (
              <Card key={i} code={null} deck={DECK} family="french" w={bw} x={i * step} y={0} />
            ))}
          </span>
          <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: g.tall ? 3 : 6 }}>
            <span key={count} className="anim-fade pix" style={{ fontSize: g.tall ? 10 : 14, color: count === 1 ? 'var(--yellow)' : '#F2F2F2', textShadow: '2px 2px 0 #000' }}>{count}</span>
            <span className="pix" style={{ fontSize: g.tall ? 7 : 9, color: 'var(--cyan)', textShadow: '2px 2px 0 #000', whiteSpace: 'nowrap' }}>{t('c8.ptsShort', { n: v.totals[seat] })}</span>
          </span>
        </div>
      </div>
    );
  });

  /* ---------- stock and discard */
  const canDraw = myTurn && v.phase === 'play' && v.canDraw;
  const db = g.deck, xb = g.discard;
  const deckEl = (
    <div style={{ position: 'absolute', left: db.x, top: db.y, width: db.w, height: db.h, zIndex: 5 }}>
      {v.stockCount > 1 && <Card code={null} deck={DECK} family="french" w={db.w} x={4} y={4} />}
      {v.stockCount > 0 ? (
        <Card code={null} deck={DECK} family="french" w={db.w} x={0} y={0} z={1} className={canDraw ? 'cm-card cm-card--draw' : undefined}
          label={canDraw ? t('c8.draw') : t('c8.stock', { n: v.stockCount })} onClick={canDraw ? () => act({ type: 'draw' }) : undefined} />
      ) : canDraw ? (
        <button type="button" className="slot cm-card cm-card--draw" aria-label={t('c8.draw')} onClick={() => act({ type: 'draw' })}
          style={{ position: 'absolute', inset: 0, background: 'transparent', border: 0, opacity: 0.8 }} />
      ) : (
        <span role="img" aria-label={t('c8.stock', { n: 0 })} className="slot" style={{ position: 'absolute', inset: 0, opacity: 0.5 }} />
      )}
      <span className="pix" aria-hidden="true"
        style={{ position: 'absolute', fontSize: g.tall ? 8 : 10, color: 'var(--grey)', ...(g.tall ? { right: db.w + 8, top: db.h / 2 - 4 } : { left: 0, right: 0, top: db.h + 10, textAlign: 'center' }) }}>{v.stockCount}</span>
    </div>
  );
  const from = last?.type === 'play' ? anchor(last.seat) : null;
  const discardEl = (
    <div style={{ position: 'absolute', left: xb.x, top: xb.y, width: xb.w, height: xb.h, zIndex: 5 }}>
      {v.discardCount > 2 && <span aria-hidden="true" className="card" style={{ left: 7, top: 5, width: xb.w, height: xb.h, transform: 'rotate(6deg)', background: '#1A1A1A' }} />}
      {v.discardCount > 1 && <span aria-hidden="true" className="card" style={{ left: -6, top: 3, width: xb.w, height: xb.h, transform: 'rotate(-5deg)', background: '#262626' }} />}
      <Card key={`d${v.plays}-${v.top}`} code={v.top} deck={DECK} family="french" w={xb.w} x={0} y={0} z={2}
        label={t('c8.discard', { card: cardName(v.top) })}
        from={from ? { dx: from.x - (xb.x + xb.w / 2), dy: from.y - (xb.y + xb.h / 2) } : undefined}
        style={isEight(v.top) ? { boxShadow: '0 0 0 2px #000, 0 0 0 6px var(--yellow), 0 0 0 8px #000' } : undefined} />
    </div>
  );
  const pb = g.plate;
  const named = isEight(v.top);
  const plate = (
    <div role="img" aria-label={t('c8.inForce', { s: suitName(v.suit) })}
      style={{ position: 'absolute', left: pb.x, top: pb.y, width: pb.w, height: pb.h, zIndex: 5, display: 'flex', flexDirection: 'column', alignItems: g.tall ? 'center' : 'flex-start', justifyContent: 'center', gap: g.tall ? 6 : 10 }}>
      <SuitTile key={`${v.suit}-${v.plays}`} s={v.suit} size={g.tall ? 34 : 56} style={named ? { boxShadow: '0 0 0 2px #000, 0 0 0 5px var(--yellow), 3px 3px 0 rgba(0,0,0,0.5)' } : undefined} />
      <span aria-hidden="true" className="pix" style={{ fontSize: g.tall ? 7 : 11, color: named ? 'var(--yellow)' : '#F2F2F2', textShadow: '2px 2px 0 #000', textTransform: 'uppercase', textAlign: 'center' }}>
        {suitName(v.suit)}
      </span>
      {named && <span aria-hidden="true" className="pix anim-fade" style={{ fontSize: g.tall ? 6 : 8, color: 'var(--grey)' }}>{t('c8.named')}</span>}
    </div>
  );
  const ib = g.info;
  const info = (
    <div style={{ position: 'absolute', left: ib.x, top: ib.y, width: ib.w, height: ib.h, zIndex: 5, display: 'flex', flexDirection: 'column', justifyContent: 'center',
      alignItems: g.tall ? 'flex-start' : 'flex-end', gap: g.tall ? 6 : 10 }}>
      <span className="pix" style={{ fontSize: g.tall ? 7 : 10, color: 'var(--cyan)' }}>{t('c8.handNo', { n: v.handNo })}</span>
      <span className="pix" style={{ fontSize: g.tall ? 7 : 10, color: 'var(--grey)' }}>{t('c8.target', { n: v.target })}</span>
    </div>
  );

  /* ---------- last move, in words */
  const ev = (): string => {
    if (!last) return '';
    const who = name(last.seat);
    if (last.type === 'draw') {
      const key = last.kept ? (last.n > 1 ? 'c8.ev.drawN' : 'c8.ev.draw') : (last.n > 1 ? 'c8.ev.drawNPass' : 'c8.ev.drawPass');
      const s = t(key, { name: who, n: last.n });
      return last.reshuffled ? `${t('c8.ev.shuffle')} · ${s}` : s;
    }
    if (last.type === 'pass') return t(last.kept ? 'c8.ev.keep' : 'c8.ev.pass', { name: who });
    const parts = [t('c8.ev.play', { name: who, card: cardName(last.card) })];
    if (isEight(last.card)) parts.push(t('c8.ev.suit', { s: suitName(last.suit) }));
    return parts.join(' · ');
  };
  const tb = g.ticker;
  const ticker = (
    <p aria-hidden="true" style={{ position: 'absolute', left: tb.x, top: tb.y, width: tb.w, height: tb.h, margin: 0, zIndex: 5, textAlign: 'center', fontSize: g.tall ? 18 : 24, lineHeight: `${tb.h}px`,
      color: '#9CFFB5', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {ev()}
    </p>
  );

  /* ---------- me */
  const mb = g.me;
  const meEl = v.me >= 0 && (
    <div style={{ position: 'absolute', left: mb.x, top: mb.y, width: mb.w, height: mb.h, zIndex: 6, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 12 }}>
      <span className={`tag ${active(v.me) ? 'tag--turn' : ''}`} style={{ fontSize: g.font, lineHeight: `${g.font + 2}px`, boxShadow: '0 0 0 2px var(--yellow)' }}>
        {active(v.me) ? '▶ ' : ''}{name(v.me)} · {t(v.hand.length === 1 ? 'c8.cards.one' : 'c8.cards', { n: v.hand.length })} · {t('c8.pts', { n: v.totals[v.me] })}
      </span>
    </div>
  );

  /* ---------- hand */
  const hand = sortHand(v.hand);
  const pos = layoutHand(hand.length, g.hand);
  const deckC = { x: db.x + db.w / 2, y: db.y + db.h / 2 };
  const handEl = (
    <div role="group" aria-label={t('c8.hand')} style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none' }}>
      {hand.map((c, i) => {
        const p = pos[i];
        const ok = playable.has(c);
        const sel = pickCard === c;
        const fresh = arrived.has(c);
        const drawn = v.drawn === c;
        const fromDeck = fresh ? { dx: deckC.x - (p.x + p.w / 2), dy: deckC.y - (p.y + p.h / 2) } : undefined;
        const style: CSSProperties = { pointerEvents: 'auto', ...(fresh ? { animationDelay: `${Math.min(i, 8) * 40}ms` } : {}) };
        if (!ok) {
          return <Card key={c} code={c} deck={DECK} family="french" w={p.w} x={p.x} y={p.y} z={i + 1} dim={myTurn} from={fromDeck} label={cardName(c)} style={style} />;
        }
        return (
          <Card key={c} code={c} deck={DECK} family="french" w={p.w} x={p.x} y={p.y} z={i + 1} from={fromDeck} selected={sel || drawn || undefined}
            className={`cm-card cm-card--ok ${sel ? 'cm-card--sel' : ''}`} label={t('c8.play', { card: cardName(c) })} onClick={() => playCard(c)} style={style} />
        );
      })}
    </div>
  );

  /* ---------- suit picker for eights */
  const kb = g.pick;
  const picker = pickCard && (
    <div role="group" aria-label={t('c8.pick')} className="anim-fade"
      style={{ position: 'absolute', left: kb.x, top: kb.y, width: kb.w, height: kb.h, zIndex: 40, background: 'rgba(0,0,0,0.88)', boxShadow: '0 0 0 2px var(--yellow)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: g.tall ? 8 : 14 }}>
      <span className="pix yellow" style={{ fontSize: g.tall ? 9 : 12 }}>{t('c8.pick')}</span>
      <div style={{ display: 'flex', gap: g.tall ? 8 : 14 }}>
        {SUITS.map((s, i) => (
          <button key={s} type="button" className="cm-swatch" aria-label={t('c8.pickS', { s: suitName(s) })} autoFocus={i === 0}
            onClick={() => act({ type: 'play', card: pickCard, suit: s })}
            style={{ width: g.tall ? 78 : 110, height: g.tall ? 60 : 80, background: '#F2F2F2', border: 0, boxShadow: '0 0 0 2px #000, 4px 4px 0 rgba(0,0,0,0.6)', cursor: 'pointer',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 4, color: SUIT_INK[s] }}>
            <span aria-hidden="true" style={{ fontSize: g.tall ? 30 : 40, lineHeight: 1 }}>{SUIT_GLYPH[s]}</span>
            <span className="pix" style={{ fontSize: g.tall ? 7 : 9, color: '#000' }}>{suitName(s).toUpperCase()}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn" style={{ minHeight: 32, fontSize: 9 }} onClick={() => { sfx('back'); setPick(null); }}>{t('c8.cancel')}</button>
    </div>
  );

  /* ---------- end of a hand (and the final one) */
  const sum = v.summary;
  const seatsInOrder = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i) % v.n);
  const sumTitle = () => {
    if (!sum) return '';
    if (sum.winner < 0) return t('c8.end.tie');
    const me = sum.winner === v.me;
    if (sum.blocked) return me ? t('c8.end.blockedMe', { n: sum.gained }) : t('c8.end.blocked', { name: name(sum.winner), n: sum.gained });
    return me ? t('c8.end.outMe', { n: sum.gained }) : t('c8.end.out', { name: name(sum.winner), n: sum.gained });
  };
  const scoreTable = (final: boolean) => sum && (
    <div style={{ display: 'flex', flexDirection: 'column', gap: g.tall ? 5 : 7, width: '100%' }}>
      {seatsInOrder.map((seat) => {
        const cards = sum.hands?.[seat] ?? [];
        const w = g.tall ? 16 : 24;
        const lead = final ? v.totals[seat] === Math.max(...v.totals) : sum.winner === seat;
        return (
          <div key={seat} style={{ display: 'flex', alignItems: 'center', gap: g.tall ? 6 : 10, fontSize: g.tall ? 17 : 22, color: lead ? 'var(--yellow)' : undefined }}>
            <span style={{ width: g.tall ? 80 : 150, textAlign: 'left', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name(seat)}</span>
            <span aria-label={cards.map(cardName).join(', ')} role="img" style={{ position: 'relative', flex: 1, height: Math.round(w * ratio) + 4, minWidth: 0, overflow: 'hidden' }}>
              {sortHand(cards).slice(0, 12).map((c, i) => <Card key={c} code={c} deck={DECK} family="french" w={w} x={2 + i * Math.round(w * 0.55)} y={2} z={i} label="" />)}
            </span>
            <span className="muted" style={{ width: g.tall ? 44 : 70, textAlign: 'right' }}>{sum.points[seat]}</span>
            <span style={{ width: g.tall ? 44 : 70, textAlign: 'right' }}>{v.totals[seat]}</span>
          </div>
        );
      })}
    </div>
  );
  const header = (
    <div className="pix" style={{ display: 'flex', gap: g.tall ? 6 : 10, width: '100%', fontSize: g.tall ? 7 : 9, color: 'var(--cyan)' }}>
      <span style={{ flex: 1, textAlign: 'right' }}>{t('c8.end.left')}</span>
      <span style={{ width: g.tall ? 44 + 44 + 6 : 70 + 70 + 10, textAlign: 'right' }}>{t('c8.end.total')}</span>
    </div>
  );
  const handEnd = v.phase === 'handEnd' && sum && (
    <div role="dialog" aria-live="polite" className="anim-fade"
      style={{ position: 'absolute', left: '50%', top: '48%', transform: 'translate(-50%,-50%)', zIndex: 45, width: g.tall ? 372 : 660, background: '#000',
        boxShadow: 'var(--frame), 0 0 0 12px var(--cyan)', padding: g.tall ? '12px 12px' : '18px 22px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 8 : 12 }}>
      <h2 className="pix yellow" style={{ margin: 0, fontSize: g.tall ? 10 : 14, textAlign: 'center', lineHeight: 1.5 }}>{sumTitle()}</h2>
      {header}
      {scoreTable(false)}
      {!v.totals.some((p) => p >= v.target) && <span className="pix muted" style={{ fontSize: g.tall ? 7 : 9 }}>{t('c8.end.next')}</span>}
    </div>
  );

  /* ---------- status */
  let status: string;
  if (v.phase === 'handEnd' || v.phase === 'over') {
    status = !sum ? '' : sum.blocked ? t('c8.st.blocked') : sum.winner === v.me ? t('c8.st.outMe') : t('c8.st.out', { name: name(sum.winner) });
  } else if (myTurn) {
    if (pickCard) status = t('c8.st.pick');
    else if (v.phase === 'drawn') status = t('c8.st.drawn');
    else if (!v.playable.length) status = v.canDraw ? t(v.drawMode === 'until' ? 'c8.st.noneUntil' : 'c8.st.none') : t('c8.st.stuck');
    else if (!v.canDraw) status = t('c8.st.mustPlay');
    else status = t('c8.st.play');
  } else status = t('c8.st.wait', { name: name(v.turn) });

  const actions = myTurn && (
    <div role="group" className="game-actions" aria-label={t('common.yourTurn')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      {v.phase === 'play' && v.canDraw && (
        <button type="button" className={`btn ${v.playable.length ? '' : 'btn--fill'}`} style={v.playable.length ? { ['--c' as string]: 'var(--cyan)' } : undefined} onClick={() => act({ type: 'draw' })}>
          {t('c8.btn.draw')}
        </button>
      )}
      {v.phase === 'play' && !v.canDraw && !v.playable.length && (
        <button type="button" className="btn btn--fill" onClick={() => act({ type: 'pass' })}>{t('c8.btn.pass')}</button>
      )}
      {v.phase === 'drawn' && (
        <button type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => act({ type: 'pass' })}>{t('c8.btn.keep')}</button>
      )}
    </div>
  );

  /* ---------- result */
  const res = m.result;
  const outcome: 'win' | 'loss' = res && res.winners.includes(v.me) ? 'win' : 'loss';
  const detail = res ? (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 8 : 12, fontSize: g.tall ? 22 : 26, width: g.tall ? 340 : 640, maxWidth: '100%' }}>
      {!res.winners.includes(v.me) && <p style={{ margin: 0 }}>{t('result.winner', { name: res.winners.map(name).join(', ') })}</p>}
      {sum && <span className="pix" style={{ fontSize: g.tall ? 8 : 10, color: 'var(--yellow)', lineHeight: 1.5 }}>{sumTitle()}</span>}
      {header}
      {scoreTable(true)}
      <span className="muted" style={{ fontSize: g.tall ? 18 : 22 }}>{t('c8.res.target', { n: v.target, h: v.handNo })}</span>
    </div>
  ) : null;

  return (
    <div className={`cm-root ${g.tall ? 'cm-root--tall' : ''}`} style={{ display: 'contents' }}>
      <Felt w={g.W} h={g.H} label={t('c8.table')} accent="var(--magenta)">
        <div role="list" aria-label={t('c8.opponents')}>{oppEls}</div>
        {info}
        {deckEl}
        {discardEl}
        {plate}
        {ticker}
        {meEl}
        {handEl}
        {picker}
        {handEnd}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {actions}
      </div>
    </div>
  );
}
