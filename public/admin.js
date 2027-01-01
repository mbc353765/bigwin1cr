/* BigWin1CR Admin — merchant/admin panel SPA (vanilla JS, hash router) */
import { renderAdminBonuses } from './admin-bonuses.js?v=5';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  token: localStorage.getItem('ag_admin_token') || null,
  adminRole: localStorage.getItem('ag_admin_role') || 'super',
  section: 'dashboard',
  meta: null,
  dashboardDays: 14,
  pending: { deposits: 0, withdrawals: 0 },
  players: { search: '', status: 'all', page: 1 },
  txns: { type: 'all', status: 'all', search: '', page: 1, from: '', to: '', method: 'all', minAmount: '', maxAmount: '' },
  games: { search: '', category: 'all', status: 'all', provider: 'all', popular: 'all' },
  ggr: { preset: '7d', from: '', to: '' },
  audit: { search: '', actor: 'all', action: 'all', from: '', to: '', page: 1 },
  reports: { from: '', to: '' },
  settings: null,
  passwordIsDefault: false,
  agsoft: { recordsPage: 1, cashPage: 1, search: '', provider: 'all', walletPlayerId: '' },
};
const isSuper = () => state.adminRole !== 'operator';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMoney = (n, d = 2) => '৳' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const fmtDate = (iso) => { if (!iso) return '—'; const d = new Date(iso); return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }); };
const fmtDay = (iso) => { const d = new Date(iso); return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' }); };
const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const avatarBg = (hue) => `linear-gradient(135deg, hsl(${hue} 80% 58%), hsl(${(hue + 60) % 360} 80% 45%))`;
const CAT_COLORS = { slots: '#7c5cff', fish: '#22d3ee', live: '#f43f5e', table: '#f5b942', crash: '#fb923c', arcade: '#22c55e' };
const TXN_LABEL = { deposit: 'ডিপোজিট', withdrawal: 'উইথড্র', bet: 'বেট', win: 'উইন', refund: 'রিফান্ড', bonus: 'বোনাস', vip_reward: 'VIP টাস্ক রিওয়ার্ড', vip_gift: 'VIP বোনাস', adjustment: 'অ্যাডজাস্টমেন্ট' };
const STATUS_BADGE = { completed: 'badge-green', pending: 'badge-amber', rejected: 'badge-red' };

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = 'toast ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : '');
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 3400);
}

function modal({ title, html, actions = [], wide = false }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop" data-close="1"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">
    <h3>${esc(title)}</h3><div class="modal-body">${html}</div>
    <div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-action="${i}">${esc(a.label)}</button>`).join('')}</div>
  </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-action]', root).forEach((btn) => btn.addEventListener('click', async () => {
    const a = actions[Number(btn.dataset.action)];
    if (a?.onClick) { const keep = await a.onClick(btn, close); if (keep === false) return; }
    close();
  }));
  root.querySelector('.modal-backdrop').addEventListener('click', (e) => { if (e.target.dataset.close) close(); });
  return close;
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (state.token) headers.Authorization = 'Bearer ' + state.token;
  let res;
  try { res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' }); }
  catch { const e = new Error('নেটওয়ার্ক সমস্যা / Network error'); e.network = true; throw e; }
  let json = null; try { json = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !json || json.ok === false) {
    const err = new Error(json?.message || json?.error || `HTTP ${res.status}`);
    err.status = res.status; err.code = json?.error; err.json = json;
    throw err;
  }
  return json;
}

/* ------------------------------ charts (pure SVG) ------------------------------ */
function niceMax(v) {
  if (v <= 0) return 100;
  const exp = Math.pow(10, Math.floor(Math.log10(v)));
  const f = v / exp;
  const nice = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nice * exp;
}
function compact(n) {
  const v = Number(n || 0);
  if (Math.abs(v) >= 1e7) return (v / 1e7).toFixed(1).replace(/\.0$/, '') + 'Cr';
  if (Math.abs(v) >= 1e5) return (v / 1e5).toFixed(1).replace(/\.0$/, '') + 'L';
  if (Math.abs(v) >= 1000) return (v / 1000).toFixed(1).replace(/\.0$/, '') + 'k';
  return String(Math.round(v));
}

function barChart(series, keys) {
  const W = 720, H = 250, padL = 44, padR = 12, padT = 14, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const max = niceMax(Math.max(1, ...series.flatMap((r) => keys.map((k) => r[k.key] || 0))));
  const groupW = plotW / Math.max(series.length, 1);
  const barW = Math.max(3, Math.min(14, (groupW - 6) / keys.length));
  const y = (v) => padT + plotH - (v / max) * plotH;
  const grid = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const gy = padT + plotH - t * plotH;
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(255,255,255,.07)" stroke-width="1" />
      <text x="${padL - 8}" y="${gy + 3}" text-anchor="end">${compact(max * t)}</text>`;
  }).join('');
  const bars = series.map((r, i) => {
    const gx = padL + i * groupW + (groupW - barW * keys.length - 2 * (keys.length - 1)) / 2;
    const rects = keys.map((k, j) => {
      const v = r[k.key] || 0;
      const bh = Math.max(v > 0 ? 2 : 0, (v / max) * plotH);
      const x = gx + j * (barW + 2);
      return `<rect x="${x.toFixed(1)}" y="${(padT + plotH - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="${Math.min(3, barW / 2)}" fill="${k.color}"><title>${esc(k.label)} ${fmtDay(r.date)}: ${fmtMoney(v, 0)}</title></rect>`;
    }).join('');
    const showLabel = series.length <= 16 || i % Math.ceil(series.length / 10) === 0;
    return rects + (showLabel ? `<text x="${(padL + i * groupW + groupW / 2).toFixed(1)}" y="${H - 10}" text-anchor="middle">${fmtDay(r.date)}</text>` : '');
  }).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="bar chart">${grid}${bars}</svg>`;
}

function areaChart(series, key, color = '#22c55e', label = '') {
  const W = 720, H = 230, padL = 44, padR = 12, padT = 14, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const vals = series.map((r) => r[key] || 0);
  const rawMax = Math.max(1, ...vals);
  const rawMin = Math.min(0, ...vals);
  const max = niceMax(rawMax);
  const min = rawMin < 0 ? -niceMax(-rawMin) : 0;
  const span = max - min || 1;
  const x = (i) => padL + (series.length <= 1 ? plotW / 2 : (i / (series.length - 1)) * plotW);
  const y = (v) => padT + plotH - ((v - min) / span) * plotH;
  const grid = [0, 0.5, 1].map((t) => {
    const v = min + t * span; const gy = y(v);
    return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(255,255,255,.07)" /><text x="${padL - 8}" y="${gy + 3}" text-anchor="end">${compact(v)}</text>`;
  }).join('');
  const pts = series.map((r, i) => [x(i), y(r[key] || 0)]);
  const line = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${(padT + plotH).toFixed(1)} L${pts[0][0].toFixed(1)},${(padT + plotH).toFixed(1)} Z`;
  const zeroY = y(Math.max(min, 0));
  const dots = series.map((r, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(r[key] || 0).toFixed(1)}" r="3.2" fill="${color}" stroke="#0b1022" stroke-width="1.5"><title>${esc(label)} ${fmtDay(r.date)}: ${fmtMoney(r[key] || 0, 0)}</title></circle>`).join('');
  const labels = series.map((r, i) => (series.length <= 16 || i % Math.ceil(series.length / 10) === 0) ? `<text x="${x(i).toFixed(1)}" y="${H - 8}" text-anchor="middle">${fmtDay(r.date)}</text>` : '').join('');
  const gid = 'grad' + Math.random().toString(36).slice(2, 8);
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="area chart">
    <defs><linearGradient id="${gid}" x1="0" x2="0" y1="0" y2="1"><stop offset="0%" stop-color="${color}" stop-opacity=".38"/><stop offset="100%" stop-color="${color}" stop-opacity="0"/></linearGradient></defs>
    ${grid}<line x1="${padL}" y1="${zeroY}" x2="${W - padR}" y2="${zeroY}" stroke="rgba(255,255,255,.18)" stroke-dasharray="4 4"/>
    <path d="${area}" fill="url(#${gid})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${dots}${labels}</svg>`;
}

function donutChart(items, total) {
  const R = 54, C = 2 * Math.PI * R;
  let acc = 0;
  const arcs = items.map((it) => {
    const frac = total > 0 ? it.value / total : 0;
    const dash = frac * C;
    const seg = `<circle cx="70" cy="70" r="${R}" fill="none" stroke="${it.color}" stroke-width="18" stroke-dasharray="${dash.toFixed(2)} ${(C - dash).toFixed(2)}" stroke-dashoffset="${(-acc * C).toFixed(2)}" transform="rotate(-90 70 70)" stroke-linecap="butt"><title>${esc(it.label)}: ${fmtMoney(it.value, 0)} (${(frac * 100).toFixed(1)}%)</title></circle>`;
    acc += frac;
    return seg;
  }).join('');
  return `<svg viewBox="0 0 140 140" role="img" aria-label="donut chart"><circle cx="70" cy="70" r="${R}" fill="none" stroke="rgba(255,255,255,.07)" stroke-width="18"/>${arcs}
    <text x="70" y="67" text-anchor="middle" fill="#eef2ff" font-size="15" font-weight="800" font-family="Inter,system-ui,sans-serif">${compact(total)}</text>
    <text x="70" y="83" text-anchor="middle" fill="#8792b4" font-size="9" font-family="Inter,system-ui,sans-serif">TOTAL BETS</text></svg>`;
}

/* ------------------------------ shell ------------------------------ */
const SECTIONS = [
  { key: 'dashboard', label: 'ড্যাশবোর্ড', en: 'Dashboard', icon: '📊' },
  { key: 'ggr', label: 'GGR অ্যানালিটিক্স', en: 'GGR', icon: '📈' },
  { key: 'deposits', label: 'ডিপোজিট', en: 'Deposits', icon: '⬇️', pill: 'deposits' },
  { key: 'withdrawals', label: 'উইথড্র', en: 'Withdrawals', icon: '⬆️', pill: 'withdrawals' },
  { key: 'payments', label: 'পেমেন্ট মেথড', en: 'Payment Methods', icon: '💳' },
  { key: 'approvals', label: 'অ্যাপ্রুভাল', en: 'Approvals', icon: '✅', pill: 'approvals' },
  { key: 'players', label: 'প্লেয়ার', en: 'Players', icon: '👥' },
  { key: 'transactions', label: 'সব ট্রানজেকশন', en: 'Transactions', icon: '🧾' },
  { key: 'agsoft', label: 'Agsoft কন্ট্রোল', en: 'Agsoft Control', icon: '🛰️' },
  { key: 'callbacks', label: 'Agsoft কলব্যাক', en: 'Agsoft Callbacks', icon: '🔗' },
  { key: 'games', label: 'গেম ম্যানেজমেন্ট', en: 'Games', icon: '🎮' },
  { key: 'bonuses', label: 'বোনাস', en: 'Bonuses', icon: '💰' },
  { key: 'promotions', label: 'প্রমোশন', en: 'Promotions', icon: '🎁' },
  { key: 'vip', label: 'VIP ম্যানেজমেন্ট', en: 'VIP', icon: '👑' },
  { key: 'announcements', label: 'ঘোষণা', en: 'Announcements', icon: '📣' },
  { key: 'brand', label: 'ব্র্যান্ড ও ব্যানার', en: 'Brand & Banners', icon: '🖼️' },
  { key: 'reports', label: 'রিপোর্ট', en: 'Reports', icon: '📊' },
  { key: 'audit', label: 'অডিট লগ', en: 'Audit', icon: '📝' },
  { key: 'settings', label: 'সেটিংস', en: 'Settings', icon: '⚙️' },
];
let pendingCount = 0;
const pillValue = (kind) => kind === 'deposits' ? state.pending.deposits : kind === 'withdrawals' ? state.pending.withdrawals : pendingCount;

function adminShell(active, title, content) {
  return `
  <div class="admin-shell">
    <aside class="admin-side">
      <a class="brand" href="#/dashboard"><img class="brand-img" src="/img/home/brand-logo.webp" alt="BigWin1CR" width="512" height="512" decoding="async" onerror="this.style.display='none'" /><span>BigWin1CR Admin<small>Merchant Panel</small></span></a>
      <div class="side-label">Menu</div>
      ${SECTIONS.map((s) => `<a class="side-link ${active === s.key ? 'active' : ''}" href="#/${s.key}"><span class="ico">${s.icon}</span><span>${s.label} <span class="muted" style="font-weight:500;font-size:11px">${s.en}</span></span>${s.pill && pillValue(s.pill) > 0 ? `<span class="pill">${pillValue(s.pill)}</span>` : ''}</a>`).join('')}
      <div class="side-foot">
        <a class="side-link" href="/" target="_blank" rel="noopener"><span class="ico">🎮</span><span>Player Lobby ↗</span></a>
        <button class="side-link" id="logoutBtn" style="width:100%;background:none;border:1px solid transparent;text-align:left"><span class="ico">🚪</span><span>লগআউট <span class="muted" style="font-weight:500;font-size:11px">Logout</span></span></button>
      </div>
    </aside>
    <div class="admin-nav-backdrop" id="adminNavBackdrop"></div>
    <div class="admin-main">
      <div class="admin-mobile-nav" id="adminMobileNav">
        ${SECTIONS.map((s) => `<a class="${active === s.key ? 'active' : ''}" href="#/${s.key}">${s.icon} ${s.en}${s.pill && pillValue(s.pill) > 0 ? ` (${pillValue(s.pill)})` : ''}</a>`).join('')}
        <a href="/" target="_blank" rel="noopener">🎮 Lobby ↗</a>
      </div>
      <header class="admin-top">
        <button class="admin-menu-btn btn btn-icon" id="mobileMenuBtn" type="button" aria-label="Menu" aria-expanded="false">☰</button>
        <div class="grow"><div class="crumb">Admin / ${esc(title.en)}</div><h1>${esc(title.bn)} <span class="muted" style="font-size:13px;font-weight:500">${esc(title.en)}</span></h1></div>
        <div class="admin-search" id="adminSearchWrap">
          <input class="input" id="adminGlobalSearch" placeholder="🔍 Search players, txn id, games…" autocomplete="off" />
          <div class="admin-search-results hidden" id="adminSearchResults"></div>
        </div>
        <span class="badge ${state.meta?.demoMode ? 'badge-demo' : 'badge-green'}">${state.meta?.demoMode ? 'DEMO DATA' : 'LIVE'}</span>
        <span class="badge ${isSuper() ? 'badge-violet' : 'badge-cyan'}" title="Admin role">${isSuper() ? '🛡️ Super Admin' : '🧑‍💼 Operator'}</span>
        <button class="btn btn-ghost btn-sm" id="topLogout">Logout</button>
      </header>
      <main class="admin-content" id="adminView">${content}</main>
    </div>
  </div>`;
}

function bindShell() {
  const logout = async () => {
    try { await api('/admin/logout', { method: 'POST' }).catch(() => {}); } catch { /* ignore */ }
    try { await api('/auth/logout', { method: 'POST' }); } catch { /* ignore */ }
    state.token = null; localStorage.removeItem('ag_admin_token'); localStorage.removeItem('ag_admin_role');
    toast('অ্যাডমিন লগআউট সম্পন্ন', 'success');
    navigate('#/login');
  };
  $('#logoutBtn')?.addEventListener('click', logout);
  $('#topLogout')?.addEventListener('click', logout);

  const menuBtn = $('#mobileMenuBtn');
  const mobileNav = $('#adminMobileNav');
  const backdrop = $('#adminNavBackdrop');
  const closeMenu = () => {
    mobileNav?.classList.remove('open');
    backdrop?.classList.remove('open');
    menuBtn?.setAttribute('aria-expanded', 'false');
  };
  menuBtn?.addEventListener('click', () => {
    if (!mobileNav) return;
    const open = !mobileNav.classList.contains('open');
    mobileNav.classList.toggle('open', open);
    backdrop?.classList.toggle('open', open);
    menuBtn.setAttribute('aria-expanded', String(open));
  });
  backdrop?.addEventListener('click', closeMenu);
  if (mobileNav) $$('a', mobileNav).forEach((a) => a.addEventListener('click', closeMenu));

  // Global admin search (players, transactions, games)
  const searchInput = $('#adminGlobalSearch');
  const searchResults = $('#adminSearchResults');
  if (searchInput && searchResults) {
    let searchTimer;
    const hide = () => searchResults.classList.add('hidden');
    const renderResults = (d) => {
      const parts = [];
      if (d.players?.length) parts.push(`<div class="sr-group">Players</div>` + d.players.map((p) => `<button class="sr-item" data-open-player="${esc(p.id)}"><b>${esc(p.name)}</b><span class="muted small">@${esc(p.username)} · ${esc(p.id)}</span></button>`).join(''));
      if (d.transactions?.length) parts.push(`<div class="sr-group">Transactions</div>` + d.transactions.map((t) => `<button class="sr-item" data-open-txn="${esc(t.id)}"><b>${esc(t.id)}</b><span class="muted small">${esc(TXN_LABEL[t.type] || t.type)} · ${fmtMoney(t.amount)} · ${esc(t.playerName)}</span></button>`).join(''));
      if (d.games?.length) parts.push(`<div class="sr-group">Games</div>` + d.games.map((g) => `<button class="sr-item" data-open-game="${esc(g.id)}"><b>${esc(g.icon || '')} ${esc(g.name)}</b><span class="muted small">${esc(g.provider)} · ${esc(g.id)}</span></button>`).join(''));
      searchResults.innerHTML = parts.length ? parts.join('') : '<div class="sr-empty muted small">কিছু পাওয়া যায়নি</div>';
      searchResults.classList.remove('hidden');
      $$('[data-open-player]', searchResults).forEach((b) => b.addEventListener('click', () => { hide(); openPlayerDetail(b.dataset.openPlayer); }));
      $$('[data-open-txn]', searchResults).forEach((b) => b.addEventListener('click', () => { hide(); openTxnDetail(b.dataset.openTxn); }));
      $$('[data-open-game]', searchResults).forEach((b) => b.addEventListener('click', () => { hide(); navigate('#/games'); setTimeout(() => openGameEdit(b.dataset.openGame), 500); }));
    };
    searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const q = searchInput.value.trim();
      if (!q) { hide(); return; }
      searchTimer = setTimeout(async () => {
        try { const r = await api('/admin/search?q=' + encodeURIComponent(q)); renderResults(r.data); }
        catch { hide(); }
      }, 220);
    });
    document.addEventListener('click', (e) => { if (!e.target.closest('#adminSearchWrap')) hide(); });
  }
}

async function openTxnDetail(id) {
  try {
    const d = (await api('/admin/transactions/' + encodeURIComponent(id))).data;
    const t = d.transaction;
    const p = d.player;
    const timeline = d.timeline || [];
    const canAct = t.status === 'pending' && ['deposit', 'withdrawal'].includes(t.type) && (t.type === 'deposit' || isSuper());
    modal({
      wide: true, title: `🧾 ${t.id} · ${TXN_LABEL[t.type] || t.type}`,
      html: `<div class="row wrap mb-2">
          <span class="badge ${STATUS_BADGE[t.status] || ''}">${esc(t.status).toUpperCase()}</span>
          <span class="badge badge-violet">${fmtMoney(t.amount)}</span>
          <span class="badge">${esc(t.method || '—')}</span>
          ${t.ref ? `<span class="badge mono">${esc(t.ref)}</span>` : ''}
        </div>
        <div class="kv-list mb-2">
          <div class="kv"><span>Player</span><b>${esc(t.playerName)} · @${esc(t.playerUsername)}</b></div>
          ${p ? `<div class="kv"><span>Player balance</span><b>${fmtMoney(p.balance)}</b></div>` : ''}
          <div class="kv"><span>Created</span><b>${esc(fmtDate(t.createdAt))}</b></div>
          <div class="kv"><span>Processed</span><b>${t.processedAt ? esc(fmtDate(t.processedAt)) + ' · ' + esc(t.processedBy || '') : '—'}</b></div>
          <div class="kv"><span>Note</span><b>${esc(t.note || '—')}</b></div>
        </div>
        <div class="small muted mb-1">Status timeline</div>
        <div class="txn-timeline">${timeline.map((x) => `<div class="tl-item tl-${esc(x.status)}"><span class="tl-dot"></span><div><b>${esc(String(x.status || '').toUpperCase())}</b> <span class="muted small">${esc(fmtDate(x.at))} · ${esc(x.by || '')}</span><div class="small">${esc(x.note || '')}</div></div></div>`).join('')}</div>`,
      actions: [
        { label: 'বন্ধ করুন', cls: 'btn-ghost' },
        ...(canAct ? [{ label: '✓ Approve', cls: 'btn-success', onClick: async () => { await decideBulk([t.id], 'approve'); await render(); } }, { label: '✕ Reject', cls: 'btn-danger', onClick: async () => { await decideBulk([t.id], 'reject'); await render(); } }] : []),
      ],
    });
  } catch (e) { toast(e.message, 'error'); }
}

/* ------------------------------ login ------------------------------ */
function renderLogin() {
  const meta = state.meta || {};
  $('#app').innerHTML = `
  <div class="admin-login">
    <div class="login-card">
      <div class="brand" style="justify-content:center"><img class="brand-img brand-img-lg" src="/img/home/brand-logo.webp" alt="BigWin1CR" width="512" height="512" decoding="async" onerror="this.style.display='none'" /><span>BigWin1CR Admin<small>Merchant Panel</small></span></div>
      <h1 style="text-align:center;margin:18px 0 6px;font-size:23px">🛡️ Admin Login</h1>
      <p class="lead" style="text-align:center;margin:0 0 18px">অ্যাডমিন প্যানেলে প্রবেশ করতে পাসওয়ার্ড দিন। পাসওয়ার্ড <span class="mono">.env</span>-এর <span class="mono">ADMIN_PASSWORD</span> থেকে যাচাই হয়।</p>
      ${meta.demoMode ? `<div class="alert alert-demo mb-2"><span>🧪</span><div><strong>Demo dataset:</strong> এই প্যানেলের সব সংখ্যা, প্লেয়ার ও ট্রানজেকশন ডেমো ডেটা — আসল Agsoft merchant ডেটা নয়।</div></div>` : ''}
      <form id="adminLoginForm" class="col">
        <div class="field"><label>Admin Password</label><input class="input" type="password" name="password" placeholder="••••••••" autocomplete="current-password" required autofocus /></div>
        <button class="btn btn-violet btn-lg btn-block" type="submit" id="adminLoginBtn">প্রবেশ করুন / Sign in</button>
      </form>
      <div class="alert mt-2 small"><span>🛰️</span><div>Agsoft API node: <b>${esc(meta.nodeLabel || '—')}</b> · ${meta.live?.authVerified ? 'Live auth verified' : 'Live auth not verified — demo mode'}<br/><a href="/" style="color:var(--violet-2);font-weight:600">← Player lobby</a></div></div>
    </div>
  </div>`;
  $('#adminLoginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#adminLoginBtn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> যাচাই হচ্ছে…';
    try {
      const r = await api('/admin/login', { method: 'POST', body: { password: new FormData(e.target).get('password') || '' } });
      state.token = r.token; localStorage.setItem('ag_admin_token', r.token);
      state.adminRole = r.adminRole || 'super'; localStorage.setItem('ag_admin_role', state.adminRole);
      state.passwordIsDefault = Boolean(r.passwordIsDefault);
      toast('অ্যাডমিন লগইন সফল', 'success');
      navigate('#/dashboard');
    } catch (err) {
      toast(err.message || 'Login failed', 'error');
      btn.disabled = false; btn.textContent = 'প্রবেশ করুন / Sign in';
    }
  });
}

/* ------------------------------ dashboard ------------------------------ */
async function refreshPending() {
  try {
    const r = await api('/admin/approvals');
    pendingCount = r.data.totals.withdrawalCount + r.data.totals.depositCount;
    state.pending = { deposits: r.data.totals.depositCount, withdrawals: r.data.totals.withdrawalCount };
  } catch { /* ignore */ }
}

