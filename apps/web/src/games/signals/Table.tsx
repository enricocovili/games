import { useEffect, useRef } from 'react';
import { signalsRules, type SignalsAction, type SignalsView } from '@enri-games/engine';
import { MatchCtl } from '../match';
import { useI18n } from '../../i18n';
import { Felt, ResultOverlay } from '../../ui/Chrome';
import { useTallStage } from '../../ui/tableScale';
import { sfx } from '../../lib/sfx';
import { CardShell } from '../lighthouse/art';
import { Pix, BigNum } from '../lighthouse/pix';
import './strings';

type Lantern = signalsRules.Lantern;

/**
 * Two stages: a wide one for desktops and landscape, a tall one (400×780) for portrait phones: the other seats
 * around the top cap, the target in the middle, my lantern between the two tracks, my hand above the bottom cap
 * and the band legend in it.
 */
const WIDE = {
  tall: false, W: 1120, H: 600,
  CW: 76, PW: 56, // hand and played cards
  block: 200, lanternPx: 4,
  /** Centre of each other seat's block, by number of other players. */
  spots: (k: number): [number, number][] => {
    if (k === 1) return [[560, 34]];
    if (k === 2) return [[300, 60], [820, 60]];
    if (k === 3) return [[200, 190], [560, 22], [920, 190]];
    return [[190, 210], [400, 30], [720, 30], [930, 210]];
  },
  centre: (k: number) => ({ w: 300, y: k <= 2 ? 178 : 168 }),
  me: { y: 336 },
  voyages: { x: 92, y: 440, pip: 30, gap: 6 },
  hull: { x: 1120 - 250, y: 440, pip: 34, gap: 8 },
  legend: { x: 1120 - 262, y: 396 },
  label: 9,
  hand: { gap: 12, bottom: 20 },
};
const TALL: typeof WIDE = {
  tall: true, W: 400, H: 780,
  CW: 64, PW: 52,
  block: 170, lanternPx: 4,
  // seats go round the top cap clockwise from my left, as on the wide table
  spots: (k: number): [number, number][] => {
    if (k === 1) return [[200, 36]];
    if (k === 2) return [[112, 72], [288, 72]];
    if (k === 3) return [[96, 150], [200, 22], [304, 150]];
    return [[92, 196], [120, 70], [280, 70], [308, 196]];
  },
  centre: (k: number) => ({ w: 280, y: [230, 230, 248, 288, 310][k] ?? 310 }),
  me: { y: 462 },
  voyages: { x: 22, y: 470, pip: 26, gap: 4 },
  hull: { x: 270, y: 470, pip: 30, gap: 6 },
  legend: { x: -1, y: 696 }, // x < 0: centred
  label: 10,
  hand: { gap: 6, bottom: 104 },
};
const NIGHT = '#0D1326';

export const BAND_COLOR: Record<Lantern, string> = { red: '#FF4B4B', amber: '#FFB000', green: '#39FF6A' };
const INK: Record<Lantern, string> = { red: '#C81E1E', amber: '#B86A00', green: '#16803A' };

const lanternRows = ['...HHHH...', '..H....H..', '..H....H..', 'KKKKKKKKKK', '.KLLLLLLK.', '.KLWLLLLK.', '.KLWLLLLK.', '.KLLLLLLK.', '.KLLLLLLK.', '.KLLLLLLK.', 'KKKKKKKKKK', '...KKKK...'];
const cloudRows = ['....CCCC....', '..CCCCCCCC..', '.CCCcCCCCCC.', 'CCCCCCCcCCCC', 'CcCCCCCCCCCC', '.CCCCCCCCCC.', '..cc....cc..'];
const shipRows = ['....F....', '....M....', '...SMS...', '..SSMSS..', '.SSSMSSS.', '....M....', 'HHHHHHHHH', '.HHHHHHH.'];

