import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { rabbitsRules, type RabbitsAction, type RabbitsView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import { Die, RabbitIcon, Tile, TW } from './art';
import './strings';

interface Box { x: number; y: number; w: number; h: number }

/**
 * Two stages: a wide one for desktops and landscape, a tall one (rounded rectangle, 420×840) for portrait phones:
 * burrows in two rows of eight, rolled dice in rows of four, the set-aside dice under them, buttons, then the
 * players' stacks along the bottom (one row up to four players, two rows above that).
 */
const WIDE = {
  tall: false, W: 1120, H: 600,
  tileW: TW, tileH: 86, grillY: 44,
  /** Burrow slot i of 16. */
  grill: (i: number) => ({ x: (1120 - (16 * TW + 15 * 6)) / 2 + i * (TW + 6), y: 44 }),
  roll: { x: 128, y: 156, w: 500, h: 178 } as Box,
  kept: { x: 652, y: 156, w: 340, h: 178 } as Box,
  die: 50, small: 32,
  /** Top-left of rolled die i of `count` (before the jitter). */
  rolled: (i: number, count: number) => {
    const step = Math.min(50 + 10, (500 - 40 - 50) / Math.max(1, count - 1));
    return { x: 128 + (500 - (50 + step * (count - 1))) / 2 + i * step, y: 156 + 70 };
  },
  keptY: 156 + 40, keptFoot: 40,
  btnY: 352,
  /** Panels in seat order starting from me. */
  panels: (n: number): Box[] => {
    const pw = Math.min(150, Math.floor((1120 - 200 - (n - 1) * 10) / n));
    const x0 = (1120 - (n * pw + (n - 1) * 10)) / 2;
    return Array.from({ length: n }, (_, i) => ({ x: x0 + i * (pw + 10), y: 412, w: pw, h: 140 }));
  },
};

const TALL: typeof WIDE = {
  tall: true, W: 420, H: 840,
  tileW: 44, tileH: Math.round(44 * (86 / TW)), grillY: 32,
  grill: (i: number) => ({ x: (420 - (8 * 44 + 7 * 6)) / 2 + (i % 8) * 50, y: 32 + Math.floor(i / 8) * (Math.round(44 * (86 / TW)) + 8) }),
  roll: { x: 16, y: 198, w: 388, h: 168 },
  kept: { x: 16, y: 378, w: 388, h: 114 },
  die: 54, small: 32,
  /** Rows of up to four dice: two rows from five dice on. */
  rolled: (i: number, count: number) => {
    const first = count > 4 ? Math.ceil(count / 2) : count, row = i < first ? 0 : 1;
    const inRow = row === 0 ? first : count - first, j = row === 0 ? i : i - first, step = 54 + 14;
    return { x: 16 + (388 - (54 + step * (inRow - 1))) / 2 + j * step, y: 198 + (count > 4 ? 34 + row * 68 : 58) };
  },
  keptY: 378 + 34, keptFoot: 44,
  btnY: 504,
  /** One row up to four players, then two rows (the first one longer). */
  panels: (n: number): Box[] => {
    const cols = n <= 4 ? n : Math.ceil(n / 2), rows = Math.ceil(n / cols), ph = 106;
    const pw = Math.floor((388 - (cols - 1) * 8) / cols);
    return Array.from({ length: n }, (_, i) => {
      const r = Math.floor(i / cols), inRow = r === rows - 1 ? n - r * cols : cols, c = i - r * cols;
      const x0 = (420 - (inRow * pw + (inRow - 1) * 8)) / 2;
      return { x: x0 + c * (pw + 8), y: 840 - 12 - (rows - r) * ph - (rows - 1 - r) * 8, w: pw, h: ph };
    });
  },
};

const SPIN_MS = 480;
/** A taken tile hops from its burrow (or the robbed stack) onto the taker's stack. */
const FLY_MS = 360;

type Claim = rabbitsRules.Claim;

export function RabbitsTable({ m }: { m: MatchCtl<RabbitsView, RabbitsAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H } = g;
  const prev = useRef<RabbitsView | null>(null);
  const [spin, setSpin] = useState<number[] | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  /** Board as it was before a busting roll, shown until the dice stop tumbling. */
  const [frozen, setFrozen] = useState<Pick<RabbitsView, 'grill' | 'dead' | 'stacks' | 'scores'> | null>(null);
  /** Seat whose panel is raised above the board while a taken tile flies into it. */
  const [lift, setLift] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);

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
      else {
        sfx(v.last.from !== null ? 'chip' : 'select');
        return flyTile(v.last.seat, v.last.from === null ? `[data-rb-slot="${v.last.tile}"]` : `[data-rb-stack="${v.last.from}"]`);
      }
    }
  }, [m.tick, v]);

  /**
   * FLIP: the tile is already on top of the taker's stack; start it where it was taken from (burrow slot or the
   * robbed stack, both still in the DOM) and let it hop home. Measured, so it works on either stage and any scale.
   */
  function flyTile(seat: number, fromSel: string) {
    const r = root.current;
    const box = r?.querySelector<HTMLElement>(`[data-rb-stack="${seat}"]`);
    const el = box?.lastElementChild as HTMLElement | null | undefined;
    const src = r?.querySelector<HTMLElement>(fromSel);
    if (!el || !src || !el.animate || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const a = src.getBoundingClientRect(), b = el.getBoundingClientRect();
    const k = b.width / el.offsetWidth || 1; // stage scale
    const dx = (a.left - b.left) / k, dy = (a.top - b.top) / k, s = a.width / b.width;
    setLift(seat);
    const anim = el.animate(
      [{ transform: `translate(${dx}px, ${dy}px) scale(${s})`, transformOrigin: '0 0' }, { transform: 'none', transformOrigin: '0 0' }],
      { duration: FLY_MS, easing: 'steps(9, end)' },
    );
    anim.onfinish = () => setLift(null);
    return () => { anim.cancel(); setLift(null); };
  }

  useEffect(() => { setHover(null); }, [m.tick]);

  if (!v) return null;
  const myTurn = m.myTurn && v.phase === 'play';
  const spinning = spin !== null;
  const board = frozen ?? v;
  const act = (a: RabbitsAction) => { setHover(null); m.act(a); };
  const claimable = (c: Claim) => myTurn && !spinning ? () => act({ type: 'claim', claim: c }) : undefined;

  /* ---------- tiles in the middle (16 slots, face down when out) */
  const grillClaim = v.claims.find((c) => c.from === 'grill');
  const grill = rabbitsRules.TILES.map((n, i) => {
    const { x, y } = g.grill(i);
    const up = board.grill.includes(n), down = board.dead.includes(n);
    if (!up && !down) return <div key={`s${n}`} data-rb-slot={n} className="slot" style={{ position: 'absolute', left: x, top: y, width: g.tileW, height: g.tileH, opacity: 0.35 }} />;
    const hot = !!(up && grillClaim && grillClaim.tile === n && myTurn);
    return (
      <Tile key={`g${n}${down ? 'd' : ''}`} n={n} w={g.tileW} x={x} y={y} z={3} down={down} hot={hot}
        onClick={hot ? claimable(grillClaim!) : undefined}
        label={down ? t('rb.tileOut', { n }) : hot ? t('rb.take', { n }) : tileLabel(n)} />
    );
  });

  /* ---------- rolled dice */
  const rolled = v.rolled ?? [];
  const shown = spin ?? rolled;
  const canKeep = myTurn && !!v.rolled && !spinning;
  const rolledDice = shown.map((f, i) => {
    const jitR = ((i * 37 + v.rolls * 13) % 11) - 5;
    const jitY = ((i * 53 + v.rolls * 29) % 17) - 8;
    const keepable = v.keepable.includes(f) && !spinning;
    const at = g.rolled(i, shown.length);
    return (
      <Die key={`r${v.rolls}-${i}`} face={f} size={g.die} x={at.x} y={at.y + jitY} rot={spinning ? jitR * 3 : jitR} z={10 + i}
        spin={spinning} dim={!spinning && !keepable} hot={canKeep && hover === f}
        onClick={canKeep && keepable ? () => act({ type: 'keep', face: f }) : undefined}
        onHover={(on) => setHover(on ? f : null)}
        label={canKeep && keepable ? (f === rabbitsRules.RABBIT ? t('rb.keepRabbit') : t('rb.keepFace', { face: faceName(f) })) : t('rb.face', { face: faceName(f) })} />
    );
  });

  /* ---------- kept dice */
  const keptFlat = v.kept.flatMap((k) => Array.from({ length: k.count }, () => k.face));
  const { roll: RZ, kept: KZ, small: SMALL } = g;
  const kstep = SMALL + 8;
  const perRow = Math.floor((KZ.w - 24) / kstep);
  const keptDice = keptFlat.map((f, i) => (
    <Die key={`k${i}-${f}`} face={f} size={SMALL} x={KZ.x + 14 + (i % perRow) * kstep} y={g.keptY + Math.floor(i / perRow) * (SMALL + 8)} z={10}
      label={t('rb.face', { face: faceName(f) })} from={{ dx: -120, dy: 20 }} />
  ));
  const rabbit = v.kept.some((k) => k.face === rabbitsRules.RABBIT);

  /* ---------- action buttons */
  const busted = v.phase === 'end' && v.last?.kind === 'bust' && !spinning;
  const actions = myTurn && !v.rolled && !spinning && (
    <div role="group" aria-label={t('common.yourTurn')} style={{ position: 'absolute', left: 0, right: 0, top: g.btnY, zIndex: 20, display: 'flex', justifyContent: 'center', gap: 12, ...(g.tall ? { flexWrap: 'wrap', padding: '0 16px', rowGap: 10 } : {}) }}>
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
  const boxes = g.panels(v.n);
  const panels = order.map((seat, i) => {
    const st = board.stacks[seat];
    const top = st.length ? st[st.length - 1] : null;
    const steal = v.claims.find((c) => c.from === 'steal' && c.seat === seat);
    const active = m.toAct.includes(seat) || (v.phase === 'end' && v.turn === seat);
    const { x, y, w: PW, h: PH } = boxes[i];
    /** Narrow tall panels: the tile count goes under the tile instead of beside it. */
    const narrow = g.tall && PW < 120;
    const tw = g.tall ? (narrow ? 30 : 36) : 44, th = Math.round(tw * (86 / TW));
    const count = <span className="muted" style={{ fontSize: g.tall ? 16 : 18, lineHeight: 1, ...(narrow ? { maxWidth: PW - 8, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } : {}) }}>{st.length ? t(st.length === 1 ? 'rb.stack.one' : 'rb.stack', { n: st.length }) : t('rb.empty')}</span>;
    return (
      <div key={seat} style={{ position: 'absolute', left: x, top: y, width: PW, height: PH, zIndex: lift === seat ? 25 : 5, background: 'rgba(0,0,0,0.55)',
        boxShadow: `0 0 0 2px ${seat === v.me ? 'var(--yellow)' : '#000'}`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: narrow ? 2 : 6, padding: '6px 4px' }}>
        <span className={`tag ${active ? 'tag--turn' : ''}`} style={{ maxWidth: PW - 8, overflow: 'hidden', textOverflow: 'ellipsis', fontSize: g.tall ? 18 : 20 }}>
          {active ? '▶ ' : ''}{name(seat)}
        </span>
        <div style={{ display: 'flex', alignItems: 'center', gap: g.tall ? 8 : 10 }}>
          <div data-rb-stack={seat} style={{ position: 'relative', width: tw, height: th }}>
            {st.length > 1 && <Tile n={st[st.length - 2]} w={tw} x={3} y={-3} z={1} />}
            {top !== null
              ? <Tile key={`top${top}`} n={top} w={tw} x={0} y={0} z={2} hot={!!steal && myTurn} onClick={steal ? claimable(steal) : undefined}
                  label={steal ? t('rb.steal', { n: top, name: name(seat) }) : tileLabel(top)} />
              : <div className="slot" style={{ position: 'absolute', inset: 0, opacity: 0.4 }} />}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontFamily: 'var(--pix)', fontSize: 14, color: 'var(--yellow)' }}>
              {board.scores[seat]} <RabbitIcon px={2} />
            </span>
            {!narrow && count}
          </div>
        </div>
        {narrow && count}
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
  const rolling = v.turn === v.me ? t('rb.st.youRolling') : t('rb.st.rolling', { name: name(v.turn) });
  if (v.phase === 'end') status = spinning ? rolling : ev();
  else if (v.phase === 'over') status = ev();
  else if (myTurn) status = v.rolled ? t('rb.st.keep') : !v.kept.length ? t('rb.st.roll') : v.canRoll ? t('rb.st.decide') : t('rb.st.mustTake');
  else status = rolling;

  const res = m.result;
  const outcome: 'win' | 'loss' | 'draw' = !res ? 'draw' : res.winners.length !== 1 ? (res.winners.includes(v.me) || !res.winners.length ? 'draw' : 'loss') : res.winners[0] === v.me ? 'win' : 'loss';
  const detail = res ? (
    <>
      {res.winners.length === 1 && res.winners[0] !== v.me && <p style={{ margin: '0 0 8px' }}>{t('result.winner', { name: name(res.winners[0]) })}</p>}
      <p style={{ margin: 0 }}>{order.map((s) => t('rb.result', { name: name(s), s: t('rb.score', { n: v.scores[s] }) })).join(' · ')}</p>
    </>
  ) : null;

  const zoneLabel = (z: Box, text: string) => (
    <span className="pix" style={{ position: 'absolute', left: z.x + 12, top: z.y + 10, fontSize: g.tall ? 10 : 9, color: '#9CFFB5', zIndex: 4 }}>{text}</span>
  );

  return (
    <div ref={root} className={g.tall ? 'table--rect table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Rabbits" accent="var(--yellow)">
        <span className="pix" style={{ position: 'absolute', left: 0, right: 0, top: g.grillY - 22, textAlign: 'center', fontSize: g.tall ? 10 : 9, color: '#9CFFB5', zIndex: 4 }}>{t('rb.middle')}</span>
        {grill}

        <div className="slot" style={{ position: 'absolute', left: RZ.x, top: RZ.y, width: RZ.w, height: RZ.h, opacity: 0.5 }} />
        {zoneLabel(RZ, t('rb.table'))}
        {rolledDice}
        {busted && (
          <div className="anim-fade" style={{ position: 'absolute', left: RZ.x, top: RZ.y + 18, width: RZ.w, textAlign: 'center', zIndex: 30 }}>
            <span className="pix" style={{ fontSize: 30, color: 'var(--red)', textShadow: '3px 3px 0 #000', background: 'rgba(0,0,0,0.6)', padding: '6px 12px' }}>{t('rb.bust')}</span>
          </div>
        )}

        <div className="slot" style={{ position: 'absolute', left: KZ.x, top: KZ.y, width: KZ.w, height: KZ.h, opacity: 0.5 }} />
        {zoneLabel(KZ, t('rb.aside'))}
        {keptDice}
        <div style={{ position: 'absolute', left: KZ.x + 14, top: KZ.y + KZ.h - g.keptFoot, width: KZ.w - 28, zIndex: 6, display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span className="pix" style={{ fontSize: 14, color: 'var(--yellow)', textShadow: '2px 2px 0 #000' }}>{t('rb.sum', { n: v.sum })}</span>
          <span className="tag" style={{ fontSize: 20, color: rabbit ? 'var(--green)' : v.kept.length ? 'var(--red)' : 'var(--grey)' }}>
            {rabbit ? t('rb.hasRabbit') : t('rb.needRabbit')}
          </span>
        </div>
        <span className="tag" style={{ position: 'absolute', ...(g.tall ? { right: W - KZ.x - KZ.w + 8 } : { left: KZ.x + KZ.w - 140 }), top: KZ.y + 6, zIndex: 6, background: 'transparent', color: '#9CFFB5', fontSize: 20 }}>
          {t(v.diceLeft === 1 ? 'rb.left.one' : 'rb.left', { n: v.diceLeft })}
        </span>

        {actions}
        {panels}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
      </div>
    </div>
  );
}
