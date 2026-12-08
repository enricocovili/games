# Enri's games · games.enricocovili.com

Retro-arcade card-game platform: Italian classics with real regional card scans, rummy, poker and original co-op games.
Play solo against bots, or online with friends via a room link (no accounts: a nickname is stored in the browser).

## Layout

```
packages/engine/   pure game rules + bots, shared by browser and server (vitest)
apps/web/          Vite + React UI (arcade design system, tables, rooms)
apps/server/       Node server: serves apps/web/dist and runs realtime rooms on /ws
scripts/cards/     downloads public-domain card scans from Wikimedia Commons and slices them
e2e/               Playwright browser tests
deploy/            reverse-proxy examples (Caddy, nginx, Traefik)
```

Every game implements one interface (`packages/engine/src/core/types.ts`): `setup / toAct / apply / pending / step / view / result / bot`.
Solo mode runs it in the browser; online the server is authoritative and sends each player only `view(state, seat)`,
so hidden cards never reach other browsers.

## Develop

```sh
npm install
npm run dev:server     # realtime server on :8080 (rooms)
npm run dev            # Vite on :5173 (proxies /ws to :8080)
```

## Test

```sh
npm test               # engine rules, thousands of seeded bot games, view-privacy checks, room server
npm run build && npx playwright test   # browser end-to-end (menu, solo game, two-browser online room)
```

## Card images

```sh
npm run cards                 # all decks
node scripts/cards/build.mjs napoletane piacentine
```

Each card is written at several widths (`<code>.webp` = 300px, plus `<code>-150.webp` / `<code>-600.webp` when the
source has that much detail); `ui/Card.tsx` serves them with `srcset`, sized for the card's real on-screen size.
Originals are cached in `scripts/cards/.src/` (git-ignored); output goes to `apps/web/public/cards/<deck>/` and
`apps/web/src/cards/decks.json` (sources, authors and licences, shown on `/credits`).
Card codes: Italian `d7` = 7 di denari (suits d c s b, ranks 1–10 with 8 Fante, 9 Cavallo, 10 Re); French `Qh`, `Ts`, jokers `Xr`/`Xb`.

## Deploy (production: debian-server)

Production follows `~/server-architecture.md` / `/opt/stacks/README.md`:

- Stack: `/opt/stacks/games-website/compose.yaml` (project `games-website`), built from this repo, no published
  ports, on the external `webnet` network. Caddy (`/opt/stacks/caddy/conf/Caddyfile`) proxies
  `games.enricocovili.com` → `http://games-website:8080`, WebSocket `/ws` included.
- DNS: Porkbun CNAME `games` → `ip.enricocovili.com` (kept on the public IP by ddns-updater).
- No persistent state: rooms live in memory, so a restart ends games in progress.

Update after changes:

```sh
cd /opt/stacks/games-website && docker compose up -d --build
```

This repo's `docker-compose.yml` is for local testing only (publishes `127.0.0.1:8080`).
`deploy/` holds generic Caddy/nginx/Traefik examples for other servers.
