/**
 * Agsoft Games — player lobby + admin panel server.
 * Single zero-dependency Node process (node:http + server/httpkit.js):
 *   REST API under /api, static player SPA at /, admin SPA at /admin.
 */
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { loadEnv, env, envBool, envNum, APP_ROOT } from './env.js';

loadEnv();

import { createApp, listen } from './httpkit.js';
import * as agsoft from '../provider/agsoft.js';
import * as store from './store.js';
import * as bonuses from './bonuses.js';
import { registerAuth, findPlayerByIdentifier, verifyPassword } from './auth.js';
import { covers } from './covers.js';
import { CATEGORIES, PROVIDERS, POPULAR_DEFAULT } from './seed.js';
import { registerWalletCallbacks, callbackUrls } from './wallet-callbacks.js';
import { registerVip } from './vip.js';

const PORT = envNum('PORT', 3000);
const PUBLIC_DIR = path.join(APP_ROOT, 'public');
const { app, handler } = createApp({ publicDir: PUBLIC_DIR });
const DEMO_MODE = envBool('DEMO_MODE', true);
const SYNC_INTERVAL_MS = Math.max(60 * 1000, envNum('AGSOFT_SYNC_INTERVAL_MS', 10 * 60 * 1000));
const SYNC_MAX_GAMES = Math.min(2000, Math.max(50, envNum('AGSOFT_SYNC_MAX_GAMES', 2000)));
const SYNC_PAGE_SIZE = 50;
const ADMIN_PASSWORD = env('ADMIN_PASSWORD', 'admin123');
const ADMIN_PASSWORD_IS_DEFAULT = ADMIN_PASSWORD === 'admin123';
const CURRENCY = 'BDT';
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const nowIso = () => new Date().toISOString();

/* ----------------------------- helpers ----------------------------- */

function parseCookies(req) {
  const out = {};
  const header = req.headers.cookie;
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function getToken(req) {
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) return auth.slice(7).trim();
  return parseCookies(req).ag_session || null;
}

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `ag_session=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${7 * 24 * 3600}`);
}

