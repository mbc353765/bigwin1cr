/**
 * Local JSON persistence for admin/demo state (agsoft-app/data/store.json).
 * Actions such as approving a withdrawal, blocking a player or toggling a game are written
 * synchronously so they survive a restart.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import crypto from 'node:crypto';
import { APP_ROOT, envBool, envNum } from './env.js';
import { buildSeed, buildGames, POPULAR_DEFAULT } from './seed.js';
import * as agsoft from '../provider/agsoft.js';
import { ensureVip } from './vip.js';
import { ensureBonusState } from './bonuses.js';

// AGSOFT_DATA_DIR lets tests / fresh verification runs use an isolated store directory.
function dataDir() {
  return process.env.AGSOFT_DATA_DIR ? path.resolve(process.env.AGSOFT_DATA_DIR) : path.join(APP_ROOT, 'data');
}
function storeFile() {
  return path.join(dataDir(), 'store.json');
}
const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

let state = null;

function ensureDir() {
  const dir = dataDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function writeStore(obj) {
  ensureDir();
  const json = JSON.stringify(obj, null, 2);
  const file = storeFile();
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, json, 'utf8');
  try {
    fs.renameSync(tmp, file);
  } catch {
    // Some network mounts do not support rename-over-existing; fall back to a direct write.
    fs.writeFileSync(file, json, 'utf8');
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
  }
}

export const BRAND_THEMES = ['gold', 'violet', 'pink', 'orange', 'green', 'emerald'];
export const DEFAULT_BRAND_LOGO = '/img/home/brand-logo.webp';
export function defaultBrand() {
  return {
    logo: DEFAULT_BRAND_LOGO,
    banners: [
      {
        id: 'banner-newyear-2027', image: '/img/home/hero-newyear-2027.webp', title: 'নতুন বছরে ২০২৭',
        href: '#/deposit', cta: 'ডিপোজিট করুন', theme: 'gold', enabled: true, order: 0,
      },
      {
        id: 'banner-brand-logo', image: '/img/home/hero-brand-logo.webp', title: 'BigWin1CR',
        href: '#/promotions', cta: 'প্রোমোশন দেখুন', theme: 'violet', enabled: true, order: 1,
      },
    ],
  };
}
function normalizeBrand(raw) {
  const def = defaultBrand();
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return def;
  const out = { logo: typeof raw.logo === 'string' && raw.logo.trim() ? raw.logo.trim() : def.logo, banners: [] };
  if (!Array.isArray(raw.banners)) { out.banners = def.banners; return out; }
  const seen = new Set();
  raw.banners.forEach((b, i) => {
    if (!b || typeof b !== 'object' || typeof b.image !== 'string' || !b.image.trim()) return;
    let id = String(b.id || '').trim().slice(0, 48);
    if (!/^[A-Za-z0-9_-]+$/.test(id) || seen.has(id)) id = 'banner-' + crypto.randomBytes(4).toString('hex');
    seen.add(id);
    out.banners.push({
      id,
      image: b.image.trim().slice(0, 500),
      title: String(b.title ?? '').trim().slice(0, 120),
      href: String(b.href ?? '#/lobby').trim().slice(0, 500) || '#/lobby',
      cta: String(b.cta ?? '').trim().slice(0, 80),
      theme: BRAND_THEMES.includes(b.theme) ? b.theme : 'gold',
      enabled: b.enabled !== false,
      order: Number.isFinite(Number(b.order)) ? Number(b.order) : i,
    });
  });
  return out;
}

function normalize(s) {
  s.meta ||= { version: 1, seededAt: new Date().toISOString(), demo: true };
  s.settings ||= {};
  if (!s.brand || typeof s.brand !== 'object' || Array.isArray(s.brand)) { s.brand = defaultBrand(); s.meta.migrated = true; }
  else s.brand = normalizeBrand(s.brand);
  s.settings.node ||= envBool('AGSOFT_NODE_FROM_ENV', false) ? 'asia' : agsoft.getConfig().node;
  if (!agsoft.NODES[s.settings.node]) s.settings.node = 'asia';
  if (s.settings.feeRate === undefined) s.settings.feeRate = envNum('AGSOFT_FEE_RATE', 6);
  if (!s.settings.walletMode) s.settings.walletMode = agsoft.getConfig().walletMode;
  if (!s.settings.currency) s.settings.currency = 'BDT';
  if (!s.settings.operatorPassword) s.settings.operatorPassword = 'operator123';
  if (s.settings.maintenance === undefined) s.settings.maintenance = false;
  for (const k of ['players', 'games', 'transactions', 'bets', 'promotions', 'promoClaims', 'sessions', 'audit', 'announcements']) {
    if (!Array.isArray(s[k])) s[k] = [];
  }
  if (!Array.isArray(s.liveProviders)) s.liveProviders = [];
  if (!Array.isArray(s.liveCategories)) s.liveCategories = [];
  if (s.lastSync === undefined) s.lastSync = null;
  // Agsoft single-wallet callbacks: processed transaction map (idempotency) + recent callback log.
  if (!s.agsoftTxn || typeof s.agsoftTxn !== 'object' || Array.isArray(s.agsoftTxn)) s.agsoftTxn = {};
  if (!Array.isArray(s.agsoftCallbacks)) s.agsoftCallbacks = [];
  // Per-player limits, notes and tags (added later; defaults keep older stores working).
  for (const p of s.players) {
    if (!p.limits || typeof p.limits !== 'object') {
      p.limits = { minDeposit: 100, maxDeposit: 500000, minWithdraw: 200, maxWithdraw: 50000, dailyWithdrawLimit: 100000 };
    } else {
      p.limits.minDeposit ??= 100;
      p.limits.maxDeposit ??= 500000;
      p.limits.minWithdraw ??= 200;
      p.limits.maxWithdraw ??= s.settings.maxWithdraw ?? 50000;
      p.limits.dailyWithdrawLimit ??= 100000;
    }
    if (!Array.isArray(p.notes)) p.notes = [];
    if (!Array.isArray(p.tags)) p.tags = [];
  }
  // Default demo payment methods (Baji9-style deposit/withdraw pages read these).
  const DEFAULT_METHODS = [
    { id: 'bkash', name: 'bKash', nameBn: 'বিকাশ', icon: '📱', color: '#e2136e', accountType: 'Personal', accountNumber: '01712-345678', minAmount: 100, maxAmount: 50000, bonusPercent: 5, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo bKash number, then submit the form. Demo only — no real money.' },
    { id: 'nagad', name: 'Nagad', nameBn: 'নগদ', icon: '💳', color: '#f6921e', accountType: 'Personal', accountNumber: '01823-456789', minAmount: 100, maxAmount: 50000, bonusPercent: 4, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo Nagad number, then submit the form. Demo only.' },
    { id: 'rocket', name: 'Rocket', nameBn: 'রকেট', icon: '🚀', color: '#8c3494', accountType: 'Personal', accountNumber: '01934-567890', minAmount: 100, maxAmount: 30000, bonusPercent: 3, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo Rocket number, then submit the form. Demo only.' },
    { id: 'usdt', name: 'USDT-TRC20', nameBn: 'ইউএসডিটি', icon: '🪙', color: '#26a17b', accountType: 'TRC20', accountNumber: 'TDEMO9xKp2Qw7Lm3Rt5Yz8Bn4Vc6', minAmount: 500, maxAmount: 200000, bonusPercent: 6, feePercent: 0, enabled: true, instructions: 'Send USDT (TRC20) to the demo wallet address. Demo only — never send real funds.' },
  ];
  if (!Array.isArray(s.settings.paymentMethods) || !s.settings.paymentMethods.length) {
    s.settings.paymentMethods = DEFAULT_METHODS.map((m) => ({ ...m }));
    s.meta.migrated = true;
  } else {
    for (const d of DEFAULT_METHODS) {
      if (!s.settings.paymentMethods.some((m) => m.id === d.id)) { s.settings.paymentMethods.push({ ...d }); s.meta.migrated = true; }
    }
  }
  // A default broadcast announcement so the player lobby banner has demo content.
  if (!s.meta.announcementsSeeded) {
    if (!s.announcements.length) {
      s.announcements.push({
        id: 'AN1', message: '🎉 Weekend Tournament — ৳1,00,000 prize pool across slots & crash games!',
        messageBn: '🎉 উইকেন্ড টুর্নামেন্ট — স্লট ও ক্র্যাশ গেমে ৳১,০০,০০০ প্রাইজ পুল!',
        tone: 'gold', active: true, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), createdBy: 'system',
      });
    }
    s.meta.announcementsSeeded = true;
    s.meta.migrated = true;
  }
  // Migration: older store files had no `popular` flag. Apply defaults once (then the admin owns the flags).
  if (!s.meta.popularMigrated) {
    for (const g of s.games) {
      if (typeof g.popular !== 'boolean') g.popular = POPULAR_DEFAULT.has(g.name);
      if (g.name === 'Super Ace' && g.provider === 'JILI') { g.popular = true; g.enabled = true; }
    }
    s.meta.popularMigrated = true;
    s.meta.migrated = true;
  }
  // Migration: DEMO mode exposes the full bundled Agsoft catalog (server/ag-catalog.json).
  // Existing stores (old 51-game demo or a previous live sync) keep players, balances,
  // transactions, settings, promotions, VIP/bonus state and admin game edits; missing
  // catalog games are appended enabled with their real bundled cover. No duplicate codes.
  const demoMode = envBool('DEMO_MODE', true);
  const liveCatalog = s.meta.catalogSource === 'agsoft' || s.games.some((g) => g.source === 'agsoft');
  if (!liveCatalog || demoMode) {
    const catalogGames = buildGames();
    const catalogCodes = new Set(catalogGames.map((g) => String(g.code).toLowerCase()));
    const provNorm = (p) => {
      const k = String(p || '').trim().toLowerCase();
      return k === 'pragmatic' ? 'pragmatic play' : k;
    };
    const byCode = new Map();
    for (const g of s.games) {
      const key = String(g.code || '').toLowerCase();
      if (key && !byCode.has(key)) byCode.set(key, g);
    }
    const legacyByName = new Map();
    for (const g of s.games) {
      if (g.source === 'agsoft') continue;
      const key = String(g.name || '').trim().toLowerCase() + '|' + provNorm(g.provider);
      if (!legacyByName.has(key)) legacyByName.set(key, g);
    }
    const usedIds = new Set(s.games.map((g) => g.id));
    let maxSort = s.games.reduce((m, g) => Math.max(m, Number(g.sort) || 0), 0);
    let added = 0;
    let migrated = 0;
    for (const cg of catalogGames) {
      const codeKey = String(cg.code).toLowerCase();
      let existing = byCode.get(codeKey);
      if (!existing) {
        const candidate = legacyByName.get(String(cg.name || '').trim().toLowerCase() + '|' + provNorm(cg.provider));
        if (candidate && !catalogCodes.has(String(candidate.code || '').toLowerCase())) existing = candidate;
      }
      if (existing) {
        const oldCode = String(existing.code || '');
        if (oldCode.toLowerCase() !== codeKey) {
          byCode.delete(oldCode.toLowerCase());
          existing.code = cg.code;
          migrated += 1;
        }
        existing.name = cg.name;
        if (!existing.nameBn) existing.nameBn = cg.nameBn || cg.name;
        existing.provider = cg.provider;
        existing.providerCode = cg.providerCode;
        existing.category = cg.category;
        if (!existing.image) existing.image = cg.image || null;
        if (!existing.icon) existing.icon = cg.icon;
        if (!existing.gradient) existing.gradient = cg.gradient;
        if (existing.rtp == null) existing.rtp = cg.rtp;
        if (!existing.volatility) existing.volatility = cg.volatility;
        if (existing.enabled === undefined) existing.enabled = cg.enabled !== false;
        if (typeof existing.popular !== 'boolean') existing.popular = Boolean(cg.popular);
        if (existing.sort == null) existing.sort = cg.sort;
        if (existing.demo === undefined) existing.demo = true;
        byCode.set(codeKey, existing);
      } else {
        let id = cg.id;
        if (usedIds.has(id)) {
          let n = s.games.length + added + 1;
          while (usedIds.has('g' + String(n).padStart(3, '0'))) n += 1;
          id = 'g' + String(n).padStart(3, '0');
        }
        usedIds.add(id);
        maxSort += 10;
        const sort = cg.code === 'SUPER_ACE' ? 1 : (cg.sort && cg.sort < 10 ? cg.sort : maxSort);
        const game = { ...cg, id, sort, image: cg.image || null, enabled: cg.enabled !== false };
        s.games.push(game);
        byCode.set(codeKey, game);
        added += 1;
      }
    }
    if (added || migrated) s.meta.migrated = true;
  }
  // Migration: expand JILI Popular section from the bundled catalog (one-time).
  if (!s.meta.popularJiliV2 && Array.isArray(s.games)) {
    try {
      const catPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ag-catalog.json');
      const cat = JSON.parse(fs.readFileSync(catPath, 'utf8'));
      const popCodes = new Set((Array.isArray(cat) ? cat : []).filter((g) => g.providerName === 'JILI' && g.popular).map((g) => String(g.code).toLowerCase()));
      for (const g of s.games) {
        if (g.provider === 'JILI' && popCodes.has(String(g.code || '').toLowerCase())) g.popular = true;
      }
      s.meta.popularJiliV2 = true;
      s.meta.migrated = true;
    } catch { /* ignore */ }
  }
  // VIP config + claim state (LV666-style levels & tasks).
  if (ensureVip(s)) s.meta.migrated = true;
  // LV666-style bonus programs + grants/referrals/sign-in state (defaults merged, old stores migrated).
  ensureBonusState(s);
  return s;
}

