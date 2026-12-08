import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import sirv from 'sirv';
import { WebSocketServer } from 'ws';
import type { ClientMsg } from '@enri-games/engine';
import { Lobby, Conn } from './rooms';

const MAX_MSG = 16 * 1024;

export function createApp(webDist: string | null) {
  const lobby = new Lobby();
  const hasWeb = !!webDist && fs.existsSync(path.join(webDist, 'index.html'));
  const assets = hasWeb
    ? sirv(webDist!, {
        single: true, // SPA fallback to index.html
        etag: true,
        // serve the .br / .gz files written at build time (see apps/web/vite.config.ts)
        brotli: true,
        gzip: true,
        setHeaders(res, pathname) {
          if (pathname.startsWith('/assets/') || pathname.startsWith('/fonts/')) {
            // content-hashed bundles and versioned font files never change
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (pathname.startsWith('/cards/')) {
            // stable names that `npm run cards` may regenerate: long cache, revalidated by ETag after a month
            res.setHeader('Cache-Control', 'public, max-age=2592000, stale-while-revalidate=86400');
          } else if (pathname === '/favicon.svg') {
            res.setHeader('Cache-Control', 'public, max-age=86400');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    : null;

  const server = http.createServer((req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    if (req.url === '/healthz') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, rooms: lobby.rooms.size }));
      return;
    }
    if (assets) return assets(req, res, () => { res.statusCode = 404; res.end('Not found'); });
    res.writeHead(503).end('web build missing');
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });
  wss.on('connection', (ws) => {
    const conn: Conn = { ws, client: null, name: 'Player', room: null };
    let alive = true;
    ws.on('pong', () => { alive = true; });
    const ping = setInterval(() => {
      if (!alive) { ws.terminate(); return; }
      alive = false;
      ws.ping();
    }, 25_000);
    ws.on('message', (data) => {
      let m: ClientMsg;
      try { m = JSON.parse(String(data)); } catch { return; }
      if (!m || typeof m !== 'object' || typeof m.t !== 'string') return;
      try { lobby.handle(conn, m); } catch (e) { console.error('handler error', e); }
    });
    ws.on('close', () => { clearInterval(ping); lobby.detach(conn); });
    ws.on('error', () => ws.terminate());
  });

  const close = () => new Promise<void>((resolve) => {
    for (const r of lobby.rooms.values()) r.dispose();
    lobby.stop();
    for (const c of wss.clients) c.terminate();
    wss.close();
    server.close(() => resolve());
  });

  return { server, lobby, hasWeb, close };
}