function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'ag_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a ?? ''), 'utf8');
  const bb = Buffer.from(String(b ?? ''), 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

// Very small in-memory login throttle (per IP).
const loginAttempts = new Map();
function throttled(ip) {
  const now = Date.now();
  const entry = loginAttempts.get(ip);
  if (!entry || now - entry.start > 5 * 60 * 1000) {
    loginAttempts.set(ip, { start: now, count: 1 });
    return false;
  }
  entry.count += 1;
  return entry.count > 20;
}
function clearThrottle(ip) { loginAttempts.delete(ip); }

function auth(req, res, next) {
  const token = getToken(req);
  const session = store.findSession(token);
  if (!session) return res.status(401).json({ ok: false, error: 'unauthorized', message: 'Login required' });
  req.session = session;
  req.sessionToken = token;
  next();
}

function requireAdmin(req, res, next) {
  auth(req, res, () => {
    if (req.session.role !== 'admin') return res.status(403).json({ ok: false, error: 'forbidden', message: 'Admin session required' });
    req.adminRole = req.session.adminRole || 'super';
    next();
  });
}

function requireSuperAdmin(req, res, next) {
  requireAdmin(req, res, () => {
    if (req.adminRole !== 'super') return res.status(403).json({ ok: false, error: 'super_admin_required', message: 'Super admin role required for this action' });
    next();
  });
}

function requirePlayer(req, res, next) {
  auth(req, res, () => {
    if (req.session.role !== 'player') return res.status(403).json({ ok: false, error: 'forbidden', message: 'Player session required' });
    if (store.getState().settings.maintenance) return res.status(503).json({ ok: false, error: 'maintenance', message: 'সাইটে রক্ষণাবেক্ষণ চলছে / Site is under maintenance. Please try again shortly.' });
    const player = store.getState().players.find((p) => p.id === req.session.playerId);
    if (!player) return res.status(401).json({ ok: false, error: 'player_not_found' });
    if (player.status === 'blocked') return res.status(403).json({ ok: false, error: 'player_blocked', message: 'Your account has been blocked. Please contact support.' });
    req.player = player;
    next();
  });
}

function liveProbeState() {
  return agsoft.getLastProbe();
}

function effectiveMode() {
  return DEMO_MODE ? 'demo' : 'live';
}

const PROVIDER_PALETTE = [
  ['#f43f5e', '#7c2d12', '🎯'], ['#f59e0b', '#7c2d12', '🐯'], ['#ec4899', '#4c1d95', '🍬'],
  ['#22d3ee', '#164e63', '🎥'], ['#8b5cf6', '#2e1065', '🎰'], ['#22c55e', '#14532d', '🎮'],
  ['#fb923c', '#431407', '🔥'], ['#3b82f6', '#1e3a8a', '💎'],
];

function slugifyProviderName(name) {
  return String(name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
}

function isLiveCatalog(s) {
  return s.meta?.catalogSource === 'agsoft' || s.games.some((g) => g.source === 'agsoft');
}

/** Provider cards for lobby/provider pages: live Agsoft providers once synced, static demo list otherwise. */
const PREFERRED_PROVIDERS = ['JILI', 'PGSoft', 'FC', 'Pragmatic Play'];
function preferredProviderRank(name) {
  const i = PREFERRED_PROVIDERS.findIndex((x) => x.toLowerCase() === String(name || '').toLowerCase());
  return i < 0 ? PREFERRED_PROVIDERS.length : i;
}
function sortPreferredProviders(names) {
  return names.slice().sort((a, b) => preferredProviderRank(a) - preferredProviderRank(b) || String(a).localeCompare(String(b)));
}

function providerMetaForState(s) {
  if (DEMO_MODE || !isLiveCatalog(s)) return PROVIDERS;
  const names = new Map();
  for (const p of (s.liveProviders || [])) {
    if (p && p.name) names.set(String(p.name).toLowerCase(), p);
  }
  for (const g of s.games) {
    if (g.source === 'agsoft' && g.provider && !names.has(String(g.provider).toLowerCase())) {
      names.set(String(g.provider).toLowerCase(), { name: g.provider, code: g.providerCode || g.provider, icon: '' });
    }
  }
  const list = [...names.values()].sort((a, b) => preferredProviderRank(a.name) - preferredProviderRank(b.name) || String(a.name).localeCompare(String(b.name)));
  if (!list.length) return PROVIDERS;
  return list.map((p, i) => {
    const palette = PROVIDER_PALETTE[i % PROVIDER_PALETTE.length];
    const slug = slugifyProviderName(p.name) || 'provider-' + (i + 1);
    const known = PROVIDERS.find((x) => x.slug === slug || x.name.toLowerCase() === String(p.name).toLowerCase());
    const icon = p.icon && !/^\/\/|https?:\/\//i.test(p.icon) ? p.icon : (known?.icon || palette[2]);
    return {
      slug,
      name: p.name,
      nameBn: p.nameBn || known?.nameBn || p.name,
      tagline: known?.tagline || 'Agsoft live provider',
      taglineBn: known?.taglineBn || 'Agsoft লাইভ প্রোভাইডার',
      icon,
      color: known?.color || palette[0],
      color2: known?.color2 || palette[1],
      source: 'agsoft',
    };
  });
}

function publicBrand() {
  const b = store.getState().brand || store.defaultBrand();
  const banners = (Array.isArray(b.banners) ? b.banners : [])
    .filter((x) => x && x.enabled !== false && x.image)
    .slice()
    .sort((a, c) => (Number(a.order) || 0) - (Number(c.order) || 0))
    .map((x) => ({
      id: x.id, image: x.image, title: x.title || '', href: x.href || '#/lobby',
      cta: x.cta || '', theme: x.theme || 'gold', order: Number(x.order) || 0,
    }));
  return { logo: b.logo || store.DEFAULT_BRAND_LOGO, banners };
}

function publicMeta() {
  const cfg = agsoft.getConfig();
  const s = store.getState();
  const probe = liveProbeState();
  return {
    appName: 'BigWin1CR',
    brand: publicBrand(),
    merchantName: cfg.merchantName,
    currency: s.settings.currency || CURRENCY,
    feeRate: s.settings.feeRate,
    walletMode: s.settings.walletMode,
    node: s.settings.node,
    nodeLabel: agsoft.NODES[s.settings.node]?.label || s.settings.node,
    nodes: Object.values(agsoft.NODES).map((n) => ({ key: n.key, label: n.label, labelBn: n.labelBn })),
    demoMode: DEMO_MODE,
    mode: effectiveMode(),
    maintenance: Boolean(s.settings.maintenance),
    maintenanceMessage: s.settings.maintenanceMessage || '',
    announcements: s.announcements.filter((a) => a.active).map((a) => ({ id: a.id, message: a.message, messageBn: a.messageBn || '', tone: a.tone || 'gold' })),
    minDeposit: s.settings.minDeposit,
    maxWithdraw: s.settings.maxWithdraw,
    categories: CATEGORIES,
    providers: providerMetaForState(s),
    catalogSource: s.meta?.catalogSource || 'demo',
    live: probe ? {
      reachable: probe.reachable, authVerified: probe.authVerified, code: probe.code, msg: probe.msg,
      checkedAt: probe.checkedAt, node: probe.node,
    } : { reachable: null, authVerified: false, code: null, msg: 'Not probed yet', checkedAt: null, node: s.settings.node },
  };
}

function playerStats(playerId) {
  const s = store.getState();
  const bets = s.bets.filter((b) => b.playerId === playerId);
  const totalBet = round2(bets.reduce((a, b) => a + b.betAmount, 0));
  const totalWin = round2(bets.reduce((a, b) => a + b.winAmount, 0));
  const ggr = round2(totalBet - totalWin);
  const txns = s.transactions.filter((t) => t.playerId === playerId);
  const deposits = round2(txns.filter((t) => t.type === 'deposit' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const withdrawals = round2(txns.filter((t) => t.type === 'withdrawal' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const pendingWithdrawals = round2(txns.filter((t) => t.type === 'withdrawal' && t.status === 'pending').reduce((a, t) => a + t.amount, 0));
  return { rounds: bets.length, totalBet, totalWin, ggr, deposits, withdrawals, pendingWithdrawals };
}

function publicPlayer(player) {
  const stats = playerStats(player.id);
  return {
    id: player.id, name: player.name, username: player.username, phone: player.phone, email: player.email,
    balance: round2(player.balance), status: player.status, tier: player.tier, joinedAt: player.joinedAt,
    lastActiveAt: player.lastActiveAt, kyc: player.kyc, avatarHue: player.avatarHue, ...stats,
    referralCode: bonuses.referralCodeFor(player),
  };
}

function adminPlayer(player) {
  const s = store.getState();
  return {
    ...publicPlayer(player),
    txns: s.transactions.filter((t) => t.playerId === player.id).length,
    limits: { ...(player.limits || {}) },
    notes: player.notes || [],
    tags: player.tags || [],
    lastProbe: undefined,
  };
}

function withPlayer(txn) {
  const p = store.getState().players.find((x) => x.id === txn.playerId);
  return { ...txn, playerName: p?.name || 'Unknown', playerUsername: p?.username || txn.playerId };
}

const GAME_ART = {
  'Fortune Tiger': '/img/game-tiger.png',
  'Sweet Bonanza': '/img/game-candy.png',
  'Gates of Olympus': '/img/game-olympus.png',
  'Jackpot Fishing': '/img/game-fish.png',
  'Live Roulette': '/img/game-roulette.png',
  'Aviator': '/img/game-crash.png',
  'Plinko': '/img/game-plinko.png',
  'Dragon Hatch': '/img/game-dragon.png',
  'Teen Patti': '/img/game-cards.png',
};

function publicGameImage(g) {
  const raw = typeof g.image === 'string' ? g.image.trim() : '';
  if (!raw) return null;
  // Demo games keep local /img art; live Agsoft games may use provider-hosted http(s) URLs.
  const isProviderUrl = /^(https?:)?\/\//i.test(raw);
  const isLocal = /^\/img\/[A-Za-z0-9._\/-]+$/.test(raw);
  if (isLocal) return raw;
  if (isProviderUrl && (g.source === 'agsoft' || g.demo === false)) {
    return raw.startsWith('//') ? 'https:' + raw : raw;
  }
  return null;
}

function gamePublic(g) {
  const providerImage = publicGameImage(g);
  // Any game whose code has a bundled Agsoft cover uses that real cover (live and demo catalog).
  const coverCode = g.code ? covers.bestCode(g.code) : null;
  const coverImage = coverCode ? '/img/ag/' + coverCode + '.webp' : null;
  // Admin-edited local artwork wins over the catalog cover; otherwise prefer the bundled cover.
  const adminLocalImage = providerImage && providerImage.startsWith('/img/') && !providerImage.startsWith('/img/ag/') ? providerImage : null;
  return {
    id: g.id, code: g.code, name: g.name, nameBn: g.nameBn, provider: g.provider, category: g.category,
    rtp: g.rtp, volatility: g.volatility, icon: g.icon, gradient: g.gradient, badge: g.badge,
    enabled: g.enabled, sort: g.sort, demo: Boolean(g.demo), source: g.source || (g.demo === false ? 'agsoft' : 'demo'),
    image: adminLocalImage || coverImage || providerImage || (g.source === 'agsoft' ? null : GAME_ART[g.name] || null),
    popular: Boolean(g.popular), minBet: g.minBet ?? 10, maxBet: g.maxBet ?? 5000,
    featuredJili: g.provider === 'JILI' && Boolean(g.popular),
  };
}

/* ------------------------------ Agsoft live catalog sync ------------------------------ */

const LIVE_GRADIENTS = [
  ['#7c5cff', '#1e1b4b'], ['#f43f5e', '#7c2d12'], ['#f59e0b', '#451a03'], ['#22d3ee', '#164e63'],
  ['#ec4899', '#4c1d95'], ['#22c55e', '#14532d'], ['#fb923c', '#431407'], ['#3b82f6', '#1e3a8a'],
];

function gradientForProvider(name) {
  const str = String(name || 'agsoft');
  let h = 0;
  for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) >>> 0;
  return LIVE_GRADIENTS[h % LIVE_GRADIENTS.length];
}

function makeLiveGameId(code, used) {
  let base = 'ag-' + String(code || 'game').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  if (base === 'ag-') base = 'ag-game';
  let id = base;
  let n = 2;
  while (used.has(id)) { id = base + '-' + n; n += 1; }
  used.add(id);
  return id;
}

let syncInFlight = null;

async function syncFromAgsoft(trigger = 'manual') {
  const started = Date.now();
  const at = nowIso();
  const s = store.getState();
  const cfg = agsoft.getConfig();

  const finish = (result) => {
    const prev = s.lastSync || null;
    const info = {
      at: nowIso(),
      trigger,
      ok: Boolean(result.ok),
      games: result.games ?? 0,
      providers: result.providers ?? 0,
      categories: result.categories ?? 0,
      pages: result.pages ?? 0,
      code: result.code ?? null,
      msg: result.msg || '',
      error: result.error || null,
      node: result.node || s.settings.node,
      durationMs: Date.now() - started,
      lastSuccessAt: result.ok ? nowIso() : (prev?.lastSuccessAt || null),
    };
    s.lastSync = info;
    try {
      store.addAudit('system', result.ok ? 'provider_sync' : 'provider_sync_failed', result.ok
        ? `${info.games} games, ${info.providers} providers, ${info.categories} categories from Agsoft (${trigger})`
        : `${info.error || 'sync_failed'}${info.code ? ' code=' + info.code : ''} — existing catalog kept (${trigger})`);
      store.save();
    } catch (err) {
      console.warn('[agsoft] could not persist sync result:', err.message);
    }
    return { ...info, synced: Boolean(result.ok) };
  };

  if (!cfg.credentialsPresent) {
    return finish({ ok: false, error: 'missing_credentials', code: null, msg: 'Agsoft credentials are not configured' });
  }

  // 1) Categories first (Agsoft requires categoryCode on /game/v5/games), then the games of each category.
  let liveCategories = [];
  let lastNode = cfg.node;
  try {
    const catRes = await agsoft.listCategories();
    if (catRes.node) lastNode = catRes.node;
    if (catRes.ok) {
      const parsedCats = agsoft.extractAgsoftList(catRes.data);
      liveCategories = parsedCats.list.map(agsoft.mapAgsoftCategory).filter(Boolean);
    } else if (catRes.code) {
      console.warn(`[agsoft] categories list failed code=${catRes.code}`);
    }
  } catch (err) {
    console.warn('[agsoft] categories list error:', err.message);
  }

  const rawGames = [];
  const seenCodes = new Set();
  let pages = 0;
  const categoryCodes = liveCategories.map((c) => c.code).filter(Boolean);
  const groups = categoryCodes.length ? categoryCodes : [null];

  let stopped = false;
  for (const categoryCode of groups) {
    if (stopped) break;
    const res = await agsoft.listGames({ pageIndex: 1, categoryCode });
    if (res.node) lastNode = res.node;
    if (!res.ok) {
      if (!rawGames.length) {
        return finish({ ok: false, error: res.error || 'agsoft_error', code: res.code || null, msg: res.msg || '', pages, node: lastNode });
      }
      console.warn(`[agsoft] games failed category=${categoryCode} code=${res.code}`);
      continue;
    }
    pages += 1;
    const parsed = agsoft.extractAgsoftList(res.data);
    for (const item of parsed.list) {
      const mapped = agsoft.mapAgsoftGame(item, { categoryCode });
      if (!mapped) continue;
      const key = String(mapped.code || mapped.name).toLowerCase();
      if (seenCodes.has(key)) continue;
      seenCodes.add(key);
      rawGames.push(mapped);
      if (rawGames.length >= SYNC_MAX_GAMES) { stopped = true; break; }
    }
  }

  if (!rawGames.length) {
    return finish({ ok: false, error: 'empty_game_list', code: null, msg: 'Agsoft returned no games — existing catalog kept', pages, node: lastNode });
  }

  // 2) Providers (best effort; failures keep the games-derived provider list).
  let liveProviders = [];
  try {
    const provRes = await agsoft.listProviders();
    if (provRes.ok) {
      const parsed = agsoft.extractAgsoftList(provRes.data);
      liveProviders = parsed.list.map(agsoft.mapAgsoftProvider).filter(Boolean);
    } else if (provRes.code) {
      console.warn(`[agsoft] providers list failed code=${provRes.code} — deriving providers from games`);
    }
  } catch (err) {
    console.warn('[agsoft] providers list error:', err.message);
  }
  const providerNames = new Set(liveProviders.map((p) => String(p.name).toLowerCase()));
  for (const g of rawGames) {
    const key = String(g.provider || '').toLowerCase();
    if (!key || providerNames.has(key)) continue;
    providerNames.add(key);
    liveProviders.push({
      name: g.provider, code: g.providerCode || g.provider, nameBn: '', image: '', icon: '',
      online: true, sort: null, derived: true,
    });
  }
  // Keep provider ordering stable/deterministic when the API supplies sort.
  liveProviders.sort((a, b) => {
    const sa = Number.isFinite(a.sort) ? a.sort : Number.MAX_SAFE_INTEGER;
    const sb = Number.isFinite(b.sort) ? b.sort : Number.MAX_SAFE_INTEGER;
    return sa - sb || String(a.name).localeCompare(String(b.name));
  });

  // 3) Replace the catalog with live games, preserving admin flags for previously synced games (by code).
  const prevLive = new Map();
  for (const g of s.games) {
    if (g.source === 'agsoft' && g.code) prevLive.set(String(g.code).toLowerCase(), g);
  }
  const usedIds = new Set();
  for (const prev of prevLive.values()) if (prev.id) usedIds.add(prev.id);

  const nextGames = rawGames.map((g, i) => {
    const prev = prevLive.get(String(g.code).toLowerCase());
    const id = prev?.id || makeLiveGameId(g.code || g.name, usedIds);
    if (prev?.id) usedIds.add(prev.id);
    const provider = g.provider || prev?.provider || 'Agsoft';
    const providerImage = g.image || (prev?.image && /^(\/img\/|https?:\/\/|\/\/)/i.test(prev.image) ? prev.image : null);
    return {
      id,
      code: g.code,
      name: g.name,
      nameBn: g.nameBn || prev?.nameBn || g.name,
      provider,
      providerCode: g.providerCode || prev?.providerCode || '',
      category: g.category || prev?.category || 'slots',
      rtp: g.rtp ?? prev?.rtp ?? 96,
      volatility: prev?.volatility || 'medium',
      icon: g.icon || prev?.icon || '🎮',
      gradient: prev?.gradient || gradientForProvider(provider),
      badge: prev?.badge || '',
      enabled: g.online === false ? false : (typeof prev?.enabled === 'boolean' ? prev.enabled : true),
      popular: typeof prev?.popular === 'boolean' ? prev.popular : false,
      sort: Number.isFinite(g.sort) ? g.sort : (typeof prev?.sort === 'number' ? prev.sort : (i + 1) * 10),
      minBet: g.minBet ?? prev?.minBet ?? 10,
      maxBet: g.maxBet ?? prev?.maxBet ?? 5000,
      image: providerImage,
      source: 'agsoft',
      demo: false,
      syncedAt: at,
    };
  });

  s.games = nextGames;
  s.liveProviders = liveProviders;
  s.liveCategories = liveCategories;
  s.meta.catalogSource = 'agsoft';
  s.meta.catalogSyncedAt = at;
  s.meta.migrated = true;
  return finish({
    ok: true, games: nextGames.length, providers: liveProviders.length, categories: liveCategories.length,
    pages, node: lastNode, msg: 'Agsoft catalog synced',
  });
}

/** Run a sync guarded against concurrency and exceptions; never throws, never wipes on failure. */
function runProviderSync(trigger = 'manual') {
  if (syncInFlight) return syncInFlight;
  syncInFlight = syncFromAgsoft(trigger)
    .catch((err) => {
      const s = store.getState();
      const info = {
        at: nowIso(), trigger, ok: false, games: 0, providers: 0, categories: 0, pages: 0,
        code: null, msg: err?.message || String(err), error: 'sync_exception', node: s.settings.node,
        durationMs: 0, lastSuccessAt: s.lastSync?.lastSuccessAt || null,
      };
      s.lastSync = info;
      try { store.addAudit('system', 'provider_sync_failed', `sync_exception: ${info.msg} (${trigger}) — existing catalog kept`); store.save(); } catch { /* ignore */ }
      return { ...info, synced: false };
    })
    .finally(() => { syncInFlight = null; });
  return syncInFlight;
}

function dayKey(isoStr) {
  // Group by Asia/Dhaka calendar day (UTC+6).
  const d = new Date(new Date(isoStr).getTime() + 6 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

function rangeFromQuery(q) {
  const days = Math.min(Math.max(parseInt(q.days, 10) || 14, 1), 90);
  const to = q.to ? new Date(q.to + 'T23:59:59.999Z') : new Date();
  const from = q.from ? new Date(q.from + 'T00:00:00.000Z') : new Date(to.getTime() - (days - 1) * 86400000);
  return { from, to, days };
}

function inRange(isoStr, from, to) {
  const t = new Date(isoStr).getTime();
  return t >= from.getTime() && t <= to.getTime();
}

function resolveRange(q = {}) {
  const now = new Date();
  if (q.from || q.to) {
    const from = q.from ? new Date(q.from + 'T00:00:00.000Z') : new Date((q.to ? new Date(q.to + 'T00:00:00.000Z').getTime() : now.getTime()) - 13 * 86400000);
    const to = q.to ? new Date(q.to + 'T23:59:59.999Z') : new Date(now.getTime());
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to < from) return resolveRange({ days: 14 });
    const days = Math.min(90, Math.max(1, Math.round((new Date(to.toISOString().slice(0, 10)) - new Date(from.toISOString().slice(0, 10))) / 86400000) + 1));
    return { from, to, days };
  }
  const days = Math.min(Math.max(parseInt(q.days, 10) || 14, 1), 90);
  const to = new Date();
  const from = new Date(to.getTime() - (days - 1) * 86400000);
  return { from, to, days };
}

function computeDashboard(q = {}) {
  const s = store.getState();
  const { from, to, days } = typeof q === 'number' ? resolveRange({ days: String(q) }) : resolveRange(q);
  const feeRate = Number(s.settings.feeRate) || 0;
  const usdRate = Number(s.settings.usdRate) || 125.4564;

  // Dhaka calendar date labels for the range.
  const startKey = new Date(from.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const endKey = new Date(to.getTime() + 6 * 3600 * 1000).toISOString().slice(0, 10);
  const labels = [];
  for (let i = 0; i < days; i++) labels.push(new Date(new Date(startKey + 'T00:00:00.000Z').getTime() + i * 86400000).toISOString().slice(0, 10));
  if (!labels.includes(endKey)) labels[labels.length - 1] = endKey;
  const series = labels.map((date) => ({ date, deposits: 0, withdrawals: 0, bonus: 0, bets: 0, wins: 0, ggr: 0, ggrUsd: 0, fee: 0, agsoftFee: 0, feeUsd: 0, ngr: 0, netProfit: 0, netProfitUsd: 0, netCashFlow: 0, rounds: 0, newPlayers: 0, activePlayers: 0 }));
  const byDate = new Map(series.map((x) => [x.date, x]));
  const activeByDate = new Map(series.map((x) => [x.date, new Set()]));

  for (const t of s.transactions) {
    if (!inRange(t.createdAt, from, to)) continue;
    if (t.status !== 'completed') continue;
    const row = byDate.get(dayKey(t.createdAt));
    if (!row) continue;
    if (t.type === 'deposit') row.deposits = round2(row.deposits + t.amount);
    if (t.type === 'withdrawal') row.withdrawals = round2(row.withdrawals + t.amount);
    if (t.type === 'bonus') row.bonus = round2(row.bonus + t.amount);
  }
  for (const b of s.bets) {
    if (!inRange(b.createdAt, from, to)) continue;
    const row = byDate.get(dayKey(b.createdAt));
    if (!row) continue;
    row.bets = round2(row.bets + b.betAmount);
    row.wins = round2(row.wins + b.winAmount);
    row.rounds += 1;
    activeByDate.get(row.date)?.add(b.playerId);
  }
  for (const row of series) {
    row.ggr = round2(row.bets - row.wins);
    row.fee = round2(Math.max(0, row.ggr) * feeRate / 100);
    row.agsoftFee = row.fee;
    row.ngr = round2(row.ggr - row.fee - row.bonus);
    row.netProfit = row.ngr;
    row.ggrUsd = round2(row.ggr / usdRate);
    row.feeUsd = round2(row.fee / usdRate);
    row.netProfitUsd = round2(row.netProfit / usdRate);
    row.netCashFlow = round2(row.deposits - row.withdrawals);
    row.activePlayers = activeByDate.get(row.date)?.size || 0;
  }
  for (const p of s.players) {
    const row = byDate.get(dayKey(p.joinedAt));
    if (row) row.newPlayers += 1;
  }

  const txns = s.transactions.filter((t) => inRange(t.createdAt, from, to));
  const bets = s.bets.filter((b) => inRange(b.createdAt, from, to));
  const totalBet = round2(bets.reduce((a, b) => a + b.betAmount, 0));
  const totalWin = round2(bets.reduce((a, b) => a + b.winAmount, 0));
  const ggr = round2(totalBet - totalWin);
  const bonus = round2(txns.filter((t) => t.type === 'bonus' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const deposits = round2(txns.filter((t) => t.type === 'deposit' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const withdrawals = round2(txns.filter((t) => t.type === 'withdrawal' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const fee = round2(series.reduce((a, r) => a + r.fee, 0));

  const totals = {
    players: s.players.length,
    activePlayers: new Set(bets.map((b) => b.playerId)).size,
    activeAccounts: s.players.filter((p) => p.status === 'active').length,
    blockedPlayers: s.players.filter((p) => p.status === 'blocked').length,
    newPlayers: series.reduce((a, r) => a + r.newPlayers, 0),
    deposits,
    withdrawals,
    netCashFlow: round2(deposits - withdrawals),
    bonus,
    totalBet,
    totalWin,
    ggr,
    ngr: round2(ggr - fee - bonus),
    fee,
    agsoftFee: fee,
    netProfit: round2(ggr - fee - bonus),
    ggrUsd: round2(ggr / usdRate),
    feeUsd: round2(fee / usdRate),
    netProfitUsd: round2((ggr - fee - bonus) / usdRate),
    rounds: bets.length,
    avgBet: bets.length ? round2(totalBet / bets.length) : 0,
    playerWinRate: totalBet > 0 ? round2((totalWin / totalBet) * 100) : 0,
    rtp: totalBet > 0 ? round2((totalWin / totalBet) * 100) : 0,
    pendingWithdrawalsCount: s.transactions.filter((t) => t.type === 'withdrawal' && t.status === 'pending').length,
    pendingWithdrawalsAmount: round2(s.transactions.filter((t) => t.type === 'withdrawal' && t.status === 'pending').reduce((a, t) => a + t.amount, 0)),
    pendingDepositsCount: s.transactions.filter((t) => t.type === 'deposit' && t.status === 'pending').length,
    pendingDepositsAmount: round2(s.transactions.filter((t) => t.type === 'deposit' && t.status === 'pending').reduce((a, t) => a + t.amount, 0)),
    walletLiability: round2(s.players.reduce((a, p) => a + p.balance, 0)),
    netRevenue: round2(ggr - fee - bonus),
  };

  // Category, provider and game breakdowns within the window
  const catMap = new Map();
  const providerMap = new Map();
  const gameMap = new Map();
  const playerMap = new Map();
  for (const b of bets) {
    const c = catMap.get(b.category) || { category: b.category, bets: 0, wins: 0, ggr: 0, rounds: 0 };
    c.bets = round2(c.bets + b.betAmount); c.wins = round2(c.wins + b.winAmount); c.ggr = round2(c.bets - c.wins); c.rounds += 1;
    catMap.set(b.category, c);
    const pr = providerMap.get(b.provider) || { provider: b.provider, bets: 0, wins: 0, ggr: 0, fee: 0, rounds: 0, players: new Set() };
    pr.bets = round2(pr.bets + b.betAmount); pr.wins = round2(pr.wins + b.winAmount); pr.ggr = round2(pr.bets - pr.wins); pr.rounds += 1; pr.players.add(b.playerId);
    providerMap.set(b.provider, pr);
    const g = gameMap.get(b.gameId) || { gameId: b.gameId, name: b.gameName, provider: b.provider, category: b.category, bets: 0, wins: 0, ggr: 0, rounds: 0, players: new Set() };
    g.bets = round2(g.bets + b.betAmount); g.wins = round2(g.wins + b.winAmount); g.ggr = round2(g.bets - g.wins); g.rounds += 1; g.players.add(b.playerId);
    gameMap.set(b.gameId, g);
    const pl = playerMap.get(b.playerId) || { playerId: b.playerId, bets: 0, wins: 0, ggr: 0, rounds: 0 };
    pl.bets = round2(pl.bets + b.betAmount); pl.wins = round2(pl.wins + b.winAmount); pl.ggr = round2(pl.bets - pl.wins); pl.rounds += 1;
    playerMap.set(b.playerId, pl);
  }
  const categoryShare = [...catMap.values()].sort((a, b) => b.bets - a.bets);
  const topGames = [...gameMap.values()].map((g) => ({ ...g, players: g.players.size })).sort((a, b) => b.bets - a.bets).slice(0, 8);
  const topGamesByGgr = [...gameMap.values()].map((g) => ({ ...g, players: g.players.size })).sort((a, b) => b.ggr - a.ggr).slice(0, 8);
  const providers = [...providerMap.values()].map((p) => ({ ...p, players: p.players.size, fee: round2(Math.max(0, p.ggr) * feeRate / 100) })).sort((a, b) => b.bets - a.bets);
  const playerRows = [...playerMap.values()].map((r) => {
    const p = s.players.find((x) => x.id === r.playerId);
    return { ...r, name: p?.name || 'Unknown', username: p?.username || r.playerId };
  });
  const topPlayersByLoss = [...playerRows].filter((r) => r.ggr > 0).sort((a, b) => b.ggr - a.ggr).slice(0, 8);
  const topPlayersByWin = [...playerRows].filter((r) => r.ggr < 0).sort((a, b) => a.ggr - b.ggr).slice(0, 8);

  // Hourly distribution (Dhaka time) across the window
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, bets: 0, wins: 0, ggr: 0, rounds: 0, deposits: 0, withdrawals: 0 }));
  for (const b of bets) {
    const h = new Date(new Date(b.createdAt).getTime() + 6 * 3600 * 1000).getUTCHours();
    const row = hourly[h];
    row.bets = round2(row.bets + b.betAmount); row.wins = round2(row.wins + b.winAmount); row.ggr = round2(row.bets - row.wins); row.rounds += 1;
  }
  for (const t of txns) {
    if (t.status !== 'completed') continue;
    const h = new Date(new Date(t.createdAt).getTime() + 6 * 3600 * 1000).getUTCHours();
    if (t.type === 'deposit') hourly[h].deposits = round2(hourly[h].deposits + t.amount);
    if (t.type === 'withdrawal') hourly[h].withdrawals = round2(hourly[h].withdrawals + t.amount);
  }

  return {
    range: { from: from.toISOString(), to: to.toISOString(), days },
    totals, series, categoryShare, topGames, topGamesByGgr, providers,
    topPlayersByLoss, topPlayersByWin, hourly, feeRate, usdRate, generatedAt: nowIso(),
  };
}

/* ------------------------------ Agsoft cover images ------------------------------ */

const COVER_CODE_RE = /^[A-Za-z0-9_-]{1,64}$/;

function parseCoverCode(raw) {
  let code = String(raw || '');
  if (code.toLowerCase().endsWith('.webp')) code = code.slice(0, -5);
  return COVER_CODE_RE.test(code) ? code : null;
}

function sendWebp(req, res, buf) {
  res.setHeader('Content-Type', 'image/webp');
  res.setHeader('Cache-Control', 'public, max-age=604800');
  res.setHeader('Content-Length', String(buf.length));
  res.status(200);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

function serveCover(req, res, rawCode, kind) {
  const code = parseCoverCode(rawCode);
  const buf = code ? (kind === 'provider' ? covers.provider(code) : covers.get(code)) : null;
  if (!buf) return res.status(404).json({ ok: false, error: kind === 'provider' ? 'provider_logo_not_found' : 'cover_not_found' });
  return sendWebp(req, res, buf);
}

// Public image routes — registered before auth (the lobby loads covers without a session cookie).
app.get('/img/ag/provider/:code.webp', (req, res) => serveCover(req, res, req.params.code, 'provider'));
app.get('/img/ag/provider/:code', (req, res) => serveCover(req, res, req.params.code, 'provider'));
app.get('/img/ag/:code.webp', (req, res) => serveCover(req, res, req.params.code, 'cover'));
app.get('/img/ag/:code', (req, res) => serveCover(req, res, req.params.code, 'cover'));

/* ------------------------------ brand uploads (data/uploads, persisted volume) ------------------------------ */

function sniffImageMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return null;
}

function serveBrandUpload(req, res, rawName) {
  const name = String(rawName || '');
  if (!/^[A-Za-z0-9._-]+$/.test(name) || name.includes('..')) return res.status(404).json({ ok: false, error: 'file_not_found' });
  const ext = path.extname(name).toLowerCase();
  if (!['.png', '.jpg', '.jpeg', '.webp'].includes(ext)) return res.status(404).json({ ok: false, error: 'file_not_found' });
  const dir = path.resolve(store.uploadsDir());
  const abs = path.resolve(dir, name);
  if (!abs.startsWith(dir + path.sep)) return res.status(404).json({ ok: false, error: 'file_not_found' });
  let buf;
  try { buf = fs.readFileSync(abs); } catch { return res.status(404).json({ ok: false, error: 'file_not_found' }); }
  const mime = sniffImageMime(buf) || (ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg');
  res.setHeader('Content-Type', mime);
  res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
  res.setHeader('Content-Length', String(buf.length));
  res.status(200);
  res.end(req.method === 'HEAD' ? undefined : buf);
}

app.get('/uploads/:file', (req, res) => serveBrandUpload(req, res, req.params.file));
app.get('/img/brand/:file', (req, res) => serveBrandUpload(req, res, req.params.file));

/* ------------------------------ meta/health ------------------------------ */

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    status: 'up',
    mode: effectiveMode(),
    demoMode: DEMO_MODE,
    node: store.getState().settings.node,
    liveAuthVerified: Boolean(liveProbeState()?.authVerified),
    store: fs.existsSync(store.storeFilePath()) ? 'ok' : 'missing',
    uptimeSec: Math.round(process.uptime()),
    time: nowIso(),
  });
});

app.get('/api/meta', (req, res) => res.json({ ok: true, data: publicMeta() }));
app.get('/api/brand', (req, res) => res.json({ ok: true, data: publicBrand() }));

/* ---------------------- Agsoft single-wallet callbacks ---------------------- */
// Server-to-server endpoints called by Agsoft (no session auth). Registered before static/SPA fallback.
registerWalletCallbacks(app);

/* ---------------------- VIP levels, tasks & admin management ---------------------- */
registerVip(app, { requirePlayer, requireAdmin, store, addAudit: store.addAudit, nowIso, DEMO_MODE });

/* ------------------------------- auth ------------------------------- */

// Attach a referral code supplied at login (e.g. /?ref=BWP001) if the player has no referrer yet.
function attachLoginReferral(s, player, ref) {
  const code = String(ref || '').trim();
  if (!code) return null;
  const r = bonuses.linkReferral(s, player, code);
  if (r.error) return null;
  store.addAudit('system', 'referral_link', `${player.id} referred by ${r.referrer.id} (${r.link.code})`);
  return { code: r.link.code, referrerId: r.referrer.id, referrerName: r.referrer.name, status: r.link.status };
}

registerAuth(app, { store, bonuses, publicPlayer, setSessionCookie, throttled, clearThrottle, nowIso });

app.post('/api/auth/login', (req, res) => {
  const ip = req.ip || 'local';
  if (throttled(ip)) return res.status(429).json({ ok: false, error: 'too_many_attempts', message: 'Too many login attempts. Try again in a few minutes.' });
  const { mode = 'merchant', username = '', usernameOrPhone = '', password = '', merchantCode = '', apiKey = '', playerId = '' } = req.body || {};
  const s = store.getState();
  const cfg = agsoft.getConfig();

  // Player login: username (case-insensitive) or BD phone + password (scrypt hash).
  if (mode === 'player') {
    const identifier = String(usernameOrPhone || username || '').trim();
    const pass = String(password ?? '');
    const player = findPlayerByIdentifier(s, identifier);
    if (!player || !player.passwordHash || !verifyPassword(pass, player.passwordHash)) {
      return res.status(401).json({ ok: false, error: 'invalid_credentials', message: 'ইউজারনেম/মোবাইল বা পাসওয়ার্ড ভুল / Invalid username or password' });
    }
    if (player.status === 'blocked') {
      return res.status(403).json({ ok: false, error: 'player_blocked', message: 'আপনার অ্যাকাউন্ট ব্লক করা হয়েছে / Your account has been blocked. Please contact support.' });
    }
    clearThrottle(ip);
    player.lastActiveAt = nowIso();
    const referral = attachLoginReferral(s, player, req.body?.ref);
    const token = store.createSession({ role: 'player', playerId: player.id, label: 'player' });
    setSessionCookie(res, token);
    store.addAudit('player:' + player.username, 'player_login', player.id);
    store.save();
    return res.json({ ok: true, token, role: 'player', user: publicPlayer(player), demo: false, referral });
  }

  if (mode === 'demo') {
    const target = s.players.find((p) => p.id === playerId) || s.players.find((p) => p.status === 'active');
    if (!target) return res.status(400).json({ ok: false, error: 'no_demo_player' });
    if (target.status === 'blocked') return res.status(403).json({ ok: false, error: 'player_blocked', message: 'Demo player is blocked' });
    clearThrottle(ip);
    const referral = attachLoginReferral(s, target, req.body?.ref);
    const token = store.createSession({ role: 'player', playerId: target.id, label: 'demo' });
    setSessionCookie(res, token);
    return res.json({ ok: true, token, role: 'player', user: publicPlayer(target), demo: true, referral });
  }

  if (mode === 'apikey') {
    const ok = safeEqual(merchantCode.trim(), cfg.merchantCode) && safeEqual(apiKey.trim(), cfg.secretKey);
    if (!ok) return res.status(401).json({ ok: false, error: 'invalid_api_key', message: 'Invalid merchant code or API key' });
    clearThrottle(ip);
    const target = s.players.find((p) => p.id === (playerId || 'p001'));
    const referral = attachLoginReferral(s, target, req.body?.ref);
    const token = store.createSession({ role: 'player', playerId: target.id, label: 'apikey' });
    setSessionCookie(res, token);
    return res.json({ ok: true, token, role: 'player', user: publicPlayer(target), demo: false, referral });
  }

  // Default: merchant username + password (verified against env, never logged)
  const ok = safeEqual(username.trim(), cfg.username) && safeEqual(password, cfg.password);
  if (!ok) return res.status(401).json({ ok: false, error: 'invalid_credentials', message: 'Invalid username or password' });
  clearThrottle(ip);
  const target = s.players.find((p) => p.id === (playerId || 'p001'));
  const referral = attachLoginReferral(s, target, req.body?.ref);
  const token = store.createSession({ role: 'player', playerId: target.id, label: 'merchant' });
  setSessionCookie(res, token);
  return res.json({ ok: true, token, role: 'player', user: publicPlayer(target), demo: false, referral });
});

app.post('/api/auth/logout', (req, res) => {
  store.destroySession(getToken(req));
  clearSessionCookie(res);
  res.json({ ok: true });
});

app.get('/api/auth/me', auth, (req, res) => {
  const s = store.getState();
  if (req.session.role === 'admin') {
    const adminRole = req.session.adminRole || 'super';
    return res.json({ ok: true, role: 'admin', adminRole, user: { name: adminRole === 'super' ? 'Super Admin' : 'Operator', role: adminRole } });
  }
  const player = s.players.find((p) => p.id === req.session.playerId);
  if (!player) return res.status(401).json({ ok: false, error: 'player_not_found' });
  if (player.status === 'blocked') return res.status(403).json({ ok: false, error: 'player_blocked', message: 'Your account has been blocked. Please contact support.' });
  res.json({ ok: true, role: 'player', user: publicPlayer(player) });
});

/* ------------------------------ player API ------------------------------ */

app.get('/api/games', requirePlayer, (req, res) => {
  const s = store.getState();
  const { category = 'all', search = '', provider = 'all', sort = 'sort', popular = '' } = req.query;
  let games = s.games.filter((g) => g.enabled);
  if (category && category !== 'all') games = games.filter((g) => g.category === category);
  if (provider && provider !== 'all') {
    const want = String(provider).trim().toLowerCase();
    const prov = want === 'pragmatic' ? 'pragmatic play' : want;
    games = games.filter((g) => g.provider.toLowerCase() === prov);
  }
  if (['1', 'true', 'yes'].includes(String(popular).toLowerCase())) games = games.filter((g) => g.popular);
  const q = String(search).trim().toLowerCase();
  if (q) games = games.filter((g) => `${g.name} ${g.nameBn} ${g.provider} ${g.category} ${g.code}`.toLowerCase().includes(q));
  // Popular games always float to the top of the default ordering; Super Ace is pinned first.
  const pinFirst = (a, b) => (a.name === 'Super Ace' ? -1 : 0) - (b.name === 'Super Ace' ? -1 : 0);
  const popularFirst = (a, b) => Number(Boolean(b.popular)) - Number(Boolean(a.popular)) || pinFirst(a, b) || a.sort - b.sort;
  if (sort === 'name') games.sort((a, b) => a.name.localeCompare(b.name));
  else if (sort === 'rtp') games.sort((a, b) => b.rtp - a.rtp);
  else if (sort === 'new') games.sort((a, b) => (b.badge === 'NEW') - (a.badge === 'NEW') || popularFirst(a, b));
  else games.sort(popularFirst);
  const providers = sortPreferredProviders([...new Set(s.games.filter((g) => g.enabled).map((g) => g.provider))]);
  const counts = { all: s.games.filter((g) => g.enabled).length };
  for (const c of CATEGORIES) if (c.id !== 'all') counts[c.id] = s.games.filter((g) => g.enabled && g.category === c.id).length;
  const providerCounts = {};
  for (const g of s.games) if (g.enabled) providerCounts[g.provider] = (providerCounts[g.provider] || 0) + 1;
  const popularCount = s.games.filter((g) => g.enabled && g.popular).length;
  res.json({ ok: true, data: { games: games.map(gamePublic), total: games.length, providers, providerCounts, popularCount, providerMeta: providerMetaForState(s), counts, categories: CATEGORIES } });
});

app.get('/api/games/:id', requirePlayer, (req, res) => {
  const g = store.getState().games.find((x) => x.id === req.params.id);
  if (!g || !g.enabled) return res.status(404).json({ ok: false, error: 'game_not_found' });
  res.json({ ok: true, data: gamePublic(g) });
});

app.post('/api/games/:id/launch', requirePlayer, async (req, res) => {
  const s = store.getState();
  const g = s.games.find((x) => x.id === req.params.id);
  if (!g) return res.status(404).json({ ok: false, error: 'game_not_found' });
  if (!g.enabled) return res.status(403).json({ ok: false, error: 'game_disabled', message: 'This game is currently disabled' });

  if (!DEMO_MODE) {
    // Live launch only — never fabricate a game URL.
    const result = await agsoft.launchGame({
      gameCode: g.code,
      playerId: req.player.id,
      currencyCode: s.settings.currency || CURRENCY,
      language: 'en',
      terminalType: 'PC',
      returnUrl: `${req.protocol}://${req.get('host')}/#/lobby`,
      ipAddress: req.ip || '127.0.0.1',
      nickName: req.player.name,
    });
    if (!result.ok) {
      return res.status(502).json({
        ok: false, error: 'agsoft_launch_failed', code: result.code, providerMessage: result.msg,
        message: 'Live Agsoft launch failed. No game URL was returned.',
      });
    }
    return res.json({ ok: true, data: { demo: false, launchUrl: result.data?.gameUrl || null, expireTime: result.data?.expireTime || null, session: result.data } });
  }

  // Demo launch: a clearly-labelled local demo session, no external game URL.
  const session = {
    demo: true,
    sessionId: 'DEMO-' + crypto.randomBytes(6).toString('hex'),
    gameId: g.id,
    playerId: req.player.id,
    startedAt: nowIso(),
    note: 'Demo session — this is not a real Agsoft game session.',
  };
  res.json({ ok: true, data: { demo: true, launchUrl: null, expireTime: null, session } });
});

app.post('/api/demo/spin', requirePlayer, (req, res) => {
  if (!DEMO_MODE) return res.status(403).json({ ok: false, error: 'demo_disabled', message: 'Demo play is disabled while DEMO_MODE=false' });
  const s = store.getState();
  const { gameId, betAmount } = req.body || {};
  const g = s.games.find((x) => x.id === gameId);
  if (!g) return res.status(404).json({ ok: false, error: 'game_not_found' });
  if (!g.enabled) return res.status(403).json({ ok: false, error: 'game_disabled' });
  const bet = round2(Number(betAmount));
  const minBet = Number(g.minBet ?? 10);
  const maxBet = Number(g.maxBet ?? 5000);
  if (!Number.isFinite(bet) || bet < minBet || bet > maxBet) return res.status(400).json({ ok: false, error: 'invalid_bet', message: `Bet must be between ${minBet} and ${maxBet} BDT` });
  if (req.player.balance < bet) return res.status(400).json({ ok: false, error: 'insufficient_balance', message: 'Insufficient demo balance' });

  req.player.balance = round2(req.player.balance - bet);
  // Outcome weighted so the demo RTP roughly follows the game's advertised RTP.
  const targetRtp = Math.min(0.99, Math.max(0.9, g.rtp / 100));
  const roll = Math.random();
  let multiplier = 0;
  const loseProb = 1 - targetRtp * 0.5; // ~half of RTP returned as frequent small wins
  if (roll > loseProb) {
    const r = (roll - loseProb) / (1 - loseProb);
    if (r < 0.72) multiplier = round2(1.2 + Math.random() * 0.9);
    else if (r < 0.93) multiplier = round2(2.5 + Math.random() * 5.5);
    else if (r < 0.99) multiplier = round2(9 + Math.random() * 16);
    else multiplier = round2(25 + Math.random() * 60);
  }
  const win = round2(bet * multiplier);
  req.player.balance = round2(req.player.balance + win);
  const at = nowIso();
  const betRow = {
    id: store.nextId('BT'), roundId: store.nextId('RD'), playerId: req.player.id, gameId: g.id,
    gameName: g.name, provider: g.provider, category: g.category, betAmount: bet, winAmount: win,
    multiplier, createdAt: at, demo: true,
  };
  s.bets.unshift(betRow);
  s.transactions.unshift(
    { id: store.nextId('TX'), playerId: req.player.id, type: 'bet', amount: bet, status: 'completed', method: g.name, ref: betRow.roundId, note: 'Demo bet', createdAt: at, processedAt: at, processedBy: 'demo', demo: true },
    { id: store.nextId('TX'), playerId: req.player.id, type: 'win', amount: win, status: 'completed', method: g.name, ref: betRow.roundId, note: 'Demo win', createdAt: at, processedAt: at, processedBy: 'demo', demo: true },
  );
  if (win > 0) s.transactions.splice(1, 1); // keep only meaningful win rows above 0
  store.save();
  res.json({ ok: true, data: { demo: true, round: betRow, balance: round2(req.player.balance) } });
});

app.get('/api/player/overview', requirePlayer, (req, res) => {
  const s = store.getState();
  const p = req.player;
  const txns = s.transactions.filter((t) => t.playerId === p.id).slice(0, 8);
  const bets = s.bets.filter((b) => b.playerId === p.id).slice(0, 8);
  res.json({
    ok: true,
    data: {
      player: publicPlayer(p),
      stats: playerStats(p.id),
      recentTransactions: txns,
      recentBets: bets,
      activePromotions: s.promotions.filter((x) => x.active).length,
      claimedPromotions: s.promoClaims.filter((c) => c.playerId === p.id).length,
      mode: effectiveMode(),
    },
  });
});

app.get('/api/wallet', requirePlayer, (req, res) => {
  const s = store.getState();
  const { type = 'all', limit = 100 } = req.query;
  let txns = s.transactions.filter((t) => t.playerId === req.player.id);
  if (type !== 'all') txns = txns.filter((t) => t.type === type);
  txns = txns.slice(0, Math.min(Number(limit) || 100, 300));
  res.json({
    ok: true,
    data: {
      balance: round2(req.player.balance),
      currency: s.settings.currency || CURRENCY,
      minDeposit: s.settings.minDeposit,
      minWithdraw: s.settings.minWithdraw ?? 200,
      maxWithdraw: s.settings.maxWithdraw,
      todayWithdrawals: s.transactions.filter((t) => t.playerId === req.player.id && t.type === 'withdrawal' && dayKey(t.createdAt) === dayKey(nowIso())).length,
      stats: playerStats(req.player.id),
      transactions: txns,
      demo: DEMO_MODE,
    },
  });
});

app.post('/api/wallet/deposit', requirePlayer, (req, res) => {
  const s = store.getState();
  const amount = round2(Number(req.body?.amount));
  const method = String(req.body?.method || 'bKash').slice(0, 30);
  const lim = req.player.limits || {};
  const minDep = Number(lim.minDeposit ?? s.settings.minDeposit);
  const maxDep = Number(lim.maxDeposit ?? 500000);
  if (!Number.isFinite(amount) || amount < minDep) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Minimum deposit is ${minDep} BDT` });
  if (amount > maxDep) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Maximum single deposit is ${maxDep} BDT` });
  if (!DEMO_MODE) return res.status(503).json({ ok: false, error: 'live_deposit_unavailable', message: 'Live deposits require a connected payment gateway. No live payment was created.' });
  const at = nowIso();
  const txn = { id: store.nextId('TX'), playerId: req.player.id, type: 'deposit', amount, status: 'completed', method, ref: 'DEP-' + crypto.randomBytes(3).toString('hex').toUpperCase(), note: 'Demo deposit (instant)', createdAt: at, processedAt: at, processedBy: 'demo', demo: true };
  s.transactions.unshift(txn);
  req.player.balance = round2(req.player.balance + amount);
  store.save();
  res.json({ ok: true, data: { transaction: txn, balance: req.player.balance, demo: true } });
});

app.post('/api/wallet/withdraw', requirePlayer, (req, res) => {
  const s = store.getState();
  const amount = round2(Number(req.body?.amount));
  const method = String(req.body?.method || 'bKash').slice(0, 30);
  const lim = req.player.limits || {};
  const minWd = Number(lim.minWithdraw ?? s.settings.minWithdraw ?? 200);
  const maxWd = Number(lim.maxWithdraw ?? s.settings.maxWithdraw);
  if (!Number.isFinite(amount) || amount < minWd) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Minimum withdrawal is ${minWd} BDT` });
  if (amount > maxWd) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Maximum withdrawal is ${maxWd} BDT` });
  if (req.player.balance < amount) return res.status(400).json({ ok: false, error: 'insufficient_balance', message: 'Insufficient balance' });
  const dailyLimit = Number(lim.dailyWithdrawLimit ?? 100000);
  const todayKey = dayKey(nowIso());
  const usedToday = round2(s.transactions
    .filter((t) => t.playerId === req.player.id && t.type === 'withdrawal' && t.status !== 'rejected' && dayKey(t.createdAt) === todayKey)
    .reduce((a, t) => a + t.amount, 0));
  if (usedToday + amount > dailyLimit) return res.status(400).json({ ok: false, error: 'daily_limit_exceeded', message: `Daily withdrawal limit is ${dailyLimit} BDT (used ${usedToday} BDT today)` });
  // Hold the funds immediately; admin approval completes the payout, rejection refunds.
  req.player.balance = round2(req.player.balance - amount);
  const txn = { id: store.nextId('TX'), playerId: req.player.id, type: 'withdrawal', amount, status: 'pending', method, ref: 'WDR-' + crypto.randomBytes(3).toString('hex').toUpperCase(), note: DEMO_MODE ? 'Awaiting admin approval (demo)' : 'Awaiting admin approval', createdAt: nowIso(), processedAt: null, processedBy: null, demo: DEMO_MODE };
  s.transactions.unshift(txn);
  store.addAudit('player:' + req.player.username, 'withdrawal_request', `${txn.id} ${amount} BDT via ${method}`);
  store.save();
  res.json({ ok: true, data: { transaction: txn, balance: req.player.balance } });
});

/* ------------------------------ Baji9-style payments ------------------------------ */

function publicPaymentMethods() {
  return (store.getState().settings.paymentMethods || []).filter((m) => m.enabled).map((m) => ({
    id: m.id, name: m.name, nameBn: m.nameBn || '', icon: m.icon || '💳', color: m.color || '#7c5cff',
    accountType: m.accountType || '', accountNumber: m.accountNumber || '', minAmount: m.minAmount, maxAmount: m.maxAmount,
    bonusPercent: m.bonusPercent || 0, feePercent: m.feePercent || 0, instructions: m.instructions || '',
  }));
}

app.get('/api/payment-methods', requirePlayer, (req, res) => {
  const s = store.getState();
  const lim = req.player.limits || {};
  const limits = {
    minDeposit: Number(lim.minDeposit ?? s.settings.minDeposit ?? 100),
    maxDeposit: Number(lim.maxDeposit ?? 500000),
    minWithdraw: Number(lim.minWithdraw ?? s.settings.minWithdraw ?? 200),
    maxWithdraw: Number(lim.maxWithdraw ?? s.settings.maxWithdraw ?? 50000),
    dailyWithdrawLimit: Number(lim.dailyWithdrawLimit ?? 100000),
  };
  res.json({ ok: true, data: { methods: publicPaymentMethods(), limits, demo: DEMO_MODE } });
});

/* Bound payout accounts (max 2 per enabled payment method) */
app.get('/api/wallet/payout-accounts', requirePlayer, (req, res) => {
  const accounts = Array.isArray(req.player.payoutAccounts) ? req.player.payoutAccounts : [];
  res.json({ ok: true, data: { accounts } });
});

app.post('/api/wallet/payout-accounts', requirePlayer, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const method = (s.settings.paymentMethods || []).find((m) => m.id === body.methodId);
  if (!method || !method.enabled) return res.status(400).json({ ok: false, error: 'invalid_method', message: 'Payment method unavailable' });
  let accountNumber = String(body.accountNumber || '').trim().replace(/[\s\-()]/g, '').slice(0, 80);
  if (accountNumber.startsWith('+880')) accountNumber = '0' + accountNumber.slice(4);
  else if (accountNumber.startsWith('880') && accountNumber.length === 13) accountNumber = '0' + accountNumber.slice(3);
  const mobile = /bkash|nagad|rocket/i.test(`${method.id} ${method.name}`);
  if (mobile) {
    if (!/^01[3-9]\d{8}$/.test(accountNumber)) return res.status(400).json({ ok: false, error: 'invalid_account', message: 'সঠিক মোবাইল নাম্বার দিন (যেমন 01712345678)' });
  } else if (accountNumber.length < 4) {
    return res.status(400).json({ ok: false, error: 'invalid_account', message: 'সঠিক একাউন্ট নাম্বার দিন' });
  }
  req.player.payoutAccounts = Array.isArray(req.player.payoutAccounts) ? req.player.payoutAccounts : [];
  const list = req.player.payoutAccounts;
  if (list.some((a) => a.methodId === method.id && a.accountNumber === accountNumber)) {
    return res.status(400).json({ ok: false, error: 'account_exists', message: 'এই নাম্বার আগে থেকেই যোগ করা আছে' });
  }
  if (list.filter((a) => a.methodId === method.id).length >= 2) {
    return res.status(400).json({ ok: false, error: 'account_limit', message: 'এই মেথডে সর্বোচ্চ ২টি নাম্বার যোগ করা যাবে' });
  }
  const acc = { id: 'PA' + crypto.randomBytes(4).toString('hex').toUpperCase(), methodId: method.id, accountNumber, addedAt: nowIso() };
  list.push(acc);
  store.addAudit('player:' + req.player.username, 'payout_account_add', `${method.name} ${accountNumber.slice(0, 3)}***${accountNumber.slice(-3)}`);
  store.save();
  res.json({ ok: true, data: { account: acc, accounts: list } });
});

app.post('/api/payments/deposit', requirePlayer, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const method = (s.settings.paymentMethods || []).find((m) => m.id === body.methodId);
  if (!method || !method.enabled) return res.status(400).json({ ok: false, error: 'invalid_method', message: 'Payment method unavailable' });
  const amount = round2(Number(body.amount));
  const lim = req.player.limits || {};
  const minA = Math.max(Number(method.minAmount || 0), Number(lim.minDeposit ?? s.settings.minDeposit ?? 0));
  const maxA = Math.min(Number(method.maxAmount || 500000), Number(lim.maxDeposit ?? 500000));
  if (!Number.isFinite(amount) || amount < minA) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Minimum deposit is ${minA} BDT` });
  if (amount > maxA) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Maximum deposit is ${maxA} BDT` });
  const trxId = String(body.trxId || '').trim().slice(0, 80);
  if (!DEMO_MODE && !trxId) return res.status(400).json({ ok: false, error: 'trx_required', message: 'Transaction ID (TrxID) is required' });
  const bonusPercent = Number(method.bonusPercent) || 0;
  const feePercent = Number(method.feePercent) || 0;
  const bonusAmount = round2(amount * bonusPercent / 100);
  const feeAmount = round2(amount * feePercent / 100);
  const netAmount = round2(amount + bonusAmount - feeAmount);
  const at = nowIso();
  const txn = {
    id: store.nextId('TX'), playerId: req.player.id, type: 'deposit', amount, status: 'pending',
    method: method.name, methodId: method.id, ref: 'DEP-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    accountNumber: String(body.senderNumber || '').trim().slice(0, 60) || null, payTo: method.accountNumber || null,
    trxId: trxId || null,
    bonusPercent, bonusAmount, feePercent, feeAmount, netAmount,
    note: DEMO_MODE ? 'Demo deposit — awaiting admin verification' : 'Awaiting admin verification',
    createdAt: at, processedAt: null, processedBy: null, demo: DEMO_MODE,
    timeline: [{ status: 'pending', at, by: 'player:' + req.player.username, note: `Deposit request submitted via ${method.name}` }],
  };
  s.transactions.unshift(txn);
  store.addAudit('player:' + req.player.username, 'payment_deposit_request', `${txn.id} ${amount} BDT via ${method.name} (bonus ${bonusPercent}%)${trxId ? ' TrxID ' + trxId : ''}`);
  store.save();
  res.json({ ok: true, data: { transaction: txn, balance: round2(req.player.balance), demo: DEMO_MODE } });
});

