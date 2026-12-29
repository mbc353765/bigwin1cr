/* ============================================================
   BigWin1CR — Baji9-style premium casino lobby (home.js)
   Exports shell chrome, game cards, lobby view, bottom sheets
   (Menu / Deposit / Agent / Support / Transfer / Providers).
   All new CSS lives in home.css. Everything is DEMO-labelled.
   ============================================================ */

const FAV_KEY = 'ag_favs';
const RECENT_KEY = 'ag_recent';
const HIDE_KEY = 'ag_hide_balance';
const LANG_KEY = 'ag_lang';

/* AI-generated UHD cover artwork (public/img/home/*.webp + *.png) */
const ART_BY_ID = {
  g014: 'super-ace', g001: 'fortune-tiger', g002: 'sweet-bonanza', g003: 'gates-of-olympus',
  g013: 'money-coming', g015: 'boxing-king', g021: 'jackpot-fishing', g022: 'dragon-fishing',
  g039: 'aviator', g027: 'live-roulette', g008: 'dragon-hatch', g004: 'sugar-rush',
  g006: 'mahjong-ways', g007: 'wild-bandito', g009: 'buffalo-king', g011: 'big-bass-bonanza',
  g005: 'starlight-princess', g023: 'ocean-king', g033: 'teen-patti', g040: 'jetx',
  g044: 'plinko', g029: 'live-baccarat',
};
const ART_BY_NAME = {
  'super ace': 'super-ace', 'fortune tiger': 'fortune-tiger', 'sweet bonanza': 'sweet-bonanza',
  'gates of olympus': 'gates-of-olympus', 'money coming': 'money-coming', 'boxing king': 'boxing-king',
  'jackpot fishing': 'jackpot-fishing', 'dragon fishing': 'dragon-fishing', 'aviator': 'aviator',
  'live roulette': 'live-roulette', 'dragon hatch': 'dragon-hatch', 'sugar rush': 'sugar-rush',
  'mahjong ways': 'mahjong-ways', 'wild bandito': 'wild-bandito', 'buffalo king': 'buffalo-king',
  'big bass bonanza': 'big-bass-bonanza', 'starlight princess': 'starlight-princess',
  'ocean king': 'ocean-king', 'teen patti': 'teen-patti', 'jetx': 'jetx', 'plinko': 'plinko',
  'live baccarat': 'live-baccarat',
};

