import { useEffect } from 'react';
import { match, usePath } from './lib/router';
import { useI18n } from './i18n';
import { Select } from './screens/Select';
import { Play } from './screens/Play';
import { Room } from './screens/Room';
import { Rules } from './screens/Rules';
import { Credits } from './screens/Credits';
import { NotFound } from './screens/NotFound';

export function App() {
  const path = usePath();
  const { lang } = useI18n();
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  let page;
  let m;
  if (path === '/') page = <Select />;
  else if ((m = match('/play/:game', path))) page = <Play key={m.game} id={m.game} />;
  else if ((m = match('/r/:code', path))) page = <Room code={m.code} />;
  else if ((m = match('/rules/:game', path))) page = <Rules id={m.game} />;
  else if (path === '/credits') page = <Credits />;
  else page = <NotFound />;
  return (
    <>
      <main>{page}</main>
      <div className="scanlines" aria-hidden="true" />
    </>
  );
}
