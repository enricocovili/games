import { CSSProperties } from 'react';
import type { Card } from '@enri-games/engine/src/games/pigs';
import { Pix } from '../lighthouse/pix';
import { PIG_CHIP, PIG_PAL, PIG_ROWS } from './sprite';

export function PigSprite({ pig, px, style, title }: { pig: number; px: number; style?: CSSProperties; title?: string }) {
  return <Pix rows={PIG_ROWS} pal={PIG_PAL[pig]} px={px} style={style} title={title} />;
}

const HEART = ['.K.K.', 'KYKYK', 'KYYYK', '.KYK.', '..K..'];
/** Marks my secret pigs on the track. */
export function Heart({ px = 2, style }: { px?: number; style?: CSSProperties }) {
  return <Pix rows={HEART} pal={{ K: '#000000', Y: '#FFD400' }} px={px} style={style} />;
}

const FLAG = ['KKKKKKK', 'KWBWBWK', 'KBWBWBK', 'KWBWBWK', 'KKKKKKK', 'K......', 'K......', 'K......'];
export function Flag({ px = 2, style }: { px?: number; style?: CSSProperties }) {
  return <Pix rows={FLAG} pal={{ K: '#000000', W: '#FFFFFF', B: '#111111' }} px={px} style={style} />;
}

const STAR = ['....K....', '...KYK...', 'KKKKYKKKK', 'KYYYYYYYK', '.KYYYYYK.', '..KYYYK..', '.KYYKYYK.', '.KYK.KYK.', '.KK...KK.'];
const MUD = ['...KKK.....', '..KMMMK.KK.', '.KMMLMMKMMK', 'KMMMMMMMMMK', 'KMLMMMMLMK.', '.KMMMMMMMMK', 'KMMMMLMMMK.', '.KKMMMMKK..', '...KKKK....'];

export const CW = 96, CH = 132;

/** Card face. Colour cards show their pig and +1/+2; jolly a star (any pig +1); mud a puddle (any pig −1). */
export function CardFace({ card, w, labels }: { card: Card; w: number; labels: { jolly: string; mud: string; any: string } }) {
  const s = w / CW;
  const big = (txt: string, color: string) => (
    <span style={{ fontFamily: 'var(--pix)', fontSize: Math.round(22 * s), lineHeight: 1, color, textShadow: `${Math.max(1, Math.round(2 * s))}px ${Math.max(1, Math.round(2 * s))}px 0 #000` }}>{txt}</span>
  );
  const small = (txt: string, color: string) => (
    <span style={{ fontFamily: 'var(--pix)', fontSize: Math.max(6, Math.round(8 * s)), lineHeight: 1, color, whiteSpace: 'nowrap' }}>{txt}</span>
  );
  const col: CSSProperties = { position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'space-between', padding: `${Math.round(10 * s)}px ${Math.round(4 * s)}px ${Math.round(8 * s)}px` };
  if (card.kind === 'pig') {
    const spotted = card.pig === 4;
    return (
      <span style={{ ...col, background: '#F2EBD9' }}>
        <span aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: Math.round(7 * s), background: PIG_CHIP[card.pig],
          backgroundImage: spotted ? 'radial-gradient(#2A2A2A 40%, transparent 42%)' : undefined, backgroundSize: spotted ? `${Math.round(8 * s)}px ${Math.round(8 * s)}px` : undefined,
          borderBottom: '2px solid #000' }} />
        {big(`+${card.n}`, card.n === 2 ? 'var(--magenta)' : 'var(--yellow)')}
        <PigSprite pig={card.pig} px={Math.max(1, Math.floor(4 * s + 0.01))} />
        <span style={{ display: 'flex', gap: Math.round(4 * s) }}>
          {Array.from({ length: card.n }, (_, i) => <span key={i} style={{ width: Math.round(10 * s), height: Math.round(10 * s), background: PIG_CHIP[card.pig], boxShadow: '0 0 0 2px #000' }} />)}
        </span>
      </span>
    );
  }
  const jolly = card.kind === 'jolly';
  return (
    <span style={{ ...col, background: jolly ? '#1E3A8A' : '#5A3418' }}>
      {big(jolly ? '+1' : '−1', jolly ? 'var(--yellow)' : '#FF8A8A')}
      <Pix rows={jolly ? STAR : MUD} pal={jolly ? { K: '#000000', Y: '#FFD400' } : { K: '#000000', M: '#8A5A2E', L: '#B07A44' }} px={Math.max(1, Math.round(5 * s))} />
      <span style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: Math.round(3 * s) }}>
        {small(jolly ? labels.jolly : labels.mud, '#FFFFFF')}
        {small(labels.any, jolly ? '#9CC8FF' : '#E8C49A')}
      </span>
    </span>
  );
}

/** Deck back: a pink snout on purple. */
export function CardBack({ w }: { w: number }) {
  const s = w / CW;
  return (
    <span style={{ position: 'absolute', inset: 0, background: '#4A1E6E', backgroundImage: 'repeating-linear-gradient(45deg, #5A2A80 0 6px, #4A1E6E 6px 12px)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <Pix rows={['.KKKKKK.', 'KPPPPPPK', 'KPKPPKPK', 'KPKPPKPK', 'KPPPPPPK', '.KKKKKK.']} pal={{ K: '#000000', P: '#FF9EC4' }} px={Math.max(2, Math.round(5 * s))} />
    </span>
  );
}

export function cardShell(w: number, h: number, extra?: CSSProperties): CSSProperties {
  return { position: 'relative', width: w, height: h, borderRadius: 4, overflow: 'hidden', padding: 0, border: 0, boxShadow: '0 0 0 2px #000, 3px 3px 0 rgba(0,0,0,0.55)', flex: 'none', ...extra };
}