/* ------------------------------ tiny storage helpers ------------------------------ */
const readLS = (key, fallback) => { try { const v = JSON.parse(localStorage.getItem(key)); return v ?? fallback; } catch { return fallback; } };
const writeLS = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ } };
const getFavs = () => { const v = readLS(FAV_KEY, []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; };
const getRecent = () => { const v = readLS(RECENT_KEY, []); return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []; };
const isHidden = () => readLS(HIDE_KEY, false) === true;
const getLang = () => (localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'bn');

export function recordRecent(id) {
  if (!id) return;
  const list = getRecent().filter((x) => x !== id);
  list.unshift(id);
  writeLS(RECENT_KEY, list.slice(0, 12));
}

function artSlug(g) {
  if (!g) return null;
  return ART_BY_ID[g.id] || ART_BY_NAME[String(g.name || '').trim().toLowerCase()] || null;
}
function artFor(g) {
  // Live Agsoft games use their bundled /img/ag/ cover or provider-hosted cover URL when present.
  if (g?.image && (String(g.image).startsWith('/img/ag/') || g.source === 'agsoft' || /^(https?:)?\/\//i.test(g.image))) {
    return { webp: g.image, png: g.image };
  }
  // Live Agsoft games without a bundled cover fall back to a branded gradient poster
  // (never to unrelated AI artwork). Demo games keep the local /img/home art.
  if (g?.source === 'agsoft') return { webp: null, png: null };
  const slug = artSlug(g);
  if (slug) return { webp: `/img/home/${slug}.webp`, png: `/img/home/${slug}.png` };
  if (g?.image) return { webp: g.image, png: g.image };
  // Missing cover: use vivid category artwork so the lobby never falls back to a
  // flat, demo-looking gradient tile.
  const catArt = {
    slots: '/img/cat-slots.jpg', fish: '/img/cat-fish.jpg', live: '/img/cat-live.jpg',
    table: '/img/cat-table.jpg', crash: '/img/cat-crash.jpg', arcade: '/img/cat-arcade.jpg',
  }[g?.category];
  if (catArt) return { webp: catArt, png: catArt };
  return { webp: null, png: null };
}
const providerClass = (name) => 'pb-' + String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');

/* Live provider name -> bundled logo code (providers/<CODE>.webp inside ag-covers.zip). */
const PROVIDER_LOGO_BY_NAME = {
  pgsoft: 'AG_HOT_PG', 'pocket games soft': 'AG_HOT_PG',
  'pragmatic play': 'AG_HOT_PP', pragmatic: 'AG_HOT_PP',
  jili: 'AG_HOT_JILI',
  'wg games': 'AG_HOT_WG', wg: 'AG_HOT_WG',
  'cp games': 'AG_HOT_CP', cp: 'AG_HOT_CP',
  jdb: 'AG_HOT_JDB',
  fc: 'AG_HOT_FC',
  bg: 'AG_HOT_BG',
  tada: 'AG_HOT_TADA',
  hsd: 'AG_HOT_HSD',
  evoplay: 'HOT_EVO',
  cq9: 'HOT_CQ9',
  oaks: 'HOT_OAKS', '3 oaks gaming': 'HOT_OAKS', '3 oaks': 'HOT_OAKS',
};
export function providerLogoCode(p) {
  const name = String(p?.name || '').trim().toLowerCase();
  const slug = String(p?.slug || '').trim().toLowerCase();
  return PROVIDER_LOGO_BY_NAME[name] || PROVIDER_LOGO_BY_NAME[slug] || null;
}

/* Brand-accurate provider accents (used as subtle borders/glow, never loud fills). */
const PROVIDER_BRAND = {
  jili: '#ff4d6d', pgsoft: '#ffb020', 'pocket games soft': '#ffb020',
  'pragmatic play': '#ec4899', pragmatic: '#ec4899',
  'wg games': '#14b8a6', wg: '#14b8a6',
  'cp games': '#f472b6', cp: '#f472b6',
  jdb: '#3b82f6', fc: '#22c55e', bg: '#2dd4bf',
  tada: '#a855f7', hsd: '#ff7a1a', evoplay: '#8b5cf6', cq9: '#22d3ee',
  '3 oaks gaming': '#ef4444', '3 oaks': '#ef4444', oaks: '#ef4444',
};
export function providerBrand(p) {
  const key = String(p?.name || p?.slug || p || '').trim().toLowerCase();
  return PROVIDER_BRAND[key] || '#7c5cff';
}

/* Wide wordmark logos need a little more horizontal room than square emblems. */
const WIDE_LOGO_CODES = new Set(['AG_HOT_BG', 'AG_HOT_HSD', 'HOT_OAKS', 'AG_HOT_JDB', 'AG_HOT_JILI', 'AG_HOT_TADA', 'AG_HOT_WG', 'HOT_CQ9', 'HOT_EVO']);

/* Crisp inline SVG icon set (no external deps, no emoji fonts needed). */
const BW_SVG_PATHS = {
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  home: '<path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9.5V20h13V9.5"/><path d="M9.8 20v-5.2h4.4V20"/>',
  gift: '<rect x="3.5" y="8" width="17" height="12" rx="2"/><path d="M3.5 12h17M12 8v12"/><path d="M12 8c-1.5-3-5-3.5-5-1.5S9.5 8 12 8Zm0 0c1.5-3 5-3.5 5-1.5S14.5 8 12 8Z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  headset: '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="2.5" y="13" width="4" height="6.5" rx="1.8"/><rect x="17.5" y="13" width="4" height="6.5" rx="1.8"/><path d="M19.5 19.5a2.5 2.5 0 0 1-2.5 2.5h-3"/>',
  user: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/>',
  eye: '<path d="M2.5 12S6 6 12 6s9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z"/><circle cx="12" cy="12" r="2.6"/>',
  eyeOff: '<path d="M3 3l18 18"/><path d="M10.6 6.2A9.7 9.7 0 0 1 12 6c6 0 9.5 6 9.5 6a17 17 0 0 1-3 3.6M6.3 7.7A17 17 0 0 0 2.5 12S6 18 12 18c1.3 0 2.5-.3 3.6-.7"/><path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.5-4M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.5 4M20 20v-4h-4"/>',
  swap: '<path d="M4 8h14l-3-3M20 16H6l3 3"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="M16 16l4.5 4.5"/>',
  copy: '<rect x="8" y="8" width="11" height="11" rx="2.5"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  logout: '<path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4"/><path d="M15 8l4 4-4 4M19 12H9"/>',
  wallet: '<path d="M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V7Z"/><path d="M4 9h16"/><circle cx="16" cy="14" r="1.2" fill="currentColor" stroke="none"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.3-5.6L4 8.5"/><path d="M4 4v4.5h4.5"/><path d="M12 8v4l2.8 1.7"/>',
  receipt: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3Z"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  gamepad: '<path d="M7 8h10a4 4 0 0 1 3.8 5.2l-1 3.3a2 2 0 0 1-3.4.8L14.5 15h-5l-1.9 2.3a2 2 0 0 1-3.4-.8l-1-3.3A4 4 0 0 1 7 8Z"/><path d="M8.5 11v3M7 12.5h3"/><circle cx="16" cy="12" r=".8" fill="currentColor" stroke="none"/><circle cx="17.8" cy="13.6" r=".8" fill="currentColor" stroke="none"/>',
  layers: '<path d="M12 3l9 5-9 5-9-5 9-5Z"/><path d="M3 12l9 5 9-5M3 16l9 5 9-5"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
  ticket: '<path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2.2a1.8 1.8 0 0 0 0 3.6V16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2.2a1.8 1.8 0 0 0 0-3.6V8Z"/><path d="M14 6v12" stroke-dasharray="2 2.4"/>',
  deposit: '<path d="M12 4v10M8 10l4 4 4-4"/><path d="M5 17v2a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-2"/>',
  withdraw: '<path d="M12 15V5M8 9l4-4 4 4"/><path d="M5 17v2a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-2"/>',
  transfer: '<path d="M5 9h14l-3.5-3.5M19 15H5l3.5 3.5"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19a6 6 0 0 1 12 0"/><path d="M16 5.5a3 3 0 0 1 0 5.8M17.5 14.2A5 5 0 0 1 21 19"/>',
  flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5Z"/>',
  heart: '<path d="M12 20s-7-4.4-7-9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 7 3.5C19 15.6 12 20 12 20Z"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 1.8"/>',
  slots: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M9 5v14M15 5v14"/><path d="M6 12h.01M12 12h.01M18 12h.01" stroke-width="2.4"/>',
  fish: '<path d="M3 12c2.8-3.6 6.2-5 9-5 3.4 0 6 2 8 5-2 3-4.6 5-8 5-2.8 0-6.2-1.4-9-5Z"/><path d="M20 12l2-3.2v6.4L20 12Z"/><circle cx="8.2" cy="10.8" r="1" fill="currentColor" stroke="none"/>',
  live: '<circle cx="12" cy="12" r="8.5"/><path d="M10 8.6l5.2 3.4L10 15.4V8.6Z" fill="currentColor" stroke="none"/>',
  cards: '<rect x="7" y="4" width="10.5" height="15" rx="2"/><path d="M4.5 7.5v9.7A2.3 2.3 0 0 0 6.8 19.5h7.4"/><path d="M12.2 8.3l2 2.7-2 2.7-2-2.7 2-2.7Z"/>',
  rocket: '<path d="M12 3c3 1.8 4.7 5.2 4.7 9l-1.9 3.4H9.2L7.3 12C7.3 8.2 9 4.8 12 3Z"/><circle cx="12" cy="9.4" r="1.5"/><path d="M9.2 15.4L7 19l3.3-1M14.8 15.4L17 19l-3.3-1"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.8"/><circle cx="12" cy="12" r="1.2" fill="currentColor" stroke="none"/>',
  gem: '<path d="M6.5 4h11l3 5-8.5 11L3.5 9l3-5Z"/><path d="M3.5 9h17M9 4l3 16M15 4l-3 16"/>',
  sparkles: '<path d="M12 3l1.7 4.6L18.5 9l-4.8 1.4L12 15l-1.7-4.6L5.5 9l4.8-1.4L12 3Z"/><path d="M18.5 15l.7 1.9 2 .7-2 .7-.7 1.9-.7-1.9-2-.7 2-.7.7-1.9Z"/>',
  megaphone: '<path d="M4 10v4a1 1 0 0 0 1 1h2l8 4V5L7 9H5a1 1 0 0 0-1 1Z"/><path d="M19 9a4 4 0 0 1 0 6"/>',
  play: '<path d="M8 5.5l10 6.5-10 6.5v-13Z" fill="currentColor" stroke="none"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01" stroke-width="2.2"/>',
  send: '<path d="M21 3L10 14M21 3l-7 18-4-7-7-4 18-7Z"/>',
  flagBD: '<rect x="3" y="5" width="18" height="14" rx="2.5" fill="#006a4e" stroke="none"/><circle cx="10.5" cy="12" r="4" fill="#f42a41" stroke="none"/>',
};
export function bwIcon(name, cls = '') {
  const p = BW_SVG_PATHS[name] || BW_SVG_PATHS.gamepad;
  return `<svg class="bw-svg ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p}</svg>`;
}

/* Vivid provider accents shared by cards, ribbons, hero badges and fallback posters. */
const PROVIDER_STYLE = {
  jili: ['#ff4d6d', '#7c2d12'], pgsoft: ['#ffb020', '#7c2d12'], 'pragmatic play': ['#ec4899', '#4c1d95'],
  pragmatic: ['#ec4899', '#4c1d95'], evoplay: ['#8b5cf6', '#4c1d95'], cq9: ['#22d3ee', '#164e63'],
  '3 oaks gaming': ['#ef4444', '#7f1d1d'], 'wg games': ['#14b8a6', '#134e4a'], 'cp games': ['#f472b6', '#9d174d'],
  tada: ['#a855f7', '#4c1d95'], jdb: ['#3b82f6', '#1e3a8a'], fc: ['#22c55e', '#14532d'],
  bg: ['#2dd4bf', '#134e4a'], hsd: ['#ff7a1a', '#7c2d12'],
};
function providerStyle(name) {
  const key = String(name || '').trim().toLowerCase();
  if (PROVIDER_STYLE[key]) return { c1: PROVIDER_STYLE[key][0], c2: PROVIDER_STYLE[key][1] };
  let h = 0;
  for (let i = 0; i < key.length; i += 1) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  const palettes = [['#7c5cff', '#1e1b4b'], ['#f43f5e', '#7c2d12'], ['#22d3ee', '#164e63'], ['#f59e0b', '#451a03'], ['#22c55e', '#14532d']];
  const p = palettes[h % palettes.length];
  return { c1: p[0], c2: p[1] };
}
const providerSlug = (name) => String(name || '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/* ------------------------------ balance ------------------------------ */
export function paintBalance(ctx, balance) {
  const st = ctx.state;
  if (st.user && balance !== undefined) st.user.balance = balance;
  const el = document.getElementById('balanceChip');
  if (!el) return;
  const val = Number(st.user?.balance || 0);
  if (isHidden()) {
    el.innerHTML = '<span class="bw-taka">৳</span>••••••';
  } else {
    const formatted = ctx.fmtMoney(val).replace(/^৳/, '');
    el.innerHTML = `<span class="bw-taka">৳</span>${ctx.esc(formatted)}`;
  }
  const eye = document.getElementById('bwEyeBtn');
  if (eye) { eye.innerHTML = isHidden() ? bwIcon('eyeOff') : bwIcon('eye'); eye.setAttribute('aria-label', isHidden() ? 'Show balance' : 'Hide balance'); }
}

async function refreshBalance(ctx, { silent = false } = {}) {
  try {
    const me = await ctx.api('/auth/me');
    if (me?.user) {
      ctx.state.user = { ...ctx.state.user, ...me.user };
      paintBalance(ctx, me.user.balance);
      if (!silent) ctx.toast('ব্যালেন্স আপডেট হয়েছে ✅', 'success');
      return true;
    }
  } catch { /* ignore */ }
  if (!silent) ctx.toast('ব্যালেন্স রিফ্রেশ করা যায়নি', 'error');
  return false;
}

/* ------------------------------ shell chrome ------------------------------ */
const TOP_NAV = [
  { hash: '#/wallet', label: 'Wallet', key: 'wallet' },
  { hash: '#/history', label: 'History', key: 'history' },
  { hash: '#/bonuses', label: 'Bonuses', key: 'bonuses' },
  { hash: '#/promotions', label: 'Promos', key: 'promotions' },
  { hash: '#/profile', label: 'Profile', key: 'profile' },
];

export function bwShell(ctx, active, content) {
  const { state, esc, avatarBg, initials } = ctx;
  const u = state.user || {};
  const demo = state.meta?.demoMode;
  const activeKey = active === 'bonuses' ? 'rewards' : (['lobby', 'wallet', 'history', 'game'].includes(active) ? 'lobby' : active);
  const lang = getLang();
  const hidden = isHidden();
  const brandLogo = state.meta?.brand?.logo || '/img/home/brand-logo.webp';
  const navItems = [
    { key: 'lobby', icon: 'home', label: 'Home', attrs: 'href="#/lobby" data-bw-home' },
    { key: 'promotions', icon: 'gift', label: 'Promotion', attrs: 'href="#/promotions"' },
    { key: 'deposit', icon: 'plus', label: 'Deposit', attrs: 'data-bw-open="deposit"', cls: 'bw-nav-deposit' },
    { key: 'rewards', icon: 'ticket', label: 'Reward', attrs: 'href="#/bonuses"' },
    { key: 'profile', icon: 'user', label: 'Profile', attrs: 'href="#/profile"' },
  ];
  const isLobby = active === 'lobby';
  const langHtml = lang === 'en' ? '<span class="bw-lang-en">EN</span>' : bwIcon('flagBD');
  return `
  <div class="player-shell bw-shell bw-route-${active}${active === 'profile' ? ' bw-profile-route' : ''}">
    <header class="bw-topbar">
      <a class="bw-brand bw-brand-logo" href="#/lobby" aria-label="BigWin1CR Lobby">
        <img class="bw-brand-img" src="${esc(brandLogo)}" alt="BigWin1CR" width="512" height="512" decoding="async" onerror="this.onerror=null;this.src='/img/home/brand-logo.webp'" />
      </a>
      <button class="bw-menu-btn" type="button" data-bw-open="menu" aria-label="Menu" title="Menu">${bwIcon('menu')}</button>
      <nav class="bw-topnav" aria-label="Primary">
        ${TOP_NAV.map((n) => `<a href="${n.hash}" class="${active === n.key ? 'active' : ''}">${n.label}</a>`).join('')}
      </nav>
      ${demo ? '<span class="bw-demo-chip">DEMO</span>' : ''}
      <div class="bw-pill" role="group" aria-label="Wallet balance">
        <span class="bw-pill-amt" id="balanceChip" title="Balance">${hidden ? '<span class="bw-taka">৳</span>••••••' : `<span class="bw-taka">৳</span>${esc(ctx.fmtMoney(u.balance).replace(/^৳/, ''))}`}</span>
        <button class="bw-ico-btn" id="bwEyeBtn" type="button" aria-label="${hidden ? 'Show balance' : 'Hide balance'}">${hidden ? bwIcon('eyeOff') : bwIcon('eye')}</button>
        <button class="bw-ico-btn" id="bwRefreshBtn" type="button" aria-label="Refresh balance">${bwIcon('refresh')}</button>
        <button class="bw-plus-btn" type="button" data-bw-open="deposit" aria-label="Deposit" title="Deposit">${bwIcon('plus')}</button>
      </div>
      <button class="bw-transfer-btn" type="button" data-bw-open="transfer" aria-label="Transfer" title="Transfer">${bwIcon('swap')}</button>
      <button class="bw-flag" type="button" data-bw-lang aria-label="Language" title="Language">${langHtml}</button>
    </header>

    <main class="player-main bw-main" id="view">${content}</main>

    ${isLobby ? `
    <div class="bw-float" aria-label="Support">
      <button class="bw-float-btn bw-float-247" type="button" data-bw-open="support" aria-label="24/7 Support" title="Support 24/7">
        <span class="bw-float-ico">${bwIcon('headset')}</span>
        <span class="bw-float-live">24/7</span>
      </button>
    </div>` : ''}

    <nav class="bw-botnav" aria-label="Bottom navigation">
      ${navItems.map((n) => {
        const tag = n.attrs.startsWith('href') ? 'a' : 'button';
        return `<${tag} class="bw-botnav-item ${n.cls || ''} ${activeKey === n.key ? 'active' : ''}" ${tag === 'button' ? 'type="button"' : ''} ${n.attrs} aria-label="${n.label}">
          <span class="bi" aria-hidden="true">${bwIcon(n.icon)}</span><span class="bn-label">${n.label}</span>
        </${tag}>`;
      }).join('')}
    </nav>

    <div id="bwSheetRoot"></div>
  </div>`;
}

/* ------------------------------ game card ------------------------------ */
export function bwCard(ctx, g) {
  const { esc, catLabel } = ctx;
  const c = catLabel(g.category);
  const art = artFor(g);
  const hasArt = Boolean(art?.webp);
  const favs = getFavs();
  const fav = favs.includes(g.id);
  const ps = providerStyle(g.provider);
  const logo = providerLogoCode({ name: g.provider, slug: g.provider, code: g.providerCode });
  const badgeRaw = String(g.badge || '').toUpperCase();
  const badge = ['HOT', 'NEW', 'TOP'].includes(badgeRaw) ? badgeRaw : (g.popular ? 'HOT' : '');
  const badgeIco = badge === 'HOT' ? '🔥' : badge === 'NEW' ? '✨' : badge === 'TOP' ? '👑' : '';
  return `<article class="bw-card ${fav ? 'is-fav' : ''} ${hasArt ? 'has-art' : 'no-art'}" style="--pb1:${ps.c1};--pb2:${ps.c2}" data-game="${esc(g.id)}" tabindex="0" role="button" aria-label="Play ${esc(g.name)}">
    <div class="bw-card-artwrap">
      <div class="bw-card-skeleton" aria-hidden="true"></div>
      <div class="bw-card-fallback" style="--g1:${ps.c1};--g2:${ps.c2}" aria-hidden="true">
        ${logo ? `<img class="bw-fb-logo" src="/img/ag/provider/${esc(logo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : `<span class="bw-fb-emoji">${esc(g.icon || '🎮')}</span>`}
        <span class="bw-fb-name">${esc(g.name)}</span>
      </div>
      ${hasArt ? `<img class="bw-card-art" src="${esc(art.webp)}" alt="" loading="lazy" decoding="async" onload="this.classList.add('is-loaded');this.closest('.bw-card')?.classList.add('img-loaded')" onerror="this.closest('.bw-card')?.classList.add('img-error');this.remove()" />` : ''}
    </div>
    <div class="bw-card-shade" aria-hidden="true"></div>
    <div class="bw-card-top">
      <span class="bw-prov-ribbon" style="--pb1:${ps.c1};--pb2:${ps.c2}">${esc(g.provider)}</span>
      <button class="bw-heart ${fav ? 'on' : ''}" type="button" data-fav="${esc(g.id)}" aria-label="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${fav}">${fav ? '♥' : '♡'}</button>
    </div>
    ${badge ? `<span class="bw-card-flag flag-${badge.toLowerCase()}">${badgeIco} ${badge}</span>` : ''}
    <div class="bw-card-play" aria-hidden="true">▶</div>
    <div class="bw-card-body">
      <div class="bw-card-name">${esc(g.name)}</div>
      <div class="bw-card-sub"><span class="bw-card-cat">${c.icon} ${esc(c.label)}</span></div>
    </div>
  </article>`;
}

export function bindCards(ctx, root = document) {
  root.querySelectorAll('.bw-card').forEach((card) => {
    const go = () => { recordRecent(card.dataset.game); ctx.navigate('#/game/' + card.dataset.game); };
    card.addEventListener('click', (e) => { if (e.target.closest('.bw-heart')) return; go(); });
    card.addEventListener('keydown', (e) => {
      if (e.target.closest('.bw-heart')) return;
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); }
    });
  });
  root.querySelectorAll('.bw-heart').forEach((btn) => {
    btn.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); toggleFav(ctx, btn); }
    });
  });
}

function toggleFav(ctx, btn) {
  const id = btn.dataset.fav;
  if (!id) return;
  const favs = getFavs();
  const on = !favs.includes(id);
  const next = on ? [id, ...favs] : favs.filter((x) => x !== id);
  writeLS(FAV_KEY, next);
  document.querySelectorAll(`.bw-heart[data-fav="${CSS.escape(id)}"]`).forEach((b) => {
    b.classList.toggle('on', on);
    b.textContent = on ? '♥' : '♡';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', on ? 'Remove from favourites' : 'Add to favourites');
    const card = b.closest('.bw-card');
    if (card) card.classList.toggle('is-fav', on);
  });
  ctx.toast(on ? 'ফেভারিটসে যোগ হয়েছে ❤️' : 'ফেভারিটস থেকে সরানো হয়েছে', 'success');
  const onLobby = ctx.state.route?.name === 'lobby';
  if (onLobby && (ctx.state.lobby.view === 'favourites' || ctx.state.lobby.view === 'all')) {
    // Refresh tile counts / favourites view without losing scroll position.
    if (ctx.state.lobby.view === 'favourites') renderHomeLobby(ctx, { keepScroll: true });
  }
}

/* ------------------------------ lobby view ------------------------------ */
const TILE_DEFS = [
  { key: 'hot', label: 'Hot', icon: 'flame', tone: 'hot', view: 'popular' },
  { key: 'favourites', label: 'Favourites', icon: 'heart', tone: 'fav', view: 'favourites' },
  { key: 'recent', label: 'Recent', icon: 'clock', tone: 'recent', view: 'recent' },
  { key: 'slots', label: 'Slots', icon: 'slots', tone: 'slots', cat: 'slots' },
  { key: 'fish', label: 'Fish', icon: 'fish', tone: 'fish', cat: 'fish' },
  { key: 'live', label: 'Live', icon: 'live', tone: 'live', cat: 'live' },
  { key: 'table', label: 'Table', icon: 'cards', tone: 'table', cat: 'table' },
  { key: 'crash', label: 'Crash', icon: 'rocket', tone: 'crash', cat: 'crash' },
  { key: 'arcade', label: 'Arcade', icon: 'target', tone: 'arcade', cat: 'arcade' },
];
const CAT_ICON = { slots: 'slots', fish: 'fish', live: 'live', table: 'cards', crash: 'rocket', arcade: 'target' };
const FALLBACK_CATS = [
  { id: 'slots', label: 'Slots', labelBn: 'স্লট', icon: '🎰' }, { id: 'fish', label: 'Fish', labelBn: 'ফিশ', icon: '🐟' },
  { id: 'live', label: 'Live', labelBn: 'লাইভ', icon: '🎥' }, { id: 'table', label: 'Table', labelBn: 'টেবিল', icon: '🃏' },
  { id: 'crash', label: 'Crash', labelBn: 'ক্র্যাশ', icon: '🚀' }, { id: 'arcade', label: 'Arcade', labelBn: 'আর্কেড', icon: '🎯' },
];

/* Build the hero slides from the live catalog so every slide uses the real Agsoft cover. */
function buildHeroSlides(allGames, brand) {
  const findGame = (names, codes = []) => {
    for (const code of codes) {
      const hit = allGames.find((g) => String(g.code || '').toLowerCase() === code.toLowerCase());
      if (hit) return hit;
    }
    for (const name of names) {
      const hit = allGames.find((g) => String(g.name || '').trim().toLowerCase() === name);
      if (hit) return hit;
    }
    return null;
  };
  const defs = [
    {
      names: ['super ace'], codes: ['AG_WG_3040', 'AG_TADA_SuperAce_49'], theme: 'emerald', tag: 'ROYAL ACE • #1 HIT',
      sub: 'Golden crown, ruby gems & big-win free spins — the lobby favourite.',
      fallback: { title: 'Super Ace', provider: 'JILI', cover: '/img/home/super-ace.webp' },
    },
    {
      names: ['gates of olympus'], codes: ['AG_PRAGMATIC_VS20OLYMPGATE'], theme: 'violet', tag: 'ZEUS MULTIPLIERS',
      sub: 'Zeus strikes with lightning multipliers and godly free spins.',
      fallback: { title: 'Gates of Olympus', provider: 'Pragmatic Play', cover: '/img/home/gates-of-olympus.webp' },
    },
    {
      names: ['sweet bonanza'], codes: ['AG_PRAGMATIC_VS20FRUITSW'], theme: 'pink', tag: 'CANDY CASCADE',
      sub: 'Candy cascades, lollipop bombs and 100x free-spin multipliers.',
      fallback: { title: 'Sweet Bonanza', provider: 'Pragmatic Play', cover: '/img/home/sweet-bonanza.webp' },
    },
    {
      names: ['fortune tiger'], codes: ['126', 'AG_WG_3031'], theme: 'gold', tag: 'MEGA JACKPOT',
      sub: 'Golden tiger, lucky coins and daily jackpot thrills.',
      fallback: { title: 'Fortune Tiger', provider: 'PGSoft', cover: '/img/home/fortune-tiger.webp' },
    },
    {
      names: ['money coming 2', 'money coming'], codes: ['AG_TADA_MONEYCOMING2_543V2', 'AG_JILI_200401', 'AG_TADA_MoneyComing_51'], theme: 'green', tag: 'CASH STORM',
      sub: 'Stack the cash reels and chase the rising multiplier.',
      fallback: { title: 'Money Coming 2', provider: 'JILI', cover: '/img/home/money-coming.webp' },
    },
  ];
  const slides = [];
  for (const d of defs) {
    let g = findGame(d.names, d.codes);
    // Prefer a game in the same family that actually has a real bundled cover.
    if (g && !artFor(g)?.webp) {
      const alt = allGames.find((x) => d.names.some((n) => String(x.name || '').toLowerCase().startsWith(n)) && artFor(x)?.webp);
      if (alt) g = alt;
    }
    const art = g ? artFor(g) : null;
    const realCover = Boolean(art?.webp && String(art.webp).startsWith('/img/ag/'));
    const cover = art?.webp || d.fallback.cover;
    const rawTitle = String(g?.name || '').trim();
    const codeLikeTitle = !rawTitle || /^[A-Z0-9 _-]*\d[A-Z0-9 _-]*$/.test(rawTitle);
    slides.push({
      theme: d.theme, tag: d.tag, sub: d.sub, cover, realCover, banner: cover,
      title: codeLikeTitle ? d.fallback.title : rawTitle,
      provider: g?.provider || d.fallback.provider,
      href: g ? `#/game/${encodeURIComponent(g.id)}` : '#/lobby',
      providerHref: `#/provider/${providerSlug(g?.provider || d.fallback.provider)}`,
    });
  }
  const defaultBrandSlides = [
    {
      brand: true, theme: 'gold', title: 'নতুন বছরে ২০২৭', banner: '/img/home/hero-newyear-2027.webp',
      href: '#/deposit', cta: 'ডিপোজিট করুন', aria: 'BigWin1CR — নতুন বছরে ২০২৭, এখনই ডিপোজিট করুন',
    },
    {
      brand: true, theme: 'violet', title: 'BigWin1CR', banner: '/img/home/hero-brand-logo.webp',
      href: '#/promotions', cta: 'প্রোমোশন দেখুন', aria: 'BigWin1CR — প্রোমোশন ও অফার দেখুন',
    },
  ];
  let brandSlides = defaultBrandSlides;
  if (brand && Array.isArray(brand.banners)) {
    brandSlides = brand.banners
      .filter((b) => b && b.enabled !== false && b.image)
      .slice()
      .sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0))
      .map((b) => {
        const title = String(b.title || '').trim();
        const cta = String(b.cta || '').trim() || 'এখনই দেখুন';
        return {
          brand: true,
          theme: ['gold', 'violet', 'pink', 'orange', 'green', 'emerald'].includes(b.theme) ? b.theme : 'gold',
          title: title || 'BigWin1CR',
          banner: b.image,
          href: String(b.href || '').trim() || '#/lobby',
          cta,
          aria: title ? `${title} — ${cta}` : `BigWin1CR — ${cta}`,
        };
      });
  }
  return [...brandSlides, ...slides];
}

