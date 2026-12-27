/**
 * LV555-style 10-level VIP system (V1–V10) + VIP tasks + admin management.
 * Zero dependencies. Levels are derived from real lifetime deposits + lifetime bets
 * on every request (never stored on the player); claims are persisted in
 * s.vipClaims / s.vipProgress.
 *
 * Default ladder (matches the lv555.game reference table):
 *   V1  0 / 0 / 0        V2  300 / 3,000 / 15      V3  500 / 5,000 / 25
 *   V4  700 / 7,000 / 40 V5  1,000 / 10,000 / 50   V6  2,000 / 20,000 / 75
 *   V7  3,000 / 30,000 / 120  V8  5,000 / 50,000 / 180
 *   V9  7,000 / 70,000 / 250  V10 10,000 / 100,000 / 350
 *   (reqDeposit / reqBet / levelUpBonus)
 * Both cumulative deposit AND cumulative bet thresholds must be met to reach a level.
 * Crown tiers: V1–V2 silver/grey, V3–V5 gold/bronze, V6–V8 silver/blue, V9–V10 violet.
 * Weekly bonus resets Monday 00:00 Asia/Dhaka; monthly bonus resets on the 1st.
 */
import crypto from 'node:crypto';

export const VIP_POINTS_RATE = 100; // 1 VIP point per ৳100 wagered
export const VIP_SCHEMA_VERSION = 2;
export const TASK_TYPES = ['daily', 'weekly', 'level'];
export const TASK_METRICS = ['turnover', 'deposit', 'bets', 'gameRounds'];
export const CLAIM_KINDS = ['task', 'level_up', 'level_gift', 'weekly', 'monthly'];

const DH_OFFSET_MS = 6 * 3600 * 1000; // Asia/Dhaka (UTC+6), matches the rest of the app
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clampPct = (v) => Math.max(0, Math.min(100, Math.round((Number(v) || 0) * 10) / 10));

/* ------------------------------ defaults ------------------------------ */

const TIERS = {
  silver: {
    tier: 'silver', tierName: 'Silver', tierNameBn: 'সিলভার',
    color: '#c7ccd8', color2: '#5b6475', gradient: ['#eef1f7', '#8a94a8'],
  },
  gold: {
    tier: 'gold', tierName: 'Gold', tierNameBn: 'গোল্ড',
    color: '#f3b25c', color2: '#8a4b0f', gradient: ['#ffd98a', '#d97706'],
  },
  blue: {
    tier: 'blue', tierName: 'Blue', tierNameBn: 'ব্লু',
    color: '#a9c8f5', color2: '#2f5fa8', gradient: ['#d7e8ff', '#4f8fe0'],
  },
  violet: {
    tier: 'violet', tierName: 'Violet', tierNameBn: 'ভায়োলেট',
    color: '#b98cff', color2: '#5b2ca6', gradient: ['#e0c9ff', '#7c3aed'],
  },
};

// [code, reqDeposit, reqBet, levelUpBonus, weeklyBonus, monthlyBonus, cashbackPct, dailyWithdrawLimit, birthdayBonus, withdrawalPriority, withdrawalPriorityBn, personalManager, tierKey, nameBn]
const LEVEL_SEED = [
  ['V1', 0, 0, 0, 10, 30, 0.3, 25000, 0, 'Standard', 'স্ট্যান্ডার্ড', false, 'silver', 'ভিআইপি ১'],
  ['V2', 300, 3000, 15, 20, 60, 0.35, 30000, 300, 'Standard', 'স্ট্যান্ডার্ড', false, 'silver', 'ভিআইপি ২'],
  ['V3', 500, 5000, 25, 30, 90, 0.45, 40000, 500, 'Fast', 'ফাস্ট', false, 'gold', 'ভিআইপি ৩'],
  ['V4', 700, 7000, 40, 45, 130, 0.55, 50000, 800, 'Fast', 'ফাস্ট', false, 'gold', 'ভিআইপি ৪'],
  ['V5', 1000, 10000, 50, 60, 180, 0.65, 75000, 1000, 'Fast', 'ফাস্ট', false, 'gold', 'ভিআইপি ৫'],
  ['V6', 2000, 20000, 75, 90, 260, 0.75, 100000, 1500, 'Faster', 'ফাস্টার', false, 'blue', 'ভিআইপি ৬'],
  ['V7', 3000, 30000, 120, 130, 380, 0.85, 150000, 2000, 'Faster', 'ফাস্টার', false, 'blue', 'ভিআইপি ৭'],
  ['V8', 5000, 50000, 180, 180, 520, 0.95, 200000, 3000, 'Faster', 'ফাস্টার', true, 'blue', 'ভিআইপি ৮'],
  ['V9', 7000, 70000, 250, 250, 720, 1.05, 300000, 5000, 'Fastest', 'ফাস্টেস্ট', true, 'violet', 'ভিআইপি ৯'],
  ['V10', 10000, 100000, 350, 350, 1000, 1.2, 500000, 8000, 'Fastest', 'ফাস্টেস্ট', true, 'violet', 'ভিআইপি ১০'],
];

function buildLevel(seed, index) {
  const [code, reqDeposit, reqBet, levelUpBonus, weeklyBonus, monthlyBonus, cashbackPct, dailyWithdrawLimit, birthdayBonus, withdrawalPriority, withdrawalPriorityBn, personalManager, tierKey, nameBn] = seed;
  const t = TIERS[tierKey] || TIERS.silver;
  const prev = index > 0 ? LEVEL_SEED[index - 1][0] : null;
  const perks = [];
  const perksBn = [];
  if (index === 0) {
    perks.push('Starting VIP level — start earning rewards');
    perksBn.push('শুরুর ভিআইপি লেভেল — রিওয়ার্ড আর্জন শুরু করুন');
  } else {
    perks.push(`Everything in ${prev}`);
    perksBn.push(`${prev}-এর সব সুবিধা`);
  }
  perks.push(`${cashbackPct}% weekly cashback`);
  perksBn.push(`সাপ্তাহিক ${cashbackPct}% ক্যাশব্যাক`);
  if (weeklyBonus > 0) { perks.push(`৳${weeklyBonus} weekly bonus`); perksBn.push(`সাপ্তাহিক ৳${weeklyBonus} বোনাস`); }
  if (monthlyBonus > 0) { perks.push(`৳${monthlyBonus} monthly bonus`); perksBn.push(`মাসিক ৳${monthlyBonus} বোনাস`); }
  if (levelUpBonus > 0) { perks.push(`৳${levelUpBonus} level-up bonus`); perksBn.push(`৳${levelUpBonus} লেভেল-আপ বোনাস`); }
  if (birthdayBonus > 0) { perks.push(`Birthday bonus ৳${birthdayBonus}`); perksBn.push(`জন্মদিন বোনাস ৳${birthdayBonus}`); }
  perks.push(`Daily withdrawal limit ৳${dailyWithdrawLimit.toLocaleString('en-US')}`);
  perksBn.push(`দৈনিক উইথড্র লিমিট ৳${dailyWithdrawLimit.toLocaleString('en-US')}`);
  perks.push(`${withdrawalPriority} withdrawal priority`);
  perksBn.push(`${withdrawalPriorityBn} উইথড্র প্রায়োরিটি`);
  if (personalManager) { perks.push('Dedicated personal manager'); perksBn.push('ডেডিকেটেড পার্সোনাল ম্যানেজার'); }

  return {
    id: 'v' + (index + 1),
    code,
    name: 'VIP ' + (index + 1),
    nameBn,
    icon: '👑',
    tier: t.tier,
    tierName: t.tierName,
    tierNameBn: t.tierNameBn,
    reqDeposit,
    reqBet,
    keepTurnover: 0,
    levelUpBonus,
    weeklyBonus,
    monthlyBonus,
    cashbackPct,
    dailyWithdrawLimit,
    birthdayBonus,
    withdrawalPriority,
    withdrawalPriorityBn,
    personalManager,
    color: t.color,
    color2: t.color2,
    gradient: [...t.gradient],
    perks,
    perksBn,
  };
}

