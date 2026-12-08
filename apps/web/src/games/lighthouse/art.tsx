import { CSSProperties, ReactNode } from 'react';
import type { lighthouseRules } from '@enri-games/engine';
import { Pix, BigNum } from './pix';

type Lamp = lighthouseRules.Lamp;
type Ship = lighthouseRules.Ship;

export const LAMP_COLOR: Record<Lamp, string> = { w: '#F2F2F2', r: '#FF4B4B', y: '#FFD400', b: '#3BA0FF' };
export const NIGHT = '#0D1326';

export const SHIP_NAMES: Record<string, string> = {
  S1: 'Gabbiano', S2: 'Aurora', S3: 'Stella Maris', S4: 'Corallo', S5: 'Libeccio', S6: 'Sirena',
  S7: 'Girasole', S8: 'Ambra', S9: 'Maestrale', S10: 'Delfino', S11: 'Perla', S12: 'Tramontana',
};

const lampRows = ['..HHH..', '.H...H.', 'KKKKKKK', 'KLLLLLK', 'KLLWLLK', 'KLLLLLK', 'KLLLLLK', 'KKKKKKK', '..KKK..'];
export function LampIcon({ color, px = 2, style }: { color: string; px?: number; style?: CSSProperties }) {
  return <Pix rows={lampRows} pal={{ H: '#8A8F9E', K: '#8A8F9E', L: color, W: '#FFFFFF' }} px={px} style={style} />;
}

/** Shared card shell: same classes as the scanned-deck <Card>, drawn face. */
export function CardShell(p: {
  w: number; h: number; x?: number; y?: number; rot?: number; z?: number; onClick?: () => void; disabled?: boolean;
  selected?: boolean; dim?: boolean; label?: string; from?: { dx: number; dy: number }; bg: string; children: ReactNode; style?: CSSProperties;
  /** Outline like a picked card, without toggle semantics (e.g. a valid target). */
  highlight?: boolean;
}) {
  const style: CSSProperties = {
    width: p.w, height: p.h,
    ...(p.x !== undefined ? { left: p.x, top: p.y } : { position: 'relative' }),
    transform: p.rot ? `rotate(${p.rot}deg)` : undefined,
    zIndex: p.z,
    background: p.bg,
    ...(p.from ? ({ '--dx': `${p.from.dx}px`, '--dy': `${p.from.dy}px`, '--r': `${p.rot ?? 0}deg` } as CSSProperties) : {}),
    ...p.style,
  };
  const cls = ['card', p.onClick && 'card--btn', (p.selected || p.highlight) && 'card--pick', p.dim && 'card--dim', p.from && 'anim-in'].filter(Boolean).join(' ');
  if (p.onClick) {
    return (
      <button type="button" className={cls} style={style} onClick={p.onClick} disabled={p.disabled} aria-label={p.label} aria-pressed={p.selected}>
        {p.children}
      </button>
    );
  }
  return <div className={cls} style={style} role={p.label ? 'img' : undefined} aria-label={p.label}>{p.children}</div>;
}

export function lightFace(code: string, w: number, h: number) {
  const lamp = code[0] as Lamp;
  const v = parseInt(code.slice(1), 10);
  const c = LAMP_COLOR[lamp];
  const s = w / 76;
  return (
    <div style={{ position: 'absolute', inset: 0, boxShadow: `inset 0 0 0 ${Math.max(2, 3 * s)}px ${c}, inset 0 0 0 ${Math.max(4, 6 * s)}px ${NIGHT}, inset 0 0 0 ${Math.max(5, 7 * s)}px ${c}66`,
      background: `radial-gradient(circle at 50% 46%, ${c}40 0, transparent ${Math.round(h * 0.42)}px), ${NIGHT}` }}>
      <span style={{ position: 'absolute', left: 8 * s, top: 8 * s, fontFamily: 'var(--pix)', fontSize: Math.max(7, 10 * s), lineHeight: 1, color: c }}>{v}</span>
      <span style={{ position: 'absolute', right: 8 * s, bottom: 8 * s, fontFamily: 'var(--pix)', fontSize: Math.max(7, 10 * s), lineHeight: 1, color: c, transform: 'rotate(180deg)' }}>{v}</span>
      <div style={{ position: 'absolute', left: 0, right: 0, top: '44%', transform: 'translateY(-50%)', textAlign: 'center' }}>
        <BigNum n={v} size={Math.round(34 * s)} color={c} />
      </div>
      <div style={{ position: 'absolute', left: '50%', bottom: 10 * s, transform: 'translateX(-50%)' }}>
        <LampIcon color={c} px={Math.max(1, Math.round(2 * s))} />
      </div>
    </div>
  );
}