function railSection(ctx, { id, icon, title, subtitle, count, linkHtml, games, emptyText, emptyIcon = 'gamepad' }) {
  const { esc, fmtNum } = ctx;
  return `<section class="bw-rail-sec" id="${esc(id)}">
    <div class="bw-rail-head">
      <div class="bw-rail-title">
        <span class="bw-rail-ico" aria-hidden="true">${bwIcon(icon)}</span>
        <div><h2>${esc(title)} <span class="bw-rail-count">${fmtNum(count)}</span></h2><p>${esc(subtitle)}</p></div>
      </div>
      ${linkHtml || ''}
    </div>
    ${games.length
      ? `<div class="bw-rail" role="list">${games.map((g) => bwCard(ctx, g)).join('')}</div>`
      : `<div class="bw-rail bw-rail-empty"><div class="bw-rail-empty-card"><span class="bw-rail-empty-card-ico">${bwIcon(emptyIcon)}</span><b>${esc(emptyText || 'No games yet')}</b><small>Tap any game card to play and it will appear here.</small></div></div>`}
  </section>`;
}

const SECTION_TITLES = {
  popular: ['flame', 'হট গেম', 'Hot right now'],
  favourites: ['heart', 'আমার ফেভারিটস', 'My favourites'],
  recent: ['clock', 'সাম্প্রতিক খেলা', 'Recently played'],
  all: ['gamepad', 'সব গেম', 'All games'],
};