export function defaultVipLevels() {
  return LEVEL_SEED.map(buildLevel);
}

export function defaultVipTasks() {
  return [
    { id: 'vt_daily_bet_1000', title: 'Bet ৳1,000 today', titleBn: 'আজ ৳১,০০০ বেট করুন', type: 'daily', metric: 'turnover', provider: '', target: 1000, reward: 20, icon: '🎯', enabled: true },
    { id: 'vt_daily_deposit_500', title: 'Deposit ৳500 today', titleBn: 'আজ ৳৫০০ ডিপোজিট করুন', type: 'daily', metric: 'deposit', provider: '', target: 500, reward: 10, icon: '💳', enabled: true },
    { id: 'vt_daily_jili_5', title: 'Play 5 rounds of JILI', titleBn: 'JILI-তে ৫ রাউন্ড খেলুন', type: 'daily', metric: 'gameRounds', provider: 'JILI', target: 5, reward: 15, icon: '🎰', enabled: true },
    { id: 'vt_weekly_turnover_25000', title: 'Weekly turnover ৳25,000', titleBn: 'সাপ্তাহিক টার্নওভার ৳২৫,০০০', type: 'weekly', metric: 'turnover', provider: '', target: 25000, reward: 200, icon: '🏆', enabled: true },
    { id: 'vt_weekly_deposit_3000', title: 'Deposit ৳3,000 this week', titleBn: 'এই সপ্তাহে ৳৩,০০০ ডিপোজিট', type: 'weekly', metric: 'deposit', provider: '', target: 3000, reward: 50, icon: '💰', enabled: true },
    { id: 'vt_weekly_bets_50', title: 'Play 50 rounds this week', titleBn: 'এই সপ্তাহে ৫০ রাউন্ড খেলুন', type: 'weekly', metric: 'bets', provider: '', target: 50, reward: 40, icon: '🎲', enabled: true },
    { id: 'vt_level_silver', title: 'Reach V3 — ৳5,000 monthly turnover', titleBn: 'V3 লেভেল — ৳৫,০০০ মাসিক টার্নওভার', type: 'level', metric: 'turnover', provider: '', target: 5000, reward: 100, icon: '👑', enabled: true },
  ];
}

export function defaultVipConfig() {
  return {
    version: VIP_SCHEMA_VERSION,
    levels: defaultVipLevels(),
    tasks: defaultVipTasks(),
    pointsRate: VIP_POINTS_RATE,
    updatedAt: new Date().toISOString(),
  };
}

/* ------------------------------ normalisation ------------------------------ */

const NUMERIC_LEVEL_FIELDS = ['reqDeposit', 'reqBet', 'keepTurnover', 'levelUpBonus', 'weeklyBonus', 'monthlyBonus', 'cashbackPct', 'dailyWithdrawLimit', 'birthdayBonus'];

function normalizeTaskInPlace(t) {
  let changed = false;
  if (typeof t.title !== 'string' || !t.title.trim()) { t.title = String(t.title || 'VIP Task').slice(0, 100); changed = true; }
  if (typeof t.titleBn !== 'string') { t.titleBn = ''; changed = true; }
  if (!TASK_TYPES.includes(t.type)) { t.type = 'daily'; changed = true; }
  if (!TASK_METRICS.includes(t.metric)) { t.metric = 'turnover'; changed = true; }
  if (typeof t.provider !== 'string') { t.provider = ''; changed = true; }
  if (!Number.isFinite(Number(t.target)) || Number(t.target) <= 0) { t.target = 1; changed = true; }
  if (!Number.isFinite(Number(t.reward)) || Number(t.reward) < 0) { t.reward = 0; changed = true; }
  if (typeof t.icon !== 'string' || !t.icon) { t.icon = '🎯'; changed = true; }
  if (typeof t.enabled !== 'boolean') { t.enabled = true; changed = true; }
  return changed;
}

function normalizeLevelInPlace(l, def) {
  let changed = false;
  if (!l || typeof l !== 'object' || Array.isArray(l)) return true;
  for (const [k, v] of Object.entries(def)) {
    if (l[k] === undefined || l[k] === null) { l[k] = Array.isArray(v) ? [...v] : v; changed = true; }
  }
  for (const key of NUMERIC_LEVEL_FIELDS) {
    const v = Number(l[key]);
    if (!Number.isFinite(v) || v < 0) { l[key] = num(def[key]); changed = true; }
    else if (v !== l[key]) { l[key] = v; changed = true; }
  }
  if (String(l.code).toUpperCase() !== def.code) { l.code = def.code; changed = true; }
  if (String(l.id).toLowerCase() !== def.id) { l.id = def.id; changed = true; }
  return changed;
}

