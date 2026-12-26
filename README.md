# BigWin1CR — Agsoft Games Merchant App

Player lobby + admin panel for the Agsoft Games merchant API (V5 adapter, demo mode fallback). Plain Node.js (node:http + node:crypto), zero npm dependencies.

- `server/` — HTTP server, store, seed, env loader
- `provider/` — Agsoft V5 API adapter
- `public/` — player SPA (`index.html`, `app.js`, `home.js`, `pay.js`) and admin panel (`admin.html`, `admin.js`)
- `scripts/`, `tests/`, `deploy/`, `nginx/` — probe, smoke tests, VPS deploy and reverse-proxy configs
- `Dockerfile`, `docker-compose.yml`, `render.yaml` — container and Render deployment

Configuration is via environment variables; see `.env.example` and `.env.production.example` for the full list. Never commit a real `.env`.

Full documentation (Bengali + English summary): see the project README in the repository.
