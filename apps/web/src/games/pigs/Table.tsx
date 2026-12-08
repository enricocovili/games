import { CSSProperties, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FINISH, PIGS, type Card, type PigsAction, type PigsView } from '@enri-games/engine/src/games/pigs';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import { CardBack, CardFace, cardShell, CW, CH, Flag, Heart, PigSprite } from './art';
import { PIG_H, PIG_W } from './sprite';
import './strings';

/* ------------------------------------------------------------------ geometry
 * Two stages: a wide one (track left → right) for desktops and landscape, a tall one (track bottom → top)
 * for portrait phones. Each pig keeps its own lane; spaces 1–10 hold one pig at a time.
 */

interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number; px: number;
  tile: (p: number) => Box;
  label: (p: number) => Box;
  pigAt: (p: number, pig: number) => { x: number; y: number };
  /** Offset of the top of a hop, relative to the straight line. */
  arc: { dx: number; dy: number };
  players: Box; ticker: Box; mine: Box;
  hand: { x: number; y: number; w: number; h: number; gap: number };
}

const WIDE: Geo = (() => {
  const X0 = 56, COL = 84, Y0 = 54, TH = 294, LANE = 47, px = 3;
  const tile = (p: number): Box => ({ x: X0 + p * COL, y: Y0, w: COL, h: TH });
  return {
    tall: false, W: 1120, H: 600, px, tile,
    label: (p) => ({ x: X0 + p * COL, y: Y0 + TH + 4, w: COL, h: 20 }),
    pigAt: (p, pig) => ({ x: X0 + p * COL + (COL - PIG_W * px) / 2, y: Y0 + 8 + pig * LANE }),
    arc: { dx: 0, dy: -26 },
    players: { x: 60, y: 14, w: 1000, h: 30 },
    ticker: { x: 60, y: 376, w: 1000, h: 26 },
    mine: { x: 44, y: 412, w: 262, h: 160 },
    hand: { x: (1120 - (4 * CW + 3 * 14)) / 2, y: 428, w: CW, h: CH, gap: 14 },
  };
})();

const TALL: Geo = (() => {
  const X0 = 44, TW = 340, Y0 = 58, END = 40, ROW = 28, px = 2;
  const rowY = (p: number) => (p === FINISH ? Y0 : p === 0 ? Y0 + END + 10 * ROW : Y0 + END + (10 - p) * ROW);
  const rowH = (p: number) => (p === 0 || p === FINISH ? END : ROW);
  const hw = 84, hh = Math.round(84 * (CH / CW));
  return {
    tall: true, W: 400, H: 640, px,
    tile: (p) => ({ x: X0, y: rowY(p), w: TW, h: rowH(p) }),
    label: (p) => ({ x: 6, y: rowY(p), w: X0 - 8, h: rowH(p) }),
    pigAt: (p, pig) => ({ x: X0 + 7 + pig * 55, y: rowY(p) + (rowH(p) - PIG_H * px) / 2 }),
    arc: { dx: 14, dy: -6 },
    players: { x: 30, y: 6, w: 340, h: 48 },
    ticker: { x: 16, y: Y0 + 2 * END + 10 * ROW + 6, w: 368, h: 22 },
    mine: { x: 20, y: Y0 + 2 * END + 10 * ROW + 32, w: 360, h: 34 },
    hand: { x: (400 - (4 * hw + 3 * 8)) / 2, y: 640 - hh - 16, w: hw, h: hh, gap: 8 },
  };
})();