/** Ensure s.vip / s.vipClaims / s.vipProgress exist (called from store.normalize + seed). */
export function ensureVip(s) {
  let changed = false;
  const def = defaultVipConfig();
  if (!s.vip || typeof s.vip !== 'object' || Array.isArray(s.vip)) {
    s.vip = def;
    changed = true;
  } else {
    const cur = s.vip;
    const hasNewSchema = Array.isArray(cur.levels) && cur.levels.length === 10
      && def.levels.every((dl) => cur.levels.some((l) => l && (String(l.code || '').toUpperCase() === dl.code || String(l.id || '').toLowerCase() === dl.id) && l.reqDeposit !== undefined && l.reqBet !== undefined));
    if (!hasNewSchema) {
      // Migrate the legacy Bronze..Diamond 5-level ladder (or anything incomplete) to V1..V10.
      cur.levels = def.levels.map((l) => ({ ...l, gradient: [...l.gradient], perks: [...l.perks], perksBn: [...l.perksBn] }));
      cur.version = VIP_SCHEMA_VERSION;
      changed = true;
    } else {
      const byCode = new Map(cur.levels.filter((l) => l && l.code).map((l) => [String(l.code).toUpperCase(), l]));
      const byId = new Map(cur.levels.filter((l) => l && l.id).map((l) => [String(l.id).toLowerCase(), l]));
      const out = [];
      for (const dl of def.levels) {
        const found = byCode.get(dl.code) || byId.get(dl.id);
        if (!found) { out.push({ ...dl, gradient: [...dl.gradient], perks: [...dl.perks], perksBn: [...dl.perksBn] }); changed = true; continue; }
        if (normalizeLevelInPlace(found, dl)) changed = true;
        out.push(found);
      }
      if (cur.levels.length !== out.length) changed = true;
      cur.levels = out;
      if (cur.version !== VIP_SCHEMA_VERSION) { cur.version = VIP_SCHEMA_VERSION; changed = true; }
    }
    if (!Array.isArray(cur.tasks)) {
      cur.tasks = def.tasks;
      changed = true;
    } else {
      let dropped = false;
      const clean = [];
      for (const t of cur.tasks) {
        if (!t || typeof t !== 'object' || !t.id) { dropped = true; continue; }
        if (normalizeTaskInPlace(t)) changed = true;
        clean.push(t);
      }
      if (dropped) { cur.tasks = clean; changed = true; }
    }
    if (!Number.isFinite(Number(cur.pointsRate)) || Number(cur.pointsRate) <= 0) {
      cur.pointsRate = VIP_POINTS_RATE;
      changed = true;
    }
    if (!cur.updatedAt) { cur.updatedAt = new Date().toISOString(); changed = true; }
  }
  if (!Array.isArray(s.vipClaims)) { s.vipClaims = []; changed = true; }
  if (!s.vipProgress || typeof s.vipProgress !== 'object' || Array.isArray(s.vipProgress)) { s.vipProgress = {}; changed = true; }
  return changed;
}

/* ------------------------------ date helpers (Asia/Dhaka) ------------------------------ */

export function dhakaDayKey(ts) {
  return new Date(ts + DH_OFFSET_MS).toISOString().slice(0, 10);
}
export function dhakaMonthKey(ts) {
  return new Date(ts + DH_OFFSET_MS).toISOString().slice(0, 7);
}
export function dhakaWeekKey(ts) {
  const d = new Date(ts + DH_OFFSET_MS);
  const sinceMonday = (d.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - sinceMonday));
  return monday.toISOString().slice(0, 10);
}
function nextWeekResetIso(nowMs) {
  const weekKey = dhakaWeekKey(nowMs);
  const [y, m, d] = weekKey.split('-').map(Number);
  const mondayMs = Date.UTC(y, m - 1, d) - DH_OFFSET_MS;
  return new Date(mondayMs + 7 * 86400000).toISOString();
}
function nextMonthResetIso(nowMs) {
  const [y, m] = dhakaMonthKey(nowMs).split('-').map(Number);
  const nextMonthMs = Date.UTC(y, m, 1) - DH_OFFSET_MS;
  return new Date(nextMonthMs).toISOString();
}

/* ------------------------------ player computation ------------------------------ */

function sortedLevels(cfg) {
  const order = new Map(LEVEL_SEED.map((row, i) => [row[0], i]));
  return [...(cfg.levels || [])].sort((a, b) => {
    const ai = order.has(String(a.code || '').toUpperCase()) ? order.get(String(a.code || '').toUpperCase()) : 99;
    const bi = order.has(String(b.code || '').toUpperCase()) ? order.get(String(b.code || '').toUpperCase()) : 99;
    if (ai !== bi) return ai - bi;
    return num(a.reqDeposit) - num(b.reqDeposit);
  });
}

export function publicLevel(l) {
  return {
    id: l.id,
    code: l.code,
    name: l.name,
    nameBn: l.nameBn || '',
    icon: l.icon || '👑',
    tier: l.tier || 'silver',
    tierName: l.tierName || 'Silver',
    tierNameBn: l.tierNameBn || '',
    reqDeposit: num(l.reqDeposit),
    reqBet: num(l.reqBet),
    keepTurnover: num(l.keepTurnover),
    levelUpBonus: num(l.levelUpBonus),
    weeklyBonus: num(l.weeklyBonus),
    monthlyBonus: num(l.monthlyBonus),
    cashbackPct: num(l.cashbackPct),
    dailyWithdrawLimit: num(l.dailyWithdrawLimit),
    birthdayBonus: num(l.birthdayBonus),
    withdrawalPriority: l.withdrawalPriority || 'Standard',
    withdrawalPriorityBn: l.withdrawalPriorityBn || '',
    personalManager: Boolean(l.personalManager),
    color: l.color || '#f3b25c',
    color2: l.color2 || '#8a4b0f',
    gradient: Array.isArray(l.gradient) ? l.gradient : [l.color || '#f3b25c', l.color2 || '#8a4b0f'],
    perks: Array.isArray(l.perks) ? l.perks : [],
    perksBn: Array.isArray(l.perksBn) ? l.perksBn : [],
  };
}

/**
 * Collect a player's wager rows from the existing store shape.
 * Uses s.bets (demo spins + Agsoft wallet callbacks); falls back to legacy
 * s.transactions rows of type 'bet' when no bet rows exist for the player.
 */
export function collectPlayerWagers(s, playerId) {
  const rows = [];
  for (const b of s.bets || []) {
    if (!b || b.playerId !== playerId) continue;
    rows.push({
      amount: num(b.betAmount),
      ts: Date.parse(b.createdAt),
      provider: String(b.provider || ''),
      gameName: String(b.gameName || ''),
    });
  }
  if (!rows.length) {
    for (const t of s.transactions || []) {
      if (!t || t.playerId !== playerId || t.type !== 'bet') continue;
      if (t.status === 'pending' || t.status === 'rejected') continue;
      rows.push({
        amount: num(t.amount),
        ts: Date.parse(t.createdAt),
        provider: String(t.provider || ''),
        gameName: String(t.method || ''),
      });
    }
  }
  return rows;
}

/** Completed deposit rows for a player (lifetime cumulative deposit total). */
export function collectPlayerDeposits(s, playerId) {
  const rows = [];
  for (const t of s.transactions || []) {
    if (!t || t.playerId !== playerId || t.type !== 'deposit' || t.status !== 'completed') continue;
    rows.push({ amount: num(t.amount), ts: Date.parse(t.createdAt) });
  }
  return rows;
}

function playerClaimsOf(s, playerId) {
  return (s.vipClaims || []).filter((c) => c && c.playerId === playerId);
}