app.post('/api/payments/withdraw', requirePlayer, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const method = (s.settings.paymentMethods || []).find((m) => m.id === body.methodId);
  if (!method || !method.enabled) return res.status(400).json({ ok: false, error: 'invalid_method', message: 'Payment method unavailable' });
  const accountNumber = String(body.accountNumber || '').trim().slice(0, 60);
  if (!accountNumber) return res.status(400).json({ ok: false, error: 'account_required', message: 'Account number is required' });
  const amount = round2(Number(body.amount));
  const lim = req.player.limits || {};
  const minA = Math.max(Number(method.minAmount || 0), Number(lim.minWithdraw ?? s.settings.minWithdraw ?? 200));
  const maxA = Math.min(Number(method.maxAmount || 500000), Number(lim.maxWithdraw ?? s.settings.maxWithdraw));
  if (!Number.isFinite(amount) || amount < minA) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Minimum withdrawal is ${minA} BDT` });
  if (amount > maxA) return res.status(400).json({ ok: false, error: 'invalid_amount', message: `Maximum withdrawal is ${maxA} BDT` });
  if (req.player.balance < amount) return res.status(400).json({ ok: false, error: 'insufficient_balance', message: 'Insufficient balance' });
  const dailyLimit = Number(lim.dailyWithdrawLimit ?? 100000);
  const todayKey = dayKey(nowIso());
  const usedToday = round2(s.transactions
    .filter((t) => t.playerId === req.player.id && t.type === 'withdrawal' && t.status !== 'rejected' && dayKey(t.createdAt) === todayKey)
    .reduce((a, t) => a + t.amount, 0));
  if (usedToday + amount > dailyLimit) return res.status(400).json({ ok: false, error: 'daily_limit_exceeded', message: `Daily withdrawal limit is ${dailyLimit} BDT (used ${usedToday} BDT today)` });
  const feePercent = Number(method.feePercent) || 0;
  const feeAmount = round2(amount * feePercent / 100);
  const netAmount = round2(amount - feeAmount);
  req.player.balance = round2(req.player.balance - amount);
  const at = nowIso();
  const txn = {
    id: store.nextId('TX'), playerId: req.player.id, type: 'withdrawal', amount, status: 'pending',
    method: method.name, methodId: method.id, ref: 'WDR-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    accountNumber, feePercent, feeAmount, netAmount,
    note: DEMO_MODE ? 'Demo withdrawal — awaiting admin approval' : 'Awaiting admin approval',
    createdAt: at, processedAt: null, processedBy: null, demo: DEMO_MODE,
    timeline: [{ status: 'pending', at, by: 'player:' + req.player.username, note: `Withdrawal request submitted via ${method.name} to ${accountNumber}` }],
  };
  s.transactions.unshift(txn);
  store.addAudit('player:' + req.player.username, 'payment_withdraw_request', `${txn.id} ${amount} BDT via ${method.name} fee ${feePercent}%`);
  store.save();
  res.json({ ok: true, data: { transaction: txn, balance: req.player.balance, demo: DEMO_MODE } });
});

app.get('/api/payments/records', requirePlayer, (req, res) => {
  const s = store.getState();
  const { type = 'all', status = 'all', from = '', to = '', limit = 100 } = req.query;
  let rows = s.transactions.filter((t) => t.playerId === req.player.id && ['deposit', 'withdrawal'].includes(t.type));
  if (type !== 'all') rows = rows.filter((t) => t.type === type);
  if (status !== 'all') {
    const mapped = status === 'approved' ? 'completed' : status;
    rows = rows.filter((t) => t.status === mapped);
  }
  if (from) { const f = new Date(from + 'T00:00:00.000Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() >= f); }
  if (to) { const t2 = new Date(to + 'T23:59:59.999Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() <= t2); }
  const all = s.transactions.filter((t) => t.playerId === req.player.id && ['deposit', 'withdrawal'].includes(t.type));
  const summary = {
    deposits: round2(all.filter((t) => t.type === 'deposit' && t.status === 'completed').reduce((a, t) => a + t.amount, 0)),
    withdrawals: round2(all.filter((t) => t.type === 'withdrawal' && t.status === 'completed').reduce((a, t) => a + t.amount, 0)),
    pending: all.filter((t) => t.status === 'pending').length,
    rejected: all.filter((t) => t.status === 'rejected').length,
    count: all.length,
  };
  const data = rows.slice(0, Math.min(Number(limit) || 100, 200)).map((t) => ({
    ...t,
    statusLabel: t.status === 'completed' ? 'approved' : t.status,
  }));
  res.json({ ok: true, data: { records: data, summary, balance: round2(req.player.balance), demo: DEMO_MODE } });
});

app.get('/api/bets', requirePlayer, (req, res) => {
  const s = store.getState();
  const { category = 'all', gameId = '', limit = 100 } = req.query;
  let bets = s.bets.filter((b) => b.playerId === req.player.id);
  if (category !== 'all') bets = bets.filter((b) => b.category === category);
  if (gameId) bets = bets.filter((b) => b.gameId === gameId);
  bets = bets.slice(0, Math.min(Number(limit) || 100, 300));
  res.json({ ok: true, data: { bets, stats: playerStats(req.player.id), categories: CATEGORIES } });
});

app.get('/api/promotions', requirePlayer, (req, res) => {
  const s = store.getState();
  const claims = s.promoClaims.filter((c) => c.playerId === req.player.id);
  res.json({
    ok: true,
    data: s.promotions.filter((p) => p.active).map((p) => ({ ...p, claimed: claims.some((c) => c.promoId === p.id), demo: true })),
  });
});

app.post('/api/promotions/:id/claim', requirePlayer, (req, res) => {
  const s = store.getState();
  const promo = s.promotions.find((p) => p.id === req.params.id && p.active);
  if (!promo) return res.status(404).json({ ok: false, error: 'promotion_not_found' });
  if (s.promoClaims.some((c) => c.promoId === promo.id && c.playerId === req.player.id)) return res.status(409).json({ ok: false, error: 'already_claimed', message: 'Already claimed' });
  const at = nowIso();
  const claimAmount = round2(Math.min(promo.bonus, 1000));
  s.promoClaims.unshift({ id: store.nextId('CL'), promoId: promo.id, playerId: req.player.id, amount: claimAmount, claimedAt: at, demo: true });
  s.transactions.unshift({ id: store.nextId('TX'), playerId: req.player.id, type: 'bonus', amount: claimAmount, status: 'completed', method: promo.title, ref: 'BNS-' + crypto.randomBytes(3).toString('hex').toUpperCase(), note: 'Demo promotion bonus (capped at 1000 BDT in demo)', createdAt: at, processedAt: at, processedBy: 'demo', demo: true });
  req.player.balance = round2(req.player.balance + claimAmount);
  store.save();
  res.json({ ok: true, data: { claim: { promoId: promo.id, amount: claimAmount }, balance: req.player.balance, demo: true } });
});

/* --------------------------- LV666-style bonuses --------------------------- */

function bonusErrorMessage(code) {
  return ({
    already_claimed_today: 'আজকের সাইন-ইন বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে / Already claimed today',
    signin_disabled: 'সাইন-ইন বোনাস বর্তমানে বন্ধ / Sign-in bonus is disabled',
    signin_not_configured: 'Sign-in rewards are not configured',
    zero_reward: 'Today\'s reward is not configured',
    already_referred: 'আপনি ইতিমধ্যে একজন রেফারারের সাথে যুক্ত / Already referred',
    invalid_code: 'রেফারেল কোড সঠিক নয় / Invalid referral code',
    self_referral: 'নিজের রেফারেল কোড ব্যবহার করা যাবে না / You cannot use your own referral code',
    referral_disabled: 'রেফারেল প্রোগ্রাম বর্তমানে বন্ধ / Referral program is disabled',
    referral_limit_reached: 'আজকের রেফারেল সীমা শেষ / Daily referral limit reached',
    code_required: 'রেফারেল কোড দিন / Referral code required',
    not_claimable: 'এই বোনাস ডিপোজিট অনুমোদনের সময় স্বয়ংক্রিয়ভাবে যোগ হয় / This bonus auto-applies on deposit approval',
  })[code] || code;
}

function handleSigninClaim(req, res) {
  const s = store.getState();
  const r = bonuses.claimSignin(s, req.player, { actor: 'player:' + req.player.username, demo: DEMO_MODE });
  if (r.error) return res.status(r.status || 400).json({ ok: false, error: r.error, message: bonusErrorMessage(r.error) });
  store.addAudit('player:' + req.player.username, 'bonus_signin', `day ${r.claim.day} streak ${r.claim.streak} +${r.claim.reward} BDT`);
  store.save();
  res.json({ ok: true, data: { claim: r.claim, grant: r.grant, transaction: r.txn, balance: round2(req.player.balance), signin: r.signin, demo: DEMO_MODE } });
}

app.get('/api/bonuses', requirePlayer, (req, res) => {
  const s = store.getState();
  res.json({ ok: true, data: bonuses.playerBonusView(s, req.player) });
});

app.post('/api/bonuses/signin', requirePlayer, handleSigninClaim);

app.get('/api/bonuses/referral', requirePlayer, (req, res) => {
  const s = store.getState();
  res.json({ ok: true, data: bonuses.referralView(s, req.player) });
});

app.post('/api/bonuses/referral/redeem', requirePlayer, (req, res) => {
  const s = store.getState();
  const r = bonuses.linkReferral(s, req.player, req.body?.code);
  if (r.error) return res.status(r.error ? r.status || 400 : 400).json({ ok: false, error: r.error, message: bonusErrorMessage(r.error) });
  store.addAudit('player:' + req.player.username, 'referral_redeem', `${req.player.id} -> referrer ${r.referrer.id}`);
  store.save();
  res.json({ ok: true, data: { referral: r.link, referrer: { id: r.referrer.id, name: r.referrer.name, username: r.referrer.username }, referralView: bonuses.referralView(s, req.player), demo: DEMO_MODE } });
});

app.post('/api/bonuses/claim', requirePlayer, (req, res) => {
  const program = String(req.body?.program || 'signin');
  if (program === 'signin') return handleSigninClaim(req, res);
  return res.status(400).json({ ok: false, error: 'not_claimable', message: bonusErrorMessage('not_claimable') });
});

app.get('/api/profile', requirePlayer, (req, res) => {
  const s = store.getState();
  res.json({
    ok: true,
    data: {
      player: publicPlayer(req.player),
      stats: playerStats(req.player.id),
      favoriteCategory: (() => {
        const counts = {};
        for (const b of s.bets.filter((x) => x.playerId === req.player.id)) counts[b.category] = (counts[b.category] || 0) + 1;
        return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] || null;
      })(),
    },
  });
});

/* ------------------------------- admin API ------------------------------- */

app.post('/api/admin/login', (req, res) => {
  const ip = req.ip || 'local';
  if (throttled(ip)) return res.status(429).json({ ok: false, error: 'too_many_attempts', message: 'Too many attempts. Try again later.' });
  const password = String(req.body?.password ?? '');
  const opPassword = String(store.getState().settings.operatorPassword || 'operator123');
  let adminRole = null;
  if (safeEqual(password, ADMIN_PASSWORD)) adminRole = 'super';
  else if (opPassword && safeEqual(password, opPassword)) adminRole = 'operator';
  if (!adminRole) return res.status(401).json({ ok: false, error: 'invalid_password', message: 'Wrong admin password' });
  clearThrottle(ip);
  const token = store.createSession({ role: 'admin', label: adminRole === 'super' ? 'admin' : 'operator', adminRole });
  setSessionCookie(res, token);
  store.addAudit(adminRole === 'super' ? 'admin' : 'operator', 'login', `Admin signed in (${adminRole})`);
  store.save();
  res.json({ ok: true, token, role: 'admin', adminRole, passwordIsDefault: ADMIN_PASSWORD_IS_DEFAULT });
});

app.get('/api/admin/dashboard', requireAdmin, (req, res) => {
  const dash = computeDashboard({ days: req.query.days, from: req.query.from, to: req.query.to });
  const s = store.getState();
  res.json({
    ok: true,
    data: {
      ...dash,
      recentTransactions: s.transactions.slice(0, 8).map(withPlayer),
      provider: liveProbeState(),
      settings: { feeRate: s.settings.feeRate, usdRate: s.settings.usdRate, node: s.settings.node, walletMode: s.settings.walletMode },
      demoMode: DEMO_MODE,
    },
  });
});

app.get('/api/admin/players', requireAdmin, (req, res) => {
  const s = store.getState();
  const { search = '', status = 'all', page = 1, limit = 20 } = req.query;
  let players = s.players.map(adminPlayer);
  const q = String(search).trim().toLowerCase();
  if (q) players = players.filter((p) => `${p.name} ${p.username} ${p.phone} ${p.email} ${p.id}`.toLowerCase().includes(q));
  if (status !== 'all') players = players.filter((p) => p.status === status);
  players.sort((a, b) => new Date(b.lastActiveAt) - new Date(a.lastActiveAt));
  const total = players.length;
  const lim = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  res.json({ ok: true, data: { players: players.slice((pg - 1) * lim, pg * lim), total, page: pg, limit: lim, pages: Math.ceil(total / lim) || 1 } });
});

app.get('/api/admin/players/export.csv', requireAdmin, (req, res) => {
  const s = store.getState();
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['player_id,name,username,email,phone,status,tier,kyc,balance,deposits,withdrawals,total_bet,total_win,ggr,rounds,joined_at,last_active,tags,limits'];
  for (const p of s.players) {
    const st = playerStats(p.id);
    lines.push([p.id, p.name, p.username, p.email, p.phone, p.status, p.tier, p.kyc, round2(p.balance).toFixed(2), st.deposits.toFixed(2), st.withdrawals.toFixed(2), st.totalBet.toFixed(2), st.totalWin.toFixed(2), st.ggr.toFixed(2), st.rounds, p.joinedAt, p.lastActiveAt, (p.tags || []).join('|'), JSON.stringify(p.limits || {})].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="agsoft-players-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

app.get('/api/admin/players/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const p = s.players.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'player_not_found' });
  res.json({
    ok: true,
    data: {
      player: adminPlayer(p),
      stats: playerStats(p.id),
      transactions: s.transactions.filter((t) => t.playerId === p.id).slice(0, 40),
      bets: s.bets.filter((b) => b.playerId === p.id).slice(0, 40),
    },
  });
});

app.patch('/api/admin/players/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const p = s.players.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'player_not_found' });
  const body = req.body || {};
  const changes = [];
  if (body.limits && typeof body.limits === 'object') {
    p.limits ||= { minDeposit: 100, maxDeposit: 500000, minWithdraw: 200, maxWithdraw: 50000, dailyWithdrawLimit: 100000 };
    for (const key of ['minDeposit', 'maxDeposit', 'minWithdraw', 'maxWithdraw', 'dailyWithdrawLimit']) {
      if (body.limits[key] !== undefined) {
        const v = round2(Number(body.limits[key]));
        if (!Number.isFinite(v) || v < 0) return res.status(400).json({ ok: false, error: 'invalid_limit', message: `Invalid ${key}` });
        if (p.limits[key] !== v) { p.limits[key] = v; changes.push(`${key}=${v}`); }
      }
    }
    if (p.limits.minDeposit > p.limits.maxDeposit) return res.status(400).json({ ok: false, error: 'invalid_limit', message: 'minDeposit cannot exceed maxDeposit' });
    if (p.limits.minWithdraw > p.limits.maxWithdraw) return res.status(400).json({ ok: false, error: 'invalid_limit', message: 'minWithdraw cannot exceed maxWithdraw' });
  }
  if (body.kyc !== undefined) {
    if (!['verified', 'pending', 'rejected'].includes(body.kyc)) return res.status(400).json({ ok: false, error: 'invalid_kyc' });
    if (p.kyc !== body.kyc) { p.kyc = body.kyc; changes.push('kyc=' + body.kyc); }
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags)) return res.status(400).json({ ok: false, error: 'invalid_tags' });
    p.tags = [...new Set(body.tags.map((t) => String(t).trim().slice(0, 24)).filter(Boolean))].slice(0, 12);
    changes.push('tags=' + p.tags.join('|'));
  }
  if (body.note !== undefined && String(body.note).trim()) {
    p.notes ||= [];
    p.notes.unshift({ id: store.nextId('NT'), text: String(body.note).trim().slice(0, 500), at: nowIso(), by: req.adminRole === 'operator' ? 'operator' : 'admin' });
    p.notes = p.notes.slice(0, 30);
    changes.push('note_added');
  }
  if (body.removeNoteId) {
    const before = (p.notes || []).length;
    p.notes = (p.notes || []).filter((n) => n.id !== body.removeNoteId);
    if (p.notes.length !== before) changes.push('note_removed');
  }
  if (changes.length) {
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'player_update', `${p.id} ${p.username}: ${changes.join(', ')}`);
    store.save();
  }
  res.json({ ok: true, data: adminPlayer(p) });
});

app.post('/api/admin/players/:id/adjust', requireAdmin, (req, res) => {
  const s = store.getState();
  const p = s.players.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'player_not_found' });
  const amount = round2(Number(req.body?.amount));
  const reason = String(req.body?.reason || '').trim().slice(0, 160);
  if (!Number.isFinite(amount) || amount === 0) return res.status(400).json({ ok: false, error: 'invalid_amount', message: 'Adjustment amount must be non-zero' });
  if (!reason) return res.status(400).json({ ok: false, error: 'reason_required', message: 'Reason is required for manual balance adjustments' });
  if (p.balance + amount < 0) return res.status(400).json({ ok: false, error: 'insufficient_balance', message: 'Adjustment would make the balance negative' });
  const at = nowIso();
  p.balance = round2(p.balance + amount);
  const actor = req.adminRole === 'operator' ? 'operator' : 'admin';
  const txn = {
    id: store.nextId('TX'), playerId: p.id, type: 'adjustment', amount: Math.abs(amount), status: 'completed',
    method: 'Manual adjustment', ref: 'ADJ-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    note: `${amount > 0 ? 'Credit' : 'Debit'}: ${reason}`, direction: amount > 0 ? 'credit' : 'debit',
    createdAt: at, processedAt: at, processedBy: actor, demo: DEMO_MODE,
    timeline: [{ status: 'created', at, by: actor, note: `Manual ${amount > 0 ? 'credit' : 'debit'}: ${reason}` }, { status: 'completed', at, by: actor, note: 'Applied immediately' }],
  };
  s.transactions.unshift(txn);
  store.addAudit(actor, 'balance_adjust', `${p.id} ${p.username}: ${amount > 0 ? '+' : ''}${amount} BDT (${reason})`);
  store.save();
  res.json({ ok: true, data: { transaction: withPlayer(txn), balance: p.balance } });
});

app.post('/api/admin/players/:id/block', requireAdmin, (req, res) => {
  const s = store.getState();
  const p = s.players.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'player_not_found' });
  const block = Boolean(req.body?.blocked);
  p.status = block ? 'blocked' : 'active';
  store.addAudit('admin', block ? 'player_block' : 'player_unblock', `${p.id} ${p.username}`);
  store.save();
  res.json({ ok: true, data: adminPlayer(p) });
});

app.get('/api/admin/transactions', requireAdmin, (req, res) => {
  const s = store.getState();
  const { type = 'all', status = 'all', search = '', from = '', to = '', page = 1, limit = 25 } = req.query;
  let rows = s.transactions.map(withPlayer);
  if (type !== 'all') rows = rows.filter((t) => t.type === type);
  if (status !== 'all') rows = rows.filter((t) => t.status === status);
  const q = String(search).trim().toLowerCase();
  if (q) rows = rows.filter((t) => `${t.id} ${t.ref} ${t.playerName} ${t.playerUsername} ${t.method} ${t.note || ''}`.toLowerCase().includes(q));
  if (from) { const f = new Date(from + 'T00:00:00.000Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() >= f); }
  if (to) { const t2 = new Date(to + 'T23:59:59.999Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() <= t2); }
  const summary = {
    count: rows.length,
    total: round2(rows.filter((r) => r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
    deposits: round2(rows.filter((r) => r.type === 'deposit' && r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
    withdrawals: round2(rows.filter((r) => r.type === 'withdrawal' && r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
    pending: rows.filter((r) => r.status === 'pending').length,
  };
  const lim = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 100);
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  res.json({ ok: true, data: { transactions: rows.slice((pg - 1) * lim, pg * lim), total: rows.length, page: pg, limit: lim, pages: Math.ceil(rows.length / lim) || 1, summary } });
});

function filterLedgerTxns(q = {}, fixedType = null) {
  const s = store.getState();
  const { type = 'all', status = 'all', search = '', method = 'all', from = '', to = '', minAmount = '', maxAmount = '', page = 1, limit = 25 } = q;
  let rows = s.transactions.map(withPlayer);
  const effectiveType = fixedType || type;
  if (effectiveType && effectiveType !== 'all') rows = rows.filter((t) => t.type === effectiveType);
  if (status !== 'all') rows = rows.filter((t) => t.status === status);
  if (method !== 'all') rows = rows.filter((t) => t.method === method);
  const minA = Number(minAmount);
  const maxA = Number(maxAmount);
  if (minAmount !== '' && Number.isFinite(minA)) rows = rows.filter((t) => t.amount >= minA);
  if (maxAmount !== '' && Number.isFinite(maxA)) rows = rows.filter((t) => t.amount <= maxA);
  const query = String(search).trim().toLowerCase();
  if (query) rows = rows.filter((t) => `${t.id} ${t.ref || ''} ${t.playerName} ${t.playerUsername} ${t.playerId} ${t.method || ''} ${t.note || ''}`.toLowerCase().includes(query));
  if (from) { const f = new Date(from + 'T00:00:00.000Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() >= f); }
  if (to) { const t2 = new Date(to + 'T23:59:59.999Z').getTime(); rows = rows.filter((t) => new Date(t.createdAt).getTime() <= t2); }
  const summary = {
    count: rows.length,
    completed: rows.filter((r) => r.status === 'completed').length,
    pending: rows.filter((r) => r.status === 'pending').length,
    rejected: rows.filter((r) => r.status === 'rejected').length,
    total: round2(rows.filter((r) => r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
    pendingAmount: round2(rows.filter((r) => r.status === 'pending').reduce((a, r) => a + r.amount, 0)),
    deposits: round2(rows.filter((r) => r.type === 'deposit' && r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
    withdrawals: round2(rows.filter((r) => r.type === 'withdrawal' && r.status === 'completed').reduce((a, r) => a + r.amount, 0)),
  };
  const lim = Math.min(Math.max(parseInt(limit, 10) || 25, 1), 200);
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  return { rows, summary, page: pg, limit: lim, pages: Math.ceil(rows.length / lim) || 1, methods: [...new Set(s.transactions.map((t) => t.method).filter(Boolean))].sort() };
}

function sendLedgerCsv(res, rows, prefix) {
  const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = ['txn_id,created_at,player_id,player_username,type,status,amount,method,ref,note,processed_at,processed_by'];
  for (const t of rows) {
    lines.push([t.id, t.createdAt, t.playerId, t.playerUsername, t.type, t.status, Number(t.amount).toFixed(2), t.method || '', t.ref || '', t.note || '', t.processedAt || '', t.processedBy || ''].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${prefix}-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
}

app.get('/api/admin/deposits', requireAdmin, (req, res) => {
  const f = filterLedgerTxns(req.query, 'deposit');
  const pending = store.getState().transactions.filter((t) => t.type === 'deposit' && t.status === 'pending');
  res.json({ ok: true, data: { transactions: f.rows.slice((f.page - 1) * f.limit, f.page * f.limit), total: f.rows.length, page: f.page, limit: f.limit, pages: f.pages, summary: f.summary, methods: f.methods, pendingCount: pending.length } });
});

app.get('/api/admin/withdrawals', requireAdmin, (req, res) => {
  const f = filterLedgerTxns(req.query, 'withdrawal');
  const pending = store.getState().transactions.filter((t) => t.type === 'withdrawal' && t.status === 'pending');
  res.json({ ok: true, data: { transactions: f.rows.slice((f.page - 1) * f.limit, f.page * f.limit), total: f.rows.length, page: f.page, limit: f.limit, pages: f.pages, summary: f.summary, methods: f.methods, pendingCount: pending.length } });
});

app.get('/api/admin/deposits/export.csv', requireAdmin, (req, res) => {
  const f = filterLedgerTxns(req.query, 'deposit');
  sendLedgerCsv(res, f.rows, 'agsoft-deposits');
});

app.get('/api/admin/withdrawals/export.csv', requireAdmin, (req, res) => {
  const f = filterLedgerTxns(req.query, 'withdrawal');
  sendLedgerCsv(res, f.rows, 'agsoft-withdrawals');
});

app.get('/api/admin/transactions/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const txn = s.transactions.find((t) => t.id === req.params.id);
  if (!txn) return res.status(404).json({ ok: false, error: 'transaction_not_found' });
  const p = s.players.find((x) => x.id === txn.playerId);
  const timeline = Array.isArray(txn.timeline) && txn.timeline.length
    ? txn.timeline
    : [
        { status: 'created', at: txn.createdAt, by: 'player:' + (p?.username || txn.playerId), note: txn.note || 'Request created' },
        ...(txn.processedAt ? [{ status: txn.status, at: txn.processedAt, by: txn.processedBy || 'system', note: txn.note || '' }] : []),
      ];
  res.json({ ok: true, data: { transaction: withPlayer(txn), timeline, player: p ? adminPlayer(p) : null } });
});

app.post('/api/admin/transactions/bulk', requireAdmin, (req, res) => {
  const s = store.getState();
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 100) : [];
  const action = String(req.body?.action || '');
  if (!ids.length || !['approve', 'reject'].includes(action)) return res.status(400).json({ ok: false, error: 'invalid_bulk_action' });
  const approve = action === 'approve';
  const actor = req.adminRole === 'operator' ? 'operator' : 'admin';
  const results = [];
  for (const id of ids) {
    const txn = s.transactions.find((t) => t.id === id);
    if (!txn) { results.push({ id, ok: false, error: 'not_found' }); continue; }
    if (!['deposit', 'withdrawal'].includes(txn.type)) { results.push({ id, ok: false, error: 'unsupported_type' }); continue; }
    if (txn.status !== 'pending') { results.push({ id, ok: false, error: 'not_pending' }); continue; }
    if (approve && txn.type === 'withdrawal' && req.adminRole !== 'super') { results.push({ id, ok: false, error: 'super_admin_required' }); continue; }
    const player = s.players.find((p) => p.id === txn.playerId);
    if (!player) { results.push({ id, ok: false, error: 'player_not_found' }); continue; }
    if (!Array.isArray(txn.timeline)) txn.timeline = [{ status: 'pending', at: txn.createdAt, by: 'system', note: txn.note || 'Request created' }];
    txn.status = approve ? 'completed' : 'rejected';
    txn.processedAt = nowIso();
    txn.processedBy = actor;
    if (approve) {
      if (txn.type === 'deposit') {
        const bonusAmt = round2(Number(txn.bonusAmount) || 0);
        const credit = txn.netAmount !== undefined && txn.netAmount !== null ? round2(Number(txn.netAmount)) : round2(txn.amount + bonusAmt);
        player.balance = round2(player.balance + credit);
        if (bonusAmt > 0) {
          s.transactions.unshift({
            id: store.nextId('TX'), playerId: player.id, type: 'bonus', amount: bonusAmt, status: 'completed',
            method: (txn.method || 'Deposit') + ' bonus', ref: 'BNS-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
            note: `Deposit bonus ${txn.bonusPercent || 0}% on ${txn.id}`, createdAt: nowIso(), processedAt: nowIso(), processedBy: actor, demo: DEMO_MODE,
          });
        }
        applyStructuredDepositBonuses(s, player, txn, actor);
      }
      txn.note = txn.type === 'deposit' ? 'Approved by admin (bulk)' : 'Paid out — approved by admin (bulk)';
    } else {
      txn.note = String(req.body?.reason || 'Rejected by admin (bulk)').slice(0, 120);
      if (txn.type === 'withdrawal') player.balance = round2(player.balance + txn.amount);
    }
    txn.timeline.push({ status: txn.status, at: txn.processedAt, by: actor, note: txn.note });
    store.addAudit(actor, `bulk_${action}_${txn.type}`, `${txn.id} ${txn.amount} BDT (${player.username})`);
    results.push({ id, ok: true, status: txn.status });
  }
  store.save();
  const succeeded = results.filter((r) => r.ok).length;
  res.json({ ok: true, data: { action, requested: ids.length, succeeded, failed: results.length - succeeded, results } });
});

app.get('/api/admin/approvals', requireAdmin, (req, res) => {
  const s = store.getState();
  const pending = s.transactions.filter((t) => t.status === 'pending' && ['deposit', 'withdrawal'].includes(t.type)).map(withPlayer);
  res.json({
    ok: true,
    data: {
      withdrawals: pending.filter((t) => t.type === 'withdrawal'),
      deposits: pending.filter((t) => t.type === 'deposit'),
      totals: {
        withdrawalCount: pending.filter((t) => t.type === 'withdrawal').length,
        withdrawalAmount: round2(pending.filter((t) => t.type === 'withdrawal').reduce((a, t) => a + t.amount, 0)),
        depositCount: pending.filter((t) => t.type === 'deposit').length,
        depositAmount: round2(pending.filter((t) => t.type === 'deposit').reduce((a, t) => a + t.amount, 0)),
      },
    },
  });
});

// Structured bonus engine hook used by both single and bulk deposit approval.
function applyStructuredDepositBonuses(s, player, txn, actor) {
  const grants = bonuses.applyDepositBonuses(s, player, txn, actor, { demo: DEMO_MODE });
  const referral = bonuses.applyReferralOnDeposit(s, player, txn, actor, { demo: DEMO_MODE });
  if (grants.length) store.addAudit(actor, 'bonus_grant', `${player.username}: ${grants.map((g) => `${g.grant.program} +${g.grant.amount}`).join(', ')} (deposit ${txn.id})`);
  if (referral) store.addAudit(actor, 'referral_reward', `${referral.referrer.username} +${referral.grant.amount} for ${player.username} (deposit ${txn.id})`);
  return {
    grants: grants.map((g) => g.grant),
    referral: referral ? { ...referral.grant, referrerId: referral.referrer.id, refereeId: player.id } : null,
  };
}

function decideTransaction(req, res, approve) {
  const s = store.getState();
  const txn = s.transactions.find((t) => t.id === req.params.id);
  if (!txn) return res.status(404).json({ ok: false, error: 'transaction_not_found' });
  if (txn.status !== 'pending') return res.status(409).json({ ok: false, error: 'not_pending', message: `Transaction is already ${txn.status}` });
  const player = s.players.find((p) => p.id === txn.playerId);
  if (!player) return res.status(404).json({ ok: false, error: 'player_not_found' });
  if (txn.type === 'withdrawal' && approve && req.adminRole !== 'super') {
    return res.status(403).json({ ok: false, error: 'super_admin_required', message: 'Only super admin can approve withdrawals' });
  }
  const actor = req.adminRole === 'operator' ? 'operator' : 'admin';
  let bonusResult = null;
  if (!Array.isArray(txn.timeline)) {
    txn.timeline = [{ status: 'pending', at: txn.createdAt, by: txn.processedBy || 'system', note: txn.note || 'Request created' }];
  }

  if (approve) {
    txn.status = 'completed';
    txn.processedAt = nowIso();
    txn.processedBy = actor;
    if (txn.type === 'deposit') {
      const bonusAmt = round2(Number(txn.bonusAmount) || 0);
      const credit = txn.netAmount !== undefined && txn.netAmount !== null ? round2(Number(txn.netAmount)) : round2(txn.amount + bonusAmt);
      player.balance = round2(player.balance + credit); // withdrawal funds were already held at request time
      if (bonusAmt > 0) {
        s.transactions.unshift({
          id: store.nextId('TX'), playerId: player.id, type: 'bonus', amount: bonusAmt, status: 'completed',
          method: (txn.method || 'Deposit') + ' bonus', ref: 'BNS-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
          note: `Deposit bonus ${txn.bonusPercent || 0}% on ${txn.id}`, createdAt: nowIso(), processedAt: nowIso(), processedBy: actor, demo: DEMO_MODE,
        });
      }
      bonusResult = applyStructuredDepositBonuses(s, player, txn, actor);
    }
    txn.note = txn.type === 'deposit' ? 'Approved by admin' : 'Paid out — approved by admin';
  } else {
    txn.status = 'rejected';
    txn.processedAt = nowIso();
    txn.processedBy = actor;
    txn.note = String(req.body?.reason || 'Rejected by admin').slice(0, 120);
    if (txn.type === 'withdrawal') {
      player.balance = round2(player.balance + txn.amount); // refund held funds
    }
  }
  txn.timeline.push({ status: txn.status, at: txn.processedAt, by: txn.processedBy, note: txn.note });
  store.addAudit(actor, `${approve ? 'approve' : 'reject'}_${txn.type}`, `${txn.id} ${txn.amount} BDT (${player.username})`);
  store.save();
  res.json({ ok: true, data: { transaction: withPlayer(txn), playerBalance: round2(player.balance), bonusGrants: bonusResult?.grants || [], referralReward: bonusResult?.referral || null } });
}

app.post('/api/admin/transactions/:id/approve', requireAdmin, (req, res) => decideTransaction(req, res, true));
app.post('/api/admin/transactions/:id/reject', requireAdmin, (req, res) => decideTransaction(req, res, false));

app.get('/api/admin/games', requireAdmin, (req, res) => {
  const s = store.getState();
  const { search = '', category = 'all', status = 'all', provider = 'all', popular = 'all' } = req.query;
  const stats = new Map();
  for (const b of s.bets) {
    const x = stats.get(b.gameId) || { rounds: 0, bets: 0, wins: 0, ggr: 0, players: new Set() };
    x.rounds += 1; x.bets = round2(x.bets + b.betAmount); x.wins = round2(x.wins + b.winAmount); x.ggr = round2(x.bets - x.wins); x.players.add(b.playerId);
    stats.set(b.gameId, x);
  }
  const statOut = (id) => { const x = stats.get(id); return x ? { ...x, players: x.players.size } : { rounds: 0, bets: 0, wins: 0, ggr: 0, players: 0 }; };
  let games = s.games.map((g) => ({ ...gamePublic(g), stats: statOut(g.id) }));
  const q = String(search).trim().toLowerCase();
  if (q) games = games.filter((g) => `${g.name} ${g.nameBn} ${g.provider} ${g.code} ${g.category}`.toLowerCase().includes(q));
  if (category !== 'all') games = games.filter((g) => g.category === category);
  if (provider !== 'all') {
    const want = String(provider).trim().toLowerCase();
    const prov = want === 'pragmatic' ? 'pragmatic play' : want;
    games = games.filter((g) => g.provider.toLowerCase() === prov);
  }
  if (popular === 'yes') games = games.filter((g) => g.popular);
  if (popular === 'no') games = games.filter((g) => !g.popular);
  if (status === 'enabled') games = games.filter((g) => g.enabled);
  if (status === 'disabled') games = games.filter((g) => !g.enabled);
  games.sort((a, b) => a.sort - b.sort);
  const providerList = [...new Set(s.games.map((g) => g.provider))].sort();
  res.json({ ok: true, data: { games, total: games.length, categories: CATEGORIES, providers: providerList, providerMeta: providerMetaForState(s), popularCount: s.games.filter((g) => g.popular).length, sync: s.lastSync || null, demoMode: DEMO_MODE } });
});

app.patch('/api/admin/games/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const g = s.games.find((x) => x.id === req.params.id);
  if (!g) return res.status(404).json({ ok: false, error: 'game_not_found' });
  const body = req.body || {};
  const changes = [];
  if (typeof body.enabled === 'boolean' && body.enabled !== g.enabled) { g.enabled = body.enabled; changes.push(body.enabled ? 'enabled' : 'disabled'); }
  if (typeof body.popular === 'boolean' && body.popular !== g.popular) { g.popular = body.popular; changes.push(body.popular ? 'popular' : 'not-popular'); }
  if (typeof body.featuredJili === 'boolean' && g.provider === 'JILI' && body.featuredJili !== g.popular) { g.popular = body.featuredJili; changes.push(body.featuredJili ? 'featured-jili' : 'unfeatured-jili'); }
  if (body.sort !== undefined && Number.isFinite(Number(body.sort))) { const v = Math.round(Number(body.sort)); if (v !== g.sort) { g.sort = v; changes.push('sort=' + g.sort); } }
  if (body.category && CATEGORIES.some((c) => c.id === body.category) && body.category !== g.category) { g.category = body.category; changes.push('category=' + g.category); }
  if (body.provider && PROVIDERS.some((p) => p.name === body.provider) && body.provider !== g.provider) { g.provider = body.provider; changes.push('provider=' + g.provider); }
  if (body.name !== undefined) {
    const name = String(body.name).trim().slice(0, 60);
    if (!name) return res.status(400).json({ ok: false, error: 'invalid_name' });
    if (name !== g.name) {
      if (g.name === 'Super Ace') return res.status(400).json({ ok: false, error: 'pinned_game', message: 'Super Ace is pinned and cannot be renamed' });
      g.name = name; changes.push('name=' + name);
    }
  }
  if (body.nameBn !== undefined) { const v = String(body.nameBn).trim().slice(0, 80); if (v !== g.nameBn) { g.nameBn = v; changes.push('nameBn'); } }
  for (const key of ['minBet', 'maxBet']) {
    if (body[key] !== undefined) {
      const v = round2(Number(body[key]));
      if (!Number.isFinite(v) || v < 1) return res.status(400).json({ ok: false, error: 'invalid_' + key });
      if (v !== (g[key] ?? (key === 'minBet' ? 10 : 5000))) { g[key] = v; changes.push(`${key}=${v}`); }
    }
  }
  if ((g.minBet ?? 10) > (g.maxBet ?? 5000)) return res.status(400).json({ ok: false, error: 'invalid_bet_range', message: 'minBet cannot exceed maxBet' });
  if (body.rtp !== undefined) {
    const v = round2(Number(body.rtp));
    if (!Number.isFinite(v) || v <= 0 || v > 100) return res.status(400).json({ ok: false, error: 'invalid_rtp' });
    if (v !== g.rtp) { g.rtp = v; changes.push('rtp=' + v); }
  }
  if (body.icon !== undefined) { const v = String(body.icon).trim().slice(0, 8); if (v && v !== g.icon) { g.icon = v; changes.push('icon'); } }
  if (body.badge !== undefined) { const v = String(body.badge).trim().toUpperCase().slice(0, 8); if (v !== (g.badge || '')) { g.badge = v; changes.push('badge=' + (v || 'none')); } }
  if (body.image !== undefined) {
    const v = String(body.image || '').trim();
    const isLocalImg = /^\/img\/[A-Za-z0-9._/-]+$/.test(v) && !v.includes('..');
    const isProviderImg = g.source === 'agsoft' && /^https?:\/\/[^\s]+$/i.test(v);
    if (v && !isLocalImg && !isProviderImg) return res.status(400).json({ ok: false, error: 'invalid_image' });
    if ((g.image || '') !== v) { g.image = v || null; changes.push('image=' + (v || 'auto')); }
  }
  if (changes.length) {
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'game_update', `${g.id} ${g.name}: ${changes.join(', ')}`);
    store.save();
  }
  res.json({ ok: true, data: gamePublic(g) });
});

app.post('/api/admin/games/bulk', requireAdmin, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const action = String(body.action || '');
  const allowed = ['enable', 'disable', 'popular', 'unpopular', 'feature-jili'];
  if (!allowed.includes(action)) return res.status(400).json({ ok: false, error: 'invalid_bulk_action' });
  const idSet = new Set(Array.isArray(body.ids) ? body.ids.map(String) : []);
  const provider = body.provider && body.provider !== 'all' ? String(body.provider) : null;
  const category = body.category && body.category !== 'all' ? String(body.category) : null;
  if (!idSet.size && !provider && !category) return res.status(400).json({ ok: false, error: 'no_target', message: 'Select games or a provider/category' });
  let changed = 0;
  for (const g of s.games) {
    const selected = idSet.has(g.id) || (provider && g.provider === provider) || (category && g.category === category);
    if (!selected) continue;
    if (action === 'enable' && !g.enabled) { g.enabled = true; changed++; }
    else if (action === 'disable' && g.enabled) { g.enabled = false; changed++; }
    else if (action === 'popular' && !g.popular) { g.popular = true; changed++; }
    else if (action === 'unpopular' && g.popular) { g.popular = false; changed++; }
    else if (action === 'feature-jili' && g.provider === 'JILI' && !g.popular) { g.popular = true; changed++; }
  }
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'game_bulk', `${action} → ${changed} game(s)${provider ? ' provider=' + provider : ''}${category ? ' category=' + category : ''}`);
  store.save();
  res.json({ ok: true, data: { action, changed } });
});

app.post('/api/admin/games/:id/move', requireAdmin, (req, res) => {
  const s = store.getState();
  const direction = req.body?.direction;
  const ordered = [...s.games].sort((a, b) => a.sort - b.sort);
  const idx = ordered.findIndex((g) => g.id === req.params.id);
  if (idx === -1) return res.status(404).json({ ok: false, error: 'game_not_found' });
  const a = ordered[idx];
  if (direction === 'top' || direction === 'bottom') {
    ordered.splice(idx, 1);
    if (direction === 'top') ordered.unshift(a); else ordered.push(a);
    ordered.forEach((g, i) => { g.sort = (i + 1) * 10; });
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'game_move', `${a.id} ${direction}`);
    store.save();
    return res.json({ ok: true, data: { moved: true } });
  }
  const dir = direction === 'up' ? -1 : 1;
  const swapIdx = idx + dir;
  if (swapIdx < 0 || swapIdx >= ordered.length) return res.json({ ok: true, data: { moved: false } });
  const b = ordered[swapIdx];
  // Swap positions in the ordered list, then rewrite sort so every game has a distinct value.
  ordered[idx] = b; ordered[swapIdx] = a;
  ordered.forEach((g, i) => { g.sort = (i + 1) * 10; });
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'game_move', `${a.id} ${dir < 0 ? 'up' : 'down'}`);
  store.save();
  res.json({ ok: true, data: { moved: true } });
});

app.get('/api/admin/reports', requireAdmin, (req, res) => {
  const s = store.getState();
  const { from, to } = rangeFromQuery(req.query);
  const feeRate = Number(s.settings.feeRate) || 0;
  const usdRate = Number(s.settings.usdRate) || 125.4564;
  const bets = s.bets.filter((b) => inRange(b.createdAt, from, to));
  const txns = s.transactions.filter((t) => inRange(t.createdAt, from, to));
  const totalBet = round2(bets.reduce((a, b) => a + b.betAmount, 0));
  const totalWin = round2(bets.reduce((a, b) => a + b.winAmount, 0));
  const ggr = round2(totalBet - totalWin);
  const deposits = round2(txns.filter((t) => t.type === 'deposit' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const withdrawals = round2(txns.filter((t) => t.type === 'withdrawal' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const bonus = round2(txns.filter((t) => t.type === 'bonus' && t.status === 'completed').reduce((a, t) => a + t.amount, 0));
  const agsoftFee = round2(Math.max(0, ggr) * feeRate / 100);
  const netProfit = round2(ggr - agsoftFee - bonus);

  const byGame = new Map();
  const byProvider = new Map();
  const byCategory = new Map();
  const daily = new Map();
  for (const b of bets) {
    const key = dayKey(b.createdAt);
    const d = daily.get(key) || { date: key, bets: 0, wins: 0, ggr: 0, fee: 0, rounds: 0 };
    d.bets = round2(d.bets + b.betAmount); d.wins = round2(d.wins + b.winAmount); d.ggr = round2(d.bets - d.wins); d.fee = round2(Math.max(0, d.ggr) * feeRate / 100); d.rounds += 1;
    daily.set(key, d);
    for (const [map, name] of [[byGame, b.gameId + '|' + b.gameName], [byProvider, b.provider], [byCategory, b.category]]) {
      const row = map.get(name) || { key: name.split('|').pop(), bets: 0, wins: 0, ggr: 0, rounds: 0 };
      row.bets = round2(row.bets + b.betAmount); row.wins = round2(row.wins + b.winAmount); row.ggr = round2(row.bets - row.wins); row.rounds += 1;
      map.set(name, row);
    }
  }
  const withFee = (rows) => rows.map((r) => ({ ...r, fee: round2(Math.max(0, r.ggr) * feeRate / 100) })).sort((a, b) => b.bets - a.bets);

  res.json({
    ok: true,
    data: {
      range: { from: from.toISOString(), to: to.toISOString() },
      summary: {
        rounds: bets.length, totalBet, totalWin, ggr, fee: agsoftFee, agsoftFee, netProfit,
        ngr: netProfit,
        ggrUsd: round2(ggr / usdRate), agsoftFeeUsd: round2(agsoftFee / usdRate), netProfitUsd: round2(netProfit / usdRate),
        deposits, withdrawals, bonus, netCashFlow: round2(deposits - withdrawals - bonus),
        activePlayers: new Set(bets.map((b) => b.playerId)).size,
        feeRate, usdRate, rtp: totalBet > 0 ? round2((totalWin / totalBet) * 100) : 0,
      },
      daily: [...daily.values()].sort((a, b) => a.date.localeCompare(b.date)),
      byGame: withFee([...byGame.values()]),
      byProvider: withFee([...byProvider.values()]),
      byCategory: withFee([...byCategory.values()]),
    },
  });
});

app.get('/api/admin/reports/export.csv', requireAdmin, (req, res) => {
  const s = store.getState();
  const { from, to } = rangeFromQuery(req.query);
  const bets = s.bets.filter((b) => inRange(b.createdAt, from, to));
  const feeRate = Number(s.settings.feeRate) || 0;
  const lines = ['bet_id,round_id,created_at,player_id,player_username,game,provider,category,bet_amount,win_amount,ggr,fee'];
  const esc = (v) => `"${String(v).replace(/"/g, '""')}"`;
  for (const b of bets) {
    const p = s.players.find((x) => x.id === b.playerId);
    const ggr = round2(b.betAmount - b.winAmount);
    lines.push([b.id, b.roundId, b.createdAt, b.playerId, p?.username || '', b.gameName, b.provider, b.category, b.betAmount.toFixed(2), b.winAmount.toFixed(2), ggr.toFixed(2), round2(Math.max(0, ggr) * feeRate / 100).toFixed(2)].map(esc).join(','));
  }
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="agsoft-demo-bets-${from.toISOString().slice(0, 10)}_${to.toISOString().slice(0, 10)}.csv"`);
  res.send(lines.join('\n'));
});

/* --------------------------- brand & banners admin --------------------------- */

const MAX_BRAND_UPLOAD_BYTES = 5 * 1024 * 1024;
const BRAND_MIME_EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };

function safeBrandAssetUrl(value) {
  const s = String(value ?? '').trim();
  if (!s || s.length > 500) return null;
  if (!s.startsWith('/uploads/') && !s.startsWith('/img/')) return null;
  if (s.includes('..') || s.includes('\\') || /[\s"'<>]/.test(s)) return null;
  return s;
}

function adminBrandPayload() {
  const b = store.getState().brand || store.defaultBrand();
  return {
    logo: b.logo || store.DEFAULT_BRAND_LOGO,
    banners: (Array.isArray(b.banners) ? b.banners : []).slice()
      .sort((a, c) => (Number(a.order) || 0) - (Number(c.order) || 0))
      .map((x, i) => ({ ...x, order: Number.isFinite(Number(x.order)) ? Number(x.order) : i })),
  };
}

app.get('/api/admin/brand', requireAdmin, (req, res) => {
  res.json({ ok: true, data: adminBrandPayload() });
});

app.post('/api/admin/brand/upload', requireAdmin, (req, res) => {
  let buf = null;
  const body = req.body;
  if (Buffer.isBuffer(body)) {
    buf = body;
  } else if (body && typeof body === 'object') {
    const raw = String(body.dataUrl || body.data || body.image || body.base64 || '');
    if (raw.startsWith('data:')) {
      const m = /^data:image\/(png|jpe?g|webp);base64,([\s\S]+)$/i.exec(raw);
      if (!m) return res.status(400).json({ ok: false, error: 'unsupported_image_type', message: 'Only PNG, JPEG or WebP images are allowed' });
      buf = Buffer.from(m[2].replace(/\s+/g, ''), 'base64');
    } else if (raw) {
      buf = Buffer.from(raw.replace(/^data:image\/[a-z0-9.+-]+;base64,/i, '').replace(/\s+/g, ''), 'base64');
    }
  }
  if (!buf || !buf.length) return res.status(400).json({ ok: false, error: 'image_required', message: 'Image file is required' });
  if (buf.length > MAX_BRAND_UPLOAD_BYTES) return res.status(413).json({ ok: false, error: 'payload_too_large', message: 'Image must be 5 MB or smaller' });
  const mime = sniffImageMime(buf);
  if (!mime) return res.status(400).json({ ok: false, error: 'unsupported_image_type', message: 'Only PNG, JPEG or WebP images are allowed' });
  const ext = BRAND_MIME_EXT[mime];
  const filename = `brand-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  try {
    const dir = store.ensureUploadsDir();
    fs.writeFileSync(path.join(dir, filename), buf);
  } catch (err) {
    console.error('[brand] upload save failed:', err.message);
    return res.status(500).json({ ok: false, error: 'upload_failed', message: 'Could not save uploaded image' });
  }
  const url = '/uploads/' + filename;
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'brand_upload', `${filename} (${mime}, ${buf.length}b)`);
  store.save();
  res.json({ ok: true, data: { url, filename, mime, size: buf.length } });
});

