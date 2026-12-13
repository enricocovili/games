import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useI18n, translate, currentLang } from '../i18n';
import { usePref, K } from '../lib/prefs';
import { sfx } from '../lib/sfx';
import { Link } from '../lib/router';
import { DeckPicker } from './DeckPicker';
import { TableScale, ZOOM_OK } from './tableScale';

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
  // On phones the settings (deck, sound, language, rules) fold into one button so the header stays a single slim row.
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent) { if (e.key === 'Escape') setOpen(false); return; }
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', close);
    document.addEventListener('keydown', close);
    return () => { document.removeEventListener('pointerdown', close); document.removeEventListener('keydown', close); };
  }, [open]);
  return (
    <header ref={ref} className={`ghead ${open ? 'ghead--open' : ''}`}>
      <Link to="/" className="link-pix" onClick={() => sfx('back')}>{t('common.menu')}</Link>
      <h1>{title}</h1>
      {subtitle && <span className="muted ghead__sub">{subtitle}</span>}
      <div className="ghead__right">
        {extra}
        <button type="button" className="btn ghead__more" aria-expanded={open} aria-controls="ghead-opts" aria-label={t('common.settings')}
          onClick={() => { setOpen(!open); sfx('move'); }}>☰</button>
        <div id="ghead-opts" className="ghead__opts">
          {italian && <DeckPicker />}
          <SoundToggle />
          <LangToggle />
          {rulesFor && <Link to={`/rules/${rulesFor}`} target="_blank">{t('common.rules')}</Link>}
        </div>
      </div>
    </header>
  );
}

/** Shared win / game-over overlay, sized to cover the table. */
export function ResultOverlay({ outcome, detail, onAgain, againLabel, heading }: { outcome: 'win' | 'loss' | 'draw' | 'coopWin'; detail?: ReactNode; onAgain?: () => void; againLabel?: string; heading?: string }) {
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
        <h2 id="arc-result-title" style={{ fontSize: heading ? 'clamp(20px, 5vw, 36px)' : 44, lineHeight: 1.2, color: win || outcome === 'draw' ? 'var(--yellow)' : 'var(--red)', textShadow: `4px 4px 0 ${win || outcome === 'draw' ? 'var(--magenta)' : '#5A0A0A'}`, animation: 'a-blink 0.3s steps(1) 0s 4' }}>
          {heading ?? title}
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

/** Below this the table would be unusable: let the page scroll instead. */
const MIN_TABLE_H = 150;

/**
 * Oval table, scaled down (never up) so the whole game page (header, table, status and controls) fits the
 * viewport: no page scrolling and no scrollbars. The scale only shrinks while the viewport keeps its size,
 * so controls that come and go below the table (e.g. betting buttons on your turn) never make it jump.
 */
export function Felt({ w, h, children, label, accent }: { w: number; h: number; children: ReactNode; label?: string; accent?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const outerW = w + 28 + 16, outerH = h + 28 + 16;
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const page = el.closest<HTMLElement>('.page--game');
    let viewport = '', best = 1;
    const fit = () => {
      const cw = el.clientWidth;
      if (!cw) return;
      const vh = window.innerHeight, vp = `${window.innerWidth}x${vh}`;
      if (vp !== viewport) { viewport = vp; best = 1; }
      let s = Math.min(1, cw / outerW);
      // everything on the page except the table, i.e. what the table must leave room for
      if (page) s = Math.min(s, Math.max(MIN_TABLE_H, vh - (page.offsetHeight - el.offsetHeight)) / outerH);
      best = Math.min(best, Math.floor(s * 1000) / 1000);
      setScale(best);
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    if (page) ro.observe(page);
    window.addEventListener('resize', fit);
    return () => { ro.disconnect(); window.removeEventListener('resize', fit); };
  }, [outerW, outerH]);
  return (
    <>
    {scale < 0.55 && <p className="rotate-hint" style={{ margin: 0 }}><span aria-hidden="true" className="pix" style={{ fontSize: 14 }}>⟳</span>{translate(currentLang(), 'common.rotate')}</p>}
    <div ref={ref} className="table-wrap" style={{ height: Math.floor(outerH * scale) }}>
      <div className="table-fit" style={{ width: Math.floor(outerW * scale), height: Math.floor(outerH * scale) }}>
        <div className="table-stage" style={{ width: outerW, height: outerH, ...(scale < 1 ? (ZOOM_OK ? { zoom: scale } : { transform: `scale(${scale})` }) : {}) }}>
          <div className="table-rim" style={{ width: w + 28, height: h + 28, ...(accent ? { ['--accent' as string]: accent } : {}) }}>
            <div className="felt" role="group" aria-label={label} style={{ width: w, height: h }}>
              <TableScale.Provider value={scale}>{children}</TableScale.Provider>
            </div>
          </div>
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
