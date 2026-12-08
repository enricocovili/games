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
} from '../rummy/ui';
import './strings';

const W = 1120, H = 700;
const CW = 64;
const R = pinnacolaRules.rulesPin;
type Meld = rummyRules.Meld;

export function PinnacolaTable({ m }: { m: MatchCtl<PinView, PinAction> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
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
  const CH = Math.round(CW * ar);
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
  const oppX = (k: number) => (others.length === 1 ? W / 2 : [270, W / 2, W - 270][k]);
  const pz = { x0: 186, x1: 1050, y: 116, w: 44 };
  const pzStep = pozzo.length > 1 ? Math.min(32, (pz.x1 - pz.x0 - pz.w) / (pozzo.length - 1)) : 0;

  return (
    <>
      <Felt w={W} h={H} label="Pinnacola">
        {others.map((s, k) => {
          const ally = pinnacolaRules.teamOf(n, s) === myTeam;
          return (
            <OppSeat key={s} x={oppX(k)} y={20} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck}
              sub={<>{v.handCounts[s]}{ally ? <span style={{ color: 'var(--cyan)' }}> · {t('pin.partner')}</span> : null}{v.opened[s] ? <span className="yellow"> · {t('rummy.opened')}</span> : null}</>} />
          );
        })}

        <span className="tag" style={{ position: 'absolute', left: pz.x0 - 92, top: pz.y + 18, fontSize: 20, color: '#9CFFB5', background: 'transparent' }}>{t('pin.pile')}</span>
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
            <Card key={c} code={c} deck={deck} family="french" w={pz.w} x={Math.round(pz.x0 + i * pzStep)} y={pz.y - (inTake ? 10 : 0)} z={10 + i}
              selected={picked || isChosen} dim={picking && !inTake} onClick={onClick} label={`${t('pin.pile')}: ${cardName(c, t)}`}
              style={isChosen ? { boxShadow: '0 0 0 2px #000, 0 0 0 5px var(--cyan)' } : undefined}
              from={i === pozzo.length - 1 && v.lastAct?.t === 'discard' ? { dx: 0, dy: v.lastAct.seat === me ? 420 : -60 } : undefined} />
          );
        })}

        <StockPile x={64} y={300} cw={CW} count={v.stockCount} deck={deck} label={t('rummy.stock', { n: v.stockCount })}
          onClick={drawStep && !picking ? () => act({ t: 'draw' }) : undefined} />
        <div style={{ position: 'absolute', left: 52, top: 236, fontSize: 18, color: 'var(--grey)', lineHeight: 1.1, zIndex: 3 }}>
          {t('pin.handN', { n: v.handNo })}<br />{t('pin.target', { n: v.target })}
        </div>

        <MeldsArea groups={groups} box={{ x: 186, y: 196, w: 900, h: 330 }} deck={deck} t={t} target={target} onPick={onMeldPick} labelW={124} empty={t('rummy.noMelds')} />

        <div style={{ position: 'absolute', left: 64, top: 596, zIndex: 8, display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: 20, color: canClose ? 'var(--yellow)' : '#9CFFB5', maxWidth: 140 }}>{canClose ? t('pin.canClose') : opened ? t('rummy.opened') : ''}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={210} x1={1000} y={H - CH - 20} cw={CW} label={(c) => cardName(c, t)} fresh={fresh} />

        {v.phase === 'handEnd' && v.last && <HandEnd v={v} order={order} sideName={sideName} title={endTitle(v, name, sideName, t)} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {!canClose && myTurn && <span className="muted" style={{ fontSize: 20 }}>{t('pin.needClose')}</span>}
          {btns}
        </div>
      </div>
    </>
  );
}

function endTitle(v: PinView, name: (s: number) => string, sideName: (ti: number) => string, t: (k: string, x?: Record<string, string | number>) => string) {
  const L = v.last!;
  if (L.pinnacolone !== null) return t('pin.pinnacolone', { side: sideName(L.pinnacolone) });
  if (L.closer === null) return t('pin.stockOut');
  return L.closer === v.me ? t('pin.youClose') : t('pin.closes', { name: name(L.closer) });
}

function HandEnd({ v, order, sideName, title }: { v: PinView; order: number[]; sideName: (ti: number) => string; title: string }) {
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
      <h2 className="pix yellow" style={{ fontSize: 14, lineHeight: 1.4 }}>{title}</h2>
      <table style={{ borderCollapse: 'collapse', fontSize: 24, width: '100%' }}>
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
