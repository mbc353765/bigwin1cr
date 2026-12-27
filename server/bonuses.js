/**
 * LV666-style structured bonuses engine (zero dependencies).
 *
 * Programs live in `s.bonusConfig.programs` (array, editable from admin):
 *   first_deposit, deposit (reload), daily_deposit, referral, signin
 *
 * Every credit creates:
 *   - a grant in `s.bonusGrants` (turnover + expiry tracking)
 *   - a completed `bonus` transaction in `s.transactions`
 *   - a balance credit on the player
 *
 * Turnover tracking is intentionally simple and documented:
 *   turnoverDone = sum of `s.bets[].betAmount` for the player whose bet createdAt falls
 *   between the grant's createdAt and expiresAt. Both demo spins and Agsoft wallet callbacks
 *   write a bet row (wallet callbacks also write a 'bet' transaction, so we count only the
 *   bet rows to avoid double counting). The same bets count toward each active grant.
 *
 * Sign-in / daily limits use the Asia/Dhaka calendar day (UTC+6), matching server/index.js dayKey().
 */
import crypto from 'node:crypto';

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const nowIso = () => new Date().toISOString();
const DAY_MS = 86400000;
const DHK_OFFSET_MS = 6 * 3600 * 1000;

/** Dhaka (UTC+6) calendar day key, e.g. 2026-12-27. */
export function dhakaDayKey(iso = nowIso()) {
  const t = new Date(iso).getTime();
  if (!Number.isFinite(t)) return '';
  return new Date(t + DHK_OFFSET_MS).toISOString().slice(0, 10);
}

export const DEFAULT_PROGRAMS = [
  {
    id: 'first_deposit', name: 'First Deposit Bonus', nameBn: 'প্রথম ডিপোজিট বোনাস',
    enabled: true, percent: 100, max: 10000, minDeposit: 200, turnoverX: 15, validDays: 30,
  },
  {
    id: 'deposit', name: 'Deposit Bonus', nameBn: 'ডিপোজিট বোনাস (রিলোড)',
    enabled: true, percent: 30, max: 5000, minDeposit: 200, turnoverX: 12, validDays: 7,
  },
  {
    id: 'daily_deposit', name: 'Daily Deposit Bonus', nameBn: 'ডেইলি ডিপোজিট বোনাস',
    enabled: true, percent: 50, max: 8000, minDeposit: 200, turnoverX: 20, validDays: 1, oncePerDay: true,
  },
  {
    id: 'referral', name: 'Referral Bonus', nameBn: 'রেফারেল বোনাস',
    enabled: true, reward: 300, minFriendDeposit: 500, turnoverX: 5, validDays: 14, maxReferralsPerDay: 20,
  },
  {
    id: 'signin', name: 'Daily Sign-in', nameBn: 'ডেইলি সাইন-ইন বোনাস',
    enabled: true, rewards: [10, 20, 30, 50, 75, 100, 150], streakReset: true,
  },
];

function cloneProgram(p) {
  return { ...p, ...(Array.isArray(p.rewards) ? { rewards: [...p.rewards] } : {}) };
}

export function defaultBonusConfig() {
  return { programs: DEFAULT_PROGRAMS.map(cloneProgram) };
}

/** Referral code derived deterministically from the player id (e.g. p001 -> BWP001). */
export function referralCodeFor(player) {
  const raw = String(player?.id || '').replace(/[^a-z0-9]/gi, '').toUpperCase();
  return 'BW' + (raw || 'PLAYER');
}

/** Seed + normalize bonus state on the store object. Returns s.bonusConfig. */
export function ensureBonusState(s) {
  if (!s || typeof s !== 'object') return defaultBonusConfig();
  let changed = false;
  if (!s.bonusConfig || typeof s.bonusConfig !== 'object') { s.bonusConfig = { programs: [] }; changed = true; }
  if (!Array.isArray(s.bonusConfig.programs)) { s.bonusConfig.programs = []; changed = true; }
  const byId = new Map();
  for (const p of s.bonusConfig.programs) if (p && p.id) byId.set(p.id, p);
  // Keep the canonical program order; fill missing programs/fields from defaults while preserving admin edits.
  const merged = DEFAULT_PROGRAMS.map((def) => {
    const cur = byId.get(def.id) || {};
    const out = { ...cloneProgram(def), ...cur, id: def.id };
    if (def.rewards && !Array.isArray(out.rewards)) out.rewards = [...def.rewards];
    if (Array.isArray(out.rewards)) out.rewards = out.rewards.map((x) => Math.max(0, round2(Number(x) || 0)));
    return out;
  });
  if (JSON.stringify(merged) !== JSON.stringify(s.bonusConfig.programs)) changed = true;
  s.bonusConfig.programs = merged;
  for (const key of ['bonusGrants', 'referrals', 'signinClaims']) {
    if (!Array.isArray(s[key])) { s[key] = []; changed = true; }
  }
  if (seedDemoBonuses(s)) changed = true;
  if (changed && s.meta) s.meta.migrated = true;
  return s.bonusConfig;
}

