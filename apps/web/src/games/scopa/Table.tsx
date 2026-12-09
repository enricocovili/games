import { useEffect, useRef, useState } from 'react';
import { scopaRules, type ScopaView, type ScopaAction } from '@enri-games/engine';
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
 * (y < 190 and y > 530), so cards and labels near the top and bottom stay toward the middle.
 */
const WIDE = {
  tall: false, W: 1120, H: 600,
  CW: 84, // my card width
  PW: 58, // pile card width
  OW: 58, // opponent card width
  DW: 84, // deck card width
  backs: { cx: 560, topY: 22, step: 40, bottomY: (oh: number) => 600 - oh - 22, sideX: 60, sideStep: 14, sideY: (oh: number) => 300 - oh / 2 - 70 },
  from: { v: 240, h: 360 },
  deck: (ch: number) => ({ x: 180, y: 300 - ch / 2 - 10 }),
  deckLabel: (x: number, y: number, dh: number): Box => ({ left: x - 6, top: y + dh + 12 }),
  pile: (ours: boolean, ph: number) => (ours ? { x: 1120 - 290, y: 600 - ph - 70, labelY: 600 - 62 } : { x: 1120 - 290, y: 34, labelY: 34 + ph + 8 }),
  scopeOff: { x: 34, step: 16, y: 18 },
  hand: { cx: 560, gap: 14, bottom: 26 },
  score: { left: 150, top: 26 } as React.CSSProperties,
};
const TALL = {
  tall: true, W: 380, H: 720,
  CW: 80, PW: 36, OW: 36, DW: 36,
  backs: { cx: 190, topY: 22, step: 26, bottomY: (oh: number) => 720 - oh - 66, sideX: 12, sideStep: 8, sideY: () => 238 },
  from: { v: 240, h: 160 },
  // the deck sits top right, under the score line
  deck: () => ({ x: 326, y: 162 }),
  deckLabel: (x: number, y: number): Box => ({ right: 380 - x + 6, top: y + 16 }),
  // their pile top left, ours bottom left (above my hand)
  pile: (ours: boolean) => (ours ? { x: 22, y: 466, labelY: 470 } : { x: 22, y: 162, labelY: 166 }),
  scopeOff: { x: 22, step: 10, y: 11 },
  hand: { cx: 190, gap: 12, bottom: 60 },
  score: { left: 0, right: 0, top: 120, flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 8 } as React.CSSProperties,
  // where the table cards may go: full width with two players, between the side seats with four
  tableArea: (n: number) => (n === 2 ? { x0: 16, x1: 364, y0: 234, y1: 458 } : { x0: 80, x1: 300, y0: 234, y1: 458 }),
};

/** Tall stage: the biggest card width that fits `count` cards in the area, in up to four centred rows. */
function fitRows(count: number, a: { x0: number; x1: number; y0: number; y1: number }, ar: number, maxW: number, gap: number) {
  const aw = a.x1 - a.x0, ah = a.y1 - a.y0;
  let best = { rows: 1, per: Math.max(1, count), tw: 0 };
  for (let rows = 1; rows <= 4; rows++) {
    const per = Math.max(1, Math.ceil(count / rows));
    const tw = Math.floor(Math.min(maxW, (aw - (per - 1) * gap) / per, (ah - (rows - 1) * gap) / rows / ar));
    if (tw > best.tw * 1.06) best = { rows, per, tw }; // another row only when it buys clearly bigger cards
  }
  return best;
}

