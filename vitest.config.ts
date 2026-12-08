import { defineConfig } from 'vitest/config';
export default defineConfig({ test: { include: ['packages/**/*.test.ts', 'apps/server/**/*.test.ts'], alias: { '@enri-games/engine': new URL('./packages/engine/src/index.ts', import.meta.url).pathname }, testTimeout: 60000 } });