export async function renderHomeLobby(ctx, opts = {}) {
  const { state, api, esc, fmtNum } = ctx;
  const prevScroll = window.scrollY;
  if (state._heroTimer) { clearInterval(state._heroTimer); state._heroTimer = null; }
  const shellHost = document.getElementById('app');
  // Keep the existing shell (and its scroll) if it is already the lobby shell.
  const existingView = document.getElementById('view');
  const canPatch = existingView && shellHost.querySelector('.bw-shell') && !opts.full;
  if (!canPatch) {
    shellHost.innerHTML = bwShell(ctx, 'lobby', `<div class="loading-screen"><span class="spinner"></span><span>গেম লোড হচ্ছে…</span></div>`);
  }

  let data;
  try {
    data = (await api('/games?limit=200&sort=popular')).data;
  } catch (e) {
    const viewEl = document.getElementById('view');
    if (viewEl) viewEl.innerHTML = `<div class="empty-state"><div class="big">⚠️</div><b>গেম লোড করা যায়নি</b>${esc(e.message)}</div>`;
    return;
  }

  const meta = state.meta || {};
  const u = state.user || {};
  const allGames = data.games || [];
  const counts = data.counts || {};
  const favs = getFavs();
  const recentIds = getRecent();
  const lobby = state.lobby;
  const view = ['all', 'popular', 'favourites', 'recent'].includes(lobby.view) ? lobby.view : 'all';
  const cats = ((meta.categories || []).filter((c) => c.id !== 'all').length ? meta.categories.filter((c) => c.id !== 'all') : FALLBACK_CATS);

  /* filter + sort (server already pins Super Ace / popular first) */
  let games = allGames.slice();
  if (view === 'favourites') games = games.filter((g) => favs.includes(g.id));
  else if (view === 'recent') {
    const byId = new Map(allGames.map((g) => [g.id, g]));
    games = recentIds.map((id) => byId.get(id)).filter(Boolean);
  } else if (view === 'popular') games = games.filter((g) => g.popular);
  else if (lobby.category && lobby.category !== 'all') games = games.filter((g) => g.category === lobby.category);

  const prov = lobby.provider || 'all';
  if (prov !== 'all') games = games.filter((g) => g.provider === prov);
  const group = lobby.group || '';
  if (group === 'livecrash') games = games.filter((g) => g.category === 'live' || g.category === 'crash');
  const q = String(lobby.search || '').trim().toLowerCase();
  if (q) games = games.filter((g) => `${g.name} ${g.nameBn || ''} ${g.provider} ${g.category} ${g.code || ''}`.toLowerCase().includes(q));
  const sort = lobby.sort || 'popular';
  if (sort === 'name') games.sort((a, b) => String(a.name).localeCompare(String(b.name)));
  else if (sort === 'rtp') games.sort((a, b) => (b.rtp || 0) - (a.rtp || 0));
  else if (sort === 'new' && view !== 'recent') games = games.slice().reverse();

  /* announcements marquee */
  const anns = (meta.announcements || []).filter((a) => a.active !== false);
  const marqueeItems = anns.length
    ? anns.map((a) => `<span>${esc(a.message)}${a.messageBn ? `<em>${esc(a.messageBn)}</em>` : ''}</span>`)
    : ['<span>🎉 BigWin1CR-এ স্বাগতম — ৫০+ স্লট, ফিশ, লাইভ ও ক্র্যাশ গেম!<em>সব ডেটা ডেমো</em></span>'];
  const marqueeHtml = `<div class="bw-marquee" aria-label="Announcements">
    <span class="bw-marquee-ico" aria-hidden="true">${bwIcon('megaphone')}</span>
    <div class="bw-marquee-track"><div class="bw-marquee-inner">${[...marqueeItems, ...marqueeItems].join('')}</div></div>
  </div>`;

  /* hero carousel — real Agsoft covers with premium gradient frames */
  const heroSlides = buildHeroSlides(allGames, meta.brand);
  const providerTotal = (meta.providers || ctx.PROVIDER_FALLBACK || []).length;
  const heroHtml = `<section class="bw-hero" id="bwHero" aria-label="Featured games carousel">
    <span class="bw-hero-tag"><i></i> LIVE LOBBY <em>UHD</em></span>
    <div class="bw-hero-slides">
      ${heroSlides.map((s, i) => {
        if (s.brand) {
          return `<div class="bw-hero-slide bw-hero-slide-brand theme-${s.theme} ${i === 0 ? 'active' : ''}" data-slide="${i}">
          <img class="bw-hero-bg-blur" src="${esc(s.banner)}" alt="" aria-hidden="true" decoding="async" onerror="this.onerror=null;this.src='/img/home/hero-newyear-2027.webp'" />
          <img class="bw-hero-bg bw-hero-bg-contain" src="${esc(s.banner)}" alt="${esc(s.aria)}" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onerror="this.onerror=null;this.src='/img/home/hero-newyear-2027.webp'" />
          <a class="bw-hero-brand-link" href="${esc(s.href)}" aria-label="${esc(s.aria)}">
            <span class="bw-hero-brand-cta">${bwIcon('gift')} ${esc(s.cta)} ${bwIcon('chevron')}</span>
          </a>
        </div>`;
        }
        const ps = providerStyle(s.provider);
        return `<div class="bw-hero-slide theme-${s.theme} ${i === 0 ? 'active' : ''}" data-slide="${i}">
          <img class="bw-hero-bg bw-hero-bg-game" src="${esc(s.banner)}" alt="" aria-hidden="true" ${i === 0 ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" onerror="this.src='${esc(s.cover)}'" />
          <img class="bw-hero-poster-glow" src="${esc(s.cover)}" alt="" aria-hidden="true" loading="lazy" decoding="async" onerror="this.remove()" />
          <div class="bw-hero-glow" aria-hidden="true"></div>
          <div class="bw-hero-copy">
            <span class="bw-hero-eyebrow">${bwIcon(s.realCover ? 'flame' : 'slots')} ${esc(s.tag)}</span>
            <h1 class="bw-hero-title">${esc(s.title)}</h1>
            <div class="bw-hero-meta">
              <span class="bw-hero-prov" style="--pb1:${ps.c1};--pb2:${ps.c2}">${esc(s.provider)}</span>
              <span class="bw-hero-live"><i></i> LIVE</span>
            </div>
            <p class="bw-hero-sub">${esc(s.sub)}</p>
            <div class="bw-hero-cta">
              <a class="bw-btn-gold" href="${esc(s.href)}">${bwIcon('play')} PLAY NOW</a>
              <a class="bw-btn-ghost" href="${esc(s.providerHref)}">More ${esc(s.provider)} →</a>
            </div>
            <div class="bw-hero-stats">
              <span><b>${fmtNum(allGames.length)}+</b> Games</span>
              <span><b>${fmtNum(providerTotal)}</b> Providers</span>
              <span><b>24/7</b> Live</span>
            </div>
          </div>
          <div class="bw-hero-poster">
            <div class="bw-hero-poster-frame">
              <img src="${esc(s.cover)}" alt="${esc(s.title)} cover" ${i === 0 ? '' : 'loading="lazy"'} decoding="async" onerror="this.closest('.bw-hero-poster').classList.add('no-img');this.remove()" />
              <span class="bw-hero-poster-shine" aria-hidden="true"></span>
            </div>
            <span class="bw-hero-poster-badge">${s.realCover ? 'REAL COVER' : 'HOT PICK'}</span>
          </div>
        </div>`;
      }).join('')}
    </div>
    <div class="bw-hero-dots" role="tablist">
      ${heroSlides.map((s, i) => `<button class="bw-hero-dot ${i === 0 ? 'active' : ''}" type="button" data-hero-dot="${i}" aria-label="Slide ${i + 1}: ${esc(s.title)}"></button>`).join('')}
    </div>
  </section>`;

  /* glossy category tiles */
  const tileCount = (t) => {
    if (t.view === 'popular') return allGames.filter((g) => g.popular).length;
    if (t.view === 'favourites') return favs.length;
    if (t.view === 'recent') return recentIds.length;
    return counts[t.cat] ?? allGames.filter((g) => g.category === t.cat).length;
  };
  const tileActive = (t) => (t.view ? view === t.view : (view === 'all' && lobby.category === t.cat));
  const tilesHtml = `<div class="bw-cats" role="tablist" aria-label="Game categories">
    ${TILE_DEFS.map((t) => `<button class="bw-tile tone-${t.tone} ${tileActive(t) ? 'active' : ''}" type="button" role="tab" aria-selected="${tileActive(t)}"
        data-bw-tile="1" ${t.view ? `data-view="${t.view}"` : `data-cat="${t.cat}"`}>
      <span class="bw-tile-count">${fmtNum(tileCount(t))}</span>
      <span class="bw-tile-ico" aria-hidden="true">${bwIcon(t.icon)}</span>
      <span class="bw-tile-label">${esc(t.label)}</span>
    </button>`).join('')}
  </div>`;

  /* providers grid — real bundled Agsoft logos on dark-glass brand badges */
  const providers = meta.providers || ctx.PROVIDER_FALLBACK || [];
  const providerCounts = data.providerCounts || {};
  state._providerCounts = providerCounts;
  const provHtml = `<div class="bw-sec bw-sec-providers"><h2><span class="bw-sec-ico" aria-hidden="true">${bwIcon('layers')}</span>প্রোভাইডার <span class="bw-count">${providers.length} PROVIDERS</span></h2>
      <button class="bw-sec-link" type="button" data-bw-open="providers">সব দেখুন ${bwIcon('chevron')}</button></div>
    <div class="bw-providers bw-prov-strip" role="list">
      ${providers.map((p) => {
        const logo = providerLogoCode(p);
        const brand = providerBrand(p);
        const count = providerCounts[p.name] ?? 0;
        return `<a class="bw-prov bw-prov-tile" href="#/provider/${esc(p.slug)}" style="--pc:${esc(brand)}" role="listitem" aria-label="${esc(p.name)} — ${fmtNum(count)} games">
        <span class="bw-prov-ico${logo ? ' has-logo' : ''}${logo && WIDE_LOGO_CODES.has(logo) ? ' is-wide' : ''}" aria-hidden="true">
          <span class="bw-prov-emoji">${esc(p.icon || '🎮')}</span>
          ${logo ? `<img class="bw-prov-logo" src="/img/ag/provider/${esc(logo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.parentElement.classList.remove('has-logo');this.remove()" />` : ''}
        </span>
        <span class="bw-prov-info"><b>${esc(p.name)}</b><span class="bw-prov-count"><em>${fmtNum(count)}</em> games</span></span>
        <span class="bw-prov-arrow" aria-hidden="true">${bwIcon('chevron')}</span>
      </a>`;
      }).join('')}
      <button class="bw-prov bw-prov-tile bw-prov-all" type="button" data-bw-open="providers" aria-label="See all providers">
        <span class="bw-prov-ico bw-prov-all-ico" aria-hidden="true">${bwIcon('grid')}</span>
        <span class="bw-prov-info"><b>All</b><span class="bw-prov-count"><em>${providers.length}</em> brands</span></span>
      </button>
    </div>`;

  /* section head + tools */
  let headTitle, headIcon;
  if (group === 'livecrash') { headIcon = 'live'; headTitle = 'Live & Crash'; }
  else if (view === 'all') {
    const c = cats.find((x) => x.id === lobby.category);
    headIcon = c ? (CAT_ICON[c.id] || 'gamepad') : 'gamepad';
    headTitle = c ? `${c.label} · ${c.labelBn || ''}` : 'All Games';
  } else {
    const [ico, bn] = SECTION_TITLES[view];
    headIcon = ico; headTitle = bn;
  }
  const isFiltered = view !== 'all' || (lobby.category && lobby.category !== 'all') || prov !== 'all' || q !== '' || Boolean(group);
  const showSections = view === 'all' && !q && prov === 'all' && (!lobby.category || lobby.category === 'all') && !group;
  const providerNames = data.providers || providers.map((p) => p.name);

  /* premium horizontal rails on the default lobby view */
  let railsHtml = '';
  if (showSections) {
    const byId = new Map(allGames.map((g) => [g.id, g]));
    const superFirst = (list) => {
      const sa = list.find((g) => g.name === 'Super Ace');
      return sa ? [sa, ...list.filter((g) => g !== sa)] : list;
    };
    const popularAll = superFirst(allGames.filter((g) => g.popular));
    const provKey = (g) => String(g.provider || '').toLowerCase();
    const jiliAll = allGames.filter((g) => provKey(g).includes('jili'));
    const pgAll = allGames.filter((g) => provKey(g).includes('pgsoft') || provKey(g).includes('pg soft') || provKey(g).includes('pocket'));
    const ppAll = allGames.filter((g) => provKey(g).includes('pragmatic'));
    const liveCrashAll = allGames.filter((g) => g.category === 'live' || g.category === 'crash');
    const recentGames = recentIds.map((id) => byId.get(id)).filter(Boolean);
    const seeAll = (attrs, label = `See all ${bwIcon('chevron')}`) => `<button class="bw-rail-link" type="button" ${attrs}>${label}</button>`;
    railsHtml = [
      railSection(ctx, {
        id: 'railPopular', icon: 'flame', title: 'Popular', subtitle: 'Super Ace leads the hottest picks right now',
        count: popularAll.length, games: popularAll.slice(0, 18),
        linkHtml: seeAll('data-bw-tile="1" data-view="popular" data-scroll="0"'),
      }),
      railSection(ctx, {
        id: 'railJili', icon: 'target', title: 'JILI Games', subtitle: 'Arcade-style slots, fishing & big-win favourites',
        count: jiliAll.length, games: jiliAll.slice(0, 16),
        linkHtml: `<a class="bw-rail-link" href="#/provider/jili">See all ${bwIcon('chevron')}</a>`,
        emptyText: 'No JILI games in this catalog', emptyIcon: 'target',
      }),
      railSection(ctx, {
        id: 'railPg', icon: 'sparkles', title: 'PGSoft', subtitle: 'Pocket Games Soft — cinematic slot adventures',
        count: pgAll.length, games: pgAll.slice(0, 16),
        linkHtml: `<a class="bw-rail-link" href="#/provider/pgsoft">See all ${bwIcon('chevron')}</a>`,
        emptyText: 'No PGSoft games in this catalog', emptyIcon: 'sparkles',
      }),
      railSection(ctx, {
        id: 'railPp', icon: 'gem', title: 'Pragmatic Play', subtitle: 'Gates of Olympus, Sweet Bonanza & megaways hits',
        count: ppAll.length, games: ppAll.slice(0, 16),
        linkHtml: `<a class="bw-rail-link" href="#/provider/pragmatic-play">See all ${bwIcon('chevron')}</a>`,
        emptyText: 'No Pragmatic Play games in this catalog', emptyIcon: 'gem',
      }),
      railSection(ctx, {
        id: 'railLiveCrash', icon: 'live', title: 'Live & Crash', subtitle: 'Live tables, game shows and crash multipliers',
        count: liveCrashAll.length, games: liveCrashAll.slice(0, 16),
        linkHtml: seeAll('data-bw-rail-group="livecrash"'),
        emptyText: 'No live or crash games in this catalog', emptyIcon: 'live',
      }),
      railSection(ctx, {
        id: 'railRecent', icon: 'clock', title: 'Recently Played', subtitle: 'Jump straight back into your last games',
        count: recentGames.length, games: recentGames.slice(0, 12),
        linkHtml: seeAll('data-bw-tile="1" data-view="recent" data-scroll="0"'),
        emptyText: 'No recent games yet', emptyIcon: 'clock',
      }),
    ].join('');
  }

  /* all-games grid (capped for fast first paint, with Load more) */
  const limit = Math.max(60, Number(lobby.limit) || 96);
  const shownGames = games.slice(0, limit);
  const gridHtml = games.length
    ? `<div class="bw-grid" id="bwGrid">${shownGames.map((g) => bwCard(ctx, g)).join('')}</div>
       ${games.length > shownGames.length ? `<div class="bw-loadmore"><button class="bw-loadmore-btn" type="button" data-bw-more="1"><span>${bwIcon('chevronDown')} Load more games</span><small>Showing ${fmtNum(shownGames.length)} of ${fmtNum(games.length)}</small></button></div>` : ''}`
    : `<div class="bw-empty-view">
        <div class="big bw-empty-ico">${bwIcon(view === 'favourites' ? 'heart' : view === 'recent' ? 'clock' : 'search')}</div>
        <b>${view === 'favourites' ? 'এখনো কোনো ফেভারিট নেই' : view === 'recent' ? 'সাম্প্রতিক কোনো গেম নেই' : 'কোনো গেম পাওয়া যায়নি'}</b>
        <p>${view === 'favourites' ? 'গেম কার্ডের ❤️ আইকনে ট্যাপ করে আপনার প্রিয় গেম এখানে জমা করুন।' : view === 'recent' ? 'যেকোনো গেম খুললেই সেটি এখানে দেখা যাবে।' : 'অন্য কিছু লিখে খুঁজুন বা ফিল্টার বদলান।'}</p>
        <button class="bw-btn-gold" type="button" data-bw-tile="1" data-view="all" data-cat="all" style="margin-top:6px">সব গেম দেখুন</button>
      </div>`;

  const welcomeHtml = `<div class="bw-welcome">
    <span class="bw-welcome-glow" aria-hidden="true"></span>
    <span class="bw-welcome-ava" style="background:${ctx.avatarBg(u.avatarHue ?? 220)}">${esc(ctx.initials(u.name || u.username || 'P'))}<i class="bw-welcome-online" aria-hidden="true"></i></span>
    <div class="bw-welcome-txt">
      <span class="bw-welcome-kicker">WELCOME BACK <em>•</em> BIGWIN1CR</span>
      <b>স্বাগতম, ${esc(u.name || u.username || 'Player')} <span class="bw-welcome-check" aria-hidden="true">✓</span></b>
      <span class="bw-welcome-meta"><span>@${esc(u.username || 'player')}</span><i></i><span class="bw-welcome-tier">👑 ${esc(u.tier || 'Bronze')} tier</span></span>
    </div>
    <span class="bw-welcome-bal"><small>ব্যালেন্স</small><b>${esc(ctx.fmtMoney(u.balance))}</b></span>
  </div>`;

  const viewHtml = `
    ${welcomeHtml}
    ${marqueeHtml}
    ${heroHtml}
    ${tilesHtml}
    ${provHtml}
    ${railsHtml}
    <div class="bw-sec bw-sec-games" id="bwGames">
      <h2><span class="bw-sec-ico" aria-hidden="true">${bwIcon(headIcon)}</span>${esc(headTitle)} <span class="bw-count">${fmtNum(games.length)} GAMES</span></h2>
      ${isFiltered ? `<button class="bw-sec-link" type="button" data-bw-tile="1" data-view="all" data-cat="all" data-scroll="0">সব গেম ${bwIcon('chevron')}</button>` : `<a class="bw-sec-link" href="#/promotions">${bwIcon('gift')} অফার দেখুন ${bwIcon('chevron')}</a>`}
    </div>
    <div class="bw-tools">
      <label class="bw-search"><span aria-hidden="true">${bwIcon('search')}</span><input id="gameSearch" type="search" inputmode="search" placeholder="গেম বা প্রোভাইডার খুঁজুন…" value="${esc(lobby.search || '')}" aria-label="Search games" /></label>
      <select class="bw-select" id="providerFilter" aria-label="Provider filter">
        <option value="all">সব প্রোভাইডার</option>
        ${providerNames.map((p) => `<option value="${esc(p)}" ${prov === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}
      </select>
      <select class="bw-select" id="sortFilter" aria-label="Sort games">
        <option value="popular" ${sort === 'popular' ? 'selected' : ''}>জনপ্রিয়</option>
        <option value="new" ${sort === 'new' ? 'selected' : ''}>নতুন</option>
        <option value="name" ${sort === 'name' ? 'selected' : ''}>নাম A-Z</option>
        <option value="rtp" ${sort === 'rtp' ? 'selected' : ''}>RTP</option>
      </select>
    </div>
    ${gridHtml}
    <div class="bw-demo-note"><span aria-hidden="true">${meta.demoMode === false ? '🛰️' : '🧪'}</span><div>${meta.demoMode === false
      ? '<b>LIVE LOBBY:</b> Agsoft লাইভ ক্যাটালগ থেকে রিয়েল গেম কভারসহ গেম দেখানো হচ্ছে। ব্যালেন্স, বোনাস ও লেনদেন এই অ্যাপের নিজস্ব ডেটাসেট থেকে আসছে।'
      : '<b>DEMO LOBBY:</b> BigWin1CR-এর সব গেম, ব্যালেন্স, বোনাস ও লেনদেন এই অ্যাপের ডেমো ডেটাসেটের — আসল Agsoft ডেটা বা আসল টাকা নয়।'}</div></div>
  `;

  if (canPatch) {
    existingView.innerHTML = viewHtml;
  } else {
    shellHost.innerHTML = bwShell(ctx, 'lobby', viewHtml);
  }

  /* bind interactions */
  const root = document.getElementById('view');
  bindCards(ctx, root);

  /* hero carousel */
  const hero = document.getElementById('bwHero');
  if (hero) {
    const slides = [...hero.querySelectorAll('.bw-hero-slide')];
    const dots = [...hero.querySelectorAll('.bw-hero-dot')];
    let idx = 0;
    const go = (n) => {
      idx = (n + slides.length) % slides.length;
      slides.forEach((s, i) => s.classList.toggle('active', i === idx));
      dots.forEach((d, i) => d.classList.toggle('active', i === idx));
    };
    dots.forEach((d) => d.addEventListener('click', () => { go(Number(d.dataset.heroDot)); restart(); }));
    state._heroTimer = setInterval(() => go(idx + 1), 5200);
    const restart = () => { if (state._heroTimer) clearInterval(state._heroTimer); state._heroTimer = setInterval(() => go(idx + 1), 5200); };
    let sx = null;
    hero.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
    hero.addEventListener('touchend', (e) => {
      if (sx === null) return;
      const dx = e.changedTouches[0].clientX - sx; sx = null;
      if (Math.abs(dx) > 38) { go(idx + (dx < 0 ? 1 : -1)); restart(); }
    }, { passive: true });
    hero.querySelectorAll('[data-hero-act]').forEach((b) => b.addEventListener('click', () => {
      const act = b.dataset.heroAct;
      if (act === 'deposit') openSheet(ctx, 'deposit');
      else if (act === 'providers') openSheet(ctx, 'providers');
      else if (act === 'play-first') {
        const first = games[0] || allGames[0];
        if (first) { recordRecent(first.id); ctx.navigate('#/game/' + first.id); }
      }
    }));
  }

  /* tiles */
  const onTile = (el) => {
    const v = el.dataset.view;
    const c = el.dataset.cat;
    state.lobby.group = '';
    state.lobby.limit = 96;
    if (v === 'all' && c === 'all') { state.lobby.view = 'all'; state.lobby.category = 'all'; }
    else if (v) { state.lobby.view = v; state.lobby.category = 'all'; }
    else if (c) { state.lobby.view = 'all'; state.lobby.category = c; }
    renderHomeLobby(ctx, { keepScroll: true }).then(() => {
      const gamesEl = document.getElementById('bwGames');
      if (gamesEl && el.dataset.scroll !== '0') {
        const y = gamesEl.getBoundingClientRect().top + window.scrollY - 64;
        window.scrollTo({ top: Math.max(0, y), behavior: 'smooth' });
      }
    });
  };
  root.querySelectorAll('[data-bw-tile]').forEach((el) => el.addEventListener('click', () => onTile(el)));

  /* rail "See all" for Live & Crash and Load more */
  root.querySelectorAll('[data-bw-rail-group]').forEach((el) => el.addEventListener('click', () => {
    state.lobby.group = el.dataset.bwRailGroup;
    state.lobby.view = 'all';
    state.lobby.category = 'all';
    state.lobby.provider = 'all';
    state.lobby.search = '';
    state.lobby.limit = 96;
    renderHomeLobby(ctx, { keepScroll: true }).then(() => {
      const gamesEl = document.getElementById('bwGames');
      if (gamesEl) window.scrollTo({ top: Math.max(0, gamesEl.getBoundingClientRect().top + window.scrollY - 64), behavior: 'smooth' });
    });
  }));
  const moreBtn = root.querySelector('[data-bw-more]');
  if (moreBtn) moreBtn.addEventListener('click', () => {
    state.lobby.limit = (Number(state.lobby.limit) || 96) + 96;
    renderHomeLobby(ctx, { keepScroll: true });
  });

  /* search / filters */
  let timer;
  const searchEl = document.getElementById('gameSearch');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.lobby.search = e.target.value.trim();
        state.lobby.group = '';
        state.lobby.limit = 96;
        renderHomeLobby(ctx, { keepScroll: true }).then(() => {
          const i = document.getElementById('gameSearch');
          if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
        });
      }, 300);
    });
  }
  const pf = document.getElementById('providerFilter');
  if (pf) pf.addEventListener('change', (e) => { state.lobby.provider = e.target.value; state.lobby.group = ''; state.lobby.limit = 96; renderHomeLobby(ctx, { keepScroll: true }); });
  const sf = document.getElementById('sortFilter');
  if (sf) sf.addEventListener('change', (e) => { state.lobby.sort = e.target.value; state.lobby.limit = 96; renderHomeLobby(ctx, { keepScroll: true }); });

  if (opts.keepScroll || canPatch) window.scrollTo(0, prevScroll);
}

/* ------------------------------ bottom sheets ------------------------------ */
function closeSheet() {
  const root = document.getElementById('bwSheetRoot');
  if (root) root.innerHTML = '';
  document.documentElement.style.overflow = '';
}
function mountSheet(ctx, html, cls = '') {
  const root = document.getElementById('bwSheetRoot');
  if (!root) return null;
  root.innerHTML = `<div class="bw-sheet-backdrop" data-bw-backdrop="1"><div class="bw-sheet ${cls}" role="dialog" aria-modal="true">${html}</div></div>`;
  document.documentElement.style.overflow = 'hidden';
  const sheet = root.querySelector('.bw-sheet');
  const closeBtn = sheet?.querySelector('.bw-sheet-close');
  if (closeBtn) closeBtn.addEventListener('click', closeSheet);
  root.querySelector('.bw-sheet-backdrop')?.addEventListener('click', (e) => { if (e.target.dataset.bwBackdrop) closeSheet(); });
  return sheet;
}
const sheetHead = (title, sub, demo = true) => `<div class="bw-sheet-grip" aria-hidden="true"></div>
  <div class="bw-sheet-head"><h3>${title}${sub ? ` <span>${sub}</span>` : ''}</h3>${demo ? '<span class="bw-demo-badge">DEMO</span>' : ''}
  <button class="bw-sheet-close" type="button" aria-label="Close">${bwIcon('close')}</button></div>`;

function inviteCodeFor(state) {
  // Prefer the server-derived referral code (matches /api/bonuses referral engine).
  if (state?.user?.referralCode) return state.user.referralCode;
  let code = null;
  try { code = localStorage.getItem('ag_invite_code'); } catch { /* ignore */ }
  if (!code) {
    const u = state.user || {};
    const base = String(u.username || u.id || 'PLAYER').replace(/[^a-z0-9]/gi, '').toUpperCase().slice(0, 6) || 'PLAYER';
    code = `BW${base}9`;
    try { localStorage.setItem('ag_invite_code', code); } catch { /* ignore */ }
  }
  return code;
}
async function copyText(ctx, text, okMsg = 'কপি হয়েছে ✅') {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    ctx.toast(okMsg, 'success');
  } catch { ctx.toast(text, 'info'); }
}

export function openSheet(ctx, kind) {
  const { state, esc, fmtMoney, fmtNum, avatarBg, initials } = ctx;
  const u = state.user || {};
  const demo = state.meta?.demoMode;
  closeSheet();

  /* ---------- MENU ---------- */
  if (kind === 'menu') {
    const code = inviteCodeFor(state);
    const currentHash = (location.hash || '#/lobby').split('?')[0];
    const tierBn = { Bronze: 'ব্রোঞ্জ', Silver: 'সিলভার', Gold: 'গোল্ড', Platinum: 'প্ল্যাটিনাম', Diamond: 'ডায়মন্ড' };
    const tierName = tierBn[u.tier] || u.tier || 'ব্রোঞ্জ';
    const menuGroups = [
      { title: 'গেমস', acc: 'gold', items: [
        { icon: 'gamepad', label: 'লবি', href: '#/lobby' },
        { icon: 'layers', label: 'প্রোভাইডার', attrs: 'data-bw-open="providers"' },
        { icon: 'gift', label: 'প্রোমোশন', href: '#/promotions' },
        { icon: 'ticket', label: 'বোনাস', href: '#/bonuses' },
      ] },
      { title: 'ওয়ালেট', acc: 'emerald', items: [
        { icon: 'deposit', label: 'ডিপোজিট', attrs: 'data-bw-open="deposit"' },
        { icon: 'withdraw', label: 'উইথড্র', href: '#/withdraw' },
        { icon: 'wallet', label: 'ওয়ালেট', href: '#/wallet' },
        { icon: 'transfer', label: 'ট্রান্সফার', attrs: 'data-bw-open="transfer"' },
        { icon: 'history', label: 'হিস্ট্রি', href: '#/history' },
        { icon: 'receipt', label: 'রেকর্ড', href: '#/records' },
      ] },
      { title: 'অ্যাকাউন্ট', acc: 'violet', items: [
        { icon: 'user', label: 'প্রোফাইল', href: '#/profile' },
        { icon: 'users', label: 'এজেন্ট / ইনভাইট', attrs: 'data-bw-open="agent"' },
      ] },
      { title: 'সাপোর্ট', acc: 'gold', cls: 'bw-menu-group-support', items: [
        { icon: 'headset', label: 'সাপোর্ট ২৪/৭', attrs: 'data-bw-open="support"' },
      ] },
    ];
    const menuLogo = state.meta?.brand?.logo || '/img/home/brand-logo.webp';
    const html = `
      ${sheetHead('মেনু', '', false)}
      <div class="bw-menu-brand"><img src="${esc(menuLogo)}" alt="BigWin1CR" width="512" height="512" decoding="async" onerror="this.onerror=null;this.src='/img/home/brand-logo.webp'" /><div><b>BigWin1CR</b><small>প্রিমিয়াম ক্যাসিনো লবি</small></div></div>
      <div class="bw-menu-user">
        <span class="avatar" style="background:${avatarBg(u.avatarHue ?? 220)}">${esc(initials(u.name))}</span>
        <div class="bw-menu-user-txt"><b>${esc(u.name || 'Player')}</b><small>@${esc(u.username || 'player')} · ${esc(tierName)} টিয়ার</small></div>
        <div class="bw-menu-bal"><small>ব্যালেন্স</small><b>${isHidden() ? '৳••••' : fmtMoney(u.balance)}</b></div>
      </div>
      ${menuGroups.map((g) => `<div class="bw-menu-group bw-menu-acc-${g.acc || 'gold'} ${g.cls || ''}">
        <div class="bw-menu-group-head"><span class="bw-menu-group-dot" aria-hidden="true"></span><span>${g.title}</span><i></i></div>
        <div class="bw-menu-list">
          ${g.items.map((it) => {
            const tag = it.href ? 'a' : 'button';
            const active = it.href && it.href === currentHash;
            return `<${tag} class="bw-menu-row ${active ? 'is-active' : ''}" ${it.href ? `href="${it.href}"${active ? ' aria-current="page"' : ''}` : 'type="button"'} ${it.attrs || ''}>
              <span class="bw-menu-ico" aria-hidden="true">${bwIcon(it.icon)}</span>
              <span class="bw-menu-label">${it.label}</span>
              <span class="bw-menu-chev" aria-hidden="true">${bwIcon('chevron')}</span>
            </${tag}>`;
          }).join('')}
        </div>
      </div>`).join('')}
      <div class="bw-invite-card">
        <h4>${bwIcon('users')} বন্ধুদের ইনভাইট করুন <span class="bw-chip-soft">ডেমো</span></h4>
        <p>আপনার ইনভাইট কোড শেয়ার করুন — রেফারেল রিওয়ার্ড ডেমোতে প্রদর্শনীর জন্য।</p>
        <div class="bw-invite-code"><code>${esc(code)}</code><button class="bw-copy-btn" type="button" data-bw-copy="${esc(code)}">${bwIcon('copy')} কপি</button></div>
      </div>
      <div class="bw-menu-list bw-menu-list-logout"><button class="bw-menu-row bw-menu-logout danger" type="button" data-bw-logout="1"><span class="bw-menu-ico" aria-hidden="true">${bwIcon('logout')}</span><span class="bw-menu-label">লগআউট</span><small>${esc(u.username || '')}</small></button></div>
    `;
    mountSheet(ctx, html, 'bw-sheet-menu');
    return;
  }

  /* ---------- DEPOSIT ---------- */
  if (kind === 'deposit') {
    const html = `
      ${sheetHead('ডিপোজিট', 'Deposit')}
      <p class="bw-sheet-note">মেথড বেছে নিন, অ্যামাউন্ট দিন — রিকোয়েস্ট অ্যাডমিন ভেরিফিকেশনের জন্য <b>PENDING</b> থাকবে, অনুমোদনের পর ব্যালেন্সে যোগ হবে। সবকিছু ডেমো সিমুলেটেড।</p>
      <div id="bwDepBody"><div class="loading-screen" style="min-height:120px"><span class="spinner"></span><span>পেমেন্ট মেথড লোড হচ্ছে…</span></div></div>
    `;
    const sheet = mountSheet(ctx, html);
    if (!sheet) return;
    fillDepositSheet(ctx, sheet);
    return;
  }

  /* ---------- AGENT / INVITE ---------- */
  if (kind === 'agent') {
    const code = inviteCodeFor(state);
    const link = `https://bigwin1cr.demo/invite/${code}`;
    const html = `
      ${sheetHead('এজেন্ট / ইনভাইট', 'Agent & Invite')}
      <div class="bw-invite-card">
        <h4>🤝 রেফারেল প্রোগ্রাম <span class="bw-chip-soft">DEMO</span></h4>
        <p>বন্ধুকে ইনভাইট করে রেফারেল বোনাস পান — নিচের কোডটি শেয়ার করুন। (ডেমো: কোনো আসল কমিশন বা পেআউট নেই)</p>
        <div class="bw-invite-code"><code id="bwInviteCode">${esc(code)}</code><button class="bw-copy-btn" type="button" data-bw-copy="${esc(code)}">📋 কোড কপি</button></div>
        <div class="bw-invite-code"><code style="font-size:11px;letter-spacing:0.02em">${esc(link)}</code><button class="bw-copy-btn" type="button" data-bw-copy="${esc(link)}">🔗 লিংক</button></div>
        <div class="bw-invite-stats">
          <div><b>0</b><small>Invited (demo)</small></div>
          <div><b>0</b><small>Active (demo)</small></div>
          <div><b>৳0</b><small>Earned (demo)</small></div>
        </div>
      </div>
      <div class="bw-channel-list">
        <button class="bw-channel" type="button" data-bw-open="support"><span class="ch-ico">🎧</span><span class="ch-txt"><b>এজেন্ট সাপোর্ট 24/7</b><small>লাইভ চ্যাট ও সহায়তা (ডেমো)</small></span><span class="ch-arrow">›</span></button>
        <a class="bw-channel" href="#/bonuses"><span class="ch-ico">💰</span><span class="ch-txt"><b>বোনাস ও রেফারেল</b><small>প্রথম ডিপোজিট, সাইন-ইন ও রেফারেল রিওয়ার্ড</small></span><span class="ch-arrow">›</span></a>
        <a class="bw-channel" href="#/promotions"><span class="ch-ico">🎁</span><span class="ch-txt"><b>প্রমোশন ও অফার</b><small>চলমান ডেমো বোনাস দেখুন</small></span><span class="ch-arrow">›</span></a>
        <a class="bw-channel" href="#/wallet"><span class="ch-ico">👛</span><span class="ch-txt"><b>ওয়ালেট</b><small>ব্যালেন্স, ডিপোজিট ও উইথড্র</small></span><span class="ch-arrow">›</span></a>
      </div>
      <p class="bw-sheet-note" style="margin:0">🧪 ডেমো নোট: ইনভাইট কোড, রেফারেল লিংক ও পরিসংখ্যান শুধুই প্রদর্শনের জন্য — কোনো আসল রেফারেল ট্র্যাকিং বা পেমেন্ট সক্রিয় নেই।</p>
    `;
    mountSheet(ctx, html);
    return;
  }

  /* ---------- SUPPORT ---------- */
  if (kind === 'support') {
    const html = `
      ${sheetHead('সাপোর্ট', 'Help 24/7')}
      <p class="bw-sheet-note">সহায়তা দরকার? নিচের যেকোনো চ্যানেল বেছে নিন। <b>ডেমো মোডে</b> কোনো আসল লাইভ চ্যাট বা বাহ্যিক লিংক সংযুক্ত নেই।</p>
      <div class="bw-channel-list">
        <button class="bw-channel" type="button" data-bw-toast="🎧 লাইভ চ্যাট 24/7 — DEMO: সাপোর্ট এজেন্ট শীঘ্রই যুক্ত হবে"><span class="ch-ico">🎧</span><span class="ch-txt"><b>লাইভ চ্যাট · 24/7</b><small>গড় রেসপন্স < 2 মিনিট (ডেমো)</small></span><span class="ch-arrow">›</span></button>
        <button class="bw-channel" type="button" data-bw-toast="✈️ Telegram সাপোর্ট — DEMO: কোনো আসল চ্যানেল লিংক নেই"><span class="ch-ico">✈️</span><span class="ch-txt"><b>Telegram সাপোর্ট</b><small>@bigwin1cr_demo (উদাহরণ)</small></span><span class="ch-arrow">›</span></button>
        <button class="bw-channel" type="button" data-bw-toast="✉️ ইমেইল — DEMO: support@bigwin1cr.demo (উদাহরণ)"><span class="ch-ico">✉️</span><span class="ch-txt"><b>ইমেইল</b><small>support@bigwin1cr.demo</small></span><span class="ch-arrow">›</span></button>
        <button class="bw-channel" type="button" data-bw-open="agent"><span class="ch-ico">🤝</span><span class="ch-txt"><b>এজেন্ট / ইনভাইট</b><small>রেফারেল কোড ও পার্টনার তথ্য</small></span><span class="ch-arrow">›</span></button>
      </div>
      <div class="bw-dep-links"><a href="#/promotions">🎁 প্রমোশন</a><a href="#/history">📜 হিস্ট্রি</a><span style="font-size:11px;color:#8f98b8">DEMO · BigWin1CR</span></div>
    `;
    mountSheet(ctx, html);
    return;
  }

  /* ---------- TRANSFER ---------- */
  if (kind === 'transfer') {
    const html = `
      ${sheetHead('ট্রান্সফার', 'Transfer')}
      <p class="bw-sheet-note">প্লেয়ার-টু-প্লেয়ার ট্রান্সফার এই ডেমো লবিতে এখনো সক্রিয় নয়। ডেমো ব্যালেন্স ডিপোজিট ও উইথড্র দিয়ে পরিচালনা করুন।</p>
      <div class="bw-summary bw-dep-summary">
        <div class="bw-sum-row"><span>উপলব্ধ ব্যালেন্স</span><b>${isHidden() ? '৳••••••' : fmtMoney(u.balance)}</b></div>
        <div class="bw-sum-row"><span>Transfer status</span><b><span class="bw-chip-soft">DEMO · COMING SOON</span></b></div>
      </div>
      <div class="bw-dep-links" style="margin-top:0">
        <a href="#/deposit" class="bw-link-gold">⬇️ ডিপোজিট পেজ →</a>
        <a href="#/withdraw">⬆️ উইথড্র পেজ →</a>
        <a href="#/wallet">👛 ওয়ালেট →</a>
      </div>
    `;
    mountSheet(ctx, html);
    return;
  }

  /* ---------- PROVIDERS ---------- */
  if (kind === 'providers') {
    const providers = state.meta?.providers || ctx.PROVIDER_FALLBACK || [];
    const counts = state._providerCounts || {};
    const isDemoCatalog = state.meta?.demoMode !== false;
    const html = `
      ${sheetHead('প্রোভাইডার', 'Providers', isDemoCatalog)}
      <p class="bw-sheet-note">প্রতিটি প্রোভাইডারের ডেডিকেটেড পেজে Popular সেকশনসহ সব গেম দেখুন।</p>
      <div class="bw-channel-list bw-prov-sheet">
        ${providers.map((p) => {
          const logo = providerLogoCode(p);
          const brand = providerBrand(p);
          const count = counts[p.name];
          return `<a class="bw-channel bw-prov-sheet-row" href="#/provider/${esc(p.slug)}" style="--pc:${esc(brand)}">
          <span class="ch-ico${logo ? ' has-logo' : ''}${logo && WIDE_LOGO_CODES.has(logo) ? ' is-wide' : ''}" aria-hidden="true">
            ${logo ? `<img class="bw-prov-logo" src="/img/ag/provider/${esc(logo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.parentElement.classList.remove('has-logo');this.remove()" />` : ''}
            <span class="bw-prov-emoji">${esc(p.icon || '🎮')}</span>
          </span>
          <span class="ch-txt"><b>${esc(p.name)}${p.nameBn && p.nameBn !== p.name ? ` <small>${esc(p.nameBn)}</small>` : ''}</b><small>${esc(p.taglineBn || p.tagline || '')}</small></span>
          ${count !== undefined ? `<span class="bw-prov-sheet-count"><em>${fmtNum(count)}</em> games</span>` : ''}
          <span class="ch-arrow" aria-hidden="true">${bwIcon('chevron')}</span></a>`;
        }).join('')}
      </div>
      ${isDemoCatalog ? '<p class="bw-sheet-note" style="margin:0">🧪 ডেমো ক্যাটালগ — প্রোভাইডার ও গেম তালিকা ডেমো ডেটাসেট থেকে আসছে।</p>' : ''}
    `;
    mountSheet(ctx, html);
    return;
  }
}

