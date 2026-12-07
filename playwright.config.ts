import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.E2E_PORT ?? 8090);

export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  fullyParallel: false,
  reporter: [['list']],
  use: { baseURL: process.env.E2E_BASE ?? `http://127.0.0.1:${PORT}`, viewport: { width: 1280, height: 900 }, locale: 'en-US' },
  webServer: process.env.E2E_BASE ? undefined : {
    command: `PORT=${PORT} node apps/server/dist/server.js`,
    url: `http://127.0.0.1:${PORT}/healthz`,
    reuseExistingServer: false,
  },
});
