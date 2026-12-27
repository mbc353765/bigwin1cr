/**
 * LV666-style VIP system (VIP levels + VIP tasks + admin management).
 * Zero dependencies. Levels are derived from real bets/transactions on every request
 * (never stored on the player); claims are persisted in s.vipClaims / s.vipProgress.
 *
 * Defaults mirror the lv666.com reference model:
 *   Bronze (registration) → Silver ৳50k → Gold ৳2,00,000 → Platinum ৳10,00,000 → Diamond ৳30,00,000
 *   weekly cashback 0.3% / 0.5% / 0.7% / 0.9% / 1.2%
 *   daily withdrawal limit ৳25k / ৳50k / ৳1,00,000 / ৳2,00,000 / ৳5,00,000
 *   level-up gift — / ৳200 / ৳1,000 / ৳5,000 / ৳15,000
 *   birthday bonus from Silver, withdrawal priority Standard/Standard/Fast/Faster/Fastest,
 *   personal manager from Platinum, keeping a level needs 50% of that level's turnover.
 */
import crypto from 'node:crypto';

export const VIP_POINTS_RATE = 100; // 1 VIP point per ৳100 wagered
export const TASK_TYPES = ['daily', 'weekly', 'level'];
export const TASK_METRICS = ['turnover', 'deposit', 'bets', 'gameRounds'];

const DH_OFFSET_MS = 6 * 3600 * 1000; // Asia/Dhaka (UTC+6), matches the rest of the app
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);

/* ------------------------------ defaults ------------------------------ */