app.put('/api/admin/brand', requireAdmin, (req, res) => {
  const s = store.getState();
  const current = s.brand || store.defaultBrand();
  const body = req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body : {};
  let logo = current.logo || store.DEFAULT_BRAND_LOGO;
  if (body.logo !== undefined) {
    if (body.logo === '' || body.logo === null) logo = store.DEFAULT_BRAND_LOGO;
    else {
      const safe = safeBrandAssetUrl(body.logo);
      if (!safe) return res.status(400).json({ ok: false, error: 'invalid_logo', message: 'Logo must be an uploaded image or a bundled /img asset' });
      logo = safe;
    }
  }
  let banners = Array.isArray(current.banners) ? current.banners : [];
  if (body.banners !== undefined) {
    if (!Array.isArray(body.banners)) return res.status(400).json({ ok: false, error: 'invalid_banners', message: 'banners must be an array' });
    if (body.banners.length > 20) return res.status(400).json({ ok: false, error: 'too_many_banners', message: 'At most 20 banners are allowed' });
    const seen = new Set();
    banners = [];
    for (let i = 0; i < body.banners.length; i++) {
      const b = body.banners[i];
      if (!b || typeof b !== 'object') return res.status(400).json({ ok: false, error: 'invalid_banner', message: `Banner #${i + 1} is invalid` });
      const image = safeBrandAssetUrl(b.image);
      if (!image) return res.status(400).json({ ok: false, error: 'invalid_banner_image', message: `Banner #${i + 1}: image must be an uploaded image or a bundled /img asset` });
      let id = String(b.id || '').trim().slice(0, 48);
      if (!/^[A-Za-z0-9_-]+$/.test(id) || seen.has(id)) id = 'banner-' + crypto.randomBytes(4).toString('hex');
      seen.add(id);
      const theme = store.BRAND_THEMES.includes(b.theme) ? b.theme : 'gold';
      banners.push({
        id,
        image,
        title: String(b.title ?? '').trim().slice(0, 120),
        href: String(b.href ?? '#/lobby').trim().slice(0, 500) || '#/lobby',
        cta: String(b.cta ?? '').trim().slice(0, 80),
        theme,
        enabled: b.enabled !== false,
        order: i,
      });
    }
  }
  s.brand = { logo, banners };
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'brand_update', `${banners.length} banner(s), logo=${logo}`);
  store.save();
  res.json({ ok: true, data: adminBrandPayload() });
});

