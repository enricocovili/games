import { useEffect, useRef, useState } from 'react';
import { rummyRules } from '@enri-games/engine';
import { raminoRules, type RaminoAction, type RaminoView } from '@enri-games/engine/src/games/rummy/ramino';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { frenchDeck } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import {
  ActBtn, CardTxt, FeltPanel, MeldGroup, MeldTarget, MeldsArea, OppSeat, RummyHand, StockPile, cardName, useSelection, useSort, withCard,
} from './ui';
import './game-strings';

const R = raminoRules;
type Meld = rummyRules.Meld;

/* ------------------------------------------------------------------ geometry
 * Two stages, like Color Match: a wide one for desktops and landscape phones, a tall one for portrait phones
 * (opponents in a grid on top, piles in a row, melds in the middle, hand at the bottom).
 */

interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number;
  /** Centre-top of the k-th of `count` opponents. */
  opp: (k: number, count: number) => { x: number; y: number };
  oppCompact: (count: number) => boolean;
  /** Pile row: top y given the opponent count. */
  pileY: (count: number) => number;
  stockX: number; discX: number; pileW: number;
  info: (count: number) => { x: number; y: number };
  melds: (count: number, pileH: number) => Box;
  labelW: number;
  me: { x: number; y: number };
  hand: { x0: number; x1: number; cw: number; bottom: number };
}

const WIDE: Geo = {
  tall: false, W: 1120, H: 700,
  opp: (k, count) => ({ x: count === 1 ? 560 : 250 + (k * 620) / (count - 1), y: 22 }),
  oppCompact: (count) => count >= 4,
  pileY: () => 300, stockX: 64, discX: 160, pileW: 64,
  info: () => ({ x: 60, y: 254 }),
  melds: () => ({ x: 252, y: 118, w: 830, h: 390 }),
  labelW: 118,
  me: { x: 64, y: 596 },
  hand: { x0: 210, x1: 1000, cw: 64, bottom: 20 },
};

const TALL_ROW = 82;
const tallRows = (count: number) => Math.ceil(count / 3);
const TALL: Geo = {
  tall: true, W: 440, H: 840,
  opp: (k, count) => {
    const cols = Math.min(3, count), row = Math.floor(k / 3), rows = tallRows(count);
    const inRow = row < rows - 1 ? cols : count - cols * (rows - 1);
    const w = 420 / cols;
    return { x: 220 - (w * inRow) / 2 + (k % 3) * w + w / 2, y: 10 + row * TALL_ROW };
  },
  oppCompact: () => false,
  pileY: (count) => 18 + tallRows(count) * TALL_ROW,
  stockX: 22, discX: 100, pileW: 56,
  info: (count) => ({ x: 178, y: 18 + tallRows(count) * TALL_ROW + 22 }),
  melds: (count, pileH) => {
    const y = 18 + tallRows(count) * TALL_ROW + pileH + 42;
    return { x: 8, y, w: 424, h: 840 - 80 - 106 - y };
  },
  labelW: 66,
  me: { x: 26, y: 840 - 80 - 104 },
  hand: { x0: 26, x1: 414, cw: 56, bottom: 20 },
};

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

/* ------------------------------------------------------------------ table */