/**
 * One-time demo seed so the player Bonus page / admin stats have realistic content:
 * p001 has an active reload grant 2 days ago, a sign-in claimed yesterday (streak 1 -> today is day 2),
 * and two referred friends (one joined, one rewarded).
 */
function seedDemoBonuses(s) {
  if (!s.meta || s.meta.bonusDemoSeeded) return false;
  if (s.meta.catalogSource === 'agsoft') { s.meta.bonusDemoSeeded = true; return true; }
  if (!Array.isArray(s.players) || !s.players.length) return false;
  if (!s.players.some((p) => p.id === 'p001')) { s.meta.bonusDemoSeeded = true; return true; }
  const now = Date.now();
  const mk = (p, opts) => {
    const at = new Date(opts.atMs).toISOString();
    const grant = {
      id: 'BG' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      playerId: p.id,
      program: opts.program,
      amount: round2(opts.amount),
      status: opts.status || 'active',
      turnoverRequired: round2(opts.amount * (opts.turnoverX || 0)),
      turnoverDone: 0,
      expiresAt: new Date(opts.atMs + (opts.validDays || 7) * DAY_MS).toISOString(),
      createdAt: at,
      ref: opts.ref || ('BNS-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
      note: opts.note || '',
      depositTxnId: opts.depositTxnId || null,
    };
    s.bonusGrants.push(grant);
    s.transactions.unshift({
      id: 'TX' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      playerId: p.id, type: 'bonus', amount: grant.amount, status: 'completed',
      method: opts.method || 'Bonus', ref: grant.ref, note: grant.note || 'Demo bonus',
      createdAt: at, processedAt: at, processedBy: 'system', demo: true, bonusGrantId: grant.id, program: grant.program,
    });
    p.balance = round2((Number(p.balance) || 0) + grant.amount);
    return grant;
  };
  const p1 = s.players.find((p) => p.id === 'p001');
  // Active reload grant from yesterday (turnover progress comes from the seeded bets of the last day).
  mk(p1, {
    program: 'deposit', amount: 450, turnoverX: 12, validDays: 7, atMs: now - 1 * DAY_MS,
    note: 'Demo deposit bonus 30% (reload)', method: 'Deposit Bonus',
  });
  // Sign-in claimed yesterday (day 1 = 10) so today's calendar shows day 2 = 20 as claimable.
  const yAt = now - 1 * DAY_MS;
  const signinGrant = mk(p1, {
    program: 'signin', amount: 10, turnoverX: 0, validDays: 1, atMs: yAt,
    note: 'Daily sign-in day 1 reward', method: 'Daily Sign-in', ref: 'SIGNIN-' + dhakaDayKey(new Date(yAt).toISOString()),
  });
  signinGrant.status = 'completed';
  signinGrant.completedAt = signinGrant.createdAt;
  s.signinClaims.push({
    id: 'SC' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    playerId: p1.id, dayKey: dhakaDayKey(new Date(yAt).toISOString()), day: 1, streak: 1, reward: 10,
    grantId: signinGrant.id, createdAt: new Date(yAt).toISOString(),
  });
  // Two referred friends: one joined, one already rewarded.
  const ref1 = s.players.find((p) => p.id === 'p012');
  const ref2 = s.players.find((p) => p.id === 'p008');
  if (ref1) {
    s.referrals.push({
      id: 'RF' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      referrerId: p1.id, refereeId: ref1.id, code: referralCodeFor(p1),
      status: 'joined', createdAt: new Date(now - 3 * 3600000).toISOString(),
      qualifiedAt: null, rewardedAt: null, rewardAmount: 0,
    });
  }
  if (ref2) {
    const rAt = now - 3 * DAY_MS;
    const rg = mk(p1, {
      program: 'referral', amount: 300, turnoverX: 5, validDays: 14, atMs: rAt,
      note: `Referral reward: ${ref2.username} first deposit`, method: 'Referral Bonus',
    });
    s.referrals.push({
      id: 'RF' + crypto.randomBytes(4).toString('hex').toUpperCase(),
      referrerId: p1.id, refereeId: ref2.id, code: referralCodeFor(p1),
      status: 'rewarded', createdAt: new Date(rAt - 3600000).toISOString(),
      qualifiedAt: new Date(rAt).toISOString(), rewardedAt: new Date(rAt).toISOString(),
      rewardAmount: 300, grantId: rg.id,
    });
  }
  s.meta.bonusDemoSeeded = true;
  return true;
}

export function programConfig(s, id) {
  ensureBonusState(s);
  return s.bonusConfig.programs.find((p) => p.id === id) || null;
}

/* ------------------------------ grants / turnover ------------------------------ */

/** Sum of bet rows for a player within [sinceIso, untilIso]. */
export function turnoverBetween(s, playerId, sinceIso, untilIso) {
  const since = new Date(sinceIso).getTime();
  const until = untilIso ? new Date(untilIso).getTime() : Infinity;
  if (!Number.isFinite(since)) return 0;
  let total = 0;
  for (const b of s.bets || []) {
    if (b.playerId !== playerId) continue;
    const t = new Date(b.createdAt).getTime();
    if (!Number.isFinite(t) || t < since || t > until) continue;
    total += Number(b.betAmount) || 0;
  }
  return round2(total);
}

/** Recompute turnoverDone / completed / expired for one player's active grants. */
export function refreshGrants(s, playerId) {
  ensureBonusState(s);
  const now = Date.now();
  for (const g of s.bonusGrants) {
    if (g.playerId !== playerId || g.status !== 'active') continue;
    const required = Number(g.turnoverRequired) || 0;
    const done = turnoverBetween(s, playerId, g.createdAt, g.expiresAt || null);
    g.turnoverDone = round2(Math.min(required, done));
    if (required <= 0 || g.turnoverDone >= required) {
      g.status = 'completed';
      g.completedAt = nowIso();
    } else if (g.expiresAt && new Date(g.expiresAt).getTime() <= now) {
      g.status = 'expired';
      g.expiredAt = nowIso();
    }
  }
  return s.bonusGrants;
}

/** Credit a bonus: creates the grant + 'bonus' transaction and adds to the player's balance. */
export function createGrant(s, player, opts = {}) {
  ensureBonusState(s);
  const cfg = programConfig(s, opts.program) || {};
  const amount = round2(Number(opts.amount) || 0);
  if (!player || !(amount > 0)) return null;
  const turnoverX = opts.turnoverX !== undefined && Number.isFinite(Number(opts.turnoverX))
    ? Number(opts.turnoverX) : Number(cfg.turnoverX ?? 0);
  const validDays = opts.validDays !== undefined && Number.isFinite(Number(opts.validDays))
    ? Number(opts.validDays) : Number(cfg.validDays ?? 7);
  const createdAt = opts.createdAt || nowIso();
  const grant = {
    id: 'BG' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    playerId: player.id,
    program: opts.program || 'manual',
    amount,
    status: 'active',
    turnoverRequired: round2(amount * (Number.isFinite(turnoverX) ? Math.max(0, turnoverX) : 0)),
    turnoverDone: 0,
    expiresAt: new Date(new Date(createdAt).getTime() + Math.max(1, validDays || 1) * DAY_MS).toISOString(),
    createdAt,
    ref: opts.ref || ('BNS-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
    note: opts.note || '',
    depositTxnId: opts.depositTxnId || null,
  };
  if (grant.turnoverRequired <= 0) { grant.status = 'completed'; grant.completedAt = createdAt; }
  const txn = {
    id: 'TX' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    playerId: player.id,
    type: 'bonus',
    amount,
    status: 'completed',
    method: opts.method || cfg.name || opts.program || 'Bonus',
    ref: grant.ref,
    note: opts.note || `${cfg.name || opts.program || 'Bonus'} ${amount} BDT`,
    createdAt,
    processedAt: createdAt,
    processedBy: opts.createdBy || 'system',
    demo: opts.demo !== false,
    bonusGrantId: grant.id,
    program: grant.program,
  };
  grant.txnId = txn.id;
  s.bonusGrants.unshift(grant);
  s.transactions.unshift(txn);
  player.balance = round2((Number(player.balance) || 0) + amount);
  return { grant, txn };
}

/* ------------------------------ deposit / referral hooks ------------------------------ */

/**
 * Apply structured deposit bonuses on admin deposit approval.
 *  - first approved deposit  -> first_deposit program (if player has no prior completed deposit)
 *  - later approved deposits -> deposit (reload) program
 *  - once per Dhaka day extra -> daily_deposit program (applies to first + later deposits)
 * Returns array of { grant, txn }.
 */
export function applyDepositBonuses(s, player, txn, actor = 'system', opts = {}) {
  ensureBonusState(s);
  const results = [];
  const amount = round2(Number(txn.amount) || 0);
  const at = txn.processedAt || nowIso();
  const priorDeposits = s.transactions.filter((t) => t.playerId === player.id && t.type === 'deposit' && t.status === 'completed' && t.id !== txn.id).length;
  const isFirst = priorDeposits === 0;
  const alreadyFirst = s.bonusGrants.some((g) => g.playerId === player.id && g.program === 'first_deposit');

  const make = (program, cfg) => {
    const percent = Number(cfg.percent) || 0;
    const cap = Number(cfg.max);
    let bonus = round2(amount * percent / 100);
    if (Number.isFinite(cap) && cap >= 0) bonus = round2(Math.min(cap, bonus));
    if (!(bonus > 0)) return;
    const res = createGrant(s, player, {
      program,
      amount: bonus,
      turnoverX: cfg.turnoverX,
      validDays: cfg.validDays,
      note: `${cfg.name || program} ${percent}% on ${txn.id}`,
      method: cfg.name || program,
      depositTxnId: txn.id,
      createdBy: actor,
      demo: opts.demo !== false,
      createdAt: at,
    });
    if (res) results.push(res);
  };

  if (isFirst) {
    const first = programConfig(s, 'first_deposit');
    if (first?.enabled && !alreadyFirst && amount >= Number(first.minDeposit || 0)) make('first_deposit', first);
  } else {
    const reload = programConfig(s, 'deposit');
    if (reload?.enabled && amount >= Number(reload.minDeposit || 0)) make('deposit', reload);
  }

  const daily = programConfig(s, 'daily_deposit');
  if (daily?.enabled && amount >= Number(daily.minDeposit || 0)) {
    const today = dhakaDayKey(at);
    const usedToday = s.bonusGrants.some((g) => g.playerId === player.id && g.program === 'daily_deposit' && dhakaDayKey(g.createdAt) === today);
    if (!usedToday) make('daily_deposit', daily);
  }
  return results;
}

/** If the player was referred, reward the referrer on the first qualifying deposit >= minFriendDeposit. */
export function applyReferralOnDeposit(s, player, txn, actor = 'system', opts = {}) {
  ensureBonusState(s);
  const cfg = programConfig(s, 'referral');
  if (!cfg?.enabled) return null;
  const link = s.referrals.find((r) => r.refereeId === player.id && r.status === 'joined');
  if (!link) return null;
  const amount = round2(Number(txn.amount) || 0);
  if (amount < Number(cfg.minFriendDeposit || 0)) return null;
  const referrer = s.players.find((p) => p.id === link.referrerId);
  if (!referrer) return null;
  const reward = round2(Number(cfg.reward) || 0);
  if (!(reward > 0)) return null;
  const at = txn.processedAt || nowIso();
  const res = createGrant(s, referrer, {
    program: 'referral',
    amount: reward,
    turnoverX: cfg.turnoverX,
    validDays: cfg.validDays,
    note: `Referral reward: ${player.username || player.name} first deposit ${amount} BDT`,
    method: cfg.name || 'Referral Bonus',
    ref: 'REF-' + link.id,
    createdBy: actor,
    demo: opts.demo !== false,
    createdAt: at,
  });
  if (!res) return null;
  link.status = 'rewarded';
  link.qualifiedAt = at;
  link.rewardedAt = at;
  link.rewardAmount = reward;
  link.qualifyingTxnId = txn.id;
  link.grantId = res.grant.id;
  return { ...res, link, referrer };
}

/* ------------------------------ referrals ------------------------------ */

export function linkReferral(s, player, code) {
  ensureBonusState(s);
  const cfg = programConfig(s, 'referral');
  if (!cfg?.enabled) return { error: 'referral_disabled', status: 400 };
  const norm = String(code || '').trim().toUpperCase();
  if (!norm) return { error: 'code_required', status: 400 };
  if (s.referrals.some((r) => r.refereeId === player.id)) return { error: 'already_referred', status: 409 };
  const referrer = s.players.find((p) => referralCodeFor(p) === norm || String(p.id).toUpperCase() === norm || String(p.username || '').toUpperCase() === norm);
  if (!referrer) return { error: 'invalid_code', status: 404 };
  if (referrer.id === player.id) return { error: 'self_referral', status: 400 };
  const today = dhakaDayKey();
  const todayCount = s.referrals.filter((r) => r.referrerId === referrer.id && dhakaDayKey(r.createdAt) === today).length;
  const cap = Number(cfg.maxReferralsPerDay) || 0;
  if (cap > 0 && todayCount >= cap) return { error: 'referral_limit_reached', status: 429 };
  const link = {
    id: 'RF' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    referrerId: referrer.id,
    refereeId: player.id,
    code: referralCodeFor(referrer),
    status: 'joined',
    createdAt: nowIso(),
    qualifiedAt: null,
    rewardedAt: null,
    rewardAmount: 0,
  };
  s.referrals.unshift(link);
  return { link, referrer };
}

export function referralView(s, player) {
  ensureBonusState(s);
  const cfg = programConfig(s, 'referral') || {};
  const code = referralCodeFor(player);
  const links = s.referrals.filter((r) => r.referrerId === player.id);
  const friends = links.map((r) => {
    const p = s.players.find((x) => x.id === r.refereeId);
    return {
      referralId: r.id,
      playerId: r.refereeId,
      name: p?.name || 'Player',
      username: p?.username || r.refereeId,
      status: r.status, // joined | rewarded
      joinedAt: r.createdAt,
      qualifiedAt: r.qualifiedAt || null,
      rewardedAt: r.rewardedAt || null,
      rewardAmount: Number(r.rewardAmount) || 0,
    };
  }).sort((a, b) => new Date(b.joinedAt).getTime() - new Date(a.joinedAt).getTime());
  const totalEarned = round2(friends.filter((f) => f.status === 'rewarded').reduce((a, f) => a + f.rewardAmount, 0));
  const myReferral = s.referrals.find((r) => r.refereeId === player.id) || null;
  return {
    enabled: Boolean(cfg.enabled),
    code,
    link: '/?ref=' + code,
    friends,
    totalEarned,
    rewardedCount: friends.filter((f) => f.status === 'rewarded').length,
    joinedCount: friends.filter((f) => f.status === 'joined').length,
    reward: Number(cfg.reward) || 0,
    minFriendDeposit: Number(cfg.minFriendDeposit) || 0,
    turnoverX: Number(cfg.turnoverX) || 0,
    validDays: Number(cfg.validDays) || 0,
    maxReferralsPerDay: Number(cfg.maxReferralsPerDay) || 0,
    referredBy: myReferral ? {
      referrerId: myReferral.referrerId,
      code: myReferral.code,
      status: myReferral.status,
      joinedAt: myReferral.createdAt,
    } : null,
  };
}

/* ------------------------------ daily sign-in ------------------------------ */

export function signinState(s, player) {
  ensureBonusState(s);
  const cfg = programConfig(s, 'signin') || {};
  const rewards = Array.isArray(cfg.rewards) ? cfg.rewards.map((x) => round2(Number(x) || 0)) : [];
  const len = rewards.length || 7;
  const today = dhakaDayKey();
  const yesterday = dhakaDayKey(new Date(Date.now() - DAY_MS).toISOString());
  const claims = s.signinClaims
    .filter((c) => c.playerId === player.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const last = claims[0] || null;
  const claimedToday = Boolean(last && last.dayKey === today);
  let streak = 0;
  if (last) {
    if (claimedToday) streak = Number(last.streak) || 0;
    else if (last.dayKey === yesterday) streak = Number(last.streak) || 0;
  }
  const reset = cfg.streakReset !== false;
  const nextStreak = streak + 1;
  const nextDay = reset ? ((nextStreak - 1) % len) + 1 : Math.min(nextStreak, len);
  const todayDay = claimedToday ? Number(last.day) || 1 : nextDay;
  const todayReward = claimedToday ? round2(Number(last.reward) || 0) : round2(rewards[todayDay - 1] ?? 0);
  const cycleClaimed = claimedToday
    ? Math.min(Number(last.day) || 1, len)
    : (reset ? streak % len : Math.min(streak, len));
  const calendar = Array.from({ length: len }, (_, i) => {
    const day = i + 1;
    const claimed = day <= cycleClaimed;
    return {
      day,
      reward: round2(rewards[i] ?? 0),
      claimed,
      isToday: day === todayDay,
      state: claimed ? (day === todayDay && claimedToday ? 'claimed-today' : 'claimed') : day === todayDay ? 'today' : 'upcoming',
    };
  });
  return {
    enabled: Boolean(cfg.enabled),
    rewards,
    streak,
    claimedToday,
    todayDay,
    todayReward,
    todayClaim: claimedToday ? { day: last.day, reward: last.reward, streak: last.streak, createdAt: last.createdAt } : null,
    calendar,
    recentClaims: claims.slice(0, 14).map((c) => ({ id: c.id, dayKey: c.dayKey, day: c.day, streak: c.streak, reward: c.reward, createdAt: c.createdAt })),
  };
}

export function claimSignin(s, player, opts = {}) {
  ensureBonusState(s);
  const cfg = programConfig(s, 'signin');
  if (!cfg?.enabled) return { error: 'signin_disabled', status: 400 };
  const rewards = Array.isArray(cfg.rewards) ? cfg.rewards : [];
  if (!rewards.length) return { error: 'signin_not_configured', status: 400 };
  const today = dhakaDayKey();
  if (s.signinClaims.some((c) => c.playerId === player.id && c.dayKey === today)) {
    return { error: 'already_claimed_today', status: 409 };
  }
  const st = signinState(s, player);
  const streak = st.streak + 1;
  const reset = cfg.streakReset !== false;
  const day = reset ? ((streak - 1) % rewards.length) + 1 : Math.min(streak, rewards.length);
  const reward = round2(Number(rewards[day - 1]) || 0);
  if (!(reward > 0)) return { error: 'zero_reward', status: 400 };
  const res = createGrant(s, player, {
    program: 'signin',
    amount: reward,
    turnoverX: Number(cfg.turnoverX) || 0,
    validDays: 1,
    note: `Daily sign-in day ${day} reward`,
    method: cfg.name || 'Daily Sign-in',
    ref: 'SIGNIN-' + today,
    createdBy: opts.actor || 'system',
    demo: opts.demo !== false,
  });
  if (!res) return { error: 'grant_failed', status: 500 };
  const claim = {
    id: 'SC' + crypto.randomBytes(4).toString('hex').toUpperCase(),
    playerId: player.id,
    dayKey: today,
    day,
    streak,
    reward,
    grantId: res.grant.id,
    createdAt: res.grant.createdAt,
  };
  s.signinClaims.unshift(claim);
  return { ...res, claim, signin: signinState(s, player) };
}

/* ------------------------------ player view ------------------------------ */

export function playerBonusView(s, player) {
  ensureBonusState(s);
  refreshGrants(s, player.id);
  const programs = s.bonusConfig.programs;
  const cfg = (id) => programs.find((p) => p.id === id) || null;
  const grants = s.bonusGrants
    .filter((g) => g.playerId === player.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map((g) => ({
      ...g,
      programName: cfg(g.program)?.name || (g.program === 'manual' ? 'Manual Bonus' : g.program),
      programNameBn: cfg(g.program)?.nameBn || '',
      progress: g.turnoverRequired > 0 ? Math.min(1, round2((Number(g.turnoverDone) || 0) / g.turnoverRequired)) : 1,
      turnoverRemaining: round2(Math.max(0, (Number(g.turnoverRequired) || 0) - (Number(g.turnoverDone) || 0))),
    }));
  const completedDeposits = s.transactions.filter((t) => t.playerId === player.id && t.type === 'deposit' && t.status === 'completed');
  const firstCfg = cfg('first_deposit');
  const reloadCfg = cfg('deposit');
  const dailyCfg = cfg('daily_deposit');
  const refCfg = cfg('referral');
  const firstGrant = grants.some((g) => g.program === 'first_deposit');
  const firstEligible = Boolean(firstCfg?.enabled) && !firstGrant && completedDeposits.length === 0;
  const reloadEligible = Boolean(reloadCfg?.enabled) && completedDeposits.length > 0;
  const today = dhakaDayKey();
  const dailyUsedToday = s.bonusGrants.some((g) => g.playerId === player.id && g.program === 'daily_deposit' && dhakaDayKey(g.createdAt) === today);
  const dailyEligible = Boolean(dailyCfg?.enabled) && !dailyUsedToday;
  const signin = signinState(s, player);
  const referral = referralView(s, player);
  const eligibility = {
    first_deposit: { eligible: firstEligible, reason: !firstCfg?.enabled ? 'disabled' : (firstGrant || completedDeposits.length) ? 'used' : 'eligible' },
    deposit: { eligible: reloadEligible, reason: !reloadCfg?.enabled ? 'disabled' : completedDeposits.length ? 'eligible' : 'after_first_deposit' },
    daily_deposit: { eligible: dailyEligible, reason: !dailyCfg?.enabled ? 'disabled' : dailyUsedToday ? 'claimed_today' : 'eligible' },
    referral: { eligible: Boolean(refCfg?.enabled), reason: !refCfg?.enabled ? 'disabled' : 'eligible' },
    signin: {
      eligible: signin.enabled && !signin.claimedToday,
      reason: !signin.enabled ? 'disabled' : signin.claimedToday ? 'claimed_today' : 'eligible',
      todayDay: signin.todayDay, todayReward: signin.todayReward, streak: signin.streak, claimedToday: signin.claimedToday,
    },
  };
  const active = grants.filter((g) => g.status === 'active');
  const summary = {
    activeCount: active.length,
    activeAmount: round2(active.reduce((a, g) => a + g.amount, 0)),
    totalGranted: round2(grants.reduce((a, g) => a + g.amount, 0)),
    totalCount: grants.length,
    depositCount: completedDeposits.length,
  };
  return {
    programs,
    grants,
    eligibility,
    signin,
    referral,
    summary,
    currency: s.settings?.currency || 'BDT',
    demo: Boolean(s.meta?.demo),
  };
}

/* ------------------------------ admin helpers ------------------------------ */

export function adminBonusStats(s) {
  ensureBonusState(s);
  for (const p of s.players) refreshGrants(s, p.id);
  const playerMap = new Map(s.players.map((p) => [p.id, p]));
  const grants = s.bonusGrants;
  const active = grants.filter((g) => g.status === 'active');
  const completed = grants.filter((g) => g.status === 'completed');
  const expired = grants.filter((g) => g.status === 'expired');
  const withPlayer = (g) => {
    const p = playerMap.get(g.playerId);
    return { ...g, playerName: p?.name || 'Unknown', playerUsername: p?.username || g.playerId };
  };
  const referrerMap = new Map();
  for (const r of s.referrals) {
    const cur = referrerMap.get(r.referrerId) || { playerId: r.referrerId, name: playerMap.get(r.referrerId)?.name || 'Unknown', username: playerMap.get(r.referrerId)?.username || r.referrerId, referrals: 0, rewarded: 0, totalReward: 0 };
    cur.referrals += 1;
    if (r.status === 'rewarded') { cur.rewarded += 1; cur.totalReward = round2(cur.totalReward + (Number(r.rewardAmount) || 0)); }
    referrerMap.set(r.referrerId, cur);
  }
  const topReferrers = [...referrerMap.values()].sort((a, b) => b.totalReward - a.totalReward || b.referrals - a.referrals).slice(0, 10);
  const recentGrants = [...grants]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 40)
    .map(withPlayer);
  const recentSignins = [...s.signinClaims]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .slice(0, 20)
    .map((c) => ({ ...c, playerName: playerMap.get(c.playerId)?.name || 'Unknown', playerUsername: playerMap.get(c.playerId)?.username || c.playerId }));
  const recentReferralRewards = [...s.referrals]
    .filter((r) => r.status === 'rewarded')
    .sort((a, b) => new Date(b.rewardedAt || b.createdAt).getTime() - new Date(a.rewardedAt || a.createdAt).getTime())
    .slice(0, 20)
    .map((r) => ({
      ...r,
      referrerName: playerMap.get(r.referrerId)?.name || r.referrerId,
      referrerUsername: playerMap.get(r.referrerId)?.username || r.referrerId,
      refereeName: playerMap.get(r.refereeId)?.name || r.refereeId,
      refereeUsername: playerMap.get(r.refereeId)?.username || r.refereeId,
    }));
  return {
    totalGrantedAmount: round2(grants.reduce((a, g) => a + (Number(g.amount) || 0), 0)),
    totalGrantedCount: grants.length,
    activeCount: active.length,
    activeAmount: round2(active.reduce((a, g) => a + (Number(g.amount) || 0), 0)),
    completedCount: completed.length,
    expiredCount: expired.length,
    signinClaimsCount: s.signinClaims.length,
    referralsCount: s.referrals.length,
    rewardedReferrals: s.referrals.filter((r) => r.status === 'rewarded').length,
    totalReferralReward: round2(s.referrals.filter((r) => r.status === 'rewarded').reduce((a, r) => a + (Number(r.rewardAmount) || 0), 0)),
    topReferrers,
    recentGrants,
    recentSignins,
    recentReferralRewards,
    players: s.players.map((p) => ({ id: p.id, name: p.name, username: p.username, status: p.status })),
  };
}

const NUM_FIELDS = [
  ['percent', 0, 1000, true], ['max', 0, 10000000, true], ['minDeposit', 0, 10000000, true],
  ['turnoverX', 0, 500, true], ['validDays', 1, 365, true], ['reward', 0, 1000000, true],
  ['minFriendDeposit', 0, 10000000, true], ['maxReferralsPerDay', 0, 10000, true],
];

/** Validate + apply admin edits to programs. Accepts { programs:[...] } or a single program object. */
export function updatePrograms(s, body) {
  ensureBonusState(s);
  let incoming = [];
  if (Array.isArray(body?.programs)) incoming = body.programs;
  else if (body && typeof body === 'object' && (body.id || body.program)) incoming = [body];
  if (!incoming.length) return { error: 'programs_required' };
  const changes = [];
  // Validate everything first so a bad edit is atomic.
  const staged = [];
  for (const raw of incoming) {
    if (!raw || typeof raw !== 'object') return { error: 'invalid_program' };
    const id = String(raw.id || raw.program || '').trim();
    const cur = s.bonusConfig.programs.find((p) => p.id === id);
    if (!cur) return { error: 'unknown_program', id };
    const next = { ...cur };
    if (raw.enabled !== undefined) {
      if (typeof raw.enabled !== 'boolean') return { error: 'invalid_enabled', id };
      next.enabled = raw.enabled;
    }
    for (const [field, min, max] of NUM_FIELDS) {
      if (raw[field] === undefined) continue;
      if (!(field in cur)) continue;
      const v = Number(raw[field]);
      if (!Number.isFinite(v) || v < min || v > max) return { error: 'invalid_' + field, id, field };
      next[field] = round2(v);
    }
    if (raw.oncePerDay !== undefined) {
      if (typeof raw.oncePerDay !== 'boolean') return { error: 'invalid_oncePerDay', id };
      next.oncePerDay = raw.oncePerDay;
    }
    if (raw.streakReset !== undefined) {
      if (typeof raw.streakReset !== 'boolean') return { error: 'invalid_streakReset', id };
      next.streakReset = raw.streakReset;
    }
    if (raw.rewards !== undefined) {
      if (!Array.isArray(raw.rewards) || !raw.rewards.length || raw.rewards.length > 14) return { error: 'invalid_rewards', id };
      const rewards = [];
      for (const r of raw.rewards) {
        const v = Number(r);
        if (!Number.isFinite(v) || v < 0 || v > 1000000) return { error: 'invalid_rewards', id };
        rewards.push(round2(v));
      }
      next.rewards = rewards;
    }
    staged.push(next);
  }
  for (const next of staged) {
    const idx = s.bonusConfig.programs.findIndex((p) => p.id === next.id);
    const cur = s.bonusConfig.programs[idx];
    if (JSON.stringify(cur) !== JSON.stringify(next)) {
      s.bonusConfig.programs[idx] = next;
      changes.push(next.id);
    }
  }
  return { programs: s.bonusConfig.programs, changes };
}