app.get('/api/admin/settings', requireAdmin, (req, res) => {
  const cfg = agsoft.getConfig();
  const s = store.getState();
  res.json({
    ok: true,
    data: {
      merchantName: cfg.merchantName,
      merchantCodeMasked: agsoft.maskMerchantCode(cfg.merchantCode),
      secretKeyMasked: agsoft.maskSecret(cfg.secretKey),
      usernameMasked: cfg.username ? cfg.username.slice(0, 4) + '***' : '',
      credentialsPresent: cfg.credentialsPresent,
      feeRate: s.settings.feeRate,
      usdRate: s.settings.usdRate || 125.4564,
      walletMode: s.settings.walletMode,
      currency: s.settings.currency,
      node: s.settings.node,
      nodes: Object.values(agsoft.NODES).map((n) => ({ key: n.key, label: n.label, labelBn: n.labelBn, url: agsoft.nodeUrl(n.key) })),
      adminUrl: cfg.adminUrl,
      contentProcessingType: cfg.contentProcessingType,
      demoMode: DEMO_MODE,
      adminPasswordIsDefault: ADMIN_PASSWORD_IS_DEFAULT,
      minDeposit: s.settings.minDeposit,
      maxWithdraw: s.settings.maxWithdraw,
      maintenance: Boolean(s.settings.maintenance),
      maintenanceMessage: s.settings.maintenanceMessage || '',
      operatorPasswordSet: Boolean(s.settings.operatorPassword),
      provider: liveProbeState(),
      lastSync: s.lastSync || null,
      syncIntervalMs: SYNC_INTERVAL_MS,
      catalogSource: s.meta?.catalogSource || 'demo',
      storeFile: 'data/store.json',
      callbackUrls: callbackUrls(req),
      audit: s.audit.slice(0, 12),
    },
  });
});

