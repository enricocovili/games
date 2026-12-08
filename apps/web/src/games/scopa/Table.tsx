import { useEffect, useRef, useState } from 'react';
import { scopaRules, type ScopaView, type ScopaAction } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { useItalianDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import './strings';

const W = 1120, H = 600;
const CW = 84; // my card width
const PW = 58; // pile card width

function layout(n: number) {
  if (n === 2) return ['bottom', 'top'] as const;
  return ['bottom', 'left', 'top', 'right'] as const;
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((c) => b.includes(c));

export function ScopaTable({ m }: { m: MatchCtl<ScopaView, ScopaAction> }) {
  const { t } = useI18n();
  const [deck] = useItalianDeck();
  const v = m.view;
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
  const OW = 58, OH = Math.round(OW * ar);
  const handBacks = v.handCounts.flatMap((count, seat) => {
    if (seat === v.me) return [];
    const where = rel(seat);
    return Array.from({ length: count }, (_, i) => {
      let x = 0, y = 0, rot = 0;
      if (where === 'top') { x = W / 2 - (count * 40) / 2 + i * 40 - 9; y = 22; }
      if (where === 'left') { x = 60 + i * 14; y = H / 2 - OH / 2 - 70 + i * 6; rot = -8 + i * 8; }
      if (where === 'right') { x = W - 60 - OW - i * 14; y = H / 2 - OH / 2 - 70 + i * 6; rot = 8 - i * 8; }
      if (where === 'bottom') { x = W / 2 - (count * 40) / 2 + i * 40 - 9; y = H - OH - 22; }
      return <Card key={`b${seat}-${i}`} code={null} deck={deck} family="italian" w={OW} x={x} y={y} rot={rot} />;
    });
  });

  /* ---------------------------------------------------------- table */
  const cap = v.capture;
  const tableCards = cap ? [...v.table, cap.card] : v.table;
  const twoRows = tableCards.length > 7;
  const TW = twoRows ? 68 : 80;
  const TH = Math.round(TW * ar);
  const perRow = twoRows ? Math.ceil(tableCards.length / 2) : tableCards.length;
  const gapX = TW + 10;
  const cy = 282;
  const fromSeat = (seat: number) => ({ bottom: { dx: 0, dy: 240 }, top: { dx: 0, dy: -240 }, left: { dx: -360, dy: 0 }, right: { dx: 360, dy: 0 } })[rel(seat)];
  const table = tableCards.map((c, i) => {
    const row = twoRows ? Math.floor(i / perRow) : 0;
    const col = twoRows ? i % perRow : i;
    const inRow = twoRows && row === 1 ? tableCards.length - perRow : perRow;
    const x = W / 2 - (inRow * gapX - 10) / 2 + col * gapX;
    const y = twoRows ? cy - TH - 5 + row * (TH + 10) : cy - TH / 2;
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
  const deckX = 180, deckY = H / 2 - CH / 2 - 10;
  const deckLayers = Math.min(4, Math.ceil(v.deckCount / 8));

  /* ---------------------------------------------------------- piles */
  const PH = Math.round(PW * ar);
  const pileAt = (side: number) => {
    const ours = v.me >= 0 ? side === mySide : side === 0;
    return ours ? { x: W - 290, y: H - PH - 70, labelY: H - 62 } : { x: W - 290, y: 34, labelY: 34 + PH + 8 };
  };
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
          <Card key={`sc${side}-${c}`} code={c} deck={deck} family="italian" w={PW} x={x + 34 + i * 16} y={y + 18} rot={90} z={2 + i} label={c} />
        ))}
        {Array.from({ length: layers }, (_, i) => (
          <Card key={`p${side}-${i}`} code={null} deck={deck} family="italian" w={PW} x={x - i * 2} y={y - i * 2} z={20 + i} />
        ))}
        <div style={{ position: 'absolute', left: x - 6, top: labelY, zIndex: 25, display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className="tag" style={{ fontSize: 20, lineHeight: '22px', color: sc.length ? 'var(--yellow)' : '#9CFFB5', background: 'rgba(0,0,0,0.55)' }}>
            {v.n === 4 ? `${sideName(side)}: ` : ''}{parts.join(' · ')}
          </span>
        </div>
      </div>
    );
  });

  /* ---------------------------------------------------------- my hand */
  const n = v.hand.length;
  const gap = CW + 14;
  const hx0 = W / 2 - (n * gap - 14) / 2;
  const hand = v.hand.map((c, i) => (
    <Card key={`h${c}`} code={c} deck={deck} family="italian" w={CW} x={hx0 + i * gap} y={H - CH - 26 - (sel === c ? 18 : 0)} z={30}
      selected={sel === c} onClick={myTurn ? () => clickHand(c) : undefined} disabled={!myTurn} label={c} />
  ));

  /* ---------------------------------------------------------- seats */
  const seatTag = (seat: number) => {
    const where = rel(seat);
    const active = m.toAct.includes(seat);
    const sub = seat === v.dealer ? t('scopa.dealer') : undefined;
    const label = seat === v.me ? name(seat) : seatName(seat);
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
        <div style={{ position: 'absolute', left: 150, top: 26, zIndex: 8, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className="tag" style={{ color: 'var(--yellow)' }}>
            {scoreSides.map((s) => `${sideName(s)} ${v.scores[s]}`).join(' · ')}
          </span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', fontSize: 20 }}>{t('scopa.to', { n: v.target })}</span>
        </div>

        {Array.from({ length: deckLayers }, (_, i) => (
          <Card key={`d${i}`} code={null} deck={deck} family="italian" w={CW} x={deckX - i * 2} y={deckY - i * 2} z={3 + i} />
        ))}
        {v.deckCount === 0 && <div style={{ position: 'absolute', left: deckX, top: deckY, width: CW, height: CH, border: '2px dashed rgba(242,242,242,0.25)', borderRadius: 4 }} />}
        <span className="tag" style={{ position: 'absolute', left: deckX - 6, top: deckY + CH + 12, zIndex: 5, background: 'transparent', color: '#9CFFB5' }}>
          {t('scopa.deck', { n: v.deckCount })}
        </span>

        {piles}
        {handBacks}
        {table}
        {cap?.scopa && (
          <div className="pix anim-fade" style={{ position: 'absolute', left: 0, right: 0, top: cy - TH / 2 - 54, textAlign: 'center', zIndex: 15, pointerEvents: 'none' }}>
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
