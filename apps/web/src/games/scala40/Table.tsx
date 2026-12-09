import { useEffect, useMemo, useRef, useState } from 'react';
import { rummyRules, scala40Rules, type Scala40View, type Scala40Action } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { frenchDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import {
  ActBtn, CardTxt, FeltPanel, MeldGroup, MeldTarget, MeldsArea, OppSeat, RummyHand, StockPile, cardName, useSelection, useSort, withCard,
  pickHandRows, stadiumHandLayouts,
} from '../rummy/ui';
import { useTallStage } from '../../ui/tableScale';
import './strings';

const R = scala40Rules.rules40;
type Meld = rummyRules.Meld;

/* ------------------------------------------------------------------ geometry
 * Two stages: the wide one for desktops and landscape phones, a tall stadium for portrait phones (the arcade
 * mobile design): opponents across the top end, piles below them, melds in the middle, hand in rows at the bottom.
 */

interface Pt { x: number; y: number }
interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number;
  /** Centre-top of the k-th of `count` opponents. */
  opp: (k: number, count: number) => Pt;
  oppCompact: (count: number) => boolean;
  /** Pile row: top y given the opponent count. */
  pileY: (count: number) => number;
  stockX: number; discX: number; CW: number;
  info: (pileY: number) => Pt;
  /** Melds box; `bottom` is where the space above the player's own row ends. */
  melds: (pileY: number, ch: number, bottom: number) => Box;
  labelW: number;
  /** Top of the player's own row (tag + score) given the top of the hand. */
  meY: (handTop: number) => number;
  meX: number;
}

const WIDE: Geo = {
  tall: false, W: 1120, H: 700,
  opp: (k, count) => ({ x: count === 1 ? 560 : 250 + (k * 620) / (count - 1), y: 22 }),
  oppCompact: (count) => count >= 4,
  pileY: () => 300, stockX: 64, discX: 160, CW: 64,
  info: (y) => ({ x: 60, y: y - 46 }),
  melds: () => ({ x: 252, y: 118, w: 830, h: 390 }),
  labelW: 118,
  meY: () => 596, meX: 64,
};

/** Tall stage: opponents by count, in rows that keep clear of the rounded top end. */
const TALL_OPP: Record<number, Pt[]> = {
  1: [{ x: 220, y: 20 }],
  2: [{ x: 125, y: 40 }, { x: 315, y: 40 }],
  3: [{ x: 100, y: 68 }, { x: 220, y: 22 }, { x: 340, y: 68 }],
  4: [{ x: 85, y: 122 }, { x: 165, y: 24 }, { x: 275, y: 24 }, { x: 355, y: 122 }],
  5: [{ x: 85, y: 122 }, { x: 165, y: 24 }, { x: 220, y: 122 }, { x: 275, y: 24 }, { x: 355, y: 122 }],
};
const TALL_PILE_Y: Record<number, number> = { 1: 106, 2: 152, 3: 178, 4: 236, 5: 236 };
const TALL: Geo = {
  tall: true, W: 440, H: 820,
  opp: (k, count) => (TALL_OPP[count] ?? TALL_OPP[5])[k],
  oppCompact: (count) => count >= 2,
  pileY: (count) => TALL_PILE_Y[count] ?? 236,
  stockX: 104, discX: 184, CW: 56,
  info: (y) => ({ x: 264, y: y + 18 }),
  melds: (y, ch, bottom) => { const top = y + ch + 44; return { x: 14, y: top, w: 412, h: bottom - top }; },
  labelW: 84,
  meY: (handTop) => handTop - 44, meX: 24,
};
const HAND_CW = { wide: 64, tall: 56 };

