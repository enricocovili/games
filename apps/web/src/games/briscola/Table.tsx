import { useEffect, useRef } from 'react';
import { briscolaRules, type BriscolaView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { useItalianDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import './strings';

const W = 1120, H = 600;
const CW = 84; // my card width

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
  const OW = 58, OH = Math.round(OW * ar);
  const handBacks = v.handCounts.flatMap((count, seat) => {
    if (seat === v.me) return [];
    const where = rel(seat);
    return Array.from({ length: count }, (_, i) => {
      let x = 0, y = 0, rot = 0;
      if (where === 'top') { x = W / 2 - (count * 40) / 2 + i * 40 - 9; y = 22; }
      if (where === 'left') { x = 70 + i * 14; y = H / 2 - OH / 2 - 60 + i * 6; rot = -8 + i * 8; }
      if (where === 'right') { x = W - 70 - OW - i * 14; y = H / 2 - OH / 2 - 60 + i * 6; rot = 8 - i * 8; }
      return <Card key={`b${seat}-${i}`} code={null} deck={deck} family="italian" w={OW} x={x} y={y} rot={rot} />;
    });
  });

  // Trick in the middle, offset toward each player
  const trickOff = { bottom: [0, 58], top: [0, -58], left: [-80, 0], right: [80, 0] } as const;
  const trick = v.trick.map((p) => {
    const [dx, dy] = trickOff[rel(p.seat)];
    const from = { bottom: [0, 220], top: [0, -220], left: [-300, 0], right: [300, 0] }[rel(p.seat)];
    return (
      <Card key={`t${p.card}`} code={p.card} deck={deck} family="italian" w={CW} x={W / 2 - CW / 2 + dx + 60} y={H / 2 - CH / 2 + dy}
        rot={rel(p.seat) === 'left' || rel(p.seat) === 'right' ? (dx < 0 ? -6 : 6) : 0} z={10} from={{ dx: from[0], dy: from[1] }} />
    );
  });

  // Deck + face-up trump on the left
  const deckX = 190, deckY = H / 2 - CH / 2;
  const deckLayers = Math.min(4, Math.ceil(v.deckCount / 8));

  // My hand
  const n = v.hand.length;
  const gap = CW + 14;
  const hx0 = W / 2 - (n * gap - 14) / 2 + 60;
  const myTurn = m.myTurn && v.phase === 'play';
  const hand = v.hand.map((c, i) => (
    <Card key={`h${c}`} code={c} deck={deck} family="italian" w={CW} x={hx0 + i * gap} y={H - CH - 26} z={20}
      onClick={() => myTurn && m.act({ card: c })} disabled={!myTurn} />
  ));

  const seatTag = (seat: number) => {
    const where = rel(seat);
    const active = m.toAct.includes(seat);
    const sub = t('briscola.pile', { n: v.pileCounts[seat] });
    if (where === 'bottom') return <Seat key={seat} x={hx0 - 150} y={H - 70} name={name(seat)} active={active} sub={sub} />;
    if (where === 'top') return <Seat key={seat} x={W / 2 + 140} y={40} name={name(seat)} active={active} sub={sub} />;
    if (where === 'left') return <Seat key={seat} x={64} y={H / 2 + 70} name={name(seat)} active={active} sub={sub} />;
    return <Seat key={seat} x={W - 260} y={H / 2 + 70} name={name(seat)} active={active} sub={sub} />;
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
          <Card key={`d${i}`} code={null} deck={deck} family="italian" w={CW} x={deckX - i * 2} y={deckY - i * 2} z={3 + i} />
        ))}
        {v.trumpInDeck && <Card code={v.trump} deck={deck} family="italian" w={CW} x={deckX - 92} y={deckY + 18} rot={-90} z={2} />}
        <div style={{ position: 'absolute', left: deckX - 70, top: deckY + CH + 12, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 4 }}>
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