export function initStore() {
  ensureDir();
  let loaded = null;
  const file = storeFile();
  if (fs.existsSync(file)) {
    try {
      loaded = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      // Corrupt store: keep a backup copy and reseed rather than crashing.
      try {
        const backup = file.replace(/\.json$/, '.corrupt-' + Date.now() + '.json');
        fs.copyFileSync(file, backup);
      } catch { /* ignore */ }
      console.warn('[store] store.json could not be parsed, reseeding demo data:', err.message);
    }
  }
  if (!loaded || !loaded.players || !loaded.games) {
    loaded = buildSeed(new Date());
    writeStore(loaded);
    console.log('[store] seeded demo dataset ->', file);
  } else {
    console.log('[store] loaded', file);
  }
  state = normalize(loaded);
  agsoft.setNode(state.settings.node);
  if (state.meta.migrated) { delete state.meta.migrated; writeStore(state); }
  pruneSessions();
  return state;
}

export function getState() {
  if (!state) initStore();
  return state;
}

export function save() {
  if (!state) return;
  writeStore(state);
}

export function resetDemo() {
  state = normalize(buildSeed(new Date()));
  agsoft.setNode(state.settings.node);
  save();
  return state;
}

export function addAudit(actor, action, detail = '') {
  const s = getState();
  s.audit.unshift({ id: 'AU' + crypto.randomBytes(4).toString('hex'), at: new Date().toISOString(), actor, action, detail });
  s.audit = s.audit.slice(0, 300);
}

