import { useEffect, useRef } from 'react';
import { trickWinner, type Accuso, type TressetteView, type TressetteAction } from '@enri-games/engine/src/games/tressette';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { useItalianDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import './strings';

type Box = { left?: number; right?: number; top: number };

/**
 * Two stages: a wide one for desktops and landscape, a tall one (380×720, a stadium) for portrait phones.
 * Everything that moves between them is in here. On the tall stage the ends are semicircles of radius 190
 * (y < 190 and y > 530), so cards and labels near the top and bottom stay toward the middle; my ten cards
 * go in two rows there.
 */
const WIDE = {
  tall: false, W: 1120, H: 600,
  CW: 80, // my card width
  TW: 76, // trick card width
  OW: 46, // opponent card width (kept small so the trick area breathes)
  LW: 40, // last-trick card width
  DW: 80, // stock card width
  // opponents' rows: backs overlap by `step`, face-up (shown) cards spread within `maxW`
  opp: { step: 22, maxW: 380, topY: 24, bottomY: (oh: number) => 600 - oh - 26, sideX: 66, sideDx: 4, sideY: 212, sideDy: 7 },
  trick: { cx: 560, cy: 272, off: { bottom: [0, 56], top: [0, -56], left: [-88, 0], right: [88, 0] }, from: { v: 230, h: 360 } },
  deck: (ch: number) => ({ x: 150, y: 300 - ch / 2 - 20 }),
  deckLabel: (x: number, y: number, dh: number): Box => ({ left: x - 6, top: y + dh + 12 }),
  last: { x: 790, y: 52, step: 26, labelDy: -30, labelFont: 18 },
  score: { left: 66, top: 112, font: 20 },
  seats: { me: (ch: number) => ({ x: 46, y: 600 - ch - 70 }), sideY: 362, sideX: 56 },
};
const TALL = {
  tall: true, W: 380, H: 720,
  CW: 64, TW: 56, OW: 32, LW: 28, DW: 44,
  opp: { step: 12, maxW: 220, topY: 40, bottomY: (oh: number) => 720 - oh - 66, sideX: 12, sideDx: 2, sideY: 238, sideDy: 3 },
  trick: { cx: 190, cy: 296, off: { bottom: [0, 50], top: [0, -50], left: [-64, 0], right: [64, 0] }, from: { v: 230, h: 160 } },
  deck: () => ({ x: 30, y: 236 }),
  deckLabel: (x: number, y: number, dh: number): Box => ({ left: x - 12, top: y + dh + 10 }),
  last: { x: 266, y: 152, step: 18, labelDy: -26, labelFont: 16 },
  score: { left: 22, top: 130, font: 18 },
  seats: { me: () => ({ x: 22, y: 406 }), sideY: 326, sideX: 10 },
  // my hand: two rows of up to five, cards overlapping a little sideways so the rows clear the curved bottom
  hand: { step: 56, rowGap: 6, bottom: 68 },
};

function layout(n: number) {
  if (n === 2) return ['bottom', 'top'] as const;
  return ['bottom', 'left', 'top', 'right'] as const;
}

/** 11 thirds -> "3⅔" */
export function fmtThirds(t: number) {
  const whole = Math.floor(t / 3), r = t % 3;
  const frac = r === 1 ? '⅓' : r === 2 ? '⅔' : '';
  return whole || !frac ? `${whole}${frac}` : frac;
}

export function TressetteTable({ m }: { m: MatchCtl<TressetteView, TressetteAction> }) {
  const { t } = useI18n();
  const [deck] = useItalianDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW, TW, OW, LW } = g;
  const prev = useRef<TressetteView | null>(null);

  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      if (v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', [700, 820, 940, 1060]); }
      else {
        if (v.trick.length > p.trick.length) sfx('play');
        if (v.hand.length > p.hand.length) sfx('deal', [0, 120]);
        if (v.accusi.length > p.accusi.length) sfx('coin');
      }
      if (v.phase === 'summary' && p.phase !== 'summary') sfx('select');
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [700, 820, 940, 1060, 1180, 1300]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const ar = aspect(deck, 'italian');
  const CH = Math.round(CW * ar), TH = Math.round(TW * ar), OH = Math.round(OW * ar);
  const pos = layout(v.n);
  const me = Math.max(0, v.me);
  const rel = (seat: number) => pos[(seat - me + v.n) % v.n];
  const name = (seat: number) => (seat === v.me ? t('common.you') : v.names[seat]);
  const mySide = me % 2;
  const sideName = (side: number) => {
    if (v.n === 2) return name(side);
    if (v.me >= 0) return side === mySide ? t('tressette.us') : t('tressette.them');
    return t('common.and', { a: v.names[side], b: v.names[side + 2] });
  };
  const sides = v.me >= 0 ? [mySide, 1 - mySide] : [0, 1];
  const myTurn = m.myTurn && v.phase === 'play';
  const legal = new Set(v.legal);

  /* ---------------------------------------------------------- opponents (shown cards face up, on top) */
  const handBacks = v.handCounts.flatMap((count, seat) => {
    if (seat === v.me) return [];
    const where = rel(seat);
    const shown = v.shown[seat] ?? [];
    const codes: (string | null)[] = [...Array.from({ length: Math.max(0, count - shown.length) }, () => null), ...shown];
    return codes.map((code, i) => {
      let x = 0, y = 0, rot = 0;
      // Everything stays inside the felt's rounded corners (radius 206).
      // Backs overlap tightly; face-up (shown) cards get more room so they can be read, within ~maxW px.
      const o = g.opp, bs = o.step;
      const backs = codes.length - shown.length;
      const sStep = shown.length ? Math.min(OW + 4, Math.max(bs, (o.maxW - OW - Math.max(0, backs - (shown.length ? 0 : 1)) * bs) / Math.max(1, shown.length - (backs ? 0 : 1)))) : 0;
      const width = Math.max(0, backs - 1) * bs + (backs && shown.length ? sStep : 0) + Math.max(0, shown.length - 1) * sStep + OW;
      const off = i < backs ? i * bs : Math.max(0, backs - 1) * bs + (backs ? sStep : 0) + (i - backs) * sStep;
      const row = W / 2 - width / 2 + off;
      if (where === 'top') { x = row; y = o.topY; }
      if (where === 'bottom') { x = row; y = o.bottomY(OH); }
      if (where === 'left') { x = o.sideX + i * o.sideDx; y = o.sideY + i * o.sideDy; rot = -6 + i * 1.2; }
      if (where === 'right') { x = W - o.sideX - OW - i * o.sideDx; y = o.sideY + i * o.sideDy; rot = 6 - i * 1.2; }
      return <Card key={code ? `s${code}` : `b${seat}-${i}`} code={code} deck={deck} family="italian" w={OW} x={x} y={y} rot={rot} z={2 + i} />;
    });
  });

  /* ---------------------------------------------------------- trick */
  const { cx, cy } = g.trick;
  const trickOff = g.trick.off;
  const { v: fv, h: fh } = g.trick.from;
  const fromOff = { bottom: [0, fv], top: [0, -fv], left: [-fh, 0], right: [fh, 0] } as const;
  const winner = v.phase === 'collect' && v.trick.length ? trickWinner(v.trick) : null;
  const trick = v.trick.map((p) => {
    const where = rel(p.seat);
    const [dx, dy] = trickOff[where];
    const [fx, fy] = fromOff[where];
    return (
      <Card key={`t${p.card}`} code={p.card} deck={deck} family="italian" w={TW} x={cx - TW / 2 + dx} y={cy - TH / 2 + dy}
        rot={where === 'left' ? -6 : where === 'right' ? 6 : 0} z={10} from={{ dx: fx, dy: fy }}
        selected={winner === p.seat} dim={winner !== null && winner !== p.seat} />
    );
  });

  /* ---------------------------------------------------------- stock (2 players) */
  const DW = g.DW, DH = Math.round(DW * ar);
  const { x: deckX, y: deckY } = g.deck(CH);
  const deckLayers = Math.min(4, Math.ceil(v.deckCount / 6));

  /* ---------------------------------------------------------- last trick (top right, on the straight edge) */
  const lt = v.phase !== 'collect' ? v.lastTrick : null;
  const { x: ltX, y: ltY } = g.last;

  /* ---------------------------------------------------------- my hand */
  const n = v.hand.length;
  // wide: one row; tall: two rows (the first half on top), each centred
  const hl = g === TALL ? TALL.hand : null;
  const perRow = hl && n > 5 ? Math.ceil(n / 2) : n;
  const gap = hl ? hl.step : n ? Math.min(CW + 12, Math.floor((W - 300) / n)) : 0;
  const handAt = (i: number) => {
    if (!hl) return { x: W / 2 - ((n - 1) * gap + CW) / 2 + i * gap, y: H - CH - 26 };
    const row = i < perRow ? 0 : 1, k = row ? i - perRow : i, inRow = row ? n - perRow : perRow;
    const rows = n > perRow ? 2 : 1;
    return { x: W / 2 - ((inRow - 1) * gap + CW) / 2 + k * gap, y: H - hl.bottom - CH - (rows - 1 - row) * (CH + hl.rowGap) };
  };
  const hand = v.hand.map((c, i) => {
    const ok = myTurn && legal.has(c);
    const at = handAt(i);
    return (
      <Card key={`h${c}`} code={c} deck={deck} family="italian" w={CW} x={at.x} y={at.y} z={30 + i}
        onClick={ok ? () => m.act({ card: c }) : undefined} disabled={!ok} dim={myTurn && !ok} />
    );
  });

  /* ---------------------------------------------------------- seats */
  const accLabel = (a: Accuso) => {
    const what = a.kind === 'napoletana'
      ? t('tressette.acc.napoletana', { suit: t(`suit.${a.suit}`) })
      : t(`tressette.acc.${a.kind}`, { rank: t(`tressette.rank.${a.rank}`) });
    return `${what} +${a.points}`;
  };
  const seatTag = (seat: number) => {
    const where = rel(seat);
    const active = m.toAct.includes(seat);
    const acc = v.accusi.filter((a) => a.seat === seat).map(accLabel);
    const parts = [...(seat === v.dealer ? [t('tressette.dealer')] : []), ...acc];
    const sub = parts.length ? <span style={{ color: acc.length ? 'var(--yellow)' : undefined }}>{parts.join(' · ')}</span> : undefined;
    const st = g.seats;
    if (where === 'bottom') { const me = st.me(CH); return <Seat key={seat} x={me.x} y={me.y} name={name(seat)} active={active} sub={sub} />; }
    if (where === 'top') return <Seat key={seat} x={W / 2} y={g.opp.topY + OH + 8} center name={name(seat)} active={active} sub={sub} />;
    if (where === 'left' && g === WIDE) return <Seat key={seat} x={56} y={362} name={name(seat)} active={active} sub={sub} />;
    // right side: anchored to the right edge so a long accuso label grows toward the middle;
    // tall: both sides stack the name over the note, under their cards
    const tall = g === TALL;
    return (
      <div key={seat} style={{ position: 'absolute', [where]: st.sideX, top: st.sideY, display: 'flex', flexDirection: tall ? 'column' : 'row-reverse', gap: tall ? 2 : 8, alignItems: tall ? (where === 'left' ? 'flex-start' : 'flex-end') : 'center', zIndex: 5 }}>
        <span className={`tag ${active ? 'tag--turn' : ''}`}>{active ? '▶ ' : ''}{name(seat)}</span>
        {sub && <span className="tag" style={{ color: '#9CFFB5', background: 'transparent', ...(tall ? { fontSize: 18, lineHeight: '19px', whiteSpace: 'normal', maxWidth: 140, textAlign: where === 'left' ? 'left' : 'right' } : {}) }}>{sub}</span>}
      </div>
    );
  };

  /* ---------------------------------------------------------- status */
  const lastOfHand = v.handCounts.every((c) => c === 0);
  let status: string;
  if (v.phase === 'collect' && winner !== null) {
    if (lastOfHand) status = winner === v.me ? t('tressette.youTookLast') : t('tressette.tookLast', { name: name(winner) });
    else status = winner === v.me ? t('tressette.youTook') : t('tressette.took', { name: name(winner) });
  } else if (v.phase === 'summary' && v.summary) status = t('tressette.handEnd', { n: v.summary.hand });
  else if (v.phase === 'over') status = t('tressette.matchOver');
  else if (myTurn) {
    const led = v.trick[0]?.card[0];
    status = led && v.hand.some((c) => c[0] === led) ? t('tressette.follow', { suit: t(`suit.${led}`) }) : t('tressette.play');
  } else status = t('common.waiting', { name: name(m.toAct[0] ?? v.turn) });

  /* ---------------------------------------------------------- result */
  const res = m.result;
  let outcome: 'win' | 'loss' | 'draw' = 'draw';
  let detail = '';
  if (res) {
    outcome = res.winners.length === 0 ? 'draw' : res.winners.includes(v.me) ? 'win' : 'loss';
    detail = sides.map((s) => `${sideName(s)} ${v.scores[s]}`).join(' · ');
  }

  return (
    <>
      <Felt w={W} h={H} label="Tressette">
        {/* running score */}
        <div style={{ position: 'absolute', left: g.score.left, top: g.score.top, zIndex: 8, display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-start' }}>
          <span className="tag" style={{ color: 'var(--yellow)', ...(g === TALL ? { fontSize: 20 } : {}) }}>
            {sides.map((s) => `${sideName(s)} ${v.scores[s]}`).join(' · ')}
          </span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', fontSize: g.score.font }}>{t('tressette.to', { n: v.target })}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', fontSize: g.score.font }}>
            {t('tressette.thisHand')}: {sides.map((s) => `${sideName(s)} ${fmtThirds(v.thirds[s])}`).join(' · ')}
          </span>
        </div>

        {v.n === 2 && (
          <>
            {Array.from({ length: deckLayers }, (_, i) => (
              <Card key={`d${i}`} code={null} deck={deck} family="italian" w={DW} x={deckX - i * 2} y={deckY - i * 2} z={3 + i} />
            ))}
            {v.deckCount === 0 && <div style={{ position: 'absolute', left: deckX, top: deckY, width: DW, height: DH, border: '2px dashed rgba(242,242,242,0.25)', borderRadius: 4 }} />}
            <span className="tag" style={{ position: 'absolute', ...g.deckLabel(deckX, deckY, DH), zIndex: 5, background: 'transparent', color: '#9CFFB5', ...(g === TALL ? { fontSize: 18 } : {}) }}>
              {t('tressette.deck', { n: v.deckCount })}
            </span>
          </>
        )}

        {lt && (
          <>
            <span className="tag" style={{ position: 'absolute', left: ltX - 6, top: ltY + g.last.labelDy, zIndex: 5, background: 'transparent', color: '#9CFFB5', fontSize: g.last.labelFont }}>
              {t('tressette.lastTrick')}
            </span>
            {lt.plays.map((p, i) => (
              <Card key={`lt${p.card}`} code={p.card} deck={deck} family="italian" w={LW} x={ltX + i * g.last.step} y={ltY} z={4 + i}
                selected={p.seat === lt.winner} />
            ))}
          </>
        )}

        {handBacks}
        {trick}
        {hand}
        {Array.from({ length: v.n }, (_, s) => seatTag(s))}

        {v.phase === 'summary' && v.summary && <Summary v={v} sideName={sideName} sides={sides} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
      </div>
    </>
  );
}

function Summary({ v, sideName, sides }: { v: TressetteView; sideName: (s: number) => string; sides: number[] }) {
  const { t } = useI18n();
  const s = v.summary!;
  const top = Math.max(...s.totals);
  const over = top >= v.target && s.totals[0] !== s.totals[1];
  const tied = top >= v.target && s.totals[0] === s.totals[1];
  const plus = (n: number) => (n ? <span style={{ color: 'var(--yellow)' }}>+{n}</span> : <>—</>);
  const rows: { label: string; cell: (side: number) => React.ReactNode }[] = [
    { label: t('tressette.cards'), cell: (d) => fmtThirds(s.sides[d].thirds) },
    { label: t('tressette.lastBonus'), cell: (d) => plus(s.sides[d].lastTrick ? 1 : 0) },
    { label: t('tressette.cardPts'), cell: (d) => s.sides[d].cardPoints },
  ];
  if (v.accusiOn) rows.push({ label: t('tressette.accusi'), cell: (d) => plus(s.sides[d].accusi) });
  const td: React.CSSProperties = { padding: '2px 16px', textAlign: 'right', minWidth: 120 };
  return (
    <div className="anim-fade" role="dialog" aria-label={t('tressette.handEnd', { n: s.hand })}
      style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.72)' }}>
      <div className="frame" style={{ ['--accent' as string]: 'var(--cyan)', padding: '20px 28px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 520 } as React.CSSProperties}>
        <h2 className="pix yellow" style={{ fontSize: 14, margin: 0, textAlign: 'center' }}>{t('tressette.handEnd', { n: s.hand })}</h2>
        <table style={{ borderCollapse: 'collapse', fontSize: 26, lineHeight: 1.15 }}>
          <thead>
            <tr>
              <th />
              {sides.map((d) => <th key={d} className="pix" style={{ ...td, fontSize: 11, color: 'var(--cyan)', paddingBottom: 8 }}>{sideName(d)}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.label}>
                <th style={{ textAlign: 'left', fontWeight: 400, color: 'var(--grey)', paddingRight: 16 }}>{r.label}</th>
                {sides.map((d) => <td key={d} style={td}>{r.cell(d)}</td>)}
              </tr>
            ))}
            <tr style={{ borderTop: '2px solid var(--fg)' }}>
              <th style={{ textAlign: 'left', fontWeight: 400, paddingRight: 16, paddingTop: 4 }}>{t('tressette.handPts')}</th>
              {sides.map((d) => <td key={d} style={{ ...td, paddingTop: 4 }}>+{s.sides[d].points}</td>)}
            </tr>
            <tr>
              <th style={{ textAlign: 'left', fontWeight: 400, paddingRight: 16 }} className="yellow">{t('tressette.total')}</th>
              {sides.map((d) => <td key={d} style={td} className="yellow">{s.totals[d]}</td>)}
            </tr>
          </tbody>
        </table>
        <p className="pix" style={{ margin: 0, fontSize: 10, textAlign: 'center', color: over ? 'var(--yellow)' : 'var(--green)' }}>
          {over ? t('tressette.matchOver') : tied ? t('tressette.tied') : t('tressette.next')}
        </p>
      </div>
    </div>
  );
}
