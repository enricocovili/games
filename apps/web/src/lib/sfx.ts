import { getPref } from './prefs';

/** Chiptune effects, ported as-is from the design mockup. */
export type Sfx = 'move' | 'select' | 'back' | 'type' | 'coin' | 'shuffle' | 'deal' | 'win' | 'lose' | 'play' | 'chip' | 'dice' | 'hop';

let ac: AudioContext | null = null;

export function sfx(name: Sfx, times?: number[]) {
  if (getPref('tavolo.sound', 'on') === 'off') return;
  const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  try {
    if (!ac) ac = new AC();
    const a = ac;
    if (a.state === 'suspended') void a.resume();
    const t = a.currentTime + 0.01;
    const tone = (f: number, d: number, when: number, type: OscillatorType = 'square', vol = 0.06) => {
      const o = a.createOscillator(), g = a.createGain();
      o.type = type;
      o.frequency.setValueAtTime(f, t + when);
      g.gain.setValueAtTime(vol, t + when);
      g.gain.exponentialRampToValueAtTime(0.0001, t + when + d);
      o.connect(g); g.connect(a.destination);
      o.start(t + when); o.stop(t + when + d + 0.02);
    };
    const noise = (d: number, when: number, vol = 0.1) => {
      const len = Math.max(1, Math.floor(a.sampleRate * d));
      const buf = a.createBuffer(1, len, a.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const s = a.createBufferSource(); s.buffer = buf;
      const f = a.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 1600;
      const g = a.createGain(); g.gain.value = vol;
      s.connect(f); f.connect(g); g.connect(a.destination);
      s.start(t + when);
    };
    switch (name) {
      case 'move': tone(660, 0.05, 0, 'square', 0.04); break;
      case 'select': tone(523, 0.06, 0); tone(784, 0.06, 0.06); tone(1047, 0.12, 0.12); break;
      case 'back': tone(392, 0.06, 0); tone(262, 0.1, 0.06); break;
      case 'type': tone(1320, 0.025, 0, 'square', 0.025); break;
      case 'coin': tone(988, 0.08, 0); tone(1319, 0.3, 0.08); break;
      case 'shuffle': for (let i = 0; i < 9; i++) noise(0.045, i * 0.1, 0.09); break;
      case 'deal': (times ?? [0]).forEach((ms) => { noise(0.03, ms / 1000, 0.07); tone(1400, 0.02, ms / 1000, 'triangle', 0.02); }); break;
      case 'play': noise(0.04, 0, 0.08); tone(880, 0.03, 0, 'triangle', 0.03); break;
      case 'dice': for (let i = 0; i < 6; i++) { noise(0.035, i * 0.06 + (i % 2) * 0.015, 0.1); tone(300 + ((i * 97) % 400), 0.025, i * 0.06, 'square', 0.03); } break;
      case 'hop': (times ?? [0]).forEach((ms) => { tone(330, 0.05, ms / 1000, 'square', 0.04); tone(660, 0.07, ms / 1000 + 0.05, 'square', 0.04); }); break;
      case 'chip': tone(2093, 0.03, 0, 'square', 0.03); tone(1568, 0.04, 0.04, 'square', 0.03); break;
      case 'win': [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => tone(f, 0.13, i * 0.11)); break;
      case 'lose': [392, 370, 349, 330, 311].forEach((f, i) => tone(f, 0.24, i * 0.22, 'triangle', 0.09)); break;
    }
  } catch { /* audio is optional */ }
}