export function nextId(prefix) {
  return prefix + crypto.randomBytes(4).toString('hex').toUpperCase();
}

/* ----------------------------- sessions ----------------------------- */

export function createSession({ role, playerId = null, label = '', adminRole = null }) {
  const s = getState();
  const token = crypto.randomBytes(32).toString('hex');
  s.sessions.push({ token, role, playerId, label, adminRole, createdAt: new Date().toISOString(), expiresAt: new Date(Date.now() + SESSION_TTL_MS).toISOString() });
  s.sessions = s.sessions.slice(-200);
  save();
  return token;
}

export function findSession(token) {
  if (!token) return null;
  const s = getState();
  const sess = s.sessions.find((x) => x.token === token);
  if (!sess) return null;
  if (new Date(sess.expiresAt).getTime() < Date.now()) return null;
  return sess;
}

export function destroySession(token) {
  if (!token) return;
  const s = getState();
  const before = s.sessions.length;
  s.sessions = s.sessions.filter((x) => x.token !== token);
  if (s.sessions.length !== before) save();
}

function pruneSessions() {
  const now = Date.now();
  const before = state.sessions.length;
  state.sessions = state.sessions.filter((x) => new Date(x.expiresAt).getTime() > now);
  if (state.sessions.length !== before) writeStore(state);
}

export function storeFilePath() {
  return storeFile();
}

export function uploadsDir() {
  return path.join(dataDir(), 'uploads');
}

export function ensureUploadsDir() {
  const dir = uploadsDir();
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return dir;
}
