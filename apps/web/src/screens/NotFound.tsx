import { useI18n } from '../i18n';
import { Link } from '../lib/router';

export function NotFound() {
  const { t } = useI18n();
  return (
    <div className="page" style={{ alignItems: 'flex-start' }}>
      <h1 className="yellow" style={{ fontSize: 22 }}>404 · {t('nf.title')}</h1>
      <Link to="/" className="btn btn--fill btn--big">{t('common.menuPlain')}</Link>
    </div>
  );
}
