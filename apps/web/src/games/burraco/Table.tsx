import { CSSProperties, useEffect, useMemo, useRef } from 'react';
import { rummyRules } from '@enri-games/engine';
import {
  attachBur, isBurraco, isPulito, meldOf, meldPoints, burracoBonus, rulesBur, teamOf,
  type BurAction, type BurView,
} from '@enri-games/engine/src/games/burraco';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { frenchDeck, type DeckInfo } from '../../cards/decks';
import { Card, aspect } from '../../ui/Card';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import {
  ActBtn, CardTxt, FeltPanel, OppSeat, RummyHand, StockPile, cardName, pickHandRows, repName, stadiumHandLayouts, useSelection, useSort,
} from '../rummy/ui';
import { useTallStage } from '../../ui/tableScale';
import './strings';

type Meld = rummyRules.Meld;
type T = (k: string, v?: Record<string, string | number>) => string;

/* ------------------------------------------------------------------ geometry
 * Two stages: the wide one for desktops and landscape phones, a tall stadium for portrait phones (the arcade
 * mobile design): opponents across the top end (partner on top with four), stock and the spread discard pile below
 * them, melds in the middle, my row with the pozzetti, hand in rows at the bottom.
 */

interface Pt { x: number; y: number }
interface Box { x: number; y: number; w: number; h: number }
interface Geo {
  tall: boolean; W: number; H: number; CW: number;
  opp: (k: number, count: number) => Pt;
  oppCompact: (count: number) => boolean;
  /** Pile block top, given the opponent count. */
  pileY: (count: number) => number;
  stock: (pileY: number) => Pt;
  info: (pileY: number) => Pt;
  /** The spread discard pile: first card at x0, cards w wide, wrapping into up to `rows` rows `rowStep` apart. */
  pz: (pileY: number) => { x0: number; x1: number; y: number; w: number; rows: number; rowStep: number; minStep: number };
  pzLabel: (pileY: number) => Pt;
  melds: (pileY: number, bottom: number) => Box;
  labelW: number;
  meY: (handTop: number) => number;
  meX: number;
}

const WIDE: Geo = {
  tall: false, W: 1120, H: 700, CW: 64,
  opp: (k, count) => ({ x: count === 1 ? 560 : count === 2 ? [340, 780][k] : [270, 560, 850][k], y: 20 }),
  oppCompact: () => false,
  pileY: () => 116,
  stock: () => ({ x: 64, y: 290 }),
  info: () => ({ x: 52, y: 226 }),
  pz: (y) => ({ x0: 186, x1: 1050, y, w: 44, rows: 1, rowStep: 0, minStep: 0 }),
  pzLabel: (y) => ({ x: 186 - 112, y: y + 18 }),
  melds: () => ({ x: 186, y: 196, w: 900, h: 330 }),
  labelW: 124,
  meY: () => 600, meX: 64,
};