export function LightCard(p: { code: string; w: number; x?: number; y?: number; rot?: number; z?: number; onClick?: () => void; disabled?: boolean; selected?: boolean; dim?: boolean; label?: string; from?: { dx: number; dy: number }; style?: CSSProperties }) {
  const h = Math.round(p.w * 1.4);
  const { code, ...rest } = p;
  return <CardShell {...rest} h={h} bg={NIGHT}>{lightFace(code, p.w, h)}</CardShell>;
}

/** Small face-down light card for teammates' hands. */
export function LightBack({ w, style }: { w: number; style?: CSSProperties }) {
  const h = Math.round(w * 1.4);
  return (
    <div style={{ width: w, height: h, background: NIGHT, boxShadow: '0 0 0 2px #000, inset 0 0 0 2px #FFD400', display: 'flex', alignItems: 'center', justifyContent: 'center', ...style }}>
      <div style={{ width: w * 0.36, height: w * 0.36, background: '#FFD400', boxShadow: `0 0 ${w * 0.3}px #FFD400` }} />
    </div>
  );
}

const shipRows = [
  '..........F.........',
  '..........FFF.......',
  '..........M.........',
  '.........SM.........',
  '........SSMSS.......',
  '.......SSSMSSS......',
  '......SSSSMSSSS.....',
  '.....SSSSSMSSSSS....',
  '....SSSSSSMSSSSSS...',
  '..........M.........',
  '.HHHHHHHHHHHHHHHHHH.',
  '..HHWHHWHHWHHWHHHH..',
  '...HHHHHHHHHHHHHH...',
  '.~~..~~~..~~~..~~~..',
];

export function ShipArt({ lamp, px = 3, wrecked }: { lamp: Lamp; px?: number; wrecked?: boolean }) {
  return <Pix rows={shipRows} px={px} pal={{ F: LAMP_COLOR[lamp], M: '#7A4A22', S: wrecked ? '#777' : '#F2EBD9', H: wrecked ? '#4A3A2A' : '#8B4A1C', W: '#FFD400', '~': '#9CD3FF' }} />;
}

const rockRows = ['...GG...', '..GGGG..', '.GGgGGG.', 'GGgGGGGG'];

/** Ship card face: name band, pixel ship, requirement, rocks track. */
export function ShipFace({ ship, w, h }: { ship: Ship; w: number; h: number }) {
  const c = LAMP_COLOR[ship.lamp];
  const steps = 3;
  return (
    <div style={{ position: 'absolute', inset: 0, background: `linear-gradient(#0B1440 0 64%, #163A7A 64% 100%)`, boxShadow: `inset 0 0 0 3px ${c}` }}>
      {[[14, 30], [100, 26], [60, 44], [118, 52], [30, 58]].map(([x, y], i) => (
        <span key={i} style={{ position: 'absolute', left: (x / 136) * w, top: y, width: 2, height: 2, background: '#F2F2F2', opacity: 0.7 }} />
      ))}
      <div style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 22, background: c, color: '#000', fontFamily: 'var(--pix)', fontSize: 8, lineHeight: '22px', textAlign: 'center', whiteSpace: 'nowrap', overflow: 'hidden' }}>
        {SHIP_NAMES[ship.id] ?? ship.id}
      </div>
      <div style={{ position: 'absolute', left: '50%', top: 34, transform: 'translateX(-50%)' }}><ShipArt lamp={ship.lamp} /></div>
      <div style={{ position: 'absolute', left: '50%', top: 84, transform: 'translateX(-50%)', display: 'flex', alignItems: 'center', gap: 6, background: '#000', padding: '5px 8px', boxShadow: `0 0 0 2px ${c}` }}>
        <LampIcon color={c} px={2} />
        <BigNum n={`${ship.need}+`} size={16} color={c} />
      </div>
      <div style={{ position: 'absolute', left: 10, right: 10, bottom: 10, display: 'flex', alignItems: 'center', gap: 4 }}>
        {Array.from({ length: steps }, (_, i) => (
          <span key={i} style={{ width: 18, height: 14, background: i < ship.rocks ? '#FF4B4B' : '#0B1440', boxShadow: `0 0 0 2px ${i < ship.rocks ? '#FF4B4B' : '#9CD3FF'}`, marginRight: 3 }} />
        ))}
        <span style={{ marginLeft: 'auto' }}><Pix rows={rockRows} pal={{ G: '#A0A0A0', g: '#5A5A5A' }} px={4} /></span>
      </div>
    </div>
  );
}

