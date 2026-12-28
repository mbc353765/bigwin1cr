/**
 * End-to-end smoke test: spawns the real server on a test port, exercises player + admin
 * APIs, verifies persistence across a restart, and restores any state it changed.
 * Run: npm test
 */
import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { loadEnv } from '../server/env.js';

loadEnv();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.TEST_PORT || 3210);
const BASE = `http://127.0.0.1:${PORT}`;

let passed = 0, failed = 0;
const failures = [];
function check(name, cond, extra = '') {
  if (cond) { passed += 1; console.log(`  ✅ ${name}${extra ? ' — ' + extra : ''}`); }
  else { failed += 1; failures.push(name); console.log(`  ❌ ${name}${extra ? ' — ' + extra : ''}`); }
}

function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(PORT), DEMO_MODE: 'true' }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    const timer = setTimeout(() => reject(new Error('server start timeout: ' + out)), 15000);
    child.stdout.on('data', (d) => { out += d; if (out.includes('running at')) { clearTimeout(timer); resolve(child); } });
    child.stderr.on('data', (d) => { out += d; });
    child.on('exit', (code) => { if (code && code !== 0) { clearTimeout(timer); reject(new Error('server exited ' + code + ': ' + out)); } });
  });
}
async function stopServer(child) {
  if (!child) return;
  child.kill('SIGTERM');
  await new Promise((r) => { child.once('exit', r); setTimeout(() => { try { child.kill('SIGKILL'); } catch { /* ignore */ } r(); }, 1500); });
}

