/**
 * Deterministic DEMO dataset generator.
 * Everything produced here is synthetic demo data (clearly labelled in the UI) and is only
 * used while DEMO_MODE is on or the live Agsoft API has not been verified.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defaultVipConfig } from './vip.js';

const CATALOG_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), 'ag-catalog.json');
export const AG_CATALOG = JSON.parse(fs.readFileSync(CATALOG_FILE, 'utf8'));

function mulberry32(seed) {
  let a = seed >>> 0;
  return function rand() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const POPULAR_DEFAULT = new Set([
  'Super Ace', 'Money Coming', 'Boxing King', 'Fortune Tiger',
  'Gates of Olympus', 'Sweet Bonanza', 'Mahjong Ways', 'Aviator',
]);

export const PROVIDERS = [
  { code: 'AG_HOT_JILI', slug: 'jili', name: 'JILI', nameBn: 'জিলি', tagline: 'Arcade-style slots & fishing favourites', taglineBn: 'আর্কেড স্টাইল স্লট ও ফিশিং ফেভারিট', icon: '🎯', color: '#f43f5e', color2: '#7c2d12' },
  { code: 'AG_HOT_PG', slug: 'pgsoft', name: 'PGSoft', nameBn: 'পিজিসফট', tagline: 'Pocket Games Soft — cinematic slots', taglineBn: 'পকেট গেমস সফট — সিনেমাটিক স্লট', icon: '🐯', color: '#f59e0b', color2: '#7c2d12' },
  { code: 'AG_HOT_PP', slug: 'pragmatic-play', name: 'Pragmatic Play', nameBn: 'প্র্যাগমেটিক প্লে', tagline: 'Pragmatic Play — big win slots', taglineBn: 'প্র্যাগমেটিক প্লে — বড় জয়ের স্লট', icon: '🍬', color: '#ec4899', color2: '#4c1d95' },
  { code: 'AG_HOT_BG', slug: 'bg', name: 'BG', nameBn: 'বিজি', tagline: 'Live casino, table, crash & arcade', taglineBn: 'লাইভ ক্যাসিনো, টেবিল, ক্র্যাশ ও আর্কেড', icon: '🎥', color: '#22d3ee', color2: '#164e63' },
  { code: 'AG_HOT_WG', slug: 'wg-games', name: 'WG Games', nameBn: 'ডব্লিউজি', tagline: 'WG — colourful slot adventures', taglineBn: 'ডব্লিউজি — রঙিন স্লট অ্যাডভেঞ্চার', icon: '🎮', color: '#14b8a6', color2: '#134e4a' },
  { code: 'AG_HOT_CP', slug: 'cp-games', name: 'CP Games', nameBn: 'সিপি', tagline: 'CP — classic slots & jackpots', taglineBn: 'সিপি — ক্লাসিক স্লট ও জ্যাকপট', icon: '🎰', color: '#f472b6', color2: '#831843' },
  { code: 'AG_HOT_JDB', slug: 'jdb', name: 'JDB', nameBn: 'জেডিবি', tagline: 'JDB — arcade-style slot hits', taglineBn: 'জেডিবি — আর্কেড স্টাইল স্লট', icon: '🀄', color: '#3b82f6', color2: '#1e3a8a' },
  { code: 'AG_HOT_FC', slug: 'fc', name: 'FC', nameBn: 'এফসি', tagline: 'FC — fast-paced slots', taglineBn: 'এফসি — দ্রুতগতির স্লট', icon: '⚽', color: '#22c55e', color2: '#14532d' },
  { code: 'AG_HOT_TADA', slug: 'tada', name: 'TADA', nameBn: 'তাদা', tagline: 'TADA — bold slot gaming', taglineBn: 'তাদা — দুঃসাহসী স্লট গেমিং', icon: '🎲', color: '#a855f7', color2: '#2e1065' },
  { code: 'AG_HOT_HSD', slug: 'hsd', name: 'HSD', nameBn: 'এইচএসডি', tagline: 'HSD — high-volatility slots', taglineBn: 'এইচএসডি — হাই ভোলাটিলিটি স্লট', icon: '🔥', color: '#ff7a1a', color2: '#7c2d12' },
  { code: 'HOT_EVO', slug: 'evoplay', name: 'Evoplay', nameBn: 'ইভোপ্লে', tagline: 'Evoplay — cinematic slot worlds', taglineBn: 'ইভোপ্লে — সিনেমাটিক স্লট', icon: '🎬', color: '#8b5cf6', color2: '#312e81' },
  { code: 'HOT_CQ9', slug: 'cq9', name: 'CQ9', nameBn: 'সিকিউ৯', tagline: 'CQ9 — Asian slot favourites', taglineBn: 'সিকিউ৯ — এশিয়ান স্লট ফেভারিট', icon: '🀄', color: '#22d3ee', color2: '#164e63' },
  { code: 'HOT_OAKS', slug: '3-oaks-gaming', name: '3 Oaks Gaming', nameBn: 'থ্রি ওকস', tagline: '3 Oaks Gaming — jackpot slots', taglineBn: 'থ্রি ওকস — জ্যাকপট স্লট', icon: '🍀', color: '#ef4444', color2: '#7f1d1d' },
];

const PROVIDER_BY_CODE = new Map(PROVIDERS.map((p) => [p.code, p]));
const FIXED_GAME_IDS = {
  '126': 'g001', // Fortune Tiger (PGSoft)
  'AG_PRAGMATIC_vs20fruitsw': 'g002', // Sweet Bonanza
  'SUPER_ACE': 'g014', // Super Ace (JILI)
  'AG_JILI_BoxingKing': 'g015', // Boxing King (JILI)
  'AVIATOR': 'g038', // Aviator (BG)
};

const GAME_SEED = [
  // [name, nameBn, provider, category, rtp, volatility, icon, c1, c2, badge]
  ['Fortune Tiger', 'ফরচুন টাইগার', 'PGSoft', 'slots', 96.81, 'high', '🐯', '#f59e0b', '#7c2d12', 'HOT'],
  ['Sweet Bonanza', 'সুইট বোনানজা', 'Pragmatic', 'slots', 96.51, 'high', '🍬', '#ec4899', '#6d28d9', 'HOT'],
  ['Gates of Olympus', 'গেটস অফ অলিম্পাস', 'Pragmatic', 'slots', 96.5, 'high', '⚡', '#38bdf8', '#1e3a8a', 'TOP'],
  ['Sugar Rush', 'শুগার রাশ', 'Pragmatic', 'slots', 96.5, 'high', '🍭', '#f472b6', '#4c1d95', ''],
  ['Starlight Princess', 'স্টারলাইট প্রিন্সেস', 'Pragmatic', 'slots', 96.5, 'high', '👑', '#a78bfa', '#1e1b4b', ''],
  ['Mahjong Ways', 'মাহজং ওয়েজ', 'PGSoft', 'slots', 96.92, 'medium', '🀄', '#22c55e', '#14532d', 'TOP'],
  ['Wild Bandito', 'ওয়াইল্ড বান্দিতো', 'PGSoft', 'slots', 96.7, 'medium', '🎺', '#f97316', '#7f1d1d', ''],
  ['Dragon Hatch', 'ড্রাগন হ্যাচ', 'PGSoft', 'slots', 96.81, 'medium', '🐉', '#10b981', '#064e3b', ''],
  ['Buffalo King', 'বাফেলো কিং', 'Pragmatic', 'slots', 96.06, 'high', '🦬', '#d97706', '#451a03', ''],
  ['The Dog House', 'দ্য ডগ হাউস', 'Pragmatic', 'slots', 96.51, 'high', '🐶', '#fb7185', '#831843', ''],
  ['Big Bass Bonanza', 'বিগ ব্যাস বোনানজা', 'Pragmatic', 'slots', 96.71, 'medium', '🎣', '#34d399', '#0f766e', ''],
  ['Book of Dead', 'বুক অফ ডেড', 'Pragmatic', 'slots', 96.21, 'high', '📜', '#fbbf24', '#78350f', ''],
  ['Money Coming', 'মানি কামিং', 'JILI', 'slots', 96.5, 'medium', '💰', '#eab308', '#713f12', 'HOT'],
  ['Super Ace', 'সুপার এইস', 'JILI', 'slots', 96.5, 'high', '🃏', '#ef4444', '#450a0a', ''],
  ['Boxing King', 'বক্সিং কিং', 'JILI', 'slots', 96.4, 'high', '🥊', '#f43f5e', '#3b0764', 'NEW'],
  ['Lucky Neko', 'লাকি নেকো', 'PGSoft', 'slots', 96.88, 'medium', '🐱', '#fda4af', '#9d174d', ''],
  ['Caishen Wins', 'কাইশেন উইনস', 'PGSoft', 'slots', 96.72, 'high', '🧧', '#f87171', '#7f1d1d', ''],
  ["Genie's 3 Wishes", 'জিনির ৩ উইশ', 'Pragmatic', 'slots', 96.5, 'high', '🧞', '#818cf8', '#312e81', ''],
  ['Treasures of Aztec', 'ট্রেজার অফ অ্যাজটেক', 'Pragmatic', 'slots', 96.5, 'high', '🏺', '#f59e0b', '#365314', ''],
  ['Candy Bonanza', 'ক্যান্ডি বোনানজা', 'Pragmatic', 'slots', 96.5, 'medium', '🍫', '#fb923c', '#7c2d12', ''],
  // Fish
  ['Jackpot Fishing', 'জ্যাকপট ফিশিং', 'JILI', 'fish', 96.0, 'medium', '🐠', '#06b6d4', '#164e63', 'HOT'],
  ['Dragon Fishing', 'ড্রাগন ফিশিং', 'JILI', 'fish', 96.0, 'high', '🐲', '#14b8a6', '#134e4a', ''],
  ['Ocean King', 'ওশান কিং', 'BG', 'fish', 96.0, 'medium', '🦈', '#3b82f6', '#1e3a8a', ''],
  ['Bombing Fishing', 'বম্বিং ফিশিং', 'JILI', 'fish', 96.0, 'high', '💣', '#f97316', '#7c2d12', ''],
  ['Cai Shen Fishing', 'কাইশেন ফিশিং', 'JILI', 'fish', 96.0, 'medium', '🐟', '#eab308', '#713f12', ''],
  ['All-star Fishing', 'অল-স্টার ফিশিং', 'JILI', 'fish', 96.0, 'medium', '🎣', '#22d3ee', '#0e7490', 'NEW'],
  // Live
  ['Live Roulette', 'লাইভ রুলেট', 'BG', 'live', 97.3, 'low', '🎡', '#dc2626', '#450a0a', 'LIVE'],
  ['Live Blackjack', 'লাইভ ব্ল্যাকজ্যাক', 'BG', 'live', 99.5, 'low', '🃏', '#16a34a', '#052e16', 'LIVE'],
  ['Live Baccarat', 'লাইভ ব্যাকারাত', 'BG', 'live', 98.94, 'low', '🎴', '#f59e0b', '#78350f', 'LIVE'],
  ['Live Dragon Tiger', 'লাইভ ড্রাগন টাইগার', 'BG', 'live', 96.73, 'low', '🐉', '#f43f5e', '#4c0519', ''],
  ['Live Sic Bo', 'লাইভ সিক বো', 'BG', 'live', 97.22, 'low', '🎲', '#8b5cf6', '#2e1065', ''],
  ['Live Andar Bahar', 'লাইভ আন্দর বাহার', 'BG', 'live', 97.0, 'low', '🪔', '#f97316', '#431407', ''],
  // Table
  ['Teen Patti', 'তিন পাত্তি', 'BG', 'table', 97.0, 'medium', '♠️', '#0ea5e9', '#0c4a6e', 'HOT'],
  ['Rummy Classic', 'রামি ক্লাসিক', 'BG', 'table', 97.0, 'medium', '♦️', '#ef4444', '#7f1d1d', ''],
  ['European Roulette', 'ইউরোপিয়ান রুলেট', 'BG', 'table', 97.3, 'low', '🎯', '#22c55e', '#14532d', ''],
  ['Classic Blackjack', 'ক্লাসিক ব্ল্যাকজ্যাক', 'BG', 'table', 99.5, 'low', '🂡', '#6366f1', '#1e1b4b', ''],
  ['Baccarat Classic', 'ব্যাকারাত ক্লাসিক', 'BG', 'table', 98.94, 'low', '🎰', '#d97706', '#451a03', ''],
  ['Caribbean Poker', 'ক্যারিবিয়ান পোকার', 'BG', 'table', 97.4, 'medium', '🃏', '#0891b2', '#083344', ''],
  // Crash
  ['Aviator', 'এভিয়েটর', 'BG', 'crash', 97.0, 'high', '✈️', '#ef4444', '#450a0a', 'HOT'],
  ['JetX', 'জেটএক্স', 'BG', 'crash', 97.0, 'high', '🚀', '#f97316', '#431407', ''],
  ['Crash Rocket', 'ক্র্যাশ রকেট', 'BG', 'crash', 97.0, 'high', '🛸', '#8b5cf6', '#2e1065', ''],
  ['Limbo', 'লিম্বো', 'BG', 'crash', 99.0, 'high', '📈', '#10b981', '#022c22', ''],
  ['Double', 'ডাবল', 'BG', 'crash', 97.0, 'high', '🔴', '#e11d48', '#4c0519', ''],
  // Arcade
  ['Plinko', 'প্লিনকো', 'BG', 'arcade', 99.0, 'medium', '🔻', '#38bdf8', '#0c4a6e', ''],
  ['Mines', 'মাইনস', 'BG', 'arcade', 99.0, 'medium', '💎', '#a3e635', '#1a2e05', 'NEW'],
  ['Dice', 'ডাইস', 'BG', 'arcade', 99.0, 'medium', '🎲', '#c084fc', '#3b0764', ''],
  ['Keno', 'কেনো', 'BG', 'arcade', 95.0, 'medium', '🔢', '#fbbf24', '#713f12', ''],
  ['Hi-Lo', 'হাই-লো', 'BG', 'arcade', 99.0, 'medium', '🔼', '#2dd4bf', '#134e4a', ''],
  ['Penalty Shootout', 'পেনাল্টি শুটআউট', 'BG', 'arcade', 97.0, 'medium', '⚽', '#4ade80', '#14532d', ''],
  // Extra JILI titles (not popular) so the JILI page has a "more games" section below Popular
  ['Charge Buffalo', 'চার্জ বাফেলো', 'JILI', 'slots', 96.5, 'high', '🐃', '#f97316', '#7c2d12', ''],
  ['Golden Empire', 'গোল্ডেন এম্পায়ার', 'JILI', 'slots', 96.4, 'medium', '🏛️', '#eab308', '#78350f', ''],
];

export const CATEGORIES = [
  { id: 'all', label: 'All Games', labelBn: 'সব গেম', icon: '🎮' },
  { id: 'slots', label: 'Slots', labelBn: 'স্লট', icon: '🎰' },
  { id: 'fish', label: 'Fish', labelBn: 'ফিশ', icon: '🐟' },
  { id: 'live', label: 'Live Casino', labelBn: 'লাইভ', icon: '🎥' },
  { id: 'table', label: 'Table', labelBn: 'টেবিল', icon: '🃏' },
  { id: 'crash', label: 'Crash', labelBn: 'ক্র্যাশ', icon: '🚀' },
  { id: 'arcade', label: 'Arcade', labelBn: 'আর্কেড', icon: '🕹️' },
];

const PLAYER_SEED = [
  ['Rakib Hasan', 'rakib_hasan', '01712xxxx01', 18450, 'active', 'Gold', 210],
  ['Sadia Afrin', 'sadia_afrin', '01823xxxx02', 9200, 'active', 'Silver', 160],
  ['Tanvir Ahmed', 'tanvir_ahmed', '01934xxxx03', 33100, 'active', 'Platinum', 320],
  ['Mehedi Hasan', 'mehedi_h', '01645xxxx04', 5400, 'active', 'Silver', 95],
  ['Nusrat Jahan', 'nusrat_j', '01556xxxx05', 12750, 'active', 'Gold', 140],
  ['Arif Chowdhury', 'arif_c', '01767xxxx06', 820, 'blocked', 'Bronze', 60],
  ['Sumaiya Akter', 'sumaiya_a', '01878xxxx07', 26300, 'active', 'Platinum', 280],
  ['Jahid Islam', 'jahid_islam', '01989xxxx08', 6750, 'active', 'Silver', 110],
  ['Farhana Yasmin', 'farhana_y', '01690xxxx09', 15100, 'active', 'Gold', 175],
  ['Sabbir Rahman', 'sabbir_r', '01501xxxx10', 3200, 'active', 'Bronze', 45],
  ['Imran Kabir', 'imran_k', '01712xxxx11', 41900, 'active', 'Platinum', 350],
  ['Tania Sultana', 'tania_s', '01823xxxx12', 11300, 'active', 'Gold', 130],
  ['Shakib Al Amin', 'shakib_a', '01934xxxx13', 7480, 'active', 'Silver', 85],
  ['Mim Akter', 'mim_akter', '01645xxxx14', 22600, 'active', 'Gold', 190],
];

const PROMO_SEED = [
  ['Welcome Bonus', 'ওয়েলকাম বোনাস', '100% first deposit bonus up to ৳5,000 for new players.', 'নতুন প্লেয়ারদের জন্য প্রথম ডিপোজিটে ১০০% বোনাস, সর্বোচ্চ ৳৫,০০০।', 5000, 'welcome', '🎁', '#8b5cf6', '#4c1d95'],
  ['Daily Cashback', 'ডেইলি ক্যাশব্যাক', 'Get 5% cashback on net losses every day, credited within 1 hour.', 'প্রতিদিনের নেট লসে ৫% ক্যাশব্যাক, ১ ঘণ্টার মধ্যে যোগ হবে।', 1000, 'cashback', '💸', '#f59e0b', '#7c2d12'],
  ['Free Spins Friday', 'ফ্রি স্পিন ফ্রাইডে', '50 free spins on selected slot games every Friday.', 'প্রতি শুক্রবার নির্বাচিত স্লট গেমে ৫০টি ফ্রি স্পিন।', 500, 'freespins', '🎰', '#ec4899', '#6d28d9'],
  ['VIP Reload', 'ভিআইপি রিলোড', 'Gold tier and above get a 20% reload bonus every weekend.', 'গোল্ড টিয়ার ও উপরে প্রতি সপ্তাহান্তে ২০% রিলোড বোনাস।', 2500, 'vip', '👑', '#22c55e', '#14532d'],
  ['Refer & Earn', 'রেফার ও আর্ন', 'Invite a friend and earn ৳200 after their first deposit.', 'বন্ধুকে আমন্ত্রণ জানান, প্রথম ডিপোজিটের পর ৳২০০ পান।', 200, 'referral', '🤝', '#06b6d4', '#164e63'],
  ['Weekend Tournament', 'উইকেন্ড টুর্নামেন্ট', '৳1,00,000 prize pool across slots and crash games.', 'স্লট ও ক্র্যাশ গেমে ৳১,০০,০০০ প্রাইজ পুল।', 10000, 'tournament', '🏆', '#ef4444', '#7f1d1d'],
];

export const DISABLED_DEFAULT = new Set(['Book of Dead', 'Cai Shen Fishing']);

export function buildGames() {
  const used = new Set(Object.values(FIXED_GAME_IDS));
  let seq = 1;
  const nextId = () => {
    while (true) {
      const id = 'g' + String(seq++).padStart(3, '0');
      if (!used.has(id)) { used.add(id); return id; }
    }
  };
  return AG_CATALOG.map((c, i) => {
    const prov = PROVIDER_BY_CODE.get(c.provider) || {};
    const providerName = c.providerName || prov.name || c.provider;
    const id = FIXED_GAME_IDS[c.code] || nextId();
    used.add(id);
    const sort = c.code === 'SUPER_ACE' ? 1 : c.code === 'AVIATOR' ? 2 : (i + 1) * 10;
    return {
      id,
      code: c.code,
      name: c.name,
      nameBn: c.nameBn || c.name,
      provider: providerName,
      providerCode: c.provider,
      category: c.category || 'slots',
      rtp: 96,
      volatility: 'medium',
      icon: prov.icon || '🎮',
      gradient: [prov.color || '#7c5cff', prov.color2 || '#1e1b4b'],
      badge: '',
      enabled: c.enabled !== false,
      popular: Boolean(c.popular),
      sort,
      image: c.image || null,
      source: 'demo',
      demo: true,
    };
  });
}

export function buildSeed(now = new Date()) {
  const rand = mulberry32(20261225);
  const nowMs = now.getTime();
  const dayMs = 86400000;
  const iso = (ms) => new Date(ms).toISOString();
  const round2 = (n) => Math.round(n * 100) / 100;
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];

  const games = buildGames();

  const players = PLAYER_SEED.map((p, i) => {
    const joinedMs = nowMs - (p[6] + 40) * dayMs;
    return {
      id: 'p' + String(i + 1).padStart(3, '0'),
      name: p[0],
      username: p[1],
      phone: p[2],
      email: p[1] + '@demo.agsoft.local',
      balance: p[3],
      status: p[4],
      tier: p[5],
      joinedAt: iso(joinedMs),
      lastActiveAt: iso(nowMs - Math.floor(rand() * 36) * 3600000),
      totalDeposit: 0,
      totalWithdraw: 0,
      totalBet: 0,
      totalWin: 0,
      kyc: p[4] === 'blocked' ? 'pending' : pick(['verified', 'verified', 'pending']),
      avatarHue: (i * 47) % 360,
    };
  });

  const transactions = [];
  const bets = [];
  let txnSeq = 1000;
  let betSeq = 5000;

  const methods = ['bKash', 'Nagad', 'Rocket', 'USDT-TRC20', 'Bank Transfer'];
  const activePlayers = players.filter((p) => p.status === 'active');

  // Completed deposits & withdrawals across the last 14 days
  for (let d = 13; d >= 0; d--) {
    const dayStart = nowMs - d * dayMs;
    const depCount = 3 + Math.floor(rand() * 4);
    for (let k = 0; k < depCount; k++) {
      const p = pick(activePlayers);
      const amount = round2((Math.floor(rand() * 12) + 2) * 500 + Math.floor(rand() * 9) * 100);
      const at = dayStart - Math.floor(rand() * 10 * 3600000);
      transactions.push({
        id: 'TX' + ++txnSeq,
        playerId: p.id,
        type: 'deposit',
        amount,
        status: 'completed',
        method: pick(methods),
        ref: 'DEP-' + txnSeq,
        note: 'Demo deposit',
        createdAt: iso(at),
        processedAt: iso(at + 60000),
        processedBy: 'system',
        demo: true,
      });
      p.totalDeposit = round2(p.totalDeposit + amount);
    }
    const wdCount = 1 + Math.floor(rand() * 3);
    for (let k = 0; k < wdCount; k++) {
      const p = pick(activePlayers);
      const amount = round2((Math.floor(rand() * 8) + 1) * 500 + Math.floor(rand() * 9) * 100);
      const at = dayStart - Math.floor(rand() * 10 * 3600000);
      transactions.push({
        id: 'TX' + ++txnSeq,
        playerId: p.id,
        type: 'withdrawal',
        amount,
        status: 'completed',
        method: pick(methods),
        ref: 'WDR-' + txnSeq,
        note: 'Demo withdrawal',
        createdAt: iso(at),
        processedAt: iso(at + 2 * 3600000),
        processedBy: 'admin',
        demo: true,
      });
      p.totalWithdraw = round2(p.totalWithdraw + amount);
    }
  }

  // Pending queue: withdrawals + a couple of deposits
  const pendingWithdrawals = [
    ['p003', 5000, 'bKash'], ['p007', 3500, 'Nagad'], ['p011', 8000, 'USDT-TRC20'],
    ['p001', 2500, 'bKash'], ['p014', 4200, 'Bank Transfer'], ['p005', 1500, 'Rocket'],
  ];
  pendingWithdrawals.forEach(([pid, amount, method], i) => {
    transactions.push({
      id: 'TX' + ++txnSeq,
      playerId: pid,
      type: 'withdrawal',
      amount,
      status: 'pending',
      method,
      ref: 'WDR-' + txnSeq,
      note: 'Awaiting admin approval',
      createdAt: iso(nowMs - (i + 1) * 3600000 - Math.floor(rand() * 1800000)),
      processedAt: null,
      processedBy: null,
      demo: true,
    });
  });
  [['p002', 2000, 'bKash'], ['p009', 3000, 'Nagad']].forEach(([pid, amount, method], i) => {
    transactions.push({
      id: 'TX' + ++txnSeq,
      playerId: pid,
      type: 'deposit',
      amount,
      status: 'pending',
      method,
      ref: 'DEP-' + txnSeq,
      note: 'Awaiting manual verification',
      createdAt: iso(nowMs - (i + 2) * 2700000),
      processedAt: null,
      processedBy: null,
      demo: true,
    });
  });

  // A few rejected + bonus entries for filter variety
  transactions.push({
    id: 'TX' + ++txnSeq, playerId: 'p006', type: 'withdrawal', amount: 900, status: 'rejected',
    method: 'bKash', ref: 'WDR-' + txnSeq, note: 'Account blocked', createdAt: iso(nowMs - 2 * dayMs),
    processedAt: iso(nowMs - 2 * dayMs + 3600000), processedBy: 'admin', demo: true,
  });
  [['p001', 500], ['p004', 300], ['p010', 250], ['p012', 700]].forEach(([pid, amount], i) => {
    transactions.push({
      id: 'TX' + ++txnSeq, playerId: pid, type: 'bonus', amount, status: 'completed',
      method: 'Promo', ref: 'BNS-' + txnSeq, note: 'Demo promotion bonus',
      createdAt: iso(nowMs - (i + 1) * dayMs - 7200000), processedAt: iso(nowMs - (i + 1) * dayMs - 7100000), processedBy: 'system', demo: true,
    });
  });

  // Bets across the last 14 days
  const betTable = [
    ['slots', 0.44], ['fish', 0.14], ['live', 0.14], ['table', 0.1], ['crash', 0.12], ['arcade', 0.06],
  ];
  function pickCategory() {
    const r = rand();
    let acc = 0;
    for (const [cat, w] of betTable) { acc += w; if (r <= acc) return cat; }
    return 'slots';
  }
  for (let d = 13; d >= 0; d--) {
    const count = 16 + Math.floor(rand() * 10);
    for (let k = 0; k < count; k++) {
      const p = pick(activePlayers);
      const cat = pickCategory();
      const pool = games.filter((g) => g.category === cat);
      const g = pick(pool.length ? pool : games);
      const at = nowMs - d * dayMs - Math.floor(rand() * 20 * 3600000);
      if (at > nowMs) continue;
      const betAmount = round2(pick([10, 20, 20, 50, 50, 100, 100, 200, 250, 500, 1000]));
      // House edge: most rounds lose; occasional wins.
      const winRoll = rand();
      let multiplier = 0;
      if (winRoll > 0.94) multiplier = round2(1.2 + rand() * 2.5);
      else if (winRoll > 0.885) multiplier = round2(3 + rand() * 9);
      else if (winRoll > 0.878) multiplier = round2(12 + rand() * 38);
      const winAmount = multiplier > 0 ? round2(betAmount * multiplier) : 0;
      bets.push({
        id: 'BT' + ++betSeq,
        roundId: 'RD-' + d + '-' + betSeq,
        playerId: p.id,
        gameId: g.id,
        gameName: g.name,
        provider: g.provider,
        category: g.category,
        betAmount,
        winAmount,
        multiplier,
        createdAt: iso(at),
        demo: true,
      });
      p.totalBet = round2(p.totalBet + betAmount);
      p.totalWin = round2(p.totalWin + winAmount);
    }
  }

  // A handful of promo claims
  const promoClaims = [];
  [['pr1', 'p001', 500], ['pr2', 'p004', 300], ['pr6', 'p007', 1000]].forEach(([promoId, playerId, amount], i) => {
    promoClaims.push({ id: 'CL' + (i + 1), promoId, playerId, amount, claimedAt: iso(nowMs - (i + 2) * dayMs), demo: true });
  });

  const promotions = PROMO_SEED.map((p, i) => ({
    id: 'pr' + (i + 1),
    title: p[0], titleBn: p[1], desc: p[2], descBn: p[3],
    bonus: p[4], type: p[5], icon: p[6], gradient: [p[7], p[8]],
    wagering: [10, 5, 15, 8, 3, 20][i] || 5,
    endsAt: iso(nowMs + (i + 3) * dayMs),
    active: true,
    demo: true,
  }));

  return {
    meta: {
      version: 1,
      seededAt: iso(nowMs),
      demo: true,
      note: 'Synthetic demo dataset. Not real Agsoft data.',
    },
    settings: {
      node: 'asia',
      feeRate: 6,
    usdRate: 125.4564,
    agsoftWalletId: '5785',
    agsoftWalletBalanceBdt: 9614.825,
    agsoftMinBalanceUsd: 50,
    agsoftWalletNote: 'Agsoft Merchant Game Wallet (Business-Type 1, BDT) — ৬% GGR ফি ও সেটেলমেন্ট এখান থেকেই কাটে।',
      walletMode: 'single',
      currency: 'BDT',
      maintenance: false,
      minDeposit: 100,
      minWithdraw: 200,
      maxWithdraw: 50000,
      operatorPassword: 'operator123',
      paymentMethods: [
        { id: 'bkash', name: 'bKash', nameBn: 'বিকাশ', icon: '📱', color: '#e2136e', accountType: 'Personal', accountNumber: '01712-345678', minAmount: 100, maxAmount: 50000, bonusPercent: 5, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo bKash number, then submit the form. Demo only — no real money.' },
        { id: 'nagad', name: 'Nagad', nameBn: 'নগদ', icon: '💳', color: '#f6921e', accountType: 'Personal', accountNumber: '01823-456789', minAmount: 100, maxAmount: 50000, bonusPercent: 4, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo Nagad number, then submit the form. Demo only.' },
        { id: 'rocket', name: 'Rocket', nameBn: 'রকেট', icon: '🚀', color: '#8c3494', accountType: 'Personal', accountNumber: '01934-567890', minAmount: 100, maxAmount: 30000, bonusPercent: 3, feePercent: 1.5, enabled: true, instructions: 'Send money to the demo Rocket number, then submit the form. Demo only.' },
        { id: 'usdt', name: 'USDT-TRC20', nameBn: 'ইউএসডিটি', icon: '🪙', color: '#26a17b', accountType: 'TRC20', accountNumber: 'TDEMO9xKp2Qw7Lm3Rt5Yz8Bn4Vc6', minAmount: 500, maxAmount: 200000, bonusPercent: 6, feePercent: 0, enabled: true, instructions: 'Send USDT (TRC20) to the demo wallet address. Demo only — never send real funds.' },
      ],
    },
    players,
    games,
    transactions,
    bets,
    promotions,
    promoClaims,
    announcements: [{
      id: 'AN1',
      message: '🎉 Weekend Tournament — ৳1,00,000 prize pool across slots & crash games!',
      messageBn: '🎉 উইকেন্ড টুর্নামেন্ট — স্লট ও ক্র্যাশ গেমে ৳১,০০,০০০ প্রাইজ পুল!',
      tone: 'gold', active: true, createdAt: iso(nowMs), updatedAt: iso(nowMs), createdBy: 'system',
    }],
    sessions: [],
    vip: defaultVipConfig(),
    vipClaims: [],
    vipProgress: {},
    audit: [{ id: 'AU1', at: iso(nowMs), actor: 'system', action: 'seed', detail: 'Demo dataset generated' }],
  };
}