export function computeVipStatus(s, player, nowMs = Date.now()) {
  const cfg = s.vip || defaultVipConfig();
  const levels = sortedLevels(cfg);
  const monthKey = dhakaMonthKey(nowMs);
  const weekKey = dhakaWeekKey(nowMs);
  const pointsRate = Number(cfg.pointsRate) > 0 ? Number(cfg.pointsRate) : VIP_POINTS_RATE;
  const wagers = collectPlayerWagers(s, player.id);
  const deposits = collectPlayerDeposits(s, player.id);

  let monthlyTurnover = 0;
  let totalTurnover = 0;
  let totalBets = 0;
  for (const w of wagers) {
    totalTurnover += w.amount;
    totalBets += 1;
    if (Number.isFinite(w.ts) && dhakaMonthKey(w.ts) === monthKey) monthlyTurnover += w.amount;
  }
  totalTurnover = round2(totalTurnover);
  monthlyTurnover = round2(monthlyTurnover);
  const depositTotal = round2(deposits.reduce((a, d) => a + d.amount, 0));
  const betTotal = totalTurnover;

  let levelIndex = 0;
  for (let i = 0; i < levels.length; i += 1) {
    const l = levels[i];
    if (depositTotal >= num(l.reqDeposit) && betTotal >= num(l.reqBet)) levelIndex = i;
  }
  const level = levels[levelIndex] || levels[0];
  const nextRaw = levels[levelIndex + 1] || null;

  const nextLevel = nextRaw
    ? (() => {
      const reqDeposit = num(nextRaw.reqDeposit);
      const reqBet = num(nextRaw.reqBet);
      const remainingDeposit = Math.max(0, round2(reqDeposit - depositTotal));
      const remainingBet = Math.max(0, round2(reqBet - betTotal));
      const depositPct = reqDeposit > 0 ? clampPct((depositTotal / reqDeposit) * 100) : 100;
      const betPct = reqBet > 0 ? clampPct((betTotal / reqBet) * 100) : 100;
      return {
        id: nextRaw.id,
        code: nextRaw.code,
        name: nextRaw.name,
        nameBn: nextRaw.nameBn || '',
        tier: nextRaw.tier || 'silver',
        color: nextRaw.color || '#f3b25c',
        color2: nextRaw.color2 || '#8a4b0f',
        reqDeposit,
        reqBet,
        levelUpBonus: num(nextRaw.levelUpBonus),
        weeklyBonus: num(nextRaw.weeklyBonus),
        monthlyBonus: num(nextRaw.monthlyBonus),
        remainingDeposit,
        remainingBet,
        depositPct,
        betPct,
        pct: Math.min(depositPct, betPct),
      };
    })()
    : null;

  const totalPoints = Math.floor(betTotal / pointsRate);
  const monthlyPoints = Math.floor(monthlyTurnover / pointsRate);

  const playerClaims = playerClaimsOf(s, player.id);
  const claimedLevelIds = new Set(
    playerClaims
      .filter((c) => (c.kind === 'level_up' || c.kind === 'level_gift') && c.levelId)
      .map((c) => c.levelId),
  );
  const claimableBonuses = [];
  for (let i = 0; i <= levelIndex && i < levels.length; i += 1) {
    const l = levels[i];
    const amount = round2(num(l.levelUpBonus));
    if (amount > 0 && !claimedLevelIds.has(l.id)) {
      claimableBonuses.push({
        levelId: l.id,
        code: l.code,
        name: l.name,
        nameBn: l.nameBn || '',
        amount,
        kind: 'level_up',
        periodKey: 'L:' + l.id,
      });
    }
  }
  const claimableTotal = round2(claimableBonuses.reduce((a, b) => a + b.amount, 0));
  const giftClaim = playerClaims.find((c) => (c.kind === 'level_up' || c.kind === 'level_gift') && c.levelId === level.id);
  const levelGift = {
    levelId: level.id,
    levelCode: level.code,
    levelName: level.name,
    levelNameBn: level.nameBn || '',
    amount: claimableTotal,
    eligible: claimableBonuses.length > 0,
    claimed: claimableBonuses.length === 0 && Boolean(giftClaim),
    claimedAt: giftClaim?.claimedAt || null,
    claimable: claimableBonuses.length > 0,
  };

  const weeklyPeriodKey = 'W:' + weekKey;
  const weeklyClaim = playerClaims.find((c) => c.kind === 'weekly' && c.periodKey === weeklyPeriodKey);
  const weeklyAmount = round2(num(level.weeklyBonus));
  const weekly = {
    levelId: level.id,
    levelCode: level.code,
    levelName: level.name,
    levelNameBn: level.nameBn || '',
    amount: weeklyAmount,
    pct: round2(num(level.cashbackPct)),
    periodKey: weeklyPeriodKey,
    weekKey,
    eligible: weeklyAmount > 0,
    claimed: Boolean(weeklyClaim),
    claimedAt: weeklyClaim?.claimedAt || null,
    claimable: weeklyAmount > 0 && !weeklyClaim,
    nextReset: nextWeekResetIso(nowMs),
  };

  const monthlyPeriodKey = 'M:' + monthKey;
  const monthlyClaim = playerClaims.find((c) => c.kind === 'monthly' && c.periodKey === monthlyPeriodKey);
  const monthlyAmount = round2(num(level.monthlyBonus));
  const monthly = {
    levelId: level.id,
    levelCode: level.code,
    levelName: level.name,
    levelNameBn: level.nameBn || '',
    amount: monthlyAmount,
    pct: round2(num(level.cashbackPct)),
    periodKey: monthlyPeriodKey,
    monthKey,
    eligible: monthlyAmount > 0,
    claimed: Boolean(monthlyClaim),
    claimedAt: monthlyClaim?.claimedAt || null,
    claimable: monthlyAmount > 0 && !monthlyClaim,
    nextReset: nextMonthResetIso(nowMs),
  };

  const progress = nextLevel
    ? {
      current: betTotal,
      target: nextLevel.reqBet,
      remaining: nextLevel.remainingBet,
      pct: nextLevel.betPct,
      nextLevelId: nextLevel.id,
      nextLevelCode: nextLevel.code,
      nextLevelName: nextLevel.name,
      nextLevelNameBn: nextLevel.nameBn,
      pointsRemaining: Math.ceil(nextLevel.remainingBet / pointsRate),
    }
    : {
      current: betTotal,
      target: betTotal,
      remaining: 0,
      pct: 100,
      nextLevelId: null,
      nextLevelCode: null,
      nextLevelName: null,
      nextLevelNameBn: null,
      pointsRemaining: 0,
    };

  const sortedClaims = playerClaims
    .slice()
    .sort((a, b) => String(b.claimedAt || '').localeCompare(String(a.claimedAt || '')))
    .slice(0, 100);

  const publicCurrent = publicLevel(level);
  const legacyStatus = {
    player: { id: player.id, name: player.name, username: player.username, balance: round2(player.balance) },
    levelId: level.id,
    levelCode: level.code,
    levelName: level.name,
    levelNameBn: level.nameBn || '',
    levelIndex,
    level: publicCurrent,
    nextLevel: nextRaw ? publicLevel(nextRaw) : null,
    nextLevelInfo: nextLevel,
    points: totalPoints,
    monthlyPoints,
    pointsRate,
    monthlyTurnover,
    totalTurnover: betTotal,
    depositTotal,
    betTotal,
    totalBets,
    progress,
    keep: { required: 0, current: monthlyTurnover, ok: true, shortfall: 0 },
    levelGift,
    claimableBonuses,
    claimableTotal,
    weekly,
    monthly,
    monthKey,
    weekKey,
    claims: sortedClaims,
  };

  return {
    ...legacyStatus,
    playerSummary: legacyStatus.player,
  };
}

