import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app';

const PORT = Number(process.env.PORT ?? 8080);
const here = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIST = process.env.WEB_DIST ?? path.resolve(here, '../../web/dist');

const app = createApp(WEB_DIST);
app.server.listen(PORT, () => console.log(`games server listening on :${PORT}${app.hasWeb ? '' : ' (no web build found at ' + WEB_DIST + ')'}`));

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => { void app.close().then(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });
}
