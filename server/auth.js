/**
 * Player self-registration + password authentication (zero dependencies).
 * Passwords are stored as scrypt(salt) hashes in the format `salt:hash` — never plaintext.
 */
import crypto from 'node:crypto';

export const USERNAME_RE = /^[A-Za-z0-9_]{4,20}$/;
// Bangladeshi mobile number: 01[3-9] followed by 8 digits (11 digits total).
export const PHONE_RE = /^01[3-9]\d{8}$/;
const SCRYPT_KEYLEN = 64;

/** Normalize BD phone input: strips spaces/dashes and converts +880/880 prefix to leading 0. */
export function normalizePhone(raw) {
  let s = String(raw ?? '').trim().replace(/[\s\-()]/g, '');
  if (s.startsWith('+880')) s = '0' + s.slice(4);
  else if (s.startsWith('880') && s.length === 13) s = '0' + s.slice(3);
  return s;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, SCRYPT_KEYLEN).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (typeof stored !== 'string') return false;
  const parts = stored.split(':');
  if (parts.length !== 2) return false;
  const [salt, hash] = parts;
  if (!salt || !hash) return false;
  let expected;
  try { expected = Buffer.from(hash, 'hex'); } catch { return false; }
  if (!expected.length) return false;
  let actual;
  try { actual = crypto.scryptSync(String(password), salt, expected.length); } catch { return false; }
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

/** Find a player by username (case-insensitive) or normalized phone number. */
export function findPlayerByIdentifier(s, identifier) {
  const raw = String(identifier ?? '').trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();
  const byUsername = s.players.find((p) => String(p.username || '').toLowerCase() === lower);
  if (byUsername) return byUsername;
  const phone = normalizePhone(raw);
  if (!phone) return null;
  return s.players.find((p) => normalizePhone(p.phone) === phone) || null;
}

/** Next sequential player id in the existing p001/p002… style. */
export function nextPlayerId(s) {
  let max = 0;
  for (const p of s.players) {
    const m = /^p(\d+)$/i.exec(String(p.id || ''));
    if (m) max = Math.max(max, Number(m[1]));
  }
  let n = max + 1;
  let id = 'p' + String(n).padStart(3, '0');
  while (s.players.some((p) => String(p.id || '').toLowerCase() === id)) {
    n += 1;
    id = 'p' + String(n).padStart(3, '0');
  }
  return id;
}

/** Deterministic BWP### referral code (existing pattern) with a collision fallback. */
export function uniqueReferralCode(s, player, bonuses) {
  let code = bonuses.referralCodeFor(player);
  if (s.players.some((p) => p.id !== player.id && bonuses.referralCodeFor(p) === code)) {
    code = 'BW' + crypto.randomBytes(3).toString('hex').toUpperCase();
  }
  return code;
}

function hueFor(username) {
  let h = 0;
  for (const ch of String(username || '')) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return h;
}

/**
 * Register POST /api/auth/register on the app.
 * deps: store, bonuses, publicPlayer, setSessionCookie, throttled, clearThrottle, nowIso.
 */
export function registerAuth(app, deps) {
  const { store, bonuses, publicPlayer, setSessionCookie, throttled, clearThrottle, nowIso } = deps;

  app.post('/api/auth/register', (req, res) => {
    const ip = req.ip || 'local';
    if (throttled(ip)) {
      return res.status(429).json({
        ok: false, error: 'too_many_attempts',
        message: 'অনেকবার চেষ্টা হয়েছে, কিছুক্ষণ পরে আবার চেষ্টা করুন / Too many attempts. Try again in a few minutes.',
      });
    }
    const body = req.body || {};
    const username = String(body.username ?? '').trim();
    const phone = normalizePhone(body.phone);
    const password = typeof body.password === 'string' ? body.password : '';
    const name = String(body.name ?? '').trim().slice(0, 60);
    const ref = String(body.ref ?? '').trim();

    if (!USERNAME_RE.test(username)) {
      return res.status(400).json({
        ok: false, error: 'invalid_username',
        message: 'ইউজারনেম ৪-২০ অক্ষরের হতে হবে (শুধু A-Z, a-z, 0-9, _) / Username must be 4-20 characters (letters, numbers, underscore)',
      });
    }
    if (!PHONE_RE.test(phone)) {
      return res.status(400).json({
        ok: false, error: 'invalid_phone',
        message: 'সঠিক মোবাইল নম্বর দিন (01XXXXXXXXX) / Enter a valid BD mobile number (01XXXXXXXXX)',
      });
    }
    if (password.length < 6) {
      return res.status(400).json({
        ok: false, error: 'weak_password',
        message: 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে / Password must be at least 6 characters',
      });
    }
    if (password.length > 128) {
      return res.status(400).json({
        ok: false, error: 'invalid_password',
        message: 'পাসওয়ার্ড অনেক বড় / Password is too long',
      });
    }

    const s = store.getState();
    if (s.players.some((p) => String(p.username || '').toLowerCase() === username.toLowerCase())) {
      return res.status(409).json({
        ok: false, error: 'username_taken',
        message: 'এই ইউজারনেম আগে থেকেই নেওয়া হয়েছে / Username is already taken',
      });
    }
    if (s.players.some((p) => normalizePhone(p.phone) === phone)) {
      return res.status(409).json({
        ok: false, error: 'phone_taken',
        message: 'এই মোবাইল নম্বর আগে থেকেই রেজিস্টার করা / Phone number is already registered',
      });
    }

    const now = nowIso();
    const id = nextPlayerId(s);
    const player = {
      id,
      name: name || username,
      username,
      phone,
      email: '',
      balance: 0,
      status: 'active',
      tier: 'Bronze',
      joinedAt: now,
      lastActiveAt: now,
      totalDeposit: 0,
      totalWithdraw: 0,
      totalBet: 0,
      totalWin: 0,
      kyc: 'pending',
      avatarHue: hueFor(username),
      passwordHash: hashPassword(password),
      referralCode: '',
      signupSource: 'player',
      limits: { minDeposit: 100, maxDeposit: 500000, minWithdraw: 200, maxWithdraw: 50000, dailyWithdrawLimit: 100000 },
      notes: [],
      tags: [],
    };
    player.referralCode = uniqueReferralCode(s, player, bonuses);
    s.players.push(player);

    // Link referral (existing referral engine) if a valid code was supplied.
    let referral = null;
    if (ref) {
      const r = bonuses.linkReferral(s, player, ref);
      if (!r.error) {
        store.addAudit('system', 'referral_link', `${player.id} referred by ${r.referrer.id} (${r.link.code})`);
        referral = { code: r.link.code, referrerId: r.referrer.id, referrerName: r.referrer.name, status: r.link.status };
      }
    }

    const token = store.createSession({ role: 'player', playerId: player.id, label: 'register' });
    setSessionCookie(res, token);
    store.addAudit('player:' + player.username, 'player_registered', `${player.id} ${player.username} (${player.phone})`);
    store.save();
    clearThrottle(ip);
    return res.json({ ok: true, token, role: 'player', user: publicPlayer(player), referral });
  });
}
