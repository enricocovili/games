import { useEffect, useRef, useState } from 'react';
import { lighthouseRules, type LighthouseAction, type LighthouseView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay, Seat } from '../../ui/Chrome';
import { sfx } from '../../lib/sfx';
import { CardShell, LAMP_COLOR, LampIcon, LightBack, LightCard, SHIP_NAMES, ShipFace, StormFace, Tower } from './art';
import './strings';

const W = 1120, H = 600;
const CW = 76, CH = Math.round(CW * 1.4); // my hand
const SW = 136, SH = 176; // ship cards
const BW = 48, BH = Math.round(BW * 1.4); // beam cards
const COLS = [400, 580, 760]; // ship column centres
const STW = 64, STH = 90; // storm cards
const TOWER_Y = 236, LAMP_Y = TOWER_Y + 4 * 7;

type Ev = LighthouseView['events'][number];

export function LighthouseTable({ m }: { m: MatchCtl<LighthouseView, LighthouseAction> }) {
  const { t } = useI18n();
  const v = m.view;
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
        <div key={`e${i}`} className="slot" style={{ position: 'absolute', left: cx - SW / 2, top: 36, width: SW, height: SH, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span className="pix muted" style={{ fontSize: 8 }}>{t('lh.empty')}</span>
        </div>
      );
    }
    const total = lighthouseRules.beamTotal(sh);
    const lit = lighthouseRules.beamLit(sh);
    const c = LAMP_COLOR[sh.lamp];
    const k = sh.beam.length;
    const step = k > 1 ? Math.min(30, (SW + 20 - BW) / (k - 1)) : 0;
    const bx0 = cx - (BW + step * (k - 1)) / 2;
    const target = one !== null;
    return (
      <div key={sh.id}>
        <CardShell w={SW} h={SH} x={cx - SW / 2} y={36} z={4} bg="#0B1440" highlight={target}
          onClick={() => { if (one) act({ type: 'play', card: one, ship: i }); }} disabled={!target}
          label={target ? t('lh.shineHere', { card: cardName(one!), ship: shipName(sh.id) }) : `${shipName(sh.id)} · ${t('lh.need', { lamp: lampName(sh.lamp), n: sh.need })} · ${sh.rocks}/3`}
          from={{ dx: 0, dy: -40 }}>
          <ShipFace ship={sh} w={SW} h={SH} />
        </CardShell>
        {sh.beam.map((b, j) => (
          <LightCard key={b} code={b} w={BW} x={bx0 + j * step} y={226} z={6 + j} label={cardName(b)} from={{ dx: 0, dy: 160 }} />
        ))}
        {k === 0 && <div className="slot" style={{ position: 'absolute', left: cx - BW / 2, top: 226, width: BW, height: BH, opacity: 0.6 }} />}
        <div style={{ position: 'absolute', left: cx, top: 226 + BH + 10, transform: 'translateX(-50%)', zIndex: 8, display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className="tag" style={{ fontSize: 20, lineHeight: '22px' }}>{t('lh.beam', { t: total, n: sh.need })}</span>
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
  const gap = n > 6 ? 80 : CW + 12;
  const hx0 = W / 2 - (n * gap - (gap - CW)) / 2 + 40;
  const hand = v.hand.map((c, i) => {
    const picked = sel.includes(c);
    return (
      <LightCard key={`h${c}`} code={c} w={CW} x={hx0 + i * gap} y={H - CH - 22 - (picked ? 14 : 0)} z={20}
        onClick={myTurn ? () => toggle(c) : undefined} disabled={!myTurn} selected={picked} label={cardName(c)} from={{ dx: 0, dy: 80 }} />
    );
  });

  /* ---------- teammates (top left) */
  const mates = Array.from({ length: v.n }, (_, s) => s).filter((s) => s !== v.me);
  const mateTags = mates.map((s, i) => (
    <div key={s} style={{ position: 'absolute', left: 108, top: 40 + i * 40, zIndex: 9, display: 'flex', alignItems: 'center', gap: 8 }}>
      <span className={`tag ${m.toAct.includes(s) ? 'tag--turn' : ''}`}>{m.toAct.includes(s) ? '▶ ' : ''}{name(s)}</span>
      <span style={{ display: 'flex' }}>{Array.from({ length: v.handCounts[s] }, (_, j) => <LightBack key={j} w={14} style={{ marginLeft: j ? -4 : 0 }} />)}</span>
    </div>
  ));

  /* ---------- right panel: storm + progress */
  const storms = v.lastStorm;
  const pip = (on: boolean, color: string, key: number) => (
    <span key={key} style={{ width: 14, height: 14, background: on ? color : 'transparent', boxShadow: `0 0 0 2px ${color}`, display: 'inline-block' }} />
  );
  const panelX = 872;
  const panel = (
    <>
      <div style={{ position: 'absolute', left: panelX, top: 40, zIndex: 5, lineHeight: 1, fontSize: 9 }}>
        <span className="pix" style={{ fontSize: 9, color: '#9CFFB5' }}>{t('lh.storm')}</span>
      </div>
      {storms.length === 0 && (
        <div className="slot" style={{ position: 'absolute', left: panelX, top: 60, width: STW, height: STH, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <span className="pix muted" style={{ fontSize: 7, textAlign: 'center', lineHeight: 1.5 }}>{t('lh.noStorm')}</span>
        </div>
      )}
      {storms.map((c, i) => (
        <CardShell key={`${v.round}-${c}`} w={STW} h={STH} x={panelX + i * (storms.length > 2 ? 58 : STW + 6)} y={60} z={5 + i} bg="#1A1030" label={`${stormTitle(c)}: ${stormDesc(c)}`} from={{ dx: 40, dy: 0 }}>
          <StormFace code={c} w={STW} h={STH} title={stormTitle(c)} />
        </CardShell>
      ))}
      {storms.length > 0 && (
        <p style={{ position: 'absolute', left: panelX, top: 60 + STH + 6, width: 190, margin: 0, fontSize: 19, lineHeight: 1.05, zIndex: 5, color: '#F2F2F2', textShadow: '2px 2px 0 #000' }}>
          {stormDesc(storms[storms.length - 1])}
        </p>
      )}
      <div style={{ position: 'absolute', left: panelX, top: 244, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="pix" style={{ fontSize: 9, color: '#9CFFB5' }}>{t('lh.docked')} {v.docked.length}/{lighthouseRules.GOAL}</span>
          <div style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>{Array.from({ length: lighthouseRules.GOAL }, (_, i) => pip(i < v.docked.length, '#39FF6A', i))}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <span className="pix" style={{ fontSize: 9, color: '#FFB0B0' }}>{t('lh.wrecks')} {v.wrecked.length}/{lighthouseRules.MAX_WRECKS}</span>
          <div style={{ display: 'flex', gap: 6, paddingLeft: 2 }}>{Array.from({ length: lighthouseRules.MAX_WRECKS }, (_, i) => pip(i < v.wrecked.length, '#FF4B4B', i))}</div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 0, marginTop: 4 }}>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: 21 }}>{t('lh.deck', { n: v.deckCount })}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: 21 }}>{t('lh.shipsLeft', { n: v.shipsLeft })}</span>
          <span className="tag" style={{ background: 'transparent', color: '#9CFFB5', padding: 0, fontSize: 21 }}>{t('lh.round', { n: v.round })}</span>
        </div>
      </div>
    </>
  );

  /* ---------- log (middle) */
  const logBox = log.length > 0 && (
    <div aria-live="off" style={{ position: 'absolute', left: COLS[0] - SW / 2, top: 352, width: COLS[2] - COLS[0] + SW, zIndex: 3, background: 'rgba(0,0,0,0.55)', padding: '4px 10px', boxShadow: '0 0 0 2px rgba(0,0,0,0.6)' }}>
      {log.map((l, i) => (
        <div key={`${i}-${l}`} style={{ fontSize: 19, lineHeight: 1.05, color: i === log.length - 1 ? '#FFD400' : '#C8C8C8', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{l}</div>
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
    <>
      <Felt w={W} h={H} label="Lighthouse" accent="var(--yellow)">
        <svg width={W} height={H} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden>
          <defs>
            <linearGradient id="lh-beam" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0" stopColor="#FFD400" stopOpacity={0.22} />
              <stop offset="0.75" stopColor="#FFD400" stopOpacity={0.06} />
              <stop offset="1" stopColor="#FFD400" stopOpacity={0} />
            </linearGradient>
          </defs>
          <polygon points={`151,${LAMP_Y} ${COLS[2] + 110},10 ${COLS[2] + 110},340`} fill="url(#lh-beam)" />
          <polygon points={`151,${LAMP_Y} ${COLS[2] + 60},100 ${COLS[2] + 60},240`} fill="url(#lh-beam)" />
        </svg>
        <div style={{ position: 'absolute', left: 102, top: TOWER_Y, zIndex: 2 }}><Tower px={7} /></div>
        {mateTags}
        {ships}
        {panel}
        {logBox}
        {hand}
        <Seat x={Math.max(70, hx0 - 170)} y={H - 72} name={name(v.me)} active={m.toAct.includes(v.me)} />
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {buttons}
      </div>
    </>
  );
}
