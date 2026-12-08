import { CSSProperties, useEffect, useRef, useState } from 'react';
import { COLORS, isWild, type Card, type CmAction, type CmView } from '@enri-games/engine/src/games/colormatch';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import { Pix } from '../lighthouse/pix';
import { CardBack, CardFace, cardShell, ColorShape, CM_BODY, CM_TINT, CH, CW } from './art';
import './strings';

/* ------------------------------------------------------------------ geometry
 * Two stages, like Hopping Pigs: a wide one (opponents in a row on top, hand along the bottom) for desktops and
 * landscape, and a tall one (opponents in a grid) for portrait phones.
 */

interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number;
  /** Box of the k-th of `count` opponents. */
  opp: (k: number, count: number) => Box;
  back: { w: number; h: number };
  dirY: number;
  deck: Box; discard: Box; plate: Box; ticker: Box; me: Box;
  hand: { x: number; y: number; aw: number; w: number; minStep: number; rows: number; rowDy: number };
  pick: Box;
  font: number;
}

const ratio = CH / CW;

const WIDE: Geo = (() => {
  const W = 1120, CX = W / 2, pw = 100, ph = Math.round(pw * ratio), hw = 86;
  return {
    tall: false, W, H: 620, font: 22,
    opp: (k, count) => {
      const w = Math.min(220, 1040 / count);
      const x0 = CX - (w * count) / 2;
      return { x: x0 + k * w, y: 16, w, h: 124 };
    },
    back: { w: 40, h: Math.round(40 * ratio) },
    dirY: 146,
    deck: { x: CX - pw - 24, y: 172, w: pw, h: ph },
    discard: { x: CX + 24, y: 172, w: pw, h: ph },
    plate: { x: CX + 24 + pw + 18, y: 172, w: 200, h: ph },
    ticker: { x: 40, y: 340, w: 1040, h: 30 },
    me: { x: 40, y: 380, w: 1040, h: 30 },
    hand: { x: 40, y: 426, aw: 1040, w: hw, minStep: 34, rows: 2, rowDy: 62 },
    pick: { x: CX - 300, y: 162, w: 600, h: ph + 24 },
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
      return { x: x0 + (k % cols) * w, y: 8 + row * 68, w, h: 64 };
    },
    back: { w: 22, h: Math.round(22 * ratio) },
    dirY: 146,
    deck: { x: CX - pw - 14, y: 166, w: pw, h: ph },
    discard: { x: CX + 14, y: 166, w: pw, h: ph },
    plate: { x: 12, y: 166 + ph + 8, w: 376, h: 22 },
    ticker: { x: 12, y: 166 + ph + 32, w: 376, h: 22 },
    me: { x: 12, y: 166 + ph + 58, w: 376, h: 24 },
    hand: { x: 12, y: 166 + ph + 92, aw: 376, w: hw, minStep: 30, rows: 3, rowDy: 60 },
    pick: { x: 12, y: 160, w: 376, h: ph + 12 },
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

/** Hand order: by colour, then numbers, skip, reverse, +2; wilds last. */
const KIND_ORDER = { num: 0, skip: 1, rev: 2, d2: 3, wild: 4, w4: 5 } as const;
const sortHand = (h: Card[]) => h.slice().sort((a, b) => (a.c < 0 ? 9 : a.c) - (b.c < 0 ? 9 : b.c) || KIND_ORDER[a.k] - KIND_ORDER[b.k] || (a.n ?? 0) - (b.n ?? 0) || (a.id < b.id ? -1 : 1));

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

const ARROW = ['X...', 'XX..', 'XXX.', 'XXXX', 'XXX.', 'XX..', 'X...'];

/* ------------------------------------------------------------------ table */

export function ColormatchTable({ m }: { m: MatchCtl<CmView, CmAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const tall = useTall();
  const g = tall ? TALL : WIDE;
  const [pick, setPick] = useState<string | null>(null);
  const [call, setCall] = useState(false);
  const prevPlays = useRef<number | null>(null);
  const handMemo = useRef<{ view: CmView | null; ids: Set<string> | null; arrived: Set<string> }>({ view: null, ids: null, arrived: new Set() });

  const name = (seat: number) => (v && seat === v.me ? t('common.you') : v?.names[seat] ?? '');
  const colorName = (c: number) => t(`cm.c.${c}`);
  const cardName = (c: Card) => t(`cm.card.${c.k}`, { c: c.c >= 0 ? colorName(c.c) : '', n: c.n ?? '' });

  // sounds
  useEffect(() => {
    if (!v) return;
    const before = prevPlays.current;
    prevPlays.current = v.plays;
    if (before === null || v.plays < before) { sfx('shuffle'); return; }
    if (v.plays === before || !v.last) return;
    const l = v.last;
    if (l.type === 'play') {
      sfx('play');
      if (l.called) sfx('coin');
      if (l.caught) { sfx('back'); sfx('deal', Array.from({ length: l.caught }, (_, i) => 200 + i * 120)); }
      if (l.penalty) sfx('deal', Array.from({ length: l.penalty.n }, (_, i) => 250 + i * 110));
      if (isWild(l.card)) sfx('select');
    } else if (l.type === 'draw') sfx('deal');
    else sfx('move');
  }, [v]);

  // reset the local choices on every state change
  useEffect(() => { setPick(null); setCall(false); }, [m.tick]);

  // cards that just arrived in my hand slide in from the deck
  // (kept per view object, so a double render of the same view does not lose the animation)
  const hm = handMemo.current;
  if (hm.view !== v) {
    const ids = new Set(v?.hand.map((c) => c.id) ?? []);
    hm.arrived = hm.ids ? new Set([...ids].filter((id) => !hm.ids!.has(id))) : new Set();
    hm.ids = ids;
    hm.view = v;
  }
  const arrived = hm.arrived;

  if (!v) return null;
  const myTurn = m.myTurn && (v.phase === 'play' || v.phase === 'drawn');
  const playable = new Set(myTurn ? v.playable : []);
  const act = (a: CmAction) => { setPick(null); m.act(a); };
  const playCard = (c: Card) => {
    if (isWild(c)) { sfx('move'); setPick(pick === c.id ? null : c.id); return; }
    act({ type: 'play', card: c.id, call });
  };
  const pickCard = pick && myTurn ? v.hand.find((c) => c.id === pick) ?? null : null;

  /* ---------- seats */
  const opponents = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i + (v.me >= 0 ? 1 : 0)) % v.n).slice(0, v.me >= 0 ? v.n - 1 : v.n);
  const last = v.last;
  const active = (seat: number) => (v.phase === 'play' || v.phase === 'drawn' ? v.turn === seat : v.winner === seat);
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
    const bw = g.back.w, bh = g.back.h;
    const fanW = g.tall ? 44 : b.w - 56;
    const step = shown > 1 ? Math.min(bw * 0.45, (fanW - bw) / (shown - 1)) : 0;
    const on = active(seat);
    const hit = last?.type === 'play' && (last.penalty?.seat === seat || last.skipped === seat);
    return (
      <div key={seat} role="listitem" aria-label={`${name(seat)}: ${t(count === 1 ? 'cm.cards.one' : 'cm.cards', { n: count })}${count === 1 ? ` · ${t('cm.last')}` : ''}`}
        style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, zIndex: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 3 : 8 }}>
        <span className={`tag ${on ? 'tag--turn' : ''}`} aria-hidden="true"
          style={{ fontSize: g.font, lineHeight: `${g.font + 2}px`, maxWidth: b.w - 6, overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {on ? '▶ ' : ''}{name(seat)}
        </span>
        <div aria-hidden="true" style={{ position: 'relative', display: 'flex', alignItems: 'center', gap: g.tall ? 6 : 10, opacity: hit ? 1 : 0.95 }}>
          <span style={{ position: 'relative', width: bw + step * Math.max(0, shown - 1), height: bh }}>
            {Array.from({ length: shown }, (_, i) => (
              <span key={i} style={{ ...cardShell(bw, bh), position: 'absolute', left: i * step, top: 0 }}><CardBack w={bw} /></span>
            ))}
          </span>
          <span key={count} className="anim-fade pix" style={{ fontSize: g.tall ? 10 : 14, color: count === 1 ? 'var(--yellow)' : '#F2F2F2', textShadow: '2px 2px 0 #000' }}>{count}</span>
          {count === 1 && (
            <span className="pix cm-last" style={{ position: 'absolute', left: '50%', top: g.tall ? -4 : 6, transform: 'translateX(-50%) rotate(-6deg)', fontSize: g.tall ? 7 : 10 }}>{t('cm.last')}</span>
          )}
        </div>
      </div>
    );
  });

  /* ---------- direction of play (opponents are laid out in turn order, left to right) */
  const dirEl = (
    <div role="img" aria-label={t(v.dir === 1 ? 'cm.dir.cw' : 'cm.dir.ccw')}
      style={{ position: 'absolute', left: 0, right: 0, top: g.dirY, zIndex: 3, display: 'flex', justifyContent: 'center', gap: g.tall ? 18 : 34, transform: v.dir === 1 ? undefined : 'scaleX(-1)' }}>
      {Array.from({ length: g.tall ? 7 : 11 }, (_, i) => (
        <Pix key={i} rows={ARROW} pal={{ X: 'rgba(242,242,242,0.28)' }} px={g.tall ? 2 : 3} style={{ animation: `cm-flow 1.2s steps(1) ${i * 0.1}s infinite` }} />
      ))}
    </div>
  );

  /* ---------- deck and discard */
  const canDraw = myTurn && v.phase === 'play';
  const db = g.deck, xb = g.discard;
  const deckEl = (
    <div style={{ position: 'absolute', left: db.x, top: db.y, zIndex: 5 }}>
      {v.deckCount > 1 && <span aria-hidden="true" style={{ ...cardShell(db.w, db.h), position: 'absolute', left: 4, top: 4 }}><CardBack w={db.w} /></span>}
      {canDraw ? (
        <button type="button" className="cm-card cm-card--draw" style={cardShell(db.w, db.h)} aria-label={t('cm.draw')} onClick={() => act({ type: 'draw' })}>
          {v.deckCount > 0 && <CardBack w={db.w} />}
        </button>
      ) : (
        <span role="img" aria-label={t('cm.deck', { n: v.deckCount })} style={v.deckCount > 0 ? cardShell(db.w, db.h) : { display: 'block', width: db.w, height: db.h }}>
          {v.deckCount > 0 ? <CardBack w={db.w} /> : <span className="slot" style={{ display: 'block', width: db.w, height: db.h, opacity: 0.5 }} />}
        </span>
      )}
      <span className="pix" aria-hidden="true"
        style={{ position: 'absolute', fontSize: g.tall ? 8 : 10, color: 'var(--grey)', ...(g.tall ? { right: db.w + 10, top: db.h / 2 - 4 } : { left: 0, right: 0, top: db.h + 12, textAlign: 'center' }) }}>{v.deckCount}</span>
    </div>
  );
  const from = last?.type === 'play' ? anchor(last.seat) : null;
  const top = v.top;
  const glow = CM_TINT[v.color];
  const discardEl = (
    <div style={{ position: 'absolute', left: xb.x, top: xb.y, zIndex: 5 }}>
      {v.discardCount > 2 && <span aria-hidden="true" style={{ ...cardShell(xb.w, xb.h), position: 'absolute', left: 7, top: 5, transform: 'rotate(6deg)', background: '#1A1A1A' }} />}
      {v.discardCount > 1 && <span aria-hidden="true" style={{ ...cardShell(xb.w, xb.h), position: 'absolute', left: -6, top: 3, transform: 'rotate(-5deg)', background: '#262626' }} />}
      <span key={`d${v.plays}-${top.id}`} className={from ? 'anim-in' : undefined} role="img" aria-label={t('cm.discard', { card: cardName(top) })}
        style={{ ...cardShell(xb.w, xb.h, { boxShadow: `0 0 0 2px #000, 0 0 0 6px ${glow}, 0 0 0 8px #000` }),
          ...(from ? { ['--dx' as string]: `${from.x - (xb.x + xb.w / 2)}px`, ['--dy' as string]: `${from.y - (xb.y + xb.h / 2)}px` } : {}) } as CSSProperties}>
        <CardFace card={top} w={xb.w} />
      </span>
    </div>
  );
  const pb = g.plate;
  const plate = (
    <div role="img" aria-label={t('cm.inForce', { c: colorName(v.color) })}
      style={{ position: 'absolute', left: pb.x, top: pb.y, width: pb.w, height: pb.h, zIndex: 5, display: 'flex', alignItems: 'center', gap: 10,
        justifyContent: g.tall ? 'center' : 'flex-start', flexDirection: 'row' }}>
      <span aria-hidden="true" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: g.tall ? 20 : 36, height: g.tall ? 20 : 36, background: CM_BODY[v.color], boxShadow: '0 0 0 2px #000, 3px 3px 0 rgba(0,0,0,0.5)' }}>
        <ColorShape c={v.color} px={g.tall ? 2 : 4} />
      </span>
      <span aria-hidden="true" className="pix" style={{ fontSize: g.tall ? 9 : 12, color: glow, textShadow: '2px 2px 0 #000', textTransform: 'uppercase' }}>{colorName(v.color)}</span>
    </div>
  );

  /* ---------- last move, in words */
  const ev = (): string => {
    if (!last) return '';
    const who = name(last.seat);
    if (last.type === 'draw') return t(last.n === 0 ? 'cm.ev.noDraw' : last.kept ? 'cm.ev.draw' : 'cm.ev.drawPass', { name: who });
    if (last.type === 'pass') return t('cm.ev.keep', { name: who });
    const parts = [t('cm.ev.play', { name: who, card: cardName(last.card) })];
    if (isWild(last.card)) parts.push(t('cm.ev.color', { c: colorName(last.color) }));
    if (last.called) parts.push(t('cm.ev.called'));
    if (last.caught) parts.push(t('cm.ev.caught', { n: last.caught }));
    if (last.penalty) parts.push(t('cm.ev.penalty', { name: name(last.penalty.seat), n: last.penalty.n }));
    else if (last.skipped !== undefined) parts.push(t('cm.ev.skip', { name: name(last.skipped) }));
    if (last.reversed) parts.push(t('cm.ev.rev'));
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
        {active(v.me) ? '▶ ' : ''}{name(v.me)} · {t(v.hand.length === 1 ? 'cm.cards.one' : 'cm.cards', { n: v.hand.length })}
      </span>
      {v.hand.length === 1 && v.phase !== 'over' && <span className="pix cm-last" style={{ fontSize: g.tall ? 8 : 10 }}>{t('cm.last')}</span>}
    </div>
  );

  /* ---------- hand */
  const hand = sortHand(v.hand);
  const pos = layoutHand(hand.length, g.hand);
  const deckC = { x: db.x + db.w / 2, y: db.y + db.h / 2 };
  const handEl = (
    <div role="group" aria-label={t('cm.hand')} style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none' }}>
      {hand.map((c, i) => {
        const p = pos[i];
        const ok = playable.has(c.id);
        const sel = pickCard?.id === c.id;
        const fresh = arrived.has(c.id);
        const drawn = v.drawn === c.id;
        const st: CSSProperties = {
          ...cardShell(p.w, p.h, sel || drawn ? { boxShadow: '0 0 0 2px #000, 0 0 0 5px var(--yellow), 3px 3px 0 rgba(0,0,0,0.55)' } : undefined),
          position: 'absolute', left: p.x, top: p.y, zIndex: i + 1, pointerEvents: 'auto',
          ...(fresh ? { ['--dx' as string]: `${deckC.x - (p.x + p.w / 2)}px`, ['--dy' as string]: `${deckC.y - (p.y + p.h / 2)}px` } : {}),
        };
        const cls = [fresh && 'anim-in'].filter(Boolean).join(' ');
        const face = <CardFace card={c} w={p.w} />;
        if (!ok) {
          return <span key={c.id} role="img" aria-label={cardName(c)} className={`${cls} ${myTurn ? 'card--dim' : ''}`} style={st}>{face}</span>;
        }
        return (
          <button key={c.id} type="button" className={`${cls} cm-card cm-card--ok ${sel ? 'cm-card--sel' : ''}`} style={st}
            aria-label={t('cm.play', { card: cardName(c) })} aria-pressed={isWild(c) ? sel : undefined} onClick={() => playCard(c)}>
            {face}
          </button>
        );
      })}
    </div>
  );

  /* ---------- colour picker for wilds */
  const kb = g.pick;
  const picker = pickCard && (
    <div role="group" aria-label={t('cm.pick')} className="anim-fade"
      style={{ position: 'absolute', left: kb.x, top: kb.y, width: kb.w, height: kb.h, zIndex: 40, background: 'rgba(0,0,0,0.88)', boxShadow: '0 0 0 2px var(--yellow)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: g.tall ? 8 : 14 }}>
      <span className="pix yellow" style={{ fontSize: g.tall ? 9 : 12 }}>{t('cm.pick')}</span>
      <div style={{ display: 'flex', gap: g.tall ? 8 : 14 }}>
        {COLORS.map((_, c) => (
          <button key={c} type="button" className="cm-swatch" aria-label={t('cm.pickC', { c: colorName(c) })} autoFocus={c === 0}
            onClick={() => act({ type: 'play', card: pickCard.id, color: c, call })}
            style={{ width: g.tall ? 78 : 110, height: g.tall ? 56 : 76, background: CM_BODY[c], border: 0, boxShadow: '0 0 0 2px #000, 4px 4px 0 rgba(0,0,0,0.6)', cursor: 'pointer',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 6 }}>
            <ColorShape c={c} px={g.tall ? 3 : 4} />
            <span className="pix" style={{ fontSize: g.tall ? 7 : 9, color: '#000' }}>{colorName(c).toUpperCase()}</span>
          </button>
        ))}
      </div>
      <button type="button" className="btn" style={{ minHeight: 32, fontSize: 9 }} onClick={() => { sfx('back'); setPick(null); }}>{t('cm.cancel')}</button>
    </div>
  );

  /* ---------- status */
  let status: string;
  if (v.phase === 'finish' || v.phase === 'over') {
    status = v.handCounts[v.winner] === 0 ? (v.winner === v.me ? t('cm.st.outMe') : t('cm.st.out', { name: name(v.winner) })) : t('cm.st.blocked');
  } else if (myTurn) {
    if (pickCard) status = t('cm.st.pick');
    else if (v.phase === 'drawn') status = t('cm.st.drawn');
    else if (!v.playable.length) status = t('cm.st.none');
    else if (v.hand.length === 2) status = call ? t('cm.st.called') : t('cm.st.two');
    else status = t('cm.st.play');
  } else status = t('cm.st.wait', { name: name(v.turn) });

  const actions = myTurn && (
    <div role="group" className="game-actions" aria-label={t('common.yourTurn')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
      {v.hand.length === 2 && (
        <button type="button" className={`btn ${call ? 'btn--sel' : ''}`} style={call ? undefined : { ['--c' as string]: 'var(--yellow)' }} aria-pressed={call}
          onClick={() => { setCall(!call); sfx(call ? 'back' : 'coin'); }}>
          {t('cm.btn.call')}
        </button>
      )}
      {v.phase === 'play' && (
        <button type="button" className={`btn ${v.playable.length ? '' : 'btn--fill'}`} style={v.playable.length ? { ['--c' as string]: 'var(--cyan)' } : undefined} onClick={() => act({ type: 'draw' })}>
          {t('cm.btn.draw')}
        </button>
      )}
      {v.phase === 'drawn' && (
        <button type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => act({ type: 'pass' })}>{t('cm.btn.keep')}</button>
      )}
    </div>
  );

  /* ---------- result */
  const res = m.result;
  const outcome: 'win' | 'loss' = res && res.winners.includes(v.me) ? 'win' : 'loss';
  const seatsInOrder = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i) % v.n);
  const detail = res ? (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 8 : 12, fontSize: g.tall ? 22 : 26 }}>
      {res.winners[0] !== v.me && <p style={{ margin: 0 }}>{t('result.winner', { name: name(res.winners[0]) })}</p>}
      <span className="pix" style={{ fontSize: 9, color: 'var(--cyan)' }}>{t('cm.res.left')}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        {seatsInOrder.map((seat) => {
          const cards = v.reveal?.[seat] ?? [];
          const w = g.tall ? 18 : 26;
          return (
            <div key={seat} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, color: res.winners.includes(seat) ? 'var(--yellow)' : undefined }}>
              <span style={{ maxWidth: 140, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name(seat)}</span>
              <span style={{ display: 'flex' }} aria-hidden="true">
                {sortHand(cards).slice(0, 10).map((c, i) => <span key={c.id} style={{ ...cardShell(w, Math.round(w * ratio)), marginLeft: i ? -Math.round(w * 0.45) : 0 }}><CardFace card={c} w={w} /></span>)}
              </span>
              <span className="muted">{t('cm.res.pts', { n: res.scores?.[seat] ?? 0 })}</span>
            </div>
          );
        })}
      </div>
      {res.detail?.points ? <span className="muted" style={{ fontSize: g.tall ? 18 : 22 }}>{t('cm.res.total', { n: res.detail.points })}</span> : null}
    </div>
  ) : null;

  return (
    <div className={`cm-root ${g.tall ? 'cm-root--tall' : ''}`} style={{ display: 'contents' }}>
      <Felt w={g.W} h={g.H} label={t('cm.table')} accent="var(--cyan)">
        <div role="list" aria-label={t('cm.opponents')}>{oppEls}</div>
        {dirEl}
        {deckEl}
        {discardEl}
        {plate}
        {ticker}
        {meEl}
        {handEl}
        {picker}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {actions}
      </div>
    </div>
  );
}