function periodForTask(task, nowMs) {
  if (task.type === 'daily') {
    const dayKey = dhakaDayKey(nowMs);
    return { kind: 'day', dayKey, key: `D:${dayKey}`, label: 'Today / আজ', labelEn: 'Today' };
  }
  if (task.type === 'weekly') {
    const weekKey = dhakaWeekKey(nowMs);
    return { kind: 'week', weekKey, key: `W:${weekKey}`, label: 'This week / এই সপ্তাহ', labelEn: 'This week' };
  }
  const monthKey = dhakaMonthKey(nowMs);
  return { kind: 'month', monthKey, key: `M:${monthKey}`, label: 'This month / এই মাস', labelEn: 'This month' };
}

function inPeriod(ts, period) {
  if (!Number.isFinite(ts)) return false;
  if (period.kind === 'day') return dhakaDayKey(ts) === period.dayKey;
  if (period.kind === 'week') return dhakaWeekKey(ts) === period.weekKey;
  return dhakaMonthKey(ts) === period.monthKey;
}

function taskProgress(task, wagers, deposits, period) {
  const wantProvider = String(task.provider || '').trim().toLowerCase();
  const matchesProvider = (w) => !wantProvider || w.provider.toLowerCase() === wantProvider;
  if (task.metric === 'deposit') {
    return deposits.reduce((a, d) => a + (inPeriod(d.ts, period) ? d.amount : 0), 0);
  }
  if (task.metric === 'turnover') {
    return wagers.reduce((a, w) => a + (inPeriod(w.ts, period) && matchesProvider(w) ? w.amount : 0), 0);
  }
  // bets / gameRounds
  return wagers.reduce((a, w) => a + (inPeriod(w.ts, period) && matchesProvider(w) ? 1 : 0), 0);
}

export function computeVipTasks(s, player, nowMs = Date.now()) {
  const cfg = s.vip || defaultVipConfig();
  const wagers = collectPlayerWagers(s, player.id);
  const deposits = collectPlayerDeposits(s, player.id);
  const playerClaims = playerClaimsOf(s, player.id);

  return (cfg.tasks || []).filter((t) => t && t.enabled).map((t) => {
    const period = periodForTask(t, nowMs);
    const rawProgress = taskProgress(t, wagers, deposits, period);
    const target = Math.max(1, num(t.target));
    const isCount = t.metric === 'bets' || t.metric === 'gameRounds';
    const progress = isCount ? Math.floor(rawProgress) : round2(rawProgress);
    const claimedRecord = playerClaims.find((c) => c.kind === 'task' && c.taskId === t.id && c.periodKey === period.key);
    const completed = progress >= target;
    return {
      ...t,
      target,
      reward: round2(num(t.reward)),
      provider: t.provider || '',
      periodKey: period.key,
      periodLabel: period.label,
      periodLabelEn: period.labelEn,
      progress,
      pct: clampPct((progress / target) * 100),
      completed,
      claimed: Boolean(claimedRecord),
      claimedAt: claimedRecord?.claimedAt || null,
      claimable: completed && !claimedRecord,
    };
  });
}

export function vipPayload(s, player, nowMs = Date.now()) {
  const cfg = s.vip || defaultVipConfig();
  const status = computeVipStatus(s, player, nowMs);
  const tasks = computeVipTasks(s, player, nowMs);
  const levels = sortedLevels(cfg).map(publicLevel);
  const playerData = {
    id: player.id,
    name: player.name,
    username: player.username,
    balance: round2(player.balance),
    levelId: status.levelId,
    levelCode: status.levelCode,
    levelIndex: status.levelIndex,
    levelName: status.levelName,
    levelNameBn: status.levelNameBn,
    level: status.level,
    depositTotal: status.depositTotal,
    betTotal: status.betTotal,
    totalTurnover: status.totalTurnover,
    monthlyTurnover: status.monthlyTurnover,
    totalBets: status.totalBets,
    points: status.points,
    monthlyPoints: status.monthlyPoints,
    pointsRate: status.pointsRate,
    nextLevel: status.nextLevelInfo,
    claimableBonuses: status.claimableBonuses,
    claimableTotal: status.claimableTotal,
    weekly: status.weekly,
    monthly: status.monthly,
    tasks,
    claims: status.claims,
  };
  return {
    levels,
    player: playerData,
    tasks,
    status,
    claims: status.claims,
    pointsRate: status.pointsRate,
    monthKey: status.monthKey,
    weekKey: status.weekKey,
    updatedAt: cfg.updatedAt || null,
    serverTime: new Date(nowMs).toISOString(),
  };
}

/* ------------------------------ claim persistence helpers ------------------------------ */

function markProgress(s, playerId, patch) {
  if (!s.vipProgress || typeof s.vipProgress !== 'object' || Array.isArray(s.vipProgress)) s.vipProgress = {};
  const rec = s.vipProgress[playerId] && typeof s.vipProgress[playerId] === 'object' ? s.vipProgress[playerId] : {};
  rec.tasks ||= {};
  rec.gifts ||= {};
  const at = patch.at || new Date().toISOString();
  if (patch.taskId && patch.periodKey) rec.tasks[patch.taskId] = patch.periodKey;
  if (patch.giftLevelId) rec.gifts[patch.giftLevelId] = at;
  if (patch.weeklyPeriodKey) rec.weekly = patch.weeklyPeriodKey;
  if (patch.monthlyPeriodKey) rec.monthly = patch.monthlyPeriodKey;
  rec.updatedAt = at;
  s.vipProgress[playerId] = rec;
}

/* ------------------------------ admin validation ------------------------------ */