async function startBonusServer(port, dataDir) {
  const child = spawn(process.execPath, ['server/index.js'], {
    cwd: ROOT,
    env: { ...process.env, PORT: String(port), DEMO_MODE: 'true', AGSOFT_DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', (d) => { out += d; });
  child.stderr.on('data', (d) => { out += d; });
  for (let i = 0; i < 150 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 100));
  if (!out.includes('running at')) throw new Error('bonus test server failed to start: ' + out);
  return child;
}

let server;
async function call(pathname, { method = 'GET', body, token, raw = false } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = 'Bearer ' + token;
  const res = await fetch(BASE + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  if (raw) return res;
  let json = null; try { json = await res.json(); } catch { /* ignore */ }
  return { status: res.status, json };
}

try {
  console.log(`\n▶ starting server on ${BASE}`);
  server = await startServer();

  console.log('\n[1] Pages & static assets');
  for (const [p, expectType, expectStatus = 200] of [
    ['/', 'text/html'], ['/admin', 'text/html'], ['/provider/jili', 'text/html'], ['/styles.css', 'text/css'],
    ['/app.js', 'text/javascript'], ['/admin.js', 'text/javascript'], ['/img/hero-banner.png', 'image/jpeg'], ['/img/game-tiger.png', 'image/'], ['/img/cat-slots.jpg', 'image/jpeg'],
  ]) {
    const r = await call(p, { raw: true });
    const ct = r.headers.get('content-type') || '';
    check(`GET ${p}`, r.status === expectStatus && ct.includes(expectType), `HTTP ${r.status} ${ct}`);
  }
  console.log('\n[1b] Bundled Agsoft cover images');
  for (const p of ['/img/ag/126.webp', '/img/ag/126', '/img/ag/provider/AG_HOT_JILI.webp']) {
    const r = await call(p, { raw: true });
    const ct = r.headers.get('content-type') || '';
    const len = Number(r.headers.get('content-length') || 0);
    check(`GET ${p}`, r.status === 200 && ct.includes('image/webp') && len > 0, `HTTP ${r.status} ${ct} ${len}b`);
  }
  {
    const r = await fetch(BASE + '/img/ag/126.webp', { method: 'HEAD' });
    const ct = r.headers.get('content-type') || '';
    const len = Number(r.headers.get('content-length') || 0);
    check('HEAD /img/ag/126.webp', r.status === 200 && ct.includes('image/webp') && len > 0, `HTTP ${r.status} ${ct} ${len}b`);
  }
  for (const p of ['/img/ag/NOPE_NOT_A_GAME.webp', '/img/ag/bad.code.webp', '/img/ag/provider/NOPE.webp']) {
    const r = await call(p);
    check(`GET ${p} → 404 JSON`, r.status === 404 && r.json?.ok === false, `HTTP ${r.status} error=${r.json?.error}`);
  }

  let r = await call('/api/health');
  check('GET /api/health', r.status === 200 && r.json?.ok === true && r.json?.mode === 'demo', `HTTP ${r.status} mode=${r.json?.mode}`);
  r = await call('/api/meta');
  check('GET /api/meta', r.status === 200 && r.json?.data?.demoMode === true, `node=${r.json?.data?.node} liveAuthVerified=${r.json?.data?.live?.authVerified}`);
  r = await call('/api/nope');
  check('GET /api/nope → 404 JSON', r.status === 404 && r.json?.ok === false, `HTTP ${r.status}`);

  console.log('\n[2] Player auth');
  r = await call('/api/auth/login', { method: 'POST', body: { mode: 'merchant', username: 'wrong', password: 'wrong' } });
  check('merchant login with wrong credentials → 401', r.status === 401, `HTTP ${r.status}`);
  r = await call('/api/auth/login', { method: 'POST', body: { mode: 'demo' } });
  check('demo login → 200 + token', r.status === 200 && Boolean(r.json?.token) && r.json?.role === 'player', `user=${r.json?.user?.name}`);
  const pToken = r.json?.token;
  r = await call('/api/auth/login', { method: 'POST', body: { mode: 'apikey', merchantCode: 'bad', apiKey: 'bad' } });
  check('API-key login with wrong key → 401', r.status === 401, `HTTP ${r.status}`);
  // Correct credentials come from .env and are never printed.
  if (process.env.AGSOFT_USERNAME && process.env.AGSOFT_PASSWORD) {
    r = await call('/api/auth/login', { method: 'POST', body: { mode: 'merchant', username: process.env.AGSOFT_USERNAME, password: process.env.AGSOFT_PASSWORD } });
    check('merchant login with .env credentials → 200', r.status === 200 && Boolean(r.json?.token) && r.json?.demo === false, `user=${r.json?.user?.name}`);
  }
  if (process.env.AGSOFT_MERCHANT_CODE && process.env.AGSOFT_SECRET_KEY) {
    r = await call('/api/auth/login', { method: 'POST', body: { mode: 'apikey', merchantCode: process.env.AGSOFT_MERCHANT_CODE, apiKey: process.env.AGSOFT_SECRET_KEY } });
    check('API-key login with .env credentials → 200', r.status === 200 && Boolean(r.json?.token), `role=${r.json?.role}`);
  }
  r = await call('/api/games');
  check('GET /api/games without token → 401', r.status === 401, `HTTP ${r.status}`);
  r = await call('/api/auth/me', { token: pToken });
  check('GET /api/auth/me (player)', r.status === 200 && r.json?.role === 'player', `balance=${r.json?.user?.balance}`);

  console.log('\n[3] Lobby, providers, popular flags');
  r = await call('/api/games?limit=100', { token: pToken });
  const all = r.json?.data?.games || [];
  check('GET /api/games (player) returns full catalog', r.status === 200 && all.length === 1300, `${all.length} enabled games`);
  check('all returned games are enabled', all.every((g) => g.enabled === true));
  check('demo catalog uses bundled /img/ag/ covers', all.filter((g) => String(g.image || '').startsWith('/img/ag/')).length >= 1100, `${all.filter((g) => String(g.image || '').startsWith('/img/ag/')).length} bundled covers`);
  const superAce = all.find((g) => g.id === 'g014');
  check('g014 Super Ace present, enabled, popular', Boolean(superAce) && superAce.name === 'Super Ace' && superAce.enabled === true && superAce.popular === true, JSON.stringify(superAce && { name: superAce.name, provider: superAce.provider, popular: superAce.popular }));
  check('Super Ace is the first game in default lobby order', all[0]?.id === 'g014', `first=${all[0]?.name}`);
  check('Cai Shen Fishing (disabled) is hidden from players', !all.some((g) => g.name === 'Cai Shen Fishing'));
  r = await call('/api/games?provider=JILI', { token: pToken });
  const jili = r.json?.data?.games || [];
  const jiliPopular = jili.filter((g) => g.popular);
  check('provider=JILI filter works', r.status === 200 && jili.length > 0 && jili.every((g) => g.provider === 'JILI'), `${jili.length} JILI games`);
  check('JILI popular list contains Super Ace, Money Coming, Boxing King', ['Super Ace', 'Money Coming', 'Boxing King'].every((n) => jiliPopular.some((g) => g.name === n)), jiliPopular.map((g) => g.name).join(', '));
  check('JILI order: popular first, Super Ace pinned at top', jili[0]?.name === 'Super Ace' && jili.slice(0, jiliPopular.length).every((g) => g.popular), `first=${jili[0]?.name}, second=${jili[1]?.name}`);
  const jiliRest = jili.filter((g) => !g.popular);
  check('JILI page has non-popular "more games" after Popular', jiliRest.length >= 2 && jiliRest.some((g) => g.name === 'Charge Buffalo') && jiliRest.some((g) => g.name === 'Golden Empire'), `${jiliRest.length} more games`);
  check('JILI total = popular + rest (97)', jili.length === jiliPopular.length + jiliRest.length && jili.length === 97, `${jiliPopular.length} popular + ${jiliRest.length} rest`);
  r = await call('/api/games?provider=JILI&popular=1', { token: pToken });
  check('provider=JILI&popular=1 returns only popular', r.status === 200 && r.json.data.games.length === jiliPopular.length && r.json.data.games.every((g) => g.popular), `${r.json?.data?.games?.length} games`);
  const expectedProviders = ['JILI', 'PGSoft', 'Pragmatic Play', 'BG', 'WG Games', 'CP Games', 'JDB', 'FC', 'TADA', 'HSD', 'Evoplay', 'CQ9', '3 Oaks Gaming'];
  check('all 13 providers returned', r.json?.data?.providers?.length === 13 && expectedProviders.every((p) => r.json.data.providers.includes(p)), r.json?.data?.providers?.join(', '));
  for (const prov of expectedProviders) {
    r = await call('/api/games?provider=' + encodeURIComponent(prov), { token: pToken });
    check(`provider=${prov} filter`, r.status === 200 && r.json.data.games.length > 0 && r.json.data.games.every((g) => g.provider === prov), `${r.json?.data?.games?.length} games`);
  }
  check('providerCounts returned for all 13 providers', r.json?.data?.providerCounts && Object.keys(r.json.data.providerCounts).length === 13, JSON.stringify(r.json?.data?.providerCounts));

  console.log('\n[4] Game launch + demo spin + wallet');
  r = await call('/api/games/g014/launch', { method: 'POST', token: pToken, body: {} });
  check('POST /api/games/g014/launch → demo session', r.status === 200 && r.json?.data?.demo === true && Boolean(r.json?.data?.session?.sessionId), r.json?.data?.session?.sessionId);
  const disabledGame = (await call('/api/admin/games?status=disabled', { token: null })).status;
  let me = (await call('/api/auth/me', { token: pToken })).json.user;
  const balBefore = me.balance;
  r = await call('/api/demo/spin', { method: 'POST', token: pToken, body: { gameId: 'g014', betAmount: 100 } });
  check('POST /api/demo/spin', r.status === 200 && r.json?.data?.round?.betAmount === 100, `win=${r.json?.data?.round?.winAmount} balance=${r.json?.data?.balance}`);
  check('spin changed balance by win - bet', Math.abs(r.json.data.balance - (balBefore - 100 + r.json.data.round.winAmount)) < 0.001, `${balBefore} → ${r.json.data.balance}`);
  r = await call('/api/demo/spin', { method: 'POST', token: pToken, body: { gameId: 'g014', betAmount: 5 } });
  check('spin rejects bet below minimum', r.status === 400, `HTTP ${r.status}`);

  r = await call('/api/wallet/deposit', { method: 'POST', token: pToken, body: { amount: 1000, method: 'bKash' } });
  check('POST /api/wallet/deposit (demo)', r.status === 200 && r.json?.data?.transaction?.status === 'completed', `balance=${r.json?.data?.balance}`);
  const balAfterDeposit = r.json.data.balance;
  r = await call('/api/wallet/withdraw', { method: 'POST', token: pToken, body: { amount: 400, method: 'Nagad' } });
  check('POST /api/wallet/withdraw → pending + funds held', r.status === 200 && r.json?.data?.transaction?.status === 'pending' && Math.abs(r.json.data.balance - (balAfterDeposit - 400)) < 0.001, `txn=${r.json?.data?.transaction?.id}`);
  const wdId = r.json.data.transaction.id;
  r = await call('/api/wallet/withdraw', { method: 'POST', token: pToken, body: { amount: 999999, method: 'Nagad' } });
  check('withdraw above balance → 400', r.status === 400, `HTTP ${r.status}`);
  r = await call('/api/wallet', { token: pToken });
  check('GET /api/wallet returns transactions', r.status === 200 && r.json.data.transactions.length > 0, `${r.json.data.transactions.length} txns`);
  r = await call('/api/bets', { token: pToken });
  check('GET /api/bets returns spin history', r.status === 200 && r.json.data.bets.length > 0 && r.json.data.bets[0].gameId === 'g014', `${r.json?.data?.bets?.length} bets`);
  r = await call('/api/promotions', { token: pToken });
  check('GET /api/promotions', r.status === 200 && r.json.data.length >= 5, `${r.json?.data?.length} promos`);
  let promoToken = pToken;
  let promoId = r.json.data.find((p) => !p.claimed)?.id;
  if (!promoId) {
    // Repeated runs may have claimed every promo for p001; find any demo player with an unclaimed promo.
    for (let i = 2; i <= 14 && !promoId; i++) {
      const pid = 'p' + String(i).padStart(3, '0');
      const lg = await call('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: pid } });
      if (lg.status !== 200) continue;
      const pr = await call('/api/promotions', { token: lg.json.token });
      const free = (pr.json?.data || []).find((p) => !p.claimed);
      if (free) { promoId = free.id; promoToken = lg.json.token; }
    }
  }
  r = await call(`/api/promotions/${promoId}/claim`, { method: 'POST', token: promoToken, body: {} });
  check('POST /api/promotions/:id/claim', r.status === 200 && r.json.data.claim.amount > 0, `+${r.json?.data?.claim?.amount}`);
  r = await call(`/api/promotions/${promoId}/claim`, { method: 'POST', token: promoToken, body: {} });
  check('claiming same promo twice → 409', r.status === 409, `HTTP ${r.status}`);

  console.log('\n[5] Admin auth + dashboard');
  r = await call('/api/admin/dashboard');
  check('GET /api/admin/dashboard without token → 401', r.status === 401, `HTTP ${r.status}`);
  r = await call('/api/admin/login', { method: 'POST', body: { password: 'definitely-wrong' } });
  check('admin login wrong password → 401', r.status === 401, `HTTP ${r.status}`);
  r = await call('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'admin123' } });
  check('admin login → 200 + token', r.status === 200 && Boolean(r.json?.token), `passwordIsDefault=${r.json?.passwordIsDefault}`);
  const aToken = r.json.token;
  r = await call('/api/admin/dashboard', { token: pToken });
  check('player token on admin route → 403', r.status === 403, `HTTP ${r.status}`);
  r = await call('/api/admin/dashboard?days=14', { token: aToken });
  const dash = r.json?.data;
  check('GET /api/admin/dashboard', r.status === 200 && dash.totals.players === 14 && dash.series.length === 14, `deposits=${dash?.totals?.deposits} withdrawals=${dash?.totals?.withdrawals} ggr=${dash?.totals?.ggr} fee=${dash?.totals?.fee}`);
  check('dashboard has category share + top games + recent txns', dash.categoryShare.length > 0 && dash.topGames.length > 0 && dash.recentTransactions.length > 0);
  r = await call('/api/admin/settings', { token: aToken });
  const st = r.json?.data;
  check('GET /api/admin/settings masks secrets', r.status === 200 && !JSON.stringify(st).includes(process.env.AGSOFT_SECRET_KEY || '@@none@@') && st.secretKeyMasked.includes('*') && st.merchantCodeMasked.includes('…'), `secret=${st?.secretKeyMasked}`);
  r = await call('/api/admin/reports?days=14', { token: aToken });
  check('GET /api/admin/reports', r.status === 200 && r.json.data.byGame.length > 0 && r.json.data.summary.rounds > 0, `rounds=${r.json?.data?.summary?.rounds}`);
  const csv = await call('/api/admin/reports/export.csv?days=14', { token: aToken, raw: true });
  const csvText = await csv.text();
  check('GET /api/admin/reports/export.csv', csv.status === 200 && (csv.headers.get('content-type') || '').includes('text/csv') && csvText.startsWith('bet_id,'), `${csvText.split('\n').length - 1} rows`);

  console.log('\n[6] Admin approvals (approve / reject)');
  r = await call('/api/admin/approvals', { token: aToken });
  check('GET /api/admin/approvals lists our pending withdrawal', r.status === 200 && r.json.data.withdrawals.some((t) => t.id === wdId), `pending withdrawals=${r.json?.data?.totals?.withdrawalCount}`);
  r = await call(`/api/admin/transactions/${wdId}/approve`, { method: 'POST', token: aToken, body: {} });
  check('approve pending withdrawal → completed', r.status === 200 && r.json.data.transaction.status === 'completed', `playerBalance=${r.json?.data?.playerBalance}`);
  r = await call(`/api/admin/transactions/${wdId}/approve`, { method: 'POST', token: aToken, body: {} });
  check('approving twice → 409', r.status === 409, `HTTP ${r.status}`);
  // reject flow: new withdrawal then reject → refund
  const before = (await call('/api/auth/me', { token: pToken })).json.user.balance;
  r = await call('/api/wallet/withdraw', { method: 'POST', token: pToken, body: { amount: 150, method: 'bKash' } });
  const wd2 = r.json.data.transaction.id;
  r = await call(`/api/admin/transactions/${wd2}/reject`, { method: 'POST', token: aToken, body: { reason: 'smoke test reject' } });
  const after = (await call('/api/auth/me', { token: pToken })).json.user.balance;
  check('reject pending withdrawal refunds player balance', r.status === 200 && r.json.data.transaction.status === 'rejected' && Math.abs(after - before) < 0.001, `balance ${before} → ${after}`);

  console.log('\n[7] Admin players: search + block/unblock');
  r = await call('/api/admin/players?search=rakib', { token: aToken });
  check('GET /api/admin/players?search=rakib', r.status === 200 && r.json.data.players.length === 1 && r.json.data.players[0].username === 'rakib_hasan');
  const pid = r.json.data.players[0].id;
  r = await call(`/api/admin/players/${pid}/block`, { method: 'POST', token: aToken, body: { blocked: true } });
  check('block player', r.status === 200 && r.json.data.status === 'blocked');
  r = await call('/api/auth/me', { token: pToken });
  check('blocked player is denied API access (403)', r.status === 403 && r.json?.error === 'player_blocked', `HTTP ${r.status}`);
  r = await call(`/api/admin/players/${pid}/block`, { method: 'POST', token: aToken, body: { blocked: false } });
  check('unblock player restores access', r.status === 200 && (await call('/api/auth/me', { token: pToken })).status === 200);

  console.log('\n[8] Admin games: popular + enable/disable + reorder');
  r = await call('/api/admin/games?provider=JILI&popular=yes', { token: aToken });
  check('admin games filter provider=JILI&popular=yes', r.status === 200 && r.json.data.games.length === 3 && r.json.data.games.every((g) => g.provider === 'JILI' && g.popular), `${r.json?.data?.games?.length} popular JILI`);
  r = await call('/api/admin/games/g014', { method: 'PATCH', token: aToken, body: { popular: false } });
  check('PATCH game popular=false', r.status === 200 && r.json.data.popular === false);
  r = await call('/api/games?provider=JILI&popular=1', { token: pToken });
  check('player API reflects popular toggle immediately', r.status === 200 && !r.json.data.games.some((g) => g.id === 'g014'), `${r.json?.data?.games?.length} popular left`);
  r = await call('/api/admin/games/g014', { method: 'PATCH', token: aToken, body: { popular: true } });
  check('PATCH game popular=true (restored)', r.status === 200 && r.json.data.popular === true);
  r = await call('/api/admin/games/g001', { method: 'PATCH', token: aToken, body: { enabled: false } });
  check('disable game g001', r.status === 200 && r.json.data.enabled === false);
  r = await call('/api/games', { token: pToken });
  check('disabled game hidden from player lobby', r.status === 200 && !r.json.data.games.some((g) => g.id === 'g001'));
  r = await call('/api/games/g001/launch', { method: 'POST', token: pToken, body: {} });
  check('launching disabled game → 403', r.status === 403, `HTTP ${r.status}`);
  r = await call('/api/admin/games/g001', { method: 'PATCH', token: aToken, body: { enabled: true } });
  check('re-enable game g001', r.status === 200 && r.json.data.enabled === true);
  const before1 = (await call('/api/admin/games', { token: aToken })).json.data.games.map((g) => g.id);
  r = await call('/api/admin/games/' + before1[0] + '/move', { method: 'POST', token: aToken, body: { direction: 'down' } });
  const after1 = (await call('/api/admin/games', { token: aToken })).json.data.games.map((g) => g.id);
  check('move game down swaps sort order', r.status === 200 && after1[0] === before1[1] && after1[1] === before1[0], `${before1.slice(0, 2)} → ${after1.slice(0, 2)}`);
  await call('/api/admin/games/' + before1[0] + '/move', { method: 'POST', token: aToken, body: { direction: 'up' } });

  console.log('\n[9] Settings + live probe');
  r = await call('/api/admin/provider/probe', { method: 'POST', token: aToken, body: {} });
  check('POST /api/admin/provider/probe returns honest status', r.status === 200 && typeof r.json.data.reachable === 'boolean' && typeof r.json.data.authVerified === 'boolean', `node=${r.json?.data?.node} reachable=${r.json?.data?.reachable} code=${r.json?.data?.code} authVerified=${r.json?.data?.authVerified}`);
  r = await call('/api/admin/settings', { method: 'PUT', token: aToken, body: { feeRate: 6.5, node: 'sa', walletMode: 'transfer' } });
  check('PUT settings updates fee/node/walletMode', r.status === 200 && r.json.data.settings.feeRate === 6.5 && r.json.data.settings.node === 'sa' && r.json.data.settings.walletMode === 'transfer');
  r = await call('/api/admin/settings', { method: 'PUT', token: aToken, body: { feeRate: 6, node: 'asia', walletMode: 'single' } });
  check('PUT settings restored', r.status === 200 && r.json.data.settings.feeRate === 6 && r.json.data.settings.node === 'asia');

  console.log('\n[9b] Live Agsoft sync path (demo guard + defensive mapping)');
  r = await call('/api/admin/provider/sync', { method: 'POST', body: {} });
  check('POST /api/admin/provider/sync without token → 401', r.status === 401, `HTTP ${r.status}`);
  const beforeSyncCount = (await call('/api/admin/games', { token: aToken })).json.data.total;
  r = await call('/api/admin/provider/sync', { method: 'POST', token: aToken, body: {} });
  check('sync endpoint refused in DEMO_MODE=true → 409 demo_mode', r.status === 409 && r.json?.error === 'demo_mode', `HTTP ${r.status} error=${r.json?.error}`);
  const afterSyncGames = (await call('/api/admin/games', { token: aToken })).json.data;
  check('demo catalog untouched after refused sync', afterSyncGames.total === beforeSyncCount && afterSyncGames.sync === null && afterSyncGames.demoMode === true, `games=${afterSyncGames.total} sync=${JSON.stringify(afterSyncGames.sync)}`);
  r = await call('/api/admin/settings', { token: aToken });
  check('admin settings exposes lastSync + syncIntervalMs', r.status === 200 && 'lastSync' in r.json.data && typeof r.json.data.syncIntervalMs === 'number' && r.json.data.syncIntervalMs >= 60000, `interval=${r.json?.data?.syncIntervalMs}`);
  r = await call('/api/games', { token: pToken });
  check('demo lobby providerMeta has all 13 providers', Array.isArray(r.json.data.providerMeta) && r.json.data.providerMeta.length === 13 && r.json.data.providerMeta[0].name === 'JILI' && r.json.data.providerMeta.some((p) => p.name === 'Pragmatic Play'), `providers=${r.json?.data?.providerMeta?.map((p) => p.name).join(',')}`);
  const ag = await import('../provider/agsoft.js');
  const m1 = ag.mapAgsoftGame({ gameCode: 'SA001', gameName: 'Super Ace', providerName: 'JILI', categoryName: 'Slot', iconUrl: 'https://cdn.example.com/sa.png', status: 1, sortOrder: 5 });
  check('mapAgsoftGame maps code/name/provider/category/image/online/sort', m1?.code === 'SA001' && m1.name === 'Super Ace' && m1.provider === 'JILI' && m1.category === 'slots' && m1.image === 'https://cdn.example.com/sa.png' && m1.online === true && m1.sort === 5, JSON.stringify(m1));
  const m2 = ag.mapAgsoftGame({ code: 'FISH1', title: 'Fish Hunter', provider: { providerName: 'BG' }, gameType: 'Fishing', cover: '//cdn.example.com/f.jpg', online: 0 });
  check('mapAgsoftGame fallbacks (title/provider object/cover/offline)', m2?.name === 'Fish Hunter' && m2.provider === 'BG' && m2.category === 'fish' && m2.image === 'https://cdn.example.com/f.jpg' && m2.online === false, JSON.stringify(m2));
  const m3 = ag.mapAgsoftProvider({ providerName: 'PGSoft', providerCode: 'PG', logoUrl: 'https://cdn.example.com/pg.png', status: 'ONLINE' });
  check('mapAgsoftProvider maps name/code/logo', m3?.name === 'PGSoft' && m3.code === 'PG' && m3.image === 'https://cdn.example.com/pg.png' && m3.online === true, JSON.stringify(m3));
  const m4 = ag.mapAgsoftCategory({ categoryName: 'Live Casino', categoryCode: 'LC' });
  check('mapAgsoftCategory maps to app category', m4?.name === 'Live Casino' && m4.appCategory === 'live', JSON.stringify(m4));
  const ex = ag.extractAgsoftList({ code: 'C10000', data: { list: [{ gameCode: 'A' }], total: 1 } });
  check('extractAgsoftList handles envelope + total', ex.list.length === 1 && ex.total === 1, JSON.stringify({ total: ex.total }));
  const ex2 = ag.extractAgsoftList({ records: [{ gameCode: 'B' }], totalCount: 3, pageNum: 1, pageSize: 50 });
  check('extractAgsoftList handles records/totalCount', ex2.list.length === 1 && ex2.total === 3, JSON.stringify({ total: ex2.total, pageSize: ex2.pageSize }));

  console.log('\n[9c] Agsoft single-wallet callbacks');
  const cbPlayerId = 'p005';
  const cbBefore = (await call('/api/admin/players/' + cbPlayerId, { token: aToken })).json.data.player.balance;
  const sfx = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  r = await call('/wallet/balance', { method: 'POST', body: { reqTraceId: 'trace-bal-' + sfx, playerId: cbPlayerId, currencyCode: 'BD_BDT' } });
  check('POST /wallet/balance returns C10000 + fixed-point balance string', r.status === 200 && r.json?.code === 'C10000' && r.json?.success === true && r.json?.data?.balance === Number(cbBefore).toFixed(2), `balance=${r.json?.data?.balance} expected=${Number(cbBefore).toFixed(2)}`);
  r = await call('/api/agsoft/wallet/balance', { method: 'POST', body: { playerId: cbPlayerId } });
  check('POST /api/agsoft/wallet/balance mirror works', r.status === 200 && r.json?.data?.balance === Number(cbBefore).toFixed(2));
  r = await call('/player/info', { method: 'POST', body: { playerId: cbPlayerId } });
  check('POST /player/info returns player info', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.playerId === cbPlayerId && typeof r.json?.data?.balance === 'string' && r.json?.data?.exists === true, `player=${r.json?.data?.playerName}`);
  const betTxn = 'smoke-bet-' + sfx;
  const betId = 'smoke-betid-' + sfx;
  const roundId = 'smoke-round-' + sfx;
  r = await call('/wallet/bet', { method: 'POST', body: { reqTraceId: 'trace-bet-' + sfx, playerId: cbPlayerId, currencyCode: 'BD_BDT', gameCode: 'SA001', transactionId: betTxn, roundId, betId, betAmount: '100.00', isFree: false, betTime: new Date().toISOString(), type: 'bet' } });
  const afterBet = Number(cbBefore) - 100;
  check('POST /wallet/bet debits player balance', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterBet.toFixed(2) && r.json?.data?.merchantBetId === betId, `balance=${r.json?.data?.balance}`);
  r = await call('/wallet/bet', { method: 'POST', body: { playerId: cbPlayerId, transactionId: betTxn, roundId, betId, betAmount: '100.00', type: 'bet' } });
  check('duplicate bet transactionId is idempotent', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterBet.toFixed(2));
  r = await call('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: cbPlayerId } });
  const cbToken = r.json?.token;
  r = await call('/api/auth/me', { token: cbToken });
  check('duplicate bet did not double-debit', Math.abs(r.json?.user?.balance - afterBet) < 0.001, `balance=${r.json?.user?.balance}`);
  r = await call('/wallet/bet', { method: 'POST', body: { playerId: cbPlayerId, transactionId: 'smoke-bet-big-' + sfx, betAmount: '99999999.00', type: 'bet' } });
  check('bet above balance → G30003 business error', r.status === 200 && r.json?.code === 'G30003' && r.json?.success === false, `code=${r.json?.code}`);
  const winTxn = 'smoke-win-' + sfx;
  r = await call('/wallet/win', { method: 'POST', body: { reqTraceId: 'trace-win-' + sfx, playerId: cbPlayerId, currencyCode: 'BD_BDT', gameCode: 'SA001', transactionId: winTxn, roundId, betId, betAmount: '100.00', winAmount: '150.50', isFree: false, isEnd: true, betTime: new Date().toISOString(), settledTime: new Date().toISOString(), type: 'bet_win' } });
  const afterWin = afterBet + 150.5;
  check('POST /wallet/win credits winAmount', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterWin.toFixed(2), `balance=${r.json?.data?.balance}`);
  r = await call('/wallet/win', { method: 'POST', body: { playerId: cbPlayerId, transactionId: winTxn, betId, roundId, winAmount: '150.50', type: 'bet_win' } });
  check('duplicate win transactionId is idempotent', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterWin.toFixed(2));
  const cancelTxn = 'smoke-cancel-' + sfx;
  r = await call('/wallet/cancel', { method: 'POST', body: { reqTraceId: 'trace-cancel-' + sfx, playerId: cbPlayerId, currencyCode: 'BD_BDT', transactionId: cancelTxn, originalTransactionId: betTxn, roundId, betId, betAmount: '100.00', type: 'cancel' } });
  const afterCancel = afterWin + 100;
  check('POST /wallet/cancel refunds the referenced bet', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterCancel.toFixed(2), `balance=${r.json?.data?.balance}`);
  r = await call('/wallet/cancel', { method: 'POST', body: { playerId: cbPlayerId, transactionId: cancelTxn, originalTransactionId: betTxn, roundId, betId, type: 'cancel' } });
  check('duplicate cancel is idempotent', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterCancel.toFixed(2));
  r = await call('/wallet/cancel', { method: 'POST', body: { playerId: cbPlayerId, transactionId: 'smoke-cancel2-' + sfx, originalTransactionId: betTxn, roundId, betId, type: 'cancel' } });
  check('second cancel for same bet does not refund twice', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === afterCancel.toFixed(2));
  r = await call('/wallet/balance', { method: 'POST', body: { playerId: 'no-such-player-' + sfx } });
  check('unknown player balance → C10000 with 0.00', r.status === 200 && r.json?.code === 'C10000' && r.json?.data?.balance === '0.00');
  r = await call('/wallet/bet', { method: 'POST', body: { playerId: 'no-such-player-' + sfx, transactionId: 'smoke-unknown-' + sfx, betAmount: '10.00' } });
  check('unknown player bet → business error G20001', r.status === 200 && r.json?.success === false && r.json?.code === 'G20001', `code=${r.json?.code}`);
  r = await call('/api/admin/agsoft-callbacks?limit=30', { token: aToken });
  const cbLog = r.json?.data;
  check('GET /api/admin/agsoft-callbacks lists callbacks + 5 callback URLs', r.status === 200 && cbLog.callbacks.some((c) => c.transactionId === betTxn) && cbLog.callbacks.some((c) => c.transactionId === winTxn) && cbLog.callbacks.some((c) => c.transactionId === cancelTxn) && cbLog.urls.paths.length === 5 && cbLog.urls.urls.every((u) => u.url.startsWith('http') && u.url.endsWith(u.path)), `${cbLog.total} logs`);
  r = await call('/api/admin/settings', { token: aToken });
  check('admin settings exposes callbackUrls', r.status === 200 && r.json.data.callbackUrls.paths.length === 5);
  r = await call('/api/admin/transactions?search=' + encodeURIComponent(roundId) + '&limit=10', { token: aToken });
  const cbTxnTypes = (r.json?.data?.transactions || []).map((t) => t.type);
  check('bet, win and refund rows recorded in transactions', r.status === 200 && cbTxnTypes.includes('bet') && cbTxnTypes.includes('win') && cbTxnTypes.includes('refund'), cbTxnTypes.join(','));
  const cbNow = (await call('/api/admin/players/' + cbPlayerId, { token: aToken })).json.data.player.balance;
  if (Math.abs(cbNow - cbBefore) > 0.001) await call('/api/admin/players/' + cbPlayerId + '/adjust', { method: 'POST', token: aToken, body: { amount: cbBefore - cbNow, reason: 'smoke test restore callback balance' } });

  console.log('\n[10] Persistence across restart');
  // Make a persisted change, restart, verify, then restore.
  await call('/api/admin/games/g002', { method: 'PATCH', token: aToken, body: { popular: false } });
  await call('/api/admin/players/p002/block', { method: 'POST', token: aToken, body: { blocked: true } });
  await stopServer(server);
  server = await startServer();
  r = await call('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'admin123' } });
  const aToken2 = r.json.token;
  // The data dir may sit on a network filesystem where a just-renamed file becomes visible
  // to a new process a moment later, so poll briefly (up to ~4s) instead of reading once.
  async function eventually(label, fn) {
    let last;
    for (let i = 0; i < 20; i++) {
      last = await fn();
      if (last.pass) { check(label, true, last.info); return; }
      await new Promise((res) => setTimeout(res, 200));
    }
    check(label, false, last?.info);
  }
  await eventually('game popular toggle survived restart', async () => {
    const g = await call('/api/admin/games?search=Sweet%20Bonanza', { token: aToken2 });
    return { pass: g.json?.data?.games?.[0]?.popular === false, info: `popular=${g.json?.data?.games?.[0]?.popular}` };
  });
  await eventually('player block survived restart', async () => {
    const pl = await call('/api/admin/players/p002', { token: aToken2 });
    return { pass: pl.json?.data?.player?.status === 'blocked', info: `status=${pl.json?.data?.player?.status}` };
  });
  await eventually('approved withdrawal still completed after restart', async () => {
    const tx = await call('/api/admin/transactions?search=' + wdId, { token: aToken2 });
    return { pass: tx.json?.data?.transactions?.[0]?.status === 'completed', info: `status=${tx.json?.data?.transactions?.[0]?.status}` };
  });
  // restore
  await call('/api/admin/games/g002', { method: 'PATCH', token: aToken2, body: { popular: true } });
  await call('/api/admin/players/p002/block', { method: 'POST', token: aToken2, body: { blocked: false } });

  console.log('\n[11] TRUST_PROXY / client IP handling (deployment change)');
  // Start a throwaway server with access logging on another port and a spoofed X-Forwarded-For.
  async function spawnLogged(port, trustProxy) {
    const child = spawn(process.execPath, ['server/index.js'], { cwd: ROOT, env: { ...process.env, PORT: String(port), DEMO_MODE: 'true', LOG_REQUESTS: 'true', TRUST_PROXY: trustProxy }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { out += d; });
    for (let i = 0; i < 100 && !out.includes('running at'); i++) await new Promise((r) => setTimeout(r, 100));
    return { child, output: () => out };
  }
  const spoofed = '203.0.113.77';
  const t1 = await spawnLogged(3211, 'true');
  await fetch('http://127.0.0.1:3211/api/health', { headers: { 'X-Forwarded-For': spoofed + ', 10.0.0.1' } });
  await new Promise((r) => setTimeout(r, 250));
  check('TRUST_PROXY=true: access log + req.ip use X-Forwarded-For client IP', t1.output().includes(`[access] ${spoofed} GET /api/health 200`), (t1.output().split('\n').find((l) => l.includes('[access]')) || '').trim());
  t1.child.kill('SIGTERM'); await new Promise((r) => t1.child.once('exit', r));

  const t0 = await spawnLogged(3212, 'false');
  await fetch('http://127.0.0.1:3212/api/health', { headers: { 'X-Forwarded-For': spoofed } });
  await new Promise((r) => setTimeout(r, 250));
  const logLine = t0.output().split('\n').find((l) => l.includes('[access]')) || '';
  check('TRUST_PROXY=false: spoofed X-Forwarded-For is ignored (socket IP logged)', logLine.includes('[access] 127.0.0.1 GET /api/health 200') && !logLine.includes(spoofed), logLine.trim());
  t0.child.kill('SIGTERM'); await new Promise((r) => t0.child.once('exit', r));

  console.log('\n[12] GGR dashboard analytics');
  r = await call('/api/admin/dashboard?days=7', { token: aToken2 });
  const gd = r.json?.data;
  check('GET /api/admin/dashboard?days=7 returns 7-day series', r.status === 200 && gd?.series?.length === 7, `series=${gd?.series?.length}`);
  check('dashboard computes NGR, fee, net cash flow, win rate, avg bet', typeof gd?.totals?.ngr === 'number' && typeof gd?.totals?.fee === 'number' && typeof gd?.totals?.netCashFlow === 'number' && typeof gd?.totals?.playerWinRate === 'number' && typeof gd?.totals?.avgBet === 'number', `ggr=${gd?.totals?.ggr} ngr=${gd?.totals?.ngr} winRate=${gd?.totals?.playerWinRate}`);
  check('dashboard returns hourly + provider + top GGR + top players', Array.isArray(gd?.hourly) && gd.hourly.length === 24 && Array.isArray(gd?.providers) && gd.providers.length > 0 && Array.isArray(gd?.topGamesByGgr) && Array.isArray(gd?.topPlayersByLoss) && Array.isArray(gd?.topPlayersByWin));
  const todayQ = new Date().toISOString().slice(0, 10);
  r = await call(`/api/admin/dashboard?from=${todayQ}&to=${todayQ}`, { token: aToken2 });
  check('dashboard supports custom from/to range', r.status === 200 && r.json?.data?.series?.length === 1, `days=${r.json?.data?.range?.days}`);

  console.log('\n[13] Deposits / withdrawals management');
  r = await call('/api/admin/deposits?status=completed&limit=5', { token: aToken2 });
  const dep = r.json?.data;
  check('GET /api/admin/deposits filters + summary', r.status === 200 && dep.transactions.every((t) => t.type === 'deposit' && t.status === 'completed') && dep.summary.completed >= 1, `count=${dep?.summary?.count} total=${dep?.summary?.total}`);
  r = await call('/api/admin/withdrawals?status=pending&minAmount=1000', { token: aToken2 });
  check('GET /api/admin/withdrawals amount filter', r.status === 200 && r.json.data.transactions.every((t) => t.type === 'withdrawal' && t.status === 'pending' && t.amount >= 1000), `pending=${r.json?.data?.summary?.pending}`);
  r = await call('/api/admin/deposits/export.csv?status=completed', { token: aToken2, raw: true });
  const depCsv = await r.text();
  check('GET /api/admin/deposits/export.csv', r.status === 200 && (r.headers.get('content-type') || '').includes('text/csv') && depCsv.startsWith('txn_id,'));
  r = await call('/api/admin/withdrawals/export.csv', { token: aToken2, raw: true });
  check('GET /api/admin/withdrawals/export.csv', r.status === 200 && (await r.text()).startsWith('txn_id,'));

  // player limits enforcement + manual adjustment + notes/tags/KYC (p004)
  const p4Before = (await call('/api/admin/players/p004', { token: aToken2 })).json.data.player;
  r = await call('/api/admin/players/p004', { method: 'PATCH', token: aToken2, body: { limits: { minDeposit: 500, maxDeposit: 5000, minWithdraw: 100, maxWithdraw: 2000, dailyWithdrawLimit: 120 } } });
  check('PATCH player limits', r.status === 200 && r.json.data.limits.minDeposit === 500 && r.json.data.limits.dailyWithdrawLimit === 120);
  const p4Login = await call('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p004' } });
  const p4Token = p4Login.json?.token;
  r = await call('/api/wallet/deposit', { method: 'POST', token: p4Token, body: { amount: 100, method: 'bKash' } });
  check('deposit below player min limit → 400', r.status === 400, `HTTP ${r.status}`);
  r = await call('/api/wallet/deposit', { method: 'POST', token: p4Token, body: { amount: 600, method: 'bKash' } });
  check('deposit within player limit → 200', r.status === 200);
  r = await call('/api/wallet/withdraw', { method: 'POST', token: p4Token, body: { amount: 150, method: 'bKash' } });
  check('withdrawal above daily limit → 400', r.status === 400 && r.json?.error === 'daily_limit_exceeded', `HTTP ${r.status} ${r.json?.error}`);
  await call('/api/admin/players/p004', { method: 'PATCH', token: aToken2, body: { limits: p4Before.limits } });

  const balAdjBefore = (await call('/api/admin/players/p004', { token: aToken2 })).json.data.player.balance;
  r = await call('/api/admin/players/p004/adjust', { method: 'POST', token: aToken2, body: { amount: 100, reason: 'smoke test credit' } });
  check('manual balance credit adjustment', r.status === 200 && Math.abs(r.json.data.balance - (balAdjBefore + 100)) < 0.001);
  r = await call('/api/admin/players/p004/adjust', { method: 'POST', token: aToken2, body: { amount: -100, reason: 'smoke test debit' } });
  check('manual balance debit adjustment', r.status === 200 && Math.abs(r.json.data.balance - balAdjBefore) < 0.001);
  r = await call('/api/admin/players/p004/adjust', { method: 'POST', token: aToken2, body: { amount: 50, reason: '' } });
  check('adjustment requires a reason', r.status === 400);
  r = await call('/api/admin/players/p004', { method: 'PATCH', token: aToken2, body: { kyc: 'verified', tags: ['vip', 'smoke'], note: 'smoke test note' } });
  check('PATCH player KYC/tags/note', r.status === 200 && r.json.data.kyc === 'verified' && r.json.data.tags.includes('vip') && r.json.data.notes.some((n) => n.text === 'smoke test note'));
  const noteId = r.json.data.notes[0].id;
  await call('/api/admin/players/p004', { method: 'PATCH', token: aToken2, body: { kyc: p4Before.kyc, tags: p4Before.tags, removeNoteId: noteId } });
  r = await call('/api/admin/players/export.csv', { token: aToken2, raw: true });
  check('GET /api/admin/players/export.csv', r.status === 200 && (await r.text()).startsWith('player_id,name,'));

  // bulk actions + transaction detail timeline
  const balBulkBefore = (await call('/api/admin/players/p004', { token: aToken2 })).json.data.player.balance;
  const wA = (await call('/api/wallet/withdraw', { method: 'POST', token: p4Token, body: { amount: 120, method: 'bKash' } })).json.data.transaction.id;
  const wB = (await call('/api/wallet/withdraw', { method: 'POST', token: p4Token, body: { amount: 130, method: 'Nagad' } })).json.data.transaction.id;
  r = await call('/api/admin/transactions/bulk', { method: 'POST', token: aToken2, body: { ids: [wA], action: 'approve' } });
  check('bulk approve pending withdrawal', r.status === 200 && r.json.data.succeeded === 1);
  r = await call('/api/admin/transactions/bulk', { method: 'POST', token: aToken2, body: { ids: [wB], action: 'reject', reason: 'smoke bulk reject' } });
  check('bulk reject pending withdrawal', r.status === 200 && r.json.data.succeeded === 1);
  r = await call('/api/admin/transactions/' + wA, { token: aToken2 });
  check('GET /api/admin/transactions/:id returns timeline', r.status === 200 && r.json.data.timeline.length >= 2 && r.json.data.transaction.status === 'completed');
  const balAfterBulk = (await call('/api/admin/players/p004', { token: aToken2 })).json.data.player.balance;
  if (Math.abs(balAfterBulk - balBulkBefore) > 0.001) await call('/api/admin/players/p004/adjust', { method: 'POST', token: aToken2, body: { amount: balBulkBefore - balAfterBulk, reason: 'smoke test restore' } });

  console.log('\n[14] Game management upgrades');
  const g1Before = (await call('/api/admin/games?search=Fortune%20Tiger', { token: aToken2 })).json.data.games[0];
  r = await call('/api/admin/games/' + g1Before.id, { method: 'PATCH', token: aToken2, body: { minBet: 20, maxBet: 2000, rtp: 96.25, image: '/img/game-candy.png', badge: 'TOP' } });
  check('PATCH game edit fields (minBet/maxBet/rtp/image/badge)', r.status === 200 && r.json.data.minBet === 20 && r.json.data.maxBet === 2000 && r.json.data.rtp === 96.25 && r.json.data.image === '/img/game-candy.png' && r.json.data.badge === 'TOP');
  r = await call('/api/admin/games/' + g1Before.id, { method: 'PATCH', token: aToken2, body: { minBet: g1Before.minBet, maxBet: g1Before.maxBet, rtp: g1Before.rtp, image: g1Before.image, badge: g1Before.badge } });
  check('game edit restored', r.status === 200);
  r = await call('/api/admin/games/bulk', { method: 'POST', token: aToken2, body: { action: 'disable', category: 'arcade' } });
  check('bulk disable by category', r.status === 200 && r.json.data.changed > 0);
  r = await call('/api/admin/games?category=arcade&status=disabled', { token: aToken2 });
  check('bulk disabled games are disabled', r.json.data.games.length > 0 && r.json.data.games.every((g) => !g.enabled));
  await call('/api/admin/games/bulk', { method: 'POST', token: aToken2, body: { action: 'enable', category: 'arcade' } });
  const sortBefore = g1Before.sort;
  r = await call('/api/admin/games/' + g1Before.id + '/move', { method: 'POST', token: aToken2, body: { direction: 'top' } });
  const topList = (await call('/api/admin/games', { token: aToken2 })).json.data.games;
  check('move game to top', r.status === 200 && topList[0].id === g1Before.id);
  await call('/api/admin/games/' + g1Before.id, { method: 'PATCH', token: aToken2, body: { sort: sortBefore } });
  r = await call('/api/admin/games/g015', { method: 'PATCH', token: aToken2, body: { featuredJili: false } });
  check('featured on JILI quick toggle off', r.status === 200 && r.json.data.popular === false);
  r = await call('/api/admin/games/g015', { method: 'PATCH', token: aToken2, body: { featuredJili: true } });
  check('featured on JILI quick toggle on', r.status === 200 && r.json.data.popular === true && r.json.data.featuredJili === true);
  r = await call('/api/admin/games?search=Super%20Ace', { token: aToken2 });
  check('Super Ace still popular and pinned in player lobby', r.json.data.games[0]?.name === 'Super Ace' && r.json.data.games[0].popular === true && (await call('/api/games', { token: pToken })).json.data.games[0].id === 'g014');

  console.log('\n[15] Announcements, promotions CRUD, audit, search');
  r = await call('/api/admin/announcements', { method: 'POST', token: aToken2, body: { message: 'Smoke test banner', messageBn: 'স্মোক টেস্ট', tone: 'cyan', active: true } });
  const annId = r.json?.data?.id;
  check('POST announcement', r.status === 200 && Boolean(annId));
  r = await call('/api/meta');
  check('active announcement exposed in /api/meta', r.json.data.announcements.some((a) => a.id === annId));
  r = await call('/api/admin/announcements/' + annId, { method: 'PATCH', token: aToken2, body: { active: false } });
  check('PATCH announcement hide', r.status === 200 && r.json.data.active === false);
  r = await call('/api/meta');
  check('hidden announcement not in /api/meta', !r.json.data.announcements.some((a) => a.id === annId));
  r = await call('/api/admin/announcements/' + annId, { method: 'DELETE', token: aToken2 });
  check('DELETE announcement', r.status === 200);

  console.log('\n[15b] Brand & banners (logo + hero banner manager)');
  {
    const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const brandBefore = (await call('/api/admin/brand', { token: aToken2 })).json?.data;
    const uploadedUrls = [];
    try {
      r = await call('/api/brand');
      check('GET /api/brand public returns default logo + ordered banners', r.status === 200 && r.json?.data?.logo === '/img/home/brand-logo.webp' && Array.isArray(r.json.data.banners) && r.json.data.banners.length === 2 && r.json.data.banners[0].image === '/img/home/hero-newyear-2027.webp' && r.json.data.banners.every((b) => b.enabled === undefined || b.enabled !== false), `banners=${r.json?.data?.banners?.length}`);
      r = await call('/api/admin/brand');
      check('GET /api/admin/brand without token → 401', r.status === 401, `HTTP ${r.status}`);
      r = await call('/api/admin/brand', { token: pToken });
      check('GET /api/admin/brand with player token → 403', r.status === 403, `HTTP ${r.status}`);
      r = await call('/api/admin/brand/upload', { method: 'POST', body: { dataUrl: 'data:image/png;base64,' + pngB64 } });
      check('POST /api/admin/brand/upload without token → 401', r.status === 401, `HTTP ${r.status}`);

      r = await call('/api/admin/brand/upload', { method: 'POST', token: aToken2, body: { dataUrl: 'data:image/png;base64,' + pngB64 } });
      const upUrl = r.json?.data?.url;
      if (upUrl) uploadedUrls.push(upUrl);
      check('POST brand upload base64 PNG saves to /uploads/', r.status === 200 && String(upUrl).startsWith('/uploads/') && String(upUrl).endsWith('.png') && r.json.data.mime === 'image/png', `${upUrl} ${r.json?.data?.size}b`);
      let imgRes = await fetch(BASE + upUrl);
      let imgBuf = Buffer.from(await imgRes.arrayBuffer());
      check('GET uploaded image serves correct PNG mime', imgRes.status === 200 && (imgRes.headers.get('content-type') || '').includes('image/png') && imgBuf.length === Buffer.from(pngB64, 'base64').length, `HTTP ${imgRes.status} ${imgBuf.length}b`);

      // Raw image upload path (Content-Type: image/png)
      const rawRes = await fetch(BASE + '/api/admin/brand/upload', {
        method: 'POST', headers: { Authorization: 'Bearer ' + aToken2, 'Content-Type': 'image/png' }, body: Buffer.from(pngB64, 'base64'),
      });
      const rawJson = await rawRes.json();
      if (rawJson?.data?.url) uploadedUrls.push(rawJson.data.url);
      check('POST brand upload raw image bytes works', rawRes.status === 200 && String(rawJson?.data?.url).startsWith('/uploads/') && rawJson.data.mime === 'image/png', `${rawJson?.data?.url}`);

      r = await call('/api/admin/brand/upload', { method: 'POST', token: aToken2, body: { dataUrl: 'data:text/plain;base64,aGVsbG8=' } });
      check('brand upload rejects non-image payload → 400', r.status === 400 && r.json?.ok === false, `HTTP ${r.status} ${r.json?.error}`);

      r = await call('/api/admin/brand', { method: 'PUT', token: aToken2, body: { logo: upUrl, banners: [
        { id: 'smoke-banner-1', image: upUrl, title: 'Smoke Banner', href: '#/deposit', cta: 'Smoke CTA', theme: 'pink', enabled: true, order: 0 },
        { id: 'smoke-banner-2', image: brandBefore?.banners?.[0]?.image || '/img/home/hero-newyear-2027.webp', title: 'Hidden Banner', href: '#/promotions', cta: 'Hidden', theme: 'violet', enabled: false, order: 1 },
      ] } });
      check('PUT /api/admin/brand saves logo + banner fields/order/toggle', r.status === 200 && r.json?.data?.logo === upUrl && r.json.data.banners.length === 2 && r.json.data.banners[0].title === 'Smoke Banner' && r.json.data.banners[0].theme === 'pink' && r.json.data.banners[1].enabled === false, `logo=${r.json?.data?.logo}`);

      r = await call('/api/brand');
      check('GET /api/brand exposes only enabled banners in saved order with new logo', r.status === 200 && r.json.data.logo === upUrl && r.json.data.banners.length === 1 && r.json.data.banners[0].id === 'smoke-banner-1' && r.json.data.banners[0].image === upUrl && r.json.data.banners[0].cta === 'Smoke CTA', `banners=${r.json?.data?.banners?.length}`);
      r = await call('/api/meta');
      check('/api/meta includes brand config for player SPA', r.status === 200 && r.json.data.brand?.logo === upUrl && r.json.data.brand.banners.length === 1 && r.json.data.brand.banners[0].href === '#/deposit');

      r = await call('/api/admin/brand', { method: 'PUT', token: aToken2, body: { banners: [{ image: 'javascript:alert(1)' }] } });
      check('PUT /api/admin/brand rejects unsafe banner image URL → 400', r.status === 400 && r.json?.error === 'invalid_banner_image', `HTTP ${r.status}`);
    } finally {
      if (brandBefore) await call('/api/admin/brand', { method: 'PUT', token: aToken2, body: brandBefore });
      const upDir = path.join(process.env.AGSOFT_DATA_DIR ? path.resolve(process.env.AGSOFT_DATA_DIR) : path.join(ROOT, 'data'), 'uploads');
      for (const u of uploadedUrls) {
        try { fs.rmSync(path.join(upDir, path.basename(u)), { force: true }); } catch { /* ignore */ }
      }
    }
    r = await call('/api/brand');
    check('brand restored after tests', r.status === 200 && r.json.data.logo === '/img/home/brand-logo.webp' && r.json.data.banners.length === 2, `banners=${r.json?.data?.banners?.length}`);
  }

  r = await call('/api/admin/promotions', { method: 'POST', token: aToken2, body: { title: 'Smoke Promo', bonus: 250, wagering: 4, icon: '🧪', active: true } });
  const smokePromoId = r.json?.data?.id;
  check('POST promotion', r.status === 200 && Boolean(smokePromoId) && r.json.data.active === true);
  r = await call('/api/promotions', { token: pToken });
  check('active promotion visible to players', r.json.data.some((p) => p.id === smokePromoId));
  r = await call('/api/admin/promotions/' + smokePromoId, { method: 'PATCH', token: aToken2, body: { active: false, bonus: 300 } });
  check('PATCH promotion disable + edit', r.status === 200 && r.json.data.active === false && r.json.data.bonus === 300);
  r = await call('/api/promotions', { token: pToken });
  check('disabled promotion hidden from players', !r.json.data.some((p) => p.id === smokePromoId));
  r = await call('/api/admin/promotions/' + smokePromoId, { method: 'DELETE', token: aToken2 });
  check('DELETE promotion', r.status === 200);

  r = await call('/api/admin/audit?action=balance_adjust&limit=5', { token: aToken2 });
  check('GET /api/admin/audit filter by action', r.status === 200 && r.json.data.entries.length > 0 && r.json.data.entries.every((a) => a.action === 'balance_adjust') && Array.isArray(r.json.data.actions));
  r = await call('/api/admin/search?q=rakib', { token: aToken2 });
  check('GET /api/admin/search finds players', r.status === 200 && r.json.data.players.some((p) => p.username === 'rakib_hasan'));
  r = await call('/api/admin/search?q=' + wdId, { token: aToken2 });
  check('GET /api/admin/search finds transactions by id', r.status === 200 && r.json.data.transactions.some((t) => t.id === wdId));

  console.log('\n[16] Operator role + maintenance mode');
  r = await call('/api/admin/login', { method: 'POST', body: { password: 'operator123' } });
  const opToken = r.json?.token;
  check('operator login returns operator role', r.status === 200 && r.json?.adminRole === 'operator', `role=${r.json?.adminRole}`);
  r = await call('/api/admin/settings', { method: 'PUT', token: opToken, body: { feeRate: 9 } });
  check('operator cannot change settings → 403', r.status === 403, `HTTP ${r.status}`);
  const wOp = (await call('/api/wallet/withdraw', { method: 'POST', token: p4Token, body: { amount: 140, method: 'bKash' } })).json.data.transaction.id;
  r = await call('/api/admin/transactions/' + wOp + '/approve', { method: 'POST', token: opToken, body: {} });
  check('operator cannot approve withdrawal → 403', r.status === 403 && r.json?.error === 'super_admin_required', `HTTP ${r.status}`);
  r = await call('/api/admin/transactions/' + wOp + '/reject', { method: 'POST', token: opToken, body: { reason: 'operator reject test' } });
  check('operator can reject withdrawal', r.status === 200 && r.json.data.transaction.status === 'rejected');
  r = await call('/api/admin/deposits', { token: opToken });
  check('operator can view deposits', r.status === 200);

  r = await call('/api/admin/settings', { method: 'PUT', token: aToken2, body: { maintenance: true, maintenanceMessage: 'Smoke maintenance' } });
  check('super admin enables maintenance mode', r.status === 200 && r.json.data.settings.maintenance === true);
  r = await call('/api/games', { token: pToken });
  check('player API returns 503 during maintenance', r.status === 503 && r.json?.error === 'maintenance', `HTTP ${r.status}`);
  r = await call('/api/meta');
  check('maintenance flag exposed in /api/meta', r.json.data.maintenance === true);
  r = await call('/api/admin/settings', { method: 'PUT', token: aToken2, body: { maintenance: false, maintenanceMessage: '' } });
  check('maintenance mode disabled again', r.status === 200 && r.json.data.settings.maintenance === false);
  r = await call('/api/games', { token: pToken });
  check('player API works again after maintenance', r.status === 200);

  console.log('\n[17] Baji9-style payment pages + payment methods management');
  r = await call('/api/payment-methods', { token: p4Token });
  const pmList = r.json?.data?.methods || [];
  check('GET /api/payment-methods returns enabled demo methods', r.status === 200 && pmList.length >= 4 && pmList.every((m) => m.enabled !== false && m.demo === true && typeof m.accountNumber === 'string' && typeof m.bonusPercent === 'number' && typeof m.feePercent === 'number'), pmList.map((m) => m.id).join(','));
  r = await call('/api/admin/payment-methods', { token: aToken2 });
  const bkash0 = r.json?.data?.find((m) => m.id === 'bkash');
  check('GET /api/admin/payment-methods', r.status === 200 && Boolean(bkash0));
  r = await call('/api/admin/payment-methods/bkash', { method: 'PATCH', token: aToken2, body: { accountNumber: '01700-000001', bonusPercent: 7.5, feePercent: 1.25, minAmount: 150, maxAmount: 40000 } });
  check('PATCH payment method account/bonus/fee/limits', r.status === 200 && r.json.data.accountNumber === '01700-000001' && r.json.data.bonusPercent === 7.5 && r.json.data.feePercent === 1.25 && r.json.data.minAmount === 150);
  r = await call('/api/payment-methods', { token: p4Token });
  check('player payment methods reflect admin changes', r.json.data.methods.find((m) => m.id === 'bkash')?.accountNumber === '01700-000001');

  const p4BalBeforePay = (await call('/api/auth/me', { token: p4Token })).json.user.balance;
  r = await call('/api/payments/deposit', { method: 'POST', token: p4Token, body: { methodId: 'bkash', amount: 1000, senderNumber: '01711-111111' } });
  const depPay = r.json?.data?.transaction;
  check('POST /api/payments/deposit creates pending deposit with bonus snapshot', r.status === 200 && depPay.status === 'pending' && depPay.amount === 1000 && depPay.bonusPercent === 7.5 && depPay.bonusAmount === 75 && depPay.netAmount === 1062.5 && r.json.data.balance === p4BalBeforePay, `net=${depPay?.netAmount}`);
  r = await call('/api/payments/deposit', { method: 'POST', token: p4Token, body: { methodId: 'bkash', amount: 100 } });
  check('payment deposit below method min → 400', r.status === 400, `HTTP ${r.status}`);
  r = await call('/api/admin/transactions/' + depPay.id + '/approve', { method: 'POST', token: aToken2, body: {} });
  // Deposit approval now also applies the structured LV666-style bonus programs (reload + daily) on top of the method bonus.
  const structuredForDep = (r.json?.data?.bonusGrants || []).reduce((a, g) => a + (Number(g.amount) || 0), 0);
  check('admin approve payment deposit credits amount + bonus (+ structured bonuses)', r.status === 200 && Math.abs(r.json.data.playerBalance - (p4BalBeforePay + 1062.5 + structuredForDep)) < 0.001, `balance=${r.json?.data?.playerBalance} method=+1062.5 structured=+${structuredForDep}`);
  r = await call('/api/admin/transactions/' + depPay.id, { token: aToken2 });
  check('approved payment deposit has timeline', r.status === 200 && r.json.data.transaction.status === 'completed' && r.json.data.timeline.length >= 2);

  r = await call('/api/payments/withdraw', { method: 'POST', token: p4Token, body: { methodId: 'bkash', amount: 300, accountNumber: '01711-222222' } });
  const wdPay = r.json?.data?.transaction;
  check('POST /api/payments/withdraw creates pending withdrawal with fee/net', r.status === 200 && wdPay.status === 'pending' && wdPay.accountNumber === '01711-222222' && wdPay.feeAmount === 3.75 && wdPay.netAmount === 296.25, `fee=${wdPay?.feeAmount} net=${wdPay?.netAmount}`);
  r = await call('/api/payments/withdraw', { method: 'POST', token: p4Token, body: { methodId: 'bkash', amount: 300 } });
  check('payment withdraw requires account number → 400', r.status === 400 && r.json?.error === 'account_required');
  r = await call('/api/admin/transactions/' + wdPay.id + '/reject', { method: 'POST', token: aToken2, body: { reason: 'smoke pay reject' } });
  check('reject payment withdrawal refunds held amount', r.status === 200 && r.json.data.transaction.status === 'rejected');

  r = await call('/api/admin/payment-methods/rocket', { method: 'PATCH', token: aToken2, body: { enabled: false } });
  check('disable payment method', r.status === 200 && r.json.data.enabled === false);
  r = await call('/api/payment-methods', { token: p4Token });
  check('disabled payment method hidden from players', !r.json.data.methods.some((m) => m.id === 'rocket'));
  r = await call('/api/payments/deposit', { method: 'POST', token: p4Token, body: { methodId: 'rocket', amount: 500 } });
  check('deposit with disabled method → 400', r.status === 400);
  await call('/api/admin/payment-methods/rocket', { method: 'PATCH', token: aToken2, body: { enabled: true } });
  await call('/api/admin/payment-methods/bkash', { method: 'PATCH', token: aToken2, body: { accountNumber: bkash0.accountNumber, bonusPercent: bkash0.bonusPercent, feePercent: bkash0.feePercent, minAmount: bkash0.minAmount, maxAmount: bkash0.maxAmount } });

  r = await call('/api/payments/records?type=deposit&status=approved', { token: p4Token });
  check('GET /api/payments/records filters deposit + approved', r.status === 200 && r.json.data.records.some((t) => t.id === depPay.id) && r.json.data.records.every((t) => t.type === 'deposit' && t.status === 'completed'));
  r = await call('/api/payments/records?type=withdrawal&status=rejected', { token: p4Token });
  check('GET /api/payments/records filters withdrawal + rejected', r.status === 200 && r.json.data.records.some((t) => t.id === wdPay.id) && r.json.data.records.every((t) => t.type === 'withdrawal' && t.status === 'rejected'));
  r = await call('/api/payments/records', { token: p4Token });
  check('GET /api/payments/records summary present', r.status === 200 && typeof r.json.data.summary.pending === 'number' && typeof r.json.data.balance === 'number');

  // restore p004 balance after the payment flow test
  const p4BalNow = (await call('/api/auth/me', { token: p4Token })).json.user.balance;
  if (Math.abs(p4BalNow - p4BalBeforePay) > 0.001) await call('/api/admin/players/p004/adjust', { method: 'POST', token: aToken2, body: { amount: p4BalBeforePay - p4BalNow, reason: 'smoke test restore payment balance' } });


  console.log('\n[18] VIP system (V1–V10 levels, bonuses, tasks, admin)');
  r = await call('/api/vip');
  check('GET /api/vip without token → 401', r.status === 401, `HTTP ${r.status}`);
  r = await call('/api/vip', { token: pToken });
  const vip0 = r.json?.data;
  const vipLevels0 = vip0?.levels || [];
  check('GET /api/vip returns 10 levels V1..V10 + tasks + player payload', r.status === 200 && vipLevels0.length === 10 && vipLevels0.map((l) => l.code).join(',') === 'V1,V2,V3,V4,V5,V6,V7,V8,V9,V10' && vip0?.tasks?.length >= 7 && Boolean(vip0?.player?.levelCode) && Array.isArray(vip0.player.claimableBonuses) && typeof vip0.player.depositTotal === 'number' && typeof vip0.player.betTotal === 'number', `levels=${vipLevels0.length} level=${vip0?.player?.levelCode} dep=${vip0?.player?.depositTotal} bet=${vip0?.player?.betTotal} tasks=${vip0?.tasks?.length}`);
  check('default 10-level ladder matches LV555 screenshot table', (() => {
    const want = [
      ['V1', 0, 0, 0], ['V2', 300, 3000, 15], ['V3', 500, 5000, 25], ['V4', 700, 7000, 40], ['V5', 1000, 10000, 50],
      ['V6', 2000, 20000, 75], ['V7', 3000, 30000, 120], ['V8', 5000, 50000, 180], ['V9', 7000, 70000, 250], ['V10', 10000, 100000, 350],
    ];
    return vipLevels0.every((l, i) => l.code === want[i][0] && l.reqDeposit === want[i][1] && l.reqBet === want[i][2] && l.levelUpBonus === want[i][3] && l.weeklyBonus > 0 && l.monthlyBonus > 0 && typeof l.cashbackPct === 'number' && typeof l.dailyWithdrawLimit === 'number' && typeof l.birthdayBonus === 'number' && Boolean(l.name) && Boolean(l.nameBn))
      && vipLevels0[0].tier === 'silver' && vipLevels0[1].tier === 'silver' && vipLevels0[2].tier === 'gold' && vipLevels0[4].tier === 'gold' && vipLevels0[5].tier === 'blue' && vipLevels0[7].tier === 'blue' && vipLevels0[8].tier === 'violet' && vipLevels0[9].tier === 'violet';
  })(), vipLevels0.map((l) => `${l.code}:${l.reqDeposit}/${l.reqBet}/${l.levelUpBonus}`).join(' '));
  check('player level derived from BOTH deposit and bet totals + nextLevel remaining fields', (() => {
    const pl = vip0?.player;
    if (!pl || !pl.nextLevel) return false;
    let idx = 0;
    vipLevels0.forEach((l, i) => { if (pl.depositTotal >= l.reqDeposit && pl.betTotal >= l.reqBet) idx = i; });
    return pl.levelIndex === idx && pl.levelCode === vipLevels0[idx].code
      && typeof pl.nextLevel.code === 'string' && typeof pl.nextLevel.remainingDeposit === 'number' && typeof pl.nextLevel.remainingBet === 'number'
      && typeof pl.weekly?.amount === 'number' && typeof pl.weekly?.nextReset === 'string' && typeof pl.weekly?.claimed === 'boolean'
      && typeof pl.monthly?.amount === 'number' && typeof pl.monthly?.nextReset === 'string' && typeof pl.monthly?.claimed === 'boolean';
  })(), `level=${vip0?.player?.levelCode} next=${vip0?.player?.nextLevel?.code}`);
  check('default VIP tasks cover daily/weekly/level + metrics', (() => {
    const ts = vip0.tasks || [];
    const has = (id, type, metric) => ts.some((t) => t.id === id && t.type === type && t.metric === metric && typeof t.progress === 'number' && typeof t.claimable === 'boolean' && typeof t.claimed === 'boolean');
    return has('vt_daily_bet_1000', 'daily', 'turnover') && has('vt_daily_deposit_500', 'daily', 'deposit') && has('vt_daily_jili_5', 'daily', 'gameRounds') && has('vt_weekly_turnover_25000', 'weekly', 'turnover') && has('vt_level_silver', 'level', 'turnover') && ts.find((t) => t.id === 'vt_daily_jili_5')?.provider === 'JILI';
  })(), (vip0.tasks || []).map((t) => `${t.id}:${t.progress}/${t.target}`).join(' '));

  // Admin creates a fresh task so the claim flow is repeatable across runs.
  const vipSfx = Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6);
  r = await call('/api/admin/vip/tasks', { method: 'POST', token: aToken2, body: { title: 'Smoke VIP task ' + vipSfx, titleBn: 'স্মোক ভিআইপি টাস্ক', type: 'daily', metric: 'bets', target: 1, reward: 5, icon: '🧪', enabled: true } });
  const smokeVipTask = r.json?.data;
  check('POST /api/admin/vip/tasks creates a task', r.status === 200 && Boolean(smokeVipTask?.id) && smokeVipTask.reward === 5 && smokeVipTask.enabled === true, smokeVipTask?.id);
  r = await call('/api/admin/vip/tasks/' + smokeVipTask.id, { method: 'PUT', token: aToken2, body: { title: 'Smoke VIP task updated ' + vipSfx, reward: 7 } });
  check('PUT /api/admin/vip/tasks/:id updates a task', r.status === 200 && r.json.data.reward === 7 && r.json.data.title.startsWith('Smoke VIP task updated'), `reward=${r.json?.data?.reward}`);
  r = await call('/api/admin/vip/tasks', { method: 'POST', token: aToken2, body: { title: 'Smoke impossible task ' + vipSfx, type: 'daily', metric: 'bets', target: 999999, reward: 9, icon: '🚫', enabled: true } });
  const impossibleTask = r.json?.data;
  r = await call('/api/vip/tasks/' + impossibleTask.id + '/claim', { method: 'POST', token: pToken, body: {} });
  check('claiming incomplete VIP task → 400 task_not_complete', r.status === 400 && r.json?.error === 'task_not_complete', `HTTP ${r.status} ${r.json?.error}`);
  const balVipBefore = (await call('/api/auth/me', { token: pToken })).json.user.balance;
  r = await call('/api/vip/tasks/' + smokeVipTask.id + '/claim', { method: 'POST', token: pToken, body: {} });
  check('POST /api/vip/tasks/:id/claim credits reward + records vip_reward txn', r.status === 200 && r.json?.data?.claim?.amount === 7 && Math.abs(r.json.data.balance - (balVipBefore + 7)) < 0.001 && r.json?.data?.transaction?.type === 'vip_reward', `balance ${balVipBefore} → ${r.json?.data?.balance}`);
  const taskClaimId = r.json?.data?.claim?.id;
  r = await call('/api/vip/tasks/' + smokeVipTask.id + '/claim', { method: 'POST', token: pToken, body: {} });
  check('claiming same VIP task again → 409 already_claimed', r.status === 409 && r.json?.error === 'already_claimed', `HTTP ${r.status}`);
  const balVipAfter = (await call('/api/auth/me', { token: pToken })).json.user.balance;
  if (Math.abs(balVipAfter - balVipBefore) > 0.001) await call('/api/admin/players/p001/adjust', { method: 'POST', token: aToken2, body: { amount: balVipBefore - balVipAfter, reason: 'smoke test restore vip task reward' } });
  await call('/api/admin/vip/tasks/' + smokeVipTask.id, { method: 'DELETE', token: aToken2 });
  await call('/api/admin/vip/tasks/' + impossibleTask.id, { method: 'DELETE', token: aToken2 });
  r = await call('/api/admin/vip/tasks/' + smokeVipTask.id, { method: 'DELETE', token: aToken2 });
  check('DELETE /api/admin/vip/tasks/:id removes a task', r.status === 404, `HTTP ${r.status}`);

  // Admin config update + validation.
  const adminVip0 = (await call('/api/admin/vip', { token: aToken2 })).json.data;
  check('GET /api/admin/vip returns 10 levels + players-per-level stats', adminVip0?.levels?.length === 10 && adminVip0?.stats?.playersPerLevel?.length === 10 && adminVip0?.stats?.playersPerLevel?.reduce((a, x) => a + x.count, 0) === adminVip0.stats.totalPlayers && adminVip0.stats.totalPlayers >= 14, `players=${adminVip0?.stats?.totalPlayers} perLevel=${JSON.stringify(adminVip0?.stats?.playersPerLevel?.map((x) => x.count))}`);
  const origLevels = adminVip0.levels.map((l) => ({ id: l.id, reqDeposit: l.reqDeposit, reqBet: l.reqBet, levelUpBonus: l.levelUpBonus, weeklyBonus: l.weeklyBonus, monthlyBonus: l.monthlyBonus, cashbackPct: l.cashbackPct, dailyWithdrawLimit: l.dailyWithdrawLimit, birthdayBonus: l.birthdayBonus }));
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: pToken, body: { levels: origLevels } });
  check('player token on PUT /api/admin/vip/levels → 403', r.status === 403, `HTTP ${r.status}`);
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: aToken2, body: { levels: [{ id: 'v2', reqDeposit: 350, reqBet: 3200, levelUpBonus: 18, weeklyBonus: 22, monthlyBonus: 65, cashbackPct: 0.4 }] } });
  const updV2 = r.json?.data?.levels?.find((l) => l.code === 'V2');
  check('PUT /api/admin/vip/levels updates V2 deposit/bet/bonuses/cashback', r.status === 200 && updV2?.reqDeposit === 350 && updV2.reqBet === 3200 && updV2.levelUpBonus === 18 && updV2.weeklyBonus === 22 && updV2.monthlyBonus === 65 && updV2.cashbackPct === 0.4, `V2=${updV2?.reqDeposit}/${updV2?.reqBet}/${updV2?.levelUpBonus}`);
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: aToken2, body: { levels: [{ id: 'v3', reqDeposit: 100 }] } });
  check('PUT /api/admin/vip/levels rejects out-of-order threshold → 400', r.status === 400 && r.json?.error === 'invalid_threshold_order', `HTTP ${r.status} ${r.json?.error}`);
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: aToken2, body: { levels: [{ id: 'v2', cashbackPct: 150 }] } });
  check('PUT /api/admin/vip/levels rejects invalid cashback → 400', r.status === 400 && r.json?.error === 'invalid_cashbackPct', `HTTP ${r.status} ${r.json?.error}`);
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: aToken2, body: { levels: [{ id: 'v1', reqDeposit: 50 }] } });
  check('PUT /api/admin/vip/levels rejects non-zero V1 threshold → 400', r.status === 400 && r.json?.error === 'invalid_v1', `HTTP ${r.status} ${r.json?.error}`);
  r = await call('/api/admin/vip/levels', { method: 'PUT', token: aToken2, body: { levels: origLevels } });
  check('PUT /api/admin/vip/levels restores original 10-level config', r.status === 200 && r.json.data.levels.length === 10 && r.json.data.levels.find((l) => l.code === 'V2').reqDeposit === 300 && r.json.data.levels.find((l) => l.code === 'V2').levelUpBonus === 15 && r.json.data.levels.find((l) => l.code === 'V10').reqBet === 100000);

  r = await call('/api/admin/vip/claims?limit=20', { token: aToken2 });
  check('GET /api/admin/vip/claims lists recent claims with player info', r.status === 200 && r.json.data.claims.some((c) => c.id === taskClaimId) && r.json.data.claims.every((c) => Boolean(c.playerName) && Boolean(c.playerUsername) && typeof c.amount === 'number'), `${r.json?.data?.total} claims`);
  r = await call('/api/admin/vip', { token: pToken });
  check('player token on GET /api/admin/vip → 403', r.status === 403, `HTTP ${r.status}`);

  console.log('\n[18] LV666-style bonuses engine (isolated fresh store)');
  const bonusDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-bonus-test-'));
  const BONUS_PORT = 3213;
  const BONUS_BASE = `http://127.0.0.1:${BONUS_PORT}`;
  async function bcall(pathname, { method = 'GET', body, token, raw = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(BONUS_BASE + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    if (raw) return res;
    let json = null; try { json = await res.json(); } catch { /* ignore */ }
    return { status: res.status, json };
  }
  let bServer = null;
  try {
    bServer = await startBonusServer(BONUS_PORT, bonusDir);

    for (const [p, type] of [['/bonuses.js', 'text/javascript'], ['/bonuses.css', 'text/css'], ['/admin-bonuses.js', 'text/javascript']]) {
      const st = await bcall(p, { raw: true });
      check(`GET ${p} (static asset)`, st.status === 200 && (st.headers.get('content-type') || '').includes(type), `HTTP ${st.status}`);
    }

    r = await bcall('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'admin123' } });
    const bAdmin = r.json?.token;
    check('bonus server admin login', r.status === 200 && Boolean(bAdmin));

    r = await bcall('/api/admin/bonuses', { token: bAdmin });
    const bPrograms = r.json?.data?.config?.programs || [];
    const bProg = (id) => bPrograms.find((p) => p.id === id) || {};
    check('GET /api/admin/bonuses returns 5 default programs', r.status === 200 && bPrograms.length === 5 && ['first_deposit', 'deposit', 'daily_deposit', 'referral', 'signin'].every((id) => bPrograms.some((p) => p.id === id)));
    check('default first_deposit program = 100% / cap 10000 / min 200 / 15x / 30d', bProg('first_deposit').percent === 100 && bProg('first_deposit').max === 10000 && bProg('first_deposit').minDeposit === 200 && bProg('first_deposit').turnoverX === 15 && bProg('first_deposit').validDays === 30 && bProg('first_deposit').enabled === true);
    check('default deposit (reload) program = 30% / cap 5000 / min 200 / 12x / 7d', bProg('deposit').percent === 30 && bProg('deposit').max === 5000 && bProg('deposit').minDeposit === 200 && bProg('deposit').turnoverX === 12 && bProg('deposit').validDays === 7);
    check('default daily_deposit program = 50% / cap 8000 / 20x / oncePerDay', bProg('daily_deposit').percent === 50 && bProg('daily_deposit').max === 8000 && bProg('daily_deposit').turnoverX === 20 && bProg('daily_deposit').oncePerDay === true);
    check('default referral program = 300 / min friend deposit 500 / 5x / 14d', bProg('referral').reward === 300 && bProg('referral').minFriendDeposit === 500 && bProg('referral').turnoverX === 5 && bProg('referral').validDays === 14);
    check('default signin rewards = [10,20,30,50,75,100,150]', JSON.stringify(bProg('signin').rewards) === JSON.stringify([10, 20, 30, 50, 75, 100, 150]) && bProg('signin').streakReset === true);

    // ---- sign-in: seeded streak (p001 claimed yesterday) + fresh claim + duplicate
    const p1 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p001' } })).json;
    const bP1 = p1.token;
    r = await bcall('/api/bonuses', { token: bP1 });
    check('GET /api/bonuses (player) returns config, grants, signin & referral state', r.status === 200 && r.json?.data?.programs?.length === 5 && Array.isArray(r.json.data.grants) && Boolean(r.json.data.signin) && Boolean(r.json.data.referral) && typeof r.json.data.eligibility === 'object');
    const seededSignin = r.json.data.signin;
    check('seeded streak: p001 claimed day 1 yesterday → today is day 2 (৳20)', seededSignin.streak === 1 && seededSignin.todayDay === 2 && seededSignin.todayReward === 20 && seededSignin.claimedToday === false, `streak=${seededSignin.streak} day=${seededSignin.todayDay} reward=${seededSignin.todayReward}`);
    const p1BalBefore = r.json.data.grants.length ? (await bcall('/api/auth/me', { token: bP1 })).json.user.balance : 0;
    r = await bcall('/api/bonuses/signin', { method: 'POST', token: bP1, body: {} });
    check('POST /api/bonuses/signin claims day 2 reward (৳20) and advances streak to 2', r.status === 200 && r.json?.data?.claim?.reward === 20 && r.json.data.claim.day === 2 && r.json.data.claim.streak === 2 && r.json.data.signin.claimedToday === true && r.json.data.balance === Math.round((p1BalBefore + 20) * 100) / 100, `reward=${r.json?.data?.claim?.reward} balance=${r.json?.data?.balance}`);
    const p1BalAfter = r.json.data.balance;
    r = await bcall('/api/bonuses/signin', { method: 'POST', token: bP1, body: {} });
    check('duplicate sign-in same day → 409 already_claimed_today, no extra credit', r.status === 409 && r.json?.error === 'already_claimed_today' && (await bcall('/api/auth/me', { token: bP1 })).json.user.balance === p1BalAfter, `HTTP ${r.status}`);
    r = await bcall('/api/bonuses/claim', { method: 'POST', token: bP1, body: { program: 'signin' } });
    check('POST /api/bonuses/claim signin after claim → 409', r.status === 409 && r.json?.error === 'already_claimed_today');

    // fresh player p002: day 1 claim
    const p2 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p002' } })).json;
    const bP2 = p2.token;
    const p2Bal0 = p2.user.balance;
    r = await bcall('/api/bonuses/signin', { method: 'POST', token: bP2, body: {} });
    check('fresh player sign-in day 1 → ৳10, streak 1', r.status === 200 && r.json?.data?.claim?.reward === 10 && r.json.data.claim.day === 1 && r.json.data.claim.streak === 1 && r.json.data.balance === Math.round((p2Bal0 + 10) * 100) / 100);

    // ---- referral redeem
    r = await bcall('/api/bonuses/referral', { token: bP2 });
    const p2Code = r.json?.data?.code;
    check('GET /api/bonuses/referral returns code + link + empty friends', r.status === 200 && p2Code === 'BWP002' && r.json.data.link === '/?ref=BWP002' && Array.isArray(r.json.data.friends) && r.json.data.friends.length === 0, `code=${p2Code}`);
    r = await bcall('/api/bonuses/referral/redeem', { method: 'POST', token: bP2, body: { code: p2Code } });
    check('self referral redeem → 400 self_referral', r.status === 400 && r.json?.error === 'self_referral');
    const p3 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p003' } })).json;
    const bP3 = p3.token;
    r = await bcall('/api/bonuses/referral/redeem', { method: 'POST', token: bP3, body: { code: 'NOPE999' } });
    check('invalid referral code → 404 invalid_code', r.status === 404 && r.json?.error === 'invalid_code');
    r = await bcall('/api/admin/players/p006/block', { method: 'POST', token: bAdmin, body: { blocked: false } });
    check('unblock p006 for first-deposit / referral test', r.status === 200 && r.json?.data?.status === 'active');
    const p6 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p006' } })).json;
    const bP6 = p6.token;
    const p6Bal0 = p6.user.balance;
    r = await bcall('/api/bonuses/referral/redeem', { method: 'POST', token: bP6, body: { code: p2Code } });
    check('p006 redeem referral code → linked as joined', r.status === 200 && r.json?.data?.referral?.status === 'joined' && r.json.data.referral.referrerId === 'p002');
    r = await bcall('/api/bonuses/referral/redeem', { method: 'POST', token: bP6, body: { code: p2Code } });
    check('duplicate referral redeem → 409 already_referred', r.status === 409 && r.json?.error === 'already_referred');
    r = await bcall('/api/bonuses', { token: bP6 });
    check('p006 bonus view: first deposit eligible, no prior grants', r.json?.data?.eligibility?.first_deposit?.eligible === true && r.json.data.grants.length === 0);

    // ---- first deposit approval: first_deposit + daily_deposit + referral reward
    r = await bcall('/api/payments/deposit', { method: 'POST', token: bP6, body: { methodId: 'bkash', amount: 600, senderNumber: '01711-000000' } });
    const bDep1 = r.json?.data?.transaction;
    check('p006 first deposit request 600 BDT pending', r.status === 200 && bDep1?.status === 'pending' && bDep1.amount === 600);
    r = await bcall('/api/admin/transactions/' + bDep1.id + '/approve', { method: 'POST', token: bAdmin, body: {} });
    const g1 = r.json?.data?.bonusGrants || [];
    const g1First = g1.find((g) => g.program === 'first_deposit');
    const g1Daily = g1.find((g) => g.program === 'daily_deposit');
    const g1Net = Number(bDep1.netAmount); // amount + method bonusPercent - method feePercent snapshot
    check('first deposit approval grants first_deposit 100% (৳600, 15x = ৳9000 turnover)', Boolean(g1First) && g1First.amount === 600 && g1First.turnoverRequired === 9000 && g1First.status === 'active', JSON.stringify(g1First && { amount: g1First.amount, req: g1First.turnoverRequired }));
    check('first deposit approval also grants daily_deposit 50% (৳300, 20x = ৳6000 turnover)', Boolean(g1Daily) && g1Daily.amount === 300 && g1Daily.turnoverRequired === 6000, JSON.stringify(g1Daily && { amount: g1Daily.amount, req: g1Daily.turnoverRequired }));
    check('first deposit credits net amount + first ৳600 + daily ৳300', Math.abs(r.json.data.playerBalance - (p6Bal0 + g1Net + 600 + 300)) < 0.001, `balance=${r.json?.data?.playerBalance} expected=${p6Bal0 + g1Net + 900} (net=${g1Net})`);
    check('referral reward triggered for referrer p002 on qualifying first deposit ≥ ৳500', r.json?.data?.referralReward?.program === 'referral' && r.json.data.referralReward.amount === 300 && r.json.data.referralReward.referrerId === 'p002' && r.json.data.referralReward.turnoverRequired === 1500, JSON.stringify(r.json?.data?.referralReward && { amount: r.json.data.referralReward.amount, req: r.json.data.referralReward.turnoverRequired }));
    r = await bcall('/api/bonuses/referral', { token: bP2 });
    const p6Friend = (r.json?.data?.friends || []).find((f) => f.playerId === 'p006');
    check('referrer p002 sees p006 as rewarded + total earned ৳300', p6Friend?.status === 'rewarded' && p6Friend.rewardAmount === 300 && r.json.data.totalEarned === 300, JSON.stringify(p6Friend && { status: p6Friend.status, reward: p6Friend.rewardAmount }));
    r = await bcall('/api/auth/me', { token: bP2 });
    check('referrer p002 balance credited ৳300 (10 signin + 300 referral vs start)', Math.abs(r.json.user.balance - (p2Bal0 + 10 + 300)) < 0.001, `balance=${r.json?.user?.balance}`);
    r = await bcall('/api/wallet?type=bonus', { token: bP6 });
    const bonusTxns6 = (r.json?.data?.transactions || []).filter((t) => t.type === 'bonus');
    check('bonus credits recorded as type bonus transactions with clear notes', bonusTxns6.length >= 3 && bonusTxns6.some((t) => /First Deposit Bonus 100%/.test(t.note || '')) && bonusTxns6.some((t) => /Daily Deposit Bonus 50%/.test(t.note || '')), bonusTxns6.map((t) => t.note).slice(0, 3).join(' | '));

    // ---- second deposit same day: reload only (no daily, no referral)
    r = await bcall('/api/payments/deposit', { method: 'POST', token: bP6, body: { methodId: 'bkash', amount: 1000, senderNumber: '01711-000000' } });
    const bDep2 = r.json?.data?.transaction;
    r = await bcall('/api/admin/transactions/' + bDep2.id + '/approve', { method: 'POST', token: bAdmin, body: {} });
    const g2 = r.json?.data?.bonusGrants || [];
    const g2Reload = g2.find((g) => g.program === 'deposit');
    check('second deposit same day grants reload (deposit) 30% = ৳300, 12x = ৳3600 turnover', g2.length === 1 && Boolean(g2Reload) && g2Reload.amount === 300 && g2Reload.turnoverRequired === 3600, g2.map((g) => `${g.program}:${g.amount}`).join(','));
    check('second deposit same day: no first_deposit, no daily_deposit, no referral reward', !g2.some((g) => g.program === 'first_deposit' || g.program === 'daily_deposit') && !r.json?.data?.referralReward);
    r = await bcall('/api/bonuses/referral', { token: bP2 });
    check('referrer p002 still has only one rewarded referral for p006', r.json.data.friends.filter((f) => f.status === 'rewarded').length === 1);

    // ---- minFriendDeposit gate: p004 deposits 300 (< 500) then 600 (>= 500)
    const p4 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p004' } })).json;
    const bP4 = p4.token;
    await bcall('/api/bonuses/referral/redeem', { method: 'POST', token: bP4, body: { code: p2Code } });
    let dep4 = (await bcall('/api/payments/deposit', { method: 'POST', token: bP4, body: { methodId: 'bkash', amount: 300, senderNumber: '01711-000000' } })).json.data.transaction;
    r = await bcall('/api/admin/transactions/' + dep4.id + '/approve', { method: 'POST', token: bAdmin, body: {} });
    check('referred friend deposit ৳300 (< ৳500 min) does not reward referrer', !r.json?.data?.referralReward);
    r = await bcall('/api/bonuses/referral', { token: bP2 });
    check('p004 referral stays joined after sub-threshold deposit', r.json.data.friends.find((f) => f.playerId === 'p004')?.status === 'joined');
    dep4 = (await bcall('/api/payments/deposit', { method: 'POST', token: bP4, body: { methodId: 'bkash', amount: 600, senderNumber: '01711-000000' } })).json.data.transaction;
    r = await bcall('/api/admin/transactions/' + dep4.id + '/approve', { method: 'POST', token: bAdmin, body: {} });
    check('referred friend deposit ৳600 (≥ ৳500) rewards referrer ৳300', r.json?.data?.referralReward?.program === 'referral' && r.json.data.referralReward.amount === 300 && r.json.data.referralReward.referrerId === 'p002');

    // ---- turnover tracking from bets after the grant
    r = await bcall('/api/demo/spin', { method: 'POST', token: bP6, body: { gameId: 'g014', betAmount: 100 } });
    check('p006 demo spin ৳100 creates bet row', r.status === 200 && r.json?.data?.round?.betAmount === 100);
    r = await bcall('/api/bonuses', { token: bP6 });
    const g6 = r.json?.data?.grants || [];
    const activeG6 = g6.filter((g) => g.status === 'active');
    check('turnoverDone counts bets after grant (all active grants ≥ ৳100)', activeG6.length >= 3 && activeG6.every((g) => g.turnoverDone >= 100), activeG6.map((g) => `${g.program}:${g.turnoverDone}/${g.turnoverRequired}`).join(', '));

    // ---- admin config update + validation
    r = await bcall('/api/admin/bonuses', { method: 'PUT', token: bAdmin, body: { programs: [{ id: 'deposit', percent: 1500 }] } });
    check('PUT /api/admin/bonuses rejects invalid percent → 400', r.status === 400 && r.json?.error === 'invalid_percent');
    r = await bcall('/api/admin/bonuses', { method: 'PUT', token: bAdmin, body: { programs: [{ id: 'deposit', validDays: 0 }] } });
    check('PUT /api/admin/bonuses rejects invalid validDays → 400', r.status === 400 && r.json?.error === 'invalid_validDays');
    r = await bcall('/api/admin/bonuses', { method: 'PUT', token: bAdmin, body: { programs: [{ id: 'signin', rewards: [5, 'x'] }] } });
    check('PUT /api/admin/bonuses rejects invalid signin rewards → 400', r.status === 400 && r.json?.error === 'invalid_rewards');
    r = await bcall('/api/admin/bonuses', { method: 'PUT', token: bAdmin, body: { programs: [{ id: 'deposit', percent: 40, max: 6000, minDeposit: 300, turnoverX: 10, validDays: 10, enabled: true }] } });
    const updDep = (r.json?.data?.config?.programs || []).find((p) => p.id === 'deposit');
    check('PUT /api/admin/bonuses updates deposit program (40% / 6000 / min 300 / 10x / 10d)', r.status === 200 && updDep?.percent === 40 && updDep.max === 6000 && updDep.minDeposit === 300 && updDep.turnoverX === 10 && updDep.validDays === 10 && r.json.data.changed.includes('deposit'));
    r = await bcall('/api/bonuses', { token: bP6 });
    check('player GET /api/bonuses reflects updated config immediately', (r.json?.data?.programs || []).find((p) => p.id === 'deposit')?.percent === 40);
    // third deposit uses the updated reload config: 40% of 1000 = 400, 10x = 4000 turnover
    r = await bcall('/api/payments/deposit', { method: 'POST', token: bP6, body: { methodId: 'bkash', amount: 1000, senderNumber: '01711-000000' } });
    const bDep3 = r.json?.data?.transaction;
    r = await bcall('/api/admin/transactions/' + bDep3.id + '/approve', { method: 'POST', token: bAdmin, body: {} });
    const g3 = (r.json?.data?.bonusGrants || []).find((g) => g.program === 'deposit');
    check('new config applied to next deposit approval (৳400, ৳4000 turnover)', g3?.amount === 400 && g3.turnoverRequired === 4000, JSON.stringify(g3 && { amount: g3.amount, req: g3.turnoverRequired }));
    r = await bcall('/api/admin/bonuses', { method: 'PUT', token: bAdmin, body: { programs: [{ id: 'deposit', percent: 30, max: 5000, minDeposit: 200, turnoverX: 12, validDays: 7, enabled: true }] } });
    check('PUT /api/admin/bonuses restores deposit defaults', r.status === 200 && r.json.data.config.programs.find((p) => p.id === 'deposit').percent === 30);

    // ---- manual admin grant
    const p3Before = (await bcall('/api/auth/me', { token: bP3 })).json.user.balance;
    r = await bcall('/api/admin/bonuses/grant', { method: 'POST', token: bAdmin, body: { playerId: 'p003', program: 'manual', amount: 100, note: 'support test' } });
    check('POST /api/admin/bonuses/grant manual grant ৳100 to p003', r.status === 200 && r.json?.data?.grant?.program === 'manual' && r.json.data.grant.amount === 100 && Math.abs(r.json.data.playerBalance - (p3Before + 100)) < 0.001);
    r = await bcall('/api/bonuses', { token: bP3 });
    check('manual grant visible in player grants with note', r.json?.data?.grants?.some((g) => g.program === 'manual' && g.amount === 100 && /support test/.test(g.note || '')));
    r = await bcall('/api/admin/bonuses/grant', { method: 'POST', token: bAdmin, body: { playerId: 'nope', program: 'manual', amount: 100 } });
    check('manual grant unknown player → 404', r.status === 404 && r.json?.error === 'player_not_found');
    r = await bcall('/api/admin/bonuses/grant', { method: 'POST', token: bAdmin, body: { playerId: 'p003', program: 'manual', amount: -5 } });
    check('manual grant invalid amount → 400', r.status === 400 && r.json?.error === 'invalid_amount');
    r = await bcall('/api/bonuses/claim', { method: 'POST', token: bP3, body: { program: 'deposit' } });
    check('POST /api/bonuses/claim non-manual program → 400 not_claimable', r.status === 400 && r.json?.error === 'not_claimable');

    // ---- admin stats
    r = await bcall('/api/admin/bonuses', { token: bAdmin });
    const bStats = r.json?.data?.stats || {};
    const p2Top = (bStats.topReferrers || []).find((x) => x.playerId === 'p002');
    check('GET /api/admin/bonuses stats: totals, active grants, top referrers, recent grants/claims', r.status === 200 && bStats.totalGrantedCount >= 8 && bStats.activeCount >= 3 && bStats.signinClaimsCount >= 3 && bStats.rewardedReferrals >= 2 && p2Top?.rewarded >= 2 && p2Top.totalReward >= 600 && bStats.recentGrants.length > 0 && bStats.recentSignins.length > 0 && bStats.recentReferralRewards.length >= 2, `grants=${bStats.totalGrantedCount} active=${bStats.activeCount} ref=${p2Top?.rewarded}/${p2Top?.totalReward}`);

    // ---- referral capture at login (?ref=CODE body.ref)
    const p7 = (await bcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p007', ref: p2Code } })).json;
    check('login with ref code links player as referral', Boolean(p7?.referral) && p7.referral.code === p2Code && p7.referral.referrerId === 'p002');
    r = await bcall('/api/bonuses', { token: p7.token });
    check('referred player bonus view shows referredBy code', r.json?.data?.referral?.referredBy?.code === p2Code && r.json.data.referral.referredBy.status === 'joined');
    r = await bcall('/api/bonuses', { token: bP6 });
    check('p006 bonus view flags first_deposit as used after claim', r.json?.data?.eligibility?.first_deposit?.eligible === false && r.json.data.eligibility.first_deposit.reason === 'used');
    r = await bcall('/api/bonuses', { token: bP6 });
    check('p006 daily_deposit shows claimed_today once used', r.json?.data?.eligibility?.daily_deposit?.reason === 'claimed_today' && r.json.data.eligibility.daily_deposit.eligible === false);
  } finally {
    if (bServer) {
      bServer.kill('SIGTERM');
      await new Promise((resolve) => { bServer.once('exit', resolve); setTimeout(resolve, 1500); });
    }
    try { fs.rmSync(bonusDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  console.log('\n[18b] LV555 10-level VIP flows (isolated fresh store)');
  const vipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-vip-test-'));
  const VIP_PORT = 3214;
  const VIP_BASE = `http://127.0.0.1:${VIP_PORT}`;
  async function vcall(pathname, { method = 'GET', body, token, raw = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(VIP_BASE + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    if (raw) return res;
    let json = null; try { json = await res.json(); } catch { /* ignore */ }
    return { status: res.status, json };
  }
  let vServer = null;
  try {
    vServer = await startBonusServer(VIP_PORT, vipDir);
    r = await vcall('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'admin123' } });
    const vAdmin = r.json?.token;
    check('VIP fresh server admin login', r.status === 200 && Boolean(vAdmin));
    const vLogin = await vcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p001' } });
    const vToken = vLogin.json?.token;
    check('VIP fresh server player login (p001)', vLogin.status === 200 && Boolean(vToken));

    const baseVip = (await vcall('/api/vip', { token: vToken })).json.data;
    const baseD = baseVip.player.depositTotal;
    const baseB = baseVip.player.betTotal;
    const defLevels = baseVip.levels;
    // Rebase thresholds just above this player's seeded totals so the test is deterministic.
    const rebased = defLevels.map((l, i) => {
      if (i === 0) return { id: l.id, reqDeposit: 0, reqBet: 0, levelUpBonus: 0, weeklyBonus: 10, monthlyBonus: 30 };
      const extraD = [0, 300, 500, 700, 1000, 2000, 3000, 5000, 7000, 10000][i];
      const extraB = [0, 3000, 5000, 7000, 10000, 20000, 30000, 50000, 70000, 100000][i];
      const bonus = [0, 15, 25, 40, 50, 75, 120, 180, 250, 350][i];
      const weekly = [0, 20, 30, 45, 60, 90, 130, 180, 250, 350][i];
      const monthly = [0, 60, 90, 130, 180, 260, 380, 520, 720, 1000][i];
      return { id: l.id, reqDeposit: Math.round((baseD + extraD) * 100) / 100, reqBet: Math.round((baseB + extraB) * 100) / 100, levelUpBonus: bonus, weeklyBonus: weekly, monthlyBonus: monthly };
    });
    r = await vcall('/api/admin/vip/levels', { method: 'PUT', token: vAdmin, body: { levels: rebased } });
    check('admin PUT rebases 10-level thresholds on fresh store', r.status === 200 && r.json.data.levels.length === 10 && r.json.data.levels[1].reqDeposit === Math.round((baseD + 300) * 100) / 100, `V2=${r.json?.data?.levels?.[1]?.reqDeposit}/${r.json?.data?.levels?.[1]?.reqBet}`);

    r = await vcall('/api/vip', { token: vToken });
    let vp = r.json.data;
    check('player starts at V1 with V2 as next level + exact remaining amounts', vp.player.levelCode === 'V1' && vp.player.nextLevel?.code === 'V2' && vp.player.nextLevel.remainingDeposit === 300 && vp.player.nextLevel.remainingBet === 3000 && vp.player.claimableBonuses.length === 0, `level=${vp.player.levelCode} rem=${vp.player.nextLevel?.remainingDeposit}/${vp.player.nextLevel?.remainingBet}`);
    r = await vcall('/api/vip/level-gift/claim', { method: 'POST', token: vToken, body: {} });
    check('claiming level-up bonus at V1 with no bonus → 400 no_level_gift', r.status === 400 && r.json?.error === 'no_level_gift', `HTTP ${r.status} ${r.json?.error}`);

    // Deposit 300 only: still V1 because BOTH deposit and bet are required.
    r = await vcall('/api/payments/deposit', { method: 'POST', token: vToken, body: { methodId: 'bkash', amount: 300, senderNumber: '01711-000000' } });
    const vDep1 = r.json?.data?.transaction;
    r = await vcall('/api/admin/transactions/' + vDep1.id + '/approve', { method: 'POST', token: vAdmin, body: {} });
    check('deposit 300 approved on fresh VIP store', r.status === 200 && r.json?.data?.transaction?.status === 'completed');
    r = await vcall('/api/vip', { token: vToken });
    vp = r.json.data;
    check('deposit threshold met alone does NOT level up (both required) — still V1', vp.player.levelCode === 'V1' && vp.player.depositTotal === Math.round((baseD + 300) * 100) / 100 && vp.player.nextLevel.remainingDeposit === 0 && vp.player.nextLevel.remainingBet === 3000, `level=${vp.player.levelCode} dep=${vp.player.depositTotal} bet=${vp.player.betTotal}`);

    // Fund and place 6 x 500 = 3000 bets → reaches V2.
    await vcall('/api/admin/players/p001/adjust', { method: 'POST', token: vAdmin, body: { amount: 5000, reason: 'vip test bankroll' } });
    let spinOk = true;
    for (let i = 0; i < 6; i += 1) {
      const sr = await vcall('/api/demo/spin', { method: 'POST', token: vToken, body: { gameId: 'g014', betAmount: 500 } });
      if (sr.status !== 200) spinOk = false;
    }
    check('6 demo spins of ৳500 recorded as bets', spinOk);
    r = await vcall('/api/vip', { token: vToken });
    vp = r.json.data;
    check('meeting deposit + bet thresholds derives V2 and unlocks ৳15 level-up bonus', vp.player.levelCode === 'V2' && vp.player.levelIndex === 1 && vp.player.betTotal === Math.round((baseB + 3000) * 100) / 100 && vp.player.claimableBonuses.length === 1 && vp.player.claimableBonuses[0].code === 'V2' && vp.player.claimableTotal === 15 && vp.player.weekly.amount === 20 && vp.player.monthly.amount === 60, `level=${vp.player.levelCode} claimable=${vp.player.claimableTotal} weekly=${vp.player.weekly.amount}`);

    // Weekly claim once per week.
    const vBalBeforeWeekly = (await vcall('/api/auth/me', { token: vToken })).json.user.balance;
    r = await vcall('/api/vip/weekly/claim', { method: 'POST', token: vToken, body: {} });
    check('POST /api/vip/weekly/claim credits V2 weekly bonus ৳20 as vip_gift', r.status === 200 && r.json?.data?.amount === 20 && r.json?.data?.claim?.kind === 'weekly' && r.json?.data?.transaction?.type === 'vip_gift' && Math.abs(r.json.data.balance - (vBalBeforeWeekly + 20)) < 0.001, `balance ${vBalBeforeWeekly} → ${r.json?.data?.balance}`);
    const vBalAfterWeekly = r.json.data.balance;
    r = await vcall('/api/vip/weekly/claim', { method: 'POST', token: vToken, body: {} });
    check('weekly claim twice in same week → 409 already_claimed, no extra credit', r.status === 409 && r.json?.error === 'already_claimed' && (await vcall('/api/auth/me', { token: vToken })).json.user.balance === vBalAfterWeekly, `HTTP ${r.status}`);
    r = await vcall('/api/vip', { token: vToken });
    check('GET /api/vip reflects weekly claimed + nextReset', r.json.data.player.weekly.claimed === true && r.json.data.player.weekly.claimable === false && Boolean(r.json.data.player.weekly.nextReset));

    // Monthly claim once per month.
    const vBalBeforeMonthly = (await vcall('/api/auth/me', { token: vToken })).json.user.balance;
    r = await vcall('/api/vip/monthly/claim', { method: 'POST', token: vToken, body: {} });
    check('POST /api/vip/monthly/claim credits V2 monthly bonus ৳60 as vip_gift', r.status === 200 && r.json?.data?.amount === 60 && r.json?.data?.claim?.kind === 'monthly' && r.json?.data?.transaction?.type === 'vip_gift' && Math.abs(r.json.data.balance - (vBalBeforeMonthly + 60)) < 0.001, `balance ${vBalBeforeMonthly} → ${r.json?.data?.balance}`);
    const vBalAfterMonthly = r.json.data.balance;
    r = await vcall('/api/vip/monthly/claim', { method: 'POST', token: vToken, body: {} });
    check('monthly claim twice in same month → 409 already_claimed, no extra credit', r.status === 409 && r.json?.error === 'already_claimed' && (await vcall('/api/auth/me', { token: vToken })).json.user.balance === vBalAfterMonthly, `HTTP ${r.status}`);

    // Level-up claim (alias endpoint /api/vip/levelup/claim) once per level.
    const vBalBeforeLevel = (await vcall('/api/auth/me', { token: vToken })).json.user.balance;
    r = await vcall('/api/vip/levelup/claim', { method: 'POST', token: vToken, body: {} });
    check('POST /api/vip/levelup/claim credits V2 level-up bonus ৳15 as vip_gift', r.status === 200 && r.json?.data?.amount === 15 && r.json?.data?.claim?.levelCode === 'V2' && r.json?.data?.transaction?.type === 'vip_gift' && Math.abs(r.json.data.balance - (vBalBeforeLevel + 15)) < 0.001, `balance ${vBalBeforeLevel} → ${r.json?.data?.balance}`);
    const vBalAfterLevel = r.json.data.balance;
    r = await vcall('/api/vip/level-gift/claim', { method: 'POST', token: vToken, body: {} });
    check('level-up claim twice (no new level) → 409 already_claimed, no extra credit', r.status === 409 && r.json?.error === 'already_claimed' && (await vcall('/api/auth/me', { token: vToken })).json.user.balance === vBalAfterLevel, `HTTP ${r.status}`);

    // Jump straight to V4 (deposit +400, bet +4000) → V3 and V4 both newly claimable at once.
    r = await vcall('/api/payments/deposit', { method: 'POST', token: vToken, body: { methodId: 'bkash', amount: 400, senderNumber: '01711-000000' } });
    const vDep2 = r.json?.data?.transaction;
    await vcall('/api/admin/transactions/' + vDep2.id + '/approve', { method: 'POST', token: vAdmin, body: {} });
    for (let i = 0; i < 8; i += 1) await vcall('/api/demo/spin', { method: 'POST', token: vToken, body: { gameId: 'g014', betAmount: 500 } });
    r = await vcall('/api/vip', { token: vToken });
    vp = r.json.data;
    check('jumping to V4 exposes V3+V4 claimable bonuses (৳25 + ৳40 = ৳65)', vp.player.levelCode === 'V4' && vp.player.claimableBonuses.map((b) => b.code).join(',') === 'V3,V4' && vp.player.claimableTotal === 65, `level=${vp.player.levelCode} bonuses=${vp.player.claimableBonuses.map((b) => b.code).join(',')}`);
    const vBalBeforeMulti = (await vcall('/api/auth/me', { token: vToken })).json.user.balance;
    r = await vcall('/api/vip/level-gift/claim', { method: 'POST', token: vToken, body: {} });
    check('POST /api/vip/level-gift/claim claims every newly reached unclaimed level (2 claims, ৳65)', r.status === 200 && r.json?.data?.amount === 65 && Array.isArray(r.json?.data?.claims) && r.json.data.claims.length === 2 && r.json.data.claims.map((c) => c.levelCode).join(',') === 'V3,V4' && r.json?.data?.transaction?.type === 'vip_gift' && Math.abs(r.json.data.balance - (vBalBeforeMulti + 65)) < 0.001, `claims=${r.json?.data?.claims?.length} amount=${r.json?.data?.amount}`);

    // Weekly bonus for the new level is still already claimed this week; amount updates to V4's ৳45.
    r = await vcall('/api/vip', { token: vToken });
    vp = r.json.data;
    check('weekly bonus stays claimed for the week after level-up, amount now V4 ৳45', vp.player.weekly.amount === 45 && vp.player.weekly.claimed === true && vp.player.weekly.claimable === false, `weekly=${vp.player.weekly.amount} claimed=${vp.player.weekly.claimed}`);
    check('all level-up bonuses claimed → claimableBonuses empty', vp.player.claimableBonuses.length === 0 && vp.player.claimableTotal === 0);

    // Admin claims list filters + stats.
    r = await vcall('/api/admin/vip/claims?kind=weekly&limit=20', { token: vAdmin });
    check('admin claims kind=weekly filter returns weekly grant with player info', r.status === 200 && r.json.data.claims.length === 1 && r.json.data.claims[0].kind === 'weekly' && r.json.data.claims[0].amount === 20 && r.json.data.claims[0].playerUsername === 'rakib_hasan' , `count=${r.json?.data?.claims?.length}`);
    r = await vcall('/api/admin/vip/claims?kind=level_up&limit=20', { token: vAdmin });
    check('admin claims kind=level_up filter returns 3 level grants (V2,V3,V4)', r.status === 200 && r.json.data.total === 3 && r.json.data.claims.map((c) => c.levelCode).sort().join(',') === 'V2,V3,V4', `total=${r.json?.data?.total}`);
    r = await vcall('/api/admin/vip', { token: vAdmin });
    check('admin VIP stats count weekly/monthly/level-up claims and per-level players', r.status === 200 && r.json.data.stats.claims.levelUpClaims === 3 && r.json.data.stats.claims.weeklyClaims === 1 && r.json.data.stats.claims.monthlyClaims === 1 && r.json.data.stats.playersPerLevel.reduce((a, x) => a + x.count, 0) === r.json.data.stats.totalPlayers, JSON.stringify(r.json?.data?.stats?.claims));
    r = await vcall('/api/admin/vip/claims?limit=20', { token: vToken });
    check('player token on admin claims list → 403', r.status === 403, `HTTP ${r.status}`);
  } finally {
    if (vServer) {
      vServer.kill('SIGTERM');
      await new Promise((resolve) => { vServer.once('exit', resolve); setTimeout(resolve, 1500); });
    }
    try { fs.rmSync(vipDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  console.log('\n[19] Player registration + password login (isolated fresh store)');
  const regDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bw-reg-test-'));
  const REG_PORT = 3214;
  const REG_BASE = `http://127.0.0.1:${REG_PORT}`;
  async function rcall(pathname, { method = 'GET', body, token, raw = false } = {}) {
    const headers = {};
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (token) headers.Authorization = 'Bearer ' + token;
    const res = await fetch(REG_BASE + pathname, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
    if (raw) return res;
    let json = null; try { json = await res.json(); } catch { /* ignore */ }
    return { status: res.status, json, headers: res.headers };
  }
  let rServer = null;
  try {
    rServer = await startBonusServer(REG_PORT, regDir);
    r = await rcall('/api/admin/login', { method: 'POST', body: { password: process.env.ADMIN_PASSWORD || 'admin123' } });
    const rAdmin = r.json?.token;
    check('register test admin login', r.status === 200 && Boolean(rAdmin));

    // Register success
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'new_player_1', phone: '01712345678', password: 'secret123', name: 'New Player', ref: 'BWP001' } });
    check('POST /api/auth/register success → 200 token + player', r.status === 200 && r.json?.ok === true && Boolean(r.json?.token) && r.json?.role === 'player' && r.json?.user?.username === 'new_player_1' && r.json?.user?.name === 'New Player', `id=${r.json?.user?.id}`);
    check('registered player starts balance 0, active, kyc pending, tier set', r.json?.user?.balance === 0 && r.json?.user?.status === 'active' && r.json?.user?.kyc === 'pending' && Boolean(r.json?.user?.tier));
    check('registered player has unique BWP### referral code', /^BWP\d+$/.test(r.json?.user?.referralCode || ''), r.json?.user?.referralCode);
    check('register sets session cookie', (r.headers.get('set-cookie') || '').includes('ag_session='));
    check('register response never leaks passwordHash', !JSON.stringify(r.json).includes('passwordHash'));
    const newId = r.json?.user?.id;
    const newToken = r.json?.token;

    // Referral link
    check('register with ref links referral to BWP001', r.json?.referral?.code === 'BWP001' && r.json?.referral?.referrerId === 'p001', JSON.stringify(r.json?.referral));
    const p1Login = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'demo', playerId: 'p001' } });
    r = await rcall('/api/bonuses/referral', { token: p1Login.json?.token });
    check('referrer sees new player in referral list', r.status === 200 && (r.json?.data?.friends || []).some((f) => f.username === 'new_player_1'), `friends=${r.json?.data?.friends?.length}`);

    // /api/auth/me
    r = await rcall('/api/auth/me', { token: newToken });
    check('GET /api/auth/me with register token returns own profile', r.status === 200 && r.json?.user?.username === 'new_player_1' && r.json?.user?.balance === 0);
    check('/api/auth/me does not leak passwordHash', !JSON.stringify(r.json).includes('passwordHash'));

    // Audit
    r = await rcall('/api/admin/audit?action=player_registered', { token: rAdmin });
    check('audit contains player_registered', r.status === 200 && (r.json?.data?.entries || []).some((e) => e.action === 'player_registered' && String(e.detail).includes('new_player_1')));

    // Store hash
    const storeRaw = fs.readFileSync(path.join(regDir, 'store.json'), 'utf8');
    const storedPlayer = JSON.parse(storeRaw).players.find((p) => p.id === newId);
    check('store persists scrypt salt:hash passwordHash (not plaintext)', Boolean(storedPlayer?.passwordHash) && /^[0-9a-f]+:[0-9a-f]+$/.test(storedPlayer.passwordHash) && !storedPlayer.passwordHash.includes('secret123') && !storeRaw.includes('"password":"secret123"'), `hash=${String(storedPlayer?.passwordHash || '').slice(0, 12)}…`);

    // Validation failures
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'NEW_PLAYER_1', phone: '01812345678', password: 'secret123' } });
    check('duplicate username (case-insensitive) → 409', r.status === 409 && r.json?.error === 'username_taken', `HTTP ${r.status}`);
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'other_player', phone: '01712345678', password: 'secret123' } });
    check('duplicate phone → 409', r.status === 409 && r.json?.error === 'phone_taken', `HTTP ${r.status}`);
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'shortpw', phone: '01912345678', password: '123' } });
    check('weak password → 400', r.status === 400 && r.json?.error === 'weak_password', `HTTP ${r.status}`);
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'badphone', phone: '12345', password: 'secret123' } });
    check('invalid phone → 400', r.status === 400 && r.json?.error === 'invalid_phone', `HTTP ${r.status}`);
    r = await rcall('/api/auth/register', { method: 'POST', body: { username: 'ab', phone: '01912345678', password: 'secret123' } });
    check('invalid username → 400', r.status === 400 && r.json?.error === 'invalid_username', `HTTP ${r.status}`);

    // Player login variants
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'new_player_1', password: 'secret123' } });
    check('player login with username + password → 200', r.status === 200 && Boolean(r.json?.token) && r.json?.user?.username === 'new_player_1' && r.json?.role === 'player');
    const loginToken = r.json?.token;
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'NEW_PLAYER_1', password: 'secret123' } });
    check('player login username is case-insensitive', r.status === 200 && Boolean(r.json?.token));
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: '01712345678', password: 'secret123' } });
    check('player login with phone + password → 200', r.status === 200 && r.json?.user?.id === newId);
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: '+8801712345678', password: 'secret123' } });
    check('player login accepts +880 normalized phone', r.status === 200 && r.json?.user?.id === newId);
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', username: 'new_player_1', password: 'secret123' } });
    check('player login accepts username field alias', r.status === 200 && Boolean(r.json?.token));
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'new_player_1', password: 'wrongpass' } });
    check('player login wrong password → 401 invalid_credentials', r.status === 401 && r.json?.error === 'invalid_credentials', `HTTP ${r.status}`);
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'nobody_here', password: 'secret123' } });
    check('player login unknown user → 401 invalid_credentials', r.status === 401 && r.json?.error === 'invalid_credentials');
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'rakib_hasan', password: 'secret123' } });
    check('seeded player without passwordHash cannot use player password login', r.status === 401);

    // Blocked player
    r = await rcall(`/api/admin/players/${newId}/block`, { method: 'POST', token: rAdmin, body: { blocked: true } });
    check('admin blocks registered player', r.status === 200 && r.json?.data?.status === 'blocked');
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'new_player_1', password: 'secret123' } });
    check('blocked player login → 403 player_blocked', r.status === 403 && r.json?.error === 'player_blocked', `HTTP ${r.status}`);
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: 'new_player_1', password: 'wrongpass' } });
    check('blocked player with wrong password still 401', r.status === 401);
    await rcall(`/api/admin/players/${newId}/block`, { method: 'POST', token: rAdmin, body: { blocked: false } });

    // Admin / profile responses never leak passwordHash
    r = await rcall('/api/admin/players?limit=100', { token: rAdmin });
    check('GET /api/admin/players omits passwordHash', r.status === 200 && !JSON.stringify(r.json).includes('passwordHash') && r.json.data.players.some((p) => p.id === newId));
    r = await rcall(`/api/admin/players/${newId}`, { token: rAdmin });
    check('GET /api/admin/players/:id omits passwordHash', r.status === 200 && !JSON.stringify(r.json).includes('passwordHash'));
    r = await rcall('/api/admin/players/export.csv', { token: rAdmin, raw: true });
    const regCsv = await r.text();
    check('players CSV export omits passwordHash', r.status === 200 && regCsv.includes('new_player_1') && !regCsv.includes('passwordHash') && !regCsv.includes(storedPlayer.passwordHash));
    r = await rcall('/api/profile', { token: loginToken });
    check('GET /api/profile omits passwordHash', r.status === 200 && !JSON.stringify(r.json).includes('passwordHash'));

    // Existing auth modes keep working
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'demo' } });
    check('demo login still works', r.status === 200 && Boolean(r.json?.token) && r.json?.demo === true);
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'merchant', username: 'wrong', password: 'wrong' } });
    check('merchant login wrong creds still 401', r.status === 401 && r.json?.error === 'invalid_credentials');
    r = await rcall('/api/auth/login', { method: 'POST', body: { mode: 'apikey', merchantCode: 'bad', apiKey: 'bad' } });
    check('apikey login wrong creds still 401', r.status === 401 && r.json?.error === 'invalid_api_key');
    r = await rcall('/api/auth/logout', { method: 'POST', token: loginToken });
    check('logout works for player token', r.status === 200);
    r = await rcall('/api/auth/me', { token: loginToken });
    check('logout invalidates player session', r.status === 401);
  } finally {
    if (rServer) {
      rServer.kill('SIGTERM');
      await new Promise((resolve) => { rServer.once('exit', resolve); setTimeout(resolve, 1500); });
    }
    try { fs.rmSync(regDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }

  console.log(`\n══════════════════════════════════════════\n  PASSED: ${passed}   FAILED: ${failed}\n══════════════════════════════════════════`);
  if (failed) console.log('Failed checks:\n - ' + failures.join('\n - '));
  await stopServer(server);
  process.exit(failed ? 1 : 0);
} catch (err) {
  console.error('\nSmoke test crashed:', err);
  await stopServer(server);
  process.exit(2);
}
