# BuddyBase Server

Open-source **MIT** server software for BuddyBase. Fastify + TypeScript + PostgreSQL + Redis + LiveKit; parent dashboard `apps/web`. No client/Tauri code, no secrets.

- `apps/server`: API + WebSocket + server-authoritative safety/time rules + SMTP + LiveKit
- `apps/web`: parent dashboard
- `packages/shared`: local shared schemas/types for server + dashboard
- `deploy`: systemd/Docker notes
- Client is separate: `https://github.com/Flyhton/buddybase`

```bash
corepack pnpm install --allow-build=esbuild
cp .env.example .env
docker compose up -d
corepack pnpm db:migrate
corepack pnpm -r build
corepack pnpm dev:server   # :3001
corepack pnpm dev:web      # :5173
```

Never commit `.env`, keys, SMTP/SSH/Tauri secrets. `.env.example` has no real credentials.
