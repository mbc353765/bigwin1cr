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
  const slug = artSlug(g);
  if (slug) return { webp: `/img/home/${slug}.webp`, png: `/img/home/${slug}.png` };
  if (g.image) return { webp: g.image, png: g.image };
  const cat = ['slots', 'fish', 'live', 'table', 'crash', 'arcade'].includes(g.category) ? g.category : 'slots';
  return { webp: `/img/cat-${cat}.jpg`, png: `/img/cat-${cat}.jpg` };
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
  oaks: 'HOT_OAKS',
};
function providerLogoCode(p) {
  const name = String(p?.name || '').trim().toLowerCase();
  const slug = String(p?.slug || '').trim().toLowerCase();
  return PROVIDER_LOGO_BY_NAME[name] || PROVIDER_LOGO_BY_NAME[slug] || null;
}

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
  if (eye) { eye.textContent = isHidden() ? '🙈' : '👁'; eye.setAttribute('aria-label', isHidden() ? 'Show balance' : 'Hide balance'); }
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
  { hash: '#/promotions', label: 'Promos', key: 'promotions' },
  { hash: '#/profile', label: 'Profile', key: 'profile' },
];

export function bwShell(ctx, active, content) {
  const { state, esc, avatarBg, initials } = ctx;
  const u = state.user || {};
  const demo = state.meta?.demoMode;
  const activeKey = ['lobby', 'wallet', 'history', 'game'].includes(active) ? 'menu' : active;
  const lang = getLang();
  const hidden = isHidden();
  const navItems = [
    { key: 'menu', icon: '☰', label: 'Menu', attrs: 'data-bw-open="menu"' },
    { key: 'promotions', icon: '🎁', label: 'Promotion', attrs: 'href="#/promotions"' },
    { key: 'deposit', icon: '＋', label: 'Deposit', attrs: 'data-bw-open="deposit"', cls: 'bw-nav-deposit' },
    { key: 'agent', icon: '🎧', label: 'Agent', attrs: 'data-bw-open="agent"' },
    { key: 'profile', icon: '👤', label: 'Profile', attrs: 'href="#/profile"' },
  ];
  const isLobby = active === 'lobby';
  return `
  <div class="player-shell bw-shell">
    <header class="bw-topbar">
      <a class="bw-brand" href="#/lobby" aria-label="BigWin1CR Lobby">
        <span class="bw-logo">B</span>
        <span class="bw-brand-text"><b>BigWin1CR</b><small>${demo ? 'DEMO LOBBY' : '<span class="bw-live-dot">●</span> LIVE LOBBY'}</small></span>
      </a>
      <nav class="bw-topnav" aria-label="Primary">
        ${TOP_NAV.map((n) => `<a href="${n.hash}" class="${active === n.key ? 'active' : ''}">${n.label}</a>`).join('')}
      </nav>
      ${demo ? '<span class="bw-demo-chip">🧪 DEMO</span>' : ''}
      <div class="bw-pill" role="group" aria-label="Wallet balance">
        <span class="bw-pill-amt" id="balanceChip" title="Balance">${hidden ? '<span class="bw-taka">৳</span>••••••' : `<span class="bw-taka">৳</span>${esc(ctx.fmtMoney(u.balance).replace(/^৳/, ''))}`}</span>
        <button class="bw-ico-btn" id="bwEyeBtn" type="button" aria-label="${hidden ? 'Show balance' : 'Hide balance'}">${hidden ? '🙈' : '👁'}</button>
        <button class="bw-ico-btn" id="bwRefreshBtn" type="button" aria-label="Refresh balance">↻</button>
        <button class="bw-plus-btn" type="button" data-bw-open="deposit" aria-label="Deposit" title="Deposit">+</button>
      </div>
      <button class="bw-transfer-btn" type="button" data-bw-open="transfer" aria-label="Transfer" title="Transfer">⇄</button>
      <button class="bw-flag" type="button" data-bw-lang aria-label="Language" title="Language">${lang === 'en' ? '🇬🇧' : '🇧🇩'}</button>
    </header>

    <main class="player-main bw-main" id="view">${content}</main>

    ${isLobby ? `
    <div class="bw-float" aria-label="Support">
      <button class="bw-float-btn bw-float-247" type="button" data-bw-open="support" aria-label="24/7 Support"><span><b>24/7</b><small>LIVE</small></span></button>
      <button class="bw-float-btn bw-float-tg" type="button" data-bw-open="support" aria-label="Telegram support"><span class="bw-float-ico">✈️</span></button>
      <button class="bw-float-btn bw-float-help" type="button" data-bw-open="support" aria-label="Help"><span class="bw-float-ico">🎧</span></button>
    </div>` : ''}

    <nav class="bw-botnav" aria-label="Bottom navigation">
      ${navItems.map((n) => {
        const tag = n.attrs.startsWith('href') ? 'a' : 'button';
        return `<${tag} class="bw-botnav-item ${n.cls || ''} ${activeKey === n.key ? 'active' : ''}" ${tag === 'button' ? 'type="button"' : ''} ${n.attrs}>
          <span class="bi">${n.icon}</span><span>${n.label}</span>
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
  const favs = getFavs();
  const fav = favs.includes(g.id);
  const g1 = (g.gradient && g.gradient[0]) || '#7c5cff';
  const g2 = (g.gradient && g.gradient[1]) || '#1e1b4b';
  return `<article class="bw-card ${fav ? 'is-fav' : ''}" data-game="${esc(g.id)}" tabindex="0" role="button" aria-label="Play ${esc(g.name)}">
    <div class="bw-card-fallback" style="--g1:${esc(g1)};--g2:${esc(g2)}" aria-hidden="true"><span>${esc(g.icon || '🎮')}</span></div>
    <img class="bw-card-art" src="${esc(art.webp)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />
    <div class="bw-card-top">
      <span class="bw-prov-badge ${providerClass(g.provider)}">${esc(g.provider)}</span>
      <button class="bw-heart ${fav ? 'on' : ''}" type="button" data-fav="${esc(g.id)}" aria-label="${fav ? 'Remove from favourites' : 'Add to favourites'}" aria-pressed="${fav}">${fav ? '♥' : '♡'}</button>
    </div>
    ${g.popular ? '<span class="bw-hot-flag">🔥 HOT</span>' : ''}
    <div class="bw-card-play" aria-hidden="true">▶</div>
    <div class="bw-card-body">
      <div class="bw-card-name">${esc(g.name)}</div>
      <div class="bw-card-sub"><i></i><span>${esc(g.provider)} · ${c.icon} ${esc(c.label)}</span></div>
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
  { key: 'hot', label: 'Hot', icon: '🔥', tone: 'hot', view: 'popular' },
  { key: 'favourites', label: 'Favourites', icon: '❤️', tone: 'fav', view: 'favourites' },
  { key: 'recent', label: 'Recent', icon: '🕘', tone: 'recent', view: 'recent' },
  { key: 'slots', label: 'Slots', icon: '🎰', tone: 'slots', cat: 'slots' },
  { key: 'fish', label: 'Fish', icon: '🐟', tone: 'fish', cat: 'fish' },
  { key: 'live', label: 'Live', icon: '🎥', tone: 'live', cat: 'live' },
  { key: 'table', label: 'Table', icon: '🃏', tone: 'table', cat: 'table' },
  { key: 'crash', label: 'Crash', icon: '🚀', tone: 'crash', cat: 'crash' },
  { key: 'arcade', label: 'Arcade', icon: '🎯', tone: 'arcade', cat: 'arcade' },
];
const FALLBACK_CATS = [
  { id: 'slots', label: 'Slots', labelBn: 'স্লট', icon: '🎰' }, { id: 'fish', label: 'Fish', labelBn: 'ফিশ', icon: '🐟' },
  { id: 'live', label: 'Live', labelBn: 'লাইভ', icon: '🎥' }, { id: 'table', label: 'Table', labelBn: 'টেবিল', icon: '🃏' },
  { id: 'crash', label: 'Crash', labelBn: 'ক্র্যাশ', icon: '🚀' }, { id: 'arcade', label: 'Arcade', labelBn: 'আর্কেড', icon: '🎯' },
];

const HERO_SLIDES = [
  {
    cls: 'slide-1', img: '/img/home/hero-banner.webp',
    eyebrow: '🎰 BIGWIN1CR LOBBY · DEMO',
    title: 'বড় জেতার <span class="gold">মুহূর্ত</span><br/>এখানেই শুরু',
    sub: 'স্লট, ফিশ, লাইভ ক্যাসিনো ও ক্র্যাশ — ৫০+ গেম এক প্রিমিয়াম লবিতে।',
    cta1: { label: '🎮 এখনই খেলুন', act: 'play-first' },
    cta2: { label: '⬇️ ডিপোজিট', act: 'deposit' },
  },
  {
    cls: 'slide-2', img: '/img/home/super-ace.webp',
    eyebrow: '🔥 JILI #1 POPULAR',
    title: 'SUPER ACE<br/><span class="gold">BIG WIN</span> মোড',
    sub: 'গোল্ডেন ক্রাউন, রুবি জেম আর গ্রিন-গোল্ড গ্লো — JILI-এর সবচেয়ে জনপ্রিয় গেম।',
    cta1: { label: '▶ Super Ace খেলুন', href: '#/game/g014' },
    cta2: { label: 'JILI গেম →', href: '#/provider/jili' },
  },
  {
    cls: 'slide-3', img: '/img/home/fortune-tiger.webp',
    eyebrow: '🐯 PGSOFT FAVOURITE',
    title: 'FORTUNE TIGER<br/><span class="pink">কয়েন বন্যা</span>',
    sub: 'গোল্ডেন টাইগার, সোনার কয়েন আর লাকি স্পিন — প্রতিদিনের প্রিয় স্লট।',
    cta1: { label: '▶ Fortune Tiger', href: '#/game/g001' },
    cta2: { label: 'সব প্রোভাইডার', act: 'providers' },
  },
];

const SECTION_TITLES = {
  popular: ['🔥', 'হট গেম', 'Hot right now'],
  favourites: ['❤️', 'আমার ফেভারিটস', 'My favourites'],
  recent: ['🕘', 'সাম্প্রতিক খেলা', 'Recently played'],
  all: ['🎮', 'সব গেম', 'All games'],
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
  const q = String(lobby.search || '').trim().toLowerCase();
  if (q) games = games.filter((g) => `${g.name} ${g.nameBn || ''} ${g.provider} ${g.category}`.toLowerCase().includes(q));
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
    <span class="bw-marquee-ico" aria-hidden="true">📣</span>
    <div class="bw-marquee-track"><div class="bw-marquee-inner">${[...marqueeItems, ...marqueeItems].join('')}</div></div>
  </div>`;

  /* hero carousel */
  const heroHtml = `<section class="bw-hero" id="bwHero" aria-label="Promotions carousel">
    <span class="bw-hero-tag"><i></i> DEMO LIVE</span>
    <div class="bw-hero-slides">
      ${HERO_SLIDES.map((s, i) => `<div class="bw-hero-slide ${s.cls} ${i === 0 ? 'active' : ''}" data-slide="${i}">
        <img src="${s.img}" alt="" ${i === 0 ? '' : 'loading="lazy"'} onerror="this.remove()" />
        <div class="bw-hero-copy">
          <span class="bw-hero-eyebrow">${esc(s.eyebrow)}</span>
          <h1 class="bw-hero-title">${s.title}</h1>
          <p class="bw-hero-sub">${esc(s.sub)}</p>
          <div class="bw-hero-cta">
            ${s.cta1.href ? `<a class="bw-btn-gold" href="${s.cta1.href}">${esc(s.cta1.label)}</a>` : `<button class="bw-btn-gold" type="button" data-hero-act="${s.cta1.act}">${esc(s.cta1.label)}</button>`}
            ${s.cta2.href ? `<a class="bw-btn-ghost" href="${s.cta2.href}">${esc(s.cta2.label)}</a>` : `<button class="bw-btn-ghost" type="button" data-hero-act="${s.cta2.act}">${esc(s.cta2.label)}</button>`}
          </div>
        </div>
      </div>`).join('')}
    </div>
    <div class="bw-hero-dots" role="tablist">
      ${HERO_SLIDES.map((s, i) => `<button class="bw-hero-dot ${i === 0 ? 'active' : ''}" type="button" data-hero-dot="${i}" aria-label="Slide ${i + 1}"></button>`).join('')}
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
      <span class="bw-tile-ico" aria-hidden="true">${t.icon}</span>
      <span class="bw-tile-label">${esc(t.label)}</span>
    </button>`).join('')}
  </div>`;

  /* providers strip */
  const providers = meta.providers || ctx.PROVIDER_FALLBACK || [];
  const providerCounts = data.providerCounts || {};
  const liveCatalog = meta.catalogSource === 'agsoft' || meta.demoMode === false;
  const provHtml = `<div class="bw-sec"><h2>প্রোভাইডার <span class="bw-count">${providers.length} PROVIDERS</span></h2>
      <button class="bw-sec-link" type="button" data-bw-open="providers">সব দেখুন →</button></div>
    <div class="bw-providers">
      ${providers.map((p) => {
        const logo = liveCatalog ? providerLogoCode(p) : null;
        return `<a class="bw-prov" href="#/provider/${esc(p.slug)}" style="--pc:${esc(p.color || '#7c5cff')};--pc2:${esc(p.color2 || '#1e1b4b')}">
        <span class="bw-prov-ico${logo ? ' has-logo' : ''}" aria-hidden="true">${esc(p.icon || '🎮')}${logo ? `<img class="bw-prov-logo" src="/img/ag/provider/${esc(logo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : ''}</span>
        <b>${esc(p.name)}</b>
        <small><em>${fmtNum(providerCounts[p.name] ?? 0)}</em> games</small>
      </a>`;
      }).join('')}
    </div>`;

  /* section head + tools */
  let headTitle, headIcon;
  if (view === 'all') {
    const c = cats.find((x) => x.id === lobby.category);
    headIcon = c ? c.icon : '🎮';
    headTitle = c ? `${c.label} · ${c.labelBn || ''}` : 'সব গেম';
  } else {
    const [ico, bn] = SECTION_TITLES[view];
    headIcon = ico; headTitle = bn;
  }
  const isFiltered = view !== 'all' || (lobby.category && lobby.category !== 'all') || prov !== 'all' || q !== '';
  const providerNames = data.providers || providers.map((p) => p.name);
  const gridHtml = games.length
    ? `<div class="bw-grid" id="bwGrid">${games.map((g) => bwCard(ctx, g)).join('')}</div>`
    : `<div class="bw-empty-view">
        <div class="big">${view === 'favourites' ? '💔' : view === 'recent' ? '🕘' : '🔍'}</div>
        <b>${view === 'favourites' ? 'এখনো কোনো ফেভারিট নেই' : view === 'recent' ? 'সাম্প্রতিক কোনো গেম নেই' : 'কোনো গেম পাওয়া যায়নি'}</b>
        <p>${view === 'favourites' ? 'গেম কার্ডের ❤️ আইকনে ট্যাপ করে আপনার প্রিয় গেম এখানে জমা করুন।' : view === 'recent' ? 'যেকোনো গেম খুললেই সেটি এখানে দেখা যাবে।' : 'অন্য কিছু লিখে খুঁজুন বা ফিল্টার বদলান।'}</p>
        <button class="bw-btn-gold" type="button" data-bw-tile="1" data-view="all" data-cat="all" style="margin-top:6px">সব গেম দেখুন</button>
      </div>`;

  const viewHtml = `
    ${marqueeHtml}
    ${heroHtml}
    ${tilesHtml}
    ${provHtml}
    <div class="bw-sec" id="bwGames">
      <h2>${headIcon} ${esc(headTitle)} <span class="bw-count">${fmtNum(games.length)} GAMES</span></h2>
      ${isFiltered ? '<button class="bw-sec-link" type="button" data-bw-tile="1" data-view="all" data-cat="all">সব গেম →</button>' : '<a class="bw-sec-link" href="#/promotions">🎁 অফার দেখুন →</a>'}
    </div>
    <div class="bw-tools">
      <label class="bw-search"><span aria-hidden="true">🔍</span><input id="gameSearch" type="search" inputmode="search" placeholder="গেম বা প্রোভাইডার খুঁজুন…" value="${esc(lobby.search || '')}" aria-label="Search games" /></label>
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
    <div class="bw-demo-note"><span aria-hidden="true">🧪</span><div><b>DEMO LOBBY:</b> BigWin1CR-এর সব গেম, ব্যালেন্স, বোনাস ও লেনদেন এই অ্যাপের ডেমো ডেটাসেটের — আসল Agsoft ডেটা বা আসল টাকা নয়। ${meta.demoMode === false ? 'লাইভ মোড চালু আছে।' : ''}</div></div>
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

  /* search / filters */
  let timer;
  const searchEl = document.getElementById('gameSearch');
  if (searchEl) {
    searchEl.addEventListener('input', (e) => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        state.lobby.search = e.target.value.trim();
        renderHomeLobby(ctx, { keepScroll: true }).then(() => {
          const i = document.getElementById('gameSearch');
          if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
        });
      }, 300);
    });
  }
  const pf = document.getElementById('providerFilter');
  if (pf) pf.addEventListener('change', (e) => { state.lobby.provider = e.target.value; renderHomeLobby(ctx, { keepScroll: true }); });
  const sf = document.getElementById('sortFilter');
  if (sf) sf.addEventListener('change', (e) => { state.lobby.sort = e.target.value; renderHomeLobby(ctx, { keepScroll: true }); });

  if (opts.keepScroll || canPatch) window.scrollTo(0, prevScroll);
}

/* ------------------------------ bottom sheets ------------------------------ */
function closeSheet() {
  const root = document.getElementById('bwSheetRoot');
  if (root) root.innerHTML = '';
  document.documentElement.style.overflow = '';
}
function mountSheet(ctx, html) {
  const root = document.getElementById('bwSheetRoot');
  if (!root) return null;
  root.innerHTML = `<div class="bw-sheet-backdrop" data-bw-backdrop="1"><div class="bw-sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  document.documentElement.style.overflow = 'hidden';
  const sheet = root.querySelector('.bw-sheet');
  const closeBtn = sheet?.querySelector('.bw-sheet-close');
  if (closeBtn) closeBtn.addEventListener('click', closeSheet);
  root.querySelector('.bw-sheet-backdrop')?.addEventListener('click', (e) => { if (e.target.dataset.bwBackdrop) closeSheet(); });
  return sheet;
}
const sheetHead = (title, sub, demo = true) => `<div class="bw-sheet-grip" aria-hidden="true"></div>
  <div class="bw-sheet-head"><h3>${title}${sub ? ` <span>${sub}</span>` : ''}</h3>${demo ? '<span class="bw-demo-badge">DEMO</span>' : ''}
  <button class="bw-sheet-close" type="button" aria-label="Close">✕</button></div>`;

function inviteCodeFor(state) {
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
    const html = `
      ${sheetHead('মেনু', 'Menu')}
      <div class="bw-menu-user">
        <span class="avatar" style="background:${avatarBg(u.avatarHue ?? 220)}">${esc(initials(u.name))}</span>
        <div><b>${esc(u.name || 'Player')}</b><small>@${esc(u.username || 'player')} · ${esc(u.tier || 'Bronze')} tier</small></div>
        <div class="bw-menu-bal">${isHidden() ? '৳••••' : fmtMoney(u.balance)}</div>
      </div>
      <div class="bw-menu-grid">
        <a class="bw-menu-item" href="#/lobby"><span class="mi">🎮</span>Lobby</a>
        <a class="bw-menu-item" href="#/wallet"><span class="mi">👛</span>Wallet</a>
        <a class="bw-menu-item" href="#/history"><span class="mi">📜</span>History</a>
        <a class="bw-menu-item" href="#/promotions"><span class="mi">🎁</span>Promotions</a>
        <a class="bw-menu-item" href="#/profile"><span class="mi">👤</span>Profile</a>
        <button class="bw-menu-item" type="button" data-bw-open="providers"><span class="mi">🏢</span>Providers</button>
        <a class="bw-menu-item" href="#/deposit"><span class="mi">⬇️</span>Deposit</a>
        <a class="bw-menu-item" href="#/withdraw"><span class="mi">⬆️</span>Withdraw</a>
        <a class="bw-menu-item" href="#/records"><span class="mi">🧾</span>Records</a>
        <button class="bw-menu-item" type="button" data-bw-open="agent"><span class="mi">🤝</span>Agent / Invite</button>
        <button class="bw-menu-item" type="button" data-bw-open="support"><span class="mi">🎧</span>Support 24/7</button>
        <button class="bw-menu-item" type="button" data-bw-open="transfer"><span class="mi">⇄</span>Transfer</button>
      </div>
      <div class="bw-invite-card">
        <h4>🤝 বন্ধুদের ইনভাইট করুন <span class="bw-chip-soft">DEMO</span></h4>
        <p>আপনার ইনভাইট কোড শেয়ার করুন — রেফারেল রিওয়ার্ড ডেমোতে প্রদর্শনীর জন্য।</p>
        <div class="bw-invite-code"><code>${esc(code)}</code><button class="bw-copy-btn" type="button" data-bw-copy="${esc(code)}">📋 কপি</button></div>
      </div>
      <button class="bw-menu-row danger" type="button" data-bw-logout="1"><span class="mi">🚪</span>লগআউট / Logout<small>${esc(u.username || '')}</small></button>
    `;
    mountSheet(ctx, html);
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
    const html = `
      ${sheetHead('প্রোভাইডার', 'Providers')}
      <p class="bw-sheet-note">প্রতিটি প্রোভাইডারের ডেডিকেটেড পেজে Popular সেকশনসহ সব গেম দেখুন।</p>
      <div class="bw-channel-list">
        ${providers.map((p) => `<a class="bw-channel" href="#/provider/${esc(p.slug)}">
          <span class="ch-ico" style="background:linear-gradient(150deg, ${esc(p.color || '#7c5cff')}, ${esc(p.color2 || '#1e1b4b')})">${esc(p.icon || '🎮')}</span>
          <span class="ch-txt"><b>${esc(p.name)} ${esc(p.nameBn || '')}</b><small>${esc(p.taglineBn || p.tagline || '')}</small></span>
          <span class="ch-arrow">›</span></a>`).join('')}
      </div>
      <p class="bw-sheet-note" style="margin:0">🧪 ডেমো ক্যাটালগ — প্রোভাইডার ও গেম তালিকা ডেমো ডেটাসেট থেকে আসছে।</p>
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
      ${methods.map((m) => `<button class="bw-dep-method ${m.id === selected.id ? 'active' : ''}" type="button" data-dep-method="${esc(m.id)}" style="--pm:${esc(m.color || '#7c5cff')}">
        <span class="pm-ico" aria-hidden="true">${esc(m.icon || '💳')}</span>
        <span class="pm-txt"><b>${esc(m.name)}</b><small>${esc(m.nameBn || '')} · ${esc(m.accountType || '')}</small></span>
        ${m.bonusPercent ? `<span class="pm-bonus">+${esc(String(m.bonusPercent))}%</span>` : ''}
      </button>`).join('')}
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
      langEl.textContent = next === 'en' ? '🇬🇧' : '🇧🇩';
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
