import { useI18n } from '../i18n';
import { findGame, gameName } from '../catalogue';
import { WEB_GAMES, useGameModule } from '../games';
import { GameHeader } from '../ui/Chrome';
import { Link } from '../lib/router';
import { NotFound } from './NotFound';

export function Rules({ id }: { id: string }) {
  const { t, lang } = useI18n();
  const g = findGame(id);
  const web = WEB_GAMES[id];
  const mod = useGameModule(web ? id : undefined);
  if (!g || !web) return <NotFound />;
  const name = gameName(g, lang);
  return (
    <div className="page">
      <GameHeader title={t('rules.title', { game: name })} />
      <article className="frame" style={{ ['--accent' as string]: 'var(--cyan)', padding: '24px 28px', maxWidth: 860, fontSize: 26, lineHeight: 1.25 } as React.CSSProperties}>
        {mod?.rules[lang].map((p, i) =>
          p.startsWith('## ')
            ? <h2 key={i} className="pix" style={{ fontSize: 14, color: 'var(--magenta)', margin: i ? '24px 0 10px' : '0 0 10px' }}>{p.slice(3)}</h2>
            : <p key={i} style={{ margin: '0 0 10px' }}>{p}</p>,
        )}
      </article>
      <div><Link to={`/play/${id}`} className="btn btn--fill btn--big">{t('rules.play')} {name}</Link></div>
    </div>
  );
}