async function renderDashboard() {
  const days = state.dashboardDays;
  let d;
  try { d = (await api(`/admin/dashboard?days=${days}`)).data; }
  catch (e) { if (e.status === 401 || e.status === 403) return forceLogout(); throw e; }
  pendingCount = d.totals.pendingWithdrawalsCount + d.totals.pendingDepositsCount;
  const t = d.totals;
  const catTotal = d.categoryShare.reduce((a, c) => a + c.bets, 0);
  const donutItems = d.categoryShare.map((c) => ({ label: c.category, value: c.bets, color: CAT_COLORS[c.category] || '#7c5cff' }));

  const content = `
    ${state.passwordIsDefault || d.demoMode ? `<div class="alert ${state.passwordIsDefault ? 'alert-warn' : 'alert-demo'} mb-2"><span>${state.passwordIsDefault ? '⚠️' : '🧪'}</span><div>
      ${state.passwordIsDefault ? '<strong>সতর্কতা:</strong> অ্যাডমিন পাসওয়ার্ড এখনো ডিফল্ট (<span class="mono">admin123</span>)। <span class="mono">.env</span>-এ <span class="mono">ADMIN_PASSWORD</span> বদলান।' : ''}
      ${state.passwordIsDefault && d.demoMode ? '<br/>' : ''}
      ${d.demoMode ? `<strong>Demo data:</strong> নিচের সব পরিসংখ্যান এই অ্যাপের ডেমো ডেটাসেট থেকে (${esc(fmtDate(d.generatedAt))} অনুযায়ী)। ফি রেট ${d.feeRate}% · wallet mode: ${esc(d.settings.walletMode)}।` : ''}
    </div></div>` : ''}
    <div class="row between wrap mb-2">
      <div class="seg" id="daysSeg">${[7, 14, 30].map((x) => `<button data-days="${x}" class="${days === x ? 'active' : ''}">শেষ ${x} দিন</button>`).join('')}</div>
      <div class="row wrap">
        <button class="btn btn-sm" id="refreshBtn">🔄 রিফ্রেশ</button>
        <a class="btn btn-sm btn-cyan" href="#/ggr">📈 GGR Analytics</a>
        <a class="btn btn-sm btn-violet" href="#/approvals">✅ অ্যাপ্রুভাল ${pendingCount ? `(${pendingCount})` : ''}</a>
      </div>
    </div>
    <div class="stat-grid mb-2">
      <div class="stat-card" style="--accent:#7c5cff"><span class="icon">👥</span><div class="label">মোট প্লেয়ার · Users</div><div class="value">${fmtNum(t.players)}</div><div class="foot">${fmtNum(t.activePlayers)} active · ${fmtNum(t.blockedPlayers)} blocked · +${fmtNum(t.newPlayers)} new</div></div>
      <div class="stat-card" style="--accent:#22c55e"><span class="icon">⬇️</span><div class="label">ডিপোজিট · Deposits</div><div class="value green">${fmtMoney(t.deposits)}</div><div class="foot">${fmtNum(t.rounds)} rounds in period · completed only</div></div>
      <div class="stat-card" style="--accent:#f43f5e"><span class="icon">⬆️</span><div class="label">উইথড্র · Withdrawals</div><div class="value red">${fmtMoney(t.withdrawals)}</div><div class="foot">${t.pendingWithdrawalsCount} pending (${fmtMoney(t.pendingWithdrawalsAmount)})</div></div>
      <div class="stat-card" style="--accent:#f5b942"><span class="icon">📈</span><div class="label">GGR (bet − win)</div><div class="value gold">${fmtMoney(t.ggr)}</div><div class="foot">Wagered ${fmtMoney(t.totalBet)} · won ${fmtMoney(t.totalWin)} · $${fmtNum(t.ggrUsd || 0)}</div></div>
      <div class="stat-card" style="--accent:#22d3ee"><span class="icon">🏦</span><div class="label">Agsoft ফি (${d.feeRate}%)</div><div class="value cyan">${fmtMoney(t.fee)}</div><div class="foot">Agsoft revenue share · ${d.feeRate}% of positive GGR · $${fmtNum(t.feeUsd || 0)}</div></div>
      <div class="stat-card" style="--accent:#a78bfa"><span class="icon">💼</span><div class="label">ওয়ালেট লায়াবিলিটি</div><div class="value">${fmtMoney(t.walletLiability)}</div><div class="foot">Sum of all player balances</div></div>
      <div class="stat-card" style="--accent:#fb923c"><span class="icon">⏳</span><div class="label">পেন্ডিং ডিপোজিট</div><div class="value">${fmtMoney(t.pendingDepositsAmount)}</div><div class="foot">${t.pendingDepositsCount} awaiting verification</div></div>
      <div class="stat-card" style="--accent:#4ade80"><span class="icon">🎯</span><div class="label">রাউন্ড · Rounds</div><div class="value">${fmtNum(t.rounds)}</div><div class="foot">Avg bet ${fmtMoney(t.avgBet ?? (t.rounds ? t.totalBet / t.rounds : 0), 0)}</div></div>
      <div class="stat-card" style="--accent:#a78bfa"><span class="icon">🧮</span><div class="label">নিট লাভ · Net profit</div><div class="value violet">${fmtMoney(t.netProfit ?? t.ngr ?? t.ggr)}</div><div class="foot">GGR − Agsoft ফি ${fmtMoney(t.fee || 0)} − বোনাস ${fmtMoney(t.bonus || 0)} · $${fmtNum(t.netProfitUsd || 0)}</div></div>
      <div class="stat-card" style="--accent:#4ade80"><span class="icon">💵</span><div class="label">Net Cash Flow</div><div class="value ${(t.netCashFlow || 0) >= 0 ? 'green' : 'red'}">${fmtMoney(t.netCashFlow || 0)}</div><div class="foot">Deposits − withdrawals</div></div>
      <div class="stat-card" style="--accent:#fb923c"><span class="icon">🎯</span><div class="label">Player Win Rate</div><div class="value">${t.playerWinRate ?? 0}%</div><div class="foot">Active players ${fmtNum(t.activePlayers || 0)} · avg bet ${fmtMoney(t.avgBet || 0, 0)}</div></div>
    </div>
    <div class="chart-grid mb-2">
      <div class="chart-card">
        <div class="chart-head"><div><h3>ডিপোজিট বনাম উইথড্র</h3><div class="sub">Daily completed deposits & withdrawals · last ${days} days</div></div>
          <div class="chart-legend"><span><i style="background:#22c55e"></i>Deposits</span><span><i style="background:#f43f5e"></i>Withdrawals</span></div></div>
        ${barChart(d.series, [{ key: 'deposits', color: '#22c55e', label: 'Deposit' }, { key: 'withdrawals', color: '#f43f5e', label: 'Withdrawal' }])}
      </div>
      <div class="chart-card">
        <div class="chart-head"><div><h3>ক্যাটাগরি শেয়ার</h3><div class="sub">Bet volume by category</div></div></div>
        <div class="donut-wrap">${donutChart(donutItems, catTotal)}
          <div class="donut-legend">${d.categoryShare.map((c) => `<div class="dl"><i style="background:${CAT_COLORS[c.category] || '#7c5cff'}"></i><span>${esc(c.category)}</span><b>${((c.bets / (catTotal || 1)) * 100).toFixed(1)}%</b></div>`).join('')}</div>
        </div>
      </div>
    </div>
    <div class="chart-grid mb-2">
      <div class="chart-card">
        <div class="chart-head"><div><h3>GGR ও ফি ট্রেন্ড</h3><div class="sub">Daily gross gaming revenue (bet − win)</div></div>
          <div class="chart-legend"><span><i style="background:#f5b942"></i>GGR</span></div></div>
        ${areaChart(d.series, 'ggr', '#f5b942', 'GGR')}
      </div>
      <div class="chart-card">
        <div class="chart-head"><div><h3>টপ গেম</h3><div class="sub">By wagered amount</div></div></div>
        <div class="col gap-sm">
          ${d.topGames.length ? d.topGames.slice(0, 6).map((g, i) => `<div class="row between" style="gap:8px"><div class="row" style="gap:8px;min-width:0"><span class="badge">${i + 1}</span><div style="min-width:0"><div style="font-weight:700;font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(g.name)}</div><div class="muted small">${esc(g.provider)} · ${fmtNum(g.rounds)} rounds</div></div></div><div class="text-right nowrap"><div style="font-weight:800;font-size:13px">${fmtMoney(g.bets, 0)}</div><div class="small ${g.ggr >= 0 ? 'green' : 'red'}">GGR ${fmtMoney(g.ggr, 0)}</div></div></div>`).join('') : '<span class="muted small">কোনো ডেটা নেই</span>'}
        </div>
      </div>
    </div>
    <div class="card">
      <div class="panel-head"><h3>🧾 সর্বশেষ ট্রানজেকশন</h3><a class="btn btn-sm btn-ghost" href="#/transactions">সব দেখুন →</a></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>ID</th><th>প্লেয়ার</th><th>টাইপ</th><th>মেথড</th><th class="text-right">পরিমাণ</th><th>স্ট্যাটাস</th><th>সময়</th></tr></thead>
        <tbody>${d.recentTransactions.map(txnRowHtml).join('') || '<tr><td colspan="7" class="empty">কোনো ট্রানজেকশন নেই</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="alert mt-2 small"><span>🛰️</span><div><strong>Agsoft live status:</strong> node <span class="mono">${esc(d.provider?.node || d.settings.node)}</span> · ${d.provider ? (d.provider.reachable ? `reachable (HTTP ${esc(d.provider.httpStatus)}), code <span class="mono">${esc(d.provider.code || '—')}</span>, auth ${d.provider.authVerified ? 'verified' : 'not verified'}` : 'unreachable') : 'not probed yet'} · checked ${esc(fmtDate(d.provider?.checkedAt))}</div></div>`;
  $('#app').innerHTML = adminShell('dashboard', { bn: 'ড্যাশবোর্ড', en: 'Dashboard' }, content);
  bindShell();
  $$('#daysSeg button').forEach((b) => b.addEventListener('click', () => { state.dashboardDays = Number(b.dataset.days); render(); }));
  $('#refreshBtn').addEventListener('click', () => render());
}

function txnRowHtml(t) {
  return `<tr>
    <td class="mono small nowrap">${esc(t.id)}<div class="muted" style="font-size:10.5px">${esc(t.ref || '')}</div></td>
    <td><div style="font-weight:700">${esc(t.playerName || '—')}</div><div class="muted small">@${esc(t.playerUsername || '')}</div></td>
    <td class="nowrap">${esc(TXN_LABEL[t.type] || t.type)}</td>
    <td class="nowrap">${esc(t.method || '—')}</td>
    <td class="text-right nowrap" style="font-weight:700">${fmtMoney(t.amount)}</td>
    <td><span class="badge ${STATUS_BADGE[t.status] || ''}">${esc(t.status).toUpperCase()}</span></td>
    <td class="muted nowrap small">${esc(fmtDate(t.createdAt))}</td>
  </tr>`;
}

/* ------------------------------ players ------------------------------ */
async function renderPlayers() {
  const q = new URLSearchParams({ search: state.players.search, status: state.players.status, page: String(state.players.page), limit: '12' });
  const d = (await api('/admin/players?' + q.toString())).data;
  const content = `
    <div class="toolbar">
      <div class="search-box"><span class="icon">🔍</span><input class="input" id="playerSearch" placeholder="নাম, ইউজারনেম, ফোন বা আইডি দিয়ে খুঁজুন…" value="${esc(state.players.search)}" /></div>
      <div class="seg" id="playerStatusSeg">
        ${[['all', 'সব'], ['active', 'Active'], ['blocked', 'Blocked']].map(([v, l]) => `<button data-status="${v}" class="${state.players.status === v ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <span class="muted small">মোট ${fmtNum(d.total)} জন</span>
      <a class="btn btn-sm btn-cyan" href="/api/admin/players/export.csv" target="_blank" rel="noopener">⬇️ Players CSV</a>
    </div>
    <div class="card">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>প্লেয়ার</th><th>টিয়ার</th><th class="text-right">ব্যালেন্স</th><th class="text-right">ডিপোজিট</th><th class="text-right">উইথড্র</th><th class="text-right">মোট বেট</th><th>স্ট্যাটাস</th><th class="text-right">অ্যাকশন</th></tr></thead>
        <tbody>${d.players.map((p) => `<tr>
          <td><div class="row" style="gap:9px"><span class="avatar" style="width:32px;height:32px;border-radius:10px;font-size:11px;background:${avatarBg(p.avatarHue)}">${esc(initials(p.name))}</span><div><div style="font-weight:700">${esc(p.name)}</div><div class="muted small">@${esc(p.username)} · ${esc(p.id)}</div>${(p.tags || []).length ? `<div class="row wrap gap-sm" style="margin-top:3px">${p.tags.map((t) => `<span class="badge badge-cyan" style="font-size:9.5px;padding:1px 6px">${esc(t)}</span>`).join('')}</div>` : ''}</div></div></td>
          <td><span class="badge badge-gold">${esc(p.tier)}</span></td>
          <td class="text-right nowrap" style="font-weight:700">${fmtMoney(p.balance)}</td>
          <td class="text-right nowrap green">${fmtMoney(p.deposits, 0)}</td>
          <td class="text-right nowrap red">${fmtMoney(p.withdrawals, 0)}</td>
          <td class="text-right nowrap">${fmtMoney(p.totalBet, 0)}</td>
          <td><span class="badge ${p.status === 'active' ? 'badge-green' : 'badge-red'}">${p.status === 'active' ? '● ACTIVE' : '🚫 BLOCKED'}</span></td>
          <td class="text-right nowrap">
            <button class="btn btn-sm" data-view="${p.id}">বিস্তারিত</button>
            <button class="btn btn-sm ${p.status === 'active' ? 'btn-danger' : 'btn-success'}" data-block="${p.id}" data-to="${p.status === 'active' ? 'block' : 'unblock'}">${p.status === 'active' ? 'Block' : 'Unblock'}</button>
          </td></tr>`).join('') || '<tr><td colspan="8" class="empty">কোনো প্লেয়ার পাওয়া যায়নি</td></tr>'}</tbody>
      </table></div>
      <div class="pagination"><span>পেজ ${d.page} / ${d.pages}</span><div class="row"><button class="btn btn-sm" id="prevPage" ${d.page <= 1 ? 'disabled' : ''}>← আগের</button><button class="btn btn-sm" id="nextPage" ${d.page >= d.pages ? 'disabled' : ''}>পরের →</button></div></div>
    </div>`;
  $('#app').innerHTML = adminShell('players', { bn: 'প্লেয়ার ম্যানেজমেন্ট', en: 'Players' }, content);
  bindShell();

  let timer;
  $('#playerSearch').addEventListener('input', (e) => {
    clearTimeout(timer);
    timer = setTimeout(() => { state.players.search = e.target.value.trim(); state.players.page = 1; render().then(() => { const i = $('#playerSearch'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 300);
  });
  $$('#playerStatusSeg button').forEach((b) => b.addEventListener('click', () => { state.players.status = b.dataset.status; state.players.page = 1; render(); }));
  $('#prevPage')?.addEventListener('click', () => { state.players.page = Math.max(1, state.players.page - 1); render(); });
  $('#nextPage')?.addEventListener('click', () => { state.players.page += 1; render(); });

  $$('[data-block]').forEach((btn) => btn.addEventListener('click', () => {
    const toBlock = btn.dataset.to === 'block';
    modal({
      title: toBlock ? 'প্লেয়ার ব্লক করবেন?' : 'প্লেয়ার আনব্লক করবেন?',
      html: `<p class="muted" style="margin:0">${toBlock ? 'ব্লক করলে এই প্লেয়ার আর লগইন বা খেলতে পারবে না (সেশন থাকলেও API রিকোয়েস্ট 403 হবে)।' : 'আনব্লক করলে প্লেয়ার আবার স্বাভাবিকভাবে লগইন ও খেলতে পারবে।'}</p>`,
      actions: [
        { label: 'বাতিল', cls: 'btn-ghost' },
        { label: toBlock ? 'Block করুন' : 'Unblock করুন', cls: toBlock ? 'btn-danger' : 'btn-success', onClick: async () => {
          try { await api(`/admin/players/${btn.dataset.block}/block`, { method: 'POST', body: { blocked: toBlock } }); toast(toBlock ? 'প্লেয়ার ব্লক করা হয়েছে' : 'প্লেয়ার আনব্লক করা হয়েছে', 'success'); await render(); }
          catch (e) { toast(e.message, 'error'); }
        } },
      ],
    });
  }));

  $$('[data-view]').forEach((btn) => btn.addEventListener('click', () => openPlayerDetail(btn.dataset.view)));
}

async function openPlayerDetail(id) {
  try {
    const p = (await api('/admin/players/' + encodeURIComponent(id))).data;
    const pl = p.player;
    const lim = pl.limits || {};
    const html = `
      <div class="row wrap mb-2">
        <span class="badge badge-gold">${esc(pl.tier)}</span>
        <span class="badge ${pl.status === 'active' ? 'badge-green' : 'badge-red'}">${esc(pl.status)}</span>
        <span class="badge badge-cyan">KYC ${esc(pl.kyc)}</span>
        <span class="badge">${esc(pl.id)}</span>
        <span class="badge badge-violet">${fmtMoney(pl.balance)}</span>
      </div>
      <div class="report-cards" style="grid-template-columns:repeat(3,1fr)">
        <div class="report-card"><div class="r-label">ব্যালেন্স</div><div class="r-val">${fmtMoney(pl.balance)}</div></div>
        <div class="report-card"><div class="r-label">মোট বেট</div><div class="r-val">${fmtMoney(p.stats.totalBet, 0)}</div></div>
        <div class="report-card"><div class="r-label">মোট উইন</div><div class="r-val">${fmtMoney(p.stats.totalWin, 0)}</div></div>
      </div>
      <div class="kv-list mb-2">
        <div class="kv"><span>ইমেইল / ফোন</span><b>${esc(pl.email)} · ${esc(pl.phone)}</b></div>
        <div class="kv"><span>যোগদান / সর্বশেষ সক্রিয়</span><b>${esc(fmtDate(pl.joinedAt))} · ${esc(fmtDate(pl.lastActiveAt))}</b></div>
        <div class="kv"><span>ডিপোজিট / উইথড্র / পেন্ডিং</span><b>${fmtMoney(p.stats.deposits)} / ${fmtMoney(p.stats.withdrawals)} / ${fmtMoney(p.stats.pendingWithdrawals)}</b></div>
        <div class="kv"><span>রাউন্ড / GGR</span><b>${fmtNum(p.stats.rounds)} · ${fmtMoney(p.stats.ggr)}</b></div>
      </div>
      <div class="approval-grid">
        <div class="card tight">
          <div class="panel-head"><h3 style="font-size:13.5px">🎚️ Per-player limits</h3></div>
          <form id="playerLimitsForm" class="col gap-sm">
            <div class="row wrap" style="gap:8px">
              <div class="field grow"><label>Min Deposit</label><input class="input" type="number" name="minDeposit" min="0" value="${esc(lim.minDeposit ?? 100)}" /></div>
              <div class="field grow"><label>Max Deposit</label><input class="input" type="number" name="maxDeposit" min="0" value="${esc(lim.maxDeposit ?? 500000)}" /></div>
            </div>
            <div class="row wrap" style="gap:8px">
              <div class="field grow"><label>Min Withdraw</label><input class="input" type="number" name="minWithdraw" min="0" value="${esc(lim.minWithdraw ?? 200)}" /></div>
              <div class="field grow"><label>Max Withdraw</label><input class="input" type="number" name="maxWithdraw" min="0" value="${esc(lim.maxWithdraw ?? 50000)}" /></div>
            </div>
            <div class="field"><label>Daily Withdraw Limit</label><input class="input" type="number" name="dailyWithdrawLimit" min="0" value="${esc(lim.dailyWithdrawLimit ?? 100000)}" /></div>
            <button class="btn btn-sm btn-violet" type="submit">💾 Save limits</button>
          </form>
        </div>
        <div class="card tight">
          <div class="panel-head"><h3 style="font-size:13.5px">💰 Manual balance adjustment</h3></div>
          <form id="playerAdjustForm" class="col gap-sm">
            <div class="field"><label>Amount (+ credit / − debit)</label><input class="input" type="number" name="amount" step="1" placeholder="e.g. 500 or -200" required /></div>
            <div class="field"><label>Reason (required, audit logged)</label><input class="input" name="reason" placeholder="e.g. Goodwill bonus / correction" required /></div>
            <button class="btn btn-sm btn-primary" type="submit">Apply adjustment</button>
          </form>
        </div>
      </div>
      <div class="card tight mt-2">
        <div class="panel-head"><h3 style="font-size:13.5px">🏷️ KYC, tags & notes</h3></div>
        <form id="playerMetaForm" class="col gap-sm">
          <div class="row wrap" style="gap:8px">
            <div class="field grow"><label>KYC status</label><select class="select" name="kyc">${['pending', 'verified', 'rejected'].map((k) => `<option value="${k}" ${pl.kyc === k ? 'selected' : ''}>${k}</option>`).join('')}</select></div>
            <div class="field grow"><label>Tags (comma separated)</label><input class="input" name="tags" value="${esc((pl.tags || []).join(', '))}" placeholder="vip, high-roller" /></div>
          </div>
          <div class="field"><label>Add note</label><input class="input" name="note" placeholder="Internal admin note…" /></div>
          <button class="btn btn-sm btn-violet" type="submit">💾 Save KYC / tags / note</button>
        </form>
        <div class="col gap-sm mt-2">
          ${(pl.notes || []).length ? pl.notes.map((n) => `<div class="row between" style="gap:8px;padding:6px 0;border-bottom:1px solid var(--line)"><div><div class="small">${esc(n.text)}</div><div class="muted" style="font-size:10.5px">${esc(fmtDate(n.at))} · ${esc(n.by)}</div></div><button class="btn btn-sm btn-ghost" data-del-note="${esc(n.id)}">✕</button></div>`).join('') : '<span class="muted small">কোনো নোট নেই</span>'}
        </div>
      </div>
      <div class="small muted mb-1 mt-2">সর্বশেষ ট্রানজেকশন (${p.transactions.length})</div>
      <div class="table-wrap" style="max-height:180px;overflow:auto"><table class="table" style="min-width:420px"><tbody>${p.transactions.slice(0, 8).map((t) => `<tr><td class="mono small"><button class="link-btn" data-txn-detail="${esc(t.id)}">${esc(t.id)}</button></td><td>${esc(TXN_LABEL[t.type] || t.type)}</td><td class="text-right">${fmtMoney(t.amount)}</td><td><span class="badge ${STATUS_BADGE[t.status] || ''}">${esc(t.status)}</span></td><td class="muted small nowrap">${esc(fmtDate(t.createdAt))}</td></tr>`).join('') || '<tr><td class="empty">কোনো ট্রানজেকশন নেই</td></tr>'}</tbody></table></div>`;
    const close = modal({ wide: true, title: `${pl.name} · @${pl.username}`, html, actions: [{ label: 'বন্ধ করুন', cls: 'btn-ghost' }] });
    const refresh = async () => { close(); await openPlayerDetail(id); if (state.section === 'players') render(); };
    $('#playerLimitsForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const limits = {};
      for (const k of ['minDeposit', 'maxDeposit', 'minWithdraw', 'maxWithdraw', 'dailyWithdrawLimit']) limits[k] = Number(fd.get(k));
      try { await api('/admin/players/' + id, { method: 'PATCH', body: { limits } }); toast('লিমিট সেভ হয়েছে', 'success'); await refresh(); }
      catch (err) { toast(err.message, 'error'); }
    });
    $('#playerAdjustForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      try { const r = (await api('/admin/players/' + id + '/adjust', { method: 'POST', body: { amount: Number(fd.get('amount')), reason: fd.get('reason') } })).data; toast(`ব্যালেন্স অ্যাডজাস্টেড · নতুন ব্যালেন্স ${fmtMoney(r.balance)}`, 'success'); await refresh(); }
      catch (err) { toast(err.message, 'error'); }
    });
    $('#playerMetaForm')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = { kyc: fd.get('kyc'), tags: String(fd.get('tags') || '').split(',').map((x) => x.trim()).filter(Boolean) };
      if (String(fd.get('note') || '').trim()) body.note = fd.get('note');
      try { await api('/admin/players/' + id, { method: 'PATCH', body }); toast('প্লেয়ার আপডেট হয়েছে', 'success'); await refresh(); }
      catch (err) { toast(err.message, 'error'); }
    });
    $$('[data-del-note]').forEach((b) => b.addEventListener('click', async () => {
      try { await api('/admin/players/' + id, { method: 'PATCH', body: { removeNoteId: b.dataset.delNote } }); await refresh(); }
      catch (err) { toast(err.message, 'error'); }
    }));
    $$('[data-txn-detail]').forEach((b) => b.addEventListener('click', () => openTxnDetail(b.dataset.txnDetail)));
  } catch (e) { toast(e.message, 'error'); }
}

/* ------------------------------ transactions ------------------------------ */
async function renderTransactions() {
  const q = new URLSearchParams({ type: state.txns.type, status: state.txns.status, search: state.txns.search, page: String(state.txns.page), limit: '15', from: state.txns.from, to: state.txns.to });
  const d = (await api('/admin/transactions?' + q.toString())).data;
  const content = `
    <div class="toolbar">
      <div class="search-box"><span class="icon">🔍</span><input class="input" id="txnSearch" placeholder="ID, রেফ, প্লেয়ার বা মেথড…" value="${esc(state.txns.search)}" /></div>
      <select class="select" id="txnType">${[['all', 'সব টাইপ'], ['deposit', 'ডিপোজিট'], ['withdrawal', 'উইথড্র'], ['bonus', 'বোনাস'], ['bet', 'বেট'], ['win', 'উইন'], ['refund', 'রিফান্ড']].map(([v, l]) => `<option value="${v}" ${state.txns.type === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select class="select" id="txnStatus">${[['all', 'সব স্ট্যাটাস'], ['pending', 'Pending'], ['completed', 'Completed'], ['rejected', 'Rejected']].map(([v, l]) => `<option value="${v}" ${state.txns.status === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <input class="input" type="date" id="txnFrom" value="${esc(state.txns.from)}" title="From date" />
      <input class="input" type="date" id="txnTo" value="${esc(state.txns.to)}" title="To date" />
      <button class="btn btn-sm btn-ghost" id="txnClear">রিসেট</button>
    </div>
    <div class="row wrap mb-2">
      <span class="badge badge-violet">ফলাফল: ${fmtNum(d.summary.count)} টি</span>
      <span class="badge badge-green">ডিপোজিট ${fmtMoney(d.summary.deposits)}</span>
      <span class="badge badge-red">উইথড্র ${fmtMoney(d.summary.withdrawals)}</span>
      <span class="badge badge-amber">পেন্ডিং ${fmtNum(d.summary.pending)} টি</span>
    </div>
    <div class="card">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>ID / REF</th><th>প্লেয়ার</th><th>টাইপ</th><th>মেথড / নোট</th><th class="text-right">পরিমাণ</th><th>স্ট্যাটাস</th><th>সময়</th><th class="text-right">অ্যাকশন</th></tr></thead>
        <tbody>${d.transactions.map((t) => `<tr>
          <td class="mono small nowrap">${esc(t.id)}<div class="muted" style="font-size:10.5px">${esc(t.ref || '')}</div></td>
          <td><div style="font-weight:700">${esc(t.playerName)}</div><div class="muted small">@${esc(t.playerUsername)}</div></td>
          <td class="nowrap">${esc(TXN_LABEL[t.type] || t.type)}</td>
          <td><div>${esc(t.method || '—')}</div><div class="muted small">${esc(t.note || '')}</div></td>
          <td class="text-right nowrap" style="font-weight:700">${fmtMoney(t.amount)}</td>
          <td><span class="badge ${STATUS_BADGE[t.status] || ''}">${esc(t.status).toUpperCase()}</span></td>
          <td class="muted nowrap small">${esc(fmtDate(t.createdAt))}</td>
          <td class="text-right nowrap">${t.status === 'pending' && ['deposit', 'withdrawal'].includes(t.type) ? `<button class="btn btn-sm btn-success" data-approve="${esc(t.id)}">Approve</button> <button class="btn btn-sm btn-danger" data-reject="${esc(t.id)}">Reject</button>` : '<span class="muted small">—</span>'}</td>
        </tr>`).join('') || '<tr><td colspan="8" class="empty">এই ফিল্টারে কোনো ট্রানজেকশন নেই</td></tr>'}</tbody>
      </table></div>
      <div class="pagination"><span>পেজ ${d.page} / ${d.pages} · মোট ${fmtNum(d.total)}</span><div class="row"><button class="btn btn-sm" id="prevPage" ${d.page <= 1 ? 'disabled' : ''}>← আগের</button><button class="btn btn-sm" id="nextPage" ${d.page >= d.pages ? 'disabled' : ''}>পরের →</button></div></div>
    </div>`;
  $('#app').innerHTML = adminShell('transactions', { bn: 'ট্রানজেকশন', en: 'Transactions' }, content);
  bindShell();

  let timer;
  $('#txnSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.txns.search = e.target.value.trim(); state.txns.page = 1; render(); }, 320); });
  $('#txnType').addEventListener('change', (e) => { state.txns.type = e.target.value; state.txns.page = 1; render(); });
  $('#txnStatus').addEventListener('change', (e) => { state.txns.status = e.target.value; state.txns.page = 1; render(); });
  $('#txnFrom').addEventListener('change', (e) => { state.txns.from = e.target.value; state.txns.page = 1; render(); });
  $('#txnTo').addEventListener('change', (e) => { state.txns.to = e.target.value; state.txns.page = 1; render(); });
  $('#txnClear').addEventListener('click', () => { state.txns = { type: 'all', status: 'all', search: '', page: 1, from: '', to: '' }; render(); });
  $('#prevPage')?.addEventListener('click', () => { state.txns.page = Math.max(1, state.txns.page - 1); render(); });
  $('#nextPage')?.addEventListener('click', () => { state.txns.page += 1; render(); });
  bindDecisionButtons();
}

function bindDecisionButtons() {
  $$('[data-approve]').forEach((btn) => btn.addEventListener('click', () => confirmDecision(btn.dataset.approve, true)));
  $$('[data-reject]').forEach((btn) => btn.addEventListener('click', () => confirmDecision(btn.dataset.reject, false)));
}

function confirmDecision(id, approve) {
  modal({
    title: approve ? '✅ অনুমোদন করবেন?' : '❌ রিজেক্ট করবেন?',
    html: `<p class="muted" style="margin:0 0 10px">ট্রানজেকশন <span class="mono">${esc(id)}</span> ${approve ? 'অনুমোদন করলে স্ট্যাটাস completed হবে এবং ডিপোজিট হলে প্লেয়ারের ব্যালেন্সে যোগ হবে (উইথড্রর ফান্ড আগেই হোল্ড করা আছে)।' : 'রিজেক্ট করলে উইথড্রর হোল্ড করা ফান্ড প্লেয়ারের ব্যালেন্সে ফেরত যাবে।'}</p>
    ${approve ? '' : `<div class="field"><label>রিজেক্টের কারণ (ঐচ্ছিক)</label><input class="input" id="rejectReason" placeholder="যেমন: ভুল তথ্য / KYC অসম্পূর্ণ" /></div>`}`,
    actions: [
      { label: 'বাতিল', cls: 'btn-ghost' },
      { label: approve ? 'Approve করুন' : 'Reject করুন', cls: approve ? 'btn-success' : 'btn-danger', onClick: async () => {
        const reason = approve ? '' : ($('#rejectReason')?.value || 'Rejected by admin');
        try {
          const r = (await api(`/admin/transactions/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: approve ? {} : { reason } })).data;
          toast(`${id} ${approve ? 'অনুমোদিত' : 'রিজেক্টেড'} · প্লেয়ার ব্যালেন্স ${fmtMoney(r.playerBalance)}`, 'success');
          await refreshPending();
          await render();
        } catch (e) { toast(e.message, 'error'); }
      } },
    ],
  });
}

