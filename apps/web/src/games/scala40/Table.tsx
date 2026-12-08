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
} from '../rummy/ui';
import './strings';

const W = 1120, H = 700;
const CW = 64;
const R = scala40Rules.rules40;
type Meld = rummyRules.Meld;

export function Scala40Table({ m }: { m: MatchCtl<Scala40View, Scala40Action> }) {
  const { t } = useI18n();
  const deck = frenchDeck();
  const v = m.view;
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
  const oppX = (k: number) => (others.length === 1 ? W / 2 : 250 + (k * (W - 500)) / (others.length - 1));
  const stockX = 64, pileY = 300, discX = 160;
  const topSel = !!top && sel.includes(top);

  return (
    <>
      <Felt w={W} h={H} label="Scala 40">
        {others.map((s, k) => (
          <OppSeat key={s} x={oppX(k)} y={22} name={v.names[s]} active={v.turn === s && v.phase === 'play'} count={v.handCounts[s]} deck={deck} compact={others.length >= 4}
            sub={v.out[s] ? <span style={{ color: 'var(--red)' }}>{t('s40.eliminated')}</span> : <>{v.handCounts[s]} · {v.opened[s] ? <span className="yellow">{t('rummy.opened')}</span> : null}{v.opened[s] ? ' · ' : ''}{v.totals[s]}</>} />
        ))}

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
        <span className="tag" style={{ position: 'absolute', left: 60, top: pileY - 46, fontSize: 18, color: 'var(--grey)', background: 'transparent' }}>
          {t('s40.handN', { n: v.handNo })} · {t('s40.limit', { n: v.limit })}
        </span>

        <MeldsArea groups={groups} box={{ x: 252, y: 118, w: 830, h: 390 }} deck={deck} t={t} target={attachTarget} onPick={onMeldPick} empty={t('rummy.noMelds')} />

        {staged.length > 0 && (
          <div style={{ position: 'absolute', right: 70, top: 512, zIndex: 25, display: 'flex', gap: 12, alignItems: 'flex-end', background: 'rgba(0,0,0,0.55)', padding: '6px 10px', boxShadow: '0 0 0 2px var(--cyan)' }}>
            <span className="pix" style={{ fontSize: 10, color: 'var(--cyan)', alignSelf: 'center' }}>{t('s40.opening')} {stagedTotal}/{v.openMin}</span>
            {staged.map((cs, i) => (
              <button key={i} type="button" onClick={() => { setStaged(staged.filter((_, j) => j !== i)); sfx('back'); }} aria-label={`${t('rummy.clear')}: ${cs.map((c) => cardName(c, t)).join(' ')}`}
                style={{ position: 'relative', width: 30 + (cs.length - 1) * 12, height: Math.round(30 * ar), background: 'transparent', border: 0, padding: 0, cursor: 'pointer' }}>
                {rummyRules.bestMeld(cs, R)!.cards.map((c, j) => <Card key={c} code={c} deck={deck} family="french" w={30} x={j * 12} y={0} z={j} />)}
              </button>
            ))}
          </div>
        )}

        <div style={{ position: 'absolute', left: 64, top: 596, zIndex: 8, display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
          <span className={`tag ${myTurn ? 'tag--turn' : ''}`}>{myTurn ? '▶ ' : ''}{t('common.you')}</span>
          <span style={{ fontSize: 20, color: '#9CFFB5' }}>{opened ? <span className="yellow">{t('rummy.opened')}</span> : t('s40.notOpened')} · {v.totals[me]}</span>
        </div>
        <RummyHand cards={shown} selected={sel} onToggle={myTurn ? (c) => { selection.toggle(c); sfx('move'); } : undefined} deck={deck}
          x0={210} x1={1000} y={H - CH - 20} cw={CW} label={(c) => cardName(c, t)} fresh={fresh} />

        {v.phase === 'handEnd' && v.last && <HandEnd v={v} name={name} />}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          {sel.length > 0 && <span className="muted" style={{ fontSize: 22 }}>{t('rummy.selected', { n: sel.length })}</span>}
          {btns}
        </div>
      </div>
    </>
  );
}

function HandEnd({ v, name }: { v: Scala40View; name: (s: number) => string }) {
  const { t } = useI18n();
  const L = v.last!;
  return (
    <FeltPanel w={620}>
      <h2 className="pix yellow" style={{ fontSize: 14 }}>
        {L.winner === null ? t('s40.noOut') : L.winner === v.me ? t('s40.youOut') : t('s40.out', { name: v.names[L.winner] })}
      </h2>
      <table style={{ borderCollapse: 'collapse', fontSize: 22, width: '100%' }}>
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
                    <span className="muted" style={{ fontSize: 18, marginLeft: 8 }}>{L.hands[s].map((c) => cardName(c, t)).join(' ')}</span>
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