app.put('/api/admin/settings', requireSuperAdmin, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const changes = [];
  if (body.agsoftWalletId !== undefined) { s.settings.agsoftWalletId = String(body.agsoftWalletId).trim().slice(0, 40); changes.push('agsoftWalletId=' + s.settings.agsoftWalletId); }
  if (body.agsoftWalletBalanceBdt !== undefined) { const w = Number(body.agsoftWalletBalanceBdt); if (Number.isFinite(w) && w >= 0) { s.settings.agsoftWalletBalanceBdt = round2(w); changes.push('agsoftWalletBalanceBdt=' + s.settings.agsoftWalletBalanceBdt); } }
  if (body.agsoftMinBalanceUsd !== undefined) { const w = Number(body.agsoftMinBalanceUsd); if (Number.isFinite(w) && w >= 0) { s.settings.agsoftMinBalanceUsd = round2(w); changes.push('agsoftMinBalanceUsd=' + s.settings.agsoftMinBalanceUsd); } }
  if (body.agsoftWalletNote !== undefined) { s.settings.agsoftWalletNote = String(body.agsoftWalletNote).slice(0, 300); changes.push('agsoftWalletNote'); }
  if (body.usdRate !== undefined) {
    const u = Number(body.usdRate);
    if (!Number.isFinite(u) || u <= 0 || u > 10000) return res.status(400).json({ ok: false, error: 'invalid_usd_rate' });
    s.settings.usdRate = Math.round(u * 10000) / 10000; changes.push('usdRate=' + s.settings.usdRate);
  }
  if (body.feeRate !== undefined) {
    const f = Number(body.feeRate);
    if (!Number.isFinite(f) || f < 0 || f > 30) return res.status(400).json({ ok: false, error: 'invalid_fee', message: 'Fee rate must be between 0 and 30%' });
    s.settings.feeRate = round2(f); changes.push('feeRate=' + s.settings.feeRate);
  }
  if (body.walletMode !== undefined) {
    if (!['single', 'transfer'].includes(body.walletMode)) return res.status(400).json({ ok: false, error: 'invalid_wallet_mode' });
    s.settings.walletMode = body.walletMode; changes.push('walletMode=' + body.walletMode);
  }
  if (body.node !== undefined) {
    if (!agsoft.NODES[body.node]) return res.status(400).json({ ok: false, error: 'invalid_node' });
    s.settings.node = body.node; agsoft.setNode(body.node); changes.push('node=' + body.node);
  }
  for (const key of ['minDeposit', 'maxWithdraw']) {
    if (body[key] !== undefined) {
      const v = round2(Number(body[key]));
      if (!Number.isFinite(v) || v < 10) return res.status(400).json({ ok: false, error: 'invalid_' + key });
      s.settings[key] = v; changes.push(`${key}=${v}`);
    }
  }
  if (body.maintenance !== undefined) { s.settings.maintenance = Boolean(body.maintenance); changes.push('maintenance=' + s.settings.maintenance); }
  if (body.maintenanceMessage !== undefined) { s.settings.maintenanceMessage = String(body.maintenanceMessage || '').slice(0, 200); changes.push('maintenanceMessage'); }
  if (body.operatorPassword !== undefined && req.adminRole === 'super') {
    const pw = String(body.operatorPassword || '').trim();
    if (pw && pw.length < 6) return res.status(400).json({ ok: false, error: 'weak_password', message: 'Operator password must be at least 6 characters' });
    if (pw) { s.settings.operatorPassword = pw; changes.push('operatorPassword'); }
  }
  if (changes.length) {
    store.addAudit('admin', 'settings_update', changes.join(', '));
    store.save();
  }
  res.json({ ok: true, data: { settings: s.settings, changed: changes } });
});