export function defaultVipLevels() {
  return [
    {
      id: 'bronze', name: 'Bronze', nameBn: 'ব্রোঞ্জ', icon: '🛡️',
      minTurnover: 0, keepTurnover: 0,
      cashbackPct: 0.3, dailyWithdrawLimit: 25000, levelUpGift: 0, birthdayBonus: 0,
      withdrawalPriority: 'Standard', withdrawalPriorityBn: 'স্ট্যান্ডার্ড', personalManager: false,
      color: '#d08a4f', color2: '#5b3517', gradient: ['#e0995a', '#6b3f1d'],
      perks: [
        'Instant registration — no turnover needed',
        '0.3% weekly cashback',
        'Daily withdrawal limit ৳25,000',
        'Standard withdrawal priority',
        '24/7 customer support',
      ],
      perksBn: [
        'সাথে সাথে রেজিস্ট্রেশন — টার্নওভার লাগে না',
        'সাপ্তাহিক ০.৩% ক্যাশব্যাক',
        'দৈনিক উইথড্র লিমিট ৳২৫,০০০',
        'স্ট্যান্ডার্ড উইথড্র প্রায়োরিটি',
        '২৪/৭ কাস্টমার সাপোর্ট',
      ],
    },
    {
      id: 'silver', name: 'Silver', nameBn: 'সিলভার', icon: '🎖️',
      minTurnover: 50000, keepTurnover: 25000,
      cashbackPct: 0.5, dailyWithdrawLimit: 50000, levelUpGift: 200, birthdayBonus: 500,
      withdrawalPriority: 'Standard', withdrawalPriorityBn: 'স্ট্যান্ডার্ড', personalManager: false,
      color: '#c0c7d6', color2: '#4b5563', gradient: ['#e2e8f0', '#64748b'],
      perks: [
        'Everything in Bronze',
        '0.5% weekly cashback',
        '৳200 level-up gift',
        'Birthday bonus ৳500',
        'Daily withdrawal limit ৳50,000',
        'Standard withdrawal priority',
      ],
      perksBn: [
        'ব্রোঞ্জের সব সুবিধা',
        'সাপ্তাহিক ০.৫% ক্যাশব্যাক',
        '৳২০০ লেভেল-আপ গিফট',
        'জন্মদিন বোনাস ৳৫০০',
        'দৈনিক উইথড্র লিমিট ৳৫০,০০০',
        'স্ট্যান্ডার্ড উইথড্র প্রায়োরিটি',
      ],
    },
    {
      id: 'gold', name: 'Gold', nameBn: 'গোল্ড', icon: '👑',
      minTurnover: 200000, keepTurnover: 100000,
      cashbackPct: 0.7, dailyWithdrawLimit: 100000, levelUpGift: 1000, birthdayBonus: 1000,
      withdrawalPriority: 'Fast', withdrawalPriorityBn: 'ফাস্ট', personalManager: false,
      color: '#ffc94a', color2: '#8a5a08', gradient: ['#ffe08a', '#b9770e'],
      perks: [
        'Everything in Silver',
        '0.7% weekly cashback',
        '৳1,000 level-up gift',
        'Birthday bonus ৳1,000',
        'Daily withdrawal limit ৳1,00,000',
        'Fast withdrawal priority',
      ],
      perksBn: [
        'সিলভারের সব সুবিধা',
        'সাপ্তাহিক ০.৭% ক্যাশব্যাক',
        '৳১,০০০ লেভেল-আপ গিফট',
        'জন্মদিন বোনাস ৳১,০০০',
        'দৈনিক উইথড্র লিমিট ৳১,০০,০০০',
        'ফাস্ট উইথড্র প্রায়োরিটি',
      ],
    },
    {
      id: 'platinum', name: 'Platinum', nameBn: 'প্ল্যাটিনাম', icon: '💎',
      minTurnover: 1000000, keepTurnover: 500000,
      cashbackPct: 0.9, dailyWithdrawLimit: 200000, levelUpGift: 5000, birthdayBonus: 2000,
      withdrawalPriority: 'Faster', withdrawalPriorityBn: 'ফাস্টার', personalManager: true,
      color: '#a5b4fc', color2: '#3730a3', gradient: ['#c7d2fe', '#4338ca'],
      perks: [
        'Everything in Gold',
        '0.9% weekly cashback',
        '৳5,000 level-up gift',
        'Birthday bonus ৳2,000',
        'Daily withdrawal limit ৳2,00,000',
        'Faster withdrawal priority',
        'Dedicated personal manager',
      ],
      perksBn: [
        'গোল্ডের সব সুবিধা',
        'সাপ্তাহিক ০.৯% ক্যাশব্যাক',
        '৳৫,০০০ লেভেল-আপ গিফট',
        'জন্মদিন বোনাস ৳২,০০০',
        'দৈনিক উইথড্র লিমিট ৳২,০০,০০০',
        'ফাস্টার উইথড্র প্রায়োরিটি',
        'ডেডিকেটেড পার্সোনাল ম্যানেজার',
      ],
    },
    {
      id: 'diamond', name: 'Diamond', nameBn: 'ডায়মন্ড', icon: '💠',
      minTurnover: 3000000, keepTurnover: 1500000,
      cashbackPct: 1.2, dailyWithdrawLimit: 500000, levelUpGift: 15000, birthdayBonus: 5000,
      withdrawalPriority: 'Fastest', withdrawalPriorityBn: 'ফাস্টেস্ট', personalManager: true,
      color: '#67e8f9', color2: '#0e7490', gradient: ['#a5f3fc', '#0891b2'],
      perks: [
        'Everything in Platinum',
        '1.2% weekly cashback',
        '৳15,000 level-up gift',
        'Birthday bonus ৳5,000',
        'Daily withdrawal limit ৳5,00,000',
        'Fastest withdrawal priority',
        'Dedicated personal manager',
        'Exclusive VIP events & gifts',
      ],
      perksBn: [
        'প্ল্যাটিনামের সব সুবিধা',
        'সাপ্তাহিক ১.২% ক্যাশব্যাক',
        '৳১৫,০০০ লেভেল-আপ গিফট',
        'জন্মদিন বোনাস ৳৫,০০০',
        'দৈনিক উইথড্র লিমিট ৳৫,০০,০০০',
        'ফাস্টেস্ট উইথড্র প্রায়োরিটি',
        'ডেডিকেটেড পার্সোনাল ম্যানেজার',
        'এক্সক্লুসিভ ভিআইপি ইভেন্ট ও গিফট',
      ],
    },
  ];
}

