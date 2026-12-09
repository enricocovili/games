import { useEffect, useMemo, useRef, useState } from 'react';
import { rummyRules, pinnacolaRules, type PinView, type PinAction } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { frenchDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import {
  ActBtn, CardTxt, FeltPanel, MeldGroup, MeldTarget, MeldsArea, OppSeat, RummyHand, StockPile, cardName, useSelection, useSort,
  pickHandRows, stadiumHandLayouts,
} from '../rummy/ui';
import { useTallStage } from '../../ui/tableScale';
import './strings';

const R = pinnacolaRules.rulesPin;
type Meld = rummyRules.Meld;

/* ------------------------------------------------------------------ geometry
 * Two stages: the wide one for desktops and landscape phones, a tall stadium for portrait phones (the arcade
 * mobile design): opponents across the top end (partner on top with four), stock and the spread pile below them,
 * melds in the middle, hand in rows at the bottom.
 */

interface Pt { x: number; y: number }
interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number; CW: number;
  opp: (k: number, count: number) => Pt;
  oppCompact: (k: number, count: number) => boolean;
  /** Pile block top, given the opponent count. */
  pileY: (count: number) => number;
  stock: (pileY: number) => Pt;
  info: (pileY: number) => Pt & { right?: boolean };
  /** The spread pile: first card at x0, cards w wide, wrapping into up to `rows` rows `rowStep` apart. */
  pz: (pileY: number) => { x0: number; x1: number; y: number; w: number; rows: number; rowStep: number; minStep: number };
  pzLabel: (pileY: number) => Pt;
  melds: (pileY: number, bottom: number) => Box;
  labelW: number;
  meY: (handTop: number) => number;
  meX: number;
}

const WIDE: Geo = {
  tall: false, W: 1120, H: 700, CW: 64,
  opp: (k, count) => ({ x: count === 1 ? 560 : [270, 560, 850][k], y: 20 }),
  oppCompact: () => false,
  pileY: () => 116,
  stock: () => ({ x: 64, y: 300 }),
  info: () => ({ x: 52, y: 236 }),
  pz: (y) => ({ x0: 186, x1: 1050, y, w: 44, rows: 1, rowStep: 0, minStep: 0 }),
  pzLabel: (y) => ({ x: 186 - 92, y: y + 18 }),
  melds: () => ({ x: 186, y: 196, w: 900, h: 330 }),
  labelW: 124,
  meY: () => 596, meX: 64,
};

/** Tall stage, two players: the opponent on top; four: partner on top, opponents on either side. */
const TALL_OPP: Record<number, Pt[]> = {
  1: [{ x: 220, y: 20 }],
  3: [{ x: 78, y: 112 }, { x: 220, y: 18 }, { x: 362, y: 112 }],
};
const TALL: Geo = {
  tall: true, W: 440, H: 820, CW: 56,
  opp: (k, count) => (TALL_OPP[count] ?? TALL_OPP[3])[k],
  oppCompact: (k, count) => count > 1,
  pileY: (count) => (count > 1 ? 218 : 116),
  stock: (y) => ({ x: 26, y: y + 12 }),
  info: (y) => ({ x: 410, y, right: true }),
  pz: (y) => ({ x0: 104, x1: 412, y: y + 28, w: 44, rows: 2, rowStep: 30, minStep: 24 }),
  pzLabel: (y) => ({ x: 104, y }),
  melds: (y, bottom) => { const top = y + 130; return { x: 14, y: top, w: 412, h: bottom - top }; },
  labelW: 92,
  meY: (handTop) => handTop - 44, meX: 24,
};
const HAND_CW = { wide: 64, tall: 56 };

/** Spread pile positions: one row, or up to `rows` rows when the cards would sit closer than `minStep`. */
function pzLayout(n: number, p: ReturnType<Geo['pz']>) {
  const span = p.x1 - p.x0 - p.w;
  let perRow = n;
  for (let r = 1; r <= p.rows; r++) {
    perRow = Math.ceil(n / r);
    if (perRow <= 1 || span / (perRow - 1) >= p.minStep) break;
  }
  const step = perRow > 1 ? Math.min(32, span / (perRow - 1)) : 0;
  return (i: number) => ({ x: Math.round(p.x0 + (i % perRow) * step), y: p.y + Math.floor(i / perRow) * p.rowStep });
}

