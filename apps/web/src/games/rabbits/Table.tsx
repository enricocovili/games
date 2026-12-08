import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { rabbitsRules, type RabbitsAction, type RabbitsView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import { Die, RabbitIcon, Tile, TW } from './art';
import './strings';

const W = 1120, H = 600;
const GRILL_Y = 44, GAP = 6;
const ZONE_Y = 156, ZONE_H = 178;
const ROLL_X = 128, ROLL_W = 500;
const KEPT_X = 652, KEPT_W = 340;
const DIE = 50, SMALL = 32;
const BTN_Y = 352;
const PANEL_Y = 412, PANEL_H = 140;
const SPIN_MS = 480;

type Claim = rabbitsRules.Claim;

export function RabbitsTable({ m }: { m: MatchCtl<RabbitsView, RabbitsAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const prev = useRef<RabbitsView | null>(null);
  const [spin, setSpin] = useState<number[] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** Board as it was before a busting roll, shown until the dice stop tumbling. */
  const [frozen, setFrozen] = useState<Pick<RabbitsView, 'grill' | 'dead' | 'stacks' | 'scores'> | null>(null);

  const name = (seat: number) => (v && seat === v.me ? t('common.you') : v?.names[seat] ?? '');
  const tileLabel = (n: number) => { const s = rabbitsRules.tileRabbits(n); return s === 1 ? t('rb.tile.one', { n }) : t('rb.tile', { n, s }); };
  const faceName = (f: number) => (f === rabbitsRules.RABBIT ? t('rb.rabbitFace') : String(f));

  // layout effect: start the tumble (and freeze the board) before the new roll is ever painted
  useLayoutEffect(() => {
    const p = prev.current;
    prev.current = v;
    if (!v) return;
    if (!p) { sfx('shuffle'); return; }
    if (v.rolled && v.rolls !== p.rolls) {
      sfx('dice');
      const bust = v.phase === 'end' && v.last?.kind === 'bust';
      if (bust) {
        setTimeout(() => sfx('back'), SPIN_MS);
        setFrozen({ grill: p.grill, dead: p.dead, stacks: p.stacks, scores: p.scores });
      }
      // tumble: cycle random faces briefly, then show the real roll
      const n = v.rolled.length;
      let k = 0;
      setSpin(Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6)));
      const id = setInterval(() => {
        k++;
        if (k * 80 >= SPIN_MS) { clearInterval(id); setSpin(null); setFrozen(null); return; }
        setSpin(Array.from({ length: n }, () => 1 + Math.floor(Math.random() * 6)));
      }, 80);
      return () => { clearInterval(id); setSpin(null); setFrozen(null); };
    }
    if (v.kept.length > p.kept.length && v.phase !== 'end') sfx('play');
    if (v.phase === 'end' && p.phase !== 'end' && v.last) {
      if (v.last.kind === 'bust') sfx('back');
      else sfx(v.last.from !== null ? 'chip' : 'select');
    }
  }, [m.tick, v]);

  useEffect(() => { setHover(null); }, [m.tick]);

  if (!v) return null;
  const myTurn = m.myTurn && v.phase === 'play';
  const spinning = spin !== null;
  const board = frozen ?? v;
  const act = (a: RabbitsAction) => { setHover(null); m.act(a); };
  const claimable = (c: Claim) => myTurn && !spinning ? () => act({ type: 'claim', claim: c }) : undefined;

  /* ---------- tiles in the middle (16 slots, face down when out) */
  const gx0 = (W - (16 * TW + 15 * GAP)) / 2;
  const grillClaim = v.claims.find((c) => c.from === 'grill');
  const grill = rabbitsRules.TILES.map((n, i) => {
    const x = gx0 + i * (TW + GAP);
    const up = board.grill.includes(n), down = board.dead.includes(n);
    if (!up && !down) return <div key={`s${n}`} className="slot" style={{ position: 'absolute', left: x, top: GRILL_Y, width: TW, height: 86, opacity: 0.35 }} />;
    const hot = !!(up && grillClaim && grillClaim.tile === n && myTurn);
    return (
      <Tile key={`g${n}${down ? 'd' : ''}`} n={n} x={x} y={GRILL_Y} z={3} down={down} hot={hot}
        onClick={hot ? claimable(grillClaim!) : undefined}
        label={down ? t('rb.tileOut', { n }) : hot ? t('rb.take', { n }) : tileLabel(n)} />
    );
  });

  /* ---------- rolled dice */
  const rolled = v.rolled ?? [];
  const shown = spin ?? rolled;
  const step = Math.min(DIE + 10, (ROLL_W - 40 - DIE) / Math.max(1, shown.length - 1));
  const rx0 = ROLL_X + (ROLL_W - (DIE + step * (shown.length - 1))) / 2;
  const canKeep = myTurn && !!v.rolled && !spinning;
  const rolledDice = shown.map((f, i) => {
    const jitR = ((i * 37 + v.rolls * 13) % 11) - 5;
    const jitY = ((i * 53 + v.rolls * 29) % 17) - 8;
    const keepable = v.keepable.includes(f) && !spinning;
    return (
      <Die key={`r${v.rolls}-${i}`} face={f} size={DIE} x={rx0 + i * step} y={ZONE_Y + 70 + jitY} rot={spinning ? jitR * 3 : jitR} z={10 + i}
        spin={spinning} dim={!spinning && !keepable} hot={canKeep && hover === f}
        onClick={canKeep && keepable ? () => act({ type: 'keep', face: f }) : undefined}
        onHover={(on) => setHover(on ? f : null)}
        label={canKeep && keepable ? (f === rabbitsRules.RABBIT ? t('rb.keepRabbit') : t('rb.keepFace', { face: faceName(f) })) : t('rb.face', { face: faceName(f) })} />
    );
  });

  /* ---------- kept dice */
  const keptFlat = v.kept.flatMap((k) => Array.from({ length: k.count }, () => k.face));
  const kstep = SMALL + 8;
  const perRow = Math.floor((KEPT_W - 24) / kstep);
  const keptDice = keptFlat.map((f, i) => (
    <Die key={`k${i}-${f}`} face={f} size={SMALL} x={KEPT_X + 14 + (i % perRow) * kstep} y={ZONE_Y + 40 + Math.floor(i / perRow) * (SMALL + 8)} z={10}
      label={t('rb.face', { face: faceName(f) })} from={{ dx: -120, dy: 20 }} />
  ));
  const rabbit = v.kept.some((k) => k.face === rabbitsRules.RABBIT);

  /* ---------- action buttons */
  const busted = v.phase === 'end' && v.last?.kind === 'bust' && !spinning;
  const actions = myTurn && !v.rolled && !spinning && (
    <div role="group" aria-label={t('common.yourTurn')} style={{ position: 'absolute', left: 0, right: 0, top: BTN_Y, zIndex: 20, display: 'flex', justifyContent: 'center', gap: 12 }}>
      {v.canRoll && (
        <button type="button" className="btn btn--fill" autoFocus onClick={() => act({ type: 'roll' })}>
          {v.kept.length ? t(v.diceLeft === 1 ? 'rb.roll.one' : 'rb.roll', { n: v.diceLeft }) : t('rb.rollFirst')}
        </button>
      )}
      {v.claims.map((c) => (
        <button key={`${c.from}${c.tile}${c.from === 'steal' ? c.seat : ''}`} type="button" className="btn" style={{ ['--c' as string]: c.from === 'steal' ? 'var(--magenta)' : 'var(--cyan)', background: '#000' }}
          onClick={() => act({ type: 'claim', claim: c })}>
          {c.from === 'grill' ? t('rb.take', { n: c.tile }) : t('rb.steal', { n: c.tile, name: name(c.seat) })}
        </button>
      ))}
    </div>
  );

  /* ---------- players: stacks along the bottom, starting from me */
  const order = Array.from({ length: v.n }, (_, i) => (Math.max(0, v.me) + i) % v.n);
  const PW = Math.min(150, Math.floor((W - 200 - (v.n - 1) * 10) / v.n));
  const px0 = (W - (v.n * PW + (v.n - 1) * 10)) / 2;
  const panels = order.map((seat, i) => {
    const st = board.stacks[seat];
    const top = st.length ? st[st.length - 1] : null;
    const steal = v.claims.find((c) => c.from === 'steal' && c.seat === seat);
    const active = m.toAct.includes(seat) || (v.phase === 'end' && v.turn === seat);
    const x = px0 + i * (PW + 10);
    const lastHere = v.last && v.last.kind === 'claim' && v.last.seat === seat && v.last.tile === top;
    return (
      <div key={seat} style={{ position: 'absolute', left: x, top: PANEL_Y, width: PW, height: PANEL_H, zIndex: 5, background: 'rgba(0,0,0,0.55)',
        boxShadow: `0 0 0 2px ${seat === v.me ? 'var(--yellow)' : '#000'}`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6, padding: '6px 4px' }}>
        <span className={`tag ${active ? 'tag--turn' : ''}`} style={{ maxWidth: PW - 8, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 20 }}>
          {active ? '▶ ' : ''}{name(seat)}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ position: 'relative', width: 44, height: 73 }}>
            {st.length > 1 && <Tile n={st[st.length - 2]} w={44} x={3} y={-3} z={1} />}
            {top !== null
              ? <Tile key={`top${top}`} n={top} w={44} x={0} y={0} z={2} hot={!!steal && myTurn} onClick={steal ? claimable(steal) : undefined}
                  label={steal ? t('rb.steal', { n: top, name: name(seat) }) : tileLabel(top)}
                  from={lastHere ? { dx: 0, dy: -200 } : undefined} />
              : <div className="slot" style={{ position: 'absolute', inset: 0, opacity: 0.4 }} />}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--pix)', fontSize: 14, color: 'var(--yellow)' }}>
              {board.scores[seat]} <RabbitIcon px={2} />
            </span>
            <span className="muted" style={{ fontSize: 18, lineHeight: 1 }}>{st.length ? t(st.length === 1 ? 'rb.stack.one' : 'rb.stack', { n: st.length }) : t('rb.empty')}</span>
          </div>
        </div>
      </div>
    );
  });

  /* ---------- status line */
  const ev = (): string => {
    const l = v.last;
    if (!l) return '';
    const who = name(l.seat), you = l.seat === v.me;
    if (l.kind === 'claim') {
      if (l.from === null) return you ? t('rb.ev.youTake', { tile: l.tile }) : t('rb.ev.take', { name: who, tile: l.tile });
      return you ? t('rb.ev.youSteal', { tile: l.tile, from: name(l.from) }) : t('rb.ev.steal', { name: who, tile: l.tile, from: name(l.from) });
    }
    const parts = [you ? t('rb.ev.youBust') : t('rb.ev.bust', { name: who }), t(l.why === 'noFace' ? 'rb.ev.noFace' : 'rb.ev.noClaim')];
    if (l.returned !== null) parts.push(t('rb.ev.returned', { tile: l.returned }));
    if (l.flipped !== null) parts.push(t('rb.ev.flipped', { tile: l.flipped }));
    return parts.join(' · ');
  };
  let status: string;
  if (v.phase === 'end') status = spinning ? t('rb.st.rolling', { name: name(v.turn) }) : ev();
  else if (v.phase === 'over') status = ev();
  else if (myTurn) status = v.rolled ? t('rb.st.keep') : !v.kept.length ? t('rb.st.roll') : v.canRoll ? t('rb.st.decide') : t('rb.st.mustTake');
  else status = t('rb.st.rolling', { name: name(v.turn) });

  const res = m.result;
  const outcome: 'win' | 'loss' | 'draw' = !res ? 'draw' : res.winners.length !== 1 ? (res.winners.includes(v.me) || !res.winners.length ? 'draw' : 'loss') : res.winners[0] === v.me ? 'win' : 'loss';
  const detail = res ? (
    <>
      {res.winners.length === 1 && res.winners[0] !== v.me && <p style={{ margin: '0 0 8px' }}>{t('result.winner', { name: name(res.winners[0]) })}</p>}
      <p style={{ margin: 0 }}>{order.map((s) => t('rb.result', { name: name(s), s: t('rb.score', { n: v.scores[s] }) })).join(' · ')}</p>
    </>
  ) : null;

  const zoneLabel = (x: number, text: string) => (
    <span className="pix" style={{ position: 'absolute', left: x + 12, top: ZONE_Y + 10, fontSize: 9, color: '#9CFFB5', zIndex: 4 }}>{text}</span>
  );

  return (
    <>
      <Felt w={W} h={H} label="Rabbits" accent="var(--yellow)">
        <span className="pix" style={{ position: 'absolute', left: 0, right: 0, top: GRILL_Y - 22, textAlign: 'center', fontSize: 9, color: '#9CFFB5', zIndex: 4 }}>{t('rb.middle')}</span>
        {grill}

        <div className="slot" style={{ position: 'absolute', left: ROLL_X, top: ZONE_Y, width: ROLL_W, height: ZONE_H, opacity: 0.5 }} />
        {zoneLabel(ROLL_X, t('rb.table'))}
        {rolledDice}
        {busted && (
          <div className="anim-fade" style={{ position: 'absolute', left: ROLL_X, top: ZONE_Y + 18, width: ROLL_W, textAlign: 'center', zIndex: 30 }}>
            <span className="pix" style={{ fontSize: 30, color: 'var(--red)', textShadow: '3px 3px 0 #000', background: 'rgba(0,0,0,0.6)', padding: '6px 12px' }}>{t('rb.bust')}</span>
          </div>
        )}

        <div className="slot" style={{ position: 'absolute', left: KEPT_X, top: ZONE_Y, width: KEPT_W, height: ZONE_H, opacity: 0.5 }} />
        {zoneLabel(KEPT_X, t('rb.aside'))}
        {keptDice}
        <div style={{ position: 'absolute', left: KEPT_X + 14, top: ZONE_Y + ZONE_H - 40, width: KEPT_W - 28, zIndex: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="pix" style={{ fontSize: 14, color: 'var(--yellow)', textShadow: '2px 2px 0 #000' }}>{t('rb.sum', { n: v.sum })}</span>
          <span className="tag" style={{ fontSize: 20, color: rabbit ? 'var(--green)' : v.kept.length ? 'var(--red)' : 'var(--grey)' }}>
            {rabbit ? t('rb.hasRabbit') : t('rb.needRabbit')}
          </span>
        </div>
        <span className="tag" style={{ position: 'absolute', left: KEPT_X + KEPT_W - 140, top: ZONE_Y + 6, zIndex: 6, background: 'transparent', color: '#9CFFB5', fontSize: 20 }}>
          {t(v.diceLeft === 1 ? 'rb.left.one' : 'rb.left', { n: v.diceLeft })}
        </span>

        {actions}
        {panels}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
      </div>
    </>
  );
}
