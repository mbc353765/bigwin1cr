# BigWin1CR — Agsoft Games Merchant App

Player lobby + admin panel for the Agsoft Games merchant API (V5 adapter, demo mode fallback). Plain Node.js (node:http + node:crypto), zero npm dependencies.

- `server/` — HTTP server, store, seed, env loader
- `provider/` — Agsoft V5 API adapter
- `public/` — player SPA (`index.html`, `app.js`, `home.js`, `pay.js`) and admin panel (`admin.html`, `admin.js`)
- `scripts/`, `tests/`, `deploy/`, `nginx/` — probe, smoke tests, VPS deploy and reverse-proxy configs
- `Dockerfile`, `docker-compose.yml`, `render.yaml` — container and Render deployment

Configuration is via environment variables; see `.env.example` and `.env.production.example` for the full list. Never commit a real `.env`.

Full documentation (Bengali + English summary): see the project README in the repository.

## Agsoft single-wallet callbacks

In single-wallet mode Agsoft calls these merchant-side endpoints (POST JSON, no session cookie):

| Endpoint | Purpose |
|---|---|
| `POST {PUBLIC_BASE_URL}/wallet/balance` | Query player wallet balance |
| `POST {PUBLIC_BASE_URL}/player/info` | Query player information |
| `POST {PUBLIC_BASE_URL}/wallet/bet` | Bet notification (debit) |
| `POST {PUBLIC_BASE_URL}/wallet/win` | Settlement / payout notification (credit; `type` = `win` or `bet_win`) |
| `POST {PUBLIC_BASE_URL}/wallet/cancel` | Order cancellation (refund) |

The same routes are mirrored under `/api/agsoft/wallet/balance`, `/api/agsoft/wallet/bet`,
`/api/agsoft/wallet/win`, `/api/agsoft/wallet/cancel` and `/api/agsoft/player/info`.
Responses use the Agsoft envelope `{ code: "C10000", msg: "Request succeeded", success: true, data: { merchantBetId, balance } }`
where `balance` is a fixed-point string such as `"108.50"`.

**বাংলা:** Agsoft-এর single-wallet মোডে গেম চালু করতে হলে Agsoft-কে উপরের ৫টি callback URL দিতে হবে
(Agsoft merchant admin/configuration-এ)। এগুলো ছাড়া `/game/v5/game/url` কল `G20008 — 查询余额异常: 访问路径不存在`
দেয়, কারণ Agsoft ব্যালেন্স/বেট/উইন/ক্যান্সেলের জন্য আপনার সার্ভারের এই path-গুলো কল করে। `PUBLIC_BASE_URL`
env-এ আপনার পাবলিক ডোমেইন (যেমন `https://play.example.com`) বসান; না দিলে অ্যাডমিন request host থেকে URL দেখাবে।
ঐচ্ছিকভাবে `AGSOFT_CALLBACK_SECRET` সেট করলে Agsoft-কে হেডার `X-CALLBACK-SECRET` (বা `?secret=`) পাঠাতে হবে।
সব callback লগ অ্যাডমিন প্যানেলের **Agsoft কলব্যাক** সেকশনে দেখা যায়। বিস্তারিত: `DEPLOY.md`।