function layout(n: number) {
  if (n === 2) return ['bottom', 'top'] as const;
  return ['bottom', 'left', 'top', 'right'] as const;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((c) => b.includes(c));

export function ScopaTable({ m }: { m: MatchCtl<ScopaView, ScopaAction> }) {
  const { t } = useI18n();
  const [deck] = useItalianDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW, PW } = g;
  const prev = useRef<ScopaView | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);

  // Clear any selection when the state moves on.
  useEffect(() => { setSel(null); setPicked([]); }, [m.tick]);

  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      if (v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', [700, 820, 940, 1060]); }
      else if (v.capture && !p.capture) sfx(v.capture.scopa ? 'coin' : 'play');
      else if (v.table.length > p.table.length) sfx('play');
      if (v.handNo === p.handNo && v.hand.length > p.hand.length) sfx('deal', [0, 120, 240]);
      if (v.phase === 'summary' && p.phase !== 'summary') sfx('select');
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [700, 820, 940, 1060, 1180, 1300]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const ar = aspect(deck, 'italian');
  const CH = Math.round(CW * ar);
  const pos = layout(v.n);
  const me = Math.max(0, v.me);
  const rel = (seat: number) => pos[(seat - me + v.n) % v.n];
  const name = (seat: number) => (seat === v.me ? t('common.you') : v.names[seat]);
  const mySide = me % 2;
  const sideName = (side: number) => {
    if (v.n === 2) return name(side);
    if (v.me >= 0) return side === mySide ? t('scopa.us') : t('scopa.them');
    return t('common.and', { a: v.names[side], b: v.names[side + 2] });
  };
  const seatName = (seat: number) => (v.n === 4 && seat === v.me ? t('scopa.us') : name(seat));

  const myTurn = m.myTurn && v.phase === 'play';
  const options = sel ? scopaRules.captureOptions(v.table, sel) : [];
  const pickable = new Set(options.flat());

  const play = (card: string, take: string[]) => { setSel(null); setPicked([]); m.act({ card, take }); };
  const clickHand = (c: string) => {
    const opts = scopaRules.captureOptions(v.table, c);
    if (opts.length === 1) return play(c, opts[0]);
    if (opts.length === 0 && sel === c) return play(c, []); // second click lays it
    sfx('move');
    setSel(c);
    setPicked([]);
  };
  const clickTable = (c: string) => {
    if (!sel) return;
    sfx('move');
    // Single same-rank options: picking one card is the whole choice.
    const containing = options.filter((o) => o.includes(c));
    if (containing.length && containing.every((o) => o.length === 1)) { setPicked([c]); return; }
    let next = picked.includes(c) ? picked.filter((x) => x !== c) : [...picked, c];
    // Drop cards that can no longer be part of any option with the new one.
    if (!picked.includes(c)) {
      const fits = (set: string[]) => options.some((o) => set.every((x) => o.includes(x)));
      if (!fits(next)) next = [c];
      const only = options.filter((o) => next.every((x) => o.includes(x)));
      if (only.length === 1) next = only[0].slice();
    }
    setPicked(next);
  };
  const pickValid = sel !== null && options.some((o) => sameSet(o, picked));

  /* ---------------------------------------------------------- opponents */
  const OW = g.OW, OH = Math.round(OW * ar);
  const bk = g.backs;
  const handBacks = v.handCounts.flatMap((count, seat) => {
    if (seat === v.me) return [];
    const where = rel(seat);
    return Array.from({ length: count }, (_, i) => {
      let x = 0, y = 0, rot = 0;
      const rowX = bk.cx - ((count - 1) * bk.step + OW) / 2 + i * bk.step;
      if (where === 'top') { x = rowX; y = bk.topY; }
      if (where === 'left') { x = bk.sideX + i * bk.sideStep; y = bk.sideY(OH) + i * 6; rot = -8 + i * 8; }
      if (where === 'right') { x = W - bk.sideX - OW - i * bk.sideStep; y = bk.sideY(OH) + i * 6; rot = 8 - i * 8; }
      if (where === 'bottom') { x = rowX; y = bk.bottomY(OH); }
      return <Card key={`b${seat}-${i}`} code={null} deck={deck} family="italian" w={OW} x={x} y={y} rot={rot} />;
    });
  });

  /* ---------------------------------------------------------- table */
  const cap = v.capture;
  const tableCards = cap ? [...v.table, cap.card] : v.table;
  // wide: one row, two past seven cards; tall: as many rows as make the cards biggest
  const tallFit = g === TALL ? fitRows(tableCards.length, TALL.tableArea(v.n), ar, 64, 8) : null;
  const area = g === TALL ? TALL.tableArea(v.n) : null;
  const twoRows = !tallFit && tableCards.length > 7;
  const TW = tallFit ? tallFit.tw : twoRows ? 68 : 80;
  const TH = Math.round(TW * ar);
  const perRow = tallFit ? tallFit.per : twoRows ? Math.ceil(tableCards.length / 2) : tableCards.length;
  const tGap = tallFit ? 8 : 10;
  const gapX = TW + tGap;
  const rowsN = tallFit ? tallFit.rows : twoRows ? 2 : 1;
  const cy = area ? (area.y0 + area.y1) / 2 : 282;
  const tableTop = tallFit ? cy - (rowsN * TH + (rowsN - 1) * tGap) / 2 : cy - TH / 2;
  const fv = g.from.v, fh = g.from.h;
  const fromSeat = (seat: number) => ({ bottom: { dx: 0, dy: fv }, top: { dx: 0, dy: -fv }, left: { dx: -fh, dy: 0 }, right: { dx: fh, dy: 0 } })[rel(seat)];
  const table = tableCards.map((c, i) => {
    const multi = rowsN > 1;
    const row = multi ? Math.floor(i / perRow) : 0;
    const col = multi ? i % perRow : i;
    const inRow = multi && row === rowsN - 1 ? tableCards.length - perRow * (rowsN - 1) : perRow;
    const x = W / 2 - (inRow * gapX - tGap) / 2 + col * gapX;
    const y = tallFit ? tableTop + row * (TH + tGap) : twoRows ? cy - TH - 5 + row * (TH + 10) : cy - TH / 2;
    const isPlayed = cap && c === cap.card;
    const taken = cap ? cap.take.includes(c) : false;
    const justLaid = v.laid?.card === c;
    const canPick = myTurn && sel !== null && pickable.has(c);
    return (
      <Card key={`t${c}`} code={c} deck={deck} family="italian" w={TW} x={x} y={y} z={isPlayed ? 12 : 6}
        from={isPlayed ? fromSeat(cap!.seat) : justLaid ? fromSeat(v.laid!.seat) : undefined}
        selected={taken || !!isPlayed || picked.includes(c)}
        dim={(myTurn && sel !== null && !pickable.has(c) && options.length > 0) || (cap !== null && !taken && !isPlayed)}
        onClick={canPick ? () => clickTable(c) : undefined} label={c} />
    );
  });

  /* ---------------------------------------------------------- deck */
  const DW = g.DW, DH = Math.round(DW * ar);
  const { x: deckX, y: deckY } = g.deck(CH);
  const deckLayers = Math.min(4, Math.ceil(v.deckCount / 8));

  /* ---------------------------------------------------------- piles */
  const PH = Math.round(PW * ar);
  const pileAt = (side: number) => g.pile(v.me >= 0 ? side === mySide : side === 0, PH);
  const so = g.scopeOff;
  const piles = [0, 1].map((side) => {
    const { x, y, labelY } = pileAt(side);
    const count = v.pileCounts[side];
    const layers = count ? Math.min(4, Math.ceil(count / 8)) : 0;
    const sc = v.scope[side];
    const parts = [t('scopa.pile', { n: count })];
    if (sc.length) parts.push(sc.length === 1 ? t('scopa.scope1') : t('scopa.scopeN', { n: sc.length }));
    return (
      <div key={`pile${side}`}>
        {count === 0 && <div style={{ position: 'absolute', left: x, top: y, width: PW, height: PH, border: '2px dashed rgba(242,242,242,0.25)', borderRadius: 4 }} />}
        {sc.map((c, i) => (
          <Card key={`sc${side}-${c}`} code={c} deck={deck} family="italian" w={PW} x={x + so.x + i * so.step} y={y + so.y} rot={90} z={2 + i} label={c} />
        ))}
        {Array.from({ length: layers }, (_, i) => (
          <Card key={`p${side}-${i}`} code={null} deck={deck} family="italian" w={PW} x={x - i * 2} y={y - i * 2} z={20 + i} />
        ))}
        {g === TALL ? (
          // tall: one short line per fact, right of the pile (and of the scope cards peeking out of it)
          <div style={{ position: 'absolute', left: x + (sc.length ? so.x + PW / 2 + PH / 2 + (sc.length - 1) * so.step : PW) + 8, top: labelY, zIndex: 25, display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'flex-start' }}>
            {v.n === 4 && <span className="tag" style={{ fontSize: 18, lineHeight: '20px' }}>{sideName(side)}</span>}
            {parts.map((p, i) => (
              <span key={i} className="tag" style={{ fontSize: 18, lineHeight: '20px', color: i ? 'var(--yellow)' : '#9CFFB5', background: 'rgba(0,0,0,0.55)' }}>{p}</span>
            ))}
          </div>
        ) : (
          <div style={{ position: 'absolute', left: x - 6, top: labelY, zIndex: 25, display: 'flex', gap: 6, alignItems: 'center' }}>
            <span className="tag" style={{ fontSize: 20, lineHeight: '22px', color: sc.length ? 'var(--yellow)' : '#9CFFB5', background: 'rgba(0,0,0,0.55)' }}>
              {v.n === 4 ? `${sideName(side)}: ` : ''}{parts.join(' · ')}
            </span>
          </div>
        )}
      </div>
    );
  });

  /* ---------------------------------------------------------- my hand */
  const n = v.hand.length;
  const gap = CW + g.hand.gap;
  const hx0 = g.hand.cx - (n * gap - g.hand.gap) / 2;
  const hand = v.hand.map((c, i) => (
    <Card key={`h${c}`} code={c} deck={deck} family="italian" w={CW} x={hx0 + i * gap} y={H - CH - g.hand.bottom - (sel === c ? 18 : 0)} z={30}
      selected={sel === c} onClick={myTurn ? () => clickHand(c) : undefined} disabled={!myTurn} label={c} />
  ));

  /* ---------------------------------------------------------- seats */
  const seatTag = (seat: number) => {
    const where = rel(seat);
    const active = m.toAct.includes(seat);
    const sub = seat === v.dealer ? t('scopa.dealer') : undefined;
    const label = seat === v.me ? name(seat) : seatName(seat);
    if (g === TALL) {
      // me centred under my hand, the top seat under its cards, the side seats in a column under theirs
      if (where === 'bottom') return <Seat key={seat} x={W / 2} y={H - g.hand.bottom + 6} center name={label} active={active} sub={sub} />;
      if (where === 'top') return <Seat key={seat} x={W / 2} y={bk.topY + OH + 8} center name={label} active={active} sub={sub} />;
      return (
        <div key={seat} style={{ position: 'absolute', [where]: 10, top: bk.sideY(OH) + OH + 24, display: 'flex', flexDirection: 'column', alignItems: where === 'left' ? 'flex-start' : 'flex-end', gap: 2, zIndex: 5 }}>
          <span className={`tag ${active ? 'tag--turn' : ''}`}>{active ? '▶ ' : ''}{label}</span>
          {sub && <span className="tag" style={{ color: '#9CFFB5', background: 'transparent', fontSize: 18, lineHeight: '20px' }}>{sub}</span>}
        </div>
      );
    }
    if (where === 'bottom') return <Seat key={seat} x={hx0 - (v.me >= 0 ? 190 : 0)} y={H - 70} name={label} active={active} sub={sub} />;
    if (where === 'top') return <Seat key={seat} x={W / 2 + 110} y={40} name={label} active={active} sub={sub} />;
    if (where === 'left') return <Seat key={seat} x={64} y={H / 2 + 60} name={label} active={active} sub={sub} />;
    return <Seat key={seat} x={W - 250} y={H / 2 + 60} name={label} active={active} sub={sub} />;
  };

  /* ---------------------------------------------------------- status */
  let status: string;
  if (v.phase === 'capture' && cap) {
    const who = cap.seat === v.me ? null : name(cap.seat);
    if (cap.scopa) status = who ? t('scopa.scopaBy', { name: who }) : t('scopa.youScopa');
    else status = who ? t('scopa.took', { name: who }) : t('scopa.youTook');
  } else if (v.phase === 'deal') status = t('scopa.dealing');
  else if (v.phase === 'summary' && v.summary) status = t('scopa.handEnd', { n: v.summary.hand });
  else if (myTurn) status = sel ? (options.length ? t('scopa.pick') : t('scopa.layQ')) : t('scopa.play');
  else if (v.phase === 'over') status = t('scopa.matchOver');
  else status = t('common.waiting', { name: name(m.toAct[0] ?? v.turn) });

  /* ---------------------------------------------------------- result */
  const res = m.result;
  let outcome: 'win' | 'loss' | 'draw' = 'draw';
  let detail = '';
  if (res) {
    outcome = res.winners.length === 0 ? 'draw' : res.winners.includes(v.me) ? 'win' : 'loss';
    const sides = v.me >= 0 ? [mySide, 1 - mySide] : [0, 1];
    detail = sides.map((s) => `${sideName(s)} ${v.scores[s]}`).join(' · ');
  }

  const scoreSides = v.me >= 0 ? [mySide, 1 - mySide] : [0, 1];

  return (
    <>
      <Felt w={W} h={H} label="Scopa">
        {/* running score */}
        <div style={{ position: 'absolute', zIndex: 8, display: 'flex', flexDirection: 'column', gap: 2, ...g.score }}>
          <span className="tag" style={{ color: 'var(--yellow)' }}>
            {scoreSides.map((s) => `${sideName(s)} ${v.scores[s]}`).join(' · ')}
          </span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', fontSize: 20 }}>{t('scopa.to', { n: v.target })}</span>
        </div>

        {Array.from({ length: deckLayers }, (_, i) => (
          <Card key={`d${i}`} code={null} deck={deck} family="italian" w={DW} x={deckX - i * 2} y={deckY - i * 2} z={3 + i} />
        ))}
        {v.deckCount === 0 && <div style={{ position: 'absolute', left: deckX, top: deckY, width: DW, height: DH, border: '2px dashed rgba(242,242,242,0.25)', borderRadius: 4 }} />}
        <span className="tag" style={{ position: 'absolute', ...g.deckLabel(deckX, deckY, DH), zIndex: 5, background: 'transparent', color: '#9CFFB5', ...(g === TALL ? { fontSize: 18 } : {}) }}>
          {t('scopa.deck', { n: v.deckCount })}
        </span>

        {piles}
        {handBacks}
        {table}
        {cap?.scopa && (
          <div className="pix anim-fade" style={{ position: 'absolute', left: 0, right: 0, top: tallFit ? Math.max(150, tableTop - 40) : cy - TH / 2 - 54, textAlign: 'center', zIndex: 15, pointerEvents: 'none' }}>
            <span style={{ fontSize: 26, color: 'var(--yellow)', textShadow: '3px 3px 0 var(--magenta)', animation: 'a-blink 0.3s steps(1) 0s 4' }}>SCOPA!</span>
          </div>
        )}
        {hand}
        {Array.from({ length: v.n }, (_, s) => seatTag(s))}

        {v.phase === 'summary' && v.summary && <Summary v={v} sideName={sideName} sides={scoreSides} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {myTurn && sel && (
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {options.length > 0 ? (
              <button type="button" className="btn btn--fill" disabled={!pickValid} onClick={() => { sfx('select'); play(sel, picked); }}>{t('scopa.take')}</button>
            ) : (
              <button type="button" className="btn btn--fill" onClick={() => play(sel, [])}>{t('scopa.lay')}</button>
            )}
            <button type="button" className="btn" onClick={() => { sfx('back'); setSel(null); setPicked([]); }}>{t('scopa.cancel')}</button>
          </div>
        )}
      </div>
    </>
  );
}

function Summary({ v, sideName, sides }: { v: ScopaView; sideName: (s: number) => string; sides: number[] }) {
  const { t } = useI18n();
  const s = v.summary!;
  const over = Math.max(...s.totals) >= v.target && s.totals[0] !== s.totals[1];
  const tied = Math.max(...s.totals) >= v.target && s.totals[0] === s.totals[1];
  const plus = (won: boolean) => (won ? <span style={{ color: 'var(--yellow)', marginLeft: 8 }}>+1</span> : null);
  const rows: { label: string; cell: (side: number) => React.ReactNode }[] = [
    { label: t('scopa.carte'), cell: (d) => <>{s.sides[d].cards}{plus(s.award.carte === d)}</> },
    { label: t('scopa.denari'), cell: (d) => <>{s.sides[d].denari}{plus(s.award.denari === d)}</> },
    { label: t('scopa.settebello'), cell: (d) => <>{s.sides[d].settebello ? '✓' : '—'}{plus(s.award.settebello === d)}</> },
    { label: t('scopa.primiera'), cell: (d) => <>{s.sides[d].primiera || '—'}{plus(s.award.primiera === d)}</> },
    { label: t('scopa.scope'), cell: (d) => <>{s.sides[d].scope}{s.sides[d].scope ? <span style={{ color: 'var(--yellow)', marginLeft: 8 }}>+{s.sides[d].scope}</span> : null}</> },
  ];
  const sweptText = (side: number) => {
    if (v.me < 0) return t('scopa.swept', { name: sideName(side) });
    const mine = side === v.me % 2;
    if (v.n === 2) return mine ? t('scopa.sweptYou') : t('scopa.swept', { name: sideName(side) });
    return mine ? t('scopa.sweptUs') : t('scopa.sweptThem');
  };
  const td: React.CSSProperties = { padding: '2px 16px', textAlign: 'right', minWidth: 120 };
  return (
    <div className="anim-fade" role="dialog" aria-label={t('scopa.handEnd', { n: s.hand })}
      style={{ position: 'absolute', inset: 0, zIndex: 40, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.72)' }}>
      <div className="frame" style={{ ['--accent' as string]: 'var(--cyan)', padding: '20px 28px', display: 'flex', flexDirection: 'column', gap: 12, minWidth: 520 } as React.CSSProperties}>
        <h2 className="pix yellow" style={{ fontSize: 14, margin: 0, textAlign: 'center' }}>{t('scopa.handEnd', { n: s.hand })}</h2>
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
              <th style={{ textAlign: 'left', fontWeight: 400, paddingRight: 16, paddingTop: 4 }}>{t('scopa.handPts')}</th>
              {sides.map((d) => <td key={d} style={{ ...td, paddingTop: 4 }}>+{s.sides[d].points}</td>)}
            </tr>
            <tr>
              <th style={{ textAlign: 'left', fontWeight: 400, paddingRight: 16 }} className="yellow">{t('scopa.total')}</th>
              {sides.map((d) => <td key={d} style={td} className="yellow">{s.totals[d]}</td>)}
            </tr>
          </tbody>
        </table>
        {s.sweptBy !== null && s.swept > 0 && <p className="muted" style={{ margin: 0, fontSize: 22, textAlign: 'center' }}>{sweptText(s.sweptBy)}</p>}
        <p className="pix" style={{ margin: 0, fontSize: 10, textAlign: 'center', color: over ? 'var(--yellow)' : 'var(--green)' }}>
          {over ? t('scopa.matchOver') : tied ? t('scopa.tied') : t('scopa.next')}
        </p>
      </div>
    </div>
  );
}
