import { useI18n } from '../i18n';
import { DECKS } from '../cards/decks';
import { GameHeader } from '../ui/Chrome';

export function Credits() {
  const { t } = useI18n();
  return (
    <div className="page">
      <GameHeader title={t('credits.title')} />
      <article className="frame" style={{ ['--accent' as string]: 'var(--cyan)', padding: '24px 28px', maxWidth: 900, fontSize: 24 } as React.CSSProperties}>
        <h2 className="pix" style={{ fontSize: 14, color: 'var(--magenta)', marginBottom: 12 }}>{t('credits.cards')}</h2>
        <p style={{ marginTop: 0 }}>{t('credits.note')}</p>
        <ul style={{ paddingLeft: 24 }}>
          {DECKS.map((d) => (
            <li key={d.id} style={{ marginBottom: 12 }}>
              <strong className="yellow">{d.name}</strong>
              <ul style={{ paddingLeft: 20 }}>
                {d.source.map((s) => (
                  <li key={s.url}>
                    <a href={s.url} target="_blank" rel="noreferrer">{s.title}</a> · {s.author} · {s.licenseUrl ? <a href={s.licenseUrl} target="_blank" rel="noreferrer">{s.license}</a> : s.license}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
        <h2 className="pix" style={{ fontSize: 14, color: 'var(--magenta)', margin: '24px 0 12px' }}>{t('credits.fonts')}</h2>
        <ul style={{ paddingLeft: 24 }}>
          <li>Press Start 2P · CodeMan38 · <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a></li>
          <li>VT323 · Peter Hull · <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a></li>
        </ul>
      </article>
    </div>
  );
}