/* ------------------------------ deposit sheet logic ------------------------------ */
const FALLBACK_METHODS = [
  { id: 'bkash', name: 'bKash', nameBn: 'বিকাশ', icon: '📱', color: '#e2136e', accountType: 'Personal', accountNumber: '01700-000001', minAmount: 150, maxAmount: 40000, bonusPercent: 7.5, feePercent: 1.25 },
  { id: 'nagad', name: 'Nagad', nameBn: 'নগদ', icon: '💳', color: '#f6921e', accountType: 'Personal', accountNumber: '01823-456789', minAmount: 100, maxAmount: 50000, bonusPercent: 4, feePercent: 1.5 },
  { id: 'rocket', name: 'Rocket', nameBn: 'রকেট', icon: '🚀', color: '#8c3494', accountType: 'Personal', accountNumber: '01934-567890', minAmount: 100, maxAmount: 30000, bonusPercent: 3, feePercent: 1.5 },
  { id: 'usdt', name: 'USDT-TRC20', nameBn: 'ইউএসডিটি', icon: '🪙', color: '#26a17b', accountType: 'TRC20', accountNumber: 'TDEMO9xKp2Qw7Lm3Rt5Yz8Bn4Vc6', minAmount: 500, maxAmount: 200000, bonusPercent: 6, feePercent: 0 },
];
const PRESETS = [500, 1000, 2000, 5000, 10000];

