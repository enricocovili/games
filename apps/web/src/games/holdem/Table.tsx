import { CSSProperties, useEffect, useRef, useState } from 'react';
import type { HoldemView, HoldemAction, LastAct } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { frenchDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import './strings';

const W = 1120, H = 600;
const CX = W / 2, CY = 292;
const RX = 452, RY = 226;
const OW = 46; // opponents' card width
const MW = 76; // my card width
const BW = 64; // board card width
const WIDE = { W, H };

/**
 * Tall stage for portrait phones (the arcade mobile design's stadium): opponents around the top and the sides,
 * board and pot across the middle, my hole cards large at the bottom. The stadium's ends are semicircles of
 * radius W/2, so nothing sits in the curved corners.
 */
const TALL = { W: 420, H: 740 };
const TX = TALL.W / 2;
const T_OW = 36; // opponents' card width
const T_MW = 80; // my card width
/** Opponent seat: card fan centred on x, badge above y, name and stack under the cards; side = where the table centre is. */
type TSlot = { x: number; y: number; side: number };
const TSLOT: Record<string, TSlot> = {
  T: { x: 210, y: 34, side: 0 },
  TL: { x: 148, y: 40, side: 1 }, TR: { x: 272, y: 40, side: -1 },
  UL: { x: 64, y: 165, side: 1 }, UR: { x: 356, y: 165, side: -1 },
  ML: { x: 64, y: 290, side: 1 }, MR: { x: 356, y: 290, side: -1 },
  LL: { x: 64, y: 415, side: 1 }, LR: { x: 356, y: 415, side: -1 },
};
/** Opponents clockwise from my left, by how many there are. From seven on the sides hold three each and the board splits in two rows. */
const TSEATS: Record<number, string[]> = {
  1: ['T'], 2: ['TL', 'TR'], 3: ['UL', 'T', 'UR'], 4: ['LL', 'TL', 'TR', 'LR'], 5: ['LL', 'UL', 'T', 'UR', 'LR'],
  6: ['LL', 'UL', 'TL', 'TR', 'UR', 'LR'], 7: ['LL', 'ML', 'UL', 'T', 'UR', 'MR', 'LR'], 8: ['LL', 'ML', 'UL', 'TL', 'TR', 'UR', 'MR', 'LR'],
};

type T = (k: string, vars?: Record<string, string | number>) => string;

function chipColor(n: number) {
  if (n >= 5000) return '#7B5CFF';
  if (n >= 1000) return '#FF3EA5';
  if (n >= 200) return '#1F9E4A';
  if (n >= 50) return '#3D6FB8';
  return '#D9A520';
}

function Chip({ x, y, n, z = 8 }: { x: number; y: number; n: number; z?: number }) {
  return (
    <div className="anim-fade" style={{ position: 'absolute', left: x, top: y, transform: 'translate(-50%, -50%)', zIndex: z, display: 'flex', alignItems: 'center', gap: 6, fontSize: 22, lineHeight: '22px', color: '#F2F2F2', textShadow: '2px 2px 0 #000', whiteSpace: 'nowrap' }}>
      <span aria-hidden="true" style={{ width: 14, height: 14, background: chipColor(n), boxShadow: 'inset 0 0 0 3px rgba(0,0,0,0.45), 0 0 0 2px #000' }} />
      {n}
    </div>
  );
}

function Dealer({ x, y }: { x: number; y: number }) {
  return (
    <div aria-label="Dealer" style={{ position: 'absolute', left: x, top: y, width: 26, height: 26, zIndex: 9, background: '#F2F2F2', color: '#000', fontFamily: 'var(--pix)', fontSize: 10, display: 'flex', alignItems: 'center', justifyContent: 'center', boxShadow: '0 0 0 2px #000, 3px 3px 0 rgba(0,0,0,0.5)' }}>D</div>
  );
}

function actLabel(l: LastAct, t: T) {
  return t(`holdem.act.${l.k}`, { n: l.amt });
}

function badgeColor(k: LastAct['k']) {
  if (k === 'fold') return 'var(--grey)';
  if (k === 'raise' || k === 'bet') return 'var(--yellow)';
  if (k === 'allin') return 'var(--magenta)';
  if (k === 'call') return 'var(--cyan)';
  return '#9CFFB5';
}

const badgeLook = (color: string): CSSProperties => ({ fontFamily: 'var(--pix)', fontSize: 9, lineHeight: '9px', padding: '4px 6px', background: '#000', color, boxShadow: `0 0 0 2px ${color}`, whiteSpace: 'nowrap', textTransform: 'uppercase' });

/** `up`: y is the badge's bottom edge; `maxW`: wrap long text in that width (tall stage). */
function Badge({ text, color, x, y, up, maxW, z = 9 }: { text: string; color: string; x: number; y: number; up?: boolean; maxW?: number; z?: number }) {
  return (
    <div className="anim-fade" style={{ position: 'absolute', left: x, top: y, transform: up ? 'translate(-50%, -100%)' : 'translateX(-50%)', zIndex: z, ...badgeLook(color),
      ...(maxW ? { width: 'max-content', maxWidth: maxW, whiteSpace: 'normal', textAlign: 'center', lineHeight: '11px', padding: '3px 5px' } : {}) }}>
      {text}
    </div>
  );
}

export interface PokerTableProps {
  m: MatchCtl<HoldemView, HoldemAction>;
  /** Hole cards per player (2 Hold'em, 4 Omaha). */
  holeCards?: number;
  title?: string;
  /** Optional live description of my current hand, shown under my name plate. */
  handLabel?: (v: HoldemView) => string | null;
}

export function HoldemTable({ m }: { m: MatchCtl<HoldemView, HoldemAction> }) {
  return <PokerTable m={m} />;
}

/** Table for every community-card poker variant (same view and actions). */
export function PokerTable({ m, holeCards = 2, title = 'Texas Hold’em', handLabel }: PokerTableProps) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
  const tall = useTallStage(WIDE, TALL);
  const prev = useRef<HoldemView | null>(null);
  const [amount, setAmount] = useState(0);
  const legal = v && m.myTurn ? v.legal : null;
  const turnKey = v ? `${v.handNo}-${v.street}-${v.turn}-${v.curBet}` : '';

  // sounds
  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      if (v.handNo !== p.handNo) {
        sfx('shuffle');
        sfx('deal', [700, 820, 940, 1060]);
      } else {
        if (v.bets.some((b, i) => b > p.bets[i])) sfx('chip');
        const nb = v.board.length - p.board.length;
        if (nb > 0) sfx('deal', [0, 110, 220].slice(0, nb));
        if (v.phase === 'show' && p.phase !== 'show' && v.me >= 0 && (v.summary?.won[v.me] ?? 0) > 0) sfx('coin');
        if (v.folded.some((f, i) => f && !p.folded[i])) sfx('back');
      }
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [700, 820, 940, 1060]);
    }
    prev.current = v;
  }, [m.tick, v]);

  // reset the raise amount whenever a new decision starts
  useEffect(() => {
    if (legal?.canRaise) setAmount(defaultRaise(v!, legal));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey, !!legal]);

  // keyboard shortcuts
  useEffect(() => {
    if (!legal) return;
    const onKey = (e: KeyboardEvent) => {
      const tg = e.target as HTMLElement | null;
      if (tg && (tg.tagName === 'INPUT' || tg.tagName === 'TEXTAREA') || e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === 'f' && !legal.canCheck) { e.preventDefault(); doAct({ t: 'fold' }); }
      else if (k === 'c' || k === 'k') { e.preventDefault(); doAct(legal.canCheck ? { t: 'check' } : { t: 'call' }); }
      else if (k === 'r' && legal.canRaise) { e.preventDefault(); doRaise(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!v) return null;
  const ar = aspect(deck, 'french');
  const oh = Math.round(OW * ar), mh = Math.round(MW * ar), bh = Math.round(BW * ar);
  const n = v.n;
  const base = v.me >= 0 ? v.me : 0;
  const name = (s: number) => (s === v.me ? t('common.you') : v.names[s]);
  const potTotal = v.pot + v.bets.reduce((a, b) => a + b, 0);
  const show = v.phase === 'show' || v.phase === 'over';
  const sum = v.summary;
  const mainWinners = sum ? (sum.pots.find((p) => !p.returned)?.winners ?? []) : [];
  const bestCards = new Set(sum && sum.showdown ? mainWinners.flatMap((w) => sum.best[w] ?? []) : []);
  // hole card fans: side by side for two, overlapping for more so four still fit between seats
  const hk = holeCards;
  const myStep = hk <= 2 ? MW + 8 : 46;
  const mySpan = MW + (hk - 1) * myStep;
  const oppStep = hk <= 2 ? 26 : 15;
  const oppSpan = OW + (hk - 1) * oppStep;
  const oppRot = (j: number) => (hk <= 2 ? (j === 0 ? -5 : 5) : -7.5 + (j * 15) / (hk - 1));

  function doAct(a: HoldemAction) {
    if (!legal) return;
    if (a.t !== 'fold') sfx('select');
    m.act(a);
  }
  function doRaise(to = amount) {
    if (!legal || !legal.canRaise) return;
    const x = Math.max(legal.minTo, Math.min(legal.maxTo, Math.round(to)));
    doAct({ t: 'raise', to: x });
  }

  const seatPos = (s: number) => {
    const k = (s - base + n) % n;
    const th = Math.PI / 2 + (k * 2 * Math.PI) / n;
    return { x: CX + RX * Math.cos(th), y: CY + RY * Math.sin(th), k };
  };

  const els: JSX.Element[] = [];
  if (!tall) {

    // board
    const bx0 = CX - (5 * BW + 4 * 10) / 2;
    const by = CY - bh / 2 - 6;
    for (let i = 0; i < 5; i++) {
      const c = v.board[i];
      if (c) els.push(<Card key={`b-${c}`} code={c} deck={deck} family="french" w={BW} x={bx0 + i * (BW + 10)} y={by} z={4} from={{ dx: 0, dy: -40 }} selected={bestCards.has(c)} label={c} />);
      else els.push(<div key={`slot${i}`} className="slot" style={{ position: 'absolute', left: bx0 + i * (BW + 10), top: by, width: BW, height: bh, boxSizing: 'border-box', borderRadius: 4 }} />);
    }
    // pot
    if (potTotal > 0) {
      els.push(
        <div key="pot" style={{ position: 'absolute', left: CX, top: by - 34, transform: 'translateX(-50%)', zIndex: 6, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--yellow)', fontFamily: 'var(--pix)', fontSize: 13, lineHeight: '16px', textShadow: '2px 2px 0 #000', whiteSpace: 'nowrap' }}>
          <span aria-hidden="true" style={{ width: 14, height: 14, background: chipColor(potTotal), boxShadow: 'inset 0 0 0 3px rgba(0,0,0,0.45), 0 0 0 2px #000' }} />
          {t('holdem.pot', { n: show && sum ? sum.pots.filter((p) => !p.returned).reduce((a, p) => a + p.amount, 0) : v.pot || potTotal })}
        </div>,
      );
    }

    for (let s = 0; s < n; s++) {
      const { x, y, k } = seatPos(s);
      const mine = k === 0 && v.me >= 0;
      const out = v.out[s];
      const folded = v.inHand[s] && v.folded[s];
      const active = m.toAct.includes(s);
      const hole = v.holes[s];
      const cw = mine ? MW : OW, ch = mine ? mh : oh;
      const cardsY = mine ? H - ch - 18 : y - ch / 2;
      const cardsX = mine ? CX : x;
      const winner = show && sum && sum.won[s] > 0;
      const dim = out || (folded && !mine);

      // hole cards
      if (v.inHand[s] && (!folded || mine)) {
        for (let j = 0; j < hk; j++) {
          const code = hole ? hole[j] : null;
          const off = mine ? -mySpan / 2 + j * myStep : -oppSpan / 2 + j * oppStep;
          const cx = cardsX + off;
          els.push(
            <Card key={`h${v.handNo}-${s}-${j}`} code={code} deck={deck} family="french" w={cw} x={cx} y={cardsY}
              rot={mine ? 0 : oppRot(j)} z={mine ? 12 + (hk > 2 ? j : 0) : 6 + j} dim={folded}
              selected={!!code && bestCards.has(code) && mainWinners.includes(s)}
              from={{ dx: CX - cx - cw / 2, dy: CY - cardsY - ch / 2 }} label={code ?? undefined} />,
          );
        }
      }

      // name plate
      const plateX = mine ? CX + mySpan / 2 + 20 : x;
      const plateY = mine ? H - 104 : cardsY + ch + 6;
      const plate: CSSProperties = mine
        ? { left: plateX, top: plateY }
        : { left: plateX, top: plateY, transform: 'translateX(-50%)', alignItems: 'center' };
      els.push(
        <div key={`p${s}`} style={{ position: 'absolute', ...plate, zIndex: 10, display: 'flex', flexDirection: 'column', gap: 2, opacity: dim ? 0.55 : 1 }}>
          <span className={`tag ${active ? 'tag--turn' : ''}`} style={{ maxWidth: 150, overflow: 'hidden', textOverflow: 'ellipsis', ...(winner ? { boxShadow: '0 0 0 2px var(--yellow)' } : {}) }}>
            {active ? '▶ ' : ''}{name(s)}
          </span>
          <span className="tag" style={{ background: 'rgba(0,0,0,0.55)', color: out ? 'var(--grey)' : '#9CFFB5', fontSize: 20, lineHeight: '20px', alignSelf: mine ? 'flex-start' : 'center' }}>
            {out ? t('holdem.out') : v.stacks[s]}
          </span>
        </div>,
      );

      // badge: hand name at showdown, else last action
      const cat = show && sum?.showdown ? sum.cats[s] : null;
      const bX = mine ? plateX + 40 : x;
      const bY = mine ? plateY - 28 : cardsY - 24;
      if (cat !== null && cat !== undefined && hole) els.push(<Badge key={`bd${s}`} text={t(`holdem.cat.${cat}`)} color={winner ? 'var(--yellow)' : '#F2F2F2'} x={bX} y={bY} />);
      else if (v.last[s] && !out) els.push(<Badge key={`bd${s}`} text={actLabel(v.last[s]!, t)} color={badgeColor(v.last[s]!.k)} x={bX} y={bY} />);
      if (winner && sum) els.push(<Badge key={`w${s}`} text={`+${sum.won[s]}`} color="var(--yellow)" x={mine ? bX + 90 : x} y={mine ? bY : plateY + 52} />);
      if (mine && handLabel && v.inHand[s] && !v.folded[s] && !show) {
        const hl = handLabel(v);
        if (hl) els.push(<span key="mine" className="tag" style={{ position: 'absolute', left: CX - mySpan / 2 - 12, top: H - 44, transform: 'translateX(-100%)', zIndex: 10, fontSize: 18, lineHeight: '18px', color: 'var(--cyan)', background: 'rgba(0,0,0,0.55)', whiteSpace: 'nowrap' }}>{hl}</span>);
      }

      // bet in front
      if (v.bets[s] > 0) {
        const f = mine ? 0 : 0.42;
        const bx = mine ? CX : x + (CX - x) * f;
        const byy = mine ? H - mh - 46 : y + (CY - y) * f;
        els.push(<Chip key={`c${s}`} x={bx} y={byy} n={v.bets[s]} />);
      }

      // dealer button
      if (s === v.button && !out) {
        const dx = mine ? CX - mySpan / 2 - 42 : x + (CX - x) * 0.18 + (x < CX ? 44 : -70);
        const dy = mine ? H - mh - 8 : y + (CY - y) * 0.18 - 13;
        els.push(<Dealer key="dealer" x={dx} y={dy} />);
      }
    }

    // showdown / hand summary lines
    if (v.phase === 'show' && sum) {
      const lines = summaryLines(v, t, name);
      els.push(
        <div key="sum" className="anim-fade" style={{ position: 'absolute', left: CX, top: by + bh + 12, transform: 'translateX(-50%)', zIndex: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          {lines.map((l, i) => (
            <span key={i} className="tag" style={{ color: i === 0 ? 'var(--yellow)' : '#F2F2F2', fontSize: i === 0 ? 24 : 21 }}>{l}</span>
          ))}
        </div>,
      );
    }

  } else {
    // tall stage: see TSLOT / TSEATS
    const slots = TSEATS[Math.max(1, Math.min(8, n - 1))].map((k) => TSLOT[k]);
    const crowded = n - 1 >= 7;
    const tbw = crowded ? 56 : 58, tbh = Math.round(tbw * ar), tgap = crowded ? 6 : 7;
    // board: one row across the middle, or flop over turn and river between the side columns
    const boardAt = (i: number) => {
      if (!crowded) return { x: TX - (5 * tbw + 4 * tgap) / 2 + i * (tbw + tgap), y: 318 };
      const row = i < 3 ? 0 : 1, inRow = row ? 2 : 3, col = row ? i - 3 : i;
      return { x: TX - (inRow * tbw + (inRow - 1) * tgap) / 2 + col * (tbw + tgap), y: 212 + row * (tbh + 8) };
    };
    const boardTop = boardAt(0).y, boardBottom = boardAt(4).y + tbh;
    const TCY = (boardTop + boardBottom) / 2;
    for (let i = 0; i < 5; i++) {
      const c = v.board[i];
      const p = boardAt(i);
      if (c) els.push(<Card key={`b-${c}`} code={c} deck={deck} family="french" w={tbw} x={p.x} y={p.y} z={4} from={{ dx: 0, dy: -40 }} selected={bestCards.has(c)} label={c} />);
      else els.push(<div key={`slot${i}`} className="slot" style={{ position: 'absolute', left: p.x, top: p.y, width: tbw, height: tbh, boxSizing: 'border-box', borderRadius: 4 }} />);
    }
    if (potTotal > 0) {
      els.push(
        <div key="pot" style={{ position: 'absolute', left: TX, top: boardTop - 30, transform: 'translateX(-50%)', zIndex: 6, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--yellow)', fontFamily: 'var(--pix)', fontSize: 13, lineHeight: '16px', textShadow: '2px 2px 0 #000', whiteSpace: 'nowrap' }}>
          <span aria-hidden="true" style={{ width: 14, height: 14, background: chipColor(potTotal), boxShadow: 'inset 0 0 0 3px rgba(0,0,0,0.45), 0 0 0 2px #000' }} />
          {t('holdem.pot', { n: show && sum ? sum.pots.filter((p) => !p.returned).reduce((a, p) => a + p.amount, 0) : v.pot || potTotal })}
        </div>,
      );
    }

    const toh = Math.round(T_OW * ar), tmh = Math.round(T_MW * ar);
    const tOppStep = hk <= 2 ? 22 : 12, tOppSpan = T_OW + (hk - 1) * tOppStep;
    const tMyStep = hk <= 2 ? T_MW + 8 : 46, tMySpan = T_MW + (hk - 1) * tMyStep;
    const myY = TALL.H - 86 - tmh;

    for (let s = 0; s < n; s++) {
      const k = (s - base + n) % n;
      const mine = k === 0 && v.me >= 0;
      const out = v.out[s];
      const folded = v.inHand[s] && v.folded[s];
      const active = m.toAct.includes(s);
      const hole = v.holes[s];
      const winner = show && sum && sum.won[s] > 0;
      const dim = out || (folded && !mine);
      const cat = show && sum?.showdown ? sum.cats[s] : null;
      const badge = cat !== null && cat !== undefined && hole ? { text: t(`holdem.cat.${cat}`), color: winner ? 'var(--yellow)' : '#F2F2F2' }
        : v.last[s] && !out ? { text: actLabel(v.last[s]!, t), color: badgeColor(v.last[s]!.k) } : null;
      const nameTag = (fs: number, maxW: number) => (
        <span className={`tag ${active ? 'tag--turn' : ''}`} style={{ maxWidth: maxW, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: fs, lineHeight: `${fs + 2}px`, ...(winner ? { boxShadow: '0 0 0 2px var(--yellow)' } : {}) }}>
          {active ? '▶ ' : ''}{name(s)}
        </span>
      );
      const stackTag = (fs: number) => (
        <span className="tag" style={{ background: 'rgba(0,0,0,0.55)', color: out ? 'var(--grey)' : '#9CFFB5', fontSize: fs, lineHeight: `${fs}px` }}>
          {out ? t('holdem.out') : v.stacks[s]}
        </span>
      );

      if (mine) {
        // my hole cards large at the bottom, name and stack under them, last action and bet above
        if (v.inHand[s]) {
          for (let j = 0; j < hk; j++) {
            const code = hole ? hole[j] : null;
            const cx = TX - tMySpan / 2 + j * tMyStep;
            els.push(
              <Card key={`h${v.handNo}-${s}-${j}`} code={code} deck={deck} family="french" w={T_MW} x={cx} y={myY}
                z={12 + (hk > 2 ? j : 0)} dim={folded} selected={!!code && bestCards.has(code) && mainWinners.includes(s)}
                from={{ dx: TX - cx - T_MW / 2, dy: TCY - myY - tmh / 2 }} label={code ?? undefined} />,
            );
          }
        }
        els.push(
          <div key={`p${s}`} style={{ position: 'absolute', left: TX, top: TALL.H - 78, transform: 'translateX(-50%)', zIndex: 10, display: 'flex', alignItems: 'center', gap: 8, opacity: dim ? 0.55 : 1 }}>
            {nameTag(22, 150)}
            {stackTag(22)}
            {winner && sum && <span className="anim-fade" style={badgeLook('var(--yellow)')}>+{sum.won[s]}</span>}
          </div>,
        );
        if (badge) els.push(<Badge key={`bd${s}`} text={badge.text} color={badge.color} x={TX} y={myY - 26} maxW={300} z={13} />);
        if (handLabel && v.inHand[s] && !v.folded[s] && !show) {
          const hl = handLabel(v);
          if (hl) els.push(<span key="mine" className="tag" style={{ position: 'absolute', left: TX, top: TALL.H - 48, transform: 'translateX(-50%)', zIndex: 10, fontSize: 18, lineHeight: '18px', color: 'var(--cyan)', background: 'rgba(0,0,0,0.55)', whiteSpace: 'nowrap' }}>{hl}</span>);
        }
        if (v.bets[s] > 0) els.push(<Chip key={`c${s}`} x={TX} y={myY - 50} n={v.bets[s]} />);
        if (s === v.button && !out) els.push(<Dealer key="dealer" x={TX - tMySpan / 2 - 36} y={myY + tmh - 34} />);
        continue;
      }

      // opponent: compact seat on its slot
      const sl = slots[(k - 1 + slots.length) % slots.length];
      const side = sl.side || 1;
      const cardsY = sl.y + 20;
      const plateY = cardsY + toh + 4;
      if (v.inHand[s] && !folded) {
        for (let j = 0; j < hk; j++) {
          const code = hole ? hole[j] : null;
          const cx = sl.x - tOppSpan / 2 + j * tOppStep;
          els.push(
            <Card key={`h${v.handNo}-${s}-${j}`} code={code} deck={deck} family="french" w={T_OW} x={cx} y={cardsY}
              rot={oppRot(j)} z={6 + j} selected={!!code && bestCards.has(code) && mainWinners.includes(s)}
              from={{ dx: TX - cx - T_OW / 2, dy: TCY - cardsY - toh / 2 }} label={code ?? undefined} />,
          );
        }
      }
      els.push(
        <div key={`p${s}`} style={{ position: 'absolute', left: sl.x, top: plateY, transform: 'translateX(-50%)', zIndex: 10, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, opacity: dim ? 0.55 : 1 }}>
          {nameTag(20, 104)}
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {stackTag(18)}
            {winner && sum && <span className="anim-fade" style={badgeLook('var(--yellow)')}>+{sum.won[s]}</span>}
          </span>
        </div>,
      );
      // the badge sits above the cards, or where they were once the seat folds (so it can't read as the seat above's)
      const cardsShown = v.inHand[s] && !folded;
      if (badge) els.push(<Badge key={`bd${s}`} text={badge.text} color={badge.color} x={sl.x} y={cardsShown ? sl.y + 16 : cardsY + toh / 2 + 8} up maxW={104} />);
      // bet: toward the middle, or over the seat's own cards where the side columns are full
      if (v.bets[s] > 0) {
        let bx: number, byy: number;
        if (crowded) { bx = sl.x + side * 14; byy = cardsY + toh - 8; }
        else if (sl.y < 100) { bx = sl.x + sl.side * 30; byy = plateY + 60; }
        else if (sl.y < 300) { bx = sl.x + side * 90; byy = plateY + 24; }
        else { bx = sl.x + side * 86; byy = sl.y + 10; }
        els.push(<Chip key={`c${s}`} x={bx} y={byy} n={v.bets[s]} z={11} />);
      }
      if (s === v.button && !out) {
        const off = crowded ? tOppSpan / 2 - 12 : tOppSpan / 2 + 4;
        els.push(<Dealer key="dealer" x={sl.x + side * off - (side < 0 ? 26 : 0)} y={crowded ? cardsY - 6 : cardsY + toh / 2 - 13} />);
      }
    }

    if (v.phase === 'show' && sum) {
      const lines = summaryLines(v, t, name);
      const lower = slots.some((p) => p.y >= 300);
      els.push(
        <div key="sum" className="anim-fade" style={{ position: 'absolute', left: TX, top: boardBottom + 10, transform: 'translateX(-50%)', width: lower ? 190 : 360, zIndex: 20, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
          {lines.map((l, i) => (
            <span key={i} className="tag" style={{ color: i === 0 ? 'var(--yellow)' : '#F2F2F2', fontSize: i === 0 ? 22 : 20, lineHeight: i === 0 ? '23px' : '21px', whiteSpace: 'normal', textAlign: 'center' }}>{l}</span>
          ))}
        </div>,
      );
    }
  }

  // status line
  const st = t(['holdem.st.pre', 'holdem.st.flop', 'holdem.st.turn', 'holdem.st.river'][v.street]);
  let status: string;
  if (v.phase === 'bet') {
    if (legal) status = legal.canCheck ? t('holdem.yourCheck', { st }) : legal.canRaise ? t('holdem.yourCall', { st, n: legal.toCall }) : t('holdem.yourCallOnly', { st, n: legal.toCall });
    else if (v.me >= 0 && v.folded[v.me] && v.inHand[v.me]) status = t('holdem.folded');
    else status = t('holdem.waiting', { st, name: name(v.turn) });
  } else if (v.phase === 'deal') {
    const ableCount = v.folded.filter((f, i) => v.inHand[i] && !f && !v.allIn[i]).length;
    status = ableCount <= 1 ? t('holdem.runout') : t(`holdem.street.${v.street + 1}`);
  } else if (v.phase === 'show' && sum) status = summaryLines(v, t, name)[0];
  else status = m.result ? t('holdem.standings', { h: v.handNo }) : '';

  // result
  const res = m.result;
  let overlay = null;
  if (res && v.places) {
    const outcome = v.me < 0 ? 'draw' : res.winners.includes(v.me) ? 'win' : 'loss';
    const order = v.places.map((p, s) => ({ p, s })).sort((a, b) => a.p - b.p);
    const detail = (
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
        <span className="pix" style={{ fontSize: 11, color: 'var(--cyan)' }}>{t('holdem.standings', { h: v.handNo })}</span>
        <ol style={{ margin: 0, padding: 0, listStyle: 'none', columns: n > 5 ? 2 : 1, columnGap: 40, fontSize: 24, textAlign: 'left' }}>
          {order.map(({ p, s }) => (
            <li key={s} style={{ color: s === v.me ? 'var(--yellow)' : '#F2F2F2', whiteSpace: 'nowrap' }}>
              {p}. {name(s)}{v.stacks[s] > 0 ? ` · ${t('holdem.chips', { n: v.stacks[s] })}` : ''}
            </li>
          ))}
        </ol>
      </div>
    );
    overlay = <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />;
  }

  const sliderStep = Math.max(1, Math.round(v.bb / 2));
  const snap = (x: number) => {
    if (!legal) return x;
    if (x >= legal.maxTo) return legal.maxTo;
    const r = Math.round(x / sliderStep) * sliderStep;
    return Math.max(legal.minTo, Math.min(legal.maxTo, r));
  };
  // under pot-limit the largest raise can be less than my whole stack
  const allInTo = v.me >= 0 ? v.bets[v.me] + v.stacks[v.me] : 0;
  const quick = legal?.canRaise ? quickAmounts(v, legal, allInTo) : [];
  const raiseLabel = legal ? (amount >= allInTo ? t('holdem.btn.allin', { n: allInTo }) : v.curBet === 0 ? t('holdem.btn.bet', { n: amount }) : t('holdem.btn.raise', { n: amount })) : '';

  return (
    <>
      <div className={tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
        <Felt w={tall ? TALL.W : W} h={tall ? TALL.H : H} label={title}>
          {els}
          {overlay}
        </Felt>
      </div>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <span className="muted" style={{ fontSize: 22 }}>{t('holdem.blinds', { h: v.handNo, sb: v.sb, bb: v.bb, k: v.levelLeft })}</span>
      </div>
      {legal && (
        <div role="group" className="game-actions act-compact" aria-label={t('common.yourTurn')} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 10 }}>
          <button type="button" className="btn act-main" style={{ ['--c' as string]: 'var(--red)' }} disabled={legal.canCheck} onClick={() => doAct({ t: 'fold' })}>
            {t('holdem.btn.fold')}
          </button>
          <button type="button" className="btn act-main" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => doAct(legal.canCheck ? { t: 'check' } : { t: 'call' })} autoFocus>
            {legal.canCheck ? t('holdem.btn.check') : legal.toCall >= v.stacks[v.me] ? t('holdem.btn.callAllIn', { n: legal.toCall }) : t('holdem.btn.call', { n: legal.toCall })}
          </button>
          {legal.canRaise && (
            <>
              <span aria-hidden="true" className="act-sep" style={{ width: 2, height: 28, background: '#333', margin: '0 4px' }} />
              {legal.minTo < legal.maxTo && quick.map((q, qi) => (
                <button key={q.key} type="button" className={`btn act-quick ${amount === q.to && quick.findIndex((o) => o.to === amount) === qi ? 'btn--sel' : ''}`} style={{ fontSize: 10, minHeight: 36, padding: '0 10px' }}
                  onClick={() => { setAmount(q.to); sfx('move'); }}>
                  {t(`holdem.q.${q.key}`)}
                </button>
              ))}
              {legal.minTo < legal.maxTo && <>
              <input type="range" min={legal.minTo} max={legal.maxTo} step={1} value={amount} aria-label={t('holdem.amount')}
                onChange={(e) => setAmount(snap(Number(e.target.value)))}
                style={{ width: 180, accentColor: '#FFD400' }} />
              <input type="number" className="term act-amount" min={legal.minTo} max={legal.maxTo} step={sliderStep} value={amount} aria-label={t('holdem.amount')}
                onChange={(e) => setAmount(Number(e.target.value) || 0)}
                onBlur={() => setAmount((a) => Math.max(legal.minTo, Math.min(legal.maxTo, Math.round(a))))}
                onKeyDown={(e) => { if (e.key === 'Enter') doRaise(); }}
                style={{ width: 120 }} />
              </>}
              <button type="button" className="btn btn--fill act-main" onClick={() => doRaise()} disabled={amount < legal.minTo || amount > legal.maxTo}>
                {raiseLabel}
              </button>
            </>
          )}
          {!tall && <span className="muted" style={{ fontSize: 20, marginLeft: 'auto' }}>{t('holdem.keys')}</span>}
        </div>
      )}
    </>
  );
}

function defaultRaise(v: HoldemView, L: NonNullable<HoldemView['legal']>) {
  const pot = v.pot + v.bets.reduce((a, b) => a + b, 0);
  const target = v.street === 0 && v.curBet <= v.bb ? v.bb * 3 : v.curBet + Math.round((pot + L.toCall) * 0.5);
  const r = Math.round(target / Math.max(1, v.bb / 2)) * Math.max(1, v.bb / 2);
  return Math.max(L.minTo, Math.min(L.maxTo, r));
}

function quickAmounts(v: HoldemView, L: NonNullable<HoldemView['legal']>, allInTo: number) {
  const pot = v.pot + v.bets.reduce((a, b) => a + b, 0);
  const clamp = (x: number) => Math.max(L.minTo, Math.min(L.maxTo, Math.round(x)));
  const out = [
    { key: 'min', to: L.minTo },
    { key: 'half', to: clamp(v.curBet + (pot + L.toCall) / 2) },
    { key: 'pot', to: clamp(v.curBet + pot + L.toCall) },
  ];
  // pot-limit: "Pot" already is the cap unless it covers the whole stack
  if (L.maxTo >= allInTo) out.push({ key: 'allin', to: L.maxTo });
  return out;
}

function summaryLines(v: HoldemView, t: T, name: (s: number) => string): string[] {
  const sum = v.summary!;
  const lines: string[] = [];
  const pots = sum.pots.filter((p) => !p.returned);
  pots.forEach((p, i) => {
    const hand = p.cat !== null ? t(`holdem.cat.${p.cat}`) : '';
    let line: string;
    if (p.winners.length > 1) line = t('holdem.split', { names: p.winners.map(name).join(', '), n: p.amount, hand });
    else if (p.winners[0] === v.me) line = hand ? t('holdem.youWinWith', { n: p.amount, hand }) : t('holdem.youWin', { n: p.amount });
    else line = hand ? t('holdem.winsWith', { name: name(p.winners[0]), n: p.amount, hand }) : t('holdem.wins', { name: name(p.winners[0]), n: p.amount });
    lines.push(i > 0 ? `${line} (${t('holdem.side')})` : line);
  });
  if (sum.busted.length) lines.push(t('holdem.busted', { names: sum.busted.map(name).join(', ') }));
  return lines;
}