/** Lantern token. state: a colour, 'hidden' (raised, not yet shown), 'fog', or null (not raised). */
function LanternToken({ state, px = 4, label }: { state: Lantern | 'hidden' | 'fog' | null; px?: number; label: string }) {
  const w = 10 * px, h = 12 * px;
  if (state === 'fog') {
    return (
      <div role="img" aria-label={label} style={{ width: w + 8, height: h, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Pix rows={cloudRows} pal={{ C: '#C8CCD8', c: '#8A8F9E' }} px={px} />
      </div>
    );
  }
  const col = state && state !== 'hidden' ? BAND_COLOR[state] : '#2A2E3A';
  return (
    <div role="img" aria-label={label} style={{ position: 'relative', width: w, height: h, filter: state && state !== 'hidden' ? `drop-shadow(0 0 10px ${col})` : undefined, opacity: state ? 1 : 0.45 }}>
      <Pix rows={lanternRows} px={px} pal={{ H: '#A0A0A0', K: '#A0A0A0', L: col, W: state && state !== 'hidden' ? '#FFFFFF' : '#3A3E4A' }} />
      {state === 'hidden' && <span style={{ position: 'absolute', left: 0, right: 0, top: h * 0.36, textAlign: 'center', fontFamily: 'var(--pix)', fontSize: px * 3, color: '#FFD400' }}>?</span>}
    </div>
  );
}

function numFace(code: string, w: number, h: number) {
  const v = signalsRules.valOf(code);
  const b = signalsRules.bandOf(v);
  const c = BAND_COLOR[b];
  const s = w / 76;
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#F2EBD9' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 14 * s, background: c }} />
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 14 * s, background: c }} />
      <span style={{ position: 'absolute', left: 5 * s, top: 20 * s, fontFamily: 'var(--pix)', fontSize: Math.max(7, 9 * s), lineHeight: 1, color: INK[b] }}>{v}</span>
      <div style={{ position: 'absolute', left: 0, right: 0, top: '50%', transform: 'translateY(-50%)', textAlign: 'center' }}>
        <BigNum n={v} size={Math.round((v >= 10 ? 26 : 32) * s)} color={INK[b]} shadow={`${c}88`} />
      </div>
      <div style={{ position: 'absolute', left: 0, right: 0, bottom: 18 * s, display: 'flex', justifyContent: 'center', gap: 2 * s }}>
        {Array.from({ length: b === 'red' ? 1 : b === 'amber' ? 2 : 3 }, (_, i) => <span key={i} style={{ width: 6 * s, height: 6 * s, background: INK[b] }} />)}
      </div>
    </div>
  );
}