export function defaultVipTasks() {
  return [
    { id: 'vt_daily_bet_1000', title: 'Bet ৳1,000 today', titleBn: 'আজ ৳১,০০০ বেট করুন', type: 'daily', metric: 'turnover', provider: '', target: 1000, reward: 20, icon: '🎯', enabled: true },
    { id: 'vt_daily_deposit_500', title: 'Deposit ৳500 today', titleBn: 'আজ ৳৫০০ ডিপোজিট করুন', type: 'daily', metric: 'deposit', provider: '', target: 500, reward: 10, icon: '💳', enabled: true },
    { id: 'vt_daily_jili_5', title: 'Play 5 rounds of JILI', titleBn: 'JILI-তে ৫ রাউন্ড খেলুন', type: 'daily', metric: 'gameRounds', provider: 'JILI', target: 5, reward: 15, icon: '🎰', enabled: true },
    { id: 'vt_weekly_turnover_25000', title: 'Weekly turnover ৳25,000', titleBn: 'সাপ্তাহিক টার্নওভার ৳২৫,০০০', type: 'weekly', metric: 'turnover', provider: '', target: 25000, reward: 200, icon: '🏆', enabled: true },
    { id: 'vt_weekly_deposit_3000', title: 'Deposit ৳3,000 this week', titleBn: 'এই সপ্তাহে ৳৩,০০০ ডিপোজিট', type: 'weekly', metric: 'deposit', provider: '', target: 3000, reward: 50, icon: '💰', enabled: true },
    { id: 'vt_weekly_bets_50', title: 'Play 50 rounds this week', titleBn: 'এই সপ্তাহে ৫০ রাউন্ড খেলুন', type: 'weekly', metric: 'bets', provider: '', target: 50, reward: 40, icon: '🎲', enabled: true },
    { id: 'vt_level_silver', title: 'Reach Silver — ৳50,000 monthly turnover', titleBn: 'সিলভার লেভেল — ৳৫০,০০০ মাসিক টার্নওভার', type: 'level', metric: 'turnover', provider: '', target: 50000, reward: 100, icon: '👑', enabled: true },
  ];
}

export function defaultVipConfig() {
  return {
    levels: defaultVipLevels(),
    tasks: defaultVipTasks(),
    pointsRate: VIP_POINTS_RATE,
    updatedAt: new Date().toISOString(),
  };
}

/* ------------------------------ normalisation ------------------------------ */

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