/** Pick the stage that ends up bigger on this screen (the felt then scales it to the exact space left). */
function useTall() {
  const calc = () => {
    if (typeof window === 'undefined') return false;
    const aw = Math.min(window.innerWidth, 1196) - 20, ah = window.innerHeight - 170;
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

const HOP_MS = 190;
const reduced = () => typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

/* ------------------------------------------------------------------ a pig on the track */

interface PigProps {
  pig: number; x: number; y: number; px: number; z: number; stage: string;
  /** Cells to hop through to reach (x, y), when this pig made the last move. */
  path: { x: number; y: number }[] | null;
  arc: { dx: number; dy: number };
  mine: boolean; label: string;
  onPick?: () => void; pickLabel?: string;
}

function RacePig(p: PigProps) {
  const ref = useRef<HTMLDivElement>(null);
  const prev = useRef<{ x: number; y: number; stage: string } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current, from = prev.current;
    prev.current = { x: p.x, y: p.y, stage: p.stage };
    if (!el || !from || from.stage !== p.stage || (from.x === p.x && from.y === p.y) || reduced()) return;
    const end = p.path?.[p.path.length - 1];
    const pts = [from, ...(p.path && end && end.x === p.x && end.y === p.y ? p.path : [{ x: p.x, y: p.y }])];
    const seg = pts.length - 1;
    const frames: Keyframe[] = [];
    pts.forEach((q, i) => {
      if (i > 0) {
        const a = pts[i - 1];
        frames.push({ transform: `translate(${(a.x + q.x) / 2 + p.arc.dx}px, ${(a.y + q.y) / 2 + p.arc.dy}px) scale(1.18)`, offset: (i - 0.5) / seg, easing: 'ease-in' });
      }
      frames.push({ transform: `translate(${q.x}px, ${q.y}px)`, offset: i / seg, easing: 'ease-out' });
    });
    el.animate(frames, { duration: HOP_MS * seg });
  }, [p.x, p.y, p.stage]); // eslint-disable-line react-hooks/exhaustive-deps

  const sprite = <PigSprite pig={p.pig} px={p.px} />;
  const heart = p.mine && <Heart px={p.px} style={{ position: 'absolute', left: -2 * p.px, top: -3 * p.px }} />;
  const box: CSSProperties = { position: 'absolute', left: 0, top: 0, zIndex: p.z, transform: `translate(${p.x}px, ${p.y}px)`, width: PIG_W * p.px, height: PIG_H * p.px };
  return (
    <div ref={ref} style={box}>
      {p.onPick ? (
        <button type="button" className="pg-pick" onClick={p.onPick} aria-label={p.pickLabel}
          style={{ position: 'absolute', inset: -4, padding: 4, border: 0, background: 'transparent', cursor: 'pointer' }}>
          <span className="pg-bob" style={{ display: 'block', position: 'relative' }}>{sprite}{heart}</span>
        </button>
      ) : (
        <span role="img" aria-label={p.label} style={{ display: 'block', position: 'relative' }}>{sprite}{heart}</span>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ table */

export function PigsTable({ m }: { m: MatchCtl<PigsView, PigsAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const tall = useTall();
  const g = tall ? TALL : WIDE;
  const [sel, setSel] = useState<string | null>(null);
  const prevPlays = useRef<number | null>(null);

  const name = (seat: number) => (v && seat === v.me ? t('common.you') : v?.names[seat] ?? '');
  const pigName = (pig: number) => t('pg.pig', { c: t(`pg.c.${pig}`) });
  const where = (p: number) => (p === 0 ? t('pg.start') : p === FINISH ? t('pg.line') : t('pg.space', { n: p }));
  const cardName = (c: Card) => (c.kind === 'pig' ? t('pg.card.pig', { pig: pigName(c.pig), n: c.n }) : t(c.kind === 'jolly' ? 'pg.card.jolly' : 'pg.card.mud'));

  // sounds: a hop per space crossed, a squelch for mud
  useEffect(() => {
    if (!v) return;
    const before = prevPlays.current;
    prevPlays.current = v.plays;
    if (before === null || v.plays < before) { sfx('shuffle'); return; }
    if (v.plays === before || !v.last) return;
    const l = v.last;
    const steps = Math.abs(l.to - l.from);
    if (!steps) sfx('back');
    else if (l.to < l.from) { sfx('back'); sfx('hop', Array.from({ length: steps }, (_, i) => i * HOP_MS)); }
    else sfx('hop', Array.from({ length: steps }, (_, i) => i * HOP_MS));
  }, [v]);

  useEffect(() => { setSel(null); }, [m.tick]);

  if (!v) return null;
  const myTurn = m.myTurn && v.phase === 'play';
  const selCard = myTurn && sel ? v.hand.find((c) => c.id === sel) ?? null : null;
  const act = (a: PigsAction) => { setSel(null); m.act(a); };
  const mine = new Set(v.mine);
  const stage = tall ? 'tall' : 'wide';

  /* ---------- track */
  const tiles = Array.from({ length: FINISH + 1 }, (_, p) => {
    const b = g.tile(p);
    const end = p === 0 || p === FINISH;
    const bg: CSSProperties = p === FINISH
      ? { backgroundColor: '#E8E8E8', backgroundImage: 'conic-gradient(#3A3A3A 25%, transparent 0 50%, #3A3A3A 0 75%, transparent 0)', backgroundSize: '16px 16px' }
      : p === 0 ? { backgroundColor: '#14532D' } : { backgroundColor: p % 2 ? '#7A4A22' : '#6A3E1A' };
    const inset = g.tall ? { left: b.x, top: b.y + 1, width: b.w, height: b.h - 2 } : { left: b.x + 1, top: b.y, width: b.w - 2, height: b.h };
    return <div key={`t${p}`} aria-hidden="true" style={{ position: 'absolute', ...inset, ...bg, boxShadow: end ? '0 0 0 2px #000' : undefined, zIndex: 1 }} />;
  });
  const labels = Array.from({ length: FINISH + 1 }, (_, p) => {
    const b = g.label(p);
    return (
      <div key={`l${p}`} aria-hidden="true" style={{ position: 'absolute', left: b.x, top: b.y, width: b.w, height: b.h, zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        {p === FINISH ? <Flag px={2} /> : <span className="pix" style={{ fontSize: p === 0 ? 9 : 11, color: p === 0 ? 'var(--green)' : '#F2EBD9', textShadow: '2px 2px 0 #000' }}>{p === 0 ? t('pg.go') : p}</span>}
      </div>
    );
  });
  // faint lane lines, so the six lanes read as a racecourse
  const lanes = PIGS.map((_, pig) => {
    const a = g.pigAt(0, pig), b = g.pigAt(FINISH, pig);
    const s = g.px;
    const st: CSSProperties = g.tall
      ? { left: a.x + (PIG_W * s) / 2 - 1, top: b.y, width: 2, height: a.y - b.y + PIG_H * s }
      : { left: a.x, top: a.y + PIG_H * s + 2, width: b.x - a.x + PIG_W * s, height: 2 };
    return <div key={`ln${pig}`} aria-hidden="true" style={{ position: 'absolute', ...st, background: 'rgba(0,0,0,0.18)', zIndex: 2 }} />;
  });

  const last = v.last;
  const pigsOnTrack = PIGS.map((_, pig) => {
    const { x, y } = g.pigAt(v.pos[pig], pig);
    let path: { x: number; y: number }[] | null = null;
    if (last && last.pig === pig && last.to === v.pos[pig] && last.from !== last.to) {
      const dir = Math.sign(last.to - last.from);
      path = [];
      for (let q = last.from + dir; dir > 0 ? q <= last.to : q >= last.to; q += dir) path.push(g.pigAt(q, pig));
    }
    const pick = selCard ? () => act({ type: 'play', card: selCard.id, pig }) : undefined;
    const label = t('pg.at', { pig: pigName(pig), where: where(v.pos[pig]) }) + (mine.has(pig) ? ` (${t('pg.yours')})` : '');
    return (
      <RacePig key={pig} pig={pig} x={x} y={y} px={g.px} z={last?.pig === pig ? 12 : 10} stage={stage} path={path} arc={g.arc}
        mine={mine.has(pig)} label={label} onPick={pick}
        pickLabel={selCard ? t(selCard.kind === 'jolly' ? 'pg.tgt.jolly' : 'pg.tgt.mud', { pig: pigName(pig) }) : undefined} />
    );
  });

  /* ---------- players */
  const order = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i) % v.n);
  const pb = g.players;
  const players = (
    <div role="list" aria-label={t('pg.players')} style={{ position: 'absolute', left: pb.x, top: pb.y, width: pb.w, height: pb.h, zIndex: 5, display: 'flex', flexWrap: 'wrap', alignContent: 'center', justifyContent: 'center', gap: g.tall ? '4px 6px' : 10 }}>
      {order.map((seat) => {
        const active = (v.phase === 'play' && v.turn === seat) || (v.phase !== 'play' && last?.seat === seat);
        return (
          <span role="listitem" key={seat} className={`tag ${active ? 'tag--turn' : ''}`}
            style={{ fontSize: g.tall ? 18 : 22, lineHeight: g.tall ? '20px' : '26px', maxWidth: g.tall ? 108 : 200, overflow: 'hidden', textOverflow: 'ellipsis', boxShadow: seat === v.me ? '0 0 0 2px var(--yellow)' : undefined }}>
            {active ? '▶ ' : ''}{name(seat)}
          </span>
        );
      })}
    </div>
  );

  /* ---------- last move, in words */
  const ev = (): string => {
    if (!last) return '';
    const who = name(last.seat), pig = pigName(last.pig);
    const c = last.card;
    let s = c.kind === 'pig' ? t('pg.ev.card', { name: who, pig, n: c.n }) : t(c.kind === 'jolly' ? 'pg.ev.jolly' : 'pg.ev.mud', { name: who, pig });
    if (last.from === last.to) s += ` · ${t('pg.ev.none')}`;
    else if (last.hops) {
      const back = last.to < last.from;
      s += ` · ${t(back ? (last.hops === 1 ? 'pg.ev.slide.one' : 'pg.ev.slide') : last.hops === 1 ? 'pg.ev.hop.one' : 'pg.ev.hop', { h: last.hops })}`;
    }
    return s;
  };
  const tb = g.ticker;
  const ticker = (
    <p aria-hidden="true" style={{ position: 'absolute', left: tb.x, top: tb.y, width: tb.w, height: tb.h, margin: 0, zIndex: 5, textAlign: 'center', fontSize: g.tall ? 19 : 24, lineHeight: `${tb.h}px`,
      color: '#9CFFB5', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
      {ev()}
    </p>
  );

  /* ---------- my secret pigs (+ deck on the tall stage) */
  const mb = g.mine;
  const myPigs = v.mine.length > 0 && (
    g.tall ? (
      <div style={{ position: 'absolute', left: mb.x, top: mb.y, width: mb.w, height: mb.h, zIndex: 5, display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="pix" style={{ fontSize: 8, color: 'var(--yellow)', lineHeight: 1.4 }}>{t(v.mine.length > 1 ? 'pg.myPigs' : 'pg.myPig')}</span>
        {v.mine.map((p) => <span key={p} role="img" aria-label={pigName(p)} style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'rgba(0,0,0,0.55)', padding: '3px 5px', boxShadow: '0 0 0 2px var(--yellow)' }}><PigSprite pig={p} px={2} /></span>)}
        <span className="muted" style={{ marginLeft: 'auto', fontSize: 18 }}>{t('pg.deck', { n: v.deckCount })}</span>
      </div>
    ) : (
      <div style={{ position: 'absolute', left: mb.x, top: mb.y, width: mb.w, height: mb.h, zIndex: 5, background: 'rgba(0,0,0,0.55)', boxShadow: '0 0 0 2px var(--yellow)',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 8 }}>
        <span className="pix" style={{ fontSize: 10, color: 'var(--yellow)' }}>{t(v.mine.length > 1 ? 'pg.myPigs' : 'pg.myPig')}</span>
        <div style={{ display: 'flex', gap: 18 }}>
          {v.mine.map((p) => (
            <span key={p} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
              <PigSprite pig={p} px={v.mine.length > 1 ? 4 : 5} title={pigName(p)} />
              <span style={{ fontSize: 20, lineHeight: 1 }}>{t(`pg.c.${p}`)}</span>
            </span>
          ))}
        </div>
        <span className="muted" style={{ fontSize: 18, lineHeight: 1 }}>{t('pg.secret')}</span>
      </div>
    )
  );

  /* ---------- hand */
  const hb = g.hand;
  const labelsCard = { jolly: t('pg.jolly'), mud: t('pg.mud'), any: t('pg.any') };
  const hand = (
    <div role="group" aria-label={t('pg.hand')} style={{ position: 'absolute', left: hb.x, top: hb.y, zIndex: 20, display: 'flex', gap: hb.gap }}>
      {v.hand.map((c, i) => {
        const on = sel === c.id && myTurn;
        const st = cardShell(hb.w, hb.h, on ? { boxShadow: '0 0 0 2px #000, 0 0 0 5px var(--yellow)' } : undefined);
        const face = <CardFace card={c} w={hb.w} labels={labelsCard} />;
        if (!myTurn) return <span key={c.id} role="img" aria-label={cardName(c)} style={st}>{face}</span>;
        return (
          <button key={c.id} type="button" className={`pg-card ${on ? 'pg-card--sel' : ''}`} style={st} aria-pressed={c.kind === 'pig' ? undefined : on}
            aria-label={t('pg.play', { card: cardName(c) })} autoFocus={i === 0}
            onClick={() => {
              if (c.kind === 'pig') { act({ type: 'play', card: c.id }); return; }
              sfx('move');
              setSel(on ? null : c.id);
            }}>
            {face}
          </button>
        );
      })}
    </div>
  );

  /* ---------- deck and discard (wide stage) */
  const piles = !g.tall && (
    <div style={{ position: 'absolute', left: 830, top: 420, zIndex: 5, display: 'flex', gap: 22 }}>
      {[0, 1].map((k) => {
        const w = 76, h = Math.round(76 * (CH / CW));
        const top = v.discardTop;
        return (
          <div key={k} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            {k === 0
              ? <span style={cardShell(w, h)} role="img" aria-label={t('pg.deck', { n: v.deckCount })}>{v.deckCount > 0 && <CardBack w={w} />}</span>
              : top
                ? <span key={`d${v.plays}`} className="anim-in" style={{ ...cardShell(w, h), ['--dy' as string]: '-40px' }} role="img" aria-label={`${t('pg.discard')}: ${cardName(top)}`}><CardFace card={top} w={w} labels={labelsCard} /></span>
                : <span className="slot" style={{ width: w, height: h, opacity: 0.5 }} />}
            <span className="muted" style={{ fontSize: 18, lineHeight: 1 }}>{k === 0 ? t('pg.deck', { n: v.deckCount }) : t('pg.discard')}</span>
          </div>
        );
      })}
    </div>
  );

  /* ---------- status */
  let status: string;
  if (v.phase !== 'play') {
    const winner = v.pos.findIndex((p) => p === FINISH);
    status = winner >= 0 ? t('pg.st.finish', { pig: pigName(winner) }) : ev();
  } else if (myTurn) status = selCard ? t(selCard.kind === 'jolly' ? 'pg.st.jolly' : 'pg.st.mud') : t('pg.st.play');
  else status = t('pg.st.wait', { name: name(v.turn) });

  /* ---------- result: final order and everybody's secret pigs */
  const res = m.result;
  const outcome: 'win' | 'loss' | 'draw' = !res ? 'draw' : res.winners.includes(v.me) ? (res.winners.length > 1 ? 'draw' : 'win') : 'loss';
  const place = (pig: number) => 1 + v.pos.filter((p) => p > v.pos[pig]).length;
  const detail = res ? (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: g.tall ? 8 : 12, fontSize: g.tall ? 22 : 26 }}>
      {res.winners.length === 1 && res.winners[0] !== v.me && <p style={{ margin: 0 }}>{t('result.winner', { name: name(res.winners[0]) })}</p>}
      <span className="pix" style={{ fontSize: 9, color: 'var(--cyan)' }}>{t('pg.order')}</span>
      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: g.tall ? 6 : 14 }}>
        {v.ranking.map((pig) => (
          <span key={pig} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span className="pix" style={{ fontSize: 9, color: place(pig) === 1 ? 'var(--yellow)' : 'var(--fg)' }}>{t('pg.place', { n: place(pig) })}</span>
            <PigSprite pig={pig} px={2} title={pigName(pig)} />
          </span>
        ))}
      </div>
      <span className="pix" style={{ fontSize: 9, color: 'var(--cyan)' }}>{t('pg.bets')}</span>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
        {order.map((seat) => (
          <div key={seat} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8, color: res.winners.includes(seat) ? 'var(--yellow)' : undefined }}>
            <span style={{ maxWidth: 160, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name(seat)}</span>
            {(v.secrets[seat] ?? []).map((p) => <PigSprite key={p} pig={p} px={2} title={pigName(p)} />)}
          </div>
        ))}
      </div>
    </div>
  ) : null;

  return (
    <div className={`pg-root ${g.tall ? 'pg-root--tall' : ''}`} style={{ display: 'contents' }}>
      <Felt w={g.W} h={g.H} label={t('pg.track')} accent="var(--magenta)">
        {players}
        {tiles}
        {lanes}
        {labels}
        {pigsOnTrack}
        {ticker}
        {myPigs}
        {piles}
        {hand}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
      </div>
    </div>
  );
}