function NumCard(p: { code: string | null; w: number; x?: number; y?: number; z?: number; onClick?: () => void; disabled?: boolean; dim?: boolean; label?: string; from?: { dx: number; dy: number } }) {
  const h = Math.round(p.w * 1.4);
  if (!p.code) {
    const { code: _c, ...rest } = p;
    return (
      <CardShell {...rest} h={h} bg={NIGHT}>
        <div style={{ position: 'absolute', inset: 0, boxShadow: 'inset 0 0 0 3px #FFD400, inset 0 0 0 6px #0D1326, inset 0 0 0 7px #FFD40066', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <Pix rows={lanternRows} px={Math.max(2, Math.round(p.w / 22))} pal={{ H: '#8A8F9E', K: '#8A8F9E', L: '#FFD400', W: '#FFFFFF' }} />
        </div>
      </CardShell>
    );
  }
  const { code, ...rest } = p;
  return <CardShell {...rest} h={h} bg="#F2EBD9">{numFace(code, p.w, h)}</CardShell>;
}

export function SignalsTable({ m }: { m: MatchCtl<SignalsView, SignalsAction> }) {
  const { t } = useI18n();
  const v = m.view;
  const g = useTallStage(WIDE, TALL) ? TALL : WIDE;
  const { W, H, CW, PW } = g;
  const CH = Math.round(CW * 1.4), PH = Math.round(PW * 1.4);
  const prev = useRef<SignalsView | null>(null);

  useEffect(() => {
    const p = prev.current;
    if (v && p && v.voyage >= p.voyage && !(v.voyage === 1 && p.voyage > 1)) {
      const r = (x: SignalsView) => x.ready.filter(Boolean).length;
      if (v.phase === p.phase && r(v) > r(p)) sfx(v.phase === 'lantern' ? 'chip' : 'play');
      if (v.phase === 'card' && p.phase === 'lantern') sfx('move');
      if (v.phase === 'reveal' && p.phase !== 'reveal') sfx(v.last?.success ? 'select' : 'back');
      if (v.voyage > p.voyage) sfx('deal', [0, 120]);
    } else if (v) {
      sfx('shuffle');
      sfx('deal', [700, 820, 940, 1060, 1180]);
    }
    prev.current = v;
  }, [m.tick, v]);

  if (!v) return null;
  const name = (seat: number) => (seat === v.me ? t('common.you') : v.names[seat]);
  const bandName = (l: Lantern) => t(`sg.${l}`);
  const reveal = (v.phase === 'reveal' || v.phase === 'over') && v.last ? v.last : null;
  const others = Array.from({ length: v.n }, (_, s) => (v.me + 1 + s) % v.n).slice(0, v.n - 1);
  const spots = g.spots(others.length);

  const lanternState = (seat: number): Lantern | 'hidden' | 'fog' | null => {
    if (reveal) return reveal.lanterns[seat];
    const l = v.lanterns[seat];
    if (l) return l;
    if (v.phase === 'lantern' && v.ready[seat]) return 'hidden';
    return null;
  };
  const lanternLabel = (seat: number) => {
    const st = lanternState(seat);
    const l = st === 'fog' ? t('sg.fogLantern') : st === 'hidden' ? t('sg.hiddenLantern') : st ? bandName(st) : t('sg.noLantern');
    return t('sg.lanternOf', { name: name(seat), l });
  };
  const pickOf = (seat: number): { code: string | null; shown: boolean } | null => {
    if (reveal) return { code: reveal.cards[seat], shown: true };
    if (seat === v.me && v.myPick) return { code: v.myPick, shown: true };
    if (v.phase === 'card' && v.ready[seat]) return { code: null, shown: false };
    return null;
  };

  const acting = (seat: number) => m.toAct.includes(seat);
  const block = (seat: number, cx: number, top: number) => {
    const pk = pickOf(seat);
    const st = acting(seat) ? t('sg.thinking') : v.phase === 'lantern' || v.phase === 'card' ? t('sg.ready') : '';
    return (
      <div key={seat} style={{ position: 'absolute', left: cx - g.block / 2, top, width: g.block, zIndex: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <span className={`tag ${acting(seat) ? 'tag--turn' : ''}`}>{acting(seat) ? '▶ ' : ''}{name(seat)}</span>
          {st && <span className="tag" title={g.tall ? st : undefined} style={{ background: 'transparent', color: acting(seat) ? '#C8C8C8' : '#9CFFB5', padding: 0 }}>{acting(seat) ? '…' : '✓'}{g.tall ? <span className="sr-only"> {st}</span> : ` ${st}`}</span>}
        </div>
        <div style={{ display: 'flex', gap: 14, alignItems: 'center', height: PH }}>
          <LanternToken state={lanternState(seat)} label={lanternLabel(seat)} px={g.lanternPx} />
          {pk ? (
            <NumCard key={`${v.voyage}-${pk.code ?? 'back'}`} code={pk.shown ? pk.code : null} w={PW} label={pk.shown && pk.code ? String(signalsRules.valOf(pk.code)) : undefined} from={{ dx: 0, dy: seat === v.me ? 60 : -30 }} />
          ) : (
            <div className="slot" style={{ width: PW, height: PH }} />
          )}
        </div>
      </div>
    );
  };

  /* ---------- centre: target */
  const resultLine = reveal ? `${reveal.cards.map((c) => signalsRules.valOf(c)).join(' + ')} = ${reveal.sum}` : '';
  const cbox = g.centre(others.length);
  const centre = (
    <div style={{ position: 'absolute', left: W / 2 - cbox.w / 2, top: cbox.y, width: cbox.w, zIndex: 4, background: 'rgba(0,0,0,0.82)', boxShadow: '0 0 0 3px #F2F2F2, 0 0 0 6px #000, 0 0 0 9px var(--cyan)', padding: '10px 12px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span className="pix" style={{ fontSize: 9, color: 'var(--cyan)' }}>{t('sg.voyage', { n: v.voyage })}</span>
        {v.foggy && <span className="pix" style={{ fontSize: 9, color: '#000', background: '#C8CCD8', padding: '2px 4px' }}>{t('sg.fog')}</span>}
      </div>
      <div style={{ display: 'flex', alignItems: 'baseline', gap: 12 }}>
        <span className="pix" style={{ fontSize: 9, color: '#9CFFB5' }}>{t('sg.target')}</span>
        <BigNum n={reveal ? reveal.target : v.target} size={40} color="#FFD400" shadow="#FF3EA5" />
        <span className="pix" style={{ fontSize: 14, color: '#F2F2F2' }}>±{reveal ? reveal.tolerance : v.tolerance}</span>
      </div>
      {reveal ? (
        <>
          <span style={{ fontSize: 24, lineHeight: 1 }}>{resultLine}</span>
          <span className="pix" style={{ fontSize: 13, color: reveal.success ? '#39FF6A' : '#FF4B4B', animation: 'a-blink 0.3s steps(1) 0s 4' }}>{reveal.success ? t('sg.success') : t('sg.fail')}</span>
        </>
      ) : (
        <span style={{ fontSize: 20, lineHeight: 1, color: '#C8C8C8' }}>{v.fogged >= 0 ? t('sg.fogNote') : t('sg.deck', { n: v.deckCount })}</span>
      )}
    </div>
  );

  /* ---------- tracks */
  const VY = g.voyages, HL = g.hull;
  const tracks = (
    <>
      <div style={{ position: 'absolute', left: VY.x, top: VY.y, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="pix" style={{ fontSize: g.label, color: '#9CFFB5' }}>{t('sg.voyages')} {v.successes}/{signalsRules.GOAL}</span>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(4, ${VY.pip}px)`, gap: VY.gap }}>
          {Array.from({ length: signalsRules.GOAL }, (_, i) => (
            <span key={i} style={{ width: VY.pip, height: 26, display: 'flex', alignItems: 'center', justifyContent: 'center', background: i < v.successes ? '#0B1440' : 'rgba(0,0,0,0.35)', boxShadow: `0 0 0 2px ${i < v.successes ? '#39FF6A' : '#2E7A4A'}` }}>
              {i < v.successes && <Pix rows={shipRows} px={2} pal={{ F: '#FFD400', M: '#7A4A22', S: '#F2EBD9', H: '#8B4A1C' }} />}
            </span>
          ))}
        </div>
      </div>
      <div style={{ position: 'absolute', left: HL.x, top: HL.y, zIndex: 5, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <span className="pix" style={{ fontSize: g.label, color: '#FFB0B0' }}>{t('sg.hull')} {signalsRules.MAX_DAMAGE - v.damage}/{signalsRules.MAX_DAMAGE}</span>
        <div style={{ display: 'flex', gap: HL.gap }}>
          {Array.from({ length: signalsRules.MAX_DAMAGE }, (_, i) => {
            const broken = i >= signalsRules.MAX_DAMAGE - v.damage;
            return <span key={i} style={{ width: HL.pip, height: 18, background: broken ? 'transparent' : '#8B4A1C', boxShadow: `0 0 0 2px ${broken ? '#FF4B4B' : '#F2EBD9'}`, backgroundImage: broken ? 'repeating-linear-gradient(45deg, #FF4B4B 0 3px, transparent 3px 8px)' : undefined }} />;
          })}
        </div>
      </div>
    </>
  );

  const legend = (
    <div aria-hidden style={{ position: 'absolute', ...(g.legend.x < 0 ? { left: 0, right: 0, justifyContent: 'center' } : { left: g.legend.x }), top: g.legend.y, zIndex: 5, display: 'flex', gap: 10, alignItems: 'center' }}>
      {signalsRules.LANTERNS.map((l) => (
        <span key={l} style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
          <Pix rows={lanternRows} px={2} pal={{ H: '#A0A0A0', K: '#A0A0A0', L: BAND_COLOR[l], W: '#FFFFFF' }} />
          <span style={{ fontSize: 20, color: BAND_COLOR[l], textShadow: '2px 2px 0 #000' }}>{t(`sg.band.${l}`)}</span>
        </span>
      ))}
    </div>
  );

  /* ---------- my hand */
  const canPlay = v.phase === 'card' && m.myTurn;
  const n = v.hand.length;
  const gap = CW + g.hand.gap;
  const hx0 = W / 2 - (n * gap - g.hand.gap) / 2;
  const hand = v.hand.map((c, i) => {
    const ok = canPlay && v.allowed.includes(c);
    return (
      <NumCard key={`h${c}`} code={c} w={CW} x={hx0 + i * gap} y={H - CH - g.hand.bottom} z={20} onClick={canPlay ? () => m.act({ card: c }) : undefined}
        disabled={!ok} dim={canPlay && !ok} label={String(signalsRules.valOf(c))} from={{ dx: 0, dy: 80 }} />
    );
  });

  /* ---------- status */
  const waitingNames = m.toAct.filter((s) => s !== v.me).map(name).join(', ');
  let status: string;
  if (reveal) status = `${reveal.success ? t('sg.success') : t('sg.fail')} ${t('sg.sum', { sum: reveal.sum, target: reveal.target, tol: reveal.tolerance })}`;
  else if (v.phase === 'lantern') status = m.myTurn ? t('sg.raise') : t('sg.raised', { names: waitingNames });
  else if (m.myTurn) {
    const own = v.lanterns[v.me];
    status = own && own !== 'fog' && v.hand.some((c) => signalsRules.inBand(c, own)) ? t('sg.play') : t('sg.playAny');
  } else status = t('sg.played', { names: waitingNames });

  const buttons = v.phase === 'lantern' && m.myTurn && (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
      {signalsRules.LANTERNS.map((l) => (
        <button key={l} type="button" className="btn" style={{ ['--c' as string]: BAND_COLOR[l], gap: 10 }} onClick={() => { sfx('select'); m.act({ lantern: l }); }}>
          <Pix rows={lanternRows} px={2} pal={{ H: BAND_COLOR[l], K: BAND_COLOR[l], L: BAND_COLOR[l], W: '#FFFFFF' }} />
          {bandName(l)} {t(`sg.band.${l}`)}
        </button>
      ))}
    </div>
  );

  const res = m.result;
  const outcome = res?.coopWin ? 'coopWin' : 'loss';
  const detail = res ? (res.coopWin ? t('sg.win', { v: v.successes, d: v.damage }) : t('sg.lose', { v: v.successes })) : '';

  return (
    <div className={g.tall ? 'table--portrait' : undefined} style={{ display: 'contents' }}>
      <Felt w={W} h={H} label="Quiet Signals" accent="var(--magenta)">
        {centre}
        {others.map((s, i) => block(s, spots[i][0], spots[i][1]))}
        {block(v.me, W / 2, g.me.y)}
        {tracks}
        {legend}
        {hand}
        {res && <ResultOverlay outcome={outcome} detail={detail} onAgain={m.again} />}
      </Felt>
      <div className="statusbar">
        <p role="status" className="status">{status}</p>
        {buttons}
      </div>
    </div>
  );
}
