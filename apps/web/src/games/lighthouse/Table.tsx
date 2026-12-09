import { useEffect, useRef, useState } from 'react';
import { lighthouseRules, type LighthouseAction, type LighthouseView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import { CardShell, LAMP_COLOR, LampIcon, LightBack, LightCard, SHIP_NAMES, ShipFace, StormFace, Tower } from './art';
import './strings';

/**
 * Two stages: a wide one for desktops and landscape, a tall one (420×800) for portrait phones. The tall one stacks
 * keepers and the lighthouse in the top cap, the three ships across the middle, storm and progress under the
 * beams, then the log, and the hand above the bottom cap.
 */
const WIDE = {
  tall: false, W: 1120, H: 600,
  CW: 76, // my hand
  SW: 136, SH: 176, shipY: 36, // ship cards
  BW: 48, beamY: 226, beamStep: 30, beamFont: 20, // beam cards
  COLS: [400, 580, 760], // ship column centres
  STW: 64, STH: 90, // storm cards
  tower: { x: 102, y: 236, px: 7 },
  rays: (lx: number, ly: number) => [`${lx},${ly} 870,10 870,340`, `${lx},${ly} 820,100 820,240`],
  mate: (i: number) => ({ x: 108, y: 40 + i * 40 }), backW: 14,
  storm: { x: 872, y: 40, step: (k: number) => (k > 2 ? 58 : 64 + 6), descW: 190, font: 19 },
  progress: { x: 872, y: 244, gap: 10, pip: 14, font: 21, label: 9 },
  log: { x: 400 - 68, y: 352, w: 360 + 136, lines: 4, font: 19 },
  hand: (n: number) => {
    const gap = n > 6 ? 80 : 76 + 12;
    return { x0: 1120 / 2 - (n * gap - (gap - 76)) / 2 + 40, gap, y: 600 - Math.round(76 * 1.4) - 22 };
  },
  me: (hx0: number) => ({ x: Math.max(70, hx0 - 170), y: 600 - 72, center: false }),
};
const TALL: typeof WIDE = {
  tall: true, W: 420, H: 800,
  CW: 64,
  SW: 124, SH: 142, shipY: 146,
  BW: 40, beamY: 296, beamStep: 26, beamFont: 18,
  COLS: [76, 210, 344],
  STW: 56, STH: 78,
  tower: { x: 58, y: 66, px: 3 },
  rays: (lx: number, ly: number) => [`${lx},${ly} 410,120 410,300`, `${lx},${ly} 360,170 360,260`],
  mate: (i: number) => ({ x: 118, y: 30 + i * 34 }), backW: 12,
  storm: { x: 24, y: 398, step: (k: number) => (k > 2 ? 44 : 56 + 6), descW: 190, font: 17 },
  progress: { x: 236, y: 398, gap: 6, pip: 12, font: 18, label: 10 },
  log: { x: 28, y: 544, w: 364, lines: 3, font: 17 },
  hand: (n: number) => {
    const gap = Math.min(64 + 6, (344 - 64) / Math.max(1, n - 1));
    return { x0: 210 - ((n - 1) * gap + 64) / 2, gap, y: 618 };
  },
  me: () => ({ x: 210, y: 722, center: true }),
};

type Ev = LighthouseView['events'][number];

export function LighthouseTable({ m }: { m: MatchCtl<LighthouseView, LighthouseAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW, SW, SH, BW, COLS, STW, STH } = g;
  const CH = Math.round(CW * 1.4), BH = Math.round(BW * 1.4);
  const LAMP_X = g.tower.x + 7 * g.tower.px, LAMP_Y = g.tower.y + 4 * g.tower.px;
  const prev = useRef<LighthouseView | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);

  const name = (seat: number) => (v && seat === v.me ? t('common.you') : v?.names[seat] ?? '');
  const lampName = (l: string) => t(`lh.lamp.${l}`);
  const cardName = (c: string) => (c ? `${lampName(c[0])} ${lighthouseRules.valOf(c)}` : '');
  const shipName = (id: string) => SHIP_NAMES[id] ?? id;
  const stormTitle = (code: string) => {
    const k = lighthouseRules.stormKind(code);
    return k.length === 2 && k[0] === 'W' ? t('lh.st.Wc', { lamp: lampName(k[1]) }) : t(`lh.st.${k}`);
  };
  const stormDesc = (code: string) => {
    const k = lighthouseRules.stormKind(code);
    return k.length === 2 && k[0] === 'W' ? t('lh.std.Wc', { lamp: lampName(k[1]) }) : t(`lh.std.${k}`);
  };
  const evText = (e: Ev): string => {
    switch (e.kind) {
      case 'play': return t('lh.ev.play', { name: name(e.seat), card: cardName(e.card), ship: shipName(e.ship) });
      case 'give': return e.card ? t('lh.ev.give', { name: name(e.seat), card: cardName(e.card), to: name(e.to) }) : t('lh.ev.giveHidden', { name: name(e.seat), to: name(e.to) });
      case 'trade': return t('lh.ev.trade', { name: name(e.seat) });
      case 'pass': return t('lh.ev.pass', { name: name(e.seat) });
      case 'dock': return t('lh.ev.dock', { ship: shipName(e.ship) });
      case 'wreck': return t('lh.ev.wreck', { ship: shipName(e.ship) });
      case 'storm': {
        const extra = e.blown.length ? ` · ${t('lh.ev.blown', { n: e.blown.length })}` : e.moved.length ? ` · ${t('lh.ev.moved', { n: e.moved.length })}` : '';
        const k = lighthouseRules.stormKind(e.card);
        const what = k.length === 2 && k[0] === 'W' ? `${stormTitle(e.card)} · ${lampName(k[1])}` : stormTitle(e.card);
        return `${t('lh.storm')}: ${what}${extra}`;
      }
    }
  };

  useEffect(() => {
    const p = prev.current;
    if (!v) return;
    let fresh: Ev[] = v.events;
    const restarted = !p || v.round < p.round || v.docked.length < p.docked.length || v.wrecked.length < p.wrecked.length;
    if (restarted) {
      sfx('shuffle');
      sfx('deal', [700, 820, 940, 1060, 1180]);
      setLog([]);
      setSel([]);
      fresh = [];
    } else {
      const pj = p.events.map((e) => JSON.stringify(e));
      if (v.events.length >= p.events.length && pj.every((x, i) => x === JSON.stringify(v.events[i]))) fresh = v.events.slice(p.events.length);
      if (fresh.length) setLog((l) => [...l, ...fresh.map(evText)].slice(-4));
      for (const e of fresh) {
        if (e.kind === 'play') sfx('play');
        if (e.kind === 'dock') sfx('select');
        if (e.kind === 'wreck') sfx('back');
        if (e.kind === 'storm') sfx('chip');
        if (e.kind === 'give' || e.kind === 'trade') sfx('deal', [0]);
      }
      if (v.hand.length > p.hand.length && !fresh.some((e) => e.kind === 'give')) sfx('deal', [180]);
    }
    setSel((s) => s.filter((c) => v.hand.includes(c)));
    prev.current = v;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [m.tick, v]);

  if (!v) return null;
  const myTurn = m.myTurn && v.phase === 'play';
  const toggle = (c: string) => {
    sfx('move');
    setSel((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c].slice(-2)));
  };
  const act = (a: LighthouseAction) => { setSel([]); m.act(a); };
  const one = myTurn && sel.length === 1 ? sel[0] : null;

  /* ---------- ships and beams */
  const ships = v.ships.map((sh, i) => {
    const cx = COLS[i];
    if (!sh) {
      return (
        <div key={`e${i}`} className="slot" style={{ position: 'absolute', left: cx - SW / 2, top: g.shipY, width: SW, height: SH, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span className="pix muted" style={{ fontSize: 8 }}>{t('lh.empty')}</span>
        </div>
      );
    }
    const total = lighthouseRules.beamTotal(sh);
    const lit = lighthouseRules.beamLit(sh);
    const c = LAMP_COLOR[sh.lamp];
    const k = sh.beam.length;
    const step = k > 1 ? Math.min(g.beamStep, (SW + (g.tall ? 8 : 20) - BW) / (k - 1)) : 0;
    const bx0 = cx - (BW + step * (k - 1)) / 2;
    const target = one !== null;
    return (
      <div key={sh.id}>
        <CardShell w={SW} h={SH} x={cx - SW / 2} y={g.shipY} z={4} bg="#0B1440" highlight={target}
          onClick={() => { if (one) act({ type: 'play', card: one, ship: i }); }} disabled={!target}
          label={target ? t('lh.shineHere', { card: cardName(one!), ship: shipName(sh.id) }) : `${shipName(sh.id)} · ${t('lh.need', { lamp: lampName(sh.lamp), n: sh.need })} · ${sh.rocks}/3`}
          from={{ dx: 0, dy: -40 }}>
          <ShipFace ship={sh} w={SW} h={SH} />
        </CardShell>
        {sh.beam.map((b, j) => (
          <LightCard key={b} code={b} w={BW} x={bx0 + j * step} y={g.beamY} z={6 + j} label={cardName(b)} from={{ dx: 0, dy: 160 }} />
        ))}
        {k === 0 && <div className="slot" style={{ position: 'absolute', left: cx - BW / 2, top: g.beamY, width: BW, height: BH, opacity: 0.6 }} />}
        <div style={{ position: 'absolute', left: cx, top: g.beamY + BH + 10, transform: 'translateX(-50%)', zIndex: 8, display: 'flex', gap: g.tall ? 4 : 6, alignItems: 'center' }}>
          <span className="tag" style={{ fontSize: g.beamFont, lineHeight: '22px', ...(g.tall ? { padding: '0 4px' } : {}) }}>{t('lh.beam', { t: total, n: sh.need })}</span>
          <span className="tag" title={lit ? t('lh.lit', { lamp: lampName(sh.lamp) }) : t('lh.dark', { lamp: lampName(sh.lamp) })}
            style={{ padding: '2px 4px', background: lit ? c : '#000', boxShadow: `0 0 0 2px ${c}`, display: 'flex' }}>
            <LampIcon color={lit ? '#000' : c} px={2} />
            <span className="sr-only">{lit ? t('lh.lit', { lamp: lampName(sh.lamp) }) : t('lh.dark', { lamp: lampName(sh.lamp) })}</span>
          </span>
        </div>
      </div>
    );
  });

  /* ---------- my hand */
  const n = v.hand.length;
  const { x0: hx0, gap, y: handY } = g.hand(n);
  const hand = v.hand.map((c, i) => {
    const picked = sel.includes(c);
    return (
      <LightCard key={`h${c}`} code={c} w={CW} x={hx0 + i * gap} y={handY - (picked ? 14 : 0)} z={20}
        onClick={myTurn ? () => toggle(c) : undefined} disabled={!myTurn} selected={picked} label={cardName(c)} from={{ dx: 0, dy: 80 }} />
    );
  });

  /* ---------- teammates (top left) */
  const mates = Array.from({ length: v.n }, (_, s) => s).filter((s) => s !== v.me);
  const mateTags = mates.map((s, i) => (
    <div key={s} style={{ position: 'absolute', left: g.mate(i).x, top: g.mate(i).y, zIndex: 9, display: 'flex', alignItems: 'center', gap: 8 }}>
      <span className={`tag ${m.toAct.includes(s) ? 'tag--turn' : ''}`}>{m.toAct.includes(s) ? '▶ ' : ''}{name(s)}</span>
      <span style={{ display: 'flex' }}>{Array.from({ length: v.handCounts[s] }, (_, j) => <LightBack key={j} w={g.backW} style={{ marginLeft: j ? -4 : 0 }} />)}</span>
    </div>
  ));

  /* ---------- right panel: storm + progress */
  const storms = v.lastStorm;
  const pip = (on: boolean, color: string, key: number) => (
    <span key={key} style={{ width: g.progress.pip, height: g.progress.pip, background: on ? color : 'transparent', boxShadow: `0 0 0 2px ${color}`, display: 'inline-block' }} />
  );
  const { x: panelX, y: stormY } = g.storm, P = g.progress;
  const panel = (
    <>
      <div style={{ position: 'absolute', left: panelX, top: stormY, zIndex: 5, lineHeight: 1, fontSize: 9 }}>
        <span className="pix" style={{ fontSize: P.label, color: '#9CFFB5' }}>{t('lh.storm')}</span>
      </div>
      {storms.length === 0 && (
        <div className="slot" style={{ position: 'absolute', left: panelX, top: stormY + 20, width: STW, height: STH, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span className="pix muted" style={{ fontSize: 7, textAlign: 'center', lineHeight: 1.5 }}>{t('lh.noStorm')}</span>
        </div>
      )}
      {storms.map((c, i) => (
        <CardShell key={`${v.round}-${c}`} w={STW} h={STH} x={panelX + i * g.storm.step(storms.length)} y={stormY + 20} z={5 + i} bg="#1A1030" label={`${stormTitle(c)}: ${stormDesc(c)}`} from={{ dx: 40, dy: 0 }}>
          <StormFace code={c} w={STW} h={STH} title={stormTitle(c)} />
        </CardShell>
      ))}
      {storms.length > 0 && (
        <p style={{ position: 'absolute', left: panelX, top: stormY + 20 + STH + 6, width: g.storm.descW, margin: 0, fontSize: g.storm.font, lineHeight: 1.05, zIndex: 5, color: '#F2F2F2', textShadow: '2px 2px 0 #000' }}>
          {stormDesc(storms[storms.length - 1])}
        </p>
      )}
      <div style={{ position: 'absolute', left: P.x, top: P.y, zIndex: 5, display: 'flex', flexDirection: 'column', gap: P.gap }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="pix" style={{ fontSize: P.label, color: '#9CFFB5' }}>{t('lh.docked')} {v.docked.length}/{lighthouseRules.GOAL}</span>
          <div style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>{Array.from({ length: lighthouseRules.GOAL }, (_, i) => pip(i < v.docked.length, '#39FF6A', i))}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="pix" style={{ fontSize: P.label, color: '#FFB0B0' }}>{t('lh.wrecks')} {v.wrecked.length}/{lighthouseRules.MAX_WRECKS}</span>
          <div style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>{Array.from({ length: lighthouseRules.MAX_WRECKS }, (_, i) => pip(i < v.wrecked.length, '#FF4B4B', i))}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0, marginTop: g.tall ? 2 : 4 }}>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: P.font, ...(g.tall ? { lineHeight: 1 } : {}) }}>{t('lh.deck', { n: v.deckCount })}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: P.font, ...(g.tall ? { lineHeight: 1 } : {}) }}>{t('lh.shipsLeft', { n: v.shipsLeft })}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: P.font, ...(g.tall ? { lineHeight: 1 } : {}) }}>{t('lh.round', { n: v.round })}</span>
        </div>
      </div>
    </>
  );

  /* ---------- log (middle) */
  const L = g.log;
  const logBox = log.length > 0 && (
    <div aria-live="off" style={{ position: 'absolute', left: L.x, top: L.y, width: L.w, zIndex: 3, background: 'rgba(0,0,0,0.55)', padding: '4px 10px', boxShadow: '0 0 0 2px rgba(0,0,0,0.6)' }}>
      {log.slice(-L.lines).map((l, i, shown) => (
        <div key={`${i}-${l}`} style={{ fontSize: L.font, lineHeight: 1.05, color: i === shown.length - 1 ? '#FFD400' : '#C8C8C8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</div>
      ))}
    </div>
  );

  /* ---------- status + buttons */
  let status: string;
  if (v.phase === 'storm') status = t('lh.storming');
  else if (v.phase === 'over') status = v.outcome === 'win' ? t('result.coopWin') : t('result.lose');
  else if (myTurn) status = sel.length === 2 ? t('lh.picked2') : sel.length === 1 ? t('lh.picked') : t('lh.pick');
  else status = t('lh.wait', { name: name(m.toAct[0] ?? v.turn) });

  const buttons = myTurn && (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      {one && mates.map((s) => (
        <button key={s} type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => { sfx('select'); act({ type: 'give', card: one, to: s }); }}>
          {t('lh.give', { name: name(s) })}
        </button>
      ))}
      {sel.length === 2 && (
        <button type="button" className="btn btn--fill" disabled={v.deckCount === 0} onClick={() => { sfx('select'); act({ type: 'trade', cards: sel }); }}>{t('lh.trade')}</button>
      )}
      {sel.length > 0 && <button type="button" className="btn" style={{ ['--c' as string]: 'var(--grey)' }} onClick={() => { sfx('back'); setSel([]); }}>{t('lh.clear')}</button>}
      {v.hand.length === 0 && <button type="button" className="btn btn--fill" onClick={() => act({ type: 'pass' })}>{t('lh.pass')}</button>}
    </div>
  );

  const res = m.result;
  const outcome = res?.coopWin ? 'coopWin' : 'loss';
  const detail = res ? (res.coopWin ? t('lh.win', { d: v.docked.length, w: v.wrecked.length }) : v.outcome === 'dark' ? t('lh.lostDark') : t('lh.lostWrecks')) : '';

  return (
    <div className={g.tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Lighthouse" accent="var(--yellow)">
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden>
          <defs>
            <linearGradient id="lh-beam" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#FFD400" stopOpacity={0.22} />
              <stop offset="0.75" stopColor="#FFD400" stopOpacity={0.06} />
              <stop offset="1" stopColor="#FFD400" stopOpacity={0} />
            </linearGradient>
          </defs>
          {g.rays(LAMP_X, LAMP_Y).map((pts) => <polygon key={pts} points={pts} fill="url(#lh-beam)" />)}
        </svg>
        <div style={{ position: 'absolute', left: g.tower.x, top: g.tower.y, zIndex: 2 }}><Tower px={g.tower.px} /></div>
        {mateTags}
        {ships}
        {panel}
        {logBox}
        {hand}
        <Seat {...g.me(hx0)} name={name(v.me)} active={m.toAct.includes(v.me)} />
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {buttons}
      </div>
    </div>
  );
}
