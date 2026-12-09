import { useEffect, useRef } from 'react';
import { briscolaRules, type BriscolaView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { useItalianDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import './strings';

/**
 * Two stages: a wide one for desktops and landscape, a tall one (380×680, the arcade mobile design's portrait
 * table) for portrait phones. Everything that moves between them is in here.
 */
const WIDE = {
  W: 1120, H: 600, CW: 84, OW: 58, gap: 14, backStep: 40,
  top: { cx: 560, y: 22, tagX: 700, tagY: 40, tagCenter: false },
  side: { x: 70, step: 14, y: (oh: number) => 300 - oh / 2 - 60, tagY: 370 },
  trick: (_n: number) => ({ cx: 620, cy: 300, off: { bottom: [0, 58], top: [0, -58], left: [-80, 0], right: [80, 0] }, from: 220, fromSide: 300 }),
  deck: (_n: number, ch: number, _dh: number) => ({ x: 190, y: 300 - ch / 2, trumpDx: -92, trumpDy: 18, infoX: 120, infoY: 300 + ch / 2 + 12 }),
  hand: { cx: 620, bottom: 26 },
  me: (hx0: number) => ({ x: hx0 - 150, y: 530, center: false }),
};
const TALL = {
  W: 380, H: 680, CW: 76, OW: 40, gap: 10, backStep: 30,
  top: { cx: 190, y: 34, tagX: 190, tagY: 108, tagCenter: true },
  side: { x: 18, step: 10, y: () => 300, tagY: 266 },
  // two players: deck and trump middle-left, trick middle-right (as in the design); more: the sides are seats,
  // so the deck moves to the top centre (free with three players, under the top seat with four)
  trick: (n: number) => ({ cx: n === 2 ? 236 : 190, cy: n === 2 ? 300 : n === 3 ? 330 : 350,
    off: { bottom: [0, 40], top: [0, -40], left: [-46, 0], right: [46, 0] }, from: 200, fromSide: 160 }),
  deck: (n: number, _ch: number, dh: number) => n === 2
    ? { x: 44, y: 236, trumpDx: 30, trumpDy: 22, infoX: 30, infoY: 236 + dh + 24 }
    : { x: 112, y: n === 3 ? 50 : 146, trumpDx: 30, trumpDy: 22, infoX: 204, infoY: n === 3 ? 58 : 150 },
  hand: { cx: 190, bottom: 56 }, // clear of the curved end
  me: () => ({ x: 190, y: 462, center: true }),
};

/** Where each seat sits relative to me (0 = me at the bottom). */
function layout(n: number) {
  if (n === 2) return ['bottom', 'top'] as const;
  if (n === 3) return ['bottom', 'left', 'right'] as const;
  return ['bottom', 'left', 'top', 'right'] as const;
}

export function BriscolaTable({ m }: { m: MatchCtl<BriscolaView, { card: string }> }) {
  const { t } = useI18n();
  const [deck] = useItalianDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW } = g;
  const prev = useRef<BriscolaView | null>(null);

  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      if (v.trick.length > p.trick.length) sfx('play');
      if (v.hand.length > p.hand.length) sfx('deal', [0, 120]);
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
  const rel = (seat: number) => pos[(seat - v.me + v.n) % v.n];
  const name = (seat: number) => (seat === v.me ? t('common.you') : v.names[seat]);

  // Opponent hands (face down)
  const OW = g.OW, OH = Math.round(OW * ar);
  const handBacks = v.handCounts.flatMap((count, seat) => {
    if (seat === v.me) return [];
    const where = rel(seat);
    return Array.from({ length: count }, (_, i) => {
      let x = 0, y = 0, rot = 0;
      if (where === 'top') { x = g.top.cx - ((count - 1) * g.backStep + OW) / 2 + i * g.backStep; y = g.top.y; }
      if (where === 'left') { x = g.side.x + i * g.side.step; y = g.side.y(OH) + i * 6; rot = -8 + i * 8; }
      if (where === 'right') { x = W - g.side.x - OW - i * g.side.step; y = g.side.y(OH) + i * 6; rot = 8 - i * 8; }
      return <Card key={`b${seat}-${i}`} code={null} deck={deck} family="italian" w={OW} x={x} y={y} rot={rot} />;
    });
  });

  // Trick in the middle, offset toward each player
  const tr = g.trick(v.n);
  const trick = v.trick.map((p) => {
    const [dx, dy] = tr.off[rel(p.seat)];
    const from = { bottom: [0, tr.from], top: [0, -tr.from], left: [-tr.fromSide, 0], right: [tr.fromSide, 0] }[rel(p.seat)];
    return (
      <Card key={`t${p.card}`} code={p.card} deck={deck} family="italian" w={CW} x={tr.cx - CW / 2 + dx} y={tr.cy - CH / 2 + dy}
        rot={rel(p.seat) === 'left' || rel(p.seat) === 'right' ? (dx < 0 ? -6 : 6) : 0} z={10} from={{ dx: from[0], dy: from[1] }} />
    );
  });

  // Deck + face-up trump on the left
  const DW = g === TALL ? 52 : CW, DH = Math.round(DW * ar); // the deck is smaller on the tall stage
  const dk = g.deck(v.n, CH, DH);
  const deckX = dk.x, deckY = dk.y;
  const deckLayers = Math.min(4, Math.ceil(v.deckCount / 8));

  // My hand
  const n = v.hand.length;
  const gap = CW + g.gap;
  const hx0 = g.hand.cx - (n * gap - g.gap) / 2;
  const myTurn = m.myTurn && v.phase === 'play';
  const hand = v.hand.map((c, i) => (
    <Card key={`h${c}`} code={c} deck={deck} family="italian" w={CW} x={hx0 + i * gap} y={H - CH - g.hand.bottom} z={20}
      onClick={() => myTurn && m.act({ card: c })} disabled={!myTurn} />
  ));

  const seatTag = (seat: number) => {
    const where = rel(seat);
    const active = m.toAct.includes(seat);
    const sub = t('briscola.pile', { n: v.pileCounts[seat] });
    if (where === 'bottom') { const me = g.me(hx0); return <Seat key={seat} x={me.x} y={me.y} center={me.center} name={name(seat)} active={active} sub={sub} />; }
    if (where === 'top') return <Seat key={seat} x={g.top.tagX} y={g.top.tagY} center={g.top.tagCenter} name={name(seat)} active={active} sub={sub} />;
    if (g === TALL) return <Seat key={seat} x={where === 'left' ? 14 : W - 166} y={g.side.tagY} name={name(seat)} active={active} sub={sub} />;
    if (where === 'left') return <Seat key={seat} x={64} y={g.side.tagY} name={name(seat)} active={active} sub={sub} />;
    return <Seat key={seat} x={W - 260} y={g.side.tagY} name={name(seat)} active={active} sub={sub} />;
  };

  let status: string;
  if (v.phase === 'collect') {
    const w = trickWinnerName(v, name);
    status = w === name(v.me) ? t('briscola.youTook') : t('briscola.took', { name: w });
  } else if (myTurn) status = t('briscola.play');
  else status = t('common.waiting', { name: name(m.toAct[0] ?? 0) });

  const res = m.result;
  let outcome: 'win' | 'loss' | 'draw' = 'draw';
  let detail = '';
  if (res && v.points) {
    outcome = res.winners.length === 0 ? 'draw' : res.winners.includes(v.me) ? 'win' : 'loss';
    if (v.teams) {
      const mine = v.teams.find((tm) => tm.includes(v.me))!;
      const other = v.teams.find((tm) => !tm.includes(v.me))!;
      const sum = (tm: number[]) => tm.reduce((a, s) => a + v.points![s], 0);
      detail = `${t('briscola.teamYou', { p: v.names[mine.find((s) => s !== v.me)!] })} ${sum(mine)} · ${t('briscola.teamThem', { a: v.names[other[0]], b: v.names[other[1]] })} ${sum(other)}`;
    } else {
      detail = v.points.map((p, s) => `${name(s)} ${p}`).join(' · ');
    }
  }

  return (
    <>
      <Felt w={W} h={H} label="Briscola">
        {Array.from({ length: deckLayers }, (_, i) => (
          <Card key={`d${i}`} code={null} deck={deck} family="italian" w={DW} x={deckX - i * 2} y={deckY - i * 2} z={3 + i} />
        ))}
        {v.trumpInDeck && <Card code={v.trump} deck={deck} family="italian" w={DW} x={deckX + dk.trumpDx} y={deckY + dk.trumpDy} rot={-90} z={2} />}
        <div style={{ position: 'absolute', left: dk.infoX, top: dk.infoY, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="tag">{t('briscola.trump')}: {suitName(v.trumpSuit, t)}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5' }}>{t('briscola.deck', { n: v.deckCount })}</span>
        </div>
        {handBacks}
        {trick}
        {hand}
        {Array.from({ length: v.n }, (_, s) => seatTag(s))}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
      </div>
    </>
  );
}

function trickWinnerName(v: BriscolaView, name: (s: number) => string) {
  return v.trick.length ? name(briscolaRules.trickWinner(v.trick, v.trumpSuit)) : '';
}

export function suitName(s: string, t: (k: string) => string) {
  return t(`suit.${s}`);
}
