import { CSSProperties, useEffect, useMemo, useRef, useState } from 'react';
import { useI18n } from '../i18n';
import { CATEGORIES, GAMES, CatalogueGame, gameName, isReady, pixelThumb } from '../catalogue';
import { Link, navigate } from '../lib/router';
import { prefetchGame } from '../games';
import { sfx } from '../lib/sfx';
import { LangToggle, SoundToggle } from '../ui/Chrome';

const ROW = 48, VIEW = 480;

type Row = { header: true; label: string } | { header: false; g: CatalogueGame; gi: number };

export function Select() {
  const { t, lang } = useI18n();
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(() => Math.max(0, Number(sessionStorage.getItem('games.sel') ?? 0)));
  const [code, setCode] = useState('');
  const viewRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<HTMLAnchorElement>(null);
  const last = useRef(0);

  const { rows, games } = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const rows: Row[] = [];
    const games: CatalogueGame[] = [];
    for (const c of CATEGORIES) {
      const list = GAMES.filter((g) => g.cat === c).filter((g) =>
        !needle || `${g.name} ${g.nameIt ?? ''} ${t(g.deck)} ${g.players} ${t('cat.' + c)}`.toLowerCase().includes(needle));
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
  const offset = Math.round(VIEW / 2 - (selRow * ROW + ROW / 2));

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
    <div style={{ maxWidth: 1180, margin: '0 auto', padding: '32px 24px 40px', display: 'flex', flexDirection: 'column', gap: 24 }}>
      <header style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <h1 style={{ fontSize: 22, lineHeight: 1.4, color: 'var(--yellow)' }}>{t('menu.title')}</h1>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
          <SoundToggle />
          <LangToggle />
          <form style={{ display: 'flex', gap: 8 }} onSubmit={(e) => { e.preventDefault(); const c = code.trim().toUpperCase(); if (c) { sfx('select'); navigate(`/r/${c}`); } }}>
            <label htmlFor="join-code" className="sr-only">{t('menu.join')}</label>
            <input id="join-code" className="term" value={code} onChange={(e) => setCode(e.target.value.replace(/[^a-z]/gi, '').slice(0, 5).toUpperCase())}
              placeholder={t('menu.joinPh')} autoComplete="off" style={{ width: 120, color: 'var(--cyan)', borderColor: 'var(--cyan)' }} />
            <button type="submit" className="btn" style={{ ['--c' as string]: 'var(--cyan)' } as CSSProperties}>{t('menu.join')}</button>
          </form>
        </div>
      </header>

      <form role="search" onSubmit={(e) => e.preventDefault()} style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px 16px' }}>
        <label htmlFor="arc-search" className="pix" style={{ fontSize: 12, color: 'var(--cyan)' }}>{t('menu.search')}</label>
        <input id="arc-search" type="search" className="term" value={q} placeholder={t('menu.searchPh')} autoComplete="off" style={{ flex: '0 1 380px' }}
          onChange={(e) => { setQ(e.target.value); setSel(0); sfx('type'); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
            else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
            else if (e.key === 'Enter') { e.preventDefault(); start(); }
          }} />
        <span role="status" className="muted">{t(games.length === 1 ? 'menu.count.one' : 'menu.count.many', { n: games.length })}</span>
      </form>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 40, alignItems: 'flex-start' }}>
        <section aria-label="Games" className="frame" style={{ flex: '1 1 440px', minWidth: 0 }}>
          <button type="button" className="btn" aria-label={t('menu.prev')} onClick={() => move(-1)}
            style={{ display: 'flex', justifyContent: 'center', width: '100%', border: 0, borderBottom: '2px solid var(--line)', fontSize: 14 }}>▲</button>
          <div ref={viewRef} style={{ position: 'relative', height: VIEW, overflow: 'hidden' }}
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
          <button type="button" className="btn" aria-label={t('menu.next')} onClick={() => move(1)}
            style={{ display: 'flex', justifyContent: 'center', width: '100%', border: 0, borderTop: '2px solid var(--line)', fontSize: 14 }}>▼</button>
        </section>

        {cur && (
          <section aria-label={gameName(cur, lang)} style={{ flex: '1 1 360px', display: 'flex', flexDirection: 'column', gap: 20, paddingTop: 12 }}>
            <div className="frame" style={{ width: 320, height: 224, ['--accent' as string]: 'var(--cyan)' } as CSSProperties}>
              <svg width="320" height="224" viewBox="0 0 40 28" shapeRendering="crispEdges" role="img" aria-label={`Pixel art: ${gameName(cur, lang)}`} style={{ display: 'block' }}>
                {thumb.map((p) => <path key={p.f} d={p.d} fill={p.f} />)}
              </svg>
            </div>
            <h2 style={{ fontSize: 20, lineHeight: 1.4, color: 'var(--yellow)' }}>{gameName(cur, lang)}</h2>
            <dl style={{ margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '4px 20px', fontSize: 26 }}>
              <dt className="muted">{t('menu.players')}</dt><dd style={{ margin: 0 }}>{cur.players}</dd>
              <dt className="muted">{t('menu.cards')}</dt><dd style={{ margin: 0 }}>{t(cur.deck)}</dd>
              <dt className="muted">{t('menu.time')}</dt><dd style={{ margin: 0 }}>{cur.minutes} min</dd>
            </dl>
            {ready ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
                <Link ref={startRef} to={`/play/${cur.id}`} className="btn btn--fill btn--big" onClick={() => sfx('coin')}>{t('menu.start')}</Link>
                <Link to={`/r/new?game=${cur.id}`} className="btn" style={{ ['--c' as string]: 'var(--cyan)', minHeight: 48 } as CSSProperties} onClick={() => sfx('select')}>{t('menu.online')}</Link>
                <Link to={`/rules/${cur.id}`}>{t('menu.rules')}</Link>
              </div>
            ) : (
              <span className="pix" style={{ alignSelf: 'flex-start', fontSize: 14, lineHeight: 1, color: 'var(--grey)', border: '2px dashed var(--dim)', padding: '14px 18px' }}>{t('menu.soon')}</span>
            )}
          </section>
        )}
      </div>

      <footer style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 12 }}>
        <p className="muted" style={{ margin: 0, fontSize: 22 }}>{t('menu.help')}</p>
        <Link to="/credits" style={{ fontSize: 22 }}>{t('menu.credits')}</Link>
      </footer>
    </div>
  );
}