app.post('/api/admin/provider/probe', requireAdmin, async (req, res) => {
  const probe = await agsoft.probeLive();
  store.addAudit('admin', 'provider_probe', `${probe.node} reachable=${probe.reachable} code=${probe.code} authVerified=${probe.authVerified}`);
  store.save();
  res.json({ ok: true, data: probe });
});

app.post('/api/admin/provider/sync', requireAdmin, async (req, res) => {
  if (DEMO_MODE) {
    return res.status(409).json({
      ok: false, error: 'demo_mode',
      message: 'DEMO_MODE=true — live Agsoft sync is disabled in demo mode. Set DEMO_MODE=false to enable it.',
    });
  }
  const result = await runProviderSync('manual');
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', result.ok ? 'provider_sync_manual' : 'provider_sync_manual_failed',
    result.ok ? `${result.games} games, ${result.providers} providers` : `${result.error || 'failed'}${result.code ? ' code=' + result.code : ''}`);
  store.save();
  res.json({ ok: true, data: result });
});

app.post('/api/admin/reset-demo', requireSuperAdmin, (req, res) => {
  if (!DEMO_MODE) return res.status(403).json({ ok: false, error: 'demo_disabled' });
  store.resetDemo();
  store.addAudit('admin', 'reset_demo', 'Demo dataset reset');
  store.save();
  res.json({ ok: true });
});

/* --------------------------- announcements --------------------------- */

app.get('/api/admin/announcements', requireAdmin, (req, res) => {
  res.json({ ok: true, data: store.getState().announcements });
});

app.post('/api/admin/announcements', requireAdmin, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const message = String(body.message || '').trim().slice(0, 240);
  if (!message) return res.status(400).json({ ok: false, error: 'message_required', message: 'Announcement message is required' });
  const at = nowIso();
  const item = {
    id: store.nextId('AN'), message, messageBn: String(body.messageBn || '').trim().slice(0, 240),
    tone: ['gold', 'violet', 'cyan', 'green', 'red'].includes(body.tone) ? body.tone : 'gold',
    active: body.active !== false, createdAt: at, updatedAt: at, createdBy: req.adminRole === 'operator' ? 'operator' : 'admin',
  };
  s.announcements.unshift(item);
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'announcement_create', item.id + ': ' + message.slice(0, 80));
  store.save();
  res.json({ ok: true, data: item });
});

app.patch('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const item = s.announcements.find((a) => a.id === req.params.id);
  if (!item) return res.status(404).json({ ok: false, error: 'announcement_not_found' });
  const body = req.body || {};
  if (body.message !== undefined) {
    const v = String(body.message).trim().slice(0, 240);
    if (!v) return res.status(400).json({ ok: false, error: 'message_required' });
    item.message = v;
  }
  if (body.messageBn !== undefined) item.messageBn = String(body.messageBn).trim().slice(0, 240);
  if (body.tone !== undefined && ['gold', 'violet', 'cyan', 'green', 'red'].includes(body.tone)) item.tone = body.tone;
  if (typeof body.active === 'boolean') item.active = body.active;
  item.updatedAt = nowIso();
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'announcement_update', item.id + ' active=' + item.active);
  store.save();
  res.json({ ok: true, data: item });
});

app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const before = s.announcements.length;
  s.announcements = s.announcements.filter((a) => a.id !== req.params.id);
  if (s.announcements.length === before) return res.status(404).json({ ok: false, error: 'announcement_not_found' });
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'announcement_delete', req.params.id);
  store.save();
  res.json({ ok: true });
});

/* --------------------------- promotions admin --------------------------- */

app.get('/api/admin/promotions', requireAdmin, (req, res) => {
  const s = store.getState();
  const data = s.promotions.map((p) => ({ ...p, claims: s.promoClaims.filter((c) => c.promoId === p.id).length }));
  res.json({ ok: true, data });
});

function applyPromoFields(promo, body) {
  const changes = [];
  const str = (v, max) => String(v ?? '').trim().slice(0, max);
  if (body.title !== undefined) { const v = str(body.title, 80); if (!v) return { error: 'title_required' }; if (v !== promo.title) { promo.title = v; changes.push('title'); } }
  if (body.titleBn !== undefined) { const v = str(body.titleBn, 100); if (v !== promo.titleBn) { promo.titleBn = v; changes.push('titleBn'); } }
  if (body.desc !== undefined) { const v = str(body.desc, 300); if (v !== promo.desc) { promo.desc = v; changes.push('desc'); } }
  if (body.descBn !== undefined) { const v = str(body.descBn, 300); if (v !== promo.descBn) { promo.descBn = v; changes.push('descBn'); } }
  if (body.bonus !== undefined) { const v = round2(Number(body.bonus)); if (!Number.isFinite(v) || v <= 0) return { error: 'invalid_bonus' }; if (v !== promo.bonus) { promo.bonus = v; changes.push('bonus=' + v); } }
  if (body.wagering !== undefined) { const v = round2(Number(body.wagering)); if (!Number.isFinite(v) || v < 0) return { error: 'invalid_wagering' }; if (v !== promo.wagering) { promo.wagering = v; changes.push('wagering=' + v); } }
  if (body.type !== undefined) { const v = str(body.type, 24) || 'bonus'; if (v !== promo.type) { promo.type = v; changes.push('type'); } }
  if (body.icon !== undefined) { const v = str(body.icon, 8); if (v && v !== promo.icon) { promo.icon = v; changes.push('icon'); } }
  if (Array.isArray(body.gradient) && body.gradient.length >= 2) { promo.gradient = [str(body.gradient[0], 20), str(body.gradient[1], 20)]; changes.push('gradient'); }
  if (body.endsAt !== undefined) { const v = body.endsAt ? new Date(body.endsAt).toISOString() : null; if (v !== promo.endsAt) { promo.endsAt = v; changes.push('endsAt'); } }
  if (typeof body.active === 'boolean' && body.active !== promo.active) { promo.active = body.active; changes.push('active=' + promo.active); }
  return { changes };
}

app.post('/api/admin/promotions', requireAdmin, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const title = String(body.title || '').trim().slice(0, 80);
  if (!title) return res.status(400).json({ ok: false, error: 'title_required', message: 'Title is required' });
  const bonus = round2(Number(body.bonus));
  if (!Number.isFinite(bonus) || bonus <= 0) return res.status(400).json({ ok: false, error: 'invalid_bonus' });
  const promo = {
    id: store.nextId('pr'), title, titleBn: String(body.titleBn || '').trim().slice(0, 100),
    desc: String(body.desc || '').trim().slice(0, 300), descBn: String(body.descBn || '').trim().slice(0, 300),
    bonus, type: String(body.type || 'bonus').trim().slice(0, 24) || 'bonus',
    icon: String(body.icon || '🎁').trim().slice(0, 8) || '🎁',
    gradient: Array.isArray(body.gradient) && body.gradient.length >= 2 ? [String(body.gradient[0]), String(body.gradient[1])] : ['#8b5cf6', '#4c1d95'],
    wagering: Number.isFinite(Number(body.wagering)) ? round2(Number(body.wagering)) : 5,
    endsAt: body.endsAt ? new Date(body.endsAt).toISOString() : null,
    active: body.active !== false, demo: true,
  };
  s.promotions.unshift(promo);
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'promotion_create', `${promo.id} ${promo.title}`);
  store.save();
  res.json({ ok: true, data: promo });
});

app.patch('/api/admin/promotions/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const promo = s.promotions.find((p) => p.id === req.params.id);
  if (!promo) return res.status(404).json({ ok: false, error: 'promotion_not_found' });
  const r = applyPromoFields(promo, req.body || {});
  if (r.error) return res.status(400).json({ ok: false, error: r.error });
  if (r.changes.length) {
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'promotion_update', `${promo.id} ${promo.title}: ${r.changes.join(', ')}`);
    store.save();
  }
  res.json({ ok: true, data: promo });
});

app.delete('/api/admin/promotions/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const before = s.promotions.length;
  s.promotions = s.promotions.filter((p) => p.id !== req.params.id);
  if (s.promotions.length === before) return res.status(404).json({ ok: false, error: 'promotion_not_found' });
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'promotion_delete', req.params.id);
  store.save();
  res.json({ ok: true });
});

/* --------------------------- payment methods admin --------------------------- */

app.get('/api/admin/payment-methods', requireAdmin, (req, res) => {
  res.json({ ok: true, data: store.getState().settings.paymentMethods || [] });
});

app.patch('/api/admin/payment-methods/:id', requireAdmin, (req, res) => {
  const s = store.getState();
  const m = (s.settings.paymentMethods || []).find((x) => x.id === req.params.id);
  if (!m) return res.status(404).json({ ok: false, error: 'method_not_found' });
  const body = req.body || {};
  const changes = [];
  if (typeof body.enabled === 'boolean' && body.enabled !== m.enabled) { m.enabled = body.enabled; changes.push(body.enabled ? 'enabled' : 'disabled'); }
  if (body.accountNumber !== undefined) { const v = String(body.accountNumber).trim().slice(0, 80); if (v !== m.accountNumber) { m.accountNumber = v; changes.push('accountNumber'); } }
  if (body.accountType !== undefined) { const v = String(body.accountType).trim().slice(0, 30); if (v !== m.accountType) { m.accountType = v; changes.push('accountType'); } }
  if (body.instructions !== undefined) { m.instructions = String(body.instructions).trim().slice(0, 300); changes.push('instructions'); }
  for (const key of ['minAmount', 'maxAmount']) {
    if (body[key] !== undefined) {
      const v = round2(Number(body[key]));
      if (!Number.isFinite(v) || v < 1) return res.status(400).json({ ok: false, error: 'invalid_' + key });
      if (v !== m[key]) { m[key] = v; changes.push(`${key}=${v}`); }
    }
  }
  if (m.minAmount > m.maxAmount) return res.status(400).json({ ok: false, error: 'invalid_range', message: 'minAmount cannot exceed maxAmount' });
  for (const key of ['bonusPercent', 'feePercent']) {
    if (body[key] !== undefined) {
      const v = round2(Number(body[key]));
      if (!Number.isFinite(v) || v < 0 || v > 100) return res.status(400).json({ ok: false, error: 'invalid_' + key });
      if (v !== (m[key] || 0)) { m[key] = v; changes.push(`${key}=${v}`); }
    }
  }
  if (changes.length) {
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'payment_method_update', `${m.id} ${m.name}: ${changes.join(', ')}`);
    store.save();
  }
  res.json({ ok: true, data: m });
});

/* --------------------------- bonuses admin --------------------------- */

app.get('/api/admin/bonuses', requireAdmin, (req, res) => {
  const s = store.getState();
  bonuses.ensureBonusState(s);
  res.json({ ok: true, data: { config: s.bonusConfig, stats: bonuses.adminBonusStats(s) } });
});

app.put('/api/admin/bonuses', requireAdmin, (req, res) => {
  const s = store.getState();
  const r = bonuses.updatePrograms(s, req.body || {});
  if (r.error) return res.status(400).json({ ok: false, error: r.error, message: `Invalid bonus config: ${r.error}${r.id ? ' (' + r.id + ')' : ''}` });
  if (r.changes.length) {
    store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'bonus_config_update', r.changes.join(', '));
    store.save();
  }
  res.json({ ok: true, data: { config: s.bonusConfig, changed: r.changes } });
});

app.post('/api/admin/bonuses/grant', requireAdmin, (req, res) => {
  const s = store.getState();
  bonuses.ensureBonusState(s);
  const body = req.body || {};
  const player = s.players.find((p) => p.id === body.playerId || p.username === body.playerId);
  if (!player) return res.status(404).json({ ok: false, error: 'player_not_found', message: 'Player not found' });
  const amount = round2(Number(body.amount));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1000000) return res.status(400).json({ ok: false, error: 'invalid_amount', message: 'Amount must be between 0 and 1,000,000 BDT' });
  const program = String(body.program || 'manual').trim() || 'manual';
  const cfg = s.bonusConfig.programs.find((p) => p.id === program);
  const turnoverX = body.turnoverX !== undefined && body.turnoverX !== '' ? Number(body.turnoverX) : (cfg ? Number(cfg.turnoverX) || 0 : 0);
  if (!Number.isFinite(turnoverX) || turnoverX < 0 || turnoverX > 500) return res.status(400).json({ ok: false, error: 'invalid_turnover', message: 'turnoverX must be between 0 and 500' });
  const validDays = body.validDays !== undefined && body.validDays !== '' ? Number(body.validDays) : (cfg ? Number(cfg.validDays) || 30 : 30);
  if (!Number.isFinite(validDays) || validDays < 1 || validDays > 365) return res.status(400).json({ ok: false, error: 'invalid_validDays', message: 'validDays must be between 1 and 365' });
  const note = String(body.note || '').trim().slice(0, 160) || `Manual bonus grant (${program})`;
  const res1 = bonuses.createGrant(s, player, {
    program, amount, turnoverX, validDays,
    note, method: cfg?.name || 'Manual Bonus', ref: 'MAN-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
    createdBy: req.adminRole === 'operator' ? 'operator' : 'admin', demo: DEMO_MODE,
  });
  if (!res1) return res.status(400).json({ ok: false, error: 'grant_failed' });
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'bonus_manual_grant', `${player.username} ${program} +${amount} BDT (${note})`);
  store.save();
  res.json({ ok: true, data: { grant: res1.grant, transaction: res1.txn, playerBalance: round2(player.balance) } });
});

/* --------------------------- global search + audit --------------------------- */

app.get('/api/admin/search', requireAdmin, (req, res) => {
  const s = store.getState();
  const q = String(req.query.q || '').trim().toLowerCase();
  if (!q) return res.json({ ok: true, data: { players: [], transactions: [], games: [] } });
  const players = s.players.filter((p) => `${p.id} ${p.name} ${p.username} ${p.phone} ${p.email}`.toLowerCase().includes(q)).slice(0, 6).map(adminPlayer);
  const transactions = s.transactions.filter((t) => `${t.id} ${t.ref || ''} ${t.playerId} ${t.method || ''}`.toLowerCase().includes(q)).slice(0, 8).map(withPlayer);
  const games = s.games.filter((g) => `${g.id} ${g.code} ${g.name} ${g.provider}`.toLowerCase().includes(q)).slice(0, 6).map(gamePublic);
  res.json({ ok: true, data: { players, transactions, games } });
});

