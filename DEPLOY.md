# BigWin1CR — VPS প্রোডাকশন ডিপ্লয়মেন্ট গাইড (বাংলা)

এই ফোল্ডারে (`agsoft-app/`) এখন সম্পূর্ণ প্রোডাকশন ডিপ্লয়মেন্ট প্যাকেজ আছে — একটি VPS আর একটি ডোমেইন পেলেই **দুই-তিনটি কমান্ডে** পুরো সাইট (প্লেয়ার লবি + `/admin`) HTTPS-সহ লাইভ করা যাবে। ডোমেইন না থাকলেও VPS-এর IP দিয়ে HTTP-তে পরীক্ষা করা যায়।

> এই গাইডে ব্যবহৃত সব কমান্ড **VPS-এর ভেতরে** চালাবেন (আপনার নিজের কম্পিউটারে নয়)। `play.example.com`-এর জায়গায় আপনার ডোমেইন বসান।

---

## ০. প্রথমে যা বুঝে নিন

| বিষয় | সংক্ষেপে |
|---|---|
| অ্যাপ | Node.js ≥ 20, **কোনো npm dependency নেই** — `node server/index.js` |
| পোর্ট | অ্যাপ `127.0.0.1:3000`-এ শোনে (বাইরে থেকে সরাসরি নয়); পাবলিক 80/443 সামলায় nginx বা Caddy |
| ডেটা | `data/store.json` (প্লেয়ার, ব্যালেন্স, ট্রানজেকশন, গেম সেটিংস, সেশন) |
| কনফিগ | সব কিছু `.env`-এ (Agsoft ক্রেডেনশিয়াল, `ADMIN_PASSWORD`, `DEMO_MODE`, `DOMAIN`…) |
| দুইটি পথ | **A)** Docker Compose + Caddy (সবচেয়ে সহজ, অটো HTTPS) · **B)** systemd + nginx + certbot (Docker ছাড়া) |
| এক কমান্ডে সেটআপ | `sudo bash deploy/setup.sh play.example.com` (অথবা `--mode docker`) — উপরের দুই পথের যেকোনোটি স্বয়ংক্রিয়ভাবে করে দেয়, বারবার চালালেও নিরাপদ |
| লাইভ vs ডেমো | Agsoft লাইভ auth যাচাই না হওয়া পর্যন্ত **`DEMO_MODE=true`** রাখুন। অ্যাপের সব স্ক্রিন তখন স্পষ্টভাবে `DEMO` লেবেলসহ ডেমো ডেটায় চলবে। |

**নিরাপত্তা:** আসল `.env` কখনো git-এ কমিট করবেন না, কাউকে পাঠাবেন না। `.env` ফাইলের পারমিশন `640` (মালিক root, গ্রুপ agsoft) রাখুন — `setup.sh` এটাই করে।

---

## ১. যা যা লাগবে

1. **VPS** — Ubuntu 22.04 / 24.04 LTS বা Debian 12 (1 vCPU, 1 GB RAM, 10 GB ডিস্ক যথেষ্ট; ২ GB RAM আরামদায়ক)। SSH ключ দিয়ে লগইন করতে পারলে ভালো।
2. **ডোমেইন** — যেমন `play.example.com` (বা `example.com`)। ডোমেইন প্রোভাইডারের DNS প্যানেলে যাবেন।
3. **Agsoft merchant তথ্য** — merchant code (sn), username, password, secret key, fee rate, wallet mode (`.env`-এ বসাবেন)।
4. **VPS-এর আউটবাউন্ড IP Agsoft-কে হোয়াইটলিস্ট করতে বলা** — VPS-এ `curl -4 -s ifconfig.me` চালিয়ে IP দেখে Agsoft integration contact-কে দিন। এটা না হলে লাইভ কল `C10003`/ব্লকড হতে পারে।

### DNS A রেকর্ড কীভাবে বসাবেন

ডোমেইন প্রোভাইডারের DNS ম্যানেজমেন্টে গিয়ে:

| Type | Name / Host | Value / Points to | TTL |
|---|---|---|---|
| `A` | `play` (অথবা `@` যদি মূল ডোমেইন ব্যবহার করেন) | `<আপনার VPS-এর IPv4>` | 300 (বা Auto) |
| `A` | `www` (ঐচ্ছিক) | `<একই VPS IPv4>` | 300 |
| `AAAA` | **খালি রাখুন বা মুছুন** | — | — |

- `AAAA` রেকর্ড থাকলে Caddy/certbot IPv6-তে যেতে চাইবে; VPS-এ IPv6 না থাকলে সমস্যা হবে — তাই ডিলিট করুন।
- রেকর্ড বসানোর পর যাচাই করুন (নিজের কম্পিউটার থেকে):

```bash
dig +short play.example.com A
# অথবা
nslookup play.example.com
```

আউটপুটে আপনার VPS-এর IP দেখালেই DNS প্রস্তুত। প্রপাগেট হতে ৫ মিনিট থেকে কয়েক ঘণ্টা লাগতে পারে। **DNS না মিলে TLS সার্টিফিকেট ইস্যু হবে না** — তখন `--no-ssl` দিয়ে আগে HTTP-তে চালু করে পরে সার্টিফিকেট নিতে পারেন।

---

## ২. ফাইলগুলো কোথায় কী