/** Tall stage: two players, the opponent on top; three, side by side; four, partner on top and opponents either side. */
const TALL_OPP: Record<number, Pt[]> = {
  1: [{ x: 220, y: 20 }],
  2: [{ x: 125, y: 40 }, { x: 315, y: 40 }],
  3: [{ x: 78, y: 112 }, { x: 220, y: 18 }, { x: 362, y: 112 }],
};
const TALL_PILE_Y: Record<number, number> = { 1: 116, 2: 156, 3: 218 };
const TALL: Geo = {
  tall: true, W: 440, H: 820, CW: 56,
  opp: (k, count) => (TALL_OPP[count] ?? TALL_OPP[3])[k],
  oppCompact: (count) => count > 1,
  pileY: (count) => TALL_PILE_Y[count] ?? 218,
  stock: (y) => ({ x: 26, y: y + 12 }),
  info: (y) => ({ x: 410, y }),
  pz: (y) => ({ x0: 104, x1: 412, y: y + 28, w: 44, rows: 2, rowStep: 30, minStep: 20 }),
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

export function BurracoTable({ m }: { m: MatchCtl<BurView, BurAction> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW } = g;
  const sort = useSort();
  const prev = useRef<BurView | null>(null);

  const me = v?.me ?? 0;
  const n = v?.n ?? 2;
  const myTeam = teamOf(n, me);
  const myTurn = !!v && m.myTurn && v.phase === 'play';
  const drawStep = myTurn && v!.step === 'draw';
  const playStep = myTurn && v!.step === 'play';
  const hand = v?.hand ?? [];
  const allowed = useMemo(() => hand.slice(), [hand.join()]);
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
        if (a.poz) sfx('coin');
      }
      if (v.phase === 'handEnd' && p.phase !== 'handEnd') sfx('coin');
      if (v.handNo !== p.handNo) { sfx('shuffle'); sfx('deal', [600, 700, 800, 900, 1000]); }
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
  const pozTaken = v.pozTaken[myTeam];
  const hasBur = v.hasBurraco[myTeam];
  const canClose = v.canClose[myTeam];
  const sideName = (ti: number) => (n === 4 ? (ti === myTeam ? t('bur.us') : t('bur.them')) : name(teams[ti][0]));
  const mayAttach = (x: Meld) => teamOf(n, x.owner) === myTeam;
  const pile = v.discard;

  // ---- what may stay in hand after melding (mirrors the engine)
  const restOk = (rest: string[], burNow: boolean): string | null => {
    if (rest.length === 0) return pozTaken ? t('bur.keep1') : null;
    if (rest.length === 1) {
      if (pozTaken && !burNow) return t('bur.keep2');
      if (rest[0] === v.noDiscard) return t('bur.noTaken');
    }
    return null;
  };
  const rest = hand.filter((c) => !sel.includes(c));
  const selMeld = sel.length >= 3 ? meldOf(sel) : null;
  const meldBlock = selMeld ? restOk(rest, hasBur || isBurraco(selMeld)) : null;

  const target = (x: Meld): 'attach' | null => {
    if (!playStep || !sel.length || !mayAttach(x)) return null;
    const nm = attachBur(x, sel);
    if (!nm || restOk(rest, hasBur || isBurraco(nm))) return null;
    return 'attach';
  };

  const act = (a: BurAction) => { m.act(a); selection.clear(); };
  const onMeldPick = (x: Meld) => { if (target(x)) act({ t: 'attach', meld: x.id, cards: sel }); };

  // ---- melds by side, mine first
  const order = [myTeam, ...teams.map((_, i) => i).filter((i) => i !== myTeam)];
  const groups: BurGroup[] = order.map((ti) => ({
    key: String(ti), label: `${sideName(ti)} ${v.totals[ti]}`, color: ti === myTeam ? 'var(--cyan)' : 'var(--magenta)',
    active: teams[ti].includes(v.turn) && v.phase === 'play',
    sub: v.canClose[ti] ? t('bur.canClose') : v.pozTaken[ti] ? t('bur.pozTaken') : '',
    melds: v.melds.filter((x) => teamOf(n, x.owner) === ti),
  }));

  const shown = rummyRules.sortHand(hand, sort.byRank, rulesBur.wild);
  const fresh = prev.current && prev.current.handNo === v.handNo ? hand.filter((c) => !prev.current!.hand.includes(c)) : [];

  // ---- discard legality
  const discardBlock = (() => {
    if (sel.length !== 1) return '';
    if (hand.length === 1) return pozTaken && !canClose ? (hasBur ? t('bur.needPoz') : t('bur.needBur')) : null;
    if (sel[0] === v.noDiscard) return t('bur.noTaken');
    return null;
  })();

  // ---- status
  let status: string;
  if (v.phase === 'over') status = t('bur.matchWon', { side: sideName(order[0]), x: v.totals[order[0]], other: sideName(order[1]), y: v.totals[order[1]] });
  else if (v.phase === 'handEnd' && v.last) status = endTitle(v, name, t);
  else if (drawStep) status = t('bur.draw');
  else if (playStep) status = sel.length && v.melds.some((x) => target(x)) ? t('rummy.hint.attach') : t('bur.play');
  else {
    const a = v.lastAct;
    const who = a ? (a.seat === me ? 'me' : 'act') : '';
    const parts: string[] = [];
    if (a) {
      parts.push(t(`bur.${who}.${a.t}`, { name: name(a.seat), c: a.cards?.[0] ? cardName(a.cards[0], t) : '', n: a.n ?? 0 }));
      if (a.poz) parts.push(t(`bur.${who}.poz`, { name: name(a.seat) }));
    }
    parts.push(t('common.waiting', { name: name(m.toAct[0] ?? v.turn) }));
    status = parts.join(' · ');
  }

  // ---- result
  const res = m.result;
  let outcome: 'win' | 'loss' = 'loss';
  let detail = '';
  if (res) {
    outcome = res.winners.includes(me) ? 'win' : 'loss';
    const o = order[1];
    detail = t('bur.detail', { a: sideName(myTeam), x: v.totals[myTeam], b: sideName(o), y: v.totals[o] });
  }

  // ---- buttons
  const btns: JSX.Element[] = [];
  if (drawStep) {
    btns.push(<ActBtn key="draw" fill onClick={() => act({ t: 'draw' })}>{t('rummy.draw')}</ActBtn>);
    if (pile.length) btns.push(<ActBtn key="pick" color="var(--cyan)" onClick={() => act({ t: 'pick' })}>{t('bur.take', { n: pile.length })}</ActBtn>);
  }
  if (playStep) {
    const pts = selMeld ? meldPoints(selMeld) + burracoBonus(selMeld) : 0;
    btns.push(
      <ActBtn key="meld" fill disabled={!selMeld || !!meldBlock} title={meldBlock ?? undefined} onClick={() => act({ t: 'meld', cards: sel })}>
        {selMeld ? t('rummy.meldPts', { p: pts }) : sel.length >= 3 ? t('rummy.invalid') : t('rummy.meld')}
      </ActBtn>,
    );
    btns.push(
      <ActBtn key="disc" color="var(--magenta)" disabled={discardBlock !== null} title={discardBlock || undefined} onClick={() => act({ t: 'discard', card: sel[0] })}>
        {t('rummy.discardBtn')}{sel.length === 1 ? <> <CardTxt c={sel[0]} t={t} /></> : ''}
      </ActBtn>,
    );
  }
  btns.push(<ActBtn key="sort" color="var(--grey)" onClick={() => { sort.toggle(); sfx('move'); }}>{sort.byRank ? t('rummy.sortRank') : t('rummy.sortSuit')}</ActBtn>);

  // ---- hint under the buttons
  const hint = !myTurn || v.phase !== 'play' ? '' : meldBlock && selMeld ? meldBlock : discardBlock ? discardBlock
    : !pozTaken ? t('bur.pozYours') : !hasBur ? t('bur.needBur') : '';

  // ---- positions
  const oc = others.length;
  const pileY = g.pileY(oc);
  const pz = g.pz(pileY);
  const pzAt = pzLayout(pile.length, pz);
  const pzLab = g.pzLabel(pileY);
  const stock = g.stock(pileY);
  const info = g.info(pileY);
  const pzW = g.tall ? 24 : 34, pzH = Math.round(pzW * ar);
  const handRows = g.tall ? pickHandRows(shown.length, HCW, stadiumHandLayouts(W, H, HCH), 30) : undefined;
  const handTop = handRows ? handRows[0].y : H - HCH - 20;
  const meY = g.meY(handTop);
  const meldBox = g.melds(pileY, meY - 8);
  const pozCards = (
    <>
      {Array.from({ length: v.pozzettiLeft }, (_, i) => (
        <Card key={`p${i}`} code={null} deck={deck} family="french" w={pzW} x={i * (pzW + (g.tall ? 5 : 8))} y={0} z={i} label={i === 0 ? t('bur.pozzetti') : undefined} />
      ))}
      {v.pozzettiLeft === 0 && <div className="slot" style={{ position: 'absolute', left: 0, top: 0, width: pzW, height: pzH }} />}
    </>
  );

  return (
    <div className={g.tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Burraco">
        {others.map((s, k) => {
          const st = teamOf(n, s);
          const ally = st === myTeam;
          const p = g.opp(k, oc);
          return (
            <OppSeat key={s} x={p.x} y={p.y} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck} compact={g.oppCompact(oc)}
              sub={<>{v.handCounts[s]}{ally ? <span style={{ color: 'var(--cyan)' }}> · {t('bur.partner')}</span> : null}{v.pozBy[st] === s ? <span className="yellow"> · {t('bur.pozTaken')}</span> : null}</>} />
          );
        })}

        <span className="tag" style={{ position: 'absolute', left: pzLab.x, top: pzLab.y, fontSize: 20, color: '#9CFFB5', background: 'transparent' }}>{t('bur.pile')}</span>
        {pile.length === 0 && <div className="slot" style={{ position: 'absolute', left: pz.x0, top: pz.y, width: pz.w, height: Math.round(pz.w * ar) }} />}
        {pile.map((c, i) => (
          <Card key={c} code={c} deck={deck} family="french" w={pz.w} x={pzAt(i).x} y={pzAt(i).y} z={10 + i}
            onClick={drawStep ? () => act({ t: 'pick' }) : undefined} label={`${t('bur.pile')}: ${cardName(c, t)}`}
            style={drawStep ? { boxShadow: '0 0 0 2px #000, 0 0 0 4px var(--cyan)' } : undefined}
            from={i === pile.length - 1 && v.lastAct?.t === 'discard' ? { dx: 0, dy: v.lastAct.seat === me ? 420 : -60 } : undefined} />
        ))}

        <StockPile x={stock.x} y={stock.y} cw={CW} count={v.stockCount} deck={deck} label={t('rummy.stock', { n: v.stockCount })}
          onClick={drawStep ? () => act({ t: 'draw' }) : undefined} />
        {g.tall ? (
          <div style={{ position: 'absolute', right: g.W - info.x, top: info.y, fontSize: 17, lineHeight: '24px', color: 'var(--grey)', zIndex: 3, whiteSpace: 'nowrap' }}>
            {t('bur.handN', { n: v.handNo })} · {t('bur.target', { n: v.target })}
          </div>
        ) : (
          <div style={{ position: 'absolute', left: info.x, top: info.y, fontSize: 18, color: 'var(--grey)', lineHeight: 1.1, zIndex: 3 }}>
            {t('bur.handN', { n: v.handNo })}<br />{t('bur.target', { n: v.target })}
          </div>
        )}

        {/* pozzetti still on the table, then who took theirs: a column on the left (wide), on my row's right (tall) */}
        {g.tall ? (
          <div style={{ position: 'absolute', right: 24, top: meY - 2, zIndex: 8, display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ position: 'relative', width: Math.max(1, v.pozzettiLeft) * (pzW + 5) - 5, height: pzH }}>{pozCards}</div>
            <div style={{ fontSize: 17, lineHeight: 1.05, color: '#9CFFB5', whiteSpace: 'nowrap' }}>
              {t('bur.pozzetti')}
              <div>
                {order.map((ti, i) => (
                  <span key={ti} style={{ color: v.pozTaken[ti] ? 'var(--yellow)' : 'var(--grey)', marginLeft: i ? 10 : 0 }}>{v.pozTaken[ti] ? '✓' : '·'} {sideName(ti)}</span>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ position: 'absolute', left: 30, top: 432, width: 140, zIndex: 3 }}>
            <div style={{ position: 'relative', height: pzH + 4 }}>{pozCards}</div>
            <div style={{ fontSize: 18, color: '#9CFFB5', lineHeight: 1.1, marginTop: 4 }}>
              {t('bur.pozzetti')}
              {order.map((ti) => (
                <div key={ti} style={{ color: v.pozTaken[ti] ? 'var(--yellow)' : 'var(--grey)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {v.pozTaken[ti] ? '✓' : '·'} {sideName(ti)}
                </div>
              ))}
            </div>
          </div>
        )}

        <BurMelds groups={groups} box={meldBox} deck={deck} t={t} target={target} onPick={onMeldPick} labelW={g.labelW} empty={t('rummy.noMelds')} />

        <div style={{ position: 'absolute', left: g.meX, top: meY, zIndex: 8, display: 'flex', flexDirection: g.tall ? 'row' : 'column', gap: g.tall ? 10 : 4, alignItems: g.tall ? 'center' : 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: g.tall ? 18 : 20, color: canClose ? 'var(--yellow)' : '#9CFFB5', maxWidth: g.tall ? 130 : 140, lineHeight: g.tall ? 1 : undefined }}>{canClose ? t('bur.canClose') : pozTaken ? t('bur.pozDone') : ''}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={210} x1={1000} y={handTop} cw={HCW} rows={handRows} label={(c) => cardName(c, t)} fresh={fresh} />

        {v.phase === 'handEnd' && v.last && <HandEnd v={v} order={order} sideName={sideName} title={endTitle(v, name, t)} compact={g.tall} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {hint && <span className="muted" style={{ fontSize: 20 }}>{hint}</span>}
          {btns}
        </div>
      </div>
    </div>
  );
}

function endTitle(v: BurView, name: (s: number) => string, t: T) {
  const L = v.last!;
  if (L.closer === null) return t('bur.stockOut');
  return L.closer === v.me ? t('bur.youClose') : t('bur.closes', { name: name(L.closer) });
}

/* ----------------------------------------------------------------- melds with burraco markers */

interface BurGroup { key: string; label: string; sub?: string; active?: boolean; color?: string; melds: Meld[] }
interface Placed { m: Meld; x: number; y: number; w: number }

function layoutMelds(groups: BurGroup[], box: { x: number; y: number; w: number; h: number }, labelW: number, cw: number, ch: number) {
  const step = Math.round(cw * 0.36);
  const tagH = 15;
  const rowH = ch + tagH + 8;
  const placed: Placed[] = [];
  const labels: { g: BurGroup; y: number }[] = [];
  let y = box.y;
  for (const g of groups) {
    if (!g.melds.length) continue;
    labels.push({ g, y });
    let x = box.x + labelW;
    for (const m of g.melds) {
      const w = cw + (m.cards.length - 1) * step;
      if (x + w > box.x + box.w && x > box.x + labelW) { x = box.x + labelW; y += rowH; }
      placed.push({ m, x, y, w });
      x += w + 14;
    }
    y += rowH;
  }
  return { placed, labels, height: y - box.y, step, tagH };
}

function BurMelds(p: {
  groups: BurGroup[]; box: { x: number; y: number; w: number; h: number }; deck: DeckInfo | null; t: T;
  target: (m: Meld) => 'attach' | null; onPick: (m: Meld) => void; labelW: number; empty: string;
}) {
  const { labelW } = p;
  const ar = aspect(p.deck, 'french');
  let L = null as ReturnType<typeof layoutMelds> | null, cw = 54;
  for (const w of [56, 50, 45, 40, 36, 32, 28, 25]) {
    cw = w;
    L = layoutMelds(p.groups, p.box, labelW, w, Math.round(w * ar));
    if (L.height <= p.box.h) break;
  }
  const ch = Math.round(cw * ar);
  if (!L || !L.placed.length) {
    return <div className="muted" style={{ position: 'absolute', left: p.box.x + p.box.w / 2, top: p.box.y + p.box.h / 2 - 12, transform: 'translateX(-50%)', fontSize: 22 }}>{p.empty}</div>;
  }
  return (
    <>
      {L.labels.map(({ g, y }) => (
        <div key={`l${g.key}`} style={{ position: 'absolute', left: p.box.x, top: y + L!.tagH + ch / 2 - 22, width: labelW - 10, zIndex: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
          <span className={`tag ${g.active ? 'tag--turn' : ''}`} style={{ display: 'inline-block', alignSelf: 'flex-start', maxWidth: labelW - 10, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 20, color: g.active ? undefined : g.color }}>{g.label}</span>
          {g.sub && <span className="yellow" style={{ fontSize: 17, whiteSpace: 'nowrap' }}>{g.sub}</span>}
        </div>
      ))}
      {L.placed.map(({ m, x, y, w }) => {
        const tg = p.target(m);
        const bur = isBurraco(m);
        const clean = isPulito(m);
        const burColor = clean ? 'var(--yellow)' : '#FF9F1C';
        const ring: CSSProperties = tg
          ? { boxShadow: '0 0 0 3px var(--yellow)', background: 'rgba(0,0,0,0.25)' }
          : bur ? { boxShadow: `0 0 0 2px ${burColor}`, background: 'rgba(255,214,0,0.08)' } : {};
        return (
          <div key={m.id} style={{ position: 'absolute', left: x, top: y, width: w, height: ch + L!.tagH, zIndex: 6, ...ring }}>
            {m.cards.map((c, i) => (
              <Card key={c} code={c} deck={p.deck} family="french" w={cw} x={i * L!.step} y={L!.tagH} z={i} label={cardName(c, p.t)} />
            ))}
            {m.wilds.map((i) => (
              <span key={`w${i}`} aria-hidden="true" style={{ position: 'absolute', left: i * L!.step - 2, top: -2, zIndex: 30, fontFamily: 'var(--term)', fontSize: 17, lineHeight: '14px', padding: '0 3px', background: 'var(--yellow)', color: '#000', boxShadow: '0 0 0 2px #000', whiteSpace: 'nowrap' }}>
                ={repName(m, i)}
              </span>
            ))}
            {bur && (
              <span style={{ position: 'absolute', right: -4, bottom: -6, zIndex: 31, fontFamily: 'var(--term)', fontSize: 16, lineHeight: '14px', padding: '1px 4px', background: burColor, color: '#000', boxShadow: '0 0 0 2px #000', whiteSpace: 'nowrap', textTransform: 'uppercase' }}>
                ★ {clean ? p.t('bur.pulito') : p.t('bur.sporco')}
              </span>
            )}
            {tg && (
              <button type="button" onClick={() => p.onPick(m)} aria-label={`${p.t('rummy.attachTo')}: ${m.cards.map((c) => cardName(c, p.t)).join(' ')}`}
                style={{ position: 'absolute', inset: -4, zIndex: 40, background: 'transparent', border: 0, cursor: 'pointer' }} />
            )}
          </div>
        );
      })}
    </>
  );
}

/* ----------------------------------------------------------------- end of hand */

function HandEnd({ v, order, sideName, title, compact }: { v: BurView; order: number[]; sideName: (ti: number) => string; title: string; compact: boolean }) {
  const { t } = useI18n();
  const L = v.last!;
  const rows: [string, (ti: number) => string | number][] = [
    [t('bur.melded'), (ti) => `+${L.teams[ti].melded}`],
    [t('bur.burraco'), (ti) => {
      const x = L.teams[ti];
      if (!x.burraco) return '—';
      const kinds = [x.pulito ? `${x.pulito}× ${t('bur.pulito')}` : '', x.sporco ? `${x.sporco}× ${t('bur.sporco')}` : ''].filter(Boolean).join(', ');
      return `${kinds} +${x.burraco}`;
    }],
    [t('bur.close'), (ti) => (L.teams[ti].close ? `+${L.teams[ti].close}` : '—')],
    [t('bur.pozRow'), (ti) => (L.teams[ti].pozzetto ? `−${-L.teams[ti].pozzetto}` : '✓')],
    [t('bur.inHand'), (ti) => (L.teams[ti].inHand ? `−${L.teams[ti].inHand}` : '0')],
    [t('bur.hand'), (ti) => L.teams[ti].total],
    [t('bur.total'), (ti) => v.totals[ti]],
  ];
  return (
    <FeltPanel w={order.length > 2 ? 720 : 620}>
      <h2 className="pix yellow" style={{ fontSize: compact ? 12 : 14, lineHeight: 1.4 }}>{title}</h2>
      <table style={{ borderCollapse: 'collapse', fontSize: compact ? 17 : 22, width: '100%' }}>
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
      <p className="muted" style={{ margin: 0, fontSize: 18 }}>{t('bur.target', { n: v.target })}</p>
    </FeltPanel>
  );
}
