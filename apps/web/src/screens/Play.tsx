import { useMemo, useState } from 'react';
import type { GameEngine, PlayerInfo } from '@enri-games/engine';
import { useI18n } from '../i18n';
import { usePref, K } from '../lib/prefs';
import { findGame, gameName } from '../catalogue';
import { GameModule, WEB_GAMES, useGameModule } from '../games';
import { useLocalMatch } from '../games/match';
import { botName } from '../games/names';
import { GameHeader } from '../ui/Chrome';
import { sfx } from '../lib/sfx';
import { NotFound } from './NotFound';
import { navigate } from '../lib/router';

export function Play({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const g = findGame(id);
  const web = WEB_GAMES[id];
  const mod = useGameModule(web ? id : undefined);
  const engine = mod?.engine;
  const [myName, setMyName] = usePref(K.name, '');
  const [count, setCount] = useState(web?.defaultCount ?? 2);
  const [started, setStarted] = useState<{ players: PlayerInfo[] } | null>(null);
  if (!g || !web) return <NotFound />;
  const title = gameName(g, lang);

  if (started && mod) return <Running mod={mod} italian={web.italian} id={id} title={title} players={started.players} onQuit={() => setStarted(null)} />;

  const start = () => {
    sfx('coin');
    const players: PlayerInfo[] = Array.from({ length: count }, (_, i) =>
      i === 0 ? { name: myName.trim() || t('common.you'), bot: false } : { name: botName(i - 1), bot: true });
    setStarted({ players });
  };

  return (
    <div className="page">
      <GameHeader title={title} italian={web.italian} rulesFor={id} />
      <section className="frame" style={{ ['--accent' as string]: 'var(--cyan)', padding: 28, maxWidth: 720, display: 'flex', flexDirection: 'column', gap: 24 } as React.CSSProperties}>
        <h2 className="pix yellow" style={{ fontSize: 16 }}>{t(web.defaultCount === 1 ? 'setup.local' : 'setup.solo')}</h2>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <span className="pix" style={{ fontSize: 12, color: 'var(--cyan)', minWidth: 140 }}>{t('setup.players')}</span>
          <div role="radiogroup" aria-label={t('setup.players')} style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(engine?.counts ?? []).map((n) => (
              <button key={n} type="button" role="radio" aria-checked={n === count} className={`btn ${n === count ? 'btn--sel' : ''}`}
                onClick={() => { setCount(n); sfx('move'); }} style={{ minWidth: 48, justifyContent: 'center' }}>{n}</button>
            ))}
          </div>
          {engine?.teams?.(count) && <span className="muted">{t('common.team')} 2 × 2</span>}
        </div>
        <label style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
          <span className="pix" style={{ fontSize: 12, color: 'var(--cyan)', minWidth: 140 }}>{t('setup.name')}</span>
          <input className="term" value={myName} maxLength={16} placeholder={t('common.you')} onChange={(e) => { setMyName(e.target.value); sfx('type'); }}
            onKeyDown={(e) => { if (e.key === 'Enter') start(); }} />
        </label>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center' }}>
          <button type="button" className="btn btn--fill btn--big" onClick={start} disabled={!engine} autoFocus>{t('setup.start')}</button>
          <button type="button" className="btn" style={{ ['--c' as string]: 'var(--cyan)' }} onClick={() => { sfx('select'); navigate(`/r/new?game=${id}&n=${count}`); }}>
            {t('setup.online')}
          </button>
        </div>
      </section>
    </div>
  );
}

function Running({ mod, italian, id, title, players, onQuit }: { mod: GameModule; italian?: boolean; id: string; title: string; players: PlayerInfo[]; onQuit: () => void }) {
  const { t } = useI18n();
  const options = useMemo(() => undefined, []);
  const engine: GameEngine = mod.engine;
  const m = useLocalMatch(engine, players, options);
  const others = players.slice(1).map((p) => p.name).join(', ');
  return (
    <div className="page page--game">
      <GameHeader title={title} subtitle={others ? t(engine.coop ? 'common.with' : 'common.vs', { names: others }) : undefined} italian={italian} rulesFor={id}
        extra={<button type="button" className="btn" onClick={() => { sfx('back'); onQuit(); }}>{t('common.newGame')}</button>} />
      <mod.Table m={m} />
      {m.error && <p className="muted" role="alert">{m.error}</p>}
    </div>
  );
}