async function fillDepositSheet(ctx, sheet) {
  const { api, esc, fmtMoney, fmtNum } = ctx;
  const body = sheet.querySelector('#bwDepBody');
  let methods = [];
  let fallbackApi = false;
  try {
    const r = await api('/payment-methods');
    methods = (r.data?.methods || []).filter((m) => m.enabled !== false);
  } catch { /* fall through */ }
  if (!methods.length) { methods = FALLBACK_METHODS; fallbackApi = true; }
  if (!document.body.contains(body)) return;

  let selected = methods[0];
  let amount = 1000;

  body.innerHTML = `
    <div class="bw-dep-label">১. পেমেন্ট মেথড <em>সব DEMO / সিমুলেটেড</em></div>
    <div class="bw-dep-methods" id="bwDepMethods">
      ${methods.map((m) => {
        const logoKey = ['bkash', 'nagad', 'rocket', 'usdt'].find((k) => String(m.id || '').toLowerCase().includes(k) || String(m.name || '').toLowerCase().includes(k));
        const logo = logoKey ? `/img/pay/${logoKey}.png` : '';
        const short = (v) => { const n = Number(v || 0); return n >= 1000 ? `${Math.round(n / 100) / 10}K` : String(n); };
        return `<button class="bw-dep-method ${m.id === selected.id ? 'active' : ''}" type="button" data-dep-method="${esc(m.id)}" style="--pm:${esc(m.color || '#7c5cff')}">
        <span class="pm-check" aria-hidden="true">✓</span>
        ${m.bonusPercent ? `<span class="pm-bonus">+${esc(String(m.bonusPercent))}%</span>` : ''}
        <span class="pm-logo">${logo ? `<img src="${logo}" alt="${esc(m.name)} logo" loading="lazy" />` : `<span class="pm-ico" aria-hidden="true">${esc(m.icon || '💳')}</span>`}</span>
        <span class="pm-txt"><b>${esc(m.name)}</b><small>${esc(m.nameBn || '')} · ${esc(m.accountType || '')}</small><span class="pm-range">৳${short(m.minAmount)} – ৳${short(m.maxAmount)}</span></span>
      </button>`;
      }).join('')}
    </div>
    <div class="bw-dep-amount">
      <div class="bw-dep-label">২. অ্যামাউন্ট <em id="bwDepLimits"></em></div>
      <div class="bw-dep-presets" id="bwDepPresets">
        ${PRESETS.map((a) => `<button class="bw-dep-preset ${a === amount ? 'active' : ''}" type="button" data-dep-amt="${a}">৳${fmtNum(a)}</button>`).join('')}
      </div>
      <div class="bw-dep-input"><span>৳</span><input id="bwDepAmount" type="number" inputmode="numeric" min="1" step="50" value="${amount}" aria-label="Deposit amount" /></div>
    </div>
    <div class="bw-dep-summary" id="bwDepSummary"></div>
    <button class="bw-dep-submit" type="button" id="bwDepSubmit">⬇️ ডিপোজিট রিকোয়েস্ট পাঠান</button>
    <div class="bw-dep-links">
      <a href="#/deposit" class="bw-link-gold">সম্পূর্ণ ডিপোজিট পেজ →</a>
      <a href="#/withdraw">⬆️ Withdraw</a>
      <a href="#/records">🧾 Records</a>
    </div>
  `;

  const summaryEl = body.querySelector('#bwDepSummary');
  const amountInput = body.querySelector('#bwDepAmount');
  const limitsEl = body.querySelector('#bwDepLimits');
  const submitBtn = body.querySelector('#bwDepSubmit');

  const calc = () => {
    const amt = Number(amountInput.value || 0);
    const bonusPct = Number(selected.bonusPercent || 0);
    const feePct = Number(selected.feePercent || 0);
    const bonus = Math.round(amt * bonusPct) / 100;
    const fee = Math.round(amt * feePct) / 100;
    const net = Math.round((amt + bonus - fee) * 100) / 100;
    summaryEl.innerHTML = `
      <div class="bw-sum-row"><span>ডিপোজিট অ্যামাউন্ট</span><b>${fmtMoney(amt)}</b></div>
      <div class="bw-sum-row green"><span>বোনাস (${bonusPct}%) · DEMO</span><b>+${fmtMoney(bonus)}</b></div>
      <div class="bw-sum-row"><span>ফি (${feePct}%)</span><b>−${fmtMoney(fee)}</b></div>
      <div class="bw-sum-row total"><span>অনুমোদনের পর নেট ক্রেডিট</span><b>${fmtMoney(net)}</b></div>
      <div class="bw-sum-row" style="font-size:10.5px;color:#8f98b8"><span>মেথড: ${esc(selected.name)} · ${esc(selected.accountType || '')} ${esc(selected.accountNumber || '')}</span><span>PENDING → APPROVED</span></div>`;
  };
  const syncLimits = () => {
    limitsEl.textContent = `সর্বনিম্ন ৳${fmtNum(selected.minAmount || 100)} · সর্বোচ্চ ৳${fmtNum(selected.maxAmount || 50000)}`;
    amountInput.min = selected.minAmount || 1;
    amountInput.max = selected.maxAmount || 500000;
  };
  const syncPreset = () => {
    const val = Number(amountInput.value || 0);
    body.querySelectorAll('[data-dep-amt]').forEach((b) => b.classList.toggle('active', Number(b.dataset.depAmt) === val));
  };
  syncLimits(); calc();

  body.querySelectorAll('[data-dep-method]').forEach((b) => b.addEventListener('click', () => {
    selected = methods.find((m) => m.id === b.dataset.depMethod) || selected;
    body.querySelectorAll('[data-dep-method]').forEach((x) => x.classList.toggle('active', x === b));
    syncLimits(); calc();
  }));
  body.querySelectorAll('[data-dep-amt]').forEach((b) => b.addEventListener('click', () => {
    amountInput.value = b.dataset.depAmt;
    syncPreset(); calc();
  }));
  amountInput.addEventListener('input', () => { syncPreset(); calc(); });

  submitBtn.addEventListener('click', async () => {
    const amt = Number(amountInput.value || 0);
    const min = Number(selected.minAmount || 100);
    const max = Number(selected.maxAmount || 500000);
    if (!Number.isFinite(amt) || amt < min) { ctx.toast(`সর্বনিম্ন ডিপোজিট ৳${fmtNum(min)}`, 'error'); amountInput.focus(); return; }
    if (amt > max) { ctx.toast(`সর্বোচ্চ ডিপোজিট ৳${fmtNum(max)}`, 'error'); amountInput.focus(); return; }
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<span class="spinner"></span> রিকোয়েস্ট পাঠানো হচ্ছে…';
    try {
      let txn, balance;
      if (fallbackApi) {
        const r = (await api('/wallet/deposit', { method: 'POST', body: { amount: amt, method: selected.name } })).data;
        txn = { ...r.transaction, status: 'completed', bonusPercent: 0, bonusAmount: 0, netAmount: amt };
        balance = r.balance;
      } else {
        const r = (await api('/payments/deposit', { method: 'POST', body: { methodId: selected.id, amount: amt } })).data;
        txn = r.transaction; balance = r.balance;
      }
      if (balance !== undefined) paintBalance(ctx, balance);
      refreshBalance(ctx, { silent: true });
      ctx.toast(`ডিপোজিট রিকোয়েস্ট ${txn.id} জমা হয়েছে ✅`, 'success');
      const pending = txn.status === 'pending';
      body.innerHTML = `
        <div class="bw-dep-success">
          <div class="ok-ico" aria-hidden="true">${pending ? '⏳' : '✅'}</div>
          <h4>${pending ? 'ডিপোজিট রিকোয়েস্ট জমা হয়েছে' : 'ডিপোজিট সফল (ডেমো)'}</h4>
          <p>${pending ? 'অ্যাডমিন অনুমোদনের পর ব্যালেন্সে টাকা যোগ হবে।' : 'ডেমো ব্যালেন্সে টাকা যোগ হয়েছে।'}</p>
          <div class="bw-dep-summary bw-summary" style="text-align:left">
            <div class="bw-sum-row"><span>স্ট্যাটাস</span><b>${pending ? '⏳ PENDING' : '✅ COMPLETED'}</b></div>
            <div class="bw-sum-row"><span>মেথড</span><b>${esc(selected.name)} · DEMO</b></div>
            <div class="bw-sum-row"><span>অ্যামাউন্ট</span><b>${fmtMoney(txn.amount)}</b></div>
            <div class="bw-sum-row green"><span>বোনাস (${txn.bonusPercent || 0}%)</span><b>+${fmtMoney(txn.bonusAmount || 0)}</b></div>
            <div class="bw-sum-row total"><span>নেট ক্রেডিট</span><b>${fmtMoney(txn.netAmount || txn.amount)}</b></div>
            <div class="bw-sum-row" style="font-size:10.5px;color:#8f98b8"><span>রেফারেন্স: ${esc(txn.id)}</span><span>DEMO</span></div>
          </div>
          <div class="bw-dep-links" style="justify-content:center;margin-top:12px">
            <a href="#/records" class="bw-link-gold">🧾 Records দেখুন</a>
            <a href="#/deposit">সম্পূর্ণ ডিপোজিট পেজ →</a>
            <button type="button" data-bw-close style="color:#ffd76a;font-weight:900">ঠিক আছে</button>
          </div>
        </div>`;
    } catch (err) {
      ctx.toast(err.message || 'ডিপোজিট ব্যর্থ', 'error');
      submitBtn.disabled = false;
      submitBtn.textContent = '⬇️ ডিপোজিট রিকোয়েস্ট পাঠান';
    }
  });
}