app.get('/api/admin/agsoft-callbacks', requireAdmin, (req, res) => {
  const s = store.getState();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  res.json({
    ok: true,
    data: {
      callbacks: (s.agsoftCallbacks || []).slice(0, limit),
      total: (s.agsoftCallbacks || []).length,
      processedCount: Object.keys(s.agsoftTxn || {}).length,
      urls: callbackUrls(req),
    },
  });
});

app.get('/api/admin/audit', requireAdmin, (req, res) => {
  const s = store.getState();
  const { search = '', actor = 'all', action = 'all', from = '', to = '', page = 1, limit = 50 } = req.query;
  let rows = [...s.audit];
  const q = String(search).trim().toLowerCase();
  if (q) rows = rows.filter((a) => `${a.id} ${a.actor} ${a.action} ${a.detail}`.toLowerCase().includes(q));
  if (actor !== 'all') rows = rows.filter((a) => a.actor === actor || (actor === 'admin' && a.actor.startsWith('admin')));
  if (action !== 'all') rows = rows.filter((a) => a.action === action);
  if (from) { const f = new Date(from + 'T00:00:00.000Z').getTime(); rows = rows.filter((a) => new Date(a.at).getTime() >= f); }
  if (to) { const t2 = new Date(to + 'T23:59:59.999Z').getTime(); rows = rows.filter((a) => new Date(a.at).getTime() <= t2); }
  const lim = Math.min(Math.max(parseInt(limit, 10) || 50, 1), 200);
  const pg = Math.max(parseInt(page, 10) || 1, 1);
  const actors = [...new Set(s.audit.map((a) => (a.actor.startsWith('admin') ? 'admin' : a.actor.startsWith('operator') ? 'operator' : a.actor === 'system' ? 'system' : 'player')))].sort();
  const actions = [...new Set(s.audit.map((a) => a.action))].sort();
  res.json({ ok: true, data: { entries: rows.slice((pg - 1) * lim, pg * lim), total: rows.length, page: pg, limit: lim, pages: Math.ceil(rows.length / lim) || 1, actors, actions } });
});

/* --------------------------- Agsoft Control hub --------------------------- */

function agsoftNumber(row, keys) {
  if (!row || typeof row !== 'object') return null;
  for (const k of keys) {
    const v = row[k];
    if (v === undefined || v === null || v === '') continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

const RECORD_BET_KEYS = ['betAmount', 'betMoney', 'betGold', 'totalBet', 'stakeAmount', 'stake', 'bet'];
const RECORD_WIN_KEYS = ['winAmount', 'winMoney', 'winGold', 'totalWin', 'payoutAmount', 'payout', 'win'];
const CASH_AMOUNT_KEYS = ['amount', 'transactionAmount', 'changeAmount', 'cashAmount'];

function summarizeAgsoftRecords(list) {
  const rows = Array.isArray(list) ? list : [];
  let bet = 0, win = 0, matchedBet = 0, matchedWin = 0;
  for (const r of rows) {
    const b = agsoftNumber(r, RECORD_BET_KEYS);
    const w = agsoftNumber(r, RECORD_WIN_KEYS);
    if (b !== null) { bet += b; matchedBet += 1; }
    if (w !== null) { win += w; matchedWin += 1; }
  }
  const hasAmounts = matchedBet > 0 || matchedWin > 0;
  return {
    rows: rows.length,
    hasAmounts,
    totalBet: hasAmounts ? round2(bet) : null,
    totalWin: hasAmounts ? round2(win) : null,
    ggr: hasAmounts ? round2(bet - win) : null,
  };
}

function summarizeAgsoftCash(list) {
  const rows = Array.isArray(list) ? list : [];
  let deposit = 0, withdraw = 0, depositCount = 0, withdrawCount = 0;
  for (const r of rows) {
    const amt = agsoftNumber(r, CASH_AMOUNT_KEYS);
    if (amt === null) continue;
    const type = String(r?.type ?? r?.transactionType ?? r?.changeType ?? r?.direction ?? '').toLowerCase();
    const isWithdraw = /withdraw|out|debit|minus/.test(type);
    const isDeposit = /deposit|in|credit|plus/.test(type);
    if (isWithdraw) { withdraw += Math.abs(amt); withdrawCount += 1; }
    else if (isDeposit) { deposit += Math.abs(amt); depositCount += 1; }
  }
  return {
    rows: rows.length,
    depositCount, withdrawCount,
    totalDeposit: round2(deposit),
    totalWithdraw: round2(withdraw),
  };
}

function agsoftHubStatus() {
  const cfg = agsoft.getConfig();
  const s = store.getState();
  const probe = liveProbeState();
  return {
    checkedAt: nowIso(),
    mode: effectiveMode(),
    demoMode: DEMO_MODE,
    credentialsPresent: cfg.credentialsPresent,
    node: s.settings.node,
    nodeUrl: agsoft.nodeUrl(s.settings.node),
    nodes: Object.values(agsoft.NODES).map((n) => ({ key: n.key, label: n.label, labelBn: n.labelBn, url: agsoft.nodeUrl(n.key) })),
    provider: probe,
    lastSync: s.lastSync || null,
    adminUrl: cfg.adminUrl || 'https://pre-admin.agsoftgames.com',
  };
}

function agsoftMerchantProfile() {
  const cfg = agsoft.getConfig();
  const s = store.getState();
  return {
    merchantName: cfg.merchantName,
    merchantCodeMasked: agsoft.maskMerchantCode(cfg.merchantCode),
    credentialsPresent: cfg.credentialsPresent,
    feeRate: s.settings.feeRate,
    walletMode: s.settings.walletMode,
    currency: s.settings.currency || CURRENCY,
    contentProcessingType: cfg.contentProcessingType,
    adminUrl: cfg.adminUrl || 'https://pre-admin.agsoftgames.com',
  };
}

function agsoftProviderBetLimits() {
  const s = store.getState();
  return (s.settings && s.settings.providerBetLimits && typeof s.settings.providerBetLimits === 'object') ? s.settings.providerBetLimits : {};
}

app.get('/api/admin/agsoft/overview', requireAdmin, (req, res) => {
  const s = store.getState();
  res.json({
    ok: true,
    data: {
      status: agsoftHubStatus(),
      merchant: agsoftMerchantProfile(),
      providerBetLimits: agsoftProviderBetLimits(),
      callbackUrls: callbackUrls(req),
      callbackCount: (s.agsoftCallbacks || []).length,
      processedCount: Object.keys(s.agsoftTxn || {}).length,
      gamesTotal: s.games.length,
      agsoftGamesTotal: s.games.filter((g) => g.source === 'agsoft').length,
      lastProbe: liveProbeState(),
      settlementWallet: {
        walletId: s.settings.agsoftWalletId || '5785',
        balanceBdt: Number(s.settings.agsoftWalletBalanceBdt ?? 9614.825),
        minBalanceUsd: Number(s.settings.agsoftMinBalanceUsd ?? 50),
        usdRate: Number(s.settings.usdRate) || 125.4564,
        note: s.settings.agsoftWalletNote || 'Agsoft Merchant Game Wallet (Business-Type 1, BDT) — ৬% GGR ফি ও সেটেলমেন্ট এখান থেকেই কাটে।',
      },
    },
  });
});

app.post('/api/admin/agsoft/probe', requireAdmin, async (req, res) => {
  const probe = await agsoft.probeLive();
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'agsoft_control_probe',
    `${probe.node} reachable=${probe.reachable} code=${probe.code} authVerified=${probe.authVerified}`);
  store.save();
  res.json({ ok: true, data: { probe, status: agsoftHubStatus() } });
});

app.get('/api/admin/agsoft/wallet', requireAdmin, async (req, res) => {
  const cfg = agsoft.getConfig();
  const s = store.getState();
  const playerParam = String(req.query.playerId || '').trim();
  // Live Agsoft cashBalance is keyed by playerId. Without one, try the merchant code as the
  // wallet owner; if Agsoft rejects it we report that honestly instead of inventing a balance.
  const target = playerParam || cfg.merchantCode || '';
  const targetKind = playerParam ? 'player' : 'merchant';
  if (!target) {
    return res.json({ ok: true, data: { available: false, targetKind, target: '', error: 'missing_credentials', message: 'Agsoft credentials / player ID are not configured' } });
  }
  let result;
  try {
    result = await agsoft.cashBalance(target, s.settings.currency || CURRENCY);
  } catch (err) {
    result = { ok: false, live: false, error: 'request_failed', code: null, msg: err?.message || String(err), data: null };
  }
  const payload = {
    available: Boolean(result && result.ok),
    targetKind,
    targetMasked: targetKind === 'merchant' ? agsoft.maskMerchantCode(target) : target,
    checkedAt: nowIso(),
    ok: Boolean(result && result.ok),
    live: Boolean(result && result.live),
    code: result?.code ?? null,
    msg: result?.msg || result?.error || '',
    data: result?.data ?? null,
    node: result?.node || s.settings.node,
  };
  if (!payload.available) {
    payload.error = result?.error || 'agsoft_cash_balance_unavailable';
    payload.message = payload.msg || 'Agsoft did not return a wallet balance';
  }
  res.json({ ok: true, data: payload });
});

app.get('/api/admin/agsoft/records', requireAdmin, async (req, res) => {
  const pageNum = Math.max(parseInt(req.query.pageNum, 10) || 1, 1);
  const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 25, 1), 100);
  const startTime = String(req.query.startTime || '').trim() || undefined;
  const endTime = String(req.query.endTime || '').trim() || undefined;
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);
  const dash = computeDashboard({ days });
  const local = {
    days,
    rounds: dash.totals.rounds,
    totalBet: dash.totals.totalBet,
    totalWin: dash.totals.totalWin,
    ggr: dash.totals.ggr,
    ngr: dash.totals.ngr,
    fee: dash.totals.fee,
    feeRate: dash.feeRate,
    providers: dash.providers,
    topGames: dash.topGames,
  };
  let result;
  try {
    result = await agsoft.listRecords({ pageNum, pageSize, startTime, endTime, sort: 'DESC' });
  } catch (err) {
    result = { ok: false, live: false, error: 'request_failed', code: null, msg: err?.message || String(err), data: null };
  }
  const parsed = agsoft.extractAgsoftList(result?.data);
  const summary = summarizeAgsoftRecords(parsed.list);
  res.json({
    ok: true,
    data: {
      available: Boolean(result && result.ok),
      code: result?.code ?? null,
      msg: result?.msg || result?.error || '',
      error: result && result.ok ? null : (result?.error || 'agsoft_records_unavailable'),
      node: result?.node || store.getState().settings.node,
      pageNum: parsed.pageNum ?? pageNum,
      pageSize: parsed.pageSize ?? pageSize,
      total: parsed.total,
      records: parsed.list,
      summary,
      local,
    },
  });
});

app.get('/api/admin/agsoft/cash-transactions', requireAdmin, async (req, res) => {
  const pageNum = Math.max(parseInt(req.query.pageNum, 10) || 1, 1);
  const pageSize = Math.min(Math.max(parseInt(req.query.pageSize, 10) || 25, 1), 100);
  const startTime = String(req.query.startTime || '').trim() || undefined;
  const endTime = String(req.query.endTime || '').trim() || undefined;
  let result;
  try {
    result = await agsoft.cashTransaction({ pageNum, pageSize, startTime, endTime, sort: 'DESC' });
  } catch (err) {
    result = { ok: false, live: false, error: 'request_failed', code: null, msg: err?.message || String(err), data: null };
  }
  const parsed = agsoft.extractAgsoftList(result?.data);
  res.json({
    ok: true,
    data: {
      available: Boolean(result && result.ok),
      code: result?.code ?? null,
      msg: result?.msg || result?.error || '',
      error: result && result.ok ? null : (result?.error || 'agsoft_cash_transaction_unavailable'),
      node: result?.node || store.getState().settings.node,
      pageNum: parsed.pageNum ?? pageNum,
      pageSize: parsed.pageSize ?? pageSize,
      total: parsed.total,
      transactions: parsed.list,
      summary: summarizeAgsoftCash(parsed.list),
    },
  });
});

app.post('/api/admin/agsoft/force-logout', requireAdmin, async (req, res) => {
  const playerId = String(req.body?.playerId || '').trim().slice(0, 80);
  if (!playerId) return res.status(400).json({ ok: false, error: 'player_id_required', message: 'Player ID is required' });
  let result;
  try {
    result = await agsoft.forceLogout(playerId);
  } catch (err) {
    result = { ok: false, live: false, error: 'request_failed', code: null, msg: err?.message || String(err), data: null };
  }
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'agsoft_force_logout',
    `${playerId} → ${result.ok ? 'ok' : (result.code || result.error || 'failed')}`);
  store.save();
  res.json({
    ok: true,
    data: {
      playerId,
      success: Boolean(result.ok),
      live: Boolean(result.live),
      code: result.code ?? null,
      msg: result.msg || result.error || '',
      node: result.node || store.getState().settings.node,
      data: result.data ?? null,
    },
  });
});

app.get('/api/admin/agsoft/games', requireAdmin, (req, res) => {
  const s = store.getState();
  const q = String(req.query.search || '').trim().toLowerCase();
  const provider = String(req.query.provider || 'all');
  let games = s.games.filter((g) => g.source === 'agsoft').map((g) => gamePublic(g));
  if (q) games = games.filter((g) => `${g.name} ${g.nameBn || ''} ${g.provider} ${g.code} ${g.category}`.toLowerCase().includes(q));
  if (provider !== 'all') games = games.filter((g) => g.provider === provider);
  games.sort((a, b) => a.sort - b.sort);
  const providers = [...new Set(s.games.filter((g) => g.source === 'agsoft').map((g) => g.provider))].sort();
  res.json({
    ok: true,
    data: {
      games,
      total: games.length,
      agsoftTotal: s.games.filter((g) => g.source === 'agsoft').length,
      providers,
      providerBetLimits: agsoftProviderBetLimits(),
      demoMode: DEMO_MODE,
    },
  });
});

app.post('/api/admin/agsoft/bet-limits', requireAdmin, (req, res) => {
  const s = store.getState();
  const body = req.body || {};
  const provider = String(body.provider || '').trim();
  if (!provider) return res.status(400).json({ ok: false, error: 'provider_required', message: 'Provider is required' });
  const minBet = round2(Number(body.minBet));
  const maxBet = round2(Number(body.maxBet));
  if (!Number.isFinite(minBet) || minBet < 0.5) return res.status(400).json({ ok: false, error: 'invalid_min_bet', message: 'minBet must be at least 0.5' });
  if (!Number.isFinite(maxBet) || maxBet < 1) return res.status(400).json({ ok: false, error: 'invalid_max_bet', message: 'maxBet must be at least 1' });
  if (minBet > maxBet) return res.status(400).json({ ok: false, error: 'invalid_bet_range', message: 'minBet cannot exceed maxBet' });
  if (!s.settings.providerBetLimits || typeof s.settings.providerBetLimits !== 'object') s.settings.providerBetLimits = {};
  s.settings.providerBetLimits[provider] = { minBet, maxBet, updatedAt: nowIso(), updatedBy: req.adminRole === 'operator' ? 'operator' : 'admin' };
  let changed = 0;
  for (const g of s.games) {
    if (g.provider !== provider) continue;
    const curMin = g.minBet ?? 10;
    const curMax = g.maxBet ?? 5000;
    if (curMin !== minBet || curMax !== maxBet) { g.minBet = minBet; g.maxBet = maxBet; changed += 1; }
  }
  store.addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'agsoft_provider_bet_limits',
    `${provider}: ${minBet}–${maxBet} BDT (${changed} game(s) updated)`);
  store.save();
  res.json({ ok: true, data: { provider, minBet, maxBet, changed, providerBetLimits: agsoftProviderBetLimits() } });
});

app.get('/api/admin/agsoft/callbacks', requireAdmin, (req, res) => {
  const s = store.getState();
  const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
  res.json({
    ok: true,
    data: {
      callbacks: (s.agsoftCallbacks || []).slice(0, limit),
      total: (s.agsoftCallbacks || []).length,
      processedCount: Object.keys(s.agsoftTxn || {}).length,
      urls: callbackUrls(req),
    },
  });
});

/* --------------------------- startup --------------------------- */

store.initStore();
agsoft.setNode(store.getState().settings.node);

const server = listen(handler, PORT, () => {
  console.log(`[server] BigWin1CR running at http://localhost:${PORT}  (admin: http://localhost:${PORT}/admin)`);
  console.log(`[server] mode=${effectiveMode()} (DEMO_MODE=${DEMO_MODE}) node=${store.getState().settings.node} feeRate=${store.getState().settings.feeRate}%`);
  if (ADMIN_PASSWORD_IS_DEFAULT) console.warn('[server] WARNING: ADMIN_PASSWORD is the default "admin123" — change it in .env before exposing this app.');
  // Background probe of the real Agsoft API; never blocks startup.
  agsoft.probeLive().then((p) => {
    console.log(`[agsoft] probe node=${p.node} url=${p.nodeUrl} reachable=${p.reachable} http=${p.httpStatus} code=${p.code} authVerified=${p.authVerified} (${p.detail})`);
  }).catch((e) => console.warn('[agsoft] probe failed:', e.message));

  // Live catalog sync: startup (non-blocking) + periodic interval, only when DEMO_MODE=false.
  if (!DEMO_MODE) {
    runProviderSync('startup').then((r) => {
      console.log(r.ok
        ? `[agsoft] catalog sync ok: ${r.games} games, ${r.providers} providers, ${r.categories} categories (${r.pages} page(s), node=${r.node})`
        : `[agsoft] catalog sync failed: ${r.error || 'error'}${r.code ? ' code=' + r.code : ''} ${r.msg || ''} — existing catalog kept`);
    });
    const syncTimer = setInterval(() => {
      if (DEMO_MODE) return;
      runProviderSync('interval').then((r) => {
        if (r.ok) console.log(`[agsoft] catalog sync ok (interval): ${r.games} games, ${r.providers} providers`);
        else console.warn(`[agsoft] catalog sync failed (interval): ${r.error || 'error'}${r.code ? ' code=' + r.code : ''} — existing catalog kept`);
      });
    }, SYNC_INTERVAL_MS);
    if (typeof syncTimer.unref === 'function') syncTimer.unref();
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') console.error(`[server] Port ${PORT} is already in use. Set PORT in .env to another port.`);
  else console.error('[server] listen error:', err.message);
  process.exit(1);
});

process.on('SIGINT', () => { server.close(() => process.exit(0)); });
process.on('SIGTERM', () => { server.close(() => process.exit(0)); });