/** Ensure s.vip / s.vipClaims / s.vipProgress exist (called from store.normalize + seed). */
export function ensureVip(s) {
  let changed = false;
  const def = defaultVipConfig();
  if (!s.vip || typeof s.vip !== 'object' || Array.isArray(s.vip)) {
    s.vip = def;
    changed = true;
  } else {
    const cur = s.vip;
    if (!Array.isArray(cur.levels)) {
      cur.levels = def.levels;
      changed = true;
    } else {
      const byId = new Map(cur.levels.filter((l) => l && l.id).map((l) => [l.id, l]));
      const out = [];
      for (const dl of def.levels) {
        const found = byId.get(dl.id);
        if (!found) { out.push({ ...dl }); changed = true; continue; }
        for (const [k, v] of Object.entries(dl)) {
          if (found[k] === undefined) { found[k] = Array.isArray(v) ? [...v] : v; changed = true; }
        }
        out.push(found);
      }
      cur.levels = out;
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

/* ------------------------------ player computation ------------------------------ */

function sortedLevels(cfg) {
  return [...(cfg.levels || [])].sort((a, b) => num(a.minTurnover) - num(b.minTurnover));
}

export function publicLevel(l) {
  return {
    id: l.id, name: l.name, nameBn: l.nameBn, icon: l.icon,
    minTurnover: num(l.minTurnover), keepTurnover: num(l.keepTurnover),
    cashbackPct: num(l.cashbackPct), dailyWithdrawLimit: num(l.dailyWithdrawLimit),
    levelUpGift: num(l.levelUpGift), birthdayBonus: num(l.birthdayBonus),
    withdrawalPriority: l.withdrawalPriority || 'Standard',
    withdrawalPriorityBn: l.withdrawalPriorityBn || '',
    personalManager: Boolean(l.personalManager),
    color: l.color || '#ffc94a', color2: l.color2 || '#8a5a08',
    gradient: Array.isArray(l.gradient) ? l.gradient : [l.color || '#ffc94a', l.color2 || '#8a5a08'],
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

export function computeVipStatus(s, player, nowMs = Date.now()) {
  const cfg = s.vip || defaultVipConfig();
  const levels = sortedLevels(cfg);
  const monthKey = dhakaMonthKey(nowMs);
  const pointsRate = Number(cfg.pointsRate) > 0 ? Number(cfg.pointsRate) : VIP_POINTS_RATE;
  const wagers = collectPlayerWagers(s, player.id);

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

  const totalPoints = Math.floor(totalTurnover / pointsRate);
  const monthlyPoints = Math.floor(monthlyTurnover / pointsRate);

  let levelIndex = 0;
  for (let i = 0; i < levels.length; i += 1) {
    if (monthlyTurnover >= num(levels[i].minTurnover)) levelIndex = i;
  }
  const level = levels[levelIndex] || levels[0];
  const nextLevel = levels[levelIndex + 1] || null;

  const progress = nextLevel
    ? (() => {
      const target = num(nextLevel.minTurnover);
      const remaining = Math.max(0, round2(target - monthlyTurnover));
      return {
        current: monthlyTurnover,
        target,
        remaining,
        pct: Math.max(0, Math.min(100, Math.round((monthlyTurnover / Math.max(1, target)) * 1000) / 10)),
        nextLevelId: nextLevel.id,
        nextLevelName: nextLevel.name,
        nextLevelNameBn: nextLevel.nameBn,
        pointsRemaining: Math.ceil(remaining / pointsRate),
      };
    })()
    : {
      current: monthlyTurnover,
      target: monthlyTurnover,
      remaining: 0,
      pct: 100,
      nextLevelId: null,
      nextLevelName: null,
      nextLevelNameBn: null,
      pointsRemaining: 0,
    };

  const keepRequired = num(level.keepTurnover);
  const keep = {
    required: keepRequired,
    current: monthlyTurnover,
    ok: monthlyTurnover >= keepRequired,
    shortfall: Math.max(0, round2(keepRequired - monthlyTurnover)),
  };

  const playerClaims = (s.vipClaims || []).filter((c) => c && c.playerId === player.id);
  const giftClaim = playerClaims.find((c) => c.kind === 'level_gift' && c.levelId === level.id);
  const giftAmount = round2(num(level.levelUpGift));
  const levelGift = {
    levelId: level.id,
    levelName: level.name,
    levelNameBn: level.nameBn,
    amount: giftAmount,
    eligible: giftAmount > 0,
    claimed: Boolean(giftClaim),
    claimedAt: giftClaim?.claimedAt || null,
    claimable: giftAmount > 0 && !giftClaim,
  };

  return {
    player: { id: player.id, name: player.name, username: player.username, balance: round2(player.balance) },
    levelId: level.id,
    levelName: level.name,
    levelNameBn: level.nameBn,
    levelIndex,
    level: publicLevel(level),
    nextLevel: nextLevel ? publicLevel(nextLevel) : null,
    points: totalPoints,
    monthlyPoints,
    pointsRate,
    monthlyTurnover,
    totalTurnover,
    totalBets,
    progress,
    keep,
    levelGift,
    monthKey,
    claims: playerClaims
      .slice()
      .sort((a, b) => String(b.claimedAt || '').localeCompare(String(a.claimedAt || '')))
      .slice(0, 50),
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
  const deposits = (s.transactions || [])
    .filter((t) => t && t.playerId === player.id && t.type === 'deposit' && t.status === 'completed')
    .map((t) => ({ amount: num(t.amount), ts: Date.parse(t.createdAt) }));
  const playerClaims = (s.vipClaims || []).filter((c) => c && c.playerId === player.id);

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
      pct: Math.max(0, Math.min(100, Math.round((progress / target) * 1000) / 10)),
      completed,
      claimed: Boolean(claimedRecord),
      claimedAt: claimedRecord?.claimedAt || null,
      claimable: completed && !claimedRecord,
    };
  });
}

export function vipPayload(s, player, nowMs = Date.now()) {
  const status = computeVipStatus(s, player, nowMs);
  const tasks = computeVipTasks(s, player, nowMs);
  const cfg = s.vip;
  return {
    levels: sortedLevels(cfg).map(publicLevel),
    tasks,
    status,
    claims: status.claims,
    pointsRate: status.pointsRate,
    monthKey: status.monthKey,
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
  if (patch.taskId && patch.periodKey) rec.tasks[patch.taskId] = patch.periodKey;
  if (patch.giftLevelId) rec.gifts[patch.giftLevelId] = patch.at || new Date().toISOString();
  rec.updatedAt = patch.at || new Date().toISOString();
  s.vipProgress[playerId] = rec;
}

/* ------------------------------ admin validation ------------------------------ */

function validateLevelsUpdate(currentLevels, body) {
  const input = Array.isArray(body) ? body : Array.isArray(body?.levels) ? body.levels : null;
  if (!input || !input.length) return { error: 'levels_required', message: 'levels[] is required' };
  const order = ['bronze', 'silver', 'gold', 'platinum', 'diamond'];
  const byId = new Map(currentLevels.map((l) => [l.id, { ...l }]));
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return { error: 'invalid_level', message: 'Each level must be an object' };
    const cur = byId.get(raw.id);
    if (!cur) return { error: 'unknown_level', message: `Unknown level: ${String(raw.id || '').slice(0, 30)}` };
    for (const key of ['minTurnover', 'keepTurnover', 'cashbackPct', 'dailyWithdrawLimit', 'levelUpGift', 'birthdayBonus']) {
      if (raw[key] === undefined) continue;
      const v = Number(raw[key]);
      if (!Number.isFinite(v) || v < 0) return { error: 'invalid_' + key, message: `${key} must be a number ≥ 0` };
      if (key === 'cashbackPct' && v > 100) return { error: 'invalid_cashbackPct', message: 'cashbackPct must be between 0 and 100' };
      if (key === 'minTurnover' && v > 1e12) return { error: 'invalid_minTurnover', message: 'minTurnover is too large' };
      if (key === 'dailyWithdrawLimit' && v > 1e9) return { error: 'invalid_dailyWithdrawLimit', message: 'dailyWithdrawLimit is too large' };
      if (key === 'levelUpGift' && v > 1e9) return { error: 'invalid_levelUpGift', message: 'levelUpGift is too large' };
      if (key === 'birthdayBonus' && v > 1e9) return { error: 'invalid_birthdayBonus', message: 'birthdayBonus is too large' };
      cur[key] = round2(v);
    }
  }
  const next = order.map((id) => byId.get(id)).filter(Boolean);
  if (num(next[0]?.minTurnover) !== 0) return { error: 'invalid_bronze', message: 'Bronze minTurnover must stay 0 (registration level)' };
  for (let i = 1; i < next.length; i += 1) {
    if (num(next[i].minTurnover) <= num(next[i - 1].minTurnover)) {
      return { error: 'invalid_threshold_order', message: `${next[i].name} minTurnover must be greater than ${next[i - 1].name}` };
    }
  }
  for (const l of next) {
    if (num(l.keepTurnover) > num(l.minTurnover)) {
      return { error: 'invalid_keepTurnover', message: `${l.name} keepTurnover cannot exceed minTurnover` };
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

  app.post('/api/vip/level-gift/claim', requirePlayer, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const status = computeVipStatus(s, req.player);
    const gift = status.levelGift;
    if (!gift.eligible) {
      return res.status(400).json({ ok: false, error: 'no_level_gift', message: 'এই লেভেলে লেভেল-আপ গিফট নেই / No level-up gift for this level' });
    }
    if (gift.claimed) {
      return res.status(409).json({ ok: false, error: 'already_claimed', message: 'এই লেভেলের গিফট ইতিমধ্যে ক্লেইম করা হয়েছে / Level gift already claimed' });
    }
    const amount = round2(gift.amount);
    const at = nowIso();
    const claim = {
      id: store.nextId('VC'),
      playerId: req.player.id,
      kind: 'level_gift',
      levelId: gift.levelId,
      levelName: status.levelName,
      amount,
      periodKey: 'L:' + gift.levelId,
      claimedAt: at,
      demo: Boolean(DEMO_MODE),
    };
    s.vipClaims.unshift(claim);
    markProgress(s, req.player.id, { giftLevelId: gift.levelId, at });
    const txn = {
      id: store.nextId('TX'), playerId: req.player.id, type: 'vip_gift', amount, status: 'completed',
      method: 'VIP Level Gift', ref: 'VIPG-' + crypto.randomBytes(3).toString('hex').toUpperCase(),
      note: `${status.levelName} level-up gift`, createdAt: at, processedAt: at, processedBy: 'system', demo: Boolean(DEMO_MODE),
    };
    s.transactions.unshift(txn);
    req.player.balance = round2(req.player.balance + amount);
    addAudit('player:' + req.player.username, 'vip_level_gift_claim', `${claim.id} level=${gift.levelId} +${amount} BDT`);
    store.save();
    const payload = vipPayload(s, req.player);
    payload.demo = Boolean(DEMO_MODE);
    res.json({ ok: true, data: { claim, transaction: txn, balance: round2(req.player.balance), vip: payload } });
  });

  /* ---------- admin ---------- */

  app.get('/api/admin/vip', requireAdmin, (req, res) => {
    const s = store.getState();
    ensureVip(s);
    const levels = sortedLevels(s.vip).map(publicLevel);
    const nowMs = Date.now();
    const perLevel = new Map(levels.map((l) => [l.id, 0]));
    let totalMonthlyTurnover = 0;
    for (const p of s.players) {
      const st = computeVipStatus(s, p, nowMs);
      perLevel.set(st.levelId, (perLevel.get(st.levelId) || 0) + 1);
      totalMonthlyTurnover += st.monthlyTurnover;
    }
    const claims = s.vipClaims || [];
    const stats = {
      totalPlayers: s.players.length,
      playersPerLevel: levels.map((l) => ({ id: l.id, name: l.name, nameBn: l.nameBn, color: l.color, count: perLevel.get(l.id) || 0 })),
      claims: {
        total: claims.length,
        totalAmount: round2(claims.reduce((a, c) => a + num(c.amount), 0)),
        taskClaims: claims.filter((c) => c.kind === 'task').length,
        giftClaims: claims.filter((c) => c.kind === 'level_gift').length,
      },
      totalMonthlyTurnover: round2(totalMonthlyTurnover),
      monthKey: dhakaMonthKey(nowMs),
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
      addAudit(actor, 'vip_levels_update', sortedLevels(s.vip).map((l) => `${l.id}:${l.minTurnover}/${l.keepTurnover}/${l.cashbackPct}%/${l.dailyWithdrawLimit}/${l.levelUpGift}`).join(' | '));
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
    if (kind === 'task' || kind === 'level_gift') rows = rows.filter((c) => c.kind === kind);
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