/* ------------------------------ global delegated handlers ------------------------------ */
export function initHome(ctx) {
  if (window.__bwHomeInit) return;
  window.__bwHomeInit = true;

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!(t instanceof Element)) return;

    const closeEl = t.closest('[data-bw-close]');
    if (closeEl) { closeSheet(); return; }

    const heart = t.closest('.bw-heart');
    if (heart) { e.preventDefault(); e.stopPropagation(); toggleFav(ctx, heart); return; }

    const copyEl = t.closest('[data-bw-copy]');
    if (copyEl) { copyText(ctx, copyEl.dataset.bwCopy, 'কপি হয়েছে ✅'); return; }

    const toastEl = t.closest('[data-bw-toast]');
    if (toastEl) { ctx.toast(toastEl.dataset.bwToast, 'info'); return; }

    const homeEl = t.closest('[data-bw-home]');
    if (homeEl) {
      e.preventDefault();
      ctx.state.lobby.category = 'all';
      ctx.state.lobby.search = '';
      ctx.state.lobby.provider = 'all';
      ctx.state.lobby.sort = 'popular';
      ctx.state.lobby.view = 'all';
      ctx.state.lobby.group = '';
      closeSheet();
      ctx.navigate('#/lobby');
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch { /* ignore */ }
      return;
    }

    const openEl = t.closest('[data-bw-open]');
    if (openEl) { e.preventDefault(); openSheet(ctx, openEl.dataset.bwOpen); return; }

    if (t.closest('#bwEyeBtn')) {
      writeLS(HIDE_KEY, !isHidden());
      paintBalance(ctx);
      return;
    }
    if (t.closest('#bwRefreshBtn')) {
      const btn = t.closest('#bwRefreshBtn');
      btn.classList.remove('bw-spin'); void btn.offsetWidth; btn.classList.add('bw-spin');
      refreshBalance(ctx);
      return;
    }
    const langEl = t.closest('[data-bw-lang]');
    if (langEl) {
      const next = getLang() === 'en' ? 'bn' : 'en';
      localStorage.setItem(LANG_KEY, next);
      langEl.innerHTML = next === 'en' ? '<span class="bw-lang-en">EN</span>' : bwIcon('flagBD');
      document.documentElement.lang = next;
      ctx.toast(next === 'en' ? 'Language: English (UI demo) — English labels coming soon' : 'ভাষা: বাংলা', 'info');
      return;
    }
    const logoutEl = t.closest('[data-bw-logout]');
    if (logoutEl) {
      (async () => {
        try { await ctx.api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
        closeSheet();
        ctx.state.token = null; ctx.state.user = null;
        localStorage.removeItem('ag_token');
        ctx.toast('লগআউট সম্পন্ন', 'success');
        ctx.navigate('#/login');
      })();
      return;
    }
    if (t.classList.contains('bw-sheet-backdrop')) closeSheet();
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeSheet();
  });
}