/* ------------------------------ approvals ------------------------------ */
async function renderApprovals() {
  const d = (await api('/admin/approvals')).data;
  pendingCount = d.totals.withdrawalCount + d.totals.depositCount;
  const item = (t) => `<div class="queue-item">
    <span class="txn-icon txn-${esc(t.type)}">${t.type === 'withdrawal' ? '⬆️' : '⬇️'}</span>
    <div class="q-main">
      <b>${fmtMoney(t.amount)}</b> <span class="muted small">· ${esc(t.method || '')}</span>
      <div class="small">${esc(t.playerName)} <span class="muted">@${esc(t.playerUsername)} · ${esc(t.id)}</span></div>
      <div class="muted" style="font-size:11.5px">${esc(fmtDate(t.createdAt))} · ${esc(t.note || '')}</div>
    </div>
    <div class="q-actions">
      <button class="btn btn-sm btn-success" data-approve="${esc(t.id)}" ${t.type === 'withdrawal' && !isSuper() ? 'disabled title="Super admin only"' : ''}>✓ Approve</button>
      <button class="btn btn-sm btn-danger" data-reject="${esc(t.id)}">✕ Reject</button>
    </div>
  </div>`;
  const content = `
    <div class="row wrap mb-2">
      <span class="badge badge-red">উইথড্র পেন্ডিং: ${d.totals.withdrawalCount} টি · ${fmtMoney(d.totals.withdrawalAmount)}</span>
      <span class="badge badge-green">ডিপোজিট পেন্ডিং: ${d.totals.depositCount} টি · ${fmtMoney(d.totals.depositAmount)}</span>
    </div>
    <div class="approval-grid">
      <div class="card">
        <div class="panel-head"><h3>⬆️ উইথড্র অ্যাপ্রুভাল কিউ</h3><span class="badge badge-amber">${d.totals.withdrawalCount}</span></div>
        ${d.withdrawals.length ? d.withdrawals.map(item).join('') : '<div class="empty-state"><div class="big">🎉</div><b>কিউ খালি</b>কোনো পেন্ডিং উইথড্র নেই।</div>'}
      </div>
      <div class="card">
        <div class="panel-head"><h3>⬇️ ডিপোজিট ভেরিফিকেশন</h3><span class="badge badge-amber">${d.totals.depositCount}</span></div>
        ${d.deposits.length ? d.deposits.map(item).join('') : '<div class="empty-state"><div class="big">🎉</div><b>কিউ খালি</b>কোনো পেন্ডিং ডিপোজিট নেই।</div>'}
      </div>
    </div>
    <div class="alert mt-2 small"><span>ℹ️</span><div>Approve/Reject করলে পরিবর্তন সঙ্গে সঙ্গে <span class="mono">data/store.json</span>-এ সেভ হয় — সার্ভার রিস্টার্ট করলেও থাকে। ব্লক করা প্লেয়ারের পেন্ডিং উইথড্র রিজেক্ট করলে টাকা তার ব্যালেন্সে ফেরত যাবে।</div></div>`;
  $('#app').innerHTML = adminShell('approvals', { bn: 'অ্যাপ্রুভাল কিউ', en: 'Approvals' }, content);
  bindShell();
  bindDecisionButtons();
}