function validateLevelsUpdate(currentLevels, body) {
  const input = Array.isArray(body) ? body : Array.isArray(body?.levels) ? body.levels : null;
  if (!input || !input.length) return { error: 'levels_required', message: 'levels[] is required' };
  const def = defaultVipLevels();
  const byId = new Map();
  const byCode = new Map();
  for (const l of currentLevels) {
    if (!l) continue;
    const copy = { ...l };
    if (copy.id) byId.set(String(copy.id).toLowerCase(), copy);
    if (copy.code) byCode.set(String(copy.code).toUpperCase(), copy);
  }
  // Make sure every default level is present even if current config was incomplete.
  for (const dl of def) {
    if (!byId.has(dl.id) && !byCode.has(dl.code)) {
      const copy = { ...dl, gradient: [...dl.gradient], perks: [...dl.perks], perksBn: [...dl.perksBn] };
      byId.set(dl.id, copy);
      byCode.set(dl.code, copy);
    }
  }
  const numericLimits = {
    reqDeposit: 1e12, reqBet: 1e12, keepTurnover: 1e12,
    levelUpBonus: 1e9, weeklyBonus: 1e9, monthlyBonus: 1e9,
    cashbackPct: 100, dailyWithdrawLimit: 1e9, birthdayBonus: 1e9,
  };
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return { error: 'invalid_level', message: 'Each level must be an object' };
    const keyId = raw.id !== undefined ? String(raw.id).toLowerCase() : '';
    const keyCode = raw.code !== undefined ? String(raw.code).toUpperCase() : '';
    const cur = (keyId && byId.get(keyId)) || (keyCode && byCode.get(keyCode)) || null;
    if (!cur) return { error: 'unknown_level', message: `Unknown level: ${String(raw.id || raw.code || '').slice(0, 30)}` };
    for (const [key, max] of Object.entries(numericLimits)) {
      if (raw[key] === undefined) continue;
      const v = Number(raw[key]);
      if (!Number.isFinite(v) || v < 0) return { error: 'invalid_' + key, message: `${key} must be a number ≥ 0` };
      if (v > max) return { error: 'invalid_' + key, message: `${key} must be ≤ ${max}` };
      cur[key] = round2(v);
    }
  }
  const next = def.map((dl) => byId.get(dl.id) || byCode.get(dl.code)).filter(Boolean);
  if (next.length !== def.length) return { error: 'levels_incomplete', message: 'All 10 VIP levels V1..V10 are required' };
  if (num(next[0].reqDeposit) !== 0 || num(next[0].reqBet) !== 0) {
    return { error: 'invalid_v1', message: 'V1 reqDeposit and reqBet must stay 0 (starting level)' };
  }
  for (let i = 1; i < next.length; i += 1) {
    const prev = next[i - 1];
    const cur = next[i];
    if (num(cur.reqDeposit) < num(prev.reqDeposit) || num(cur.reqBet) < num(prev.reqBet)
      || (num(cur.reqDeposit) === num(prev.reqDeposit) && num(cur.reqBet) === num(prev.reqBet))) {
      return { error: 'invalid_threshold_order', message: `${cur.code} thresholds must be greater than or equal to ${prev.code} and at least one must increase` };
    }
  }
  return { levels: next };
}

function applyTaskInput(target, body, { requireAll }) {
  const b = body && typeof body === 'object' ? body : {};
  const out = { ...target };
  if (requireAll || b.title !== undefined) {
    const title = String(b.title ?? out.title ?? '').trim();
    if (!title) return { error: 'title_required', message: 'Task title is required' };
    if (title.length > 100) return { error: 'title_too_long', message: 'Task title is too long (max 100)' };
    out.title = title;
  }
  if (b.titleBn !== undefined) out.titleBn = String(b.titleBn ?? '').trim().slice(0, 100);
  if (requireAll || b.type !== undefined) {
    const type = String(b.type ?? out.type ?? '').trim();
    if (!TASK_TYPES.includes(type)) return { error: 'invalid_type', message: `type must be one of ${TASK_TYPES.join(', ')}` };
    out.type = type;
  }
  if (requireAll || b.metric !== undefined) {
    const metric = String(b.metric ?? out.metric ?? '').trim();
    if (!TASK_METRICS.includes(metric)) return { error: 'invalid_metric', message: `metric must be one of ${TASK_METRICS.join(', ')}` };
    out.metric = metric;
  }
  if (b.provider !== undefined) out.provider = String(b.provider ?? '').trim().slice(0, 30);
  if (requireAll || b.target !== undefined) {
    const v = Number(b.target ?? out.target);
    if (!Number.isFinite(v) || v <= 0 || v > 1e12) return { error: 'invalid_target', message: 'target must be a number greater than 0' };
    out.target = round2(v);
  }
  if (requireAll || b.reward !== undefined) {
    const v = Number(b.reward ?? out.reward);
    if (!Number.isFinite(v) || v < 0 || v > 1e9) return { error: 'invalid_reward', message: 'reward must be a number ≥ 0' };
    out.reward = round2(v);
  }
  if (b.icon !== undefined) {
    const icon = String(b.icon ?? '').trim();
    out.icon = icon ? icon.slice(0, 16) : '🎯';
  }
  if (b.enabled !== undefined) out.enabled = Boolean(b.enabled);
  if (requireAll) {
    out.titleBn = out.titleBn || '';
    out.provider = out.provider || '';
    out.icon = out.icon || '🎯';
    if (out.enabled === undefined) out.enabled = true;
  }
  return { task: out };
}

/* ------------------------------ routes ------------------------------ */