```
agsoft-app/
├── Dockerfile                  # node:22-alpine, non-root (uid 10001), HEALTHCHECK /api/health, VOLUME /app/data
├── .dockerignore               # .env, data/, docs/, tests/ ইত্যাদি ইমেজে যায় না
├── docker-compose.yml          # app (env_file .env, volume agsoft_data, restart unless-stopped) + Caddy (profile https)
├── .env.production.example     # প্রোডাকশন .env-এর টেমপ্লেট (প্লেসহোল্ডার)
├── nginx/
│   ├── agsoft.conf             # nginx reverse proxy (WebSocket/SSE headers, gzip, /img ক্যাশ, client_max_body_size, certbot নোট)
│   └── Caddyfile               # Caddy অল্টারনেটিভ — অটোমেটিক HTTPS (docker compose --profile https)
├── deploy/
│   ├── agsoft.service          # systemd ইউনিট (dedicated user agsoft, /opt/agsoft-app, EnvironmentFile, Restart=always)
│   ├── setup.sh                # এক-কমান্ড VPS বুটস্ট্র্যাপ (idempotent) — systemd অথবা docker
│   └── update.sh               # আপডেট (git pull / rsync + ব্যাকআপ + restart + health check)
├── DEPLOY.md                   # এই ফাইল
├── .env                        # আসল কনফিগ (gitignored) — VPS-এ আলাদা করে বানাবেন
└── data/store.json             # রানটাইম স্টেট (ভলিউম/ব্যাকআপে থাকে)
```

---

## ৩. VPS-এ অ্যাপটি পৌঁছানোর উপায়

আপনার কম্পিউটার থেকে `agsoft-app` ফোল্ডারটি VPS-এ তুলুন (`.env` ছাড়া — `.env` VPS-এ নিজে বানাবেন):

```bash
# আপনার কম্পিউটারে, agsoft-app-এর ঠিক উপরের ফোল্ডার থেকে:
rsync -av --exclude '.env' --exclude 'node_modules' --exclude 'work' --exclude 'files' --exclude 'docs' --exclude 'data/*.json' \
  ./agsoft-app/ ubuntu@<VPS_IP>:/tmp/agsoft-app/

# তারপর VPS-এ:
ssh ubuntu@<VPS_IP>
sudo mkdir -p /opt/agsoft-app
sudo cp -r /tmp/agsoft-app/. /opt/agsoft-app/
cd /opt/agsoft-app
```

> বিকল্প: কোড GitHub-এ রাখলে VPS-এ `sudo git clone <repo-url> /opt/agsoft-app` করেও নিতে পারেন — তাহলে `deploy/update.sh` পরে `git pull` ব্যবহার করবে।

---

## ৪. পথ A — Docker Compose + Caddy (সবচেয়ে সহজ, অটো HTTPS)