export function Scala40Table({ m }: { m: MatchCtl<Scala40View, Scala40Action> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW } = g;
  const sort = useSort();
  const [staged, setStaged] = useState<string[][]>([]);
  const [swapMode, setSwapMode] = useState(false);
  const prev = useRef<Scala40View | null>(null);

  const me = v?.me ?? 0;
  const myTurn = !!v && m.myTurn && v.phase === 'play';
  const drawStep = myTurn && v!.step === 'draw';
  const playStep = myTurn && v!.step === 'play';
  const opened = !!v && v.opened[me];
  const top = v?.discardTop ?? null;
  const stagedFlat = staged.flat();
  const canPickTop = drawStep && !opened && !!top;
  const hand = v?.hand ?? [];
  const allowed = useMemo(() => [...hand, ...(canPickTop && top ? [top] : [])].filter((c) => !stagedFlat.includes(c)), [hand, canPickTop, top, stagedFlat.join()]);
  const selection = useSelection(allowed);
  const sel = selection.selected;

  // sounds + reset transient UI on state changes
  useEffect(() => {
    const p = prev.current;
    if (v && p) {
      const a = v.lastAct, pa = p.lastAct;
      if (a && JSON.stringify(a) !== JSON.stringify(pa)) {
        if (a.t === 'draw' || a.t === 'take') sfx('deal', [0]);
        else if (a.t === 'discard') sfx('play');
        else sfx('select');
      }
      if (v.phase === 'handEnd' && p.phase !== 'handEnd') sfx('coin');
      if (v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', [600, 700, 800, 900, 1000]); }
      if (v.step !== p.step || v.turn !== p.turn || v.handNo !== p.handNo) setSwapMode(false);
      if (v.turn !== p.turn || v.handNo !== p.handNo || v.opened[v.me] !== p.opened[p.me]) setStaged([]);
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [600, 700, 800, 900, 1000]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const ar = aspect(deck, 'french');
  const CH = Math.round(CW * ar);
  const HCW = g.tall ? HAND_CW.tall : HAND_CW.wide, HCH = Math.round(HCW * ar);
  const name = (s: number) => (s === me ? t('common.you') : v.names[s]);
  const others = Array.from({ length: v.n - 1 }, (_, k) => (me + 1 + k) % v.n);

  // ---- live analysis of the selection
  const selMeld = sel.length >= 3 ? rummyRules.bestMeld(sel, R) : null;
  const selPts = selMeld ? rummyRules.points40(selMeld) : 0;
  const selFromHand = sel.every((c) => hand.includes(c));
  const stagedShapes = staged.map((cs) => rummyRules.bestMeld(cs, R)!).filter(Boolean);
  const stagedTotal = stagedShapes.reduce((a, s) => a + rummyRules.points40(s), 0);
  const stagedHasTop = !!top && stagedFlat.includes(top);
  const leftAfterOpen = hand.length + (stagedHasTop ? 1 : 0) - stagedFlat.length;

  const attachTarget = (x: Meld): MeldTarget => {
    if (!playStep || !opened || !sel.length || !selFromHand) return null;
    if (swapMode) return sel.length === 1 && rummyRules.swapWild(x, sel[0], R) ? 'swap' : null;
    if (hand.length - sel.length < 1) return null;
    return rummyRules.attachTo(x, sel, R) ? 'attach' : null;
  };
  const swapTargets = playStep && opened && sel.length === 1 && selFromHand ? v.melds.filter((x) => rummyRules.swapWild(x, sel[0], R)) : [];

  const act = (a: Scala40Action) => { m.act(a); selection.clear(); setSwapMode(false); };
  const onMeldPick = (x: Meld) => {
    const tg = attachTarget(x);
    if (tg === 'swap') act({ t: 'swap', meld: x.id, card: sel[0] });
    else if (tg === 'attach') act({ t: 'attach', meld: x.id, cards: sel });
  };

  // ---- groups of melds by owner, in seat order starting from me
  const groups: MeldGroup[] = [me, ...others].map((s) => ({
    key: String(s), label: name(s), active: v.turn === s && v.phase === 'play', melds: v.melds.filter((x) => x.owner === s),
  }));

  // ---- hand
  const shown = rummyRules.sortHand(hand.filter((c) => !stagedFlat.includes(c)), sort.byRank, R.wild);
  const fresh = prev.current && prev.current.handNo === v.handNo ? hand.filter((c) => !prev.current!.hand.includes(c)) : [];

  // ---- status
  let status: string;
  if (v.phase === 'over' && m.result) {
    const w = m.result.winners;
    status = w.includes(me) ? t('s40.youWon') : t('s40.matchWon', { name: w.map(name).join(', ') });
  } else if (v.phase === 'handEnd' && v.last) {
    status = v.last.winner === null ? t('s40.noOut') : v.last.winner === me ? t('s40.youOut') : t('s40.out', { name: v.names[v.last.winner] });
  } else if (drawStep) {
    status = opened ? (top ? t('s40.drawOrTake', { c: cardName(top, t) }) : t('s40.drawOnly'))
      : top ? t('s40.drawOrOpen', { c: cardName(top, t), n: v.openMin }) : t('s40.drawOnly');
  } else if (playStep) {
    status = opened ? t('s40.play') : t('s40.playClosed', { n: v.openMin });
    if (swapMode) status = t('rummy.hint.swap');
    else if (opened && sel.length && v.melds.some((x) => attachTarget(x))) status = t('rummy.hint.attach');
  } else {
    const a = v.lastAct;
    const who = a ? name(a.seat) : '';
    const lastTxt = a ? t(`rummy.${a.seat === me ? 'me' : 'act'}.${a.t === 'takeOpen' ? 'open' : a.t}`, { name: who, c: a.cards?.[0] ? cardName(a.cards[0], t) : '' }) : '';
    status = [lastTxt, t('common.waiting', { name: name(m.toAct[0] ?? v.turn) })].filter(Boolean).join(' · ');
  }

  // ---- result
  const res = m.result;
  let outcome: 'win' | 'loss' | 'draw' = 'loss';
  let detail = '';
  if (res) {
    outcome = res.winners.includes(me) ? 'win' : 'loss';
    const list = v.totals.map((p, s) => `${name(s)} ${p}${v.out[s] ? ' ✕' : ''}`).join(' · ');
    detail = outcome === 'win' ? t('s40.winDetail', { list }) : t('s40.lossDetail', { list });
  }

  // ---- buttons
  const btns: JSX.Element[] = [];
  if (drawStep) {
    btns.push(<ActBtn key="draw" fill onClick={() => act({ t: 'draw' })}>{t('rummy.draw')}</ActBtn>);
    if (top && opened) btns.push(<ActBtn key="take" color="var(--cyan)" onClick={() => act({ t: 'take' })}>{withCard(t, 'rummy.take', top)}</ActBtn>);
  }
  if ((drawStep && canPickTop) || (playStep && !opened)) {
    btns.push(
      <ActBtn key="stage" color="var(--cyan)" disabled={!selMeld} onClick={() => { setStaged([...staged, sel]); selection.clear(); sfx('move'); }}>
        {selMeld ? `${t('s40.addMeld')} · ${selPts}` : sel.length >= 3 ? t('rummy.invalid') : t('s40.addMeld')}
      </ActBtn>,
    );
    if (drawStep) {
      btns.push(
        <ActBtn key="topen" fill disabled={!stagedHasTop || stagedTotal < v.openMin || leftAfterOpen < 1} onClick={() => act({ t: 'takeOpen', melds: staged })}>
          {withCard(t, 's40.takeOpen', top!, { p: stagedTotal, n: v.openMin })}
        </ActBtn>,
      );
    } else {
      btns.push(
        <ActBtn key="open" fill disabled={!staged.length || stagedTotal < v.openMin || leftAfterOpen < 1 || stagedHasTop} onClick={() => act({ t: 'open', melds: staged })}>
          {t('s40.open', { p: stagedTotal, n: v.openMin })}
        </ActBtn>,
      );
    }
    if (staged.length) btns.push(<ActBtn key="clr" onClick={() => { setStaged([]); sfx('back'); }}>{t('rummy.clear')}</ActBtn>);
  }
  if (playStep && opened) {
    btns.push(
      <ActBtn key="meld" fill disabled={!selMeld || !selFromHand || hand.length - sel.length < 1} onClick={() => act({ t: 'meld', cards: sel })}>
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
  }
  if (playStep) {
    const c = sel[0];
    const bad = sel.length !== 1 || !selFromHand || (c === v.took && hand.length > 1);
    btns.push(
      <ActBtn key="disc" color="var(--magenta)" disabled={bad} onClick={() => act({ t: 'discard', card: c })} title={c === v.took ? t('s40.tookNote', { c: cardName(c, t) }) : undefined}>
        {t('rummy.discardBtn')}{sel.length === 1 && selFromHand ? <> <CardTxt c={c} t={t} /></> : ''}
      </ActBtn>,
    );
  }
  btns.push(<ActBtn key="sort" color="var(--grey)" onClick={() => { sort.toggle(); sfx('move'); }}>{sort.byRank ? t('rummy.sortRank') : t('rummy.sortSuit')}</ActBtn>);

  // ---- positions
  const oc = others.length;
  const { stockX, discX } = g;
  const pileY = g.pileY(oc);
  const info = g.info(pileY);
  const topSel = !!top && sel.includes(top);
  const handRows = g.tall ? pickHandRows(shown.length, HCW, stadiumHandLayouts(W, H, HCH), 30) : undefined;
  const handTop = handRows ? handRows[0].y : H - HCH - 20;
  const meY = g.meY(handTop);
  const stagedY = g.tall ? meY - 50 : 512;
  const meldBox = g.melds(pileY, CH, (staged.length ? stagedY : meY) - 8);
  const tagFont = g.tall ? 18 : 20;
  /** Tall stage with three or more opponents: the seats are narrow, so "opened" becomes a yellow tick. */
  const shortSub = g.tall && oc >= 3;

  return (
    <div className={g.tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Scala 40">
        {others.map((s, k) => {
          const p = g.opp(k, oc);
          return (
            <OppSeat key={s} x={p.x} y={p.y} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck} compact={g.oppCompact(oc)}
              sub={v.out[s] ? <span style={{ color: 'var(--red)' }}>{t('s40.eliminated')}</span>
                : shortSub ? <>{v.opened[s] ? <span className="yellow">✓ </span> : null}{v.handCounts[s]} · {v.totals[s]}</>
                : <>{v.handCounts[s]} · {v.opened[s] ? <span className="yellow">{t('rummy.opened')}</span> : null}{v.opened[s] ? ' · ' : ''}{v.totals[s]}</>} />
          );
        })}

        <StockPile x={stockX} y={pileY} cw={CW} count={v.stockCount} deck={deck} label={t('rummy.stock', { n: v.stockCount })}
          onClick={drawStep ? () => act({ t: 'draw' }) : undefined} />
        {v.discardCount > 1 && <div className="card" style={{ left: discX + 4, top: pileY + 4, width: CW, height: CH, zIndex: 2, background: '#E6E6E6' }} />}
        {top ? (
          <Card key={`d${top}`} code={top} deck={deck} family="french" w={CW} x={discX} y={pileY - (topSel ? 14 : 0)} z={4} selected={topSel}
            label={`${t('rummy.discard')}: ${cardName(top, t)}`} from={v.lastAct?.t === 'discard' ? { dx: 0, dy: v.lastAct.seat === me ? 220 : -200 } : undefined}
            onClick={canPickTop ? () => selection.toggle(top) : drawStep && opened ? () => act({ t: 'take' }) : undefined} />
        ) : (
          <div className="slot" style={{ position: 'absolute', left: discX, top: pileY, width: CW, height: CH }} />
        )}
        <span className="tag" style={{ position: 'absolute', left: discX + CW / 2, top: pileY + CH + 8, transform: 'translateX(-50%)', color: '#9CFFB5', background: 'transparent', fontSize: 20 }}>{t('rummy.discard')}</span>
        <span className="tag" style={{ position: 'absolute', left: info.x, top: info.y, fontSize: g.tall ? 17 : 18, lineHeight: g.tall ? 1.15 : undefined, color: 'var(--grey)', background: 'transparent' }}>
          {t('s40.handN', { n: v.handNo })}{g.tall ? <br /> : ' · '}{t('s40.limit', { n: v.limit })}
        </span>

        <MeldsArea groups={groups} box={meldBox} deck={deck} t={t} target={attachTarget} onPick={onMeldPick} labelW={g.labelW} empty={t('rummy.noMelds')} />

        {staged.length > 0 && (
          <div style={{ position: 'absolute', right: g.tall ? 16 : 70, top: stagedY, zIndex: 25, display: 'flex', gap: 12, alignItems: 'flex-end', background: 'rgba(0,0,0,0.55)', padding: '6px 10px', boxShadow: '0 0 0 2px var(--cyan)' }}>
            <span className="pix" style={{ fontSize: 10, color: 'var(--cyan)', alignSelf: 'center' }}>{t('s40.opening')} {stagedTotal}/{v.openMin}</span>
            {staged.map((cs, i) => (
              <button key={i} type="button" onClick={() => { setStaged(staged.filter((_, j) => j !== i)); sfx('back'); }} aria-label={`${t('rummy.clear')}: ${cs.map((c) => cardName(c, t)).join(' ')}`}
                style={{ position: 'relative', width: 30 + (cs.length - 1) * 12, height: Math.round(30 * ar), background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }}>
                {rummyRules.bestMeld(cs, R)!.cards.map((c, j) => <Card key={c} code={c} deck={deck} family="french" w={30} x={j * 12} y={0} z={j} />)}
              </button>
            ))}
          </div>
        )}

        <div style={{ position: 'absolute', left: g.meX, top: meY, zIndex: 8, display: 'flex', flexDirection: g.tall ? 'row' : 'column', gap: g.tall ? 10 : 4, alignItems: g.tall ? 'center' : 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: tagFont, color: '#9CFFB5' }}>{opened ? <span className="yellow">{t('rummy.opened')}</span> : t('s40.notOpened')} · {v.totals[me]}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={210} x1={1000} y={handTop} cw={HCW} rows={handRows} label={(c) => cardName(c, t)} fresh={fresh} />

        {v.phase === 'handEnd' && v.last && <HandEnd v={v} name={name} compact={g.tall} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {sel.length > 0 && <span className="muted" style={{ fontSize: 22 }}>{t('rummy.selected', { n: sel.length })}</span>}
          {btns}
        </div>
      </div>
    </div>
  );
}

function HandEnd({ v, name, compact }: { v: Scala40View; name: (s: number) => string; compact: boolean }) {
  const { t } = useI18n();
  const L = v.last!;
  const font = compact ? 17 : 22;
  return (
    <FeltPanel w={620}>
      <h2 className="pix yellow" style={{ fontSize: compact ? 12 : 14, lineHeight: compact ? 1.4 : undefined }}>
        {L.winner === null ? t('s40.noOut') : L.winner === v.me ? t('s40.youOut') : t('s40.out', { name: v.names[L.winner] })}
      </h2>
      <table style={{ borderCollapse: 'collapse', fontSize: font, width: '100%' }}>
        <thead>
          <tr className="muted" style={{ textAlign: 'left' }}>
            <th style={{ fontWeight: 400 }} />
            <th style={{ fontWeight: 400, textAlign: 'right' }}>{t('s40.pen')}</th>
            <th style={{ fontWeight: 400, textAlign: 'right' }}>{t('s40.total')}</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {v.names.map((_, s) => {
            const wasOut = v.out[s] && !L.eliminated.includes(s);
            if (wasOut) return null;
            return (
              <tr key={s}>
                <td style={{ paddingRight: 12 }}>
                  {name(s)}
                  {L.hands && L.hands[s].length > 0 && s !== L.winner && (
                    <span className="muted" style={{ fontSize: font - 4, marginLeft: 8 }}>{L.hands[s].map((c) => cardName(c, t)).join(' ')}</span>
                  )}
                </td>
                <td style={{ textAlign: 'right' }} className={L.penalties[s] ? '' : 'yellow'}>+{L.penalties[s]}</td>
                <td style={{ textAlign: 'right', paddingLeft: 12 }}>{v.totals[s]}</td>
                <td style={{ textAlign: 'right', paddingLeft: 12, color: 'var(--red)' }}>{L.eliminated.includes(s) ? t('s40.elim') : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </FeltPanel>
  );
}