export function RaminoTable({ m }: { m: MatchCtl<RaminoView, RaminoAction> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
  const g = useTall() ? TALL : WIDE;
  const sort = useSort();
  const [swapMode, setSwapMode] = useState(false);
  const prev = useRef<RaminoView | null>(null);

  const me = v?.me ?? 0;
  const myTurn = !!v && m.myTurn && v.phase === 'play';
  const drawStep = myTurn && v!.step === 'draw';
  const playStep = myTurn && v!.step === 'play';
  const top = v?.discardTop ?? null;
  const hand = v?.hand ?? [];
  const selection = useSelection(hand);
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
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [600, 700, 800, 900, 1000]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const ar = aspect(deck, 'french');
  const PW = g.pileW, PH = Math.round(PW * ar);
  const HCH = Math.round(g.hand.cw * ar);
  const name = (s: number) => (s === me ? t('common.you') : v.names[s]);
  const others = Array.from({ length: v.n - 1 }, (_, k) => (me + 1 + k) % v.n);

  // ---- live analysis of the selection
  const selMeld = sel.length >= 3 ? rummyRules.bestMeld(sel, R) : null;
  const selPts = selMeld ? rummyRules.points40(selMeld) : 0;
  const selOk = sel.length > 0 && sel.every((c) => hand.includes(c));

  const attachTarget = (x: Meld): MeldTarget => {
    if (!playStep || !selOk) return null;
    if (swapMode) return sel.length === 1 && rummyRules.swapWild(x, sel[0], R) ? 'swap' : null;
    return rummyRules.attachTo(x, sel, R) ? 'attach' : null;
  };
  const attachTargets = playStep && selOk && !swapMode ? v.melds.filter((x) => rummyRules.attachTo(x, sel, R)) : [];
  const swapTargets = playStep && sel.length === 1 && selOk ? v.melds.filter((x) => rummyRules.swapWild(x, sel[0], R)) : [];

  const act = (a: RaminoAction) => { m.act(a); selection.clear(); setSwapMode(false); };
  const onMeldPick = (x: Meld) => {
    const tg = attachTarget(x);
    if (tg === 'swap') act({ t: 'swap', meld: x.id, card: sel[0] });
    else if (tg === 'attach') act({ t: 'attach', meld: x.id, cards: sel });
  };

  // ---- melds grouped by owner, in seat order starting from me
  const groups: MeldGroup[] = [me, ...others].map((s) => ({
    key: String(s), label: name(s), active: v.turn === s && v.phase === 'play', melds: v.melds.filter((x) => x.owner === s),
  }));

  // ---- hand
  const shown = rummyRules.sortHand(hand, sort.byRank, R.wild);
  const fresh = prev.current && prev.current.handNo === v.handNo ? hand.filter((c) => !prev.current!.hand.includes(c)) : [];

  // ---- status
  let status: string;
  if (v.phase === 'over' && m.result) {
    const w = m.result.winners;
    status = w.includes(me) ? t('ram.youWon') : t('ram.matchWon', { name: w.map(name).join(', ') });
  } else if (v.phase === 'handEnd' && v.last) {
    status = outLine(v, t);
  } else if (drawStep) {
    status = top ? t('ram.drawOrTake', { c: cardName(top, t) }) : t('ram.drawOnly');
  } else if (playStep) {
    status = hand.length <= 2 ? t('ram.playOut') : t('ram.play');
    if (swapMode) status = t('rummy.hint.swap');
    else if (attachTargets.length > 1) status = t('rummy.hint.attach');
  } else {
    const a = v.lastAct;
    const lastTxt = a ? t(`rummy.${a.seat === me ? 'me' : 'act'}.${a.t}`, { name: name(a.seat), c: a.cards?.[0] ? cardName(a.cards[0], t) : '' }) : '';
    status = [lastTxt, t('common.waiting', { name: name(m.toAct[0] ?? v.turn) })].filter(Boolean).join(' · ');
  }

  // ---- result
  const res = m.result;
  let outcome: 'win' | 'loss' = 'loss';
  let detail = '';
  if (res) {
    outcome = res.winners.includes(me) ? 'win' : 'loss';
    const list = v.totals.map((p, s) => `${name(s)} ${p}${v.out[s] ? ' ✕' : ''}`).join(' · ');
    detail = outcome === 'win' ? t('ram.winDetail', { list }) : t('ram.lossDetail', { list });
  }

  // ---- buttons
  const btns: JSX.Element[] = [];
  if (drawStep) {
    btns.push(<ActBtn key="draw" fill onClick={() => act({ t: 'draw' })}>{t('rummy.draw')}</ActBtn>);
    if (top) btns.push(<ActBtn key="take" color="var(--cyan)" onClick={() => act({ t: 'take' })}>{withCard(t, 'rummy.take', top)}</ActBtn>);
  }
  if (playStep) {
    btns.push(
      <ActBtn key="meld" fill disabled={!selMeld || !selOk} onClick={() => act({ t: 'meld', cards: sel })}>
        {selMeld ? t('rummy.meldPts', { p: selPts }) : sel.length >= 3 ? t('rummy.invalid') : t('rummy.meld')}
      </ActBtn>,
    );
    if (attachTargets.length && !selMeld) {
      btns.push(
        <ActBtn key="lay" color="var(--yellow)" disabled={attachTargets.length !== 1} onClick={() => act({ t: 'attach', meld: attachTargets[0].id, cards: sel })}
          title={attachTargets.length > 1 ? t('rummy.hint.attach') : undefined}>
          {t('ram.layoff')}
        </ActBtn>,
      );
    }
    if (swapTargets.length) {
      btns.push(
        <ActBtn key="swap" color="var(--cyan)" onClick={() => (swapTargets.length === 1 ? act({ t: 'swap', meld: swapTargets[0].id, card: sel[0] }) : setSwapMode(!swapMode))}>
          {t('rummy.swap')}
        </ActBtn>,
      );
    }
    const c = sel[0];
    const bad = sel.length !== 1 || !selOk || (c === v.took && hand.length > 1);
    btns.push(
      <ActBtn key="disc" color="var(--magenta)" disabled={bad} onClick={() => act({ t: 'discard', card: c })} title={c === v.took ? t('ram.tookNote', { c: cardName(c, t) }) : undefined}>
        {t('rummy.discardBtn')}{sel.length === 1 && selOk ? <> <CardTxt c={c} t={t} /></> : ''}
      </ActBtn>,
    );
    if (sel.length) btns.push(<ActBtn key="clr" onClick={() => { selection.clear(); setSwapMode(false); sfx('back'); }}>{t('rummy.clear')}</ActBtn>);
  }
  btns.push(<ActBtn key="sort" color="var(--grey)" onClick={() => { sort.toggle(); sfx('move'); }}>{sort.byRank ? t('rummy.sortRank') : t('rummy.sortSuit')}</ActBtn>);

  // ---- positions
  const oc = others.length;
  const pileY = g.pileY(oc);
  const info = g.info(oc);
  const meldBox = g.melds(oc, PH);
  const tagFont = g.tall ? 17 : 20;

  return (
    <div className={g.tall ? 'table--rect table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={g.W} h={g.H} label={t('ram.title')}>
        {others.map((s, k) => {
          const p = g.opp(k, oc);
          return (
            <OppSeat key={s} x={p.x} y={p.y} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck} compact={g.oppCompact(oc)}
              sub={v.out[s] ? <span style={{ color: 'var(--red)' }}>{t('ram.eliminated')}</span> : <>{v.handCounts[s]} · {v.totals[s]}</>} />
          );
        })}

        <StockPile x={g.stockX} y={pileY} cw={PW} count={v.stockCount} deck={deck} label={t('rummy.stock', { n: v.stockCount })}
          onClick={drawStep ? () => act({ t: 'draw' }) : undefined} />
        {v.discardCount > 1 && <div className="card" style={{ left: g.discX + 4, top: pileY + 4, width: PW, height: PH, zIndex: 2, background: '#E6E6E6' }} />}
        {top ? (
          <Card key={`d${top}`} code={top} deck={deck} family="french" w={PW} x={g.discX} y={pileY} z={4}
            label={`${t('rummy.discard')}: ${cardName(top, t)}`} from={v.lastAct?.t === 'discard' ? { dx: 0, dy: v.lastAct.seat === me ? 220 : -200 } : undefined}
            onClick={drawStep ? () => act({ t: 'take' }) : undefined} />
        ) : (
          <div className="slot" style={{ position: 'absolute', left: g.discX, top: pileY, width: PW, height: PH }} />
        )}
        <span className="tag" style={{ position: 'absolute', left: g.discX + PW / 2, top: pileY + PH + 8, transform: 'translateX(-50%)', color: '#9CFFB5', background: 'transparent', fontSize: tagFont }}>{t('rummy.discard')}</span>
        <span className="tag" style={{ position: 'absolute', left: info.x, top: info.y, fontSize: g.tall ? 16 : 18, color: 'var(--grey)', background: 'transparent' }}>
          {t('ram.handN', { n: v.handNo })} · {t('ram.limit', { n: v.limit })}
        </span>

        <MeldsArea groups={groups} box={meldBox} deck={deck} t={t} target={attachTarget} onPick={onMeldPick} labelW={g.labelW} empty={t('rummy.noMelds')} />

        <div style={{ position: 'absolute', left: g.me.x, top: g.me.y, zIndex: 8, display: 'flex', flexDirection: g.tall ? 'row' : 'column', gap: g.tall ? 10 : 4, alignItems: g.tall ? 'center' : 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: tagFont, color: '#9CFFB5' }}>{t('ram.points', { n: v.totals[me] })}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={g.hand.x0} x1={g.hand.x1} y={g.H - HCH - g.hand.bottom} cw={g.hand.cw} label={(c) => cardName(c, t)} fresh={fresh} />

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

type T = (k: string, v?: Record<string, string | number>) => string;

function outLine(v: RaminoView, t: T): string {
  const L = v.last!;
  if (L.winner === null) return t('ram.noOut');
  return L.winner === v.me ? t('ram.youOut') : t('ram.out', { name: v.names[L.winner] });
}

function HandEnd({ v, name, compact }: { v: RaminoView; name: (s: number) => string; compact: boolean }) {
  const { t } = useI18n();
  const L = v.last!;
  const font = compact ? 17 : 22;
  return (
    <FeltPanel w={620}>
      <h2 className="pix yellow" style={{ fontSize: compact ? 12 : 14 }}>{outLine(v, t)}</h2>
      {L.rummy && <p className="pix" style={{ fontSize: compact ? 9 : 11, color: 'var(--magenta)', margin: 0 }}>{t('ram.rummy')}</p>}
      <table style={{ borderCollapse: 'collapse', fontSize: font, width: '100%' }}>
        <thead>
          <tr className="muted" style={{ textAlign: 'left' }}>
            <th style={{ fontWeight: 400 }} />
            <th style={{ fontWeight: 400, textAlign: 'right' }}>{t('ram.pen')}</th>
            <th style={{ fontWeight: 400, textAlign: 'right' }}>{t('ram.total')}</th>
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
                <td style={{ textAlign: 'right', paddingLeft: 12, color: 'var(--red)' }}>{L.eliminated.includes(s) ? t('ram.elim') : ''}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </FeltPanel>
  );
}