**যা হবে:** `app` কনটেইনার (non-root, `127.0.0.1:3000`-এ বাইন্ড) + `caddy` কনটেইনার (80/443, Let's Encrypt সার্টিফিকেট অটো নেয় ও রিনিউ করে)। ডেটা থাকে `agsoft_data` ভলিউমে।

### ৪.১ এক কমান্ডে (সুপারিশকৃত)

```bash
cd /opt/agsoft-app
sudo bash deploy/setup.sh play.example.com --mode docker --email you@example.com
```

স্ক্রিপ্টটি Docker + Compose plugin ইনস্টল করবে, `.env` বানাবে (শক্তিশালী `ADMIN_PASSWORD` ও `SESSION_SECRET` জেনারেট করে, `DOMAIN`, `TRUST_PROXY=true` বসাবে), ufw-তে 80/443 খুলবে, `docker compose --profile https up -d --build` চালাবে এবং শেষে হেলথ চেক দেখাবে।

### ৪.২ নিজে হাতে (স্ক্রিপ্ট ছাড়া)

```bash
# ১) Docker + Compose plugin (একবারই)
curl -fsSL https://get.docker.com | sudo sh
sudo apt-get install -y docker-compose-plugin

# ২) .env বানান
cd /opt/agsoft-app
sudo cp .env.production.example .env
sudo nano .env
#   DOMAIN=play.example.com
#   ADMIN_EMAIL=you@example.com
#   ADMIN_PASSWORD=<শক্তিশালী পাসওয়ার্ড>      (যেমন: openssl rand -base64 24 | tr -d '/+=' | cut -c1-20)
#   SESSION_SECRET=<openssl rand -hex 32 এর আউটপুট>
#   DEMO_MODE=true            (Agsoft live auth ভেরিফাই না হওয়া পর্যন্ত)
#   AGSOFT_MERCHANT_CODE / AGSOFT_SECRET_KEY / AGSOFT_USERNAME / AGSOFT_PASSWORD / AGSOFT_MERCHANT_NAME বসান
sudo chmod 600 .env

# ৩) ফায়ারওয়াল
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw --force enable

# ৪) চালু করুন (Caddy সহ, অটো HTTPS)
sudo docker compose --profile https up -d --build

# ৫) যাচাই
sudo docker compose ps
curl -fsS http://127.0.0.1:3000/api/health
curl -fsS https://play.example.com/api/health
```

**শুধু HTTP-তে (TLS ছাড়া, DNS না থাকলে):**

```bash
sudo docker compose up -d --build          # শুধু app, 127.0.0.1:3000-এ
curl -fsS http://127.0.0.1:3000/api/health
```

**Caddy ছাড়া nginx ব্যবহার করতে চাইলে (Docker-এ):** `app` চালু রাখুন (`docker compose up -d --build`) এবং হোস্টের nginx-এ `nginx/agsoft.conf` বসান; সেখানে `/img` ব্লকটি কমেন্ট/মুছে দিন (ইমেজ কনটেইনার থেকেই সার্ভ হবে)।

**`.env` বদলালে:**

```bash
cd /opt/agsoft-app && sudo docker compose --profile https up -d   # কনটেইনার রিক্রিয়েট করে নতুন env নেয়
```

**লগ:**

```bash
cd /opt/agsoft-app
sudo docker compose logs -f app
sudo docker compose logs -f caddy
```

**বন্ধ / রিস্টার্ট (ডেটা ভলিউম অটুট থাকে):**

```bash
sudo docker compose --profile https down      # থামায় (ভলিউম মোছে না)
sudo docker compose --profile https up -d     # আবার চালু
```

> ⚠️ `docker compose down -v` **করবেন না** — `-v` দিলে `agsoft_data` ভলিউম (সব প্লেয়ার/ব্যালেন্স/ট্রানজেকশন) মুছে যাবে।

**Docker-এ ব্যাকআপ/রিস্টোর:**

```bash
# ব্যাকআপ (ভলিউম থেকে store.json বের করা)
cd /opt/agsoft-app
sudo docker run --rm -v agsoft-app_agsoft_data:/data -v "$PWD/backups":/backup alpine \
  sh -c 'mkdir -p /backup && cp /data/store.json /backup/store-$(date +%Y%m%d-%H%M%S).json'

# রিস্টোর (ফাইলটা backups/ এ রেখে)
sudo docker compose --profile https stop app
sudo docker run --rm -v agsoft-app_agsoft_data:/data -v "$PWD/backups":/backup alpine \
  sh -c 'cp /backup/store-YYYYMMDD-HHMMSS.json /data/store.json && chown 10001:10001 /data/store.json'
sudo docker compose --profile https start app
```

> ভলিউমের নাম সাধারণত `agsoft-app_agsoft_data` (compose project name `agsoft-app`)। `docker volume ls | grep agsoft` দিয়ে নিশ্চিত করুন।

---

## ৫. পথ B — systemd + nginx + certbot (Docker ছাড়া)

**যা হবে:** Node অ্যাপ `agsoft` ইউজারে `systemd` সার্ভিস হিসেবে `/opt/agsoft-app` থেকে চলে; nginx 80/443 সামলায়; certbot Let's Encrypt সার্টিফিকেট বসায় ও অটো-রিনিউ করে।

### ৫.১ এক কমান্ডে (সুপারিশকৃত)

```bash
cd /opt/agsoft-app
sudo bash deploy/setup.sh play.example.com --email you@example.com
# ডিফল্ট মোডই systemd
```

স্ক্রিপ্টটি: Node 22 LTS ইনস্টল → `agsoft` সিস্টেম ইউজার → `/opt/agsoft-app`-এ কোড কপি → `.env` তৈরি (শক্তিশালী পাসওয়ার্ডসহ) → `deploy/agsoft.service` ইনস্টল ও চালু → nginx সাইট কনফিগ (`__DOMAIN__` রিপ্লেস) → `certbot --nginx` → ufw → হেলথ চেক। **DNS আগে থেকেই VPS-এর দিকে থাকলে** certbot প্রথমবারেই সফল হবে।

DNS এখনো প্রস্তুত না হলে:

```bash
sudo bash deploy/setup.sh play.example.com --no-ssl
# DNS ঠিক হওয়ার পর:
sudo certbot --nginx -d play.example.com --redirect --agree-tos -m you@example.com
```

### ৫.২ নিজে হাতে (স্ক্রিপ্ট ছাড়া)

```bash
# ১) Node.js 22 LTS
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs
node -v    # v22.x হওয়া উচিত (>= 20 হলেই চলবে)

# ২) ইউজার ও ফোল্ডার
sudo useradd --system --home-dir /opt/agsoft-app --shell /usr/sbin/nologin --user-group agsoft
sudo mkdir -p /opt/agsoft-app/data
# (কোড আগেই /opt/agsoft-app-এ কপি করা আছে ধরে নিচ্ছি)
sudo chown -R agsoft:agsoft /opt/agsoft-app/data
sudo chown -R root:root /opt/agsoft-app/server /opt/agsoft-app/provider /opt/agsoft-app/public /opt/agsoft-app/scripts /opt/agsoft-app/package.json

# ৩) .env
cd /opt/agsoft-app
sudo cp .env.production.example .env
sudo nano .env         # DOMAIN, ADMIN_PASSWORD, SESSION_SECRET, AGSOFT_*, DEMO_MODE=true, TRUST_PROXY=true
sudo chown root:agsoft .env && sudo chmod 640 .env

# ৪) systemd
sudo cp deploy/agsoft.service /etc/systemd/system/agsoft.service
sudo systemctl daemon-reload
sudo systemctl enable --now agsoft
sudo systemctl status agsoft --no-pager
curl -fsS http://127.0.0.1:3000/api/health

# ৫) nginx
sudo apt-get install -y nginx
sudo rm -f /etc/nginx/sites-enabled/default
sudo sed 's/__DOMAIN__/play.example.com/g' nginx/agsoft.conf | sudo tee /etc/nginx/sites-available/agsoft.conf > /dev/null
sudo ln -sf /etc/nginx/sites-available/agsoft.conf /etc/nginx/sites-enabled/agsoft.conf
sudo nginx -t && sudo systemctl reload nginx

# ৬) HTTPS (Let's Encrypt)
sudo apt-get install -y certbot python3-certbot-nginx
sudo certbot --nginx -d play.example.com --redirect --agree-tos -m you@example.com
sudo certbot renew --dry-run          # অটো-রিনিউ টেস্ট
```

**`.env` বদলালে:**

```bash
sudo systemctl restart agsoft
```

**লগ ও স্ট্যাটাস:**

```bash
journalctl -u agsoft -f                    # অ্যাপ লগ
journalctl -u agsoft -n 100 --no-pager
tail -f /var/log/nginx/agsoft.access.log   # nginx অ্যাক্সেস লগ
tail -f /var/log/nginx/agsoft.error.log
sudo systemctl status agsoft nginx
```

**ব্যাকআপ ও রিস্টোর (systemd):**

```bash
# ব্যাকআপ (স্ক্রিপ্টে সহায়ক ফাংশন নেই, সরাসরি কপি)
sudo mkdir -p /opt/agsoft-app/backups
sudo cp /opt/agsoft-app/data/store.json /opt/agsoft-app/backups/store-$(date +%Y%m%d-%H%M%S).json
sudo ls -lt /opt/agsoft-app/backups | head

# রিস্টোর
sudo systemctl stop agsoft
sudo cp /opt/agsoft-app/backups/store-YYYYMMDD-HHMMSS.json /opt/agsoft-app/data/store.json
sudo chown agsoft:agsoft /opt/agsoft-app/data/store.json
sudo systemctl start agsoft
curl -fsS http://127.0.0.1:3000/api/health
```

**সার্ভিস বন্ধ/চালু:**

```bash
sudo systemctl stop agsoft      # বন্ধ
sudo systemctl start agsoft     # চালু
sudo systemctl restart agsoft   # রিস্টার্ট
```

---

## ৬. `.env` — প্রতিটি ভেরিয়েবলের মানে

`.env.production.example` কপি করে `.env` বানান। গুরুত্বপূর্ণগুলো:

| Variable | প্রোডাকশনে মান | ব্যাখ্যা |
|---|---|---|
| `DOMAIN` | `play.example.com` | আপনার ডোমেইন (Caddy ও setup.sh ব্যবহার করে) |
| `ADMIN_EMAIL` | `you@example.com` | Let's Encrypt অ্যাকাউন্ট ইমেইল |
| `PORT` | `3000` | অ্যাপের ভেতরের পোর্ট (বাইরে খোলার দরকার নেই) |
| `TRUST_PROXY` | `true` | nginx/Caddy-র পেছনে থাকায় `X-Forwarded-For`/`-Proto` থেকে আসল ক্লায়েন্ট IP ও https স্কিম পড়া হয়। সরাসরি ইন্টারনেটে খুললে `false`। |
| `LOG_REQUESTS` | `true` | `[access] <ip> <method> <path> <status> <ms>` ফরম্যাটে অ্যাক্সেস লগ (হেডার/বডি/টোকেন কখনো নয়) |
| `DEMO_MODE` | `true` | **Agsoft লাইভ auth ভেরিফাই না হওয়া পর্যন্ত `true` রাখুন।** `true` = স্পষ্টভাবে লেবেল করা ডেমো ডেটাসেট; `false` = শুধু লাইভ Agsoft কল, ব্যর্থ হলে সৎ error (কোনো ভুয়া ডেটা নয়)। |
| `ADMIN_PASSWORD` | শক্তিশালী (১৮+ অক্ষর) | `/admin` লগইন। `admin123` দিলে UI-তে সতর্কতা দেখায় — প্রোডাকশনে কখনো ব্যবহার করবেন না। |
| `SESSION_SECRET` | `openssl rand -hex 32` | সেশন/সিকিউরিটি কী (গোপন রাখুন) |
| `AGSOFT_MERCHANT_NAME` | আপনার merchant নাম | UI-তে দেখানো হয় |
| `AGSOFT_MERCHANT_CODE` | আপনার merchant code (sn) | V5 হেডার `X-MERCHANT-CODE` |
| `AGSOFT_USERNAME` / `AGSOFT_PASSWORD` | আপনার API লগইন | প্লেয়ার “Merchant Login”-এ যাচাই হয় |
| `AGSOFT_SECRET_KEY` | আপনার secret key | V5 HMAC সাইনিং কী — শুধু সার্ভারে, কখনো ব্রাউজারে নয় |
| `AGSOFT_FEE_RATE` / `AGSOFT_WALLET_MODE` | `6.00` / `single` | ফি রেট ও ওয়ালেট মোড (অ্যাডমিন Settings-এ বদলানো যায়) |
| `AGSOFT_NODE` | `asia` (ডিফল্ট) | `asia` \| `us` \| `sa` (South America) |
| `AGSOFT_API_ASIA` / `_US` / `_SA` | pre-prod URL | নোড URL |
| `AGSOFT_NODE_FALLBACK` | `true` | নির্বাচিত নোড DNS/connect-এ ব্যর্থ হলে অন্য নোডে চেষ্টা (শুধু transport error-এ) |
| `AGSOFT_CONTENT_PROCESSING_TYPE` | `HmacSHA256` | `X-CONTENT-PROCESSING-TYPE`-এর মান — Agsoft আপনার integration-এর জন্য যেটা বলে সেটাই দিন |
| `AGSOFT_TIMEOUT_MS` | `12000` | Agsoft রিকোয়েস্ট টাইমআউট (ms) |

`setup.sh` প্রথমবার `.env` বানানোর সময় `ADMIN_PASSWORD` (২০ অক্ষরের র্যান্ডম) ও `SESSION_SECRET` (৬৪ হেক্স) জেনারেট করে `.env`-এ লিখে দেয় এবং টার্মিনালে একবার দেখায় — নোট করে রাখুন। `AGSOFT_*` মানগুলো কিন্তু স্ক্রিপ্ট বসায় না; সেগুলো আপনাকে `.env`-এ বসাতে হবে (নিচের ধাপ ৭)।

---

## ৭. Agsoft লাইভ API চালু করার ধাপ

1. VPS-এ অ্যাপ চালু থাকা অবস্থায় `.env`-এ আপনার Agsoft ক্রেডেনশিয়াল বসান:

```bash
sudo nano /opt/agsoft-app/.env
# AGSOFT_MERCHANT_NAME, AGSOFT_MERCHANT_CODE, AGSOFT_USERNAME, AGSOFT_PASSWORD, AGSOFT_SECRET_KEY
```

2. রিস্টার্ট দিন: Docker হলে `sudo docker compose --profile https up -d`, systemd হলে `sudo systemctl restart agsoft`।
3. প্রোব চালান:

```bash
cd /opt/agsoft-app && sudo npm run probe        # অথবা অ্যাডমিন → Settings → “এখনই প্রোব করুন”
```

- `authVerified: true` (Agsoft `C10000` দেয়) → তখন `.env`-এ `DEMO_MODE=false` করে রিস্টার্ট করুন।
- `reachable: true` কিন্তু `code: C10003` (invalid request header) → Agsoft-এর integration config-এ আপনার merchant-এর header মান (বিশেষত `X-CONTENT-PROCESSING-TYPE`) বা IP allowlist এখনো সক্রিয় নয়। Agsoft contact-কে আপনার **VPS-এর আউটবাউন্ড IP** (`curl -4 -s ifconfig.me`) ও merchant code দিন। ততক্ষণ `DEMO_MODE=true` রাখুন — **কোনো ভুয়া লাইভ ডেটা দেখানো হবে না**।
- বর্তমান কোডে Asia/US pre-prod হোস্ট DNS রিজলভ না করলে অ্যাডাপ্টার South America নোডে ফলব্যাক করে; আপনার VPS থেকে তিনটি নোডই রিচেবল হলে `AGSOFT_NODE` দিয়ে পছন্দের নোড বেছে নিন।

> ⚠️ **VPS-এর আউটবাউন্ড IP হোয়াইটলিস্ট:** Agsoft সাধারণত IP allowlist করে। `curl -4 -s ifconfig.me`-এর আউটপুট Agsoft-কে দিন। IP বদলালে (VPS রিবিল্ড/মাইগ্রেশন) আবার জানাতে হবে।

---

## ৭.১ Agsoft single-wallet callback URL (লাইভ গেম লঞ্চের জন্য বাধ্যতামূলক)

Agsoft **single-wallet** মোডে গেম লঞ্চ (`POST /game/v5/game/url`) করার আগে Agsoft আপনার সার্ভারের wallet
callback URL-গুলো কল করে প্লেয়ারের ব্যালেন্স যাচাই ও বেট/উইন সেটেল করে। এই path-গুলো না থাকলে Agsoft
`G20008 — 查询余额异常: 访问路径不存在` দেয়। তাই Agsoft merchant configuration / Agsoft contact-কে নিচের
৫টি URL দিন (POST JSON, session cookie লাগে না):

| Endpoint | কী করে |
|---|---|
| `POST {PUBLIC_BASE_URL}/wallet/balance` | প্লেয়ারের ওয়ালেট ব্যালেন্স জিজ্ঞাসা |
| `POST {PUBLIC_BASE_URL}/player/info` | প্লেয়ারের তথ্য জিজ্ঞাসা |
| `POST {PUBLIC_BASE_URL}/wallet/bet` | বেট নোটিফিকেশন (ব্যালেন্স ডেবিট) |
| `POST {PUBLIC_BASE_URL}/wallet/win` | সেটেলমেন্ট/পেআউট (ব্যালেন্স ক্রেডিট; `type` = `win` / `bet_win`) |
| `POST {PUBLIC_BASE_URL}/wallet/cancel` | অর্ডার বাতিল (রিফান্ড) |

- `.env`-এ `PUBLIC_BASE_URL=https://play.example.com` (আপনার আসল ডোমেইন, শেষে `/` ছাড়া) বসান। না বসালে
  অ্যাডমিন প্যানেল বর্তমান request host থেকে URL দেখায় — প্রোডাকশনে সেট করাই ভালো।
- একই রুটগুলো `/api/agsoft/wallet/balance`, `/api/agsoft/wallet/bet`, `/api/agsoft/wallet/win`,
  `/api/agsoft/wallet/cancel` ও `/api/agsoft/player/info`-তেও মিরর করা আছে।
- ঐচ্ছিক সিকিউরিটি: `.env`-এ `AGSOFT_CALLBACK_SECRET=<গোপন স্ট্রিং>` দিলে Agsoft-কে প্রতিটি কলে হেডার
  `X-CALLBACK-SECRET: <স্ট্রিং>` (বা `?secret=<স্ট্রিং>`) পাঠাতে হবে; না দিলে endpoint খোলা থাকে।
- প্রতিটি callback-এর ইনকামিং payload key, ফলাফল, ব্যালেন্স ও status অ্যাডমিন প্যানেলের
  **Agsoft কলব্যাক** (`#/callbacks`) সেকশনে দেখা যায় — Agsoft-এর সাথে ডিবাগ করতে এখান থেকে দেখুন।
- রেসপন্স ফরম্যাট: `{ "code": "C10000", "msg": "Request succeeded", "success": true, "data": { "merchantBetId": "...", "balance": "108.50" } }`
  (ব্যালেন্স সবসময় fixed-point স্ট্রিং, যেমন `"108.50"`)। একই `transactionId` বারবার এলে আগের ফলাফলই ফেরত
  যায় — ব্যালেন্স দুইবার ডেবিট/ক্রেডিট হয় না।

**বাংলা সারমর্ম:** Agsoft-কে উপরের ৫টি URL (আপনার ডোমেইনসহ) দিন, `.env`-এ `PUBLIC_BASE_URL` বসিয়ে
সার্ভার রিস্টার্ট করুন, তারপর অ্যাডমিন → Agsoft কলব্যাক সেকশনে এসে প্রথম গেম লঞ্চে callback আসছে কিনা দেখুন।
`G20008 查询余额异常` আর না এলে live launch কাজ করবে।

---

## ৮. ডিপ্লয়ের পর যাচাই (Checklist)

```bash
# ১) অ্যাপ নিজে
curl -fsS http://127.0.0.1:3000/api/health

# ২) পাবলিক HTTPS (DNS + সার্টিফিকেট ঠিক থাকলে)
curl -fsS https://play.example.com/api/health
curl -sS -o /dev/null -w '%{http_code}\n' https://play.example.com/            # 200
curl -sS -o /dev/null -w '%{http_code}\n' https://play.example.com/admin       # 200
curl -sS -o /dev/null -w '%{http_code}\n' https://play.example.com/provider/jili  # 200

# ৩) লগইন + API (ডেমো)
TOKEN=$(curl -sS -X POST https://play.example.com/api/auth/login \
  -H 'Content-Type: application/json' -d '{"mode":"demo"}' | python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])')
curl -sS -H "Authorization: Bearer $TOKEN" 'https://play.example.com/api/games?provider=JILI' | head -c 300; echo

# ৪) অ্যাডমিন লগইন (পাসওয়ার্ড .env থেকে; নিচের কমান্ড পাসওয়ার্ড প্রিন্ট করে না)
source <(sudo grep -E '^(ADMIN_PASSWORD|DOMAIN)=' /opt/agsoft-app/.env | sed 's/^/export /')
curl -sS -X POST "https://${DOMAIN}/api/admin/login" -H 'Content-Type: application/json' \
  -d "{\"password\":\"${ADMIN_PASSWORD}\"}" | head -c 120; echo
```

ব্রাউজারে খুলে দেখুন: `https://play.example.com/` (ডেমো লগইন → লবি → JILI পেজ → গেম → ওয়ালেট) এবং `https://play.example.com/admin` (ড্যাশবোর্ড, প্লেয়ার, অ্যাপ্রুভাল, গেম, রিপোর্ট, সেটিংস)।

**সার্টিফিকেট যাচাই:**

```bash
curl -sSI https://play.example.com | head -1
echo | openssl s_client -servername play.example.com -connect play.example.com:443 2>/dev/null | openssl x509 -noout -subject -dates
```

**পোর্ট পরীক্ষা (বাইরে থেকে):** শুধু 22 (SSH), 80 ও 443 খোলা থাকা উচিত; 3000 বাইরে থেকে বন্ধ (Docker/systemd দুটোতেই 127.0.0.1-এ বাইন্ড)।

```bash
sudo ufw status verbose
sudo ss -tlnp | grep -E ':3000|:80 |:443 '
```

---

## ৯. ফায়ারওয়াল ও পোর্ট

| পোর্ট | ব্যবহার | খোলা? |
|---|---|---|
| 22/tcp | SSH | হ্যাঁ (শুধু আপনার IP থেকে হলে আরও নিরাপদ) |
| 80/tcp | Let's Encrypt HTTP-01 challenge + HTTPS রিডাইরেক্ট | হ্যাঁ |
| 443/tcp, 443/udp | HTTPS (HTTP/2, HTTP/3) | হ্যাঁ |
| 3000/tcp | Node অ্যাপ | **না** — শুধু 127.0.0.1 (nginx/Caddy প্রোক্সি করে) |

```bash
sudo ufw allow OpenSSH
sudo ufw allow 80/tcp
sudo ufw allow 443/tcp
sudo ufw allow 443/udp
sudo ufw --force enable
sudo ufw status verbose
```

- **Docker + ufw সতর্কতা:** Docker নিজের iptables নিয়ম বানায়, তাই `ports: "127.0.0.1:3000:3000"` বাইন্ডিংটাই গুরুত্বপূর্ণ — সেটা compose-এ দেওয়া আছে, বদলাবেন না। 80/443 Caddy-র জন্য খোলা রাখুন।
- ক্লাউড প্রোভাইডারের (AWS Lightsail Security Group, Oracle VCN, Hetzner Firewall, DigitalOcean Cloud Firewall ইত্যাদি) প্যানেলেও 22/80/443 খুলতে হবে — শুধু ufw যথেষ্ট নয়।

---

## ১০. ব্যাকআপ, রিস্টোর ও আপডেট

### ব্যাকআপ

`data/store.json`-ই পুরো স্টেট (প্লেয়ার, ব্যালেন্স, ট্রানজেকশন, গেম সেটিংস, সেশন)। নিয়মিত ব্যাকআপের জন্য crontab:

```bash
sudo crontab -e
# প্রতিদিন রাত ৩টায় ব্যাকআপ, ৩০ দিন রাখা (systemd ইনস্টলের জন্য):
0 3 * * * mkdir -p /opt/agsoft-app/backups && cp /opt/agsoft-app/data/store.json /opt/agsoft-app/backups/store-$(date +\%Y\%m\%d-\%H\%M\%S).json && find /opt/agsoft-app/backups -name 'store-*.json' -mtime +30 -delete
```

(Docker ইনস্টলে উপরের §৪.২-এর `docker run … cp /data/store.json` কমান্ডটি cron-এ ব্যবহার করুন।) অফ-সাইট ব্যাকআপের জন্য `backups/` ফোল্ডারটি মাঝে মাঝে `scp`/`rclone` দিয়ে অন্য জায়গায় তুলে রাখুন।

**রিস্টোর:** §৪.২ (Docker) বা §৫.২ (systemd)-এর রিস্টোর কমান্ড দেখুন। রিস্টোরের আগে সার্ভিস থামাতে ভুলবেন না।

### আপডেট

`deploy/update.sh` নিজে থেকেই বর্তমান `store.json` ব্যাকআপ নেয়, `.env` ও `data/` অটুট রেখে কোড আপডেট করে, রিস্টার্ট দেয় ও `/api/health` যাচাই করে:

```bash
# নতুন কোড VPS-এ তুলে (git ছাড়া):
rsync -av --exclude '.env' --exclude 'node_modules' --exclude 'work' --exclude 'files' --exclude 'docs' --exclude 'data/*.json' \
  ./agsoft-app/ ubuntu@<VPS_IP>:/tmp/agsoft-app/
ssh ubuntu@<VPS_IP>
sudo bash /tmp/agsoft-app/deploy/update.sh --mode systemd --source /tmp/agsoft-app
# অথবা Docker ইনস্টলে:  sudo bash /tmp/agsoft-app/deploy/update.sh --mode docker --source /tmp/agsoft-app

# git ক্লোন থেকে ইনস্টল করা থাকলে:
sudo bash /opt/agsoft-app/deploy/update.sh            # নিজে থেকেই git pull করবে
```

Docker-এ সরাসরি: `cd /opt/agsoft-app && git pull && sudo docker compose --profile https up -d --build`।

---

## ১১. সমস্যা হলে (Troubleshooting)

| লক্ষণ | কারণ ও সমাধান |
|---|---|
| `curl https://ডোমেইন` → connection refused / timeout | DNS A রেকর্ড ভুল IP-তে, অথবা ufw/ক্লাউড ফায়ারওয়ালে 80/443 বন্ধ, অথবা nginx/Caddy চলছে না। `dig +short ডোমেইন`, `sudo ufw status`, `sudo systemctl status nginx` / `sudo docker compose ps` দেখুন। |
| certbot/Caddy সার্টিফিকেট ব্যর্থ | DNS এখনো propagate হয়নি, `AAAA` রেকর্ড আছে, বা 80 পোর্ট ব্লকড। `dig +short ডোমেইন A` ও `sudo ss -tlnp \| grep :80` দেখুন; DNS ঠিক করে `sudo certbot --nginx -d ডোমেইন` আবার চালান। |
| `502 Bad Gateway` | Node অ্যাপ চলছে না। `journalctl -u agsoft -n 80` (systemd) / `docker compose logs app` (Docker); `curl http://127.0.0.1:3000/api/health` দেখুন। |
| `EADDRINUSE` / পোর্ট 3000 ব্যস্ত | অন্য প্রসেস 3000-এ আছে: `sudo ss -tlnp \| grep :3000`। `.env`-এ `PORT` বদলে compose/nginx/systemd-র পোর্টও মেলান (সাধারণত দরকার নেই)। |
| `/admin`-এ লগইন হয় না | `.env`-এর `ADMIN_PASSWORD` দেখুন; বদলালে রিস্টার্ট দিয়েছেন কি? `sudo grep '^ADMIN_PASSWORD' /opt/agsoft-app/.env` (শুধু নিজের টার্মিনালে)। |
| প্লেয়ার IP সব `127.0.0.1`/`172.x` দেখায় | `.env`-এ `TRUST_PROXY=true` দিন ও রিস্টার্ট করুন (Docker compose নিজে থেকেই `true` সেট করে)। |
| Agsoft `C10003` | header config/IP allowlist — §৭ দেখুন। `DEMO_MODE=true` রাখুন। |
| `store.json` করাপ্ট/হারিয়ে গেছে | সর্বশেষ `backups/store-*.json` রিস্টোর করুন; ফাইল না থাকলে অ্যাপ প্রথম চালুতে নতুন ডেমো ডেটাসেট বানাবে (পুরনো ডেটা ফিরবে না)। |
| লগে `WARNING: ADMIN_PASSWORD is the default "admin123"` | `.env`-এ শক্তিশালী পাসওয়ার্ড দিন ও রিস্টার্ট করুন। |

**লগ দেখার জায়গা:** systemd → `journalctl -u agsoft -f`; Docker → `docker compose logs -f app`; nginx → `/var/log/nginx/agsoft.*.log`; Caddy → `docker compose logs -f caddy`।

---

## ১২. বড় পরিসরে (Scale) ও ভবিষ্যৎ

- এখন সব স্টেট একটি JSON ফাইলে (`data/store.json`) — একটি ছোট/মাঝারি সাইটের জন্য (একই সার্ভার, শত শত প্লেয়ার, দৈনিক কিছু হাজার ট্রানজেকশন) এটি ঠিক আছে এবং ব্যাকআপ/রিস্টোর সহজ। কিন্তু এটি **single-writer**, পুরো ফাইল মেমরিতে পড়ে, এবং একাধিক অ্যাপ ইনস্ট্যান্স একসাথে চললে লিখন সংঘর্ষ হবে।
- যখন ট্রাফিক বাড়বে (হাজার হাজার সক্রিয় প্লেয়ার, একাধিক অ্যাপ সার্ভার, রিয়েল-টাইম ওয়ালেট/লেজার, অডিট প্রয়োজন) তখন **PostgreSQL (বা MySQL) + Redis**-এ মাইগ্রেট করুন: ট্রানজেকশন/ব্যালেন্সের জন্য ডেটাবেজ ট্রানজ্যাকশন ও ইউনিক কনস্ট্রেইন্ট, সেশনের জন্য Redis, এবং অ্যাপের পেছনে একাধিক ইনস্ট্যান্স + লোড ব্যালান্সার। `server/store.js`-এর ইন্টারফেস (`getState/save/createSession/...`) ইচ্ছাকৃতভাবে সরল রাখা হয়েছে যাতে সেটি একটি ডেটাবেজ লেয়ারে বদলানো যায়।
- এছাড়া প্রোডাকশনে ভাববেন: রেট লিমিট (nginx `limit_req` — কনফিগে কমেন্ট করা আছে), লগ রোটেশন (compose-এ সীমা দেওয়া আছে; systemd/journald নিজে সামলায়), মনিটরিং/আপটাইম অ্যালার্ট, এবং আসল পেমেন্ট গেটওয়ে + Agsoft single-wallet callback এন্ডপয়েন্ট (পাবলিক HTTPS URL)।
- **নিরাপত্তা:** `.env` কখনো শেয়ার/কমিট নয়; `ADMIN_PASSWORD` ও `SESSION_SECRET` ইউনিক; SSH-এ পাসওয়ার্ড লগইন বন্ধ করে key ব্যবহার; নিয়মিত `apt upgrade`; দরকার হলে fail2ban; এবং আসল Agsoft লাইভ চালু করার আগে অবশ্যই `DEMO_MODE=false` + probe `authVerified: true` নিশ্চিত করুন।

---

## ১৩. এক নজরে কমান্ড (Cheat sheet)

```bash
# ── পথ A: Docker + Caddy ────────────────────────────────────────────────
cd /opt/agsoft-app
sudo bash deploy/setup.sh play.example.com --mode docker --email you@example.com
sudo nano .env                                  # AGSOFT_* বসান, DEMO_MODE=true রাখুন
sudo docker compose --profile https up -d       # env প্রয়োগ
curl -fsS https://play.example.com/api/health
sudo docker compose logs -f app

# ── পথ B: systemd + nginx + certbot ─────────────────────────────────────
cd /opt/agsoft-app
sudo bash deploy/setup.sh play.example.com --email you@example.com
sudo nano .env
sudo systemctl restart agsoft
curl -fsS https://play.example.com/api/health
journalctl -u agsoft -f

# ── সাধারণ ──────────────────────────────────────────────────────────────
curl -4 -s ifconfig.me                          # Agsoft-কে দেওয়ার আউটবাউন্ড IP
cd /opt/agsoft-app && sudo npm run probe        # Agsoft live auth যাচাই
sudo bash deploy/update.sh                      # আপডেট + ব্যাকআপ + রিস্টার্ট + হেলথ চেক
```

---

## ১৪. এখনো যা আনটেস্টেড (সৎ নোট)

এই ডিপ্লয়মেন্ট ফাইলগুলো **এই স্যান্ডবক্সে** যাচাই করা হয়েছে: `bash -n` ও `shellcheck` (দুই স্ক্রিপ্ট), YAML/JSON সিনট্যাক্স, ফাইল উপস্থিতি, এবং অ্যাপের `npm test` + `npm start` (HTTP 200)। কিন্তু এখানে **Docker, nginx বা ইন্টারনেট-মুখী VPS/ডোমেইন নেই**, তাই নিচের বিষয়গুলো **প্রথমবার আসল VPS-এ করেই** যাচাই হতে হবে:

- `docker build` / `docker compose up` (ইমেজ বিল্ড, হেলথচেক, ভলিউম পারমিশন) — `Dockerfile` ও `docker-compose.yml` সিনট্যাক্স-যাচাই করা, বিল্ড করা হয়নি।
- Caddy-র অটো-সার্টিফিকেট ইস্যু ও `nginx -t` (nginx বাইনারি এখানে নেই)।
- `certbot --nginx` ও DNS প্রপাগেশন।
- `deploy/setup.sh` / `update.sh` আসল Ubuntu/Debian VPS-এ (এখানে শুধু সিনট্যাক্স/লজিক পরীক্ষা; কোনো ডেস্ট্রাকটিভ কমান্ড চালানো হয়নি)।
- Agsoft লাইভ API: এই মেশিন থেকে শুধু South America pre-prod নোড রিচেবল এবং সাইন করা রিকোয়েস্ট `C10003` দেয় — অর্থাৎ **লাইভ auth এখনো যাচাই হয়নি**; `DEMO_MODE=true`-ই ডিফল্ট থাকা উচিত। VPS থেকে probe চালিয়ে ফল দেখুন।

প্রথমবার VPS-এ চালানোর সময় §৮-এর চেকলিস্ট ধাপে ধাপে অনুসরণ করুন; কোনো ধাপে আটকালে §১১-এর ট্রাবলশুটিং টেবিল দেখুন।