const windRows = ['.WWWWW......', '......W.....', '.WWWWW..WW..', '.........W..', '..WWWWWWW...', '............', '.WWWWWWWWW..', '..........W.', '.....WWWWW..'];
const gustRows = ['....FF....', '...FYYF...', '..FYYYYF..', '..FYWWYF..', '...FYYF...', '....KK....', 'XX.KKKK.XX', '.XXKKKKXX.', 'X..KKKK..X'];
const calmRows = ['....MMM...', '..MMM.....', '.MMM......', '.MMM......', '.MMM......', '..MMM.....', '....MMM...', '..........', 'SS.SSS.SS.'];

/** Storm card: icon + short title, drawn as a dark sky card. */
export function StormFace({ code, w, h, title, lampName }: { code: string; w: number; h: number; title: string; lampName?: string }) {
  const k = code.split('.')[0];
  const lamp = k[0] === 'W' && k.length > 1 ? (k[1] as Lamp) : null;
  const tone = k === 'C' ? '#39FF6A' : k[0] === 'W' ? '#3BE8FF' : '#FF3EA5';
  const rows = k === 'C' ? calmRows : k[0] === 'W' ? windRows : gustRows;
  const pal = { W: lamp ? LAMP_COLOR[lamp] : '#F2F2F2', F: '#FF4B4B', Y: '#FFD400', K: '#8A8F9E', X: '#F2F2F2', M: '#FFD400', S: '#3BA0FF' };
  return (
    <div style={{ position: 'absolute', inset: 0, background: '#1A1030', boxShadow: `inset 0 0 0 3px ${tone}` }} aria-label={lampName}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: h * 0.12, display: 'flex', justifyContent: 'center' }}>
        <Pix rows={rows} pal={pal} px={Math.max(2, Math.floor(w / 22))} />
      </div>
      {k === 'G1' && <span style={{ position: 'absolute', right: 6, top: 6, fontFamily: 'var(--pix)', fontSize: 7, color: tone }}>×1</span>}
      <div style={{ position: 'absolute', left: 2, right: 2, bottom: 7, textAlign: 'center', fontFamily: 'var(--pix)', fontSize: 8, lineHeight: 1.4, color: tone }}>{title}</div>
      {lamp && <div style={{ position: 'absolute', left: '50%', bottom: 20, transform: 'translateX(-50%)' }}><LampIcon color={LAMP_COLOR[lamp]} px={2} /></div>}
    </div>
  );
}

const towerRows = [
  '......YY......',
  '.....YYYY.....',
  '....KKKKKK....',
  '....KYYYYK....',
  '....KYWWYK....',
  '....KYYYYK....',
  '...KKKKKKKK...',
  '.....RRRR.....',
  '.....RRRR.....',
  '.....WWWW.....',
  '.....WWWW.....',
  '....RRRRRR....',
  '....RRRRRR....',
  '....WWWWWW....',
  '....WWDWWW....',
  '...RRRDRRRR...',
  '...RRRRRRRR...',
  '...WWWWWWWW...',
  '...WWWWWWWW...',
  '..GGGGGGGGGG..',
  '.GGgGGGGGgGGG.',
  'GGGGGgGGGGGGGG',
  'BBBBBBBBBBBBBB',
  'BbBBBbBBBBbBBB',
];

export function Tower({ px = 7 }: { px?: number }) {
  return <Pix rows={towerRows} px={px} pal={{ Y: '#FFD400', W: '#F2F2F2', R: '#FF4B4B', K: '#2A2A2A', D: '#4A2A14', G: '#8A8F9E', g: '#5A5A5A', B: '#1E6FD9', b: '#9CD3FF' }} />;
}