/* ------------------------------ games ------------------------------ */
async function renderGames() {
  const q = new URLSearchParams({ search: state.games.search, category: state.games.category, status: state.games.status, provider: state.games.provider, popular: state.games.popular });
  const d = (await api('/admin/games?' + q.toString())).data;
  const cats = d.categories || [];
  const sync = d.sync || null;
  const syncText = sync
    ? (sync.ok
      ? `শেষ sync: ${fmtDate(sync.at)} · ${fmtNum(sync.games)} games · ${fmtNum(sync.providers)} providers · node ${esc(sync.node || '—')}`
      : `শেষ sync ব্যর্থ: ${fmtDate(sync.at)} · ${esc(sync.code || sync.error || 'error')}${sync.msg ? ' — ' + esc(sync.msg) : ''} · আগের ডেটা অপরিবর্তিত`)
    : 'এখনো Agsoft sync হয়নি';
  const content = `
    <div class="toolbar">
      <div class="search-box"><span class="icon">🔍</span><input class="input" id="gameSearch" placeholder="গেম, প্রোভাইডার বা কোড…" value="${esc(state.games.search)}" /></div>
      <select class="select" id="gameCat">${cats.map((c) => `<option value="${c.id}" ${state.games.category === c.id ? 'selected' : ''}>${c.icon} ${esc(c.label)}</option>`).join('')}</select>
      <select class="select" id="gameProvider"><option value="all">সব প্রোভাইডার</option>${(d.providers || []).map((p) => `<option value="${esc(p)}" ${state.games.provider === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
      <div class="seg" id="gameStatusSeg">
        ${[['all', 'সব'], ['enabled', 'Enabled'], ['disabled', 'Disabled']].map(([v, l]) => `<button data-status="${v}" class="${state.games.status === v ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <div class="seg" id="gamePopularSeg">
        ${[['all', 'Popular: সব'], ['yes', '🔥 Popular'], ['no', 'Popular নয়']].map(([v, l]) => `<button data-popular="${v}" class="${state.games.popular === v ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <span class="muted small">${fmtNum(d.total)} টি গেম · মোট popular ${fmtNum(d.popularCount)} টি · তীর চিহ্ন দিয়ে লবির ক্রম বদলান</span>
    </div>
    <div class="card tight mb-2 game-bulk-bar">
      <div class="row wrap" style="gap:8px">
        <b class="small">Bulk action:</b>
        <select class="select" id="bulkProvider" style="width:auto;min-width:120px"><option value="all">Provider: সব</option>${(d.providers || []).map((p) => `<option value="${esc(p)}">${esc(p)}</option>`).join('')}</select>
        <select class="select" id="bulkCategory" style="width:auto;min-width:120px"><option value="all">Category: সব</option>${cats.filter((c) => c.id !== 'all').map((c) => `<option value="${esc(c.id)}">${c.icon} ${esc(c.label)}</option>`).join('')}</select>
        <button class="btn btn-sm btn-success" data-bulk-game="enable">Enable</button>
        <button class="btn btn-sm btn-danger" data-bulk-game="disable">Disable</button>
        <button class="btn btn-sm btn-primary" data-bulk-game="popular">🔥 Popular</button>
        <button class="btn btn-sm" data-bulk-game="unpopular">Popular নয়</button>
        <button class="btn btn-sm btn-violet" data-bulk-game="feature-jili">🎯 Feature JILI</button>
      </div>
    </div>
    <div class="card tight mb-2">
      <div class="row wrap between" style="gap:8px">
        <div class="row wrap" style="gap:8px">
          <button class="btn btn-sm btn-cyan" id="syncGamesBtn">🔄 Sync games from Agsoft</button>
          <span class="muted small" id="syncInfo">${syncText}</span>
        </div>
        <span class="muted small">${d.demoMode ? 'DEMO_MODE=true — live sync নিষ্ক্রিয়' : 'DEMO_MODE=false — Agsoft live catalog'}</span>
      </div>
    </div>
    <div class="alert alert-demo mb-2 small"><span>🔥</span><div><strong>Popular নিয়ন্ত্রণ:</strong> যে গেমে <b>Popular</b> সুইচ চালু থাকবে সেটি প্রোভাইডার পেজের (যেমন JILI) “Popular” সেকশনে সবার আগে দেখাবে এবং লবিতেও উপরে থাকবে। <b>Super Ace (g014)</b> ডিফল্টে enabled + popular + pinned first। <b>Disabled</b> গেম প্লেয়ারে দেখাবে না (যেমন Cai Shen Fishing)।</div></div>
    <div class="card">
      <div class="table-wrap"><table class="table">
        <thead><tr><th>ক্রম</th><th>গেম</th><th>প্রোভাইডার</th><th>ক্যাটাগরি</th><th class="text-right">RTP</th><th class="text-right">রাউন্ড</th><th class="text-right">বেট</th><th class="text-right">উইন</th><th class="text-right">GGR</th><th class="text-right">Players</th><th>Popular</th><th>লবিতে দেখাবে</th><th class="text-right">সাজান</th><th class="text-right">Edit</th></tr></thead>
        <tbody>${d.games.map((g, i) => `<tr>
          <td class="mono small muted">#${g.sort}</td>
          <td><div class="row" style="gap:10px"><span class="ag-cover" style="--g1:${esc(g.gradient?.[0] || '#7c5cff')};--g2:${esc(g.gradient?.[1] || '#1e1b4b')}"><span class="ag-cover-ico" aria-hidden="true">${esc(g.icon || '🎮')}</span>${g.image ? `<img src="${esc(g.image)}" alt="" loading="lazy" decoding="async" onerror="this.remove()" />` : ''}${g.badge ? `<em class="ag-cover-tag ${g.badge === 'NEW' ? 'new' : ''}">${esc(g.badge)}</em>` : ''}</span><div style="min-width:0"><div class="ag-name">${esc(g.name)} ${g.popular ? '<span class="ag-hot-dot" title="Popular">🔥</span>' : ''}</div><div class="muted small">${esc(g.code)} · ${esc(g.id)}${g.nameBn && g.nameBn !== g.name ? ' · ' + esc(g.nameBn) : ''}</div></div></div></td>
          <td class="nowrap">${esc(g.provider)}</td>
          <td class="nowrap">${esc(g.category)}</td>
          <td class="text-right nowrap">${g.rtp}%<div class="muted" style="font-size:10px">${fmtNum(g.minBet)}–${fmtNum(g.maxBet)}</div></td>
          <td class="text-right nowrap">${fmtNum(g.stats.rounds)}</td>
          <td class="text-right nowrap">${fmtMoney(g.stats.bets, 0)}</td>
          <td class="text-right nowrap">${fmtMoney(g.stats.wins, 0)}</td>
          <td class="text-right nowrap ${g.stats.ggr >= 0 ? 'green' : 'red'}">${fmtMoney(g.stats.ggr, 0)}</td>
          <td class="text-right nowrap">${fmtNum(g.stats.players || 0)}</td>
          <td><label class="switch"><input type="checkbox" data-popular-toggle="${esc(g.id)}" ${g.popular ? 'checked' : ''} /><span class="track"></span><span class="${g.popular ? 'gold' : 'muted'}">${g.popular ? '🔥 Popular' : '—'}</span></label>${g.provider === 'JILI' ? `<div class="small muted" style="margin-top:2px">JILI featured: ${g.popular ? '✅' : '—'}</div>` : ''}</td>
          <td><label class="switch"><input type="checkbox" data-toggle="${esc(g.id)}" ${g.enabled ? 'checked' : ''} /><span class="track"></span><span class="${g.enabled ? '' : 'muted'}">${g.enabled ? 'Enabled' : 'Disabled'}</span></label></td>
          <td class="text-right nowrap"><span class="sort-btns"><button data-move="${esc(g.id)}" data-dir="up" ${i === 0 ? 'disabled' : ''} title="উপরে">▲</button><button data-move="${esc(g.id)}" data-dir="top" ${i === 0 ? 'disabled' : ''} title="Move to top">⤒</button><button data-move="${esc(g.id)}" data-dir="down" ${i === d.games.length - 1 ? 'disabled' : ''} title="নিচে">▼</button></span></td>
          <td class="text-right nowrap"><button class="btn btn-sm" data-edit-game="${esc(g.id)}">✏️ Edit</button>${g.provider === 'JILI' ? `<button class="btn btn-sm ${g.popular ? 'btn-primary' : ''}" data-feature-jili="${esc(g.id)}" data-on="${g.popular ? '0' : '1'}" title="Feature on JILI page">🎯</button>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="14" class="empty">কোনো গেম পাওয়া যায়নি</td></tr>'}</tbody>
      </table></div>
    </div>
    <div class="alert mt-2 small"><span>ℹ️</span><div>Disable করা গেম প্লেয়ার লবিতে দেখা যায় না এবং লঞ্চ/স্পিন API 403 দেয়। Enable/Disable, Popular ও ক্রম পরিবর্তন <span class="mono">data/store.json</span>-এ সংরক্ষিত হয় — রিস্টার্ট করলেও থাকে।</div></div>`;
  $('#app').innerHTML = adminShell('games', { bn: 'গেম ম্যানেজমেন্ট', en: 'Games' }, content);
  bindShell();

  let timer;
  $('#gameSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => { state.games.search = e.target.value.trim(); render().then(() => { const i = $('#gameSearch'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } }); }, 300); });
  $('#gameCat').addEventListener('change', (e) => { state.games.category = e.target.value; render(); });
  $('#gameProvider').addEventListener('change', (e) => { state.games.provider = e.target.value; render(); });
  $$('#gameStatusSeg button').forEach((b) => b.addEventListener('click', () => { state.games.status = b.dataset.status; render(); }));
  $$('#gamePopularSeg button').forEach((b) => b.addEventListener('click', () => { state.games.popular = b.dataset.popular; render(); }));
  $$('[data-toggle]').forEach((cb) => cb.addEventListener('change', async () => {
    const id = cb.dataset.toggle;
    cb.disabled = true;
    try {
      const r = (await api('/admin/games/' + id, { method: 'PATCH', body: { enabled: cb.checked } })).data;
      toast(`${r.name} ${r.enabled ? 'লবিতে চালু হয়েছে' : 'লবি থেকে বন্ধ হয়েছে'}`, 'success');
      await render();
    } catch (e) { toast(e.message, 'error'); cb.checked = !cb.checked; cb.disabled = false; }
  }));
  $$('[data-popular-toggle]').forEach((cb) => cb.addEventListener('change', async () => {
    const id = cb.dataset.popularToggle;
    cb.disabled = true;
    try {
      const r = (await api('/admin/games/' + id, { method: 'PATCH', body: { popular: cb.checked } })).data;
      toast(`${r.name} ${r.popular ? 'Popular সেকশনে যোগ হয়েছে' : 'Popular থেকে বাদ গেছে'}`, 'success');
      await render();
    } catch (e) { toast(e.message, 'error'); cb.checked = !cb.checked; cb.disabled = false; }
  }));
  $$('[data-move]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await api(`/admin/games/${b.dataset.move}/move`, { method: 'POST', body: { direction: b.dataset.dir } }); await render(); }
    catch (e) { toast(e.message, 'error'); b.disabled = false; }
  }));
  $$('[data-edit-game]').forEach((b) => b.addEventListener('click', () => openGameEdit(b.dataset.editGame, d)));
  $$('[data-feature-jili]').forEach((b) => b.addEventListener('click', async () => {
    b.disabled = true;
    try { await api('/admin/games/' + b.dataset.featureJili, { method: 'PATCH', body: { featuredJili: b.dataset.on === '1' } }); toast('JILI featured আপডেট হয়েছে', 'success'); await render(); }
    catch (e) { toast(e.message, 'error'); b.disabled = false; }
  }));
  $$('[data-bulk-game]').forEach((b) => b.addEventListener('click', async () => {
    const provider = $('#bulkProvider')?.value || 'all';
    const category = $('#bulkCategory')?.value || 'all';
    if (provider === 'all' && category === 'all') return toast('Provider বা Category সিলেক্ট করুন', 'error');
    if (!confirm(`${provider !== 'all' ? 'Provider ' + provider : ''}${category !== 'all' ? ' Category ' + category : ''} এর সব গেমে "${b.dataset.bulkGame}" প্রয়োগ করবেন?`)) return;
    try {
      const r = (await api('/admin/games/bulk', { method: 'POST', body: { action: b.dataset.bulkGame, provider, category } })).data;
      toast(`${r.changed} টি গেম আপডেট হয়েছে`, 'success'); await render();
    } catch (e) { toast(e.message, 'error'); }
  }));
  const syncBtn = $('#syncGamesBtn');
  if (syncBtn) syncBtn.addEventListener('click', async () => {
    syncBtn.disabled = true;
    syncBtn.innerHTML = '<span class="spinner"></span> Syncing…';
    try {
      const r = (await api('/admin/provider/sync', { method: 'POST', body: {} })).data;
      if (r.ok) toast(`Agsoft sync সফল: ${fmtNum(r.games)} টি গেম, ${fmtNum(r.providers)} প্রোভাইডার`, 'success');
      else toast(`Sync ব্যর্থ: ${r.code || r.error || 'unknown'}${r.msg ? ' — ' + r.msg : ''}`, 'error');
      await render();
    } catch (err) {
      toast(err.message, 'error');
      syncBtn.disabled = false;
      syncBtn.textContent = '🔄 Sync games from Agsoft';
    }
  });
}

const GAME_THUMBS = ['/img/game-tiger.png', '/img/game-candy.png', '/img/game-olympus.png', '/img/game-fish.png', '/img/game-roulette.png', '/img/game-crash.png', '/img/game-plinko.png', '/img/game-dragon.png', '/img/game-cards.png', '/img/hero-banner.png', '/img/cat-slots.jpg', '/img/cat-fish.jpg', '/img/cat-live.jpg', '/img/cat-table.jpg', '/img/cat-crash.jpg', '/img/cat-arcade.jpg'];

async function openGameEdit(id, preloaded = null) {
  try {
    let g = (preloaded?.games || []).find((x) => x.id === id);
    if (!g) {
      const d = (await api('/admin/games?search=' + encodeURIComponent(id))).data;
      g = d.games.find((x) => x.id === id) || d.games[0];
    }
    if (!g) return toast('গেম পাওয়া যায়নি', 'error');
    const cats = (preloaded?.categories || [{ id: 'slots', label: 'Slots' }, { id: 'fish', label: 'Fish' }, { id: 'live', label: 'Live Casino' }, { id: 'table', label: 'Table' }, { id: 'crash', label: 'Crash' }, { id: 'arcade', label: 'Arcade' }]).filter((c) => c.id !== 'all');
    const provs = preloaded?.providers || ['JILI', 'PGSoft', 'Pragmatic', 'BG'];
    const html = `<form id="gameEditForm" class="col">
      <div class="row wrap">
        <div class="field grow"><label>Name</label><input class="input" name="name" value="${esc(g.name)}" required ${g.name === 'Super Ace' ? 'disabled' : ''} /></div>
        <div class="field grow"><label>Name (বাংলা)</label><input class="input" name="nameBn" value="${esc(g.nameBn || '')}" /></div>
      </div>
      <div class="row wrap">
        <div class="field grow"><label>Provider</label><select class="select" name="provider">${provs.map((p) => `<option value="${esc(p)}" ${g.provider === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></div>
        <div class="field grow"><label>Category</label><select class="select" name="category">${cats.map((c) => `<option value="${esc(c.id)}" ${g.category === c.id ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></div>
        <div class="field" style="max-width:110px"><label>Sort order</label><input class="input" type="number" name="sort" value="${esc(g.sort)}" /></div>
      </div>
      <div class="row wrap">
        <div class="field grow"><label>Min Bet (৳)</label><input class="input" type="number" name="minBet" min="0.5" value="${esc(g.minBet ?? 10)}" /></div>
        <div class="field grow"><label>Max Bet (৳)</label><input class="input" type="number" name="maxBet" min="1" value="${esc(g.maxBet ?? 5000)}" /></div>
        <div class="field grow"><label>RTP display (%)</label><input class="input" type="number" name="rtp" step="0.01" min="1" max="100" value="${esc(g.rtp)}" /></div>
        <div class="field" style="max-width:90px"><label>Badge</label><input class="input" name="badge" value="${esc(g.badge || '')}" placeholder="HOT" /></div>
        <div class="field" style="max-width:80px"><label>Icon</label><input class="input" name="icon" value="${esc(g.icon || '🎮')}" /></div>
      </div>
      <div class="field"><label>Thumbnail / artwork</label>
        <div class="thumb-picker">
          <label class="thumb-opt"><input type="radio" name="image" value="" ${!g.image ? 'checked' : ''} /><span class="thumb-none">Auto</span></label>
          ${GAME_THUMBS.map((src) => `<label class="thumb-opt"><input type="radio" name="image" value="${esc(src)}" ${g.image === src ? 'checked' : ''} /><img src="${esc(src)}" alt="" /></label>`).join('')}
        </div>
      </div>
      <div class="row wrap gap-lg">
        <label class="switch"><input type="checkbox" name="enabled" ${g.enabled ? 'checked' : ''} /><span class="track"></span><span>Enabled (লবিতে দেখাবে)</span></label>
        <label class="switch"><input type="checkbox" name="popular" ${g.popular ? 'checked' : ''} /><span class="track"></span><span>🔥 Popular</span></label>
        ${g.provider === 'JILI' ? `<span class="badge badge-gold">🎯 Featured on JILI page = Popular</span>` : ''}
      </div>
      <div class="muted small">Stats: ${fmtNum(g.stats?.rounds || 0)} rounds · bet ${fmtMoney(g.stats?.bets || 0, 0)} · win ${fmtMoney(g.stats?.wins || 0, 0)} · GGR ${fmtMoney(g.stats?.ggr || 0, 0)} · ${fmtNum(g.stats?.players || 0)} players</div>
      <div class="row wrap"><button class="btn btn-violet" type="submit">💾 Save game</button></div>
    </form>`;
    modal({ wide: true, title: `✏️ Edit ${g.icon || ''} ${g.name}`, html, actions: [{ label: 'বাতিল', cls: 'btn-ghost' }] });
    $('#gameEditForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const body = {
        nameBn: fd.get('nameBn'), provider: fd.get('provider'), category: fd.get('category'), sort: Number(fd.get('sort')),
        minBet: Number(fd.get('minBet')), maxBet: Number(fd.get('maxBet')), rtp: Number(fd.get('rtp')), badge: fd.get('badge'), icon: fd.get('icon'),
        image: fd.get('image') || '', enabled: fd.get('enabled') === 'on', popular: fd.get('popular') === 'on',
      };
      if (g.name !== 'Super Ace') body.name = fd.get('name');
      try {
        await api('/admin/games/' + g.id, { method: 'PATCH', body });
        toast('গেম আপডেট হয়েছে', 'success');
        $('#modal-root').innerHTML = '';
        await render();
      } catch (err) { toast(err.message, 'error'); }
    });
  } catch (e) { toast(e.message, 'error'); }
}

/* ------------------------------ reports ------------------------------ */
async function renderReports() {
  const q = new URLSearchParams();
  if (state.reports.from) q.set('from', state.reports.from);
  if (state.reports.to) q.set('to', state.reports.to);
  if (!state.reports.from && !state.reports.to) q.set('days', '14');
  const d = (await api('/admin/reports?' + q.toString())).data;
  const s = d.summary;
  const content = `
    <div class="toolbar">
      <div class="field" style="gap:4px"><label class="small muted">From</label><input class="input" type="date" id="repFrom" value="${esc(state.reports.from)}" /></div>
      <div class="field" style="gap:4px"><label class="small muted">To</label><input class="input" type="date" id="repTo" value="${esc(state.reports.to)}" /></div>
      <button class="btn btn-sm btn-violet" id="repApply" style="align-self:flex-end">রিপোর্ট দেখুন</button>
      <button class="btn btn-sm btn-ghost" id="repReset" style="align-self:flex-end">শেষ ১৪ দিন</button>
      <a class="btn btn-sm btn-primary" id="repCsv" style="align-self:flex-end" href="/api/admin/reports/export.csv?${q.toString()}" target="_blank" rel="noopener">⬇️ CSV এক্সপোর্ট</a>
    </div>
    <div class="report-cards">
      <div class="report-card"><div class="r-label">মোট বেট · Total wagered</div><div class="r-val">${fmtMoney(s.totalBet)}</div></div>
      <div class="report-card"><div class="r-label">মোট উইন · Total won</div><div class="r-val">${fmtMoney(s.totalWin)}</div></div>
      <div class="report-card"><div class="r-label">GGR (bet − win)</div><div class="r-val gold">${fmtMoney(s.ggr)}<div class="muted small">$${fmtNum(s.ggrUsd || 0)}</div></div></div>
      <div class="report-card"><div class="r-label">Agsoft ফি (${s.feeRate}%)</div><div class="r-val cyan">${fmtMoney(s.fee)}<div class="muted small">$${fmtNum(s.agsoftFeeUsd || 0)}</div></div></div>
      <div class="report-card"><div class="r-label">নিট লাভ (GGR − Agsoft ফি − বোনাস)</div><div class="r-val green">${fmtMoney(s.netProfit ?? (s.ggr - s.fee - s.bonus))}<div class="muted small">$${fmtNum(s.netProfitUsd || 0)}</div></div></div>
      <div class="report-card"><div class="r-label">ডিপোজিট / উইথড্র</div><div class="r-val">${fmtMoney(s.deposits, 0)} <span class="muted" style="font-size:14px">/</span> ${fmtMoney(s.withdrawals, 0)}</div></div>
      <div class="report-card"><div class="r-label">রাউন্ড / অ্যাকটিভ প্লেয়ার / RTP</div><div class="r-val">${fmtNum(s.rounds)} <span class="muted" style="font-size:14px">·</span> ${fmtNum(s.activePlayers)} <span class="muted" style="font-size:14px">·</span> ${s.rtp}%</div></div>
    </div>
    <div class="chart-card mb-2">
      <div class="chart-head"><div><h3>দৈনিক GGR</h3><div class="sub">${esc(fmtDay(d.range.from))} – ${esc(fmtDay(d.range.to))}</div></div><div class="chart-legend"><span><i style="background:#f5b942"></i>GGR</span></div></div>
      ${d.daily.length ? areaChart(d.daily, 'ggr', '#f5b942', 'GGR') : '<div class="empty-state">এই সময়ে কোনো বেট ডেটা নেই</div>'}
    </div>
    <div class="approval-grid">
      <div class="card">
        <div class="panel-head"><h3>🎮 গেম ভিত্তিক রিপোর্ট</h3><span class="muted small">${d.byGame.length} গেম</span></div>
        <div class="table-wrap" style="max-height:360px;overflow:auto"><table class="table" style="min-width:480px">
          <thead><tr><th>গেম</th><th class="text-right">রাউন্ড</th><th class="text-right">বেট</th><th class="text-right">GGR</th><th class="text-right">Agsoft ফি</th></tr></thead>
          <tbody>${d.byGame.map((g) => `<tr><td style="font-weight:700">${esc(g.key)}</td><td class="text-right">${fmtNum(g.rounds)}</td><td class="text-right">${fmtMoney(g.bets, 0)}</td><td class="text-right ${g.ggr >= 0 ? 'green' : 'red'}">${fmtMoney(g.ggr, 0)}</td><td class="text-right">${fmtMoney(g.fee, 0)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">কোনো ডেটা নেই</td></tr>'}</tbody>
        </table></div>
      </div>
      <div class="col gap-lg">
        <div class="card">
          <div class="panel-head"><h3>🏷️ প্রোভাইডার ভিত্তিক</h3></div>
          <div class="table-wrap"><table class="table" style="min-width:360px">
            <thead><tr><th>প্রোভাইডার</th><th class="text-right">রাউন্ড</th><th class="text-right">বেট</th><th class="text-right">GGR</th><th class="text-right">Agsoft ফি</th></tr></thead>
            <tbody>${d.byProvider.map((g) => `<tr><td style="font-weight:700">${esc(g.key)}</td><td class="text-right">${fmtNum(g.rounds)}</td><td class="text-right">${fmtMoney(g.bets, 0)}</td><td class="text-right ${g.ggr >= 0 ? 'green' : 'red'}">${fmtMoney(g.ggr, 0)}</td><td class="text-right">${fmtMoney(g.fee, 0)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">কোনো ডেটা নেই</td></tr>'}</tbody>
          </table></div>
        </div>
        <div class="card">
          <div class="panel-head"><h3>🗂️ ক্যাটাগরি ভিত্তিক</h3></div>
          <div class="col gap-sm">
            ${d.byCategory.map((c) => `<div class="row between"><div class="row" style="gap:8px"><i style="width:10px;height:10px;border-radius:3px;background:${CAT_COLORS[c.key] || '#7c5cff'};display:inline-block"></i><span style="font-weight:600">${esc(c.key)}</span><span class="muted small">${fmtNum(c.rounds)} rounds</span></div><div class="nowrap" style="font-weight:700">${fmtMoney(c.bets, 0)} <span class="muted" style="font-weight:500">· GGR ${fmtMoney(c.ggr, 0)}</span></div></div>`).join('') || '<span class="muted small">কোনো ডেটা নেই</span>'}
          </div>
        </div>
      </div>
    </div>
    <div class="alert mt-2 small"><span>ℹ️</span><div>Agsoft ফি = দিনভিত্তিক পজিটিভ GGR × ${s.feeRate}% (Agsoft revenue share)। নিট লাভ = GGR − Agsoft ফি − বোনাস। CSV এক্সপোর্টে নির্বাচিত সময়ের সব বেট থাকে।</div></div>`;
  $('#app').innerHTML = adminShell('reports', { bn: 'রিপোর্ট', en: 'Reports' }, content);
  bindShell();
  $('#repApply').addEventListener('click', () => { state.reports.from = $('#repFrom').value; state.reports.to = $('#repTo').value; render(); });
  $('#repReset').addEventListener('click', () => { state.reports = { from: '', to: '' }; render(); });
}

/* ------------------------------ Agsoft Control hub ------------------------------ */
function agsoftValueCell(v) {
  if (v === null || v === undefined || v === '') return '<span class="muted">—</span>';
  if (typeof v === 'object') return `<span class="mono small">${esc(JSON.stringify(v).slice(0, 120))}</span>`;
  const str = String(v);
  return esc(str.length > 80 ? str.slice(0, 80) + '…' : str);
}

function agsoftGenericTable(rows, { maxCols = 10, empty = 'কোনো ডেটা নেই' } = {}) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return `<tr><td class="empty">${esc(empty)}</td></tr>`;
  const keys = [];
  for (const r of list.slice(0, 10)) {
    if (!r || typeof r !== 'object') continue;
    for (const k of Object.keys(r)) if (!keys.includes(k) && keys.length < maxCols) keys.push(k);
  }
  if (!keys.length) {
    return list.slice(0, 50).map((r) => `<tr><td colspan="2" class="small">${agsoftValueCell(r)}</td></tr>`).join('');
  }
  const head = `<tr>${keys.map((k) => `<th>${esc(k)}</th>`).join('')}</tr>`;
  const body = list.map((r) => `<tr>${keys.map((k) => `<td class="small" style="word-break:break-word">${agsoftValueCell(r?.[k])}</td>`).join('')}</tr>`).join('');
  return `<thead>${head}</thead><tbody>${body}</tbody>`;
}

async function renderAgsoftControl() {
  const a = state.agsoft;
  const safe = (p) => p.then((r) => r.data).catch((e) => ({ __error: e }));
  const recQuery = new URLSearchParams({ pageNum: String(a.recordsPage), pageSize: '25' });
  const cashQuery = new URLSearchParams({ pageNum: String(a.cashPage), pageSize: '25' });
  const gamesQuery = new URLSearchParams({ search: a.search, provider: a.provider });
  const walletQuery = a.walletPlayerId ? '?playerId=' + encodeURIComponent(a.walletPlayerId) : '';

  const [ov, wallet, rec, cash, games, cbs] = await Promise.all([
    safe(api('/admin/agsoft/overview')),
    safe(api('/admin/agsoft/wallet' + walletQuery)),
    safe(api('/admin/agsoft/records?' + recQuery.toString())),
    safe(api('/admin/agsoft/cash-transactions?' + cashQuery.toString())),
    safe(api('/admin/agsoft/games?' + gamesQuery.toString())),
    safe(api('/admin/agsoft/callbacks?limit=25')),
  ]);
  if (ov.__error && (ov.__error.status === 401 || ov.__error.status === 403)) return forceLogout();

  const status = ov.status || {};
  const merchant = ov.merchant || {};
  const probe = status.provider || ov.lastProbe || null;
  const provider = probe;
  const probeBadge = provider?.authVerified ? ['badge-green', 'AUTH VERIFIED'] : provider?.reachable ? ['badge-amber', 'REACHABLE · AUTH UNVERIFIED'] : provider ? ['badge-red', 'UNREACHABLE'] : ['badge-amber', 'NOT PROBED'];
  const adminUrl = merchant.adminUrl || status.adminUrl || 'https://pre-admin.agsoftgames.com';

  const walletHtml = wallet.__error
    ? `<div class="alert alert-warn small" style="margin:0"><span>⚠️</span><div>Wallet API লোড ব্যর্থ: ${esc(wallet.__error.message || '')}</div></div>`
    : wallet.available
      ? `<div class="kv-row"><span>Target (${esc(wallet.targetKind)})</span><b class="mono">${esc(wallet.targetMasked || '—')}</b></div>
         ${wallet.data && typeof wallet.data === 'object' && !Array.isArray(wallet.data)
           ? Object.entries(wallet.data).map(([k, v]) => `<div class="kv-row"><span>${esc(k)}</span><b class="mono" style="font-size:14px">${esc(typeof v === 'object' ? JSON.stringify(v) : String(v ?? '—'))}</b></div>`).join('')
           : `<div class="kv-row"><span>Live Agsoft wallet balance</span><b class="mono" style="font-size:16px">${esc(wallet.data === null || wallet.data === undefined ? '—' : String(wallet.data))}</b></div>`}
         <div class="kv-row"><span>Node / checked</span><b>${esc(wallet.node || '—')} · ${esc(fmtDate(wallet.checkedAt))}</b></div>`
      : `<div class="alert alert-warn small" style="margin:0"><span>⚠️</span><div><strong>Agsoft live balance পাওয়া যায়নি</strong> — ${esc(wallet.message || wallet.msg || 'API不支持 / unsupported')}${wallet.code ? ` <span class="mono">(${esc(wallet.code)})</span>` : ''}. কোনো ব্যালেন্স অনুমান করা হয়নি।</div></div>
         <div class="kv-row"><span>Target (${esc(wallet.targetKind || 'merchant')})</span><b class="mono">${esc(wallet.targetMasked || '—')}</b></div>
         <div class="kv-row"><span>Checked</span><b>${esc(fmtDate(wallet.checkedAt))} · node ${esc(wallet.node || '—')}</b></div>`;

  const local = rec.local || null;
  const recSummary = rec.summary || null;
  const recError = rec.__error ? (rec.__error.message || 'লোড ব্যর্থ') : (!rec.available ? `${rec.msg || rec.error || 'unsupported'}${rec.code ? ' (' + rec.code + ')' : ''}` : '');
  const recTotal = rec.total ?? null;
  const recPages = recTotal ? Math.max(1, Math.ceil(recTotal / 25)) : null;

  const cashError = cash.__error ? (cash.__error.message || 'লোড ব্যর্থ') : (!cash.available ? `${cash.msg || cash.error || 'unsupported'}${cash.code ? ' (' + cash.code + ')' : ''}` : '');
  const cashTotal = cash.total ?? null;
  const cashPages = cashTotal ? Math.max(1, Math.ceil(cashTotal / 25)) : null;

  const gameList = games.__error ? [] : (games.games || []);
  const providers = games.__error ? [] : (games.providers || []);
  const limits = games.__error ? {} : (games.providerBetLimits || {});
  const cbsData = cbs.__error ? null : cbs;
  const cbUrls = cbsData?.urls || ov.callbackUrls || { baseUrl: '', urls: [] };

  const content = `
    <div class="row between wrap mb-2">
      <div class="row wrap">
        <a class="btn btn-sm btn-cyan" href="${esc(adminUrl)}" target="_blank" rel="noopener">🌐 Agsoft Admin ↗</a>
        <button class="btn btn-sm btn-violet" id="agProbeBtn">🔎 Probe / প্রোব করুন</button>
        <button class="btn btn-sm" id="agRefreshBtn">🔄 রিফ্রেশ</button>
      </div>
      <span class="muted small">সব Agsoft কল সার্ভার-সাইডে <span class="mono">provider/agsoft.js</span> দিয়ে সাইন হয় · কোনো secret কখনো ব্রাউজারে যায় না</span>
    </div>

    <div class="settings-grid mb-2">
      <div class="card">
        <div class="panel-head"><h3>🛰️ Live Connection Status</h3><span class="badge ${probeBadge[0]}">${probeBadge[1]}</span></div>
        <div class="kv-row"><span>Active node</span><b>${esc(status.node || '—')} · <span class="mono small">${esc(status.nodeUrl || '')}</span></b></div>
        <div class="kv-row"><span>Mode</span><b>${esc(status.mode || '—')}${status.demoMode ? ' (DEMO_MODE=true)' : ' (LIVE)'}</b></div>
        <div class="kv-row"><span>Credentials loaded</span><b>${status.credentialsPresent ? '✅ হ্যাঁ (server-side)' : '❌ নেই'}</b></div>
        <div class="kv-row"><span>Transport reachable</span><b>${provider ? (provider.reachable ? '✅ হ্যাঁ' : '❌ না') : '—'}</b></div>
        <div class="kv-row"><span>HTTP / business code</span><b>${esc(provider?.httpStatus ?? '—')} / <span class="mono">${esc(provider?.code ?? '—')}</span></b></div>
        <div class="kv-row"><span>Response message</span><b>${esc(provider?.msg || '—')}</b></div>
        <div class="kv-row"><span>Last probe</span><b>${esc(fmtDate(provider?.checkedAt))}</b></div>
        <div class="kv-row"><span>Last catalog sync</span><b>${status.lastSync ? (status.lastSync.ok ? `✅ ${esc(fmtDate(status.lastSync.at))} · ${fmtNum(status.lastSync.games)} games` : `❌ ${esc(fmtDate(status.lastSync.at))} · ${esc(status.lastSync.code || status.lastSync.error || 'error')}`) : '—'}</b></div>
        <div class="kv-row"><span>Catalog games</span><b>${fmtNum(ov.agsoftGamesTotal || 0)} Agsoft / ${fmtNum(ov.gamesTotal || 0)} total</b></div>
        ${ov.__error ? `<div class="alert alert-warn small mt-1"><span>⚠️</span><div>Overview লোড ব্যর্থ: ${esc(ov.__error.message || '')}</div></div>` : ''}
      </div>
      <div class="col gap-lg">
        <div class="card">
          <div class="panel-head"><h3>🏢 Merchant Profile</h3><span class="badge badge-violet">read-only (env / settings)</span></div>
          <div class="kv-row"><span>Merchant name</span><b>${esc(merchant.merchantName || '—')}</b></div>
          <div class="kv-row"><span>Merchant code (masked)</span><b class="mono">${esc(merchant.merchantCodeMasked || '—')}</b></div>
          <div class="kv-row"><span>Fee rate</span><b>${esc(merchant.feeRate ?? '—')}%</b></div>
          <div class="kv-row"><span>Wallet mode</span><b>${esc(merchant.walletMode || '—')}</b></div>
          <div class="kv-row"><span>Currency</span><b>${esc(merchant.currency || '—')}</b></div>
          <div class="kv-row"><span>Content processing type</span><b class="mono">${esc(merchant.contentProcessingType || '—')}</b></div>
        </div>
        ${(() => {
          const sw = ov.settlementWallet || {};
          const balUsd = (Number(sw.balanceBdt) || 0) / (Number(sw.usdRate) || 125.4564);
          const minUsd = Number(sw.minBalanceUsd) || 0;
          const ok = balUsd >= minUsd;
          return `<div class="card">
          <div class="panel-head"><h3>💵 Agsoft USD Settlement Wallet</h3><span class="badge ${ok ? 'badge-green' : 'badge-red'}">${ok ? 'OK' : 'LOW BALANCE'}</span></div>
          <div class="kv-row"><span>Wallet</span><b>Merchant Game Wallet · ID <span class="mono">${esc(sw.walletId || '—')}</span></b></div>
          <div class="kv-row"><span>Wallet balance</span><b>${fmtMoney(sw.balanceBdt || 0)} · <span class="text-cyan">$${fmtNum(balUsd)}</span></b></div>
          <div class="kv-row"><span>Minimum to keep</span><b>$${fmtNum(minUsd)} <span class="muted small">(${fmtMoney(minUsd * (Number(sw.usdRate) || 125.4564))})</span></b></div>
          <div class="kv-row"><span>USD rate</span><b>1 USD = ৳${esc(sw.usdRate || 125.4564)}</b></div>
          <div class="kv-row"><span>Shortfall</span><b class="${ok ? 'green' : 'red'}">${ok ? '—' : '$' + fmtNum(minUsd - balUsd)}</b></div>
          <p class="muted small" style="margin:8px 0 0">${esc(sw.note || '')} Settings থেকে wallet ID, ব্যালেন্স ও minimum USD আপডেট করা যায়।</p>
        </div>`;
        })()}
        <div class="card">
          <div class="panel-head"><h3>💰 Live Agsoft Wallet Balance</h3><span class="badge ${wallet?.available ? 'badge-green' : 'badge-amber'}">${wallet?.available ? 'LIVE' : 'UNAVAILABLE'}</span></div>
          <div class="row wrap mb-1" style="gap:8px">
            <input class="input grow" id="agWalletPlayerId" placeholder="Player ID (খালি = merchant code)" value="${esc(a.walletPlayerId)}" />
            <button class="btn btn-sm btn-cyan" id="agWalletBtn">ব্যালেন্স দেখুন</button>
          </div>
          ${walletHtml}
        </div>
      </div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>📈 GGR / Game Records</h3><span class="muted small">Agsoft listRecords + local dashboard</span></div>
      ${local ? `<div class="stat-grid mb-2" style="padding:12px">
        <div class="stat-card" style="--accent:#f5b942"><span class="icon">📈</span><div class="label">Local GGR (${esc(local.days)} দিন)</div><div class="value gold">${fmtMoney(local.ggr)}</div><div class="foot">Bet ${fmtMoney(local.totalBet)} · Win ${fmtMoney(local.totalWin)}</div></div>
        <div class="stat-card" style="--accent:#a78bfa"><span class="icon">🧮</span><div class="label">Local Net Profit</div><div class="value violet">${fmtMoney(local.ngr)}</div><div class="foot">Agsoft ফি ${fmtMoney(local.fee)} · ${esc(local.feeRate)}%</div></div>
        <div class="stat-card" style="--accent:#22d3ee"><span class="icon">🎯</span><div class="label">Local Rounds</div><div class="value cyan">${fmtNum(local.rounds)}</div><div class="foot">${fmtNum((local.providers || []).length)} providers</div></div>
        <div class="stat-card" style="--accent:#22c55e"><span class="icon">📄</span><div class="label">Agsoft Records (এই পেজ)</div><div class="value">${recSummary ? fmtNum(recSummary.rows) : '—'}</div><div class="foot">${recSummary?.hasAmounts ? `Bet ${fmtMoney(recSummary.totalBet)} · Win ${fmtMoney(recSummary.totalWin)} · GGR ${fmtMoney(recSummary.ggr)}` : 'Amount fields পাওয়া যায়নি'}</div></div>
      </div>` : ''}
      ${recError ? `<div class="alert alert-warn small" style="margin:12px"><span>⚠️</span><div><strong>Agsoft game records পাওয়া যায়নি:</strong> ${esc(recError)} — নিচে শুধু লোকাল ডেটা দেখানো হচ্ছে, কোনো রেকর্ড বানানো হয়নি।</div></div>` : ''}
      <div class="table-wrap"><table class="table" style="min-width:720px">${recError ? '<tbody><tr><td class="empty">Agsoft records unavailable</td></tr></tbody>' : agsoftGenericTable(rec.records, { empty: 'কোনো Agsoft game record নেই' })}</table></div>
      <div class="row between wrap mt-1" style="padding:0 12px 12px">
        <span class="muted small">Page ${fmtNum(rec.pageNum || a.recordsPage)}${recPages ? ` / ${fmtNum(recPages)}` : ''}${recTotal !== null ? ` · মোট ${fmtNum(recTotal)}` : ''}</span>
        <div class="row" style="gap:8px">
          <button class="btn btn-sm" id="agRecPrev" ${a.recordsPage <= 1 ? 'disabled' : ''}>← Prev</button>
          <button class="btn btn-sm" id="agRecNext" ${recPages ? a.recordsPage >= recPages : (!rec.available || (rec.records || []).length < 25) ? 'disabled' : ''}>Next →</button>
        </div>
      </div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>💳 Agsoft Cash Transactions</h3><span class="badge ${cash?.available ? 'badge-green' : 'badge-amber'}">${cash?.available ? 'LIVE' : 'UNAVAILABLE'}</span></div>
      ${cash.summary ? `<div class="muted small" style="padding:0 12px 8px">এই পেজে: ${fmtNum(cash.summary.rows)} rows · deposit ${fmtNum(cash.summary.depositCount)} (${fmtMoney(cash.summary.totalDeposit)}) · withdraw ${fmtNum(cash.summary.withdrawCount)} (${fmtMoney(cash.summary.totalWithdraw)})</div>` : ''}
      ${cashError ? `<div class="alert alert-warn small" style="margin:12px"><span>⚠️</span><div><strong>Agsoft cash transactions পাওয়া যায়নি:</strong> ${esc(cashError)}</div></div>` : ''}
      <div class="table-wrap"><table class="table" style="min-width:720px">${cashError ? '<tbody><tr><td class="empty">Agsoft cash transactions unavailable</td></tr></tbody>' : agsoftGenericTable(cash.transactions, { empty: 'কোনো cash transaction নেই' })}</table></div>
      <div class="row between wrap mt-1" style="padding:0 12px 12px">
        <span class="muted small">Page ${fmtNum(cash.pageNum || a.cashPage)}${cashPages ? ` / ${fmtNum(cashPages)}` : ''}${cashTotal !== null ? ` · মোট ${fmtNum(cashTotal)}` : ''}</span>
        <div class="row" style="gap:8px">
          <button class="btn btn-sm" id="agCashPrev" ${a.cashPage <= 1 ? 'disabled' : ''}>← Prev</button>
          <button class="btn btn-sm" id="agCashNext" ${cashPages ? a.cashPage >= cashPages : (!cash.available || (cash.transactions || []).length < 25) ? 'disabled' : ''}>Next →</button>
        </div>
      </div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>🎮 Game Control — Agsoft Games</h3><span class="badge badge-violet">${fmtNum(games.agsoftTotal ?? gameList.length)} Agsoft games</span></div>
      <div class="toolbar" style="padding:0 12px">
        <div class="search-box"><span class="icon">🔍</span><input class="input" id="agGameSearch" placeholder="গেম / কোড / প্রোভাইডার খুঁজুন…" value="${esc(a.search)}" /></div>
        <select class="select" id="agGameProvider"><option value="all">সব প্রোভাইডার</option>${providers.map((p) => `<option value="${esc(p)}" ${a.provider === p ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select>
        <span class="muted small">${fmtNum(gameList.length)} টি গেম দেখানো হচ্ছে · Enable/Disable ও min/max bet সরাসরি প্লেয়ার লবিতে প্রযোজ্য</span>
      </div>
      <div class="card tight" style="margin:0 12px 12px;background:rgba(124,92,255,.06)">
        <div class="row wrap" style="padding:10px;gap:8px;align-items:flex-end">
          <b class="small" style="align-self:center">Provider-wide bet limits:</b>
          <div class="field" style="min-width:150px"><label>Provider</label><select class="select" id="agLimitProvider"><option value="">— select —</option>${providers.map((p) => `<option value="${esc(p)}">${esc(p)}${limits[p] ? ` (${fmtNum(limits[p].minBet)}–${fmtNum(limits[p].maxBet)})` : ''}</option>`).join('')}</select></div>
          <div class="field" style="max-width:120px"><label>Min bet (৳)</label><input class="input" type="number" min="1" id="agLimitMin" placeholder="10" /></div>
          <div class="field" style="max-width:120px"><label>Max bet (৳)</label><input class="input" type="number" min="1" id="agLimitMax" placeholder="5000" /></div>
          <button class="btn btn-sm btn-violet" id="agLimitApply">Apply to provider games</button>
        </div>
      </div>
      ${games.__error ? `<div class="alert alert-warn small" style="margin:0 12px 12px"><span>⚠️</span><div>Games লোড ব্যর্থ: ${esc(games.__error.message || '')}</div></div>` : ''}
      <div class="table-wrap"><table class="table" style="min-width:860px">
        <thead><tr><th>গেম</th><th>Provider</th><th>ক্যাটাগরি</th><th class="text-right">Min bet (৳)</th><th class="text-right">Max bet (৳)</th><th>লবিতে দেখাবে</th><th class="text-right">সেভ</th></tr></thead>
        <tbody>${gameList.map((g) => `<tr>
          <td><div style="font-weight:700">${esc(g.name)}</div><div class="muted small mono">${esc(g.code)} · ${esc(g.id)}</div></td>
          <td class="nowrap">${esc(g.provider)}</td>
          <td class="nowrap">${esc(g.category)}</td>
          <td class="text-right"><input class="input" type="number" min="0.5" step="0.5" style="width:96px;text-align:right" data-ag-min="${esc(g.id)}" value="${esc(g.minBet ?? 10)}" /></td>
          <td class="text-right"><input class="input" type="number" min="1" style="width:110px;text-align:right" data-ag-max="${esc(g.id)}" value="${esc(g.maxBet ?? 5000)}" /></td>
          <td><label class="switch"><input type="checkbox" data-ag-toggle="${esc(g.id)}" ${g.enabled ? 'checked' : ''} /><span class="track"></span><span class="${g.enabled ? '' : 'muted'}">${g.enabled ? 'Enabled' : 'Disabled'}</span></label></td>
          <td class="text-right"><button class="btn btn-sm btn-violet" data-ag-save="${esc(g.id)}">💾 Save</button></td>
        </tr>`).join('') || `<tr><td colspan="7" class="empty">কোনো Agsoft গেম পাওয়া যায়নি</td></tr>`}</tbody>
      </table></div>
    </div>

    <div class="settings-grid mb-2">
      <div class="card">
        <div class="panel-head"><h3>🔗 Single-Wallet Callback URLs</h3><span class="badge badge-violet">${cbUrls.secretConfigured ? 'secret required' : 'open'}</span></div>
        <div style="padding:12px">
          <div class="mono small" style="line-height:1.9;word-break:break-all">${(cbUrls.urls || []).map((u) => `<div><span class="badge">${esc(u.method)}</span> ${esc(u.url)}</div>`).join('') || '<span class="muted">Callback URL পাওয়া যায়নি</span>'}</div>
          <p class="muted small mt-1" style="margin-bottom:0">Base URL: <span class="mono">${esc(cbUrls.baseUrl || '—')}</span> · বিস্তারিত: <a href="#/callbacks" style="color:var(--violet-2)">Agsoft Callbacks</a></p>
        </div>
      </div>
      <div class="card">
        <div class="panel-head"><h3>🚪 Force Logout Player (Agsoft session)</h3><span class="badge badge-amber">provider forceLogout</span></div>
        <div style="padding:12px">
          <form id="agForceLogoutForm" class="row wrap" style="gap:8px;align-items:flex-end">
            <div class="field grow"><label>Player ID (Agsoft playerId)</label><input class="input" id="agForcePlayerId" placeholder="যেমন: p_1001 বা username" required /></div>
            <button class="btn btn-danger" type="submit">Force logout</button>
          </form>
          <p class="muted small mt-1" style="margin-bottom:0">এই বাটন Agsoft-এর <span class="mono">/game/v5/player/force/logout</span> কল করে প্লেয়ারের চলমান গেম সেশন বন্ধ করবে। ফলাফল নিচে toast-এ দেখানো হবে।</p>
        </div>
      </div>
    </div>

    <div class="card">
      <div class="panel-head"><h3>📜 Recent Callback Log</h3><span class="muted small">${cbsData ? `${fmtNum(cbsData.total)} টি লগ · ${fmtNum(cbsData.processedCount)} processed txn` : 'লোড ব্যর্থ'}</span></div>
      ${cbs.__error ? `<div class="alert alert-warn small" style="margin:12px"><span>⚠️</span><div>Callback log লোড ব্যর্থ: ${esc(cbs.__error.message || '')}</div></div>` : ''}
      <div class="table-wrap"><table class="table" style="min-width:820px"><thead><tr><th>সময়</th><th>Type</th><th>Player</th><th class="text-right">Amount</th><th>Transaction ID</th><th>Status</th><th>Incoming keys</th></tr></thead>
        <tbody>${(cbsData?.callbacks || []).map((c) => `<tr>
          <td class="muted small nowrap">${esc(fmtDate(c.at))}</td>
          <td class="nowrap"><span class="badge badge-violet">${esc(c.kind)}</span>${c.type ? ` <span class="muted small">${esc(c.type)}</span>` : ''}</td>
          <td><span class="mono small">${esc(c.playerId || '—')}</span>${c.playerId && !c.playerFound ? ' <span class="badge badge-amber">unknown</span>' : ''}</td>
          <td class="text-right nowrap">${c.amount ? fmtMoney(c.amount) : '—'}</td>
          <td class="mono small">${esc(c.transactionId || '—')}</td>
          <td><span class="badge ${c.status === 'ok' ? 'badge-green' : ['duplicate', 'unknown_player'].includes(c.status) ? 'badge-amber' : 'badge-red'}">${esc(c.status)}</span>${c.code ? ` <span class="mono small">${esc(c.code)}</span>` : ''}</td>
          <td class="muted small" style="max-width:260px;word-break:break-all">${esc((c.keys || []).join(', '))}</td>
        </tr>`).join('') || '<tr><td colspan="7" class="empty">এখনো কোনো Agsoft callback আসেনি</td></tr>'}</tbody></table></div>
    </div>`;

  $('#app').innerHTML = adminShell('agsoft', { bn: 'Agsoft কন্ট্রোল', en: 'Agsoft Control' }, content);
  bindShell();

  $('#agRefreshBtn')?.addEventListener('click', () => render());
  $('#agProbeBtn')?.addEventListener('click', async () => {
    const btn = $('#agProbeBtn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Probing…';
    try {
      const r = (await api('/admin/agsoft/probe', { method: 'POST', body: {} })).data;
      const p = r.probe || {};
      toast(`প্রোব: node ${p.node} · reachable=${p.reachable} · code=${p.code || '—'} · authVerified=${p.authVerified}`, p.authVerified ? 'success' : 'info');
      await loadMeta();
      await render();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = '🔎 Probe / প্রোব করুন'; }
  });
  $('#agWalletBtn')?.addEventListener('click', () => { state.agsoft.walletPlayerId = ($('#agWalletPlayerId')?.value || '').trim(); state.agsoft.recordsPage = 1; render(); });
  $('#agRecPrev')?.addEventListener('click', () => { if (state.agsoft.recordsPage > 1) { state.agsoft.recordsPage -= 1; render(); } });
  $('#agRecNext')?.addEventListener('click', () => { state.agsoft.recordsPage += 1; render(); });
  $('#agCashPrev')?.addEventListener('click', () => { if (state.agsoft.cashPage > 1) { state.agsoft.cashPage -= 1; render(); } });
  $('#agCashNext')?.addEventListener('click', () => { state.agsoft.cashPage += 1; render(); });

  let agTimer;
  $('#agGameSearch')?.addEventListener('input', (e) => {
    clearTimeout(agTimer);
    agTimer = setTimeout(() => {
      state.agsoft.search = e.target.value.trim();
      render().then(() => { const i = $('#agGameSearch'); if (i) { i.focus(); i.setSelectionRange(i.value.length, i.value.length); } });
    }, 300);
  });
  $('#agGameProvider')?.addEventListener('change', (e) => { state.agsoft.provider = e.target.value; render(); });

  $$('[data-ag-toggle]').forEach((cb) => cb.addEventListener('change', async () => {
    const id = cb.dataset.agToggle;
    cb.disabled = true;
    try {
      const r = (await api('/admin/games/' + id, { method: 'PATCH', body: { enabled: cb.checked } })).data;
      toast(`${r.name} ${r.enabled ? 'লবিতে চালু হয়েছে' : 'লবি থেকে বন্ধ হয়েছে'}`, 'success');
      await render();
    } catch (e) { toast(e.message, 'error'); cb.checked = !cb.checked; cb.disabled = false; }
  }));
  $$('[data-ag-save]').forEach((btn) => btn.addEventListener('click', async () => {
    const id = btn.dataset.agSave;
    const minEl = document.querySelector(`[data-ag-min="${CSS.escape(id)}"]`);
    const maxEl = document.querySelector(`[data-ag-max="${CSS.escape(id)}"]`);
    const minBet = Number(minEl?.value);
    const maxBet = Number(maxEl?.value);
    if (!Number.isFinite(minBet) || minBet < 1 || !Number.isFinite(maxBet) || maxBet < 1) return toast('Min/Max bet সঠিক সংখ্যা দিন', 'error');
    if (minBet > maxBet) return toast('Min bet, Max bet-এর চেয়ে বেশি হতে পারে না', 'error');
    btn.disabled = true;
    try {
      const r = (await api('/admin/games/' + id, { method: 'PATCH', body: { minBet, maxBet } })).data;
      toast(`${r.name}: bet limit ${fmtNum(r.minBet)}–${fmtNum(r.maxBet)} ৳ সেভ হয়েছে`, 'success');
      await render();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; }
  }));
  $('#agLimitApply')?.addEventListener('click', async () => {
    const providerName = $('#agLimitProvider')?.value;
    if (!providerName) return toast('Provider সিলেক্ট করুন', 'error');
    const minBet = Number($('#agLimitMin')?.value);
    const maxBet = Number($('#agLimitMax')?.value);
    if (!Number.isFinite(minBet) || minBet < 1 || !Number.isFinite(maxBet) || maxBet < 1) return toast('Min/Max bet সঠিক সংখ্যা দিন', 'error');
    if (minBet > maxBet) return toast('Min bet, Max bet-এর চেয়ে বেশি হতে পারে না', 'error');
    if (!confirm(`${providerName}-এর সব গেমে min ${fmtNum(minBet)} / max ${fmtNum(maxBet)} ৳ প্রয়োগ করবেন?`)) return;
    try {
      const r = (await api('/admin/agsoft/bet-limits', { method: 'POST', body: { provider: providerName, minBet, maxBet } })).data;
      toast(`${providerName}: ${r.changed} টি গেম আপডেট হয়েছে`, 'success');
      await render();
    } catch (e) { toast(e.message, 'error'); }
  });
  $('#agForceLogoutForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const playerId = ($('#agForcePlayerId')?.value || '').trim();
    if (!playerId) return;
    modal({
      title: 'Force logout করবেন?',
      html: `<p class="muted" style="margin:0">Player <b class="mono">${esc(playerId)}</b>-এর চলমান Agsoft গেম সেশন জোরপূর্বক বন্ধ করা হবে।</p>`,
      actions: [
        { label: 'বাতিল', cls: 'btn-ghost' },
        { label: 'Force logout', cls: 'btn-danger', onClick: async () => {
          try {
            const r = (await api('/admin/agsoft/force-logout', { method: 'POST', body: { playerId } })).data;
            if (r.success) toast(`Force logout সফল: ${playerId}`, 'success');
            else toast(`Force logout ব্যর্থ: ${r.code || r.error || ''} ${r.msg || ''}`.trim(), 'error');
            await render();
          } catch (err) { toast(err.message, 'error'); }
        } },
      ],
    });
  });
}

/* ------------------------------ Agsoft wallet callbacks ------------------------------ */
async function renderAgsoftCallbacks() {
  const d = (await api('/admin/agsoft-callbacks?limit=100')).data;
  const urls = d.urls || { baseUrl: '', urls: [] };
  const content = `
    <div class="alert alert-demo mb-2"><span>🔗</span><div><strong>Agsoft single-wallet callbacks:</strong> নিচের ৫টি URL Agsoft-এর merchant configuration / admin panel-এ বসান। প্রতিটি endpoint <span class="mono">POST JSON</span>, session cookie লাগে না। ${urls.secretConfigured ? '<b>AGSOFT_CALLBACK_SECRET</b> সেট আছে — হেডার <span class="mono">X-CALLBACK-SECRET</span> বা <span class="mono">?secret=</span> লাগবে।' : '<b>AGSOFT_CALLBACK_SECRET</b> সেট নেই (open endpoint) — প্রোডাকশনে সেট করা ভালো।'}</div></div>
    <div class="card mb-2">
      <div class="panel-head"><h3>Callback URLs — base: <span class="mono">${esc(urls.baseUrl)}</span></h3><span class="badge badge-violet">${fmtNum(d.processedCount)} processed txn</span></div>
      <div class="table-wrap"><table class="table" style="min-width:620px"><thead><tr><th>Endpoint</th><th>URL</th><th>কাজ</th></tr></thead>
      <tbody>${(urls.urls || []).map((u) => `<tr><td class="nowrap"><span class="badge">${esc(u.method)} ${esc(u.path)}</span></td><td class="mono small" style="word-break:break-all">${esc(u.url)}</td><td class="small">${esc(u.desc)}</td></tr>`).join('')}</tbody></table></div>
      <p class="muted small mt-1" style="margin-bottom:0">Base URL: <span class="mono">PUBLIC_BASE_URL</span> env সেট থাকলে সেটি, না থাকলে বর্তমান request host থেকে নেওয়া হয়েছে। Mirror paths: <span class="mono">/api/agsoft/wallet/balance</span>, <span class="mono">/api/agsoft/wallet/bet</span>, <span class="mono">/api/agsoft/wallet/win</span>, <span class="mono">/api/agsoft/wallet/cancel</span>, <span class="mono">/api/agsoft/player/info</span>।</p>
    </div>
    <div class="card">
      <div class="panel-head"><h3>সর্বশেষ Agsoft wallet callbacks</h3><span class="muted small">${fmtNum(d.total)} টি লগ</span></div>
      <div class="table-wrap"><table class="table" style="min-width:820px"><thead><tr><th>সময়</th><th>Type</th><th>Player</th><th class="text-right">Amount</th><th>Transaction ID</th><th>Status</th><th>Incoming keys</th></tr></thead>
      <tbody>${(d.callbacks || []).map((c) => `<tr>
        <td class="muted small nowrap">${esc(fmtDate(c.at))}</td>
        <td class="nowrap"><span class="badge badge-violet">${esc(c.kind)}</span>${c.type ? ` <span class="muted small">${esc(c.type)}</span>` : ''}</td>
        <td><span class="mono small">${esc(c.playerId || '—')}</span>${c.playerId && !c.playerFound ? ' <span class="badge badge-amber">unknown</span>' : ''}</td>
        <td class="text-right nowrap">${c.amount ? fmtMoney(c.amount) : '—'}</td>
        <td class="mono small">${esc(c.transactionId || '—')}</td>
        <td><span class="badge ${c.status === 'ok' ? 'badge-green' : ['duplicate', 'unknown_player'].includes(c.status) ? 'badge-amber' : 'badge-red'}">${esc(c.status)}</span>${c.code ? ` <span class="mono small">${esc(c.code)}</span>` : ''}${c.balance ? `<div class="muted small">bal ${esc(c.balance)}</div>` : ''}</td>
        <td class="muted small" style="max-width:260px;word-break:break-all">${esc((c.keys || []).join(', '))}</td>
      </tr>`).join('') || '<tr><td colspan="7" class="empty">এখনো কোনো Agsoft callback আসেনি</td></tr>'}</tbody></table></div>
    </div>`;
  $('#app').innerHTML = adminShell('callbacks', { bn: 'Agsoft কলব্যাক', en: 'Agsoft Callbacks' }, content);
  bindShell();
}

/* ------------------------------ settings ------------------------------ */
async function renderSettings() {
  const d = (await api('/admin/settings')).data;
  state.settings = d;
  const p = d.provider;
  const content = `
    ${!isSuper() ? `<div class="alert alert-warn mb-2"><span>🔒</span><div><strong>Operator role:</strong> সেটিংস পরিবর্তন, maintenance toggle, reset demo ও উইথড্র অনুমোদন শুধু Super Admin করতে পারবে। আপনি শুধু দেখতে পারবেন।</div></div>` : ''}
    ${d.adminPasswordIsDefault ? `<div class="alert alert-warn mb-2"><span>⚠️</span><div><strong>ডিফল্ট অ্যাডমিন পাসওয়ার্ড:</strong> <span class="mono">ADMIN_PASSWORD</span> এখনো <span class="mono">admin123</span>। <span class="mono">.env</span>-এ বদলে সার্ভার রিস্টার্ট করুন।</div></div>` : ''}
    ${d.demoMode ? `<div class="alert alert-demo mb-2"><span>🧪</span><div><strong>DEMO_MODE=true:</strong> সব প্লেয়ার, ব্যালেন্স, বেট ও ট্রানজেকশন ডেমো ডেটাসেটের। লাইভ Agsoft ডেটা নেই।</div></div>` : ''}
    <div class="settings-grid">
      <div class="card">
        <div class="panel-head"><h3>🏢 Merchant Config</h3><span class="badge badge-violet">read-only (env)</span></div>
        <div class="kv-row"><span>Merchant name</span><b>${esc(d.merchantName)}</b></div>
        <div class="kv-row"><span>Merchant code (sn)</span><b class="mono">${esc(d.merchantCodeMasked)}</b></div>
        <div class="kv-row"><span>API username</span><b class="mono">${esc(d.usernameMasked)}</b></div>
        <div class="kv-row"><span>Secret key</span><b class="mono">${esc(d.secretKeyMasked)}</b> <span class="badge badge-green" style="margin-left:6px">masked</span></div>
        <div class="kv-row"><span>Credentials loaded</span><b>${d.credentialsPresent ? '✅ হ্যাঁ (server-side only)' : '❌ নেই'}</b></div>
        <div class="kv-row"><span>Content processing type</span><b class="mono">${esc(d.contentProcessingType)}</b></div>
        <div class="kv-row"><span>Admin panel URL</span><b><a href="${esc(d.adminUrl)}" target="_blank" rel="noopener" style="color:var(--violet-2)">${esc(d.adminUrl || '—')} ↗</a></b></div>
        <div class="kv-row"><span>Currency</span><b>${esc(d.currency)}</b></div>
        <div class="kv-row"><span>State store</span><b class="mono">${esc(d.storeFile)}</b></div>
        <p class="muted small mt-2" style="margin-bottom:0">🔒 Secret key কখনো API রেসপন্সে বা UI-তে পাঠানো হয় না — শুধু masked রূপ দেখানো হয়। সব Agsoft কল সার্ভারের <span class="mono">provider/agsoft.js</span> দিয়ে সাইন হয়।</p>
      </div>
      <div class="col gap-lg">
        <div class="card">
          <div class="panel-head"><h3>⚙️ Operational Settings</h3><span class="badge">data/store.json এ সেভ হয়</span></div>
          <form id="settingsForm" class="col">
            <div class="row wrap" style="gap:12px">
              <div class="field grow"><label>Agsoft রেভিনিউ শেয়ার / Fee rate (% of GGR)</label><input class="input" name="feeRate" type="number" step="0.01" min="0" max="30" value="${esc(d.feeRate)}" /></div>
              <div class="field grow"><label>USD রেট / USD rate (৳ per USD)</label><input class="input" name="usdRate" type="number" step="0.0001" min="1" value="${esc(d.usdRate || 125.4564)}" /></div>
              <div class="field grow"><label>Agsoft Wallet ID</label><input class="input" name="agsoftWalletId" value="${esc(d.agsoftWalletId || '5785')}" /></div>
              <div class="field grow"><label>Agsoft Wallet ব্যালেন্স (৳)</label><input class="input" name="agsoftWalletBalanceBdt" type="number" step="0.01" min="0" value="${esc(d.agsoftWalletBalanceBdt ?? 9614.825)}" /></div>
              <div class="field grow"><label>Agsoft Wallet Minimum (USD)</label><input class="input" name="agsoftMinBalanceUsd" type="number" step="1" min="0" value="${esc(d.agsoftMinBalanceUsd ?? 50)}" /></div>
              <div class="field grow"><label>ওয়ালেট মোড / Wallet mode</label><select class="select" name="walletMode">
                <option value="single" ${d.walletMode === 'single' ? 'selected' : ''}>Single wallet (একক ওয়ালেট)</option>
                <option value="transfer" ${d.walletMode === 'transfer' ? 'selected' : ''}>Transfer wallet (ট্রান্সফার)</option>
              </select></div>
            </div>
            <div class="field"><label>API নোড / API node selector</label>
              <select class="select" name="node">${d.nodes.map((n) => `<option value="${n.key}" ${d.node === n.key ? 'selected' : ''}>${n.label} (${n.labelBn}) — ${esc(n.url)}</option>`).join('')}</select>
              <span class="hint">ডিফল্ট: Asia. Asia/US নোড DNS রিজলভ না করলে অ্যাডাপ্টার transport error-এ পরের নোডে ফলব্যাক করে (AGSOFT_NODE_FALLBACK=true)।</span>
            </div>
            <div class="row wrap" style="gap:12px">
              <div class="field grow"><label>সর্বনিম্ন ডিপোজিট (৳)</label><input class="input" name="minDeposit" type="number" min="10" step="10" value="${esc(d.minDeposit)}" /></div>
              <div class="field grow"><label>সর্বোচ্চ উইথড্র (৳)</label><input class="input" name="maxWithdraw" type="number" min="10" step="100" value="${esc(d.maxWithdraw)}" /></div>
            </div>
            <label class="switch"><input type="checkbox" name="maintenance" ${d.maintenance ? 'checked' : ''} ${isSuper() ? '' : 'disabled'} /><span class="track"></span><span>🚧 Maintenance mode (প্লেয়ারদের জন্য maintenance page, API 503)</span></label>
            <div class="field"><label>Maintenance message (ঐচ্ছিক)</label><input class="input" name="maintenanceMessage" value="${esc(d.maintenanceMessage || '')}" placeholder="আমরা শীঘ্রই ফিরে আসছি…" ${isSuper() ? '' : 'disabled'} /></div>
            ${isSuper() ? `<div class="field"><label>Operator password (ঐচ্ছিক, খালি রাখলে অপরিবর্তিত)</label><input class="input" name="operatorPassword" type="password" autocomplete="new-password" placeholder="অন্তত ৬ অক্ষর" /></div>` : ''}
            <button class="btn btn-violet" type="submit" id="saveSettings" ${isSuper() ? '' : 'disabled'}>💾 সেটিংস সেভ করুন</button>
          </form>
        </div>
        <div class="card">
          <div class="panel-head"><h3>🛰️ Agsoft Live API Status</h3><span class="badge ${p?.authVerified ? 'badge-green' : p?.reachable ? 'badge-amber' : 'badge-red'}">${p?.authVerified ? 'AUTH VERIFIED' : p?.reachable ? 'REACHABLE · AUTH UNVERIFIED' : p ? 'UNREACHABLE' : 'NOT PROBED'}</span></div>
          <div class="kv-row"><span>Probed node / URL</span><b>${esc(p?.node || d.node)} · <span class="mono small">${esc(p?.nodeUrl || '')}</span></b></div>
          <div class="kv-row"><span>Transport reachable</span><b>${p ? (p.reachable ? '✅ হ্যাঁ' : '❌ না') : '—'}</b></div>
          <div class="kv-row"><span>HTTP status / business code</span><b>${esc(p?.httpStatus ?? '—')} / <span class="mono">${esc(p?.code ?? '—')}</span></b></div>
          <div class="kv-row"><span>Response message</span><b>${esc(p?.msg || '—')}</b></div>
          <div class="kv-row"><span>Signed auth verified</span><b>${p?.authVerified ? '✅ verified (C10000)' : '❌ যাচাই হয়নি'}</b></div>
          <div class="kv-row"><span>Checked at</span><b>${esc(fmtDate(p?.checkedAt))}</b></div>
          <div class="kv-row"><span>Last game sync</span><b>${d.lastSync ? (d.lastSync.ok ? `✅ ${esc(fmtDate(d.lastSync.at))} · ${fmtNum(d.lastSync.games)} games · ${fmtNum(d.lastSync.providers)} providers` : `❌ ${esc(fmtDate(d.lastSync.at))} · ${esc(d.lastSync.code || d.lastSync.error || 'error')}`) : '—'}</b></div>
          <div class="kv-row"><span>Sync message</span><b>${esc(d.lastSync ? (d.lastSync.ok ? (d.lastSync.msg || '—') : (d.lastSync.msg || '—')) : '—')}</b></div>
          <div class="kv-row"><span>Catalog source</span><b>${esc(d.catalogSource || 'demo')}${d.lastSync?.trigger ? ` · ${esc(d.lastSync.trigger)}` : ''}</b></div>
          <div class="row wrap mt-2">
            <button class="btn btn-cyan btn-sm" id="probeBtn">🔎 এখনই প্রোব করুন</button>
            <button class="btn btn-cyan btn-sm" id="syncSettingsBtn">🔄 Sync games from Agsoft</button>
            ${d.demoMode ? `<button class="btn btn-danger btn-sm" id="resetDemoBtn" ${isSuper() ? '' : 'disabled title="Super admin only"'}>♻️ ডেমো ডেটা রিসেট</button>` : ''}
          </div>
        </div>
        <div class="card">
          <div class="panel-head"><h3>🔗 Agsoft Single-Wallet Callback URLs</h3><span class="badge badge-violet">${d.callbackUrls?.secretConfigured ? 'secret required' : 'open'}</span></div>
          <div class="mono small" style="line-height:1.9;word-break:break-all">${(d.callbackUrls?.urls || []).map((u) => `<div><span class="badge">${esc(u.method)}</span> ${esc(u.url)}</div>`).join('')}</div>
          <p class="muted small mt-1" style="margin-bottom:0">এগুলো Agsoft-এর merchant configuration-এ দিন (বিস্তারিত: <a href="#/callbacks" style="color:var(--violet-2)">Agsoft Callbacks</a>)। Base URL <span class="mono">PUBLIC_BASE_URL</span> থেকে নেওয়া হয়েছে, না থাকলে request host।</p>
        </div>
      </div>
    </div>
    <div class="card mt-2">
      <div class="panel-head"><h3>📝 অ্যাডমিন অডিট লগ</h3><span class="muted small">সর্বশেষ ${d.audit.length} টি</span></div>
      <div class="table-wrap"><table class="table" style="min-width:480px"><thead><tr><th>সময়</th><th>অ্যাক্টর</th><th>অ্যাকশন</th><th>বিবরণ</th></tr></thead>
      <tbody>${d.audit.map((a) => `<tr><td class="muted small nowrap">${esc(fmtDate(a.at))}</td><td>${esc(a.actor)}</td><td><span class="badge badge-violet">${esc(a.action)}</span></td><td class="small">${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">কোনো লগ নেই</td></tr>'}</tbody></table></div>
    </div>`;
  $('#app').innerHTML = adminShell('settings', { bn: 'সেটিংস', en: 'Settings' }, content);
  bindShell();

  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = $('#saveSettings'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> সেভ হচ্ছে…';
    try {
      const body = { feeRate: Number(fd.get('feeRate')), usdRate: Number(fd.get('usdRate')), agsoftWalletId: fd.get('agsoftWalletId') || '5785', agsoftWalletBalanceBdt: Number(fd.get('agsoftWalletBalanceBdt')), agsoftMinBalanceUsd: Number(fd.get('agsoftMinBalanceUsd')), walletMode: fd.get('walletMode'), node: fd.get('node'), minDeposit: Number(fd.get('minDeposit')), maxWithdraw: Number(fd.get('maxWithdraw')), maintenance: fd.get('maintenance') === 'on', maintenanceMessage: fd.get('maintenanceMessage') || '' };
      const opPw = fd.get('operatorPassword');
      if (opPw) body.operatorPassword = opPw;
      const r = (await api('/admin/settings', { method: 'PUT', body })).data;
      toast(r.changed.length ? 'সেটিংস সেভ হয়েছে: ' + r.changed.join(', ') : 'কোনো পরিবর্তন নেই', 'success');
      await loadMeta();
      await render();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '💾 সেটিংস সেভ করুন'; }
  });
  $('#probeBtn').addEventListener('click', async () => {
    const btn = $('#probeBtn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> প্রোব হচ্ছে…';
    try {
      const r = (await api('/admin/provider/probe', { method: 'POST' })).data;
      toast(`প্রোব: node ${r.node} · reachable=${r.reachable} · code=${r.code || '—'} · authVerified=${r.authVerified}`, r.authVerified ? 'success' : 'info');
      await loadMeta();
      await render();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '🔎 এখনই প্রোব করুন'; }
  });
  $('#syncSettingsBtn').addEventListener('click', async () => {
    const btn = $('#syncSettingsBtn'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Syncing…';
    try {
      const r = (await api('/admin/provider/sync', { method: 'POST', body: {} })).data;
      if (r.ok) toast(`Agsoft sync সফল: ${fmtNum(r.games)} টি গেম, ${fmtNum(r.providers)} প্রোভাইডার`, 'success');
      else toast(`Sync ব্যর্থ: ${r.code || r.error || 'unknown'}${r.msg ? ' — ' + r.msg : ''}`, 'error');
      await render();
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '🔄 Sync games from Agsoft'; }
  });
  $('#resetDemoBtn').addEventListener('click', () => {
    modal({
      title: 'ডেমো ডেটা রিসেট করবেন?',
      html: `<p class="muted" style="margin:0">সব প্লেয়ার, ব্যালেন্স, বেট, ট্রানজেকশন ও গেম সেটিংস ডিফল্ট ডেমো ডেটাসেটে ফিরে যাবে (সেটিংসের fee/node/walletMode আগের মতোই থাকবে)। এটি ফেরানো যাবে না।</p>`,
      actions: [
        { label: 'বাতিল', cls: 'btn-ghost' },
        { label: 'রিসেট করুন', cls: 'btn-danger', onClick: async () => {
          try { await api('/admin/reset-demo', { method: 'POST', body: {} }); toast('ডেমো ডেটা রিসেট হয়েছে', 'success'); await refreshPending(); await render(); }
          catch (e) { toast(e.message, 'error'); }
        } },
      ],
    });
  });
}

/* ------------------------------ ledger: deposits / withdrawals ------------------------------ */
async function decideBulk(ids, action, reason = '') {
  try {
    const r = (await api('/admin/transactions/bulk', { method: 'POST', body: { ids, action, reason } })).data;
    toast(`${action === 'approve' ? 'অনুমোদিত' : 'রিজেক্টেড'}: ${r.succeeded}/${r.requested}${r.failed ? ` · ${r.failed} ব্যর্থ` : ''}`, r.failed ? 'error' : 'success');
    await refreshPending();
    return r;
  } catch (e) { toast(e.message, 'error'); throw e; }
}

async function renderLedger(kind) {
  const isDeposit = kind === 'deposit';
  const endpoint = isDeposit ? '/admin/deposits' : '/admin/withdrawals';
  const f = isDeposit ? state.txns : state.txns;
  const q = new URLSearchParams({
    status: f.status, method: f.method || 'all', search: f.search, from: f.from, to: f.to,
    minAmount: f.minAmount, maxAmount: f.maxAmount, page: String(f.page), limit: '20',
  });
  const d = (await api(endpoint + '?' + q.toString())).data;
  const sm = d.summary;
  const exportQs = new URLSearchParams({ status: f.status, method: f.method || 'all', search: f.search, from: f.from, to: f.to, minAmount: f.minAmount, maxAmount: f.maxAmount });
  const title = isDeposit ? { bn: 'ডিপোজিট ম্যানেজমেন্ট', en: 'Deposits' } : { bn: 'উইথড্র ম্যানেজমেন্ট', en: 'Withdrawals' };
  const canApprove = isDeposit || isSuper();
  const content = `
    ${!isDeposit && !isSuper() ? '<div class="alert alert-warn mb-2"><span>🔒</span><div><strong>Operator role:</strong> উইথড্র অনুমোদন শুধু Super Admin করতে পারবে। আপনি reject করতে পারবেন।</div></div>' : ''}
    <div class="toolbar">
      <div class="search-box"><span class="icon">🔍</span><input class="input" id="ledgerSearch" placeholder="Txn ID, ref, player, method…" value="${esc(f.search)}" /></div>
      <select class="select" id="ledgerStatus">
        ${[['all', 'সব স্ট্যাটাস'], ['pending', 'Pending'], ['completed', 'Completed'], ['rejected', 'Rejected']].map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('')}
      </select>
      <select class="select" id="ledgerMethod">
        <option value="all">সব মেথড</option>
        ${(d.methods || []).map((m) => `<option value="${esc(m)}" ${f.method === m ? 'selected' : ''}>${esc(m)}</option>`).join('')}
      </select>
      <input class="input" type="number" id="ledgerMin" placeholder="Min ৳" value="${esc(f.minAmount)}" style="max-width:110px" />
      <input class="input" type="number" id="ledgerMax" placeholder="Max ৳" value="${esc(f.maxAmount)}" style="max-width:110px" />
      <input class="input" type="date" id="ledgerFrom" value="${esc(f.from)}" title="From date" />
      <input class="input" type="date" id="ledgerTo" value="${esc(f.to)}" title="To date" />
      <button class="btn btn-sm btn-ghost" id="ledgerReset">রিসেট</button>
      <a class="btn btn-sm btn-cyan" href="/api${endpoint}/export.csv?${exportQs.toString()}" target="_blank" rel="noopener">⬇️ CSV</a>
    </div>
    <div class="row wrap mb-2">
      <span class="badge badge-violet">ফলাফল: ${fmtNum(sm.count)}</span>
      <span class="badge badge-green">Completed: ${fmtNum(sm.completed)} · ${fmtMoney(sm.total)}</span>
      <span class="badge badge-amber">Pending: ${fmtNum(sm.pending)} · ${fmtMoney(sm.pendingAmount)}</span>
      <span class="badge badge-red">Rejected: ${fmtNum(sm.rejected)}</span>
    </div>
    <div class="card">
      <div class="ledger-bulk-bar" id="ledgerBulkBar">
        <label class="check-label"><input type="checkbox" id="ledgerSelectAll" /> Select all on page</label>
        <span class="muted small" id="ledgerSelectedCount">0 selected</span>
        <button class="btn btn-sm btn-success" id="bulkApproveBtn" ${canApprove ? '' : 'disabled title="Super admin only"'}>✓ Bulk Approve</button>
        <button class="btn btn-sm btn-danger" id="bulkRejectBtn">✕ Bulk Reject</button>
      </div>
      <div class="table-wrap"><table class="table" id="ledgerTable">
        <thead><tr><th style="width:34px"><input type="checkbox" id="ledgerHeadCheck" aria-label="Select all" /></th><th>ID / REF</th><th>প্লেয়ার</th><th>মেথড</th><th class="text-right">পরিমাণ</th><th>স্ট্যাটাস</th><th>সময়</th><th class="text-right">অ্যাকশন</th></tr></thead>
        <tbody>${d.transactions.map((t) => `<tr>
          <td>${t.status === 'pending' ? `<input type="checkbox" class="ledger-check" value="${esc(t.id)}" />` : ''}</td>
          <td class="mono small nowrap"><button class="link-btn" data-txn-detail="${esc(t.id)}">${esc(t.id)}</button><div class="muted" style="font-size:10.5px">${esc(t.ref || '')}</div></td>
          <td><div style="font-weight:700">${esc(t.playerName)}</div><div class="muted small">@${esc(t.playerUsername)} · ${esc(t.playerId)}</div></td>
          <td class="nowrap">${esc(t.method || '—')}<div class="muted small">${esc(t.note || '')}</div></td>
          <td class="text-right nowrap" style="font-weight:700">${fmtMoney(t.amount)}</td>
          <td><span class="badge ${STATUS_BADGE[t.status] || ''}">${esc(t.status).toUpperCase()}</span></td>
          <td class="muted nowrap small">${esc(fmtDate(t.createdAt))}</td>
          <td class="text-right nowrap">
            <button class="btn btn-sm" data-txn-detail="${esc(t.id)}">Details</button>
            ${t.status === 'pending' ? `<button class="btn btn-sm btn-success" data-approve="${esc(t.id)}" ${canApprove ? '' : 'disabled'}>Approve</button> <button class="btn btn-sm btn-danger" data-reject="${esc(t.id)}">Reject</button>` : ''}
          </td></tr>`).join('') || `<tr><td colspan="8" class="empty">এই ফিল্টারে কোনো ${isDeposit ? 'ডিপোজিট' : 'উইথড্র'} নেই</td></tr>`}</tbody>
      </table></div>
      <div class="pagination"><span>পেজ ${d.page} / ${d.pages} · মোট ${fmtNum(d.total)}</span><div class="row"><button class="btn btn-sm" id="prevPage" ${d.page <= 1 ? 'disabled' : ''}>← আগের</button><button class="btn btn-sm" id="nextPage" ${d.page >= d.pages ? 'disabled' : ''}>পরের →</button></div></div>
    </div>`;
  $('#app').innerHTML = adminShell(isDeposit ? 'deposits' : 'withdrawals', title, content);
  bindShell();
  const apply = (patch) => { Object.assign(state.txns, patch); state.txns.page = 1; render(); };
  let timer;
  $('#ledgerSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => apply({ search: e.target.value.trim() }), 320); });
  $('#ledgerStatus').addEventListener('change', (e) => apply({ status: e.target.value }));
  $('#ledgerMethod').addEventListener('change', (e) => apply({ method: e.target.value }));
  $('#ledgerMin').addEventListener('change', (e) => apply({ minAmount: e.target.value }));
  $('#ledgerMax').addEventListener('change', (e) => apply({ maxAmount: e.target.value }));
  $('#ledgerFrom').addEventListener('change', (e) => apply({ from: e.target.value }));
  $('#ledgerTo').addEventListener('change', (e) => apply({ to: e.target.value }));
  $('#ledgerReset').addEventListener('click', () => { state.txns = { ...state.txns, status: 'all', method: 'all', search: '', from: '', to: '', minAmount: '', maxAmount: '', page: 1 }; render(); });
  $('#prevPage')?.addEventListener('click', () => { state.txns.page = Math.max(1, state.txns.page - 1); render(); });
  $('#nextPage')?.addEventListener('click', () => { state.txns.page += 1; render(); });

  const checks = () => $$('.ledger-check');
  const updateBulk = () => {
    const n = checks().filter((c) => c.checked).length;
    $('#ledgerSelectedCount').textContent = `${n} selected`;
    const all = checks();
    if ($('#ledgerSelectAll')) $('#ledgerSelectAll').checked = all.length > 0 && n === all.length;
  };
  $('#ledgerSelectAll')?.addEventListener('change', (e) => { checks().forEach((c) => { c.checked = e.target.checked; }); updateBulk(); });
  $('#ledgerHeadCheck')?.addEventListener('change', (e) => { checks().forEach((c) => { c.checked = e.target.checked; }); updateBulk(); });
  checks().forEach((c) => c.addEventListener('change', updateBulk));
  const selectedIds = () => checks().filter((c) => c.checked).map((c) => c.value);
  $('#bulkApproveBtn')?.addEventListener('click', async () => {
    const ids = selectedIds(); if (!ids.length) return toast('আগে ট্রানজেকশন সিলেক্ট করুন', 'error');
    await decideBulk(ids, 'approve'); await render();
  });
  $('#bulkRejectBtn')?.addEventListener('click', () => {
    const ids = selectedIds(); if (!ids.length) return toast('আগে ট্রানজেকশন সিলেক্ট করুন', 'error');
    modal({
      title: 'Bulk Reject করবেন?', html: `<p class="muted" style="margin:0 0 10px">${ids.length} টি pending ${isDeposit ? 'ডিপোজিট' : 'উইথড্র'} রিজেক্ট হবে। উইথড্র হলে হোল্ড করা ফান্ড প্লেয়ারের ব্যালেন্সে ফেরত যাবে।</p><div class="field"><label>কারণ (ঐচ্ছিক)</label><input class="input" id="bulkRejectReason" placeholder="Rejected by admin" /></div>`,
      actions: [{ label: 'বাতিল', cls: 'btn-ghost' }, { label: `${ids.length} টি Reject করুন`, cls: 'btn-danger', onClick: async () => { await decideBulk(ids, 'reject', $('#bulkRejectReason')?.value || 'Rejected by admin'); await render(); } }],
    });
  });
  $$('[data-txn-detail]').forEach((b) => b.addEventListener('click', () => openTxnDetail(b.dataset.txnDetail)));
  $$('[data-approve]').forEach((btn) => btn.addEventListener('click', () => confirmDecision(btn.dataset.approve, true)));
  $$('[data-reject]').forEach((btn) => btn.addEventListener('click', () => confirmDecision(btn.dataset.reject, false)));
}

/* ------------------------------ GGR analytics ------------------------------ */
function hourlyChart(hourly) {
  const W = 720, H = 220, padL = 44, padR = 12, padT = 14, padB = 28;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const max = niceMax(Math.max(1, ...hourly.map((h) => Math.max(h.bets, h.deposits, h.withdrawals))));
  const groupW = plotW / 24;
  const barW = Math.max(3, Math.min(10, (groupW - 4) / 2));
  const y = (v) => padT + plotH - (v / max) * plotH;
  const grid = [0, 0.5, 1].map((t) => { const gy = padT + plotH - t * plotH; return `<line x1="${padL}" y1="${gy}" x2="${W - padR}" y2="${gy}" stroke="rgba(255,255,255,.07)" /><text x="${padL - 8}" y="${gy + 3}" text-anchor="end">${compact(max * t)}</text>`; }).join('');
  const bars = hourly.map((h, i) => {
    const gx = padL + i * groupW + (groupW - barW * 2 - 2) / 2;
    const bh = Math.max((h.bets / max) * plotH, h.bets > 0 ? 2 : 0);
    const dh = Math.max((h.deposits / max) * plotH, h.deposits > 0 ? 2 : 0);
    return `<rect x="${gx.toFixed(1)}" y="${(padT + plotH - bh).toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="2" fill="#7c5cff"><title>${String(h.hour).padStart(2, '0')}:00 · Bets ${fmtMoney(h.bets, 0)} · GGR ${fmtMoney(h.ggr, 0)}</title></rect>
      <rect x="${(gx + barW + 2).toFixed(1)}" y="${(padT + plotH - dh).toFixed(1)}" width="${barW.toFixed(1)}" height="${dh.toFixed(1)}" rx="2" fill="#22c55e"><title>${String(h.hour).padStart(2, '0')}:00 · Deposits ${fmtMoney(h.deposits, 0)}</title></rect>
      ${i % 3 === 0 ? `<text x="${(padL + i * groupW + groupW / 2).toFixed(1)}" y="${H - 8}" text-anchor="middle">${String(h.hour).padStart(2, '0')}</text>` : ''}`;
  }).join('');
  return `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="hourly chart">${grid}${bars}</svg>`;
}

async function renderGGR() {
  const g = state.ggr;
  const q = new URLSearchParams();
  if (g.preset === 'custom') { if (g.from) q.set('from', g.from); if (g.to) q.set('to', g.to); }
  else if (g.preset === 'today') q.set('days', '1');
  else if (g.preset === '7d') q.set('days', '7');
  else if (g.preset === '30d') q.set('days', '30');
  else q.set('days', '14');
  const d = (await api('/admin/dashboard?' + q.toString())).data;
  const t = d.totals;
  const catTotal = d.categoryShare.reduce((a, c) => a + c.bets, 0);
  const donutItems = d.categoryShare.map((c) => ({ label: c.category, value: c.bets, color: CAT_COLORS[c.category] || '#7c5cff' }));
  const content = `
    <div class="row between wrap mb-2">
      <div class="seg" id="ggrPreset">
        ${[['today', 'আজ / Today'], ['7d', '৭ দিন'], ['30d', '৩০ দিন'], ['custom', 'কাস্টম']].map(([v, l]) => `<button data-preset="${v}" class="${g.preset === v ? 'active' : ''}">${l}</button>`).join('')}
      </div>
      <div class="row wrap" id="ggrCustomRange" style="${g.preset === 'custom' ? '' : 'display:none'}">
        <input class="input" type="date" id="ggrFrom" value="${esc(g.from)}" />
        <input class="input" type="date" id="ggrTo" value="${esc(g.to)}" />
        <button class="btn btn-sm btn-violet" id="ggrApply">দেখুন</button>
      </div>
    </div>
    <div class="stat-grid mb-2">
      <div class="stat-card" style="--accent:#f5b942"><span class="icon">📈</span><div class="label">GGR (bet − win)</div><div class="value gold">${fmtMoney(t.ggr)}</div><div class="foot">Wagered ${fmtMoney(t.totalBet)} · won ${fmtMoney(t.totalWin)} · $${fmtNum(t.ggrUsd || 0)}</div></div>
      <div class="stat-card" style="--accent:#a78bfa"><span class="icon">🧮</span><div class="label">NGR (after bonus)</div><div class="value violet">${fmtMoney(t.ngr)}</div><div class="foot">GGR − bonus ${fmtMoney(t.bonus)}</div></div>
      <div class="stat-card" style="--accent:#22d3ee"><span class="icon">🏦</span><div class="label">Agsoft ফি (${d.feeRate}%)</div><div class="value cyan">${fmtMoney(t.fee)}</div><div class="foot">Agsoft revenue share · ${d.feeRate}% of positive GGR · $${fmtNum(t.feeUsd || 0)}</div></div>
      <div class="stat-card" style="--accent:#22c55e"><span class="icon">⬇️</span><div class="label">ডিপোজিট</div><div class="value green">${fmtMoney(t.deposits)}</div><div class="foot">Completed deposits in range</div></div>
      <div class="stat-card" style="--accent:#f43f5e"><span class="icon">⬆️</span><div class="label">উইথড্র</div><div class="value red">${fmtMoney(t.withdrawals)}</div><div class="foot">Completed withdrawals in range</div></div>
      <div class="stat-card" style="--accent:#4ade80"><span class="icon">💵</span><div class="label">Net Cash Flow</div><div class="value ${t.netCashFlow >= 0 ? 'green' : 'red'}">${fmtMoney(t.netCashFlow)}</div><div class="foot">Deposits − withdrawals</div></div>
      <div class="stat-card" style="--accent:#fb923c"><span class="icon">🎯</span><div class="label">Player Win Rate</div><div class="value">${t.playerWinRate}%</div><div class="foot">Win / bet · RTP ${t.rtp}%</div></div>
      <div class="stat-card" style="--accent:#7c5cff"><span class="icon">👥</span><div class="label">Active Players / Avg Bet</div><div class="value">${fmtNum(t.activePlayers)} <span class="muted" style="font-size:14px">· ${fmtMoney(t.avgBet, 0)}</span></div><div class="foot">${fmtNum(t.rounds)} rounds · ${fmtNum(t.activeAccounts)} active accounts</div></div>
    </div>
    <div class="chart-grid mb-2">
      <div class="chart-card">
        <div class="chart-head"><div><h3>ডিপোজিট বনাম উইথড্র</h3><div class="sub">Daily deposits vs withdrawals</div></div><div class="chart-legend"><span><i style="background:#22c55e"></i>Deposits</span><span><i style="background:#f43f5e"></i>Withdrawals</span></div></div>
        ${barChart(d.series, [{ key: 'deposits', color: '#22c55e', label: 'Deposit' }, { key: 'withdrawals', color: '#f43f5e', label: 'Withdrawal' }])}
      </div>
      <div class="chart-card">
        <div class="chart-head"><div><h3>ক্যাটাগরি শেয়ার</h3><div class="sub">Bet volume by category</div></div></div>
        <div class="donut-wrap">${donutChart(donutItems, catTotal)}
          <div class="donut-legend">${d.categoryShare.map((c) => `<div class="dl"><i style="background:${CAT_COLORS[c.category] || '#7c5cff'}"></i><span>${esc(c.category)}</span><b>${((c.bets / (catTotal || 1)) * 100).toFixed(1)}%</b></div>`).join('')}</div>
        </div>
      </div>
    </div>
    <div class="chart-grid mb-2">
      <div class="chart-card">
        <div class="chart-head"><div><h3>GGR ও NGR ট্রেন্ড</h3><div class="sub">Daily gross gaming revenue (bet − win)</div></div><div class="chart-legend"><span><i style="background:#f5b942"></i>GGR</span></div></div>
        ${areaChart(d.series, 'ggr', '#f5b942', 'GGR')}
      </div>
      <div class="chart-card">
        <div class="chart-head"><div><h3>Hourly Activity (Dhaka)</h3><div class="sub">Bets vs deposits by hour</div></div><div class="chart-legend"><span><i style="background:#7c5cff"></i>Bets</span><span><i style="background:#22c55e"></i>Deposits</span></div></div>
        ${hourlyChart(d.hourly)}
      </div>
    </div>
    <div class="approval-grid mb-2">
      <div class="card">
        <div class="panel-head"><h3>🎮 Top Games by GGR</h3></div>
        <div class="table-wrap"><table class="table" style="min-width:420px"><thead><tr><th>গেম</th><th>Provider</th><th class="text-right">Rounds</th><th class="text-right">Bet</th><th class="text-right">GGR</th><th class="text-right">Players</th></tr></thead>
          <tbody>${d.topGamesByGgr.map((g) => `<tr><td style="font-weight:700">${esc(g.name)}</td><td class="nowrap">${esc(g.provider)}</td><td class="text-right">${fmtNum(g.rounds)}</td><td class="text-right">${fmtMoney(g.bets, 0)}</td><td class="text-right ${g.ggr >= 0 ? 'green' : 'red'}">${fmtMoney(g.ggr, 0)}</td><td class="text-right">${fmtNum(g.players)}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">কোনো ডেটা নেই</td></tr>'}</tbody></table></div>
      </div>
      <div class="card">
        <div class="panel-head"><h3>🏷️ Provider Breakdown</h3></div>
        <div class="table-wrap"><table class="table" style="min-width:380px"><thead><tr><th>Provider</th><th class="text-right">Rounds</th><th class="text-right">Bet</th><th class="text-right">GGR</th><th class="text-right">Fee</th></tr></thead>
          <tbody>${d.providers.map((p) => `<tr><td style="font-weight:700">${esc(p.provider)}</td><td class="text-right">${fmtNum(p.rounds)}</td><td class="text-right">${fmtMoney(p.bets, 0)}</td><td class="text-right ${p.ggr >= 0 ? 'green' : 'red'}">${fmtMoney(p.ggr, 0)}</td><td class="text-right">${fmtMoney(p.fee, 0)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">কোনো ডেটা নেই</td></tr>'}</tbody></table></div>
      </div>
    </div>
    <div class="approval-grid">
      <div class="card">
        <div class="panel-head"><h3>📉 Top Players by Loss (house win)</h3></div>
        ${d.topPlayersByLoss.length ? d.topPlayersByLoss.map((p) => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--line)"><div><b>${esc(p.name)}</b> <span class="muted small">@${esc(p.username)}</span></div><div class="text-right nowrap"><b class="green">${fmtMoney(p.ggr, 0)}</b><div class="muted small">${fmtNum(p.rounds)} rounds</div></div></div>`).join('') : '<span class="muted small">কোনো ডেটা নেই</span>'}
      </div>
      <div class="card">
        <div class="panel-head"><h3>🏆 Top Players by Win</h3></div>
        ${d.topPlayersByWin.length ? d.topPlayersByWin.map((p) => `<div class="row between" style="padding:6px 0;border-bottom:1px solid var(--line)"><div><b>${esc(p.name)}</b> <span class="muted small">@${esc(p.username)}</span></div><div class="text-right nowrap"><b class="red">${fmtMoney(Math.abs(p.ggr), 0)}</b><div class="muted small">won ${fmtMoney(p.wins, 0)}</div></div></div>`).join('') : '<span class="muted small">কোনো ডেটা নেই</span>'}
      </div>
    </div>`;
  $('#app').innerHTML = adminShell('ggr', { bn: 'GGR অ্যানালিটিক্স', en: 'GGR Analytics' }, content);
  bindShell();
  $$('#ggrPreset button').forEach((b) => b.addEventListener('click', () => { state.ggr.preset = b.dataset.preset; render(); }));
  $('#ggrApply')?.addEventListener('click', () => { state.ggr.from = $('#ggrFrom').value; state.ggr.to = $('#ggrTo').value; render(); });
}

/* ------------------------------ announcements ------------------------------ */
async function renderAnnouncements() {
  const list = (await api('/admin/announcements')).data;
  const content = `
    <div class="card mb-2">
      <div class="panel-head"><h3>📣 নতুন ঘোষণা / New broadcast banner</h3></div>
      <form id="annForm" class="col">
        <div class="field"><label>Message (English)</label><input class="input" name="message" placeholder="e.g. 🎉 Weekend Tournament is live!" required /></div>
        <div class="field"><label>Message (বাংলা, ঐচ্ছিক)</label><input class="input" name="messageBn" placeholder="বাংলা ঘোষণা" /></div>
        <div class="row wrap">
          <div class="field grow"><label>Tone</label><select class="select" name="tone">${['gold', 'violet', 'cyan', 'green', 'red'].map((t) => `<option value="${t}">${t}</option>`).join('')}</select></div>
          <label class="switch" style="align-self:flex-end;margin-bottom:8px"><input type="checkbox" name="active" checked /><span class="track"></span><span>Active</span></label>
        </div>
        <button class="btn btn-violet" type="submit">➕ Publish announcement</button>
      </form>
    </div>
    <div class="col gap-sm">
      ${list.map((a) => `<div class="card tight ann-row">
        <div class="row between wrap">
          <div class="grow" style="min-width:0">
            <span class="badge ${a.active ? 'badge-green' : 'badge-red'}">${a.active ? 'ACTIVE' : 'HIDDEN'}</span>
            <span class="badge badge-${esc(a.tone || 'gold')}">${esc(a.tone || 'gold')}</span>
            <div style="font-weight:700;margin-top:6px">${esc(a.message)}</div>
            ${a.messageBn ? `<div class="muted small">${esc(a.messageBn)}</div>` : ''}
            <div class="muted small">${esc(a.id)} · ${esc(fmtDate(a.updatedAt || a.createdAt))} · by ${esc(a.createdBy || 'admin')}</div>
          </div>
          <div class="row wrap">
            <button class="btn btn-sm ${a.active ? '' : 'btn-success'}" data-toggle-ann="${esc(a.id)}" data-active="${a.active ? '0' : '1'}">${a.active ? 'Hide' : 'Show'}</button>
            <button class="btn btn-sm btn-danger" data-del-ann="${esc(a.id)}">Delete</button>
          </div>
        </div>
      </div>`).join('') || '<div class="empty-state">কোনো ঘোষণা নেই</div>'}
    </div>
    <div class="alert mt-2 small"><span>ℹ️</span><div>Active ঘোষণাগুলো প্লেয়ার লবি ও প্রোভাইডার পেজে ব্যানার হিসেবে দেখা যায় (<span class="mono">/api/meta</span> এর মাধ্যমে)।</div></div>`;
  $('#app').innerHTML = adminShell('announcements', { bn: 'ঘোষণা / Broadcast', en: 'Announcements' }, content);
  bindShell();
  $('#annForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    try {
      await api('/admin/announcements', { method: 'POST', body: { message: fd.get('message'), messageBn: fd.get('messageBn'), tone: fd.get('tone'), active: fd.get('active') === 'on' } });
      toast('ঘোষণা প্রকাশিত হয়েছে', 'success'); await loadMeta(); await render();
    } catch (err) { toast(err.message, 'error'); }
  });
  $$('[data-toggle-ann]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('/admin/announcements/' + b.dataset.toggleAnn, { method: 'PATCH', body: { active: b.dataset.active === '1' } }); await loadMeta(); await render(); }
    catch (err) { toast(err.message, 'error'); }
  }));
  $$('[data-del-ann]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('এই ঘোষণা মুছে ফেলবেন?')) return;
    try { await api('/admin/announcements/' + b.dataset.delAnn, { method: 'DELETE' }); await loadMeta(); await render(); }
    catch (err) { toast(err.message, 'error'); }
  }));
}

/* ------------------------------ brand & banners ------------------------------ */
function brandFileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(new Error('ফাইল পড়া যায়নি'));
    r.readAsDataURL(file);
  });
}

async function uploadBrandImage(file) {
  if (!file) throw new Error('কোনো ফাইল নির্বাচন করা হয়নি');
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) throw new Error('শুধু PNG, JPEG বা WebP ছবি অনুমোদিত');
  if (file.size > 5 * 1024 * 1024) throw new Error('ছবির সাইজ ৫ MB-এর কম হতে হবে');
  const dataUrl = await brandFileToDataUrl(file);
  const res = await api('/admin/brand/upload', { method: 'POST', body: { dataUrl } });
  return res.data.url;
}

async function renderBrand() {
  const data = (await api('/admin/brand')).data;
  const draft = {
    logo: data.logo || '/img/home/brand-logo.webp',
    banners: (Array.isArray(data.banners) ? data.banners : []).map((b, i) => ({ ...b, order: i })),
  };
  const THEMES = ['gold', 'violet', 'pink', 'orange', 'green', 'emerald'];
  const content = `
    <div class="alert alert-demo mb-2"><span>🖼️</span><div><strong>Brand & Banners:</strong> লবি হিরো ব্যানার, সাইট লোগো, ক্রম ও toggle এখান থেকে নিয়ন্ত্রণ করুন। ছবি <span class="mono">data/uploads/</span>-এ সেভ হয় ও <span class="mono">/uploads/…</span> থেকে সার্ভ হয় — Docker/Render-এ <span class="mono">data/</span> volume persisted থাকে।</div></div>
    <div class="panel-head">
      <div><h2 style="margin:0;font-size:18px">🖼️ ব্র্যান্ড ও ব্যানার ম্যানেজার</h2><div class="muted small">Logo + lobby hero banners · ${draft.banners.length} banner(s)</div></div>
      <button class="btn btn-violet" id="brandSaveTop" type="button">💾 Save changes</button>
    </div>
    <div class="brand-admin-grid">
      <div class="card">
        <div class="panel-head"><h3>🖼️ সাইট লোগো / Site logo</h3><span class="badge badge-violet">Top bar + login</span></div>
        <div class="brand-logo-preview"><img id="brandLogoPreview" src="${esc(draft.logo)}" alt="Logo preview" decoding="async" onerror="this.onerror=null;this.src='/img/home/brand-logo.webp'" /></div>
        <div class="row wrap" style="gap:8px">
          <button class="btn btn-violet btn-sm" id="brandLogoBtn" type="button">⬆️ Upload / Replace logo</button>
          <button class="btn btn-sm btn-ghost" id="brandLogoReset" type="button">Reset default</button>
        </div>
        <input type="file" id="brandLogoInput" class="hidden" accept="image/png,image/jpeg,image/webp" />
        <p class="hint muted small" style="margin:10px 0 4px">PNG, JPEG বা WebP · সর্বোচ্চ ৫ MB · transparent logo প্রস্তাবিত (উচ্চতা ~৪৮px)।</p>
        <div class="muted small mono" id="brandLogoPath" style="word-break:break-all">${esc(draft.logo)}</div>
      </div>
      <div class="card">
        <div class="panel-head"><h3>🎞️ হিরো ব্যানার / Hero banners</h3><button class="btn btn-violet btn-sm" id="brandAddBanner" type="button">➕ Add banner</button></div>
        <input type="file" id="brandBannerInput" class="hidden" accept="image/png,image/jpeg,image/webp" />
        <p class="hint muted small" style="margin:0 0 10px">Enabled ব্যানারগুলো উপরের ক্রম অনুযায়ী লবি ক্যারোসেলে দেখাবে, এরপর আসল Agsoft গেম স্লাইড আসবে। PNG/JPEG/WebP · সর্বোচ্চ ৫ MB · প্রস্তাবিত 16:9 (1920×1080)।</p>
        <div id="brandBannerList" class="col gap-sm"></div>
      </div>
    </div>
    <div class="row wrap mt-2" style="gap:10px">
      <button class="btn btn-violet" id="brandSave" type="button">💾 Save brand & banners</button>
      <span class="muted small">সেভ করলে সাথে সাথে প্লেয়ার লবি ও লগইনে প্রযোজ্য হবে।</span>
    </div>`;
  $('#app').innerHTML = adminShell('brand', { bn: 'ব্র্যান্ড ও ব্যানার', en: 'Brand & Banners' }, content);
  bindShell();

  const updateLogoPreview = () => {
    const img = $('#brandLogoPreview');
    if (img) { img.onerror = function () { this.onerror = null; this.src = '/img/home/brand-logo.webp'; }; img.src = draft.logo; }
    const p = $('#brandLogoPath');
    if (p) p.textContent = draft.logo;
  };

  const renderBanners = () => {
    const host = $('#brandBannerList');
    if (!host) return;
    host.innerHTML = draft.banners.length ? draft.banners.map((b, i) => `
      <div class="brand-banner-row" data-bid="${esc(b.id)}">
        <div class="brand-banner-thumb"><img src="${esc(b.image)}" alt="" loading="lazy" decoding="async" onerror="this.style.opacity=.2;this.alt='image failed'" /></div>
        <div class="grow col gap-sm" style="min-width:190px">
          <div class="row wrap" style="gap:8px">
            <div class="field grow"><label>Title / শিরোনাম</label><input class="input" data-bfield="title" value="${esc(b.title || '')}" placeholder="Banner title" /></div>
            <div class="field" style="width:132px"><label>Theme</label><select class="select" data-bfield="theme">${THEMES.map((t) => `<option value="${t}" ${b.theme === t ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
            <label class="switch" style="align-self:flex-end;margin-bottom:8px"><input type="checkbox" data-bfield="enabled" ${b.enabled !== false ? 'checked' : ''} /><span class="track"></span><span>Enabled</span></label>
          </div>
          <div class="row wrap" style="gap:8px">
            <div class="field grow"><label>Link (href)</label><input class="input" data-bfield="href" value="${esc(b.href || '')}" placeholder="#/deposit" /></div>
            <div class="field grow"><label>CTA text</label><input class="input" data-bfield="cta" value="${esc(b.cta || '')}" placeholder="ডিপোজিট করুন" /></div>
          </div>
          <div class="muted small mono" style="word-break:break-all">${esc(b.image)}</div>
        </div>
        <div class="brand-banner-actions">
          <button class="btn btn-sm" type="button" data-bmove="up" title="Move up" ${i === 0 ? 'disabled' : ''}>↑</button>
          <button class="btn btn-sm" type="button" data-bmove="down" title="Move down" ${i === draft.banners.length - 1 ? 'disabled' : ''}>↓</button>
          <button class="btn btn-sm btn-danger" type="button" data-bdel title="Delete">🗑️</button>
        </div>
      </div>`).join('') : '<div class="empty-state" style="padding:26px 14px"><b>কোনো ব্যানার নেই</b>Add banner দিয়ে নতুন হিরো ব্যানার যোগ করুন।</div>';
  };
  renderBanners();

  const onUpload = async (file, apply) => {
    try {
      const url = await uploadBrandImage(file);
      apply(url);
      toast('ছবি আপলোড হয়েছে — Save চাপলে প্রযোজ্য হবে', 'success');
    } catch (err) { toast(err.message || 'আপলোড ব্যর্থ', 'error'); }
  };

  $('#brandLogoBtn')?.addEventListener('click', () => $('#brandLogoInput')?.click());
  $('#brandLogoInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onUpload(file, (url) => { draft.logo = url; updateLogoPreview(); });
  });
  $('#brandLogoReset')?.addEventListener('click', () => { draft.logo = '/img/home/brand-logo.webp'; updateLogoPreview(); toast('ডিফল্ট লোগো নির্বাচিত — Save চাপুন', 'info'); });

  $('#brandAddBanner')?.addEventListener('click', () => $('#brandBannerInput')?.click());
  $('#brandBannerInput')?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await onUpload(file, (url) => {
      draft.banners.push({
        id: 'banner-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 6),
        image: url, title: 'নতুন ব্যানার', href: '#/lobby', cta: 'এখনই দেখুন', theme: 'gold', enabled: true,
        order: draft.banners.length,
      });
      renderBanners();
      $('#brandBannerList')?.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  });

  const listHost = $('#brandBannerList');
  listHost?.addEventListener('input', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.dataset.bfield) return;
    const row = t.closest('[data-bid]');
    const item = row && draft.banners.find((b) => b.id === row.dataset.bid);
    if (!item) return;
    const field = t.dataset.bfield;
    if (field === 'enabled') item.enabled = t.checked;
    else item[field] = t.value;
  });
  listHost?.addEventListener('change', (e) => {
    const t = e.target;
    if (!(t instanceof Element) || !t.dataset.bfield) return;
    const row = t.closest('[data-bid]');
    const item = row && draft.banners.find((b) => b.id === row.dataset.bid);
    if (!item) return;
    if (t.dataset.bfield === 'enabled') item.enabled = t.checked;
    else if (t.dataset.bfield === 'theme') item.theme = t.value;
  });
  listHost?.addEventListener('click', (e) => {
    const t = e.target instanceof Element ? e.target : null;
    const row = t?.closest('[data-bid]');
    if (!row) return;
    const idx = draft.banners.findIndex((b) => b.id === row.dataset.bid);
    if (idx === -1) return;
    const move = t.closest('[data-bmove]')?.dataset.bmove;
    if (move === 'up' && idx > 0) {
      [draft.banners[idx - 1], draft.banners[idx]] = [draft.banners[idx], draft.banners[idx - 1]];
      renderBanners();
      return;
    }
    if (move === 'down' && idx < draft.banners.length - 1) {
      [draft.banners[idx + 1], draft.banners[idx]] = [draft.banners[idx], draft.banners[idx + 1]];
      renderBanners();
      return;
    }
    if (t.closest('[data-bdel]')) {
      if (!confirm('এই ব্যানারটি মুছে ফেলবেন?')) return;
      draft.banners.splice(idx, 1);
      renderBanners();
    }
  });

  const saveBrand = async () => {
    try {
      const res = await api('/admin/brand', {
        method: 'PUT',
        body: { logo: draft.logo, banners: draft.banners.map((b, i) => ({ ...b, order: i })) },
      });
      draft.logo = res.data.logo;
      draft.banners = res.data.banners.map((b, i) => ({ ...b, order: i }));
      updateLogoPreview();
      renderBanners();
      await loadMeta();
      toast('ব্র্যান্ড ও ব্যানার সেভ হয়েছে ✅', 'success');
    } catch (err) { toast(err.message || 'সেভ ব্যর্থ', 'error'); }
  };
  $('#brandSave')?.addEventListener('click', saveBrand);
  $('#brandSaveTop')?.addEventListener('click', saveBrand);
}

/* ------------------------------ promotions CRUD ------------------------------ */
function promoFormHtml(p = {}) {
  const g = p.gradient || ['#8b5cf6', '#4c1d95'];
  return `<form id="promoForm" class="col">
    <div class="row wrap">
      <div class="field grow"><label>Title (EN)</label><input class="input" name="title" value="${esc(p.title || '')}" required /></div>
      <div class="field grow"><label>Title (BN)</label><input class="input" name="titleBn" value="${esc(p.titleBn || '')}" /></div>
    </div>
    <div class="field"><label>Description (EN)</label><input class="input" name="desc" value="${esc(p.desc || '')}" /></div>
    <div class="field"><label>Description (BN)</label><input class="input" name="descBn" value="${esc(p.descBn || '')}" /></div>
    <div class="row wrap">
      <div class="field grow"><label>Bonus (৳)</label><input class="input" type="number" name="bonus" min="1" step="1" value="${esc(p.bonus || 500)}" required /></div>
      <div class="field grow"><label>Wagering (x)</label><input class="input" type="number" name="wagering" min="0" step="1" value="${esc(p.wagering ?? 5)}" /></div>
      <div class="field grow"><label>Type</label><input class="input" name="type" value="${esc(p.type || 'bonus')}" /></div>
      <div class="field" style="max-width:90px"><label>Icon</label><input class="input" name="icon" value="${esc(p.icon || '🎁')}" /></div>
    </div>
    <div class="row wrap">
      <div class="field grow"><label>Gradient 1</label><input class="input" name="g1" value="${esc(g[0])}" /></div>
      <div class="field grow"><label>Gradient 2</label><input class="input" name="g2" value="${esc(g[1])}" /></div>
      <div class="field grow"><label>Ends at (ঐচ্ছিক)</label><input class="input" type="date" name="endsAt" value="${p.endsAt ? String(p.endsAt).slice(0, 10) : ''}" /></div>
    </div>
    <label class="switch"><input type="checkbox" name="active" ${p.active !== false ? 'checked' : ''} /><span class="track"></span><span>Active (প্লেয়ারদের দেখাবে)</span></label>
    <div class="row wrap"><button class="btn btn-violet" type="submit">💾 ${p.id ? 'Save changes' : 'Create promotion'}</button></div>
  </form>`;
}
function readPromoForm(form) {
  const fd = new FormData(form);
  return {
    title: fd.get('title'), titleBn: fd.get('titleBn'), desc: fd.get('desc'), descBn: fd.get('descBn'),
    bonus: Number(fd.get('bonus')), wagering: Number(fd.get('wagering')), type: fd.get('type'), icon: fd.get('icon'),
    gradient: [fd.get('g1') || '#8b5cf6', fd.get('g2') || '#4c1d95'], endsAt: fd.get('endsAt') ? new Date(fd.get('endsAt') + 'T23:59:59Z').toISOString() : null,
    active: fd.get('active') === 'on',
  };
}
async function renderPromotions() {
  const list = (await api('/admin/promotions')).data;
  const content = `
    <div class="panel-head"><div><h2 style="margin:0;font-size:18px">🎁 প্রমোশন ম্যানেজমেন্ট</h2><div class="muted small">${list.filter((p) => p.active).length} active / ${list.length} total</div></div>
      <button class="btn btn-violet btn-sm" id="newPromoBtn">➕ New promotion</button></div>
    <div class="card mb-2 hidden" id="promoEditor"><div class="panel-head"><h3 id="promoEditorTitle">New promotion</h3><button class="btn btn-sm btn-ghost" id="promoCancelBtn">Cancel</button></div><div id="promoEditorBody"></div></div>
    <div class="promo-admin-grid">
      ${list.map((p) => `<div class="card tight">
        <div class="row between wrap">
          <div class="row" style="gap:10px;min-width:0"><span style="font-size:28px">${esc(p.icon || '🎁')}</span><div style="min-width:0"><b>${esc(p.title)}</b><div class="muted small">${esc(p.titleBn || '')} · ${esc(p.id)}</div></div></div>
          <span class="badge ${p.active ? 'badge-green' : 'badge-red'}">${p.active ? 'ACTIVE' : 'DISABLED'}</span>
        </div>
        <p class="muted small" style="margin:8px 0">${esc(p.desc || '')}</p>
        <div class="row wrap mb-1"><span class="badge badge-gold">৳${fmtNum(p.bonus)}</span><span class="badge">Wagering ${p.wagering}x</span><span class="badge badge-violet">${p.claims || 0} claims</span></div>
        <div class="row wrap">
          <button class="btn btn-sm" data-edit-promo="${esc(p.id)}">✏️ Edit</button>
          <button class="btn btn-sm ${p.active ? 'btn-danger' : 'btn-success'}" data-toggle-promo="${esc(p.id)}" data-active="${p.active ? '0' : '1'}">${p.active ? 'Disable' : 'Enable'}</button>
        </div>
      </div>`).join('')}
    </div>`;
  $('#app').innerHTML = adminShell('promotions', { bn: 'প্রমোশন', en: 'Promotions' }, content);
  bindShell();
  const editor = $('#promoEditor');
  const openEditor = (promo = null) => {
    $('#promoEditorTitle').textContent = promo ? `Edit: ${promo.title}` : 'New promotion';
    $('#promoEditorBody').innerHTML = promoFormHtml(promo || {});
    editor.classList.remove('hidden');
    $('#promoForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        if (promo) await api('/admin/promotions/' + promo.id, { method: 'PATCH', body: readPromoForm(e.target) });
        else await api('/admin/promotions', { method: 'POST', body: readPromoForm(e.target) });
        toast(promo ? 'প্রমোশন আপডেট হয়েছে' : 'প্রমোশন তৈরি হয়েছে', 'success');
        await render();
      } catch (err) { toast(err.message, 'error'); }
    });
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('#newPromoBtn').addEventListener('click', () => openEditor(null));
  $('#promoCancelBtn').addEventListener('click', () => editor.classList.add('hidden'));
  $$('[data-edit-promo]').forEach((b) => b.addEventListener('click', () => openEditor(list.find((p) => p.id === b.dataset.editPromo))));
  $$('[data-toggle-promo]').forEach((b) => b.addEventListener('click', async () => {
    try { await api('/admin/promotions/' + b.dataset.togglePromo, { method: 'PATCH', body: { active: b.dataset.active === '1' } }); await render(); }
    catch (err) { toast(err.message, 'error'); }
  }));
}

/* ------------------------------ audit log ------------------------------ */
async function renderAudit() {
  const f = state.audit;
  const q = new URLSearchParams({ search: f.search, actor: f.actor, action: f.action, from: f.from, to: f.to, page: String(f.page), limit: '50' });
  const d = (await api('/admin/audit?' + q.toString())).data;
  const content = `
    <div class="toolbar">
      <div class="search-box"><span class="icon">🔍</span><input class="input" id="auditSearch" placeholder="Search action, detail, actor…" value="${esc(f.search)}" /></div>
      <select class="select" id="auditActor"><option value="all">সব actor</option>${(d.actors || []).map((a) => `<option value="${esc(a)}" ${f.actor === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      <select class="select" id="auditAction"><option value="all">সব action</option>${(d.actions || []).map((a) => `<option value="${esc(a)}" ${f.action === a ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
      <input class="input" type="date" id="auditFrom" value="${esc(f.from)}" />
      <input class="input" type="date" id="auditTo" value="${esc(f.to)}" />
      <button class="btn btn-sm btn-ghost" id="auditReset">রিসেট</button>
    </div>
    <div class="card">
      <div class="table-wrap"><table class="table" style="min-width:620px">
        <thead><tr><th>সময়</th><th>Actor</th><th>Action</th><th>বিবরণ</th></tr></thead>
        <tbody>${d.entries.map((a) => `<tr><td class="muted small nowrap">${esc(fmtDate(a.at))}</td><td><span class="badge ${String(a.actor).startsWith('admin') ? 'badge-violet' : String(a.actor).startsWith('operator') ? 'badge-cyan' : String(a.actor) === 'system' ? '' : 'badge-gold'}">${esc(a.actor)}</span></td><td><span class="badge badge-violet">${esc(a.action)}</span></td><td class="small">${esc(a.detail)}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">কোনো লগ নেই</td></tr>'}</tbody>
      </table></div>
      <div class="pagination"><span>পেজ ${d.page} / ${d.pages} · মোট ${fmtNum(d.total)}</span><div class="row"><button class="btn btn-sm" id="prevPage" ${d.page <= 1 ? 'disabled' : ''}>← আগের</button><button class="btn btn-sm" id="nextPage" ${d.page >= d.pages ? 'disabled' : ''}>পরের →</button></div></div>
    </div>`;
  $('#app').innerHTML = adminShell('audit', { bn: 'অডিট লগ', en: 'Audit Log' }, content);
  bindShell();
  const apply = (patch) => { Object.assign(state.audit, patch); state.audit.page = 1; render(); };
  let timer;
  $('#auditSearch').addEventListener('input', (e) => { clearTimeout(timer); timer = setTimeout(() => apply({ search: e.target.value.trim() }), 320); });
  $('#auditActor').addEventListener('change', (e) => apply({ actor: e.target.value }));
  $('#auditAction').addEventListener('change', (e) => apply({ action: e.target.value }));
  $('#auditFrom').addEventListener('change', (e) => apply({ from: e.target.value }));
  $('#auditTo').addEventListener('change', (e) => apply({ to: e.target.value }));
  $('#auditReset').addEventListener('click', () => { state.audit = { search: '', actor: 'all', action: 'all', from: '', to: '', page: 1 }; render(); });
  $('#prevPage')?.addEventListener('click', () => { state.audit.page = Math.max(1, state.audit.page - 1); render(); });
  $('#nextPage')?.addEventListener('click', () => { state.audit.page += 1; render(); });
}

/* ------------------------------ payment methods admin ------------------------------ */
async function renderPaymentMethods() {
  const methods = (await api('/admin/payment-methods')).data;
  const content = `
    <div class="alert mb-2"><span>💳</span><div><strong>Live payment methods:</strong> এখানে যা সেট করবেন প্লেয়ার <span class="mono">#/deposit</span> ও <span class="mono">#/withdraw</span> পেজ সঙ্গে সঙ্গে তা পড়বে। ডিপোজিট/উইথড্র রিকোয়েস্ট অ্যাডমিন অনুমোদনের পর সম্পন্ন হয়।</div></div>
    <div class="promo-admin-grid">
      ${methods.map((m) => `<div class="card tight">
        <div class="row between wrap mb-1">
          <div class="row" style="gap:10px"><span style="font-size:28px">${esc(m.icon || '💳')}</span><div><b>${esc(m.name)}</b> <span class="muted small">${esc(m.nameBn || '')}</span><div class="muted small mono">${esc(m.id)}</div></div></div>
          <span class="badge ${m.enabled ? 'badge-green' : 'badge-red'}">${m.enabled ? 'ENABLED' : 'DISABLED'}</span>
        </div>
        <form class="pm-admin-form col gap-sm" data-method-form="${esc(m.id)}">
          <div class="row wrap" style="gap:8px">
            <div class="field grow"><label>Account number / address</label><input class="input" name="accountNumber" value="${esc(m.accountNumber || '')}" /></div>
            <div class="field" style="max-width:110px"><label>Type</label><input class="input" name="accountType" value="${esc(m.accountType || '')}" /></div>
          </div>
          <div class="row wrap" style="gap:8px">
            <div class="field grow"><label>Min (৳)</label><input class="input" type="number" name="minAmount" min="1" value="${esc(m.minAmount)}" /></div>
            <div class="field grow"><label>Max (৳)</label><input class="input" type="number" name="maxAmount" min="1" value="${esc(m.maxAmount)}" /></div>
            <div class="field grow"><label>Bonus %</label><input class="input" type="number" name="bonusPercent" min="0" max="100" step="0.1" value="${esc(m.bonusPercent || 0)}" /></div>
            <div class="field grow"><label>Fee %</label><input class="input" type="number" name="feePercent" min="0" max="100" step="0.1" value="${esc(m.feePercent || 0)}" /></div>
          </div>
          <div class="field"><label>Instructions (player page-এ দেখাবে)</label><input class="input" name="instructions" value="${esc(m.instructions || '')}" /></div>
          <label class="switch"><input type="checkbox" name="enabled" ${m.enabled ? 'checked' : ''} /><span class="track"></span><span>Enabled (প্লেয়ারদের দেখাবে)</span></label>
          <button class="btn btn-violet btn-sm" type="submit">💾 Save ${esc(m.name)}</button>
        </form>
      </div>`).join('')}
    </div>`;
  $('#app').innerHTML = adminShell('payments', { bn: 'পেমেন্ট মেথড', en: 'Payment Methods' }, content);
  bindShell();
  $$('[data-method-form]').forEach((form) => form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const body = {
      accountNumber: fd.get('accountNumber'), accountType: fd.get('accountType'),
      minAmount: Number(fd.get('minAmount')), maxAmount: Number(fd.get('maxAmount')),
      bonusPercent: Number(fd.get('bonusPercent')), feePercent: Number(fd.get('feePercent')),
      instructions: fd.get('instructions'), enabled: fd.get('enabled') === 'on',
    };
    try {
      await api('/admin/payment-methods/' + form.dataset.methodForm, { method: 'PATCH', body });
      toast('পেমেন্ট মেথড সেভ হয়েছে', 'success'); await render();
    } catch (err) { toast(err.message, 'error'); }
  }));
}


/* ------------------------------ VIP management ------------------------------ */
function vipTaskFormHtml(t = {}) {
  const types = [['daily', 'Daily / দৈনিক'], ['weekly', 'Weekly / সাপ্তাহিক'], ['level', 'Level / লেভেল']];
  const metrics = [['turnover', 'Turnover (bet amount) / টার্নওভার'], ['deposit', 'Deposit / ডিপোজিট'], ['bets', 'Bets / রাউন্ড সংখ্যা'], ['gameRounds', 'Game rounds (provider) / গেম রাউন্ড']];
  return `<form id="vipTaskForm" class="col">
    <div class="row wrap">
      <div class="field grow"><label>Title (EN)</label><input class="input" name="title" value="${esc(t.title || '')}" placeholder="e.g. Bet ৳1,000 today" required /></div>
      <div class="field grow"><label>Title (বাংলা)</label><input class="input" name="titleBn" value="${esc(t.titleBn || '')}" placeholder="যেমন আজ ৳১,০০০ বেট করুন" /></div>
    </div>
    <div class="row wrap">
      <div class="field grow"><label>Type</label><select class="select" name="type">${types.map(([v, l]) => `<option value="${v}" ${(t.type || 'daily') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field grow"><label>Metric</label><select class="select" name="metric">${metrics.map(([v, l]) => `<option value="${v}" ${(t.metric || 'turnover') === v ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="field grow"><label>Provider (ঐচ্ছিক, gameRounds/turnover)</label><input class="input" name="provider" value="${esc(t.provider || '')}" placeholder="e.g. JILI" /></div>
    </div>
    <div class="row wrap">
      <div class="field grow"><label>Target</label><input class="input" type="number" name="target" min="1" step="1" value="${esc(t.target ?? 1000)}" required /></div>
      <div class="field grow"><label>Reward (৳)</label><input class="input" type="number" name="reward" min="0" step="1" value="${esc(t.reward ?? 20)}" required /></div>
      <div class="field" style="max-width:100px"><label>Icon</label><input class="input" name="icon" value="${esc(t.icon || '🎯')}" /></div>
      <label class="switch" style="align-self:flex-end;margin-bottom:8px"><input type="checkbox" name="enabled" ${t.enabled !== false ? 'checked' : ''} /><span class="track"></span><span>Enabled</span></label>
    </div>
    <div class="row wrap"><button class="btn btn-violet" type="submit">💾 ${t.id ? 'Save task' : 'Create task'}</button></div>
  </form>`;
}
function readVipTaskForm(form) {
  const fd = new FormData(form);
  return {
    title: fd.get('title'), titleBn: fd.get('titleBn'), type: fd.get('type'), metric: fd.get('metric'),
    provider: fd.get('provider'), target: Number(fd.get('target')), reward: Number(fd.get('reward')),
    icon: fd.get('icon'), enabled: fd.get('enabled') === 'on',
  };
}
async function renderVip() {
  const [vipRes, claimsRes] = await Promise.all([api('/admin/vip'), api('/admin/vip/claims?limit=50')]);
  const d = vipRes.data;
  const claims = claimsRes.data.claims || [];
  const stats = d.stats;
  const levels = d.levels || [];
  const tasks = d.tasks || [];
  const lvIcon = (id) => levels.find((l) => l.id === id)?.icon || '👑';
  const content = `
    <div class="alert alert-demo mb-2"><span>👑</span><div><strong>LV555-style 10-level VIP system (V1–V10):</strong> ডিপোজিট/বেট থ্রেশহোল্ড, লেভেল-আপ বোনাস, সাপ্তাহিক ও মাসিক বোনাস, ক্যাশব্যাক, উইথড্র লিমিট ও টাস্ক এখান থেকে এডিট করুন। সেভ করলে সঙ্গে সঙ্গে প্লেয়ার <span class="mono">#/vip</span> পেজে দেখাবে (লেভেল প্রতি রিকোয়েস্টে লাইফটাইম ডিপোজিট + বেট থেকে হিসাব হয়)।</div></div>
    <div class="vip-admin-stats">
      <div class="vip-admin-stat"><div class="k">Total Players</div><div class="v">${fmtNum(stats.totalPlayers)}</div><div class="s">সব প্লেয়ার</div></div>
      <div class="vip-admin-stat"><div class="k">Monthly Turnover</div><div class="v">${fmtMoney(stats.totalMonthlyTurnover, 0)}</div><div class="s">${esc(stats.monthKey)}</div></div>
      <div class="vip-admin-stat"><div class="k">Total Claims</div><div class="v">${fmtNum(stats.claims.total)}</div><div class="s">${fmtNum(stats.claims.levelUpClaims)} level-up · ${fmtNum(stats.claims.weeklyClaims)} weekly · ${fmtNum(stats.claims.monthlyClaims)} monthly · ${fmtNum(stats.claims.taskClaims)} task</div></div>
      <div class="vip-admin-stat"><div class="k">Rewards Paid</div><div class="v">${fmtMoney(stats.claims.totalAmount, 0)}</div><div class="s">মোট ভিআইপি রিওয়ার্ড</div></div>
    </div>
    <div class="vip-admin-levels">
      ${stats.playersPerLevel.map((l) => `<div class="vip-admin-lv" style="--sc:${esc(l.color)}">
        <span class="ic">${esc(lvIcon(l.id))}</span><div><b>${esc(l.code || l.name)}</b><small>${esc(l.nameBn || '')}</small></div><span class="n">${fmtNum(l.count)}</span>
      </div>`).join('')}
    </div>
    <div class="card mb-2">
      <div class="panel-head"><h3>🏆 VIP লেভেল কনফিগ (V1–V10) / Level configuration</h3><button class="btn btn-violet btn-sm" id="vipLevelsSave" type="button">💾 Save levels</button></div>
      <div class="vip-admin-table-wrap">
        <table class="vip-admin-table" id="vipLevelsTable">
          <thead><tr><th>Level</th><th>Deposit required ৳</th><th>Bet required ৳</th><th>Level-up bonus ৳</th><th>Weekly bonus ৳</th><th>Monthly bonus ৳</th><th>Cashback %</th><th>Daily withdraw ৳</th><th>Birthday ৳</th><th>Priority</th></tr></thead>
          <tbody>
            ${levels.map((l) => `<tr data-level-row="${esc(l.id)}">
              <td><div class="lv-name"><span>${esc(l.icon)}</span><div>${esc(l.code || l.name)} · ${esc(l.name)}<small>${esc(l.nameBn || '')} · ${esc(l.tierName || l.tier || '')}</small></div></div></td>
              <td><input class="input" type="number" min="0" step="100" data-level-field="reqDeposit" value="${esc(l.reqDeposit)}" aria-label="${esc(l.code)} required deposit" /></td>
              <td><input class="input" type="number" min="0" step="100" data-level-field="reqBet" value="${esc(l.reqBet)}" aria-label="${esc(l.code)} required bet" /></td>
              <td><input class="input" type="number" min="0" step="5" data-level-field="levelUpBonus" value="${esc(l.levelUpBonus)}" aria-label="${esc(l.code)} level-up bonus" /></td>
              <td><input class="input" type="number" min="0" step="5" data-level-field="weeklyBonus" value="${esc(l.weeklyBonus)}" aria-label="${esc(l.code)} weekly bonus" /></td>
              <td><input class="input" type="number" min="0" step="10" data-level-field="monthlyBonus" value="${esc(l.monthlyBonus)}" aria-label="${esc(l.code)} monthly bonus" /></td>
              <td><input class="input" type="number" min="0" max="100" step="0.05" data-level-field="cashbackPct" value="${esc(l.cashbackPct)}" aria-label="${esc(l.code)} cashback percent" /></td>
              <td><input class="input" type="number" min="0" step="1000" data-level-field="dailyWithdrawLimit" value="${esc(l.dailyWithdrawLimit)}" aria-label="${esc(l.code)} daily withdraw limit" /></td>
              <td><input class="input" type="number" min="0" step="100" data-level-field="birthdayBonus" value="${esc(l.birthdayBonus)}" aria-label="${esc(l.code)} birthday bonus" /></td>
              <td class="nowrap">${esc(l.withdrawalPriority)}${l.personalManager ? '<br><small class="muted">👤 Manager</small>' : ''}</td>
            </tr>`).join('')}
          </tbody>
        </table>
      </div>
      <div class="small muted mt-1">V1-এর ডিপোজিট ও বেট ০ থাকবে; প্রতিটি লেভেলের threshold আগেরটির চেয়ে বেশি (বা সমান, অন্তত একটি বাড়তে হবে) হতে হবে। ডিপোজিট ও বেট দুটোই পূরণ হলেই লেভেল অর্জিত হয়।</div>
    </div>
    <div class="panel-head"><div><h2 style="margin:0;font-size:18px">🎯 VIP টাস্ক ম্যানেজমেন্ট</h2><div class="muted small">${tasks.filter((t) => t.enabled).length} enabled / ${tasks.length} total · প্লেয়াররা প্রতিটি টাস্ক প্রতি পিরিয়ডে একবার ক্লেইম করতে পারে</div></div><button class="btn btn-violet btn-sm" id="vipNewTaskBtn" type="button">➕ New task</button></div>
    <div class="card mb-2 hidden" id="vipTaskEditor"><div class="panel-head"><h3 id="vipTaskEditorTitle">New task</h3><button class="btn btn-sm btn-ghost" id="vipTaskCancelBtn" type="button">Cancel</button></div><div id="vipTaskEditorBody"></div></div>
    <div class="mb-2">
      ${tasks.map((t) => `<div class="vip-admin-task">
        <div class="row between">
          <div class="row" style="gap:10px;min-width:0;align-items:flex-start">
            <span style="font-size:24px">${esc(t.icon || '🎯')}</span>
            <div style="min-width:0">
              <div class="vip-admin-task-title">${esc(t.title)}</div>
              <div class="vip-admin-task-sub">${esc(t.titleBn || '')} · <span class="mono">${esc(t.id)}</span></div>
              <div class="row wrap gap-sm mt-1">
                <span class="badge badge-violet">${esc(t.type)}</span>
                <span class="badge">${esc(t.metric)}${t.provider ? ' · ' + esc(t.provider) : ''}</span>
                <span class="badge badge-gold">Target ${fmtNum(t.target)}</span>
                <span class="badge badge-green">Reward ${fmtMoney(t.reward, 0)}</span>
                <span class="badge ${t.enabled ? 'badge-green' : 'badge-red'}">${t.enabled ? 'ENABLED' : 'DISABLED'}</span>
              </div>
            </div>
          </div>
          <div class="row wrap">
            <button class="btn btn-sm" type="button" data-edit-vip-task="${esc(t.id)}">✏️ Edit</button>
            <button class="btn btn-sm ${t.enabled ? 'btn-danger' : 'btn-success'}" type="button" data-toggle-vip-task="${esc(t.id)}" data-enabled="${t.enabled ? '0' : '1'}">${t.enabled ? 'Disable' : 'Enable'}</button>
            <button class="btn btn-sm btn-danger" type="button" data-del-vip-task="${esc(t.id)}">Delete</button>
          </div>
        </div>
      </div>`).join('') || '<div class="empty-state">কোনো VIP টাস্ক নেই — নতুন টাস্ক যোগ করুন।</div>'}
    </div>
    <div class="card">
      <div class="panel-head"><h3>🧾 Recent VIP Claims <span class="muted small" style="font-weight:600">· সর্বশেষ ${fmtNum(claims.length)} টি</span></h3><button class="btn btn-sm btn-ghost" id="vipClaimsRefresh" type="button">↻ Refresh</button></div>
      <div class="vip-admin-table-wrap">
        <table class="vip-admin-claims-table">
          <thead><tr><th>Time</th><th>Player</th><th>Type</th><th>Reward</th><th>Reference</th></tr></thead>
          <tbody>
            ${claims.map((c) => `<tr>
              <td class="nowrap muted">${esc(fmtDate(c.claimedAt))}</td>
              <td><b>${esc(c.playerName)}</b><div class="muted small">@${esc(c.playerUsername)} · ${esc(c.playerId)}</div></td>
              <td>${c.kind === 'level_up' || c.kind === 'level_gift' ? `🎁 Level-up bonus${c.levelCode || c.levelName ? ' · ' + esc(c.levelCode || c.levelName) : ''}` : c.kind === 'weekly' ? `📅 Weekly bonus${c.levelCode ? ' · ' + esc(c.levelCode) : ''}` : c.kind === 'monthly' ? `🗓️ Monthly bonus${c.levelCode ? ' · ' + esc(c.levelCode) : ''}` : '🎯 Task reward'}</td>
              <td class="nowrap"><b class="green">+${fmtMoney(c.amount, 0)}</b></td>
              <td class="muted small">${esc(c.kind === 'task' ? (c.taskTitle || c.taskId || '') : (c.levelCode || c.levelName || c.levelId || ''))}<div class="mono">${esc(c.periodKey || '')}</div></td>
            </tr>`).join('') || '<tr><td colspan="5" class="empty">এখনো কোনো ক্লেইম নেই।</td></tr>'}
          </tbody>
        </table>
      </div>
    </div>`;
  $('#app').innerHTML = adminShell('vip', { bn: 'VIP ম্যানেজমেন্ট', en: 'VIP' }, content);
  bindShell();

  $('#vipLevelsSave').addEventListener('click', async () => {
    const payload = [];
    $$('[data-level-row]').forEach((row) => {
      const item = { id: row.dataset.levelRow };
      $$('[data-level-field]', row).forEach((inp) => { item[inp.dataset.levelField] = Number(inp.value); });
      payload.push(item);
    });
    const btn = $('#vipLevelsSave');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Saving…';
    try {
      await api('/admin/vip/levels', { method: 'PUT', body: { levels: payload } });
      toast('VIP লেভেল কনফিগ সেভ হয়েছে', 'success');
      await render();
    } catch (err) {
      toast(err.message, 'error');
      btn.disabled = false; btn.textContent = '💾 Save levels';
    }
  });

  const editor = $('#vipTaskEditor');
  const openEditor = (task = null) => {
    $('#vipTaskEditorTitle').textContent = task ? `Edit: ${task.title}` : 'New VIP task';
    $('#vipTaskEditorBody').innerHTML = vipTaskFormHtml(task || {});
    editor.classList.remove('hidden');
    $('#vipTaskForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        if (task) await api('/admin/vip/tasks/' + encodeURIComponent(task.id), { method: 'PUT', body: readVipTaskForm(e.target) });
        else await api('/admin/vip/tasks', { method: 'POST', body: readVipTaskForm(e.target) });
        toast(task ? 'টাস্ক আপডেট হয়েছে' : 'নতুন VIP টাস্ক তৈরি হয়েছে', 'success');
        await render();
      } catch (err) { toast(err.message, 'error'); }
    });
    editor.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  $('#vipNewTaskBtn').addEventListener('click', () => openEditor(null));
  $('#vipTaskCancelBtn').addEventListener('click', () => editor.classList.add('hidden'));
  $$('[data-edit-vip-task]').forEach((b) => b.addEventListener('click', () => openEditor(tasks.find((t) => t.id === b.dataset.editVipTask))));
  $$('[data-toggle-vip-task]').forEach((b) => b.addEventListener('click', async () => {
    try {
      await api('/admin/vip/tasks/' + encodeURIComponent(b.dataset.toggleVipTask), { method: 'PUT', body: { enabled: b.dataset.enabled === '1' } });
      await render();
    } catch (err) { toast(err.message, 'error'); }
  }));
  $$('[data-del-vip-task]').forEach((b) => b.addEventListener('click', async () => {
    if (!confirm('এই VIP টাস্কটি মুছে ফেলবেন?')) return;
    try {
      await api('/admin/vip/tasks/' + encodeURIComponent(b.dataset.delVipTask), { method: 'DELETE' });
      toast('VIP টাস্ক মুছে ফেলা হয়েছে', 'success');
      await render();
    } catch (err) { toast(err.message, 'error'); }
  }));
  $('#vipClaimsRefresh').addEventListener('click', () => render());
}

/* ------------------------------ routing ------------------------------ */
function parseHash() {
  const raw = (location.hash || '#/dashboard').replace(/^#\/?/, '');
  const seg = raw.split('?')[0].split('/').filter(Boolean);
  const key = seg[0] || 'dashboard';
  return ['login', 'dashboard', 'ggr', 'deposits', 'withdrawals', 'payments', 'players', 'transactions', 'agsoft', 'callbacks', 'approvals', 'games', 'bonuses', 'promotions', 'vip', 'announcements', 'brand', 'reports', 'audit', 'settings'].includes(key) ? key : 'dashboard';
}
function navigate(hash) { if (location.hash === hash) render(); else location.hash = hash; }
function forceLogout() {
  state.token = null; localStorage.removeItem('ag_admin_token');
  toast('অ্যাডমিন সেশন শেষ — আবার লগইন করুন', 'error');
  navigate('#/login');
}

async function loadMeta() {
  try { const r = await fetch('/api/meta').then((x) => x.json()); state.meta = r.data; } catch { /* ignore */ }
}

async function render() {
  const section = parseHash();
  state.section = section;
  if (!state.token) { if (section !== 'login') history.replaceState(null, '', '#/login'); renderLogin(); return; }
  if (section === 'login') { history.replaceState(null, '', '#/dashboard'); return render(); }
  try {
    if (!state.meta) await loadMeta();
    if (section === 'dashboard') return await renderDashboard();
    if (section === 'ggr') return await renderGGR();
    if (section === 'deposits') return await renderLedger('deposit');
    if (section === 'withdrawals') return await renderLedger('withdrawal');
    if (section === 'payments') return await renderPaymentMethods();
    if (section === 'players') return await renderPlayers();
    if (section === 'transactions') return await renderTransactions();
    if (section === 'agsoft') return await renderAgsoftControl();
    if (section === 'callbacks') return await renderAgsoftCallbacks();
    if (section === 'approvals') return await renderApprovals();
    if (section === 'games') return await renderGames();
    if (section === 'bonuses') return await renderAdminBonuses({ api, toast, esc, fmtMoney, fmtNum, fmtDate, render, adminShell, bindShell });
    if (section === 'promotions') return await renderPromotions();
    if (section === 'vip') return await renderVip();
    if (section === 'announcements') return await renderAnnouncements();
    if (section === 'brand') return await renderBrand();
    if (section === 'reports') return await renderReports();
    if (section === 'audit') return await renderAudit();
    if (section === 'settings') return await renderSettings();
  } catch (e) {
    if (e.status === 401 || e.status === 403) return forceLogout();
    console.error(e);
    toast(e.message || 'কিছু ভুল হয়েছে', 'error');
    const view = $('#adminView');
    if (view) view.innerHTML = `<div class="empty-state"><div class="big">⚠️</div><b>লোড করা যায়নি</b>${esc(e.message || '')}</div>`;
  }
}

(async function boot() {
  await loadMeta();
  if (state.token) { try { const r = await api('/admin/approvals'); pendingCount = r.data.totals.withdrawalCount + r.data.totals.depositCount; state.pending = { deposits: r.data.totals.depositCount, withdrawals: r.data.totals.withdrawalCount }; } catch (e) { if (e.status === 401 || e.status === 403) { state.token = null; localStorage.removeItem('ag_admin_token'); localStorage.removeItem('ag_admin_role'); } } }
  window.addEventListener('hashchange', render);
  await render();
})();
