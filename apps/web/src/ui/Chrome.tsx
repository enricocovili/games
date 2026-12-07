import { ReactNode, useEffect, useRef, useState } from 'react';
import { useI18n, translate, currentLang } from '../i18n';
import { usePref, K } from '../lib/prefs';
import { sfx } from '../lib/sfx';
import { Link } from '../lib/router';
import { DeckPicker } from './DeckPicker';

export function SoundToggle() {
  const { t } = useI18n();
  const [v, set] = usePref(K.sound, 'on');
  const on = v !== 'off';
  return (
    <button type="button" className={`btn ${on ? 'btn--on' : ''}`} style={on ? undefined : { ['--c' as string]: 'var(--grey)' }} aria-pressed={on}
      onClick={() => { set(on ? 'off' : 'on'); if (!on) setTimeout(() => sfx('coin'), 0); }}>
      {on ? t('sound.on') : t('sound.off')}
    </button>
  );
}

export function LangToggle() {
  const { lang, setLang, t } = useI18n();
  return (
    <div role="group" aria-label={t('lang.label')} style={{ display: 'flex' }}>
      {(['it', 'en'] as const).map((l) => (
        <button key={l} type="button" className={`btn ${lang === l ? 'btn--sel' : ''}`} aria-pressed={lang === l}
          style={{ minWidth: 48, justifyContent: 'center', marginLeft: l === 'en' ? -2 : 0 }} onClick={() => { setLang(l); sfx('move'); }}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

export function GameHeader({ title, subtitle, italian, rulesFor, extra }: { title: string; subtitle?: ReactNode; italian?: boolean; rulesFor?: string; extra?: ReactNode }) {
  const { t } = useI18n();
  return (
    <header className="ghead">
      <Link to="/" className="link-pix" onClick={() => sfx('back')}>{t('common.menu')}</Link>
      <h1>{title}</h1>
      {subtitle && <span className="muted">{subtitle}</span>}
      <div className="ghead__right">
        {extra}
        {italian && <DeckPicker />}
        <SoundToggle />
        <LangToggle />
        {rulesFor && <Link to={`/rules/${rulesFor}`} target="_blank">{t('common.rules')}</Link>}
      </div>
    </header>
  );
}

/** Shared win / game-over overlay, sized to cover the table. */
export function ResultOverlay({ outcome, detail, onAgain, againLabel }: { outcome: 'win' | 'loss' | 'draw' | 'coopWin'; detail?: ReactNode; onAgain?: () => void; againLabel?: string }) {
  const { t } = useI18n();
  const [count, setCount] = useState(9);
  const win = outcome === 'win' || outcome === 'coopWin';
  useEffect(() => {
    sfx(win ? 'win' : outcome === 'draw' ? 'select' : 'lose');
    if (outcome !== 'loss') return;
    setCount(9);
    const i = setInterval(() => setCount((c) => (c <= 0 ? (clearInterval(i), 0) : c - 1)), 1000);
    return () => clearInterval(i);
  }, [outcome, win]);
  const title = outcome === 'win' ? t('result.win') : outcome === 'coopWin' ? t('result.coopWin') : outcome === 'draw' ? t('result.draw') : t('result.lose');
  return (
    <div role="dialog" aria-modal="true" aria-labelledby="arc-result-title" className="anim-fade"
      style={{ position: 'absolute', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'rgba(0,0,0,0.86)', textAlign: 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 20 }}>
        <h2 id="arc-result-title" style={{ fontSize: 44, lineHeight: 1.2, color: win || outcome === 'draw' ? 'var(--yellow)' : 'var(--red)', textShadow: `4px 4px 0 ${win || outcome === 'draw' ? 'var(--magenta)' : '#5A0A0A'}`, animation: 'a-blink 0.3s steps(1) 0s 4' }}>
          {title}
        </h2>
        {detail && <div style={{ margin: 0, fontSize: 28 }}>{detail}</div>}
        {outcome === 'loss' && count > 0 && <p role="timer" className="pix" style={{ margin: 0, fontSize: 18 }}>{t('result.continue')} <span className="yellow">{count}</span></p>}
        {outcome === 'loss' && count <= 0 && <p className="pix muted" style={{ margin: 0, fontSize: 14 }}>{t('result.thanks')}</p>}
        <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 16, marginTop: 8 }}>
          {onAgain && (
            <button type="button" className="btn btn--fill" style={{ fontSize: 13, height: 48, padding: '0 20px', boxShadow: '4px 4px 0 var(--magenta)' }} onClick={() => { sfx('coin'); onAgain(); }}>
              {againLabel ?? (outcome === 'loss' ? t('result.cont') : t('result.again'))}
            </button>
          )}
          <Link to="/" className="btn" style={{ ['--c' as string]: 'var(--cyan)', fontSize: 13, height: 48, padding: '0 20px' }} onClick={() => sfx('back')}>{t('common.menuPlain')}</Link>
        </div>
      </div>
    </div>
  );
}

/** Oval table; scales down (never up) to fit narrow screens. */
export function Felt({ w, h, children, label, accent }: { w: number; h: number; children: ReactNode; label?: string; accent?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const outerW = w + 28 + 16;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(Math.min(1, el.clientWidth / outerW)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [outerW]);
  return (
    <>
    {scale < 0.55 && <p className="rotate-hint" style={{ margin: 0 }}><span aria-hidden="true" className="pix" style={{ fontSize: 14 }}>⟳</span>{translate(currentLang(), 'common.rotate')}</p>}
    <div ref={ref} className="table-wrap" style={{ height: (h + 28 + 16) * scale + 28 }}>
      <div style={{ width: outerW, transform: `scale(${scale})`, transformOrigin: 'top left', marginLeft: scale < 1 ? 0 : 'auto', marginRight: 'auto', padding: 8 }}>
        <div className="table-rim" style={{ width: w + 28, height: h + 28, ...(accent ? { ['--accent' as string]: accent } : {}) }}>
          <div className="felt" role="group" aria-label={label} style={{ width: w, height: h }}>{children}</div>
        </div>
      </div>
    </div>
    </>
  );
}

export function Seat({ x, y, name, active, center, sub }: { x: number; y: number; name: string; active?: boolean; center?: boolean; sub?: ReactNode }) {
  return (
    <div style={{ position: 'absolute', left: x, top: y, transform: center ? 'translateX(-50%)' : undefined, display: 'flex', gap: 8, alignItems: 'center', zIndex: 5 }}>
      <span className={`tag ${active ? 'tag--turn' : ''}`}>{active ? '▶ ' : ''}{name}</span>
      {sub && <span className="tag" style={{ color: '#9CFFB5', background: 'transparent' }}>{sub}</span>}
    </div>
  );
}