export function registerVip(app, { requirePlayer, requireAdmin, store, addAudit, nowIso, DEMO_MODE }) {
  /* ---------- player ---------- */

  app.get('/api/vip', requirePlayer, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: payload });
  });

  app.post('/api/vip/tasks/:id/claim', requirePlayer, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const taskId = String(req.params.id || '');
    const task = (s.vip.tasks || []).find((t) => t.id === taskId);
    if (!task || !task.enabled) return res.status(404).json({ ok: false, error: 'task_not_found', message: 'VIP task পাওয়া যায়নি / Task not found' });

    const computed = computeVipTasks(s, req.player).find((t) => t.id === taskId);
    if (!computed) return res.status(404).json({ ok: false, error: 'task_not_found', message: 'VIP task পাওয়া যায়নি / Task not found' });
    if (computed.claimed) {
      return res.status(409).json({ ok: false, error: 'already_claimed', message: 'এই সময়ের টাস্ক ইতিমধ্যে ক্লেইম করা হয়েছে / Task already claimed for this period' });
    }
    if (!computed.completed) {
      return res.status(400).json({
        ok: false, error: 'task_not_complete',
        message: `টাস্ক এখনো সম্পূর্ণ হয়নি (${computed.progress}/${computed.target}) / Task not complete yet`,
        progress: computed.progress, target: computed.target,
      });
    }

    const reward = round2(Number(computed.reward) || 0);
    const at = nowIso();
    const claim = {
      id: store.nextId('VC'),
      playerId: req.player.id,
      kind: 'task',
      taskId: computed.id,
      taskTitle: computed.title,
      taskTitleBn: computed.titleBn || '',
      amount: reward,
      periodKey: computed.periodKey,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    };
    s.vipClaims.unshift(claim);
    markProgress(s, req.player.id, { taskId: computed.id, periodKey: computed.periodKey, at });
    const txn = {
      id: store.nextId('TX'), playerId: req.player.id, type: 'vip_reward', amount: reward, status: 'completed',
      method: 'VIP Task', ref: 'VIPT-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      note: `VIP task reward: ${computed.title}`, createdAt: at, processedAt: at, processedBy: 'system', demo: Boolean(DEMO_MODE),
    };
    s.transactions.unshift(txn);
    req.player.balance = round2(req.player.balance + reward);
    addAudit('player:' + req.player.username, 'vip_task_claim', `${claim.id} task=${computed.id} +${reward} BDT`);
    store.save();
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: { claim, transaction: txn, balance: round2(req.player.balance), vip: payload } });
  });

  function handleLevelUpClaim(req, res) {
    const s = store.getState();
    ensureVip(s);
    const status = computeVipStatus(s, req.player);
    const bonuses = status.claimableBonuses || [];
    if (!bonuses.length) {
      const levels = sortedLevels(s.vip);
      const reachedWithBonus = levels.slice(0, status.levelIndex + 1).filter((l) => num(l.levelUpBonus) > 0);
      if (reachedWithBonus.length) {
        return res.status(409).json({ ok: false, error: 'already_claimed', message: 'সব লেভেল-আপ বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে / All reached level-up bonuses already claimed' });
      }
      return res.status(400).json({ ok: false, error: 'no_level_gift', message: 'এখনো কোনো লেভেল-আপ বোনাস নেই / No level-up bonus available yet' });
    }
    const amount = round2(bonuses.reduce((a, b) => a + b.amount, 0));
    const at = nowIso();
    const claims = bonuses.map((b) => ({
      id: store.nextId('VC'),
      playerId: req.player.id,
      kind: 'level_up',
      levelId: b.levelId,
      levelCode: b.code,
      levelName: b.name,
      levelNameBn: b.nameBn || '',
      amount: b.amount,
      periodKey: b.periodKey,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    }));
    for (let i = claims.length - 1; i >= 0; i -= 1) s.vipClaims.unshift(claims[i]);
    for (const b of bonuses) markProgress(s, req.player.id, { giftLevelId: b.levelId, at });
    const txn = {
      id: store.nextId('TX'), playerId: req.player.id, type: 'vip_gift', amount, status: 'completed',
      method: 'VIP Level-Up Bonus', ref: 'VIPL-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      note: `VIP level-up bonus: ${bonuses.map((b) => b.code).join(', ')}`, createdAt: at, processedAt: at, processedBy: 'system', demo: Boolean(DEMO_MODE),
    };
    s.transactions.unshift(txn);
    req.player.balance = round2(req.player.balance + amount);
    const summary = claims.length === 1 ? claims[0] : {
      id: claims[0].id,
      playerId: req.player.id,
      kind: 'level_up',
      levelId: bonuses[bonuses.length - 1].levelId,
      levelCode: bonuses[bonuses.length - 1].code,
      levelName: bonuses[bonuses.length - 1].name,
      amount,
      levelIds: bonuses.map((b) => b.levelId),
      levelCodes: bonuses.map((b) => b.code),
      periodKey: bonuses[bonuses.length - 1].periodKey,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    };
    addAudit('player:' + req.player.username, 'vip_level_up_claim', `${claims.map((c) => c.id).join(',')} levels=${bonuses.map((b) => b.code).join(',')} +${amount} BDT`);
    store.save();
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: { claims, claim: summary, amount, transaction: txn, balance: round2(req.player.balance), vip: payload } });
  }

  app.post('/api/vip/level-gift/claim', requirePlayer, handleLevelUpClaim);
  app.post('/api/vip/levelup/claim', requirePlayer, handleLevelUpClaim);

  app.post('/api/vip/weekly/claim', requirePlayer, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const status = computeVipStatus(s, req.player);
    const w = status.weekly;
    if (w.claimed) {
      return res.status(409).json({ ok: false, error: 'already_claimed', message: 'এই সপ্তাহের সাপ্তাহিক বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে / Weekly bonus already claimed this week' });
    }
    if (!w.eligible) {
      return res.status(400).json({ ok: false, error: 'not_eligible', message: 'এই লেভেলে সাপ্তাহিক বোনাস নেই / No weekly bonus for this level' });
    }
    const amount = round2(w.amount);
    const at = nowIso();
    const claim = {
      id: store.nextId('VC'),
      playerId: req.player.id,
      kind: 'weekly',
      levelId: w.levelId,
      levelCode: w.levelCode,
      levelName: w.levelName,
      amount,
      periodKey: w.periodKey,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    };
    s.vipClaims.unshift(claim);
    markProgress(s, req.player.id, { weeklyPeriodKey: w.periodKey, at });
    const txn = {
      id: store.nextId('TX'), playerId: req.player.id, type: 'vip_gift', amount, status: 'completed',
      method: 'VIP Weekly Bonus', ref: 'VIPW-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      note: `VIP weekly bonus ${w.levelCode} (${w.weekKey})`, createdAt: at, processedAt: at, processedBy: 'system', demo: Boolean(DEMO_MODE),
    };
    s.transactions.unshift(txn);
    req.player.balance = round2(req.player.balance + amount);
    addAudit('player:' + req.player.username, 'vip_weekly_claim', `${claim.id} level=${w.levelId} period=${w.periodKey} +${amount} BDT`);
    store.save();
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: { claim, amount, transaction: txn, balance: round2(req.player.balance), vip: payload } });
  });

  app.post('/api/vip/monthly/claim', requirePlayer, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const status = computeVipStatus(s, req.player);
    const m = status.monthly;
    if (m.claimed) {
      return res.status(409).json({ ok: false, error: 'already_claimed', message: 'এই মাসের মাসিক বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে / Monthly bonus already claimed this month' });
    }
    if (!m.eligible) {
      return res.status(400).json({ ok: false, error: 'not_eligible', message: 'এই লেভেলে মাসিক বোনাস নেই / No monthly bonus for this level' });
    }
    const amount = round2(m.amount);
    const at = nowIso();
    const claim = {
      id: store.nextId('VC'),
      playerId: req.player.id,
      kind: 'monthly',
      levelId: m.levelId,
      levelCode: m.levelCode,
      levelName: m.levelName,
      amount,
      periodKey: m.periodKey,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    };
    s.vipClaims.unshift(claim);
    markProgress(s, req.player.id, { monthlyPeriodKey: m.periodKey, at });
    const txn = {
      id: store.nextId('TX'), playerId: req.player.id, type: 'vip_gift', amount, status: 'completed',
      method: 'VIP Monthly Bonus', ref: 'VIPM-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      note: `VIP monthly bonus ${m.levelCode} (${m.monthKey})`, createdAt: at, processedAt: at, processedBy: 'system', demo: Boolean(DEMO_MODE),
    };
    s.transactions.unshift(txn);
    req.player.balance = round2(req.player.balance + amount);
    addAudit('player:' + req.player.username, 'vip_monthly_claim', `${claim.id} level=${m.levelId} period=${m.periodKey} +${amount} BDT`);
    store.save();
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: { claim, amount, transaction: txn, balance: round2(req.player.balance), vip: payload } });
  });

  /* ---------- admin ---------- */

  app.get('/api/admin/vip', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const levels = sortedLevels(s.vip).map(publicLevel);
    const nowMs = Date.now();
    const perLevel = new Map(levels.map((l) => [l.id, 0]));
    let totalMonthlyTurnover = 0;
    let totalDeposits = 0;
    let totalBets = 0;
    for (const p of s.players) {
      const st = computeVipStatus(s, p, nowMs);
      perLevel.set(st.levelId, (perLevel.get(st.levelId) || 0) + 1);
      totalMonthlyTurnover += st.monthlyTurnover;
      totalDeposits += st.depositTotal;
      totalBets += st.betTotal;
    }
    const claims = s.vipClaims || [];
    const countKind = (...kinds) => claims.filter((c) => kinds.includes(c.kind)).length;
    const stats = {
      totalPlayers: s.players.length,
      playersPerLevel: levels.map((l) => ({ id: l.id, code: l.code, name: l.name, nameBn: l.nameBn, tier: l.tier, color: l.color, count: perLevel.get(l.id) || 0 })),
      claims: {
        total: claims.length,
        totalAmount: round2(claims.reduce((a, c) => a + num(c.amount), 0)),
        taskClaims: countKind('task'),
        giftClaims: countKind('level_gift', 'level_up'),
        levelUpClaims: countKind('level_up'),
        weeklyClaims: countKind('weekly'),
        monthlyClaims: countKind('monthly'),
      },
      totalMonthlyTurnover: round2(totalMonthlyTurnover),
      totalDeposits: round2(totalDeposits),
      totalBets: round2(totalBets),
      monthKey: dhakaMonthKey(nowMs),
      weekKey: dhakaWeekKey(nowMs),
    };
    res.json({
      ok: true,
      data: {
        levels,
        tasks: s.vip.tasks || [],
        pointsRate: s.vip.pointsRate,
        updatedAt: s.vip.updatedAt || null,
        stats,
      },
    });
  });

  app.put('/api/admin/vip/levels', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const result = validateLevelsUpdate(s.vip.levels, req.body);
    if (result.error) return res.status(400).json({ ok: false, error: result.error, message: result.message });
    const before = JSON.stringify(sortedLevels(s.vip).map(publicLevel));
    s.vip.levels = result.levels;
    s.vip.updatedAt = nowIso();
    const after = JSON.stringify(sortedLevels(s.vip).map(publicLevel));
    if (before !== after) {
      const actor = req.adminRole === 'operator' ? 'operator' : 'admin';
      addAudit(actor, 'vip_levels_update', sortedLevels(s.vip).map((l) => `${l.code}:${l.reqDeposit}/${l.reqBet}/${l.levelUpBonus}/${l.weeklyBonus}/${l.monthlyBonus}/${l.cashbackPct}%`).join(' | '));
    }
    store.save();
    res.json({ ok: true, data: { levels: sortedLevels(s.vip).map(publicLevel), updatedAt: s.vip.updatedAt } });
  });

  app.post('/api/admin/vip/tasks', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const result = applyTaskInput({}, req.body, { requireAll: true });
    if (result.error) return res.status(400).json({ ok: false, error: result.error, message: result.message });
    const task = { ...result.task };
    let id = String(req.body?.id || '').trim().slice(0, 40);
    if (!id) id = 'vt_' + crypto.randomBytes(3).toString('hex');
    if ((s.vip.tasks || []).some((t) => t.id === id)) id = 'vt_' + crypto.randomBytes(4).toString('hex');
    task.id = id;
    s.vip.tasks.push(task);
    s.vip.updatedAt = nowIso();
    addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'vip_task_create', `${task.id} ${task.title} (${task.type}/${task.metric}/${task.target} → ${task.reward})`);
    store.save();
    res.json({ ok: true, data: task });
  });

  app.put('/api/admin/vip/tasks/:id', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const task = (s.vip.tasks || []).find((t) => t.id === req.params.id);
    if (!task) return res.status(404).json({ ok: false, error: 'task_not_found', message: 'Task not found' });
    const result = applyTaskInput(task, req.body, { requireAll: false });
    if (result.error) return res.status(400).json({ ok: false, error: result.error, message: result.message });
    Object.assign(task, result.task);
    s.vip.updatedAt = nowIso();
    addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'vip_task_update', `${task.id} ${task.title} enabled=${task.enabled} target=${task.target} reward=${task.reward}`);
    store.save();
    res.json({ ok: true, data: task });
  });

  app.delete('/api/admin/vip/tasks/:id', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const before = (s.vip.tasks || []).length;
    s.vip.tasks = (s.vip.tasks || []).filter((t) => t.id !== req.params.id);
    if (s.vip.tasks.length === before) return res.status(404).json({ ok: false, error: 'task_not_found', message: 'Task not found' });
    s.vip.updatedAt = nowIso();
    addAudit(req.adminRole === 'operator' ? 'operator' : 'admin', 'vip_task_delete', String(req.params.id));
    store.save();
    res.json({ ok: true });
  });

  app.get('/api/admin/vip/claims', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 50, 1), 200);
    const kind = String(req.query.kind || 'all');
    let rows = (s.vipClaims || []).slice();
    if (kind === 'level_gift' || kind === 'level_up') rows = rows.filter((c) => c.kind === 'level_up' || c.kind === 'level_gift');
    else if (CLAIM_KINDS.includes(kind)) rows = rows.filter((c) => c.kind === kind);
    rows.sort((a, b) => String(b.claimedAt || '').localeCompare(String(a.claimedAt || '')));
    const players = new Map(s.players.map((p) => [p.id, p]));
    const claims = rows.slice(0, limit).map((c) => {
      const p = players.get(c.playerId);
      return {
        ...c,
        playerName: p?.name || 'Unknown',
        playerUsername: p?.username || c.playerId,
      };
    });
    res.json({ ok: true, data: { claims, total: rows.length } });
  });
}
