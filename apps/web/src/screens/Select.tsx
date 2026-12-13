import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { CATEGORIES, GAMES, CatalogueGame, gameName, isReady, pixelThumb } from '../catalogue';
import { Link, navigate } from '../lib/router';
import { prefetchGame } from '../games';
import { sfx } from '../lib/sfx';
import { LangToggle, SoundToggle } from '../ui/Chrome';

const ROW = 48, VIEW = 480; // VIEW: the list's height on desktop; phones measure it

type Row = { header: true; label: string } | { header: false; g: CatalogueGame; gi: number };

export function Select() {
  const { t, lang } = useI18n();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => Math.max(0, Number(sessionStorage.getItem('games.sel') ?? 0)));
  const [code, setCode] = useState('');
  const viewRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLAnchorElement>(null);
  const last = useRef(0);
  const touchY = useRef<number | null>(null);
  const [vh, setVh] = useState(VIEW);
  // On phones the list stretches to the height the screen leaves it: centre the selection in that.
  useEffect(() => {
    const v = viewRef.current;
    if (!v) return;
    const ro = new ResizeObserver(() => { if (v.clientHeight) setVh(v.clientHeight); });
    ro.observe(v);
    return () => ro.disconnect();
  }, []);

  const { rows, games } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows: Row[] = [];
    const games: CatalogueGame[] = [];
    for (const c of CATEGORIES) {
      const list = GAMES.filter((g) => g.cat === c).filter((g) =>
        !needle || `${g.name} ${g.nameIt ?? ''} ${g.deck ? t(g.deck) : ''} ${g.players} ${t('cat.' + c)}`.toLowerCase().includes(needle));
      if (!list.length) continue;
      rows.push({ header: true, label: t('cat.' + c) });
      list.forEach((g) => { rows.push({ header: false, g, gi: games.length }); games.push(g); });
    }
    return { rows, games };
  }, [q, t]);

  const cur = games[Math.min(sel, Math.max(0, games.length - 1))];
  const selIdx = cur ? games.indexOf(cur) : 0;
  useEffect(() => { sessionStorage.setItem('games.sel', String(selIdx)); }, [selIdx]);

  const selRow = Math.max(0, rows.findIndex((r) => !r.header && r.gi === selIdx));
  // centre the selected row, but never scroll past the first or the last row
  const offset = Math.max(Math.min(0, vh - rows.length * ROW - 8), Math.min(8, Math.round(vh / 2 - (selRow * ROW + ROW / 2))));

  const move = (dir: number) => {
    const n = games.length;
    if (!n) return;
    const next = Math.max(0, Math.min(n - 1, selIdx + dir));
    if (next !== selIdx) { setSel(next); sfx('move'); }
  };
  const start = () => { if (startRef.current) { sfx('select'); startRef.current.click(); } };

  // Keys of the game list. Returns true when the key was used.
  const listKey = (k: string, mod: boolean) => {
    if (mod) return false;
    if (k === 'ArrowDown') move(1);
    else if (k === 'ArrowUp') move(-1);
    else if (k === 'Home') move(-999);
    else if (k === 'End') move(999);
    else if (k === 'Enter') start();
    else if (k === 'Backspace') { setQ((s) => s.slice(0, -1)); setSel(0); sfx('type'); }
    else if (k.length === 1 && /[a-z0-9 ]/i.test(k)) { setQ((s) => s + k); setSel(0); sfx('type'); }
    else return false;
    return true;
  };
  const listKeyRef = useRef(listKey);
  listKeyRef.current = listKey;

  // The list also answers when nothing has focus (fresh page load, after a click on empty space)
  // or a control that has no use for arrows (▲/▼, START, toggles) does: the help line promises it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      const el = e.target instanceof HTMLElement ? e.target : null;
      if (el && (el.isContentEditable || el.closest('input, textarea, select'))) return;
      const idle = !el || el === document.body || el === document.documentElement;
      const arrow = ['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key);
      if (!arrow && !idle) return; // Enter, Space and letters keep their meaning on focused controls
      if (!listKeyRef.current(e.key, e.ctrlKey || e.metaKey || e.altKey)) return;
      e.preventDefault();
      if (arrow) (viewRef.current?.querySelector('[aria-current="true"]') as HTMLElement | null)?.focus({ preventScroll: true });
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // keep focus on the highlighted row when navigating with the keyboard
  useEffect(() => {
    const v = viewRef.current;
    const a = document.activeElement;
    if (v && a && v.contains(a) && a.getAttribute('aria-current') !== 'true') {
      (v.querySelector('[aria-current="true"]') as HTMLElement | null)?.focus({ preventScroll: true });
    }
  });

  const thumb = cur ? pixelThumb(cur) : [];
  const ready = cur ? isReady(cur.id) : false;
  // Fetch the highlighted game's chunk while the player looks at it, so START opens instantly.
  useEffect(() => {
    if (!cur || !ready) return;
    const id = setTimeout(() => prefetchGame(cur.id), 400);
    return () => clearTimeout(id);
  }, [cur, ready]);

  return (
    <div className="menu">
      <header className="menu__head">
        <h1>{t('menu.title')}</h1>
        <div className="menu__tools">
          <SoundToggle />
          <LangToggle />
          <form className="menu__join" onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) { sfx('select'); navigate(`/r/${c}`); } }}>
            <label htmlFor="join-code" className="sr-only">{t('menu.join')}</label>
            <input id="join-code" className="term" value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 5).toUpperCase())}
              placeholder={t('menu.joinPh')} autoComplete="off" style={{ color: 'var(--cyan)', borderColor: 'var(--cyan)' }} />
            <button type="submit" className="btn" style={{ ['--c' as string]: 'var(--cyan)' } as CSSProperties}>
              <span className="wide-only">{t('menu.join')}</span><span className="narrow-only">{t('menu.joinShort')}</span>
            </button>
          </form>
        </div>
      </header>

      <form role="search" className="menu__search" onSubmit={(e) => e.preventDefault()}>
        <label htmlFor="arc-search" className="pix">{t('menu.search')}</label>
        <input id="arc-search" type="search" className="term" value={q} placeholder={t('menu.searchPh')} autoComplete="off"
          onChange={(e) => { setQ(e.target.value); setSel(0); sfx('type'); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); start(); }
          }} />
        <span role="status" className="muted menu__count">{t(games.length === 1 ? 'menu.count.one' : 'menu.count.many', { n: games.length })}</span>
      </form>

      <div className="menu__main">
        <section aria-label="Games" className="frame menu__list">
          <button type="button" className="btn menu__arrow" aria-label={t('menu.prev')} onClick={() => move(-1)}
            style={{ borderBottom: '2px solid var(--line)' }}>▲</button>
          <div ref={viewRef} className="menu__view"
            onTouchStart={(e) => { touchY.current = e.touches[0].clientY; }}
            onTouchMove={(e) => {
              if (touchY.current == null) return;
              const dy = touchY.current - e.touches[0].clientY;
              const steps = Math.trunc(dy / 36); // one row per 36px of swipe, finger up = further down the list
              if (steps) { move(steps); touchY.current -= steps * 36; }
            }}
            onTouchEnd={() => { touchY.current = null; }}
            onWheel={(e) => {
              const now = Date.now();
              if (Math.abs(e.deltaY) < 4 || now - last.current < 90) return;
              last.current = now;
              move(e.deltaY > 0 ? 1 : -1);
            }}
            onKeyDown={(e) => { if (listKey(e.key, e.ctrlKey || e.metaKey || e.altKey)) e.preventDefault(); }}>
            <div style={{ position: 'absolute', left: 0, right: 0, top: 0, transform: `translateY(${offset}px)`, transition: 'transform 160ms steps(4, end)' }}>
              {rows.map((r, i) => {
                if (r.header) {
                  return (
                    <div key={'h' + r.label} aria-hidden="true" className="pix" style={{ height: ROW, display: 'flex', alignItems: 'center', gap: 12, padding: '0 20px', fontSize: 11, color: 'var(--magenta)' }}>
                      <span style={{ flex: 'none' }}>{r.label}</span><span style={{ flex: 1, height: 2, background: 'var(--magenta)' }} />
                    </div>
                  );
                }
                const on = r.gi === selIdx;
                const op = on ? 1 : Math.max(0.6, 1 - Math.abs(i - selRow) * 0.08);
                return (
                  <button key={r.g.id} type="button" aria-current={on} className="pix"
                    onClick={() => { if (on) start(); else { setSel(r.gi); sfx('move'); } }}
                    style={{ width: '100%', height: ROW, display: 'flex', alignItems: 'center', gap: 14, padding: '0 20px', border: 0, cursor: 'pointer', fontSize: 14, lineHeight: 1,
                      ...(on ? { background: 'var(--yellow)', color: '#000' } : { background: 'transparent', color: 'var(--fg)', opacity: op }) }}>
                    <span aria-hidden="true" className={on ? 'blink' : ''} style={{ width: 14, visibility: on ? 'visible' : 'hidden' }}>▶</span>
                    <span style={{ flex: 1, textAlign: 'left' }}>{gameName(r.g, lang)}</span>
                    <span style={{ fontFamily: 'var(--term)', fontSize: 24, color: on ? '#000' : 'var(--grey)' }}>{r.g.players}</span>
                  </button>
                );
              })}
              {!games.length && <p className="muted" style={{ margin: 0, padding: '0 20px', height: ROW, display: 'flex', alignItems: 'center' }}>{t('menu.none')}</p>}
            </div>
            <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, top: 0, height: 40, background: 'linear-gradient(#000, rgba(0,0,0,0))', pointerEvents: 'none' }} />
            <div aria-hidden="true" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 40, background: 'linear-gradient(rgba(0,0,0,0), #000)', pointerEvents: 'none' }} />
          </div>
          <button type="button" className="btn menu__arrow" aria-label={t('menu.next')} onClick={() => move(1)}
            style={{ borderTop: '2px solid var(--line)' }}>▼</button>
        </section>

        {cur && (
          <section aria-label={gameName(cur, lang)} className="menu__prev">
            <div className="frame menu__art" style={{ ['--accent' as string]: 'var(--cyan)' } as CSSProperties}>
              <svg width="320" height="224" viewBox="0 0 40 28" shapeRendering="crispEdges" role="img" aria-label={`Pixel art: ${gameName(cur, lang)}`} style={{ display: 'block' }}>
                {thumb.map((p) => <path key={p.f} d={p.d} fill={p.f} />)}
              </svg>
            </div>
            <div className="menu__info">
            <h2>{gameName(cur, lang)}</h2>
            <dl>
              <dt className="muted">{t('menu.players')}</dt><dd style={{ margin: 0 }}>{cur.players}</dd>
              {cur.deck && <><dt className="muted">{t('menu.cards')}</dt><dd style={{ margin: 0 }}>{t(cur.deck)}</dd></>}
              <dt className="muted">{t('menu.time')}</dt><dd style={{ margin: 0 }}>{cur.minutes} min</dd>
            </dl>
            </div>
            {ready ? (
              <div className="menu__go">
                <Link ref={startRef} to={`/play/${cur.id}`} className="btn btn--fill btn--big" onClick={() => sfx('coin')}>{t('menu.start')}</Link>
                <Link to={`/r/new?game=${cur.id}`} className="btn" style={{ ['--c' as string]: 'var(--cyan)', minHeight: 48 } as CSSProperties} onClick={() => sfx('select')}>{t('menu.online')}</Link>
                <Link to={`/rules/${cur.id}`}>{t('menu.rules')}</Link>
              </div>
            ) : (
              <span className="pix menu__soon menu__go">{t('menu.soon')}</span>
            )}
          </section>
        )}
      </div>

      <footer className="menu__foot">
        <p className="muted menu__help">{t('menu.help')}</p>
        {cur && ready && <Link to={`/rules/${cur.id}`} className="narrow-only">{t('menu.rules')}</Link>}
        <Link to="/credits">{t('menu.credits')}</Link>
      </footer>

      {/* Phones: thumb-reach controls pinned under the list */}
      <nav aria-label={t('menu.controls')} className="menu__bar">
        <button type="button" className="btn" aria-label={t('menu.prev')} onClick={() => move(-1)}>▲</button>
        <button type="button" className="btn" aria-label={t('menu.next')} onClick={() => move(1)}>▼</button>
        {cur && ready ? (
          <>
            <Link to={`/play/${cur.id}`} className="btn btn--fill" onClick={() => sfx('coin')}><span aria-hidden="true" className="blink">▶</span>{t('menu.startShort')}</Link>
            <Link to={`/r/new?game=${cur.id}`} className="btn" style={{ ['--c' as string]: 'var(--cyan)' } as CSSProperties} onClick={() => sfx('select')}>{t('menu.onlineShort')}</Link>
          </>
        ) : (
          <span className="pix menu__soon">{t('menu.soon')}</span>
        )}
      </nav>
    </div>
  );
}