export function PinnacolaTable({ m }: { m: MatchCtl<PinView, PinAction> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW } = g;
  const sort = useSort();
  const [from, setFrom] = useState<number | null>(null);
  const [swapMode, setSwapMode] = useState(false);
  const prev = useRef<PinView | null>(null);

  const me = v?.me ?? 0;
  const n = v?.n ?? 2;
  const myTeam = pinnacolaRules.teamOf(n, me);
  const myTurn = !!v && m.myTurn && v.phase === 'play';
  const drawStep = myTurn && v!.step === 'draw';
  const playStep = myTurn && v!.step === 'play';
  const opened = !!v && v.opened[me];
  const hand = v?.hand ?? [];
  const pozzo = v?.pozzo ?? [];
  const picking = drawStep && from !== null && from < pozzo.length;
  const chosen = picking ? pozzo[from!] : null;
  const taken = picking ? pozzo.slice(from!) : [];
  const allowed = useMemo(() => [...hand, ...taken.filter((c) => c !== chosen)], [hand, taken.join(), chosen]);
  const selection = useSelection(allowed);
  const sel = selection.selected;

  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      const a = v.lastAct, pa = p.lastAct;
      if (a && JSON.stringify(a) !== JSON.stringify(pa)) {
        if (a.t === 'draw') sfx('deal', [0]);
        else if (a.t === 'pick') sfx('deal', [0, 80, 160, 240]);
        else if (a.t === 'discard') sfx('play');
        else sfx('select');
      }
      if (v.phase === 'handEnd' && p.phase !== 'handEnd') sfx('coin');
      if (v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', [600, 700, 800, 900, 1000]); }
      if (v.step !== p.step || v.turn !== p.turn || v.handNo !== p.handNo || v.pozzo.length !== p.pozzo.length) { setFrom(null); setSwapMode(false); }
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [600, 700, 800, 900, 1000]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const ar = aspect(deck, 'french');
  const HCW = g.tall ? HAND_CW.tall : HAND_CW.wide, HCH = Math.round(HCW * ar);
  const teams = v.teams;
  const name = (s: number) => (s === me ? t('common.you') : v.names[s]);
  const others = Array.from({ length: n - 1 }, (_, k) => (me + 1 + k) % n);
  const canClose = v.canClose[myTeam];
  const leaveNeed = canClose ? 1 : 2;
  const sideName = (ti: number) => (n === 4 ? (ti === myTeam ? t('pin.us') : t('pin.them')) : name(teams[ti][0]));
  const mayAttach = (x: Meld) => pinnacolaRules.teamOf(n, x.owner) === myTeam && (x.owner === me || opened);

  // ---- live analysis
  const pickCards = chosen ? [chosen, ...sel] : [];
  const pickMeld = picking && pickCards.length >= 3 ? rummyRules.bestMeld(pickCards, R, pinnacolaRules.meldScore) : null;
  const pickLeft = hand.length + taken.length - pickCards.length;
  const selMeld = !picking && sel.length >= 3 ? rummyRules.bestMeld(sel, R, pinnacolaRules.meldScore) : null;
  const selPts = selMeld ? pinnacolaRules.meldScore(selMeld) : 0;

  const target = (x: Meld): MeldTarget => {
    if (picking) {
      if (!mayAttach(x) || pickLeft < leaveNeed) return null;
      return rummyRules.attachTo(x, pickCards, R) ? 'attach' : null;
    }
    if (!playStep || !sel.length) return null;
    if (swapMode) return opened && sel.length === 1 && rummyRules.swapWild(x, sel[0], R) ? 'swap' : null;
    if (!mayAttach(x) || hand.length - sel.length < leaveNeed) return null;
    return rummyRules.attachTo(x, sel, R) ? 'attach' : null;
  };
  const swapTargets = playStep && opened && sel.length === 1 ? v.melds.filter((x) => rummyRules.swapWild(x, sel[0], R)) : [];

  const act = (a: PinAction) => { m.act(a); selection.clear(); setSwapMode(false); setFrom(null); };
  const onMeldPick = (x: Meld) => {
    const tg = target(x);
    if (!tg) return;
    if (picking) act({ t: 'pick', from: from!, cards: pickCards, to: x.id });
    else if (tg === 'swap') act({ t: 'swap', meld: x.id, card: sel[0] });
    else act({ t: 'attach', meld: x.id, cards: sel });
  };

  // ---- melds by side, mine first
  const order = [myTeam, ...teams.map((_, i) => i).filter((i) => i !== myTeam)];
  const groups: MeldGroup[] = order.map((ti) => ({
    key: String(ti), label: `${sideName(ti)} ${v.totals[ti]}`, color: ti === myTeam ? 'var(--cyan)' : 'var(--magenta)',
    active: teams[ti].includes(v.turn) && v.phase === 'play',
    melds: v.melds.filter((x) => pinnacolaRules.teamOf(n, x.owner) === ti),
  }));

  const shown = rummyRules.sortHand(hand, sort.byRank, R.wild);
  const fresh = prev.current && prev.current.handNo === v.handNo ? hand.filter((c) => !prev.current!.hand.includes(c)) : [];

  // ---- status
  let status: string;
  if (v.phase === 'over') status = t('pin.matchWon', { side: sideName(order[0]), x: v.totals[order[0]], other: sideName(order[1]), y: v.totals[order[1]] });
  else if (v.phase === 'handEnd' && v.last) status = endTitle(v, name, sideName, t);
  else if (picking) status = t('pin.picking', { n: taken.length, c: cardName(chosen!, t) });
  else if (drawStep) status = t('pin.draw');
  else if (playStep) {
    status = swapMode ? t('rummy.hint.swap') : sel.length && v.melds.some((x) => target(x)) ? t('rummy.hint.attach') : t('pin.play');
  } else {
    const a = v.lastAct;
    const lastTxt = a ? t(`rummy.${a.seat === me ? 'me' : 'act'}.${a.t}`, { name: name(a.seat), c: a.cards?.[0] ? cardName(a.cards[0], t) : '', n: a.n ?? 0 }) : '';
    status = [lastTxt, t('common.waiting', { name: name(m.toAct[0] ?? v.turn) })].filter(Boolean).join(' · ');
  }

  // ---- result
  const res = m.result;
  let outcome: 'win' | 'loss' = 'loss';
  let detail = '';
  if (res) {
    outcome = res.winners.includes(me) ? 'win' : 'loss';
    const o = order[1];
    detail = t('pin.detail', { a: sideName(myTeam), x: v.totals[myTeam], b: sideName(o), y: v.totals[o] });
  }

  // ---- buttons
  const btns: JSX.Element[] = [];
  if (drawStep && !picking) btns.push(<ActBtn key="draw" fill onClick={() => act({ t: 'draw' })}>{t('rummy.draw')}</ActBtn>);
  if (picking) {
    btns.push(
      <ActBtn key="pick" fill disabled={!pickMeld || pickLeft < leaveNeed} onClick={() => act({ t: 'pick', from: from!, cards: pickCards })}>
        {pickMeld ? t('pin.pickMeldPts', { n: taken.length, p: pinnacolaRules.meldScore(pickMeld) }) : pickCards.length >= 3 ? t('rummy.invalid') : t('pin.pickMeld', { n: taken.length })}
      </ActBtn>,
    );
    btns.push(<ActBtn key="cancel" onClick={() => { setFrom(null); selection.clear(); sfx('back'); }}>{t('pin.cancel')}</ActBtn>);
  }
  if (playStep) {
    btns.push(
      <ActBtn key="meld" fill disabled={!selMeld || hand.length - sel.length < leaveNeed} title={selMeld && hand.length - sel.length < leaveNeed ? t('pin.keep2') : undefined} onClick={() => act({ t: 'meld', cards: sel })}>
        {selMeld ? t('rummy.meldPts', { p: selPts }) : sel.length >= 3 ? t('rummy.invalid') : t('rummy.meld')}
      </ActBtn>,
    );
    if (swapTargets.length) {
      btns.push(
        <ActBtn key="swap" color="var(--cyan)" onClick={() => (swapTargets.length === 1 ? act({ t: 'swap', meld: swapTargets[0].id, card: sel[0] }) : setSwapMode(!swapMode))}>
          {t('rummy.swap')}
        </ActBtn>,
      );
    }
    const lastCard = hand.length === 1;
    btns.push(
      <ActBtn key="disc" color="var(--magenta)" disabled={sel.length !== 1 || (lastCard && !canClose)} onClick={() => act({ t: 'discard', card: sel[0] })}>
        {t('rummy.discardBtn')}{sel.length === 1 ? <> <CardTxt c={sel[0]} t={t} /></> : ''}
      </ActBtn>,
    );
  }
  btns.push(<ActBtn key="sort" color="var(--grey)" onClick={() => { sort.toggle(); sfx('move'); }}>{sort.byRank ? t('rummy.sortRank') : t('rummy.sortSuit')}</ActBtn>);

  // ---- positions
  const oc = others.length;
  const pileY = g.pileY(oc);
  const pz = g.pz(pileY);
  const pzAt = pzLayout(pozzo.length, pz);
  const pzLab = g.pzLabel(pileY);
  const stock = g.stock(pileY);
  const info = g.info(pileY);
  const handRows = g.tall ? pickHandRows(shown.length, HCW, stadiumHandLayouts(W, H, HCH), 30) : undefined;
  const handTop = handRows ? handRows[0].y : H - HCH - 20;
  const meY = g.meY(handTop);
  const meldBox = g.melds(pileY, meY - 8);

  return (
    <div className={g.tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Pinnacola">
        {others.map((s, k) => {
          const ally = pinnacolaRules.teamOf(n, s) === myTeam;
          const p = g.opp(k, oc);
          return (
            <OppSeat key={s} x={p.x} y={p.y} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck} compact={g.oppCompact(k, oc)}
              sub={<>{v.handCounts[s]}{ally ? <span style={{ color: 'var(--cyan)' }}> · {t('pin.partner')}</span> : null}{v.opened[s] ? <span className="yellow"> · {t('rummy.opened')}</span> : null}</>} />
          );
        })}

        <span className="tag" style={{ position: 'absolute', left: pzLab.x, top: pzLab.y, fontSize: 20, color: '#9CFFB5', background: 'transparent' }}>{t('pin.pile')}</span>
        {pozzo.length === 0 && <div className="slot" style={{ position: 'absolute', left: pz.x0, top: pz.y, width: pz.w, height: Math.round(pz.w * ar) }} />}
        {pozzo.map((c, i) => {
          const inTake = picking && i >= from!;
          const isChosen = picking && i === from;
          const picked = sel.includes(c);
          const onClick = drawStep ? () => {
            if (picking && i > from!) { selection.toggle(c); sfx('move'); return; }
            if (isChosen) { setFrom(null); selection.clear(); sfx('back'); return; }
            setFrom(i); selection.set(sel.filter((x) => hand.includes(x))); sfx('move');
          } : undefined;
          return (
            <Card key={c} code={c} deck={deck} family="french" w={pz.w} x={pzAt(i).x} y={pzAt(i).y - (inTake ? 10 : 0)} z={10 + i}
              selected={picked || isChosen} dim={picking && !inTake} onClick={onClick} label={`${t('pin.pile')}: ${cardName(c, t)}`}
              style={isChosen ? { boxShadow: '0 0 0 2px #000, 0 0 0 5px var(--cyan)' } : undefined}
              from={i === pozzo.length - 1 && v.lastAct?.t === 'discard' ? { dx: 0, dy: v.lastAct.seat === me ? 420 : -60 } : undefined} />
          );
        })}

        <StockPile x={stock.x} y={stock.y} cw={CW} count={v.stockCount} deck={deck} label={t('rummy.stock', { n: v.stockCount })}
          onClick={drawStep && !picking ? () => act({ t: 'draw' }) : undefined} />
        {g.tall ? (
          <div style={{ position: 'absolute', right: g.W - info.x, top: info.y, fontSize: 17, lineHeight: '24px', color: 'var(--grey)', zIndex: 3, whiteSpace: 'nowrap' }}>
            {t('pin.handN', { n: v.handNo })} · {t('pin.target', { n: v.target })}
          </div>
        ) : (
          <div style={{ position: 'absolute', left: info.x, top: info.y, fontSize: 18, color: 'var(--grey)', lineHeight: 1.1, zIndex: 3 }}>
            {t('pin.handN', { n: v.handNo })}<br />{t('pin.target', { n: v.target })}
          </div>
        )}

        <MeldsArea groups={groups} box={meldBox} deck={deck} t={t} target={target} onPick={onMeldPick} labelW={g.labelW} empty={t('rummy.noMelds')} />

        <div style={{ position: 'absolute', left: g.meX, top: meY, zIndex: 8, display: 'flex', flexDirection: g.tall ? 'row' : 'column', gap: g.tall ? 10 : 4, alignItems: g.tall ? 'center' : 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: g.tall ? 18 : 20, color: canClose ? 'var(--yellow)' : '#9CFFB5', maxWidth: g.tall ? undefined : 140 }}>{canClose ? t('pin.canClose') : opened ? t('rummy.opened') : ''}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={210} x1={1000} y={handTop} cw={HCW} rows={handRows} label={(c) => cardName(c, t)} fresh={fresh} />

        {v.phase === 'handEnd' && v.last && <HandEnd v={v} order={order} sideName={sideName} title={endTitle(v, name, sideName, t)} compact={g.tall} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!canClose && myTurn && <span className="muted" style={{ fontSize: 20 }}>{t('pin.needClose')}</span>}
          {btns}
        </div>
      </div>
    </div>
  );
}

function endTitle(v: PinView, name: (s: number) => string, sideName: (ti: number) => string, t: (k: string, x?: Record<string, string | number>) => string) {
  const L = v.last!;
  if (L.pinnacolone !== null) return t('pin.pinnacolone', { side: sideName(L.pinnacolone) });
  if (L.closer === null) return t('pin.stockOut');
  return L.closer === v.me ? t('pin.youClose') : t('pin.closes', { name: name(L.closer) });
}

function HandEnd({ v, order, sideName, title, compact }: { v: PinView; order: number[]; sideName: (ti: number) => string; title: string; compact: boolean }) {
  const { t } = useI18n();
  const L = v.last!;
  const rows: [string, (ti: number) => string | number][] = [
    [t('pin.melded'), (ti) => `+${L.teams[ti].melded}`],
    [t('pin.close'), (ti) => (L.teams[ti].close ? `+${L.teams[ti].close}` : '—')],
    [t('pin.inHand'), (ti) => (L.teams[ti].inHand ? `−${L.teams[ti].inHand}` : '0')],
    ...(L.pinnacolone !== null ? [['Pinnacolone', (ti: number) => (L.teams[ti].pinnacolone ? `+${L.teams[ti].pinnacolone}` : '—')] as [string, (ti: number) => string]] : []),
    [t('pin.hand'), (ti) => L.teams[ti].total],
    [t('pin.total'), (ti) => v.totals[ti]],
  ];
  return (
    <FeltPanel w={560}>
      <h2 className="pix yellow" style={{ fontSize: compact ? 12 : 14, lineHeight: 1.4 }}>{title}</h2>
      <table style={{ borderCollapse: 'collapse', fontSize: compact ? 20 : 24, width: '100%' }}>
        <thead>
          <tr>
            <th />
            {order.map((ti, k) => <th key={ti} style={{ fontWeight: 400, textAlign: 'right', color: k === 0 ? 'var(--cyan)' : 'var(--magenta)' }}>{sideName(ti)}</th>)}
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, f], i) => (
            <tr key={label} style={i >= rows.length - 2 ? { borderTop: i === rows.length - 2 ? '2px solid var(--line)' : undefined } : undefined}>
              <td className={i >= rows.length - 2 ? 'yellow' : 'muted'}>{label}</td>
              {order.map((ti) => <td key={ti} style={{ textAlign: 'right', paddingLeft: 16 }}>{f(ti)}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted" style={{ margin: 0, fontSize: 18 }}>{t('pin.target', { n: v.target })}</p>
    </FeltPanel>
  );
}
