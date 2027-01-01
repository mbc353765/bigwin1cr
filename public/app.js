/* BigWin1CR — player-facing SPA (vanilla JS, hash router) */
import { renderPayPage } from './pay.js?v=8';
import { renderBonuses } from './bonuses.js?v=6';
import { bwShell, bwCard, bindCards, renderHomeLobby, initHome, paintBalance, recordRecent, providerLogoCode, providerBrand, bwIcon } from './home.js?v=16';
import { renderVipPage, initVipBadge, refreshVipBadge } from './vip.js?v=7';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const state = {
  token: localStorage.getItem('ag_token') || null,
  meta: null,
  user: null,
  route: { name: 'lobby' },
  lobby: { category: 'all', search: '', provider: 'all', sort: 'popular', view: 'all' },
  promoFilter: 'all',
};

/* ------------------------------ utilities ------------------------------ */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtMoney = (n, decimals = 2) => '৳' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
const timeAgo = (iso) => {
  if (!iso) return '—';
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
};
const initials = (name) => String(name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
const avatarBg = (hue) => `linear-gradient(135deg, hsl(${hue} 80% 58%), hsl(${(hue + 60) % 360} 80% 45%))`;
const catLabel = (id) => {
  const c = (state.meta?.categories || []).find((x) => x.id === id);
  return c ? { label: c.label, labelBn: c.labelBn, icon: c.icon } : { label: id, labelBn: id, icon: '🎮' };
};
const BADGE_CLASS = { HOT: 'badge-red', NEW: 'badge-green', TOP: 'badge-gold', LIVE: 'badge-cyan' };
const PROVIDER_FALLBACK = [
  { slug: 'jili', name: 'JILI', icon: '🎯', color: '#f43f5e', color2: '#7c2d12' },
  { slug: 'pgsoft', name: 'PGSoft', icon: '🐯', color: '#f59e0b', color2: '#7c2d12' },
  { slug: 'pragmatic', name: 'Pragmatic', icon: '🍬', color: '#ec4899', color2: '#4c1d95' },
  { slug: 'bg', name: 'BG', icon: '🎥', color: '#22d3ee', color2: '#164e63' },
];
const providerMeta = (slug) => {
  const key = slug === 'pragmatic' ? 'pragmatic-play' : slug;
  return (state.meta?.providers || PROVIDER_FALLBACK).find((p) => p.slug === key) || { slug, name: slug.toUpperCase(), nameBn: '', tagline: '', taglineBn: '', icon: '🎮', color: '#7c5cff', color2: '#1e1b4b' };
};
const TXN_LABEL = {
  deposit: { en: 'Deposit', bn: 'ডিপোজিট', icon: '⬇️' },
  withdrawal: { en: 'Withdrawal', bn: 'উইথড্র', icon: '⬆️' },
  bet: { en: 'Bet', bn: 'বেট', icon: '🎲' },
  win: { en: 'Win', bn: 'উইন', icon: '🏆' },
  bonus: { en: 'Bonus', bn: 'বোনাস', icon: '🎁' },
  vip_reward: { en: 'VIP Task Reward', bn: 'ভিআইপি টাস্ক রিওয়ার্ড', icon: '👑' },
  vip_gift: { en: 'VIP Level Gift', bn: 'ভিআইপি লেভেল গিফট', icon: '🎁' },
  adjustment: { en: 'Adjustment', bn: 'অ্যাডজাস্টমেন্ট', icon: '⚖️' },
};

function toast(message, type = 'info') {
  const el = document.createElement('div');
  el.className = 'toast ' + (type === 'error' ? 'error' : type === 'success' ? 'success' : '');
  el.textContent = message;
  $('#toasts').appendChild(el);
  setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .25s'; setTimeout(() => el.remove(), 260); }, 3200);
}

function modal({ title, html, actions = [] }) {
  const root = $('#modal-root');
  root.innerHTML = `<div class="modal-backdrop" data-close="1"><div class="modal" role="dialog" aria-modal="true">
    <h3>${esc(title)}</h3><div class="modal-body">${html}</div>
    <div class="modal-actions">${actions.map((a, i) => `<button class="btn ${a.cls || ''}" data-action="${i}">${esc(a.label)}</button>`).join('')}</div>
  </div></div>`;
  const close = () => { root.innerHTML = ''; };
  $$('[data-action]', root).forEach((btn) => btn.addEventListener('click', async () => {
    const a = actions[Number(btn.dataset.action)];
    if (a && a.onClick) { const keep = await a.onClick(btn); if (keep === false) return; }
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
  try {
    res = await fetch('/api' + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
  } catch {
    const e = new Error('নেটওয়ার্ক সমস্যা — সার্ভারে পৌঁছানো যাচ্ছে না / Network error');
    e.network = true; throw e;
  }
  let json = null;
  try { json = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !json || json.ok === false) {
    const err = new Error(json?.message || json?.providerMessage || json?.error || `HTTP ${res.status}`);
    err.status = res.status; err.code = json?.error; err.json = json;
    throw err;
  }
  return json;
}

/* ------------------------------ boot / routing ------------------------------ */
function parseHash() {
  // Clean path support too: /provider/jili is served index.html and routed client-side.
  const pathMatch = location.pathname.match(/^\/provider\/([a-z0-9_-]+)\/?$/i);
  if (pathMatch && (!location.hash || location.hash === '#/lobby')) return { name: 'provider', slug: pathMatch[1].toLowerCase() };
  const raw = (location.hash || '#/lobby').replace(/^#\/?/, '');
  const [pathPart, queryPart = ''] = raw.split('?');
  const query = Object.fromEntries(new URLSearchParams(queryPart));
  const seg = pathPart.split('/').filter(Boolean);
  if (!seg.length) return { name: 'lobby', query };
  if (seg[0] === 'game' && seg[1]) return { name: 'game', id: seg[1] };
  if (seg[0] === 'provider' && seg[1]) return { name: 'provider', slug: seg[1].toLowerCase() };
  if (['login', 'lobby', 'wallet', 'history', 'profile', 'promotions', 'bonuses', 'deposit', 'withdraw', 'records', 'vip'].includes(seg[0])) return { name: seg[0], query };
  return { name: 'lobby' };
}

function navigate(hash) {
  // Leaving a clean /provider/... URL: reset pathname so hash routing works normally.
  if (location.pathname !== '/' && !hash.startsWith('#/provider/')) {
    history.pushState(null, '', '/');
  }
  if (location.hash === hash) { render(); } else { location.hash = hash; }
}

async function loadMeta() {
  try { const r = await api('/meta'); state.meta = r.data; } catch (e) { console.warn('meta failed', e); }
}

/* Referral capture: /?ref=CODE (or #/login?ref=CODE) is stored and sent with login. */
function captureRefFromUrl() {
  try {
    const qs = new URLSearchParams(location.search);
    let ref = qs.get('ref');
    if (!ref && location.hash.includes('?')) ref = new URLSearchParams(location.hash.split('?')[1]).get('ref');
    if (ref) localStorage.setItem('ag_ref', String(ref).trim().slice(0, 24));
  } catch { /* ignore */ }
}
const getRef = () => { try { return localStorage.getItem('ag_ref') || ''; } catch { return ''; } };

async function boot() {
  captureRefFromUrl();
  await loadMeta();
  if (state.token) {
    try {
      const me = await api('/auth/me');
      if (me.role === 'player') state.user = me.user; else state.token = null;
    } catch { state.token = null; localStorage.removeItem('ag_token'); }
  }
  window.addEventListener('hashchange', render);
  initHome(homeCtx);
  initVipBadge(vipCtx);
  await render();
}

/* ------------------------------ shell (Baji9-style chrome lives in home.js/home.css) ------------------------------ */
function shell(active, content) {
  const html = bwShell(homeCtx, active, content);
  setTimeout(() => { refreshVipBadge(vipCtx); }, 0);
  return html;
}

function updateBalanceChip(balance) {
  paintBalance(homeCtx, balance);
}

/* ------------------------------ login ------------------------------ */
const normalizePhoneClient = (raw) => {
  let s = String(raw ?? '').trim().replace(/[\s\-()]/g, '');
  if (s.startsWith('+880')) s = '0' + s.slice(4);
  else if (s.startsWith('880') && s.length === 13) s = '0' + s.slice(3);
  return s;
};

function mapAuthError(err, kind = 'login') {
  const code = err?.code || '';
  if (code === 'invalid_credentials') return 'ইউজারনেম/মোবাইল বা পাসওয়ার্ড ভুল';
  if (code === 'player_blocked') return 'আপনার অ্যাকাউন্ট ব্লক করা হয়েছে — সাপোর্টে যোগাযোগ করুন';
  if (code === 'too_many_attempts') return 'অনেকবার চেষ্টা হয়েছে — কিছুক্ষণ পরে আবার চেষ্টা করুন';
  if (code === 'username_taken') return 'এই ইউজারনেম আগে থেকেই নেওয়া হয়েছে';
  if (code === 'phone_taken') return 'এই মোবাইল নম্বর আগে থেকেই রেজিস্টার করা';
  if (code === 'invalid_username') return 'ইউজারনেম ৪-২০ অক্ষরের হতে হবে (শুধু A-Z, a-z, 0-9, _)';
  if (code === 'invalid_phone') return 'সঠিক মোবাইল নম্বর দিন (যেমন 01712345678)';
  if (code === 'weak_password') return 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে';
  if (err?.status === 401) return kind === 'login' ? 'ইউজারনেম/মোবাইল বা পাসওয়ার্ড ভুল' : 'লগইন তথ্য সঠিক নয়';
  return err?.message || 'কিছু ভুল হয়েছে — আবার চেষ্টা করুন';
}

function renderLogin() {
  const meta = state.meta || {};
  const brandLogo = meta.brand?.logo || '/img/home/brand-logo.webp';
  const live = meta.live || {};
  const liveText = live.reachable === null || live.reachable === undefined
    ? 'Agsoft API: এখনো প্রোব করা হয়নি'
    : live.authVerified
      ? `Agsoft API: live auth verified (${esc(live.code || 'C10000')})`
      : `Agsoft API: হোস্ট রিচেবল, কিন্তু signed request প্রত্যাখ্যাত (${esc(live.code || '—')}) — তাই ডেমো মোড`;
  const refCode = getRef();
  $('#app').innerHTML = `
  <div class="login-wrap">
    <section class="login-art">
      <img src="/img/hero-banner.png" alt="BigWin1CR hero artwork" onerror="this.style.display='none'" />
      <div class="art-copy">
        <div class="art-badges">
          <span class="badge badge-gold">🎰 Slots</span><span class="badge badge-cyan">🐟 Fish</span>
          <span class="badge badge-violet">🎥 Live</span><span class="badge badge-green">🚀 Crash</span>
        </div>
        <h2>একটি লবি,<br/>সব গেমিং অ্যাকশন।</h2>
        <p>Agsoft Games merchant API-এর জন্য তৈরি প্লেয়ার লবি ও অ্যাডমিন প্যানেল। ${meta.demoMode ? 'এই মুহূর্তে সব স্ক্রিন ডেমো ডেটায় চলছে।' : 'লাইভ মোড চালু আছে।'}</p>
      </div>
    </section>
    <section class="login-panel">
      <div class="login-card login-card-player">
        <div class="login-brand">
          <div class="brand brand-logo"><img class="brand-logo-img" src="${esc(brandLogo)}" alt="BigWin1CR" width="512" height="512" decoding="async" onerror="this.onerror=null;this.src='/img/home/brand-logo.webp'" /><small class="brand-merchant">${esc(meta.merchantName || 'Merchant')}</small></div>
          <span class="login-secure">🔒 নিরাপদ লগইন</span>
        </div>
        <h1>স্বাগতম 👋</h1>
        <p class="lead">ইউজারনেম বা মোবাইল নম্বর দিয়ে লগইন করুন, অথবা নতুন প্লেয়ার অ্যাকাউন্ট খুলুন।</p>
        ${meta.demoMode ? `<div class="alert alert-demo mb-2 small"><span>🧪</span><div><strong>Demo mode চালু আছে।</strong> সব গেম, ব্যালেন্স ও লেনদেন এই অ্যাপের ডেমো ডেটাসেটের — আসল টাকা নয়।</div></div>` : ''}
        <div class="tabs login-tabs" id="loginTabs" role="tablist">
          <button type="button" data-tab="login" class="active" role="tab">লগইন / Login</button>
          <button type="button" data-tab="register" role="tab">রেজিস্টার / Sign Up</button>
        </div>
        <form id="loginForm" autocomplete="off" novalidate>
          <div class="col" data-pane="login">
            <div class="field">
              <label for="loginIdentifier">ইউজারনেম বা মোবাইল নম্বর</label>
              <input class="input" id="loginIdentifier" name="usernameOrPhone" placeholder="username অথবা 01XXXXXXXXX" autocomplete="username" autocapitalize="none" spellcheck="false" />
            </div>
            <div class="field">
              <label for="loginPassword">পাসওয়ার্ড</label>
              <input class="input" id="loginPassword" name="loginPassword" type="password" placeholder="••••••••" autocomplete="current-password" />
            </div>
            <div class="login-error hidden" id="loginError" role="alert"></div>
            <button class="btn btn-primary btn-lg btn-block mt-1" type="submit" id="loginSubmit">লগইন করুন</button>
            <p class="login-switch">অ্যাকাউন্ট নেই? <button type="button" class="link-btn" data-goto-tab="register">রেজিস্টার করুন</button></p>
          </div>
          <div class="col hidden" data-pane="register">
            <div class="field">
              <label for="regName">নাম (ঐচ্ছিক)</label>
              <input class="input" id="regName" name="name" placeholder="আপনার নাম" autocomplete="name" maxlength="60" />
            </div>
            <div class="field">
              <label for="regUsername">ইউজারনেম</label>
              <input class="input" id="regUsername" name="regUsername" placeholder="4-20 অক্ষর (A-Z, a-z, 0-9, _)" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" />
            </div>
            <div class="field">
              <label for="regPhone">মোবাইল নম্বর</label>
              <input class="input" id="regPhone" name="regPhone" type="tel" inputmode="tel" placeholder="01XXXXXXXXX" autocomplete="tel" maxlength="16" />
            </div>
            <div class="field">
              <label for="regPassword">পাসওয়ার্ড</label>
              <input class="input" id="regPassword" name="regPassword" type="password" placeholder="কমপক্ষে ৬ অক্ষর" autocomplete="new-password" />
            </div>
            <div class="field">
              <label for="regConfirm">পাসওয়ার্ড নিশ্চিত করুন</label>
              <input class="input" id="regConfirm" name="regConfirm" type="password" placeholder="আবার লিখুন" autocomplete="new-password" />
            </div>
            <div class="field">
              <label for="regRef">রেফারেল কোড (ঐচ্ছিক)</label>
              <input class="input" id="regRef" name="regRef" placeholder="যেমন BWP001" value="${esc(refCode)}" autocomplete="off" autocapitalize="characters" />
            </div>
            <div class="login-error hidden" id="registerError" role="alert"></div>
            <button class="btn btn-primary btn-lg btn-block mt-1" type="submit" id="registerSubmit">অ্যাকাউন্ট খুলুন</button>
            <p class="login-switch">আগে থেকেই অ্যাকাউন্ট আছে? <button type="button" class="link-btn" data-goto-tab="login">লগইন করুন</button></p>
          </div>
          <div class="login-secondary">
            <div class="divider">অথবা / or</div>
            <button class="btn btn-violet btn-lg btn-block" id="demoLogin" type="button">🎮 ডেমো লগইন (Demo Login)</button>
            <details class="login-merchant" id="merchantBox">
              <summary>Merchant / API Key login <span class="lm-chev">▾</span></summary>
              <div class="tabs legacy-tabs" id="legacyTabs">
                <button type="button" data-tab="merchant">Merchant Login</button>
                <button type="button" data-tab="apikey">API Key</button>
              </div>
              <div class="col hidden" data-pane="merchant">
                <div class="field"><label>Username / ইউজারনেম</label><input class="input" name="username" placeholder="আপনার merchant username" autocomplete="username" /></div>
                <div class="field"><label>Password / পাসওয়ার্ড</label><input class="input" name="password" type="password" placeholder="••••••••" autocomplete="current-password" /></div>
                <div class="login-error hidden" id="merchantError" role="alert"></div>
                <button class="btn btn-primary btn-block" type="submit" id="merchantSubmit">Merchant Login</button>
              </div>
              <div class="col hidden" data-pane="apikey">
                <div class="field"><label>Merchant Code</label><input class="input" name="merchantCode" placeholder="Merchant code (sn)" autocomplete="off" /></div>
                <div class="field"><label>API Key / Secret</label><input class="input" name="apiKey" type="password" placeholder="API secret key" autocomplete="off" /></div>
                <div class="login-error hidden" id="apikeyError" role="alert"></div>
                <button class="btn btn-primary btn-block" type="submit" id="apikeySubmit">API Key Login</button>
              </div>
            </details>
          </div>
        </form>
        <p class="login-foot">নিরাপত্তা: পাসওয়ার্ড scrypt হ্যাশ করে সংরক্ষণ করা হয়, কখনো ব্রাউজারে বা লগে দেখা যায় না।<br/>
        <a href="/admin">Admin panel →</a></p>
        <div class="alert mt-2 small"><span>🛰️</span><div>${liveText}<br/><span class="muted">Node: ${esc(meta.nodeLabel || '—')} · Mode: ${meta.demoMode ? 'Demo' : 'Live'}</span></div></div>
      </div>
    </section>
  </div>`;

  let tab = 'login';
  const form = $('#loginForm');
  const merchantBox = $('#merchantBox');
  const clearErrors = () => $$('.login-error').forEach((el) => { el.classList.add('hidden'); el.textContent = ''; });
  const showError = (pane, msg) => {
    const el = $('#' + pane + 'Error');
    if (el) { el.textContent = msg; el.classList.remove('hidden'); }
    toast(msg, 'error');
  };
  const showTab = (name) => {
    tab = name;
    clearErrors();
    $$('#loginTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $$('#legacyTabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    $$('[data-pane]', form).forEach((p) => p.classList.toggle('hidden', p.dataset.pane !== name));
    if ((name === 'merchant' || name === 'apikey') && merchantBox) merchantBox.open = true;
  };
  $$('[data-tab]').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));
  $$('[data-goto-tab]').forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.gotoTab)));
  merchantBox?.addEventListener('toggle', () => { if (!merchantBox.open && (tab === 'merchant' || tab === 'apikey')) showTab('login'); });

  const finishLogin = (r, message) => {
    state.token = r.token; localStorage.setItem('ag_token', r.token);
    state.user = r.user;
    try { localStorage.removeItem('ag_ref'); } catch { /* ignore */ }
    const toasts = $('#toasts');
    if (toasts) toasts.innerHTML = '';
    toast(message, 'success');
    navigate('#/lobby');
  };

  const submitWithButton = async (btn, busyText, idleText, fn, errorPane, kind) => {
    if (btn) { btn.disabled = true; btn.innerHTML = `<span class="spinner"></span> ${busyText}`; }
    try {
      await fn();
    } catch (err) {
      showError(errorPane, mapAuthError(err, kind));
      if (btn) { btn.disabled = false; btn.textContent = idleText; }
    }
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    clearErrors();
    if (tab === 'login') {
      const identifier = $('#loginIdentifier').value.trim();
      const password = $('#loginPassword').value;
      if (!identifier) return showError('login', 'ইউজারনেম বা মোবাইল নম্বর দিন');
      if (!password) return showError('login', 'পাসওয়ার্ড দিন');
      await submitWithButton($('#loginSubmit'), 'লগইন হচ্ছে…', 'লগইন করুন', async () => {
        const r = await api('/auth/login', { method: 'POST', body: { mode: 'player', usernameOrPhone: identifier, password, ref: getRef() || undefined } });
        finishLogin(r, 'স্বাগতম, ' + (r.user.name || r.user.username) + '!');
      }, 'login', 'login');
      return;
    }
    if (tab === 'register') {
      const name = $('#regName').value.trim();
      const username = $('#regUsername').value.trim();
      const phone = normalizePhoneClient($('#regPhone').value);
      const password = $('#regPassword').value;
      const confirm = $('#regConfirm').value;
      const ref = $('#regRef').value.trim();
      if (!/^[A-Za-z0-9_]{4,20}$/.test(username)) return showError('register', 'ইউজারনেম ৪-২০ অক্ষরের হতে হবে (শুধু ইংরেজি অক্ষর, সংখ্যা ও _)');
      if (!/^01[3-9]\d{8}$/.test(phone)) return showError('register', 'সঠিক মোবাইল নম্বর দিন (যেমন 01712345678)');
      if (password.length < 6) return showError('register', 'পাসওয়ার্ড কমপক্ষে ৬ অক্ষরের হতে হবে');
      if (password !== confirm) return showError('register', 'পাসওয়ার্ড দুটি মিলছে না');
      await submitWithButton($('#registerSubmit'), 'অ্যাকাউন্ট তৈরি হচ্ছে…', 'অ্যাকাউন্ট খুলুন', async () => {
        const r = await api('/auth/register', { method: 'POST', body: { username, phone, password, name: name || undefined, ref: ref || undefined } });
        finishLogin(r, '🎉 অ্যাকাউন্ট তৈরি হয়েছে — স্বাগতম, ' + (r.user.name || r.user.username) + '!');
      }, 'register', 'register');
      return;
    }
    if (tab === 'merchant') {
      const pane = $('[data-pane="merchant"]', form);
      const username = pane.querySelector('[name="username"]').value || '';
      const password = pane.querySelector('[name="password"]').value || '';
      await submitWithButton($('#merchantSubmit'), 'যাচাই হচ্ছে…', 'Merchant Login', async () => {
        const r = await api('/auth/login', { method: 'POST', body: { mode: 'merchant', username, password, ref: getRef() || undefined } });
        finishLogin(r, 'স্বাগতম, ' + (r.user.name || r.user.username) + '!');
      }, 'merchant', 'merchant');
      return;
    }
    if (tab === 'apikey') {
      const pane = $('[data-pane="apikey"]', form);
      const merchantCode = pane.querySelector('[name="merchantCode"]').value || '';
      const apiKey = pane.querySelector('[name="apiKey"]').value || '';
      await submitWithButton($('#apikeySubmit'), 'যাচাই হচ্ছে…', 'API Key Login', async () => {
        const r = await api('/auth/login', { method: 'POST', body: { mode: 'apikey', merchantCode, apiKey, ref: getRef() || undefined } });
        finishLogin(r, 'স্বাগতম, ' + (r.user.name || r.user.username) + '!');
      }, 'apikey', 'apikey');
    }
  });

  $('#demoLogin').addEventListener('click', async () => {
    clearErrors();
    const btn = $('#demoLogin');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> ডেমো লগইন হচ্ছে…';
    try {
      const r = await api('/auth/login', { method: 'POST', body: { mode: 'demo', ref: getRef() || undefined } });
      finishLogin(r, 'ডেমো লগইন সফল — এখন আপনি ' + (r.user.name || r.user.username));
    } catch (err) {
      showError('login', mapAuthError(err, 'demo'));
      btn.disabled = false; btn.textContent = '🎮 ডেমো লগইন (Demo Login)';
    }
  });
}

/* ------------------------------ lobby ------------------------------ */
function gameCard(g) {
  return bwCard(homeCtx, g);
}

async function renderLobby() {
  return renderHomeLobby(homeCtx);
}

/* ------------------------------ provider page ------------------------------ */
async function renderProvider(slug) {
  $('#app').innerHTML = shell('lobby', `<div class="loading-screen"><span class="spinner"></span><span>প্রোভাইডার লোড হচ্ছে…</span></div>`);
  const p = providerMeta(slug);
  let data;
  try { data = (await api('/games?provider=' + encodeURIComponent(p.name) + '&sort=popular')).data; }
  catch (e) { $('#view').innerHTML = `<div class="empty-state"><div class="big">🎮</div><b>প্রোভাইডার লোড করা যায়নি</b>${esc(e.message)}</div>`; return; }
  const games = data.games || [];
  const popular = games.filter((g) => g.popular);
  const rest = games.filter((g) => !g.popular);
  const allProviders = (state.meta?.providers || PROVIDER_FALLBACK);
  const isJili = p.slug === 'jili';
  const meta = state.meta || {};
  const provLogo = providerLogoCode({ name: p.name, slug: p.slug });
  const brand = providerBrand(p);

  const view = `
    <div class="row mb-2"><a class="btn btn-ghost btn-sm" href="#/lobby">← লবি / Lobby</a><span class="muted small">Provider / প্রোভাইডার</span></div>
    <section class="provider-hero" style="--pc:${esc(brand)};--pc2:${esc(p.color2 || '#1e1b4b')}">
      <div class="ph-icon${provLogo ? ' has-logo' : ''}">
        ${provLogo ? `<img src="/img/ag/provider/${esc(provLogo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.closest('.ph-icon').classList.remove('has-logo');this.remove()" />` : ''}
        <span class="ph-emoji" aria-hidden="true">${esc(p.icon || '🎮')}</span>
      </div>
      <div class="grow">
        <div class="eyebrow">${isJili ? 'DEDICATED PROVIDER PAGE' : 'PROVIDER'} · ${fmtNum(games.length)} GAMES</div>
        <h1>${esc(p.name)}${p.nameBn && p.nameBn !== p.name ? ` <span>${esc(p.nameBn)}</span>` : ''}</h1>
        <p>${esc(p.taglineBn || '')} — ${esc(p.tagline || '')}</p>
        <div class="row wrap gap-sm mt-1">
          <span class="badge badge-gold">${bwIcon('flame')} ${popular.length} popular</span>
          <span class="badge">${fmtNum(rest.length)} more games</span>
          ${meta.demoMode ? '<span class="badge badge-demo">DEMO CATALOG</span>' : ''}
        </div>
      </div>
    </section>
    <div class="chip-scroll mb-2">
      ${allProviders.map((x) => {
        const chipLogo = providerLogoCode(x);
        return `<a class="chip ${x.slug === p.slug ? 'active' : ''}" href="#/provider/${esc(x.slug)}" style="--pc:${esc(providerBrand(x))}">
          <span class="chip-logo${chipLogo ? ' has-logo' : ''}" aria-hidden="true">${chipLogo ? `<img src="/img/ag/provider/${esc(chipLogo)}.webp" alt="" loading="lazy" decoding="async" onerror="this.parentElement.classList.remove('has-logo');this.remove()" />` : ''}<span class="chip-emoji">${esc(x.icon || '🎮')}</span></span>
          ${esc(x.name)} <span class="count">${fmtNum(data.providerCounts?.[x.name] ?? 0)}</span></a>`;
      }).join('')}
    </div>

    <div class="bw-tools provider-tools">
      <label class="bw-search provider-search">
        <span aria-hidden="true">${bwIcon('search')}</span>
        <input id="providerSearch" type="search" inputmode="search" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="এই প্রোভাইডারের গেম খুঁজুন…" aria-label="${esc(p.name)} প্রোভাইডারের গেম খুঁজুন" />
        <button class="prov-search-clear hidden" id="providerSearchClear" type="button" aria-label="সার্চ ক্লিয়ার করুন">${bwIcon('close')}</button>
      </label>
    </div>
    <div id="providerSections">
      <div class="section-head"><h2><span class="sec-ico">${bwIcon('flame')}</span>Popular <span class="count">জনপ্রিয় ${esc(p.name)} গেম</span></h2><span class="muted small">অ্যাডমিন প্যানেল থেকে নিয়ন্ত্রিত</span></div>
      ${popular.length ? `<div class="bw-grid" id="popularGrid">${popular.map(gameCard).join('')}</div>` : `<div class="empty-state"><div class="big">${bwIcon('flame')}</div><b>এই মুহূর্তে কোনো popular গেম নেই</b>অ্যাডমিন <span class="mono">Games → Popular</span> থেকে টগল করে যোগ করতে পারেন।</div>`}

      <div class="section-head"><h2><span class="sec-ico">${bwIcon('gamepad')}</span>${isJili ? 'সব JILI গেম' : 'আরও গেম'} <span class="count">${rest.length} games</span></h2></div>
      ${rest.length ? `<div class="bw-grid">${rest.map(gameCard).join('')}</div>` : `<div class="empty-state"><div class="big">${bwIcon('gamepad')}</div><b>${isJili ? 'সব JILI গেম ইতোমধ্যে Popular সেকশনে আছে' : 'কোনো গেম নেই'}</b></div>`}
    </div>

    ${meta.demoMode === false
      ? `<div class="alert alert-demo mt-3"><span>${bwIcon('info')}</span><div><strong>Live catalog:</strong> ${esc(p.name)} পেজের গেম তালিকা ও Popular ফ্ল্যাগ Agsoft লাইভ ক্যাটালগ থেকে আসছে; disabled গেম প্লেয়ারদের কখনো দেখানো হয় না।</div></div>`
      : `<div class="alert alert-demo mt-3"><span>🧪</span><div><strong>Demo catalog:</strong> ${esc(p.name)} পেজের গেম তালিকা, Popular ফ্ল্যাগ ও ক্রম ডেমো ডেটাসেট থেকে আসছে। লাইভ মোডে প্রোভাইডার ও গেম তালিকা Agsoft <span class="mono">/game/v5/providers</span> ও <span class="mono">/game/v5/games</span> থেকে আসবে; disabled গেম প্লেয়ারদের কখনো দেখানো হয় না।</div></div>`}`;
  $('#app').innerHTML = shell('lobby', view);
  bindCards(homeCtx, $('#app'));

  /* Provider search: instant client-side filter by name / Bangla name / code / category. */
  const searchInput = $('#providerSearch');
  const clearBtn = $('#providerSearchClear');
  const sections = $('#providerSections');
  const norm = (v) => String(v || '').toLowerCase().trim();
  const haystack = new Map(games.map((g) => [g.id, [g.name, g.nameBn, g.code, g.category].map(norm).join(' ')]));
  const renderSections = (rawQuery) => {
    const q = norm(rawQuery);
    clearBtn?.classList.toggle('hidden', !q);
    if (!q) {
      sections.innerHTML = `
        <div class="section-head"><h2><span class="sec-ico">${bwIcon('flame')}</span>Popular <span class="count">জনপ্রিয় ${esc(p.name)} গেম</span></h2><span class="muted small">অ্যাডমিন প্যানেল থেকে নিয়ন্ত্রিত</span></div>
        ${popular.length ? `<div class="bw-grid" id="popularGrid">${popular.map(gameCard).join('')}</div>` : `<div class="empty-state"><div class="big">${bwIcon('flame')}</div><b>এই মুহূর্তে কোনো popular গেম নেই</b>অ্যাডমিন <span class="mono">Games → Popular</span> থেকে টগল করে যোগ করতে পারেন।</div>`}
        <div class="section-head"><h2><span class="sec-ico">${bwIcon('gamepad')}</span>${isJili ? 'সব JILI গেম' : 'আরও গেম'} <span class="count">${rest.length} games</span></h2></div>
        ${rest.length ? `<div class="bw-grid">${rest.map(gameCard).join('')}</div>` : `<div class="empty-state"><div class="big">${bwIcon('gamepad')}</div><b>${isJili ? 'সব JILI গেম ইতোমধ্যে Popular সেকশনে আছে' : 'কোনো গেম নেই'}</b></div>`}`;
      bindCards(homeCtx, sections);
      return;
    }
    const matches = games.filter((g) => haystack.get(g.id).includes(q));
    if (!matches.length) {
      sections.innerHTML = `<div class="empty-state provider-empty">
        <div class="big">${bwIcon('search')}</div>
        <b>কোনো গেম পাওয়া যায়নি</b>
        <p>“${esc(String(rawQuery).trim())}” নামে ${esc(p.name)}-এ কোনো গেম নেই। অন্য নাম বা কোড দিয়ে খুঁজে দেখুন।</p>
        <button class="btn btn-ghost btn-sm" type="button" id="providerEmptyClear">সার্চ ক্লিয়ার করুন</button>
      </div>`;
      $('#providerEmptyClear')?.addEventListener('click', () => { searchInput.value = ''; renderSections(''); searchInput.focus(); });
      return;
    }
    sections.innerHTML = `<div class="section-head"><h2><span class="sec-ico">${bwIcon('search')}</span>সার্চ ফলাফল <span class="count">${matches.length} games</span></h2><span class="muted small">“${esc(String(rawQuery).trim())}”</span></div>
      <div class="bw-grid" id="providerSearchGrid">${matches.map(gameCard).join('')}</div>`;
    bindCards(homeCtx, sections);
  };
  searchInput?.addEventListener('input', () => renderSections(searchInput.value));
  clearBtn?.addEventListener('click', () => { searchInput.value = ''; renderSections(''); searchInput.focus(); });
}

/* ------------------------------ game launch view ------------------------------ */
const REEL_SYMBOLS = ['🍒', '7️⃣', '💎', '⭐', '🍋', '🔔', '🍀', '👑', '🍇', '💰'];

async function renderGame(id) {
  $('#app').innerHTML = shell('game', `<div class="loading-screen"><span class="spinner"></span><span>গেম লোড হচ্ছে…</span></div>`);
  let g;
  try { g = (await api('/games/' + encodeURIComponent(id))).data; }
  catch (e) { $('#view').innerHTML = `<div class="empty-state"><div class="big">🎮</div><b>গেম পাওয়া যায়নি</b>${esc(e.message)}<div class="mt-2"><a class="btn btn-primary" href="#/lobby">← লবিতে ফিরুন</a></div></div>`; return; }
  recordRecent(g.id);
  const c = catLabel(g.category);
  const meta = state.meta || {};
  const demo = meta.demoMode;
  if (!demo) {
    $('#app').innerHTML = shell('game', `
      <div class="live-game-top">
        <a class="btn btn-ghost btn-sm" href="#/lobby">← লবি</a>
        <div class="live-game-title">${esc(g.name)}</div>
        <button class="btn btn-ghost btn-sm" id="gameFullBtn" title="Fullscreen" aria-label="Fullscreen">⛶</button>
      </div>
      <div class="live-game-wrap" id="liveGameWrap">
        <div class="loading-screen"><span class="spinner"></span><span>গেম লোড হচ্ছে…</span></div>
      </div>`);
    const launchLive = async () => {
      const wrap = $('#liveGameWrap');
      wrap.innerHTML = `<div class="loading-screen"><span class="spinner"></span><span>গেম লোড হচ্ছে…</span></div>`;
      try {
        const r = (await api(`/games/${encodeURIComponent(g.id)}/launch`, { method: 'POST' })).data;
        if (!r.launchUrl) throw new Error('গেম URL পাওয়া যায়নি');
        wrap.innerHTML = `<iframe class="live-game-frame" id="liveGameFrame" src="${esc(r.launchUrl)}" allow="autoplay; fullscreen; gamepad; clipboard-write" allowfullscreen></iframe>`;
      } catch (e) {
        wrap.innerHTML = `<div class="empty-state"><div class="big">🎮</div><b>গেম লোড হয়নি</b><div class="small muted mt-1">${esc(e.message)}</div><div class="mt-2"><button class="btn btn-primary" id="gameRetryBtn">আবার চেষ্টা করুন</button></div></div>`;
        const rb = $('#gameRetryBtn'); if (rb) rb.addEventListener('click', launchLive);
      }
    };
    const fb = $('#gameFullBtn');
    if (fb) fb.addEventListener('click', () => {
      const el = $('#liveGameWrap');
      if (document.fullscreenElement) document.exitFullscreen?.();
      else if (el?.requestFullscreen) el.requestFullscreen();
    });
    launchLive();
    return;
  }
  const view = `
    <div class="row mb-2"><a class="btn btn-ghost btn-sm" href="#/lobby">← লবি / Lobby</a><span class="muted small">${esc(g.provider)} · ${c.icon} ${esc(c.label)}</span></div>
    <div class="launch-layout">
      <section class="launch-stage">
        ${g.image ? `<img class="stage-bg" src="${esc(g.image)}" alt="" onerror="this.remove()" />` : ''}
        <div class="stage-inner" id="stage">
          <div class="big-icon">${esc(g.icon)}</div>
          <h2>${esc(g.name)} <span class="muted" style="font-weight:500;font-size:15px">${esc(g.nameBn || '')}</span></h2>
          <p id="stageNote">${demo ? 'এটি একটি ডেমো গেম লঞ্চ স্ক্রিন। নিচের বাটনে ক্লিক করলে একটি ডেমো সেশন তৈরি হবে এবং আপনি ডেমো স্পিন চালাতে পারবেন। আসল Agsoft গেম URL শুধু verified লাইভ মোডে আসে।' : 'Launch creates a real Agsoft game session via /game/v5/game/url and opens the returned game URL.'}</p>
          <button class="btn btn-primary btn-lg" id="launchBtn">🚀 Launch Game</button>
          <div id="stageResult" class="mt-2"></div>
        </div>
      </section>
      <aside class="col">
        <div class="card tight">
          <div class="row" style="gap:14px">
            <div style="width:76px;height:102px;border-radius:14px;overflow:hidden;flex:none;position:relative;background:#0d1122;border:1px solid rgba(255,201,74,.45);box-shadow:0 8px 18px rgba(0,0,0,.45)">
              ${g.image ? `<img src="${esc(g.image)}" alt="" style="width:100%;height:100%;object-fit:cover;object-position:center;image-rendering:auto" onerror="this.remove()" />` : ''}
              <div class="fallback" style="--g1:${esc(g.gradient?.[0] || '#7c5cff')};--g2:${esc(g.gradient?.[1] || '#1e1b4b')};font-size:34px"><span>${esc(g.icon)}</span></div>
            </div>
            <div>
              <div style="font-weight:800;font-size:16px">${esc(g.name)}</div>
              <div class="muted small">${esc(g.provider)} · ${esc(g.code)}</div>
              <div class="row gap-sm mt-1"><span class="badge badge-gold">RTP ${g.rtp}%</span><span class="badge">${esc(g.volatility)} volatility</span></div>
            </div>
          </div>
          <div class="kv-list">
            <div class="kv"><span>ক্যাটাগরি / Category</span><b>${c.icon} ${esc(c.label)}</b></div>
            <div class="kv"><span>সর্বনিম্ন বেট</span><b>${fmtMoney(10, 0)}</b></div>
            <div class="kv"><span>সর্বোচ্চ বেট (ডেমো)</span><b>${fmtMoney(5000, 0)}</b></div>
            <div class="kv"><span>মোড / Mode</span><b>${demo ? '<span class="badge badge-demo">DEMO</span>' : '<span class="badge badge-green">LIVE</span>'}</b></div>
          </div>
        </div>
        <div class="card tight" id="demoPanel">
          <div class="card-title">🎲 ডেমো প্লে <span class="sub">Demo spin (সিমুলেটেড)</span></div>
          <p class="muted small" style="margin:0 0 10px">ডেমো ব্যালেন্স ব্যবহার করে রাউন্ড খেলুন। ফলাফল সিমুলেটেড, কোনো আসল টাকা বা Agsoft রাউন্ড নয়।</p>
          <div class="bet-row" id="betRow">
            ${[10, 50, 100, 250, 500, 1000].map((b, i) => `<button class="bet-opt ${i === 2 ? 'active' : ''}" data-bet="${b}">${fmtMoney(b, 0)}</button>`).join('')}
          </div>
          <div class="field mt-2"><label>কাস্টম বেট (৳10–৳5000)</label><input class="input" id="customBet" type="number" min="10" max="5000" step="10" placeholder="যেমন 200" /></div>
          <button class="btn btn-violet btn-block mt-2" id="spinBtn">🎰 ডেমো স্পিন</button>
          <div class="small muted mt-1" id="spinStatus"></div>
        </div>
        <div class="card tight">
          <div class="card-title">📊 এই গেমে আপনার রাউন্ড</div>
          <div id="recentRounds" class="col gap-sm"><span class="muted small">লোড হচ্ছে…</span></div>
        </div>
      </aside>
    </div>`;
  $('#app').innerHTML = shell('game', view);

  let selectedBet = 100;
  $$('#betRow .bet-opt').forEach((b) => b.addEventListener('click', () => {
    selectedBet = Number(b.dataset.bet);
    $$('#betRow .bet-opt').forEach((x) => x.classList.toggle('active', x === b));
    $('#customBet').value = '';
  }));
  $('#customBet').addEventListener('input', (e) => { if (e.target.value) { selectedBet = Number(e.target.value); $$('#betRow .bet-opt').forEach((x) => x.classList.remove('active')); } });

  $('#launchBtn').addEventListener('click', async () => {
    const btn = $('#launchBtn');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> Launching…';
    try {
      const r = (await api(`/games/${encodeURIComponent(g.id)}/launch`, { method: 'POST' })).data;
      if (r.demo) {
        $('#stageResult').innerHTML = `<div class="alert alert-demo" style="text-align:left"><span>🧪</span><div><strong>Demo session তৈরি হয়েছে</strong><br/><span class="mono small">${esc(r.session.sessionId)}</span> · ${esc(fmtDate(r.session.startedAt))}<br/>${esc(r.session.note)}</div></div>`;
        btn.textContent = '✅ Demo session active';
        $('#demoPanel').classList.remove('hidden');
      } else if (r.launchUrl) {
        $('#stageResult').innerHTML = `<a class="btn btn-primary" href="${esc(r.launchUrl)}" target="_blank" rel="noopener">🎮 Open game</a>`;
        window.open(r.launchUrl, '_blank', 'noopener');
        btn.disabled = false; btn.textContent = '🚀 Launch again';
      } else {
        $('#stageResult').innerHTML = `<div class="alert alert-warn">লঞ্চ সফল কিন্তু কোনো game URL পাওয়া যায়নি।</div>`;
        btn.disabled = false; btn.textContent = '🚀 Launch Game';
      }
    } catch (e) {
      $('#stageResult').innerHTML = `<div class="alert alert-danger" style="text-align:left"><span>⚠️</span><div><strong>Launch failed</strong><br/>${esc(e.message)}${e.json?.code ? `<br/><span class="mono small">code: ${esc(e.json.code)}</span>` : ''}</div></div>`;
      btn.disabled = false; btn.textContent = '🚀 Launch Game';
    }
  });

  const renderRounds = (bets) => {
    const el = $('#recentRounds');
    if (!bets.length) { el.innerHTML = `<span class="muted small">এখনো কোনো রাউন্ড নেই — একটি ডেমো স্পিন চালান।</span>`; return; }
    el.innerHTML = bets.slice(0, 6).map((b) => `<div class="row between"><div><div class="small" style="font-weight:700">${b.winAmount > 0 ? '🏆' : '•'} বেট ${fmtMoney(b.betAmount, 0)} ${b.winAmount > 0 ? `→ <span class="green">${fmtMoney(b.winAmount, 0)}</span> (${b.multiplier}x)` : '<span class="muted">— loss</span>'}</div><div class="muted" style="font-size:11px">${esc(fmtDate(b.createdAt))}</div></div><span class="badge ${b.winAmount > 0 ? 'badge-green' : ''}">${b.winAmount > 0 ? '+' + fmtMoney(b.winAmount - b.betAmount, 0) : '-' + fmtMoney(b.betAmount, 0)}</span></div>`).join('');
  };
  try { renderRounds((await api(`/bets?gameId=${encodeURIComponent(g.id)}&limit=6`)).data.bets); } catch { /* ignore */ }

  $('#spinBtn').addEventListener('click', async () => {
    const btn = $('#spinBtn');
    const bet = Number(selectedBet);
    if (!Number.isFinite(bet) || bet < 10 || bet > 5000) { toast('বেট ১০ থেকে ৫০০০ টাকার মধ্যে হতে হবে', 'error'); return; }
    btn.disabled = true;
    $('#stageResult').innerHTML = `<div class="reel-window spinning" id="reelWindow">${[0, 1, 2, 3, 4].map(() => `<div class="reel-cell">${REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)]}</div>`).join('')}</div>`;
    const spinTimer = setInterval(() => { $$('#reelWindow .reel-cell').forEach((c) => { c.textContent = REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)]; }); }, 90);
    try {
      await new Promise((r) => setTimeout(r, 750));
      const r = (await api('/demo/spin', { method: 'POST', body: { gameId: g.id, betAmount: bet } })).data;
      clearInterval(spinTimer);
      const win = r.round.winAmount > 0;
      const cells = [0, 1, 2, 3, 4].map((i) => {
        if (win) { const sym = REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)]; return `<div class="reel-cell win">${i === 2 ? g.icon : sym}</div>`; }
        return `<div class="reel-cell">${REEL_SYMBOLS[Math.floor(Math.random() * REEL_SYMBOLS.length)]}</div>`;
      }).join('');
      $('#stageResult').innerHTML = `<div class="reel-window" id="reelWindow">${cells}</div>
        <div class="result-line mt-2 ${win ? 'green' : 'red'}">${win ? `🏆 WIN ${fmtMoney(r.round.winAmount)} (${r.round.multiplier}x)` : `😔 ${fmtMoney(r.round.betAmount)} হারলেন — আবার চেষ্টা করুন`}</div>
        <div class="small muted">ডেমো ব্যালেন্স: <b class="gold">${fmtMoney(r.balance)}</b> · রাউন্ড ${esc(r.round.roundId)}</div>`;
      updateBalanceChip(r.balance);
      $('#spinStatus').textContent = 'সর্বশেষ রাউন্ড: ' + fmtDate(r.round.createdAt);
      renderRounds((await api(`/bets?gameId=${encodeURIComponent(g.id)}&limit=6`)).data.bets);
      toast(win ? `জিতেছেন ${fmtMoney(r.round.winAmount)}!` : 'ডেমো রাউন্ড সম্পন্ন', win ? 'success' : 'info');
    } catch (e) {
      clearInterval(spinTimer);
      $('#stageResult').innerHTML = '';
      toast(e.message, 'error');
    }
    btn.disabled = false;
  });
}

/* ------------------------------ wallet ------------------------------ */
async function renderWallet() {
  $('#app').innerHTML = shell('wallet', `<div class="loading-screen"><span class="spinner"></span><span>ওয়ালেট লোড হচ্ছে…</span></div>`);
  let d;
  try { d = (await api('/wallet')).data; }
  catch (e) { $('#view').innerHTML = `<div class="empty-state"><div class="big">👛</div><b>ওয়ালেট লোড হয়নি</b>${esc(e.message)}</div>`; return; }
  const s = d.stats;
  const demo = state.meta?.demoMode;
  const methods = ['bKash', 'Nagad', 'Rocket', 'USDT-TRC20', 'Bank Transfer'];
  const view = `
    <div class="page-head"><div><h1>👛 ওয়ালেট <span class="muted" style="font-size:15px;font-weight:500">Wallet</span></h1><p>ব্যালেন্স, ডিপোজিট, উইথড্র ও ট্রানজেকশন হিস্ট্রি — এক জায়গায়।</p></div>
      <div class="row wrap"><a class="btn btn-primary" href="#/deposit">⬇️ Deposit</a><a class="btn btn-violet" href="#/withdraw">⬆️ Withdraw</a><a class="btn" href="#/records">🧾 Records</a><a class="btn" href="#/history">📜 বেট হিস্ট্রি</a></div></div>
    <div class="wallet-grid">
      <div class="col gap-lg">
        <div class="balance-hero">
          <div class="label">উপলব্ধ ব্যালেন্স · Available balance</div>
          <div class="amount" id="walletBalance">${fmtMoney(d.balance)}<small>${esc(d.currency)}</small></div>
          <div class="row gap-sm mt-1"><span class="badge ${demo ? 'badge-demo' : 'badge-green'}">${demo ? 'DEMO BALANCE' : 'LIVE'}</span><span class="badge badge-gold">${esc(state.user?.tier || 'Bronze')} tier</span></div>
          <div class="meta">
            <div>মোট ডিপোজিট<b>${fmtMoney(s.deposits)}</b></div>
            <div>মোট উইথড্র<b>${fmtMoney(s.withdrawals)}</b></div>
            <div>পেন্ডিং উইথড্র<b class="gold">${fmtMoney(s.pendingWithdrawals)}</b></div>
            <div>মোট বেট<b>${fmtMoney(s.totalBet)}</b></div>
          </div>
        </div>
        <div class="card">
          <div class="panel-head"><h3>💳 ডিপোজিট / Deposit</h3><span class="badge">সর্বনিম্ন ${fmtMoney(d.minDeposit, 0)}</span></div>
          ${demo ? `<div class="alert alert-demo mb-2"><span>🧪</span><div><strong>Demo deposit:</strong> ডেমো মোডে ডিপোজিট সঙ্গে সঙ্গে ডেমো ব্যালেন্সে যোগ হয়।</div></div>
          <form id="depositForm" class="col">
            <div class="field"><label>পরিমাণ / Amount (৳)</label>
              <div class="input-group"><span class="prefix">৳</span><input class="input" name="amount" type="number" min="${d.minDeposit}" step="50" placeholder="যেমন 1000" required /></div>
              <div class="quick-amounts">${[500, 1000, 2000, 5000, 10000].map((a) => `<button type="button" class="chip" data-quick="${a}">৳${fmtNum(a)}</button>`).join('')}</div>
            </div>
            <div class="field"><label>মেথড / Method</label><select class="select" name="method">${methods.map((m) => `<option>${m}</option>`).join('')}</select></div>
            <button class="btn btn-primary btn-block" type="submit">⬇️ ডিপোজিট করুন</button>
          </form>` : `<div class="alert mb-2"><span>💳</span><div><strong>লাইভ ডিপোজিট:</strong> bKash / Nagad নাম্বারে Send Money করে TrxID সহ রিকোয়েস্ট পাঠান। অ্যাডমিন যাচাই করলে ব্যালেন্স যোগ হবে। সর্বনিম্ন ${fmtMoney(d.minDeposit, 0)}।</div></div>
          <a class="btn btn-primary btn-block" href="#/deposit">⬇️ ডিপোজিট করুন</a>`}
        </div>
      </div>
      <div class="col gap-lg">
        <div class="card">
          <div class="panel-head"><h3>🏦 উইথড্র / Withdraw</h3><span class="badge badge-amber">Admin approval</span></div>
          <p class="muted small" style="margin:0 0 10px">উইথড্র রিকোয়েস্ট করলে পরিমাণ সঙ্গে সঙ্গে হোল্ড হয়; অ্যাডমিন অনুমোদন করলে পেআউট সম্পন্ন হয়, রিজেক্ট করলে ব্যালেন্সে ফেরত যায়। সর্বোচ্চ ${fmtMoney(d.maxWithdraw, 0)}।</p>
          <form id="withdrawForm" class="col">
            <div class="field"><label>পরিমাণ / Amount (৳)</label>
              <div class="input-group"><span class="prefix">৳</span><input class="input" name="amount" type="number" min="100" max="${d.maxWithdraw}" step="50" placeholder="যেমন 500" required /></div>
            </div>
            <div class="field"><label>মেথড / Method</label><select class="select" name="method">${methods.map((m) => `<option>${m}</option>`).join('')}</select></div>
            <button class="btn btn-violet btn-block" type="submit">⬆️ উইথড্র রিকোয়েস্ট</button>
          </form>
        </div>
        <div class="card">
          <div class="panel-head"><h3>🧾 সর্বশেষ ট্রানজেকশন</h3><span class="muted small">${d.transactions.length} টি</span></div>
          <div class="col gap-sm" id="walletTxns">
            ${d.transactions.length ? d.transactions.slice(0, 10).map(txnRow).join('') : `<span class="muted small">কোনো ট্রানজেকশন নেই।</span>`}
          </div>
        </div>
      </div>
    </div>`;
  $('#app').innerHTML = shell('wallet', view);

  $$('[data-quick]').forEach((b) => b.addEventListener('click', () => { $('#depositForm').amount.value = b.dataset.quick; }));
  $('#depositForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> প্রসেস হচ্ছে…';
    try {
      const r = (await api('/wallet/deposit', { method: 'POST', body: { amount: Number(fd.get('amount')), method: fd.get('method') } })).data;
      toast(`ডিপোজিট সফল: ${fmtMoney(r.transaction.amount)} (ডেমো)`, 'success');
      await renderWallet(); updateBalanceChip(r.balance);
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '⬇️ ডিপোজিট করুন'; }
  });
  $('#withdrawForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const btn = e.target.querySelector('button[type=submit]');
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> পাঠানো হচ্ছে…';
    try {
      const r = (await api('/wallet/withdraw', { method: 'POST', body: { amount: Number(fd.get('amount')), method: fd.get('method') } })).data;
      toast(`উইথড্র রিকোয়েস্ট তৈরি হয়েছে (${r.transaction.id}) — অ্যাডমিন অনুমোদনের অপেক্ষায়`, 'success');
      await renderWallet(); updateBalanceChip(r.balance);
    } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '⬆️ উইথড্র রিকোয়েস্ট'; }
  });
}

function txnRow(t) {
  const meta = TXN_LABEL[t.type] || { en: t.type, bn: t.type, icon: '•' };
  const sign = ['deposit', 'win', 'bonus', 'vip_reward', 'vip_gift'].includes(t.type) ? '+' : '−';
  const statusBadge = t.status === 'pending' ? '<span class="badge badge-amber">PENDING</span>' : t.status === 'rejected' ? '<span class="badge badge-red">REJECTED</span>' : '<span class="badge badge-green">COMPLETED</span>';
  return `<div class="row between" style="gap:10px">
    <div class="row" style="gap:10px;min-width:0">
      <span class="txn-icon txn-${esc(t.type)}">${meta.icon}</span>
      <div style="min-width:0">
        <div style="font-weight:700;font-size:13px">${esc(meta.en)} · ${esc(meta.bn)} ${t.demo ? '<span class="badge badge-demo" style="font-size:9.5px;padding:1px 6px">DEMO</span>' : ''}</div>
        <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.method || '')} · ${esc(t.ref || t.id)} · ${esc(fmtDate(t.createdAt))}</div>
      </div>
    </div>
    <div class="text-right nowrap"><div style="font-weight:800;font-size:13.5px" class="${['deposit', 'win', 'bonus', 'vip_reward', 'vip_gift'].includes(t.type) ? 'green' : t.type === 'withdrawal' ? 'red' : ''}">${sign}${fmtMoney(t.amount)}</div><div class="mt-1">${statusBadge}</div></div>
  </div>`;
}

/* ------------------------------ history ------------------------------ */
async function renderHistory() {
  $('#app').innerHTML = shell('history', `<div class="loading-screen"><span class="spinner"></span><span>হিস্ট্রি লোড হচ্ছে…</span></div>`);
  let d;
  try { d = (await api('/bets?limit=200')).data; }
  catch (e) { $('#view').innerHTML = `<div class="empty-state"><div class="big">📜</div><b>হিস্ট্রি লোড হয়নি</b>${esc(e.message)}</div>`; return; }
  const s = d.stats;
  const cats = d.categories || [];
  const view = `
    <div class="page-head"><div><h1>📜 বেট হিস্ট্রি <span class="muted" style="font-size:15px;font-weight:500">Bet / Play History</span></h1><p>আপনার সব ডেমো রাউন্ড, বেট ও জেতার হিসাব।</p></div></div>
    <div class="stat-grid mb-2">
      <div class="stat-card" style="--accent:#7c5cff"><span class="icon">🎲</span><div class="label">মোট রাউন্ড</div><div class="value">${fmtNum(s.rounds)}</div><div class="foot">Total rounds played</div></div>
      <div class="stat-card" style="--accent:#22d3ee"><span class="icon">💵</span><div class="label">মোট বেট</div><div class="value">${fmtMoney(s.totalBet)}</div><div class="foot">Total wagered</div></div>
      <div class="stat-card" style="--accent:#22c55e"><span class="icon">🏆</span><div class="label">মোট উইন</div><div class="value">${fmtMoney(s.totalWin)}</div><div class="foot">Total won</div></div>
      <div class="stat-card" style="--accent:#f5b942"><span class="icon">📈</span><div class="label">নেট ফলাফল</div><div class="value ${s.totalWin - s.totalBet >= 0 ? 'green' : 'red'}">${s.totalWin - s.totalBet >= 0 ? '+' : '−'}${fmtMoney(Math.abs(s.totalWin - s.totalBet))}</div><div class="foot">Win − Bet (house GGR ${fmtMoney(s.ggr)})</div></div>
    </div>
    <div class="card">
      <div class="panel-head"><h3>রাউন্ড তালিকা</h3><div class="chip-scroll" id="histCats">
        <button class="chip active" data-hcat="all">সব</button>
        ${cats.filter((c) => c.id !== 'all').map((c) => `<button class="chip" data-hcat="${c.id}">${c.icon} ${esc(c.label)}</button>`).join('')}
      </div></div>
      <div class="table-wrap"><table class="table" id="betsTable">
        <thead><tr><th>সময়</th><th>গেম</th><th>ক্যাটাগরি</th><th class="text-right">বেট</th><th class="text-right">উইন</th><th class="text-right">মাল্টিপ্লায়ার</th><th class="text-right">নেট</th></tr></thead>
        <tbody></tbody>
      </table></div>
      <div class="small muted mt-1" id="betsFoot"></div>
    </div>`;
  $('#app').innerHTML = shell('history', view);

  const draw = (cat) => {
    const rows = d.bets.filter((b) => cat === 'all' || b.category === cat);
    const tb = $('#betsTable tbody');
    if (!rows.length) { tb.innerHTML = `<tr><td colspan="7" class="empty">এই ক্যাটাগরিতে কোনো রাউন্ড নেই। লবিতে গিয়ে খেলে দেখুন!</td></tr>`; }
    else {
      tb.innerHTML = rows.slice(0, 120).map((b) => {
        const c = catLabel(b.category);
        const net = b.winAmount - b.betAmount;
        return `<tr>
          <td class="nowrap muted">${esc(fmtDate(b.createdAt))}</td>
          <td><div style="font-weight:700">${esc(b.gameName)}</div><div class="muted small">${esc(b.provider)} · ${esc(b.roundId)}</div></td>
          <td class="nowrap">${c.icon} ${esc(c.label)}</td>
          <td class="text-right nowrap">${fmtMoney(b.betAmount)}</td>
          <td class="text-right nowrap ${b.winAmount > 0 ? 'green' : 'muted'}">${b.winAmount > 0 ? fmtMoney(b.winAmount) : '—'}</td>
          <td class="text-right nowrap">${b.multiplier > 0 ? `<span class="badge badge-gold">${b.multiplier}x</span>` : '<span class="muted">—</span>'}</td>
          <td class="text-right nowrap ${net >= 0 ? 'green' : 'red'}" style="font-weight:700">${net >= 0 ? '+' : '−'}${fmtMoney(Math.abs(net))}</td>
        </tr>`;
      }).join('');
    }
    $('#betsFoot').textContent = `${rows.length} টি রাউন্ড দেখানো হচ্ছে (সর্বোচ্চ ১২০টি) · সব ডেটা ডেমো`;
  };
  draw('all');
  $$('#histCats .chip').forEach((b) => b.addEventListener('click', () => {
    $$('#histCats .chip').forEach((x) => x.classList.toggle('active', x === b));
    draw(b.dataset.hcat);
  }));
}

/* ------------------------------ profile (Baji9-style Member Center) ------------------------------ */
const PF_ICON_PATHS = {
  rewards: '<path d="M8 4h8v4a4 4 0 0 1-8 0V4Z"/><path d="M8 5H5v1.5A3.5 3.5 0 0 0 8.5 10"/><path d="M16 5h3v1.5A3.5 3.5 0 0 1 15.5 10"/><path d="M12 12v4"/><path d="M8.5 20h7"/><path d="M10 16h4l.6 4H9.4L10 16Z"/>',
  bet: '<rect x="4" y="4" width="16" height="16" rx="3.2"/><circle cx="9" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="9" r="1" fill="currentColor" stroke="none"/><circle cx="9" cy="15" r="1" fill="currentColor" stroke="none"/><circle cx="15" cy="15" r="1" fill="currentColor" stroke="none"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  pnl: '<path d="M6 3h12v18l-2-1.4L14 21l-2-1.4L10 21l-2-1.4L6 21V3Z"/><path d="M12 7v8"/><path d="M14.3 9c0-1.1-1-1.8-2.3-1.8S9.7 7.9 9.7 9c0 2.3 4.6 1 4.6 3.4 0 1.1-1 1.8-2.3 1.8s-2.3-.7-2.3-1.8"/>',
  dep: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1"/><path d="M12 9v6"/><path d="M9.5 12.5 12 15l2.5-2.5"/>',
  wd: '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4V3h6v1"/><path d="M12 15V9"/><path d="M9.5 11.5 12 9l2.5 2.5"/>',
  txn: '<rect x="3" y="6" width="18" height="13" rx="3"/><path d="M3 10.5h18"/><path d="M7 15h4"/><circle cx="17" cy="15" r="1.2" fill="currentColor" stroke="none"/>',
  account: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="10" r="3"/><path d="M6.8 18.2a6.5 6.5 0 0 1 10.4 0"/>',
  security: '<path d="M12 3 5 6v5c0 4.6 3 8.4 7 10 4-1.6 7-5.4 7-10V6l-7-3Z"/><path d="M9.2 12.2l2 2 3.6-3.8"/>',
  invite: '<circle cx="10" cy="8" r="3.2"/><path d="M4 20a6 6 0 0 1 12 0"/><path d="M19 8v6"/><path d="M16 11h6"/>',
  mission: '<rect x="4" y="9" width="16" height="11" rx="2"/><path d="M3 9h18"/><path d="M12 9v11"/><path d="M12 9C10.5 6 7 5.5 6.5 7.5 6.1 9 9 9 12 9Zm0 0c1.5-3 5-3.5 5.5-1.5C17.9 9 15 9 12 9Z"/>',
  rebate: '<path d="M9 3h6l-1.5 3h-3L9 3Z"/><path d="M7.5 6h9l1.8 5.5a6 6 0 1 1-12.6 0L7.5 6Z"/><path d="M9.5 14l5-4"/><circle cx="9.8" cy="14.5" r=".9" fill="currentColor" stroke="none"/><circle cx="14.2" cy="11" r=".9" fill="currentColor" stroke="none"/>',
  message: '<circle cx="12" cy="12" r="4"/><path d="M16 8v5a3 3 0 0 0 6 0v-1a10 10 0 1 0-4 8"/>',
  vipstar: '<circle cx="12" cy="9.5" r="6"/><path d="M12 6.4l1 2 2.2.3-1.6 1.6.4 2.2-2-1-2 1 .4-2.2-1.6-1.6 2.2-.3 1-2Z"/><path d="M8.6 14.8 7 21l5-2 5 2-1.6-6.2"/>',
  suggestion: '<path d="M4 5h16v11H9.5L5 19.5V16H4V5Z"/><path d="M12 7.2l1.1 2.2 2.4.3-1.7 1.7.4 2.4-2.2-1.1-2.2 1.1.4-2.4-1.7-1.7 2.4-.3L12 7.2Z"/>',
  service: '<path d="M4.5 13v-1.5a7.5 7.5 0 0 1 15 0V13"/><rect x="3" y="12.5" width="4" height="6" rx="1.6"/><rect x="17" y="12.5" width="4" height="6" rx="1.6"/><path d="M19 18.5a3 3 0 0 1-3 2.5h-2.5"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.3a2.6 2.6 0 1 1 3.8 2.3c-.9.5-1.3 1-1.3 2"/><circle cx="12" cy="16.8" r=".9" fill="currentColor" stroke="none"/>',
  logout: '<path d="M10 4H5v16h5"/><path d="M14 8l4 4-4 4"/><path d="M18 12H9"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  shield: '<path d="M12 3 5 6v5c0 4.6 3 8.4 7 10 4-1.6 7-5.4 7-10V6l-7-3Z"/><path d="M9.2 12.2l2 2 3.6-3.8"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-4"/><path d="M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.9 4"/><path d="M20 20v-4h-4"/>',
  check: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12.2l2.4 2.4 4.6-5"/>',
  chevron: '<path d="M9 5l7 7-7 7"/>',
};
const pfSvg = (name, cls = '') => `<svg class="pf-svg ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PF_ICON_PATHS[name] || ''}</svg>`;
const pfYmd = (iso) => {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '—';
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
};
const pfSheetHead = (title, sub = '') => `<div class="bw-sheet-grip" aria-hidden="true"></div>
  <div class="bw-sheet-head"><h3>${title}${sub ? ` <span>${sub}</span>` : ''}</h3><button class="bw-sheet-close" type="button" data-bw-close aria-label="Close">✕</button></div>`;
function pfMountSheet(html) {
  const root = document.getElementById('bwSheetRoot');
  if (!root) return null;
  root.innerHTML = `<div class="bw-sheet-backdrop" data-bw-backdrop="1"><div class="bw-sheet pf-sheet" role="dialog" aria-modal="true">${html}</div></div>`;
  document.documentElement.style.overflow = 'hidden';
  return root.querySelector('.pf-sheet');
}
const pfStatusChip = (v) => {
  const s = String(v || '—').toLowerCase();
  const cls = ['verified', 'active', 'completed'].includes(s) ? 'ok' : ['blocked', 'rejected'].includes(s) ? 'bad' : 'warn';
  return `<span class="pf-chip ${cls}">${esc(v || '—')}</span>`;
};
const pfSheetLoading = (text = 'লোড হচ্ছে…') => `<div class="pf-sheet-loading"><span class="spinner"></span><span>${esc(text)}</span></div>`;

async function openProfileSheet(kind, data) {
  const { p, s, fav, promos = [] } = data;

  if (kind === 'account') {
    const rows = [
      ['Player ID', `<span class="mono">${esc(p.id)}</span> <button class="pf-mini-copy" type="button" data-bw-copy="${esc(p.id)}" aria-label="Copy player ID">${pfSvg('copy')}</button>`],
      ['Nickname', esc(p.name)],
      ['Username', `@${esc(p.username)}`],
      ['Email', esc(p.email || '—')],
      ['Phone', esc(p.phone || '—')],
      ['Tier', `<span class="pf-chip gold">${esc(p.tier || 'Member')}</span>`],
      ['Status', pfStatusChip(p.status)],
      ['KYC', pfStatusChip(p.kyc)],
      ['Joined', esc(pfYmd(p.joinedAt))],
      ['Last active', esc(timeAgo(p.lastActiveAt))],
      ['Favorite category', fav ? `${fav.icon} ${esc(fav.label)}` : '—'],
      ['Balance', `<b class="gold">${fmtMoney(p.balance)}</b>`],
    ];
    pfMountSheet(`${pfSheetHead('My Account', 'Account details')}
      <div class="pf-acct-head">
        <span class="pf-avatar pf-avatar-sm" style="background:${avatarBg(p.avatarHue)}"><span>${esc(initials(p.name))}</span></span>
        <div class="pf-acct-id"><b>${esc(p.name)}</b><small>@${esc(p.username)} · ${esc(p.tier || 'Member')} tier</small></div>
      </div>
      <div class="pf-kv-list">${rows.map(([k, v]) => `<div class="pf-kv"><span>${k}</span><b>${v}</b></div>`).join('')}</div>
      <div class="pf-sheet-actions">
        <a class="btn btn-primary btn-sm" href="#/wallet" data-bw-close>👛 Wallet</a>
        <a class="btn btn-sm" href="#/history" data-bw-close>📜 Bet History</a>
        <a class="btn btn-sm" href="#/promotions" data-bw-close>🎁 Promotions</a>
      </div>
      <p class="bw-sheet-note" style="margin:10px 0 0">🧪 Demo account — প্রোফাইল এডিটিং ও পাসওয়ার্ড পরিবর্তন এই ডেমোতে সক্রিয় নয়।</p>`);
    return;
  }

  if (kind === 'bank') {
    pfMountSheet(`${pfSheetHead('Bank Account', 'Payment methods')}
      <p class="bw-sheet-note">ডিপোজিট ও উইথড্রর জন্য চালু পেমেন্ট মেথড ও তাদের একাউন্ট তথ্য। নাম্বার কপি করে পেমেন্ট অ্যাপে ব্যবহার করুন।</p>
      <div id="pfBankBody">${pfSheetLoading()}</div>`);
    try {
      const [mRes, rRes] = await Promise.all([
        api('/payment-methods').catch(() => ({ data: { methods: [] } })),
        api('/payments/records?type=withdrawal&limit=50').catch(() => ({ data: { records: [] } })),
      ]);
      const body = document.getElementById('pfBankBody');
      if (!body) return;
      const methods = mRes?.data?.methods || [];
      const recs = rRes?.data?.records || [];
      const accounts = [];
      recs.forEach((r) => {
        if (r.accountNumber && !accounts.some((a) => a.accountNumber === r.accountNumber && a.method === r.method)) {
          accounts.push({ method: r.method, accountNumber: r.accountNumber, at: r.createdAt });
        }
      });
      body.innerHTML = `
        ${methods.length ? `<div class="pf-bank-list">${methods.map((m) => `
          <div class="pf-bank-card">
            <div class="pf-bank-top">
              <span class="pf-bank-ico" style="--pm:${esc(m.color || '#7c5cff')}">${esc(m.icon || '💳')}</span>
              <div class="pf-bank-name"><b>${esc(m.name)}</b><small>${esc(m.nameBn || '')}${m.accountType ? ' · ' + esc(m.accountType) : ''}</small></div>
              ${m.bonusPercent ? `<span class="pf-chip ok">+${m.bonusPercent}% bonus</span>` : ''}
            </div>
            <div class="pf-bank-num"><code>${esc(m.accountNumber || '—')}</code>${m.accountNumber ? `<button class="pf-mini-copy" type="button" data-bw-copy="${esc(m.accountNumber)}" aria-label="Copy account number">${pfSvg('copy')}</button>` : ''}</div>
            <div class="pf-bank-meta">
              <span>Min ${fmtMoney(m.minAmount, 0)}</span><span>Max ${fmtMoney(m.maxAmount, 0)}</span><span>Fee ${m.feePercent || 0}%</span>
            </div>
            ${m.instructions ? `<div class="muted small" style="margin-top:6px">${esc(m.instructions)}</div>` : ''}
          </div>`).join('')}</div>` : `<div class="pf-empty">এই মুহূর্তে কোনো পেমেন্ট মেথড চালু নেই।</div>`}
        ${accounts.length ? `<div class="pf-sec-title">আপনার আগের payout একাউন্ট</div>
          <div class="pf-bank-list">${accounts.slice(0, 4).map((a) => `<div class="pf-bank-card pf-bank-saved"><div class="pf-bank-top"><span class="pf-bank-ico" style="--pm:#22c55e">🏦</span><div class="pf-bank-name"><b>${esc(a.method || 'Account')}</b><small>${esc(fmtDate(a.at))}</small></div></div><div class="pf-bank-num"><code>${esc(a.accountNumber)}</code><button class="pf-mini-copy" type="button" data-bw-copy="${esc(a.accountNumber)}" aria-label="Copy saved account">${pfSvg('copy')}</button></div></div>`).join('')}</div>` : ''}
        <div class="pf-sheet-actions">
          <a class="btn btn-primary btn-sm" href="#/deposit" data-bw-close>⬇️ Deposit</a>
          <a class="btn btn-violet btn-sm" href="#/withdraw" data-bw-close>⬆️ Withdraw</a>
          <a class="btn btn-sm" href="#/records" data-bw-close>🧾 Records</a>
        </div>
        <p class="bw-sheet-note" style="margin:10px 0 0">🧪 ডেমো পেমেন্ট তথ্য — কোনো আসল একাউন্ট নয়।</p>`;
    } catch (e) {
      const body = document.getElementById('pfBankBody');
      if (body) body.innerHTML = `<div class="pf-empty">লোড করা যায়নি: ${esc(e.message)}</div>`;
    }
    return;
  }

  if (kind === 'pnl') {
    pfMountSheet(`${pfSheetHead('Profit And Loss', 'Client-side summary')}
      <p class="bw-sheet-note">আপনার ডেমো বেট ও ট্রানজেকশন থেকে হিসাব করা সারসংক্ষেপ।</p>
      <div id="pfPnlBody">${pfSheetLoading()}</div>`);
    try {
      const betsData = (await api('/bets?limit=300')).data;
      const body = document.getElementById('pfPnlBody');
      if (!body) return;
      const bets = betsData.bets || [];
      const cats = {};
      bets.forEach((b) => {
        const k = b.category || 'other';
        if (!cats[k]) cats[k] = { bet: 0, win: 0, rounds: 0 };
        cats[k].bet += Number(b.betAmount || 0);
        cats[k].win += Number(b.winAmount || 0);
        cats[k].rounds += 1;
      });
      const net = s.totalWin - s.totalBet;
      const netDep = s.deposits - s.withdrawals;
      const avgBet = s.rounds ? s.totalBet / s.rounds : 0;
      const catRows = Object.entries(cats).sort((a, b) => (b[1].bet - a[1].bet)).map(([id, v]) => {
        const c = catLabel(id);
        const cn = v.win - v.bet;
        return `<div class="pf-kv"><span>${c.icon} ${esc(c.label)} <small class="muted">· ${fmtNum(v.rounds)} round${v.rounds === 1 ? '' : 's'}</small></span><b class="${cn >= 0 ? 'green' : 'red'}">${cn >= 0 ? '+' : '−'}${fmtMoney(Math.abs(cn))}</b></div>`;
      }).join('');
      body.innerHTML = `
        <div class="pf-pnl-hero ${net >= 0 ? 'up' : 'down'}">
          <small>Net gaming result · উইন − বেট</small>
          <b>${net >= 0 ? '+' : '−'}${fmtMoney(Math.abs(net))}</b>
          <span>${s.rounds} rounds played · GGR ${fmtMoney(s.ggr)}</span>
        </div>
        <div class="pf-kv-list">
          <div class="pf-kv"><span>Total bet / মোট বেট</span><b>${fmtMoney(s.totalBet)}</b></div>
          <div class="pf-kv"><span>Total win / মোট উইন</span><b class="green">${fmtMoney(s.totalWin)}</b></div>
          <div class="pf-kv"><span>Average bet per round</span><b>${fmtMoney(avgBet)}</b></div>
          <div class="pf-kv"><span>Deposits (completed)</span><b class="green">+${fmtMoney(s.deposits)}</b></div>
          <div class="pf-kv"><span>Withdrawals (completed)</span><b class="red">−${fmtMoney(s.withdrawals)}</b></div>
          <div class="pf-kv"><span>Pending withdrawals</span><b class="gold">${fmtMoney(s.pendingWithdrawals)}</b></div>
          <div class="pf-kv"><span>Net deposited (completed)</span><b class="${netDep >= 0 ? 'green' : 'red'}">${netDep >= 0 ? '+' : '−'}${fmtMoney(Math.abs(netDep))}</b></div>
        </div>
        ${catRows ? `<div class="pf-sec-title">By category <span>${bets.length >= 300 ? 'last 300 rounds' : fmtNum(bets.length) + ' rounds'}</span></div><div class="pf-kv-list">${catRows}</div>` : ''}
        <p class="bw-sheet-note" style="margin:10px 0 0">🧪 ডেমো ডেটা থেকে ক্লায়েন্ট-সাইড হিসাব; কোনো আসল লাভ-ক্ষতি নয়।</p>`;
    } catch (e) {
      const body = document.getElementById('pfPnlBody');
      if (body) body.innerHTML = `<div class="pf-empty">লোড করা যায়নি: ${esc(e.message)}</div>`;
    }
    return;
  }

  if (kind === 'rewards') {
    pfMountSheet(`${pfSheetHead('My Rewards', 'Promotions & bonuses')}
      <p class="bw-sheet-note">চলমান প্রমোশন ও আপনার ক্লেইম স্ট্যাটাস। বোনাস ক্লেইম করলে ডেমো ব্যালেন্সে যোগ হয়।</p>
      <div id="pfRewardsBody">${pfSheetLoading()}</div>`);
    try {
      const list = (await api('/promotions')).data || promos;
      const body = document.getElementById('pfRewardsBody');
      if (!body) return;
      const unclaimed = list.filter((x) => !x.claimed).length;
      const claimed = list.filter((x) => x.claimed).length;
      body.innerHTML = `
        <div class="pf-mini-stats">
          <div><b>${list.length}</b><small>Active offers</small></div>
          <div><b class="gold">${unclaimed}</b><small>Unclaimed</small></div>
          <div><b class="green">${claimed}</b><small>Claimed</small></div>
        </div>
        ${list.length ? `<div class="pf-reward-list">${list.map((x) => `
          <div class="pf-reward-card ${x.claimed ? 'is-claimed' : ''}">
            <span class="pf-reward-ico">${esc(x.icon || '🎁')}</span>
            <div class="pf-reward-txt"><b>${esc(x.title)}</b><small>${esc(x.titleBn || x.desc || '')}</small>
              <div class="pf-reward-tags"><span class="pf-chip gold">Bonus ${fmtMoney(x.bonus, 0)}</span><span class="pf-chip">Wagering ${x.wagering || 0}x</span></div>
            </div>
            <span class="pf-chip ${x.claimed ? 'ok' : 'gold'}">${x.claimed ? '✓ Claimed' : 'Available'}</span>
          </div>`).join('')}</div>` : `<div class="pf-empty">এই মুহূর্তে কোনো প্রমোশন নেই।</div>`}
        <div class="pf-sheet-actions">
          <a class="btn btn-primary btn-sm" href="#/promotions" data-bw-close>🎁 সব প্রমোশন দেখুন</a>
        </div>
        <p class="bw-sheet-note" style="margin:10px 0 0">🧪 সব অফার ও বোনাস ডেমো ডেটা।</p>`;
    } catch (e) {
      const body = document.getElementById('pfRewardsBody');
      if (body) body.innerHTML = `<div class="pf-empty">লোড করা যায়নি: ${esc(e.message)}</div>`;
    }
    return;
  }

  if (kind === 'messages') {
    const anns = (state.meta?.announcements || []).filter((a) => a.active !== false);
    pfMountSheet(`${pfSheetHead('Internal Message', 'Announcements')}
      <p class="bw-sheet-note">অ্যাপের চলমান ঘোষণা ও নোটিশ।</p>
      ${anns.length ? `<div class="pf-msg-list">${anns.map((a) => `
        <div class="pf-msg-card">
          <span class="pf-msg-ico">${pfSvg('message')}</span>
          <div><b>${esc(a.messageBn || a.message || '')}</b>${a.messageBn && a.message ? `<small>${esc(a.message)}</small>` : ''}</div>
        </div>`).join('')}</div>` : `<div class="pf-empty">${pfSvg('message')}<b>কোনো নতুন বার্তা নেই</b><span>নতুন ঘোষণা এলে এখানে দেখা যাবে।</span></div>`}
      <p class="bw-sheet-note" style="margin:10px 0 0">ঘোষণা অ্যাডমিন প্যানেল থেকে পরিচালিত হয়।</p>`);
    return;
  }

  if (kind === 'security') {
    pfMountSheet(`${pfSheetHead('Security Center', 'Account protection')}
      <div class="pf-acct-head">
        <span class="pf-sec-ico">${pfSvg('security')}</span>
        <div class="pf-acct-id"><b>${esc(p.name)}</b><small>@${esc(p.username)} · ID ${esc(p.id)}</small></div>
        ${pfStatusChip(p.status)}
      </div>
      <div class="pf-kv-list">
        <div class="pf-kv"><span>KYC verification</span><b>${pfStatusChip(p.kyc)}</b></div>
        <div class="pf-kv"><span>Last active</span><b>${esc(timeAgo(p.lastActiveAt))}</b></div>
        <div class="pf-kv"><span>Joined</span><b>${esc(fmtDate(p.joinedAt))}</b></div>
        <div class="pf-kv"><span>Session protection</span><b><span class="pf-chip ok">HttpOnly + Bearer</span></b></div>
      </div>
      <div class="pf-tip-card">
        <b>${pfSvg('shield')} নিরাপত্তা টিপস</b>
        <ul>
          <li>পাসওয়ার্ড ও OTP কারো সাথে শেয়ার করবেন না।</li>
          <li>সন্দেহজনক লিংক বা অ্যাপ থেকে লগইন এড়িয়ে চলুন।</li>
          <li>সন্দেহ হলে সঙ্গে সঙ্গে সাপোর্টে যোগাযোগ করুন।</li>
        </ul>
      </div>
      <div class="bw-channel-list">
        <button class="bw-channel" type="button" data-bw-toast="🔐 পাসওয়ার্ড পরিবর্তন — শীঘ্রই আসছে। সহায়তার জন্য সাপোর্টে যোগাযোগ করুন।"><span class="ch-ico">🔑</span><span class="ch-txt"><b>Change Password</b><small>শীঘ্রই আসছে · Coming soon</small></span><span class="ch-arrow">›</span></button>
        <button class="bw-channel" type="button" data-bw-toast="🛡️ Two-factor authentication — শীঘ্রই আসছে।"><span class="ch-ico">📱</span><span class="ch-txt"><b>Two-Factor Authentication</b><small>শীঘ্রই আসছে · Coming soon</small></span><span class="ch-arrow">›</span></button>
        <button class="bw-channel" type="button" data-bw-open="support"><span class="ch-ico">🎧</span><span class="ch-txt"><b>Contact Support 24/7</b><small>সহায়তা ও নিরাপত্তা টিম</small></span><span class="ch-arrow">›</span></button>
      </div>
      <p class="bw-sheet-note" style="margin:10px 0 0">Agsoft secret key কখনো ব্রাউজারে পাঠানো হয় না — শুধু সার্ভার ব্যবহার করে।</p>`);
    return;
  }

  if (kind === 'mission') {
    pfMountSheet(`${pfSheetHead('Mission', 'Coming soon')}
      <div class="pf-soon">
        <span class="pf-soon-ico">${pfSvg('mission')}</span>
        <b>মিশন সেন্টার শীঘ্রই আসছে</b>
        <p>দৈনিক ও সাপ্তাহিক মিশন, প্রগ্রেস ট্র্যাকিং ও রিওয়ার্ড এই ডেমোতে এখনো চালু হয়নি। ততক্ষণ আপনার খেলার সারসংক্ষেপ দেখুন।</p>
      </div>
      <div class="pf-mini-stats">
        <div><b>${fmtNum(s.rounds)}</b><small>Rounds played</small></div>
        <div><b>${fmtMoney(s.totalBet)}</b><small>Total wagered</small></div>
        <div><b>${fmtMoney(s.totalWin)}</b><small>Total won</small></div>
      </div>
      <div class="pf-sheet-actions">
        <a class="btn btn-primary btn-sm" href="#/lobby" data-bw-close>🎮 খেলতে যান</a>
        <a class="btn btn-sm" href="#/promotions" data-bw-close>🎁 প্রমোশন</a>
      </div>`);
    return;
  }

  if (kind === 'rebate') {
    pfMountSheet(`${pfSheetHead('Rebate', 'Coming soon')}
      <div class="pf-soon">
        <span class="pf-soon-ico">${pfSvg('rebate')}</span>
        <b>রিবেট প্রোগ্রাম শীঘ্রই আসছে</b>
        <p>আপনার মোট বেটের ওপর রিবেট ক্যাশব্যাক এই ডেমোতে এখনো সক্রিয় নয়। চালু হলে এখানেই হিসাব দেখা যাবে।</p>
      </div>
      <div class="pf-kv-list">
        <div class="pf-kv"><span>Total wagered / মোট বেট</span><b>${fmtMoney(s.totalBet)}</b></div>
        <div class="pf-kv"><span>Rounds played</span><b>${fmtNum(s.rounds)}</b></div>
        <div class="pf-kv"><span>Rebate status</span><b><span class="pf-chip warn">Not active yet</span></b></div>
      </div>
      <div class="pf-sheet-actions">
        <a class="btn btn-primary btn-sm" href="#/promotions" data-bw-close>🎁 চলমান অফার দেখুন</a>
        <button class="btn btn-sm" type="button" data-bw-open="support">🎧 Support</button>
      </div>`);
    return;
  }

  if (kind === 'suggestion') {
    pfMountSheet(`${pfSheetHead('Suggestion', 'Feedback')}
      <p class="bw-sheet-note">আপনার মতামত আমাদের উন্নতিতে সাহায্য করে। নিচে লিখে ইমেইল ক্লায়েন্টে পাঠান।</p>
      <form id="pfSuggestionForm" class="col pf-form">
        <div class="field"><label>বিষয় / Topic</label>
          <select class="select" name="topic"><option>General</option><option>Deposit</option><option>Withdrawal</option><option>Game</option><option>Security</option><option>Other</option></select>
        </div>
        <div class="field"><label>আপনার বার্তা / Message</label>
          <textarea class="input" name="message" rows="4" placeholder="আপনার মতামত বা সমস্যা লিখুন…" required></textarea>
        </div>
        <button class="btn btn-primary btn-block" type="submit">✉️ ইমেইলে পাঠান</button>
      </form>
      <div class="pf-sheet-actions">
        <button class="btn btn-sm" type="button" data-bw-copy="support@bigwin1cr.demo">📋 support@bigwin1cr.demo</button>
        <button class="btn btn-sm" type="button" data-bw-open="support">🎧 Customer Service</button>
      </div>
      <p class="bw-sheet-note" style="margin:10px 0 0">🧪 ডেমো: কোনো ইন-অ্যাপ ফিডব্যাক এন্ডপয়েন্ট নেই — মেসেজটি আপনার ইমেইল ক্লায়েন্টে খুলবে।</p>`);
    const form = document.getElementById('pfSuggestionForm');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const msg = String(fd.get('message') || '').trim();
      if (!msg) { toast('অনুগ্রহ করে আপনার বার্তা লিখুন', 'error'); return; }
      const topic = String(fd.get('topic') || 'General');
      const subject = encodeURIComponent(`[BigWin1CR Suggestion] ${topic}`);
      const body = encodeURIComponent(`${msg}\n\n— ${p.name} (@${p.username}) · ID ${p.id}`);
      window.location.href = `mailto:support@bigwin1cr.demo?subject=${subject}&body=${body}`;
      toast('ইমেইল ক্লায়েন্ট খোলা হচ্ছে… (ডেমো)', 'info');
    });
    return;
  }

  if (kind === 'help') {
    const faqs = [
      ['কীভাবে ডিপোজিট করব?', 'Deposit পেজে পেমেন্ট মেথড বেছে নিন, অ্যামাউন্ট দিন ও রিকোয়েস্ট পাঠান। ডেমোতে রিকোয়েস্ট PENDING থাকে এবং অ্যাডমিন অনুমোদনের পর ব্যালেন্সে যোগ হয়।', '#/deposit'],
      ['উইথড্র কত সময় নেয়?', 'উইথড্র রিকোয়েস্ট করলে অ্যামাউন্ট সঙ্গে সঙ্গে হোল্ড হয়। অ্যাডমিন অনুমোদন করলে পেআউট সম্পন্ন হয়, রিজেক্ট করলে ব্যালেন্সে ফেরত যায়।', '#/withdraw'],
      ['আমার ব্যালেন্স কি আসল?', 'এই অ্যাপ এখন DEMO মোডে চলছে — ব্যালেন্স, বেট, ডিপোজিট ও উইথড্র সবই সিমুলেটেড, কোনো আসল টাকা নয়।', ''],
      ['রেকর্ড কোথায় দেখব?', 'Deposit Record, Withdrawal Record ও Transaction History সব পেমেন্ট রেকর্ডস পেজে পাবেন; Bet History আলাদা পেজে।', '#/records'],
      ['কীভাবে সাপোর্টে যোগাযোগ করব?', 'Customer Service আইকনে ট্যাপ করুন — লাইভ চ্যাট, Telegram ও ইমেইল চ্যানেলের তথ্য পাবেন।', ''],
    ];
    pfMountSheet(`${pfSheetHead('Help Center', 'FAQ')}
      <p class="bw-sheet-note">সাধারণ প্রশ্নের উত্তর ও দ্রুত লিংক।</p>
      <div class="pf-faq-list">
        ${faqs.map(([q, a, href]) => `<details class="pf-faq"><summary>${esc(q)}<span>+</span></summary><p>${esc(a)}${href ? ` <a href="${href}" data-bw-close>দেখুন →</a>` : ''}</p></details>`).join('')}
      </div>
      <div class="pf-sheet-actions">
        <button class="btn btn-primary btn-sm" type="button" data-bw-open="support">🎧 Customer Service 24/7</button>
        <button class="btn btn-sm" type="button" data-pf-sheet="suggestion">💬 Suggestion</button>
      </div>`);
    document.querySelectorAll('#bwSheetRoot [data-pf-sheet]').forEach((b) => b.addEventListener('click', () => openProfileSheet(b.dataset.pfSheet, data)));
    return;
  }
}

async function renderProfile() {
  $('#app').innerHTML = shell('profile', `<div class="loading-screen"><span class="spinner"></span><span>Member Center লোড হচ্ছে…</span></div>`);
  let d, promos = [];
  try {
    const [prof, promoRes, vipRes] = await Promise.all([
      api('/profile'),
      api('/promotions').catch(() => null),
      api('/vip').catch(() => null),
    ]);
    d = prof.data;
    promos = promoRes?.data || [];
    var vipPlayer = vipRes?.data?.player || null;
  } catch (e) {
    $('#view').innerHTML = `<div class="empty-state"><div class="big">👤</div><b>প্রোফাইল লোড হয়নি</b>${esc(e.message)}</div>`;
    return;
  }
  const p = d.player, s = d.stats;
  const brandLogo = state.meta?.brand?.logo || '/img/home/brand-logo.webp';
  const fav = d.favoriteCategory ? catLabel(d.favoriteCategory) : null;
  const announcements = (state.meta?.announcements || []).filter((a) => a.active !== false);
  const rewardsCount = promos.filter((x) => !x.claimed).length;
  const msgCount = announcements.length;
  const levelCode = String(vipPlayer?.levelCode || '').trim();
  const tierLabel = levelCode ? `VIP${levelCode.replace(/^V/i, '')}` : (/^vip/i.test(String(p.tier || '')) ? p.tier : `VIP ${p.tier || 'Member'}`);
  const balText = Number(p.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const ribbonLabel = 'Member';

  const items = [
    { label: 'My Rewards', icon: 'rewards', sheet: 'rewards', badge: rewardsCount },
    { label: 'Bet History', icon: 'bet', href: '#/history' },
    { label: 'Profit And Loss', icon: 'pnl', sheet: 'pnl' },
    { label: 'Deposit Record', icon: 'dep', href: '#/records?type=deposit' },
    { label: 'Withdrawal Record', icon: 'wd', href: '#/records?type=withdrawal' },
    { label: 'Transaction History', icon: 'txn', href: '#/records' },
    { label: 'My Account', icon: 'account', sheet: 'account' },
    { label: 'Security Center', icon: 'security', sheet: 'security' },
    { label: 'Invite Friends', icon: 'invite', open: 'agent' },
    { label: 'Mission', icon: 'mission', sheet: 'mission' },
    { label: 'Rebate', icon: 'rebate', sheet: 'rebate' },
    { label: 'Internal Message', icon: 'message', sheet: 'messages', badge: msgCount },
    { label: 'Suggestion', icon: 'suggestion', sheet: 'suggestion' },
    { label: 'Customer Service', icon: 'service', open: 'support' },
    { label: 'Help Center', icon: 'help', sheet: 'help' },
    { label: 'Logout', icon: 'logout', logout: true, cls: 'pf-item-danger' },
  ];
  const itemInner = (it) => `<span class="pf-ico">${pfSvg(it.icon)}${it.badge > 0 ? `<span class="pf-badge">${it.badge > 999 ? '999+' : it.badge}</span>` : ''}</span><span class="pf-label">${it.label}</span>`;
  const itemHtml = (it) => {
    if (it.href) return `<a class="pf-item" href="${it.href}">${itemInner(it)}</a>`;
    if (it.open) return `<button class="pf-item" type="button" data-bw-open="${it.open}">${itemInner(it)}</button>`;
    if (it.logout) return `<button class="pf-item pf-item-danger" type="button" data-bw-logout="1">${itemInner(it)}</button>`;
    return `<button class="pf-item" type="button" data-pf-sheet="${it.sheet}">${itemInner(it)}</button>`;
  };

  const view = `
    <div class="pf-wrap">
      <section class="pf-hero" aria-label="Profile card">
        <div class="pf-card">
          <svg class="pf-crown" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="76" fill="none" stroke="currentColor" stroke-width="9"/><circle cx="100" cy="100" r="62" fill="currentColor" opacity=".2"/><path d="M100 42l15 31 34 5-25 24 6 34-30-16-30 16 6-34-25-24 34-5 15-31Z" fill="currentColor"/><path d="M76 112l12-24 12 15 12-15 12 24Z" fill="#ffffff" opacity=".55"/></svg>
          <button class="pf-ribbon" type="button" data-pf-sheet="account" aria-label="Account status">
            ${pfSvg('check')}<span>${ribbonLabel}</span>${pfSvg('chevron')}
          </button>
          <div class="pf-card-top">
            <div class="pf-avatar" style="background:${avatarBg(p.avatarHue ?? 220)}">
              <span>${esc(initials(p.name))}</span>
            </div>
            <div class="pf-id">
              <span class="pf-vip">${pfSvg('vipstar')}<b>${esc(tierLabel)}</b></span>
              <div class="pf-name-row">
                <b class="pf-username">${esc(p.username)}</b>
                <button class="pf-copy" type="button" data-bw-copy="${esc(p.username)}" aria-label="Copy username">${pfSvg('copy')}</button>
              </div>
              <div class="pf-meta"><span>Nickname:</span> ${esc(p.name)}</div>
              <div class="pf-meta"><span>Joined:</span> ${esc(pfYmd(p.joinedAt))}</div>
            </div>
          </div>
          <div class="pf-card-bottom">
            <div class="pf-balance-row">
              <div class="pf-balance-wrap">
                <span class="pf-balance-cap">Total Balance</span>
                <div class="pf-balance"><span class="pf-cur">৳</span><span id="pfBalanceAmt">${balText}</span></div>
              </div>
              <button class="pf-refresh" id="pfRefresh" type="button" aria-label="Refresh balance">${pfSvg('refresh')}</button>
            </div>
            <div class="pf-actions">
              <a class="pf-act pf-act-primary" href="#/deposit">${pfSvg('dep')}<span>Deposit</span></a>
              <a class="pf-act" href="#/withdraw">${pfSvg('wd')}<span>Withdrawal</span></a>
              <button class="pf-act" type="button" data-pf-sheet="bank">${pfSvg('account')}<span>Bank Account</span></button>
            </div>
          </div>
        </div>
      </section>

      <div class="pf-mc-head"><img class="pf-brand-mark" src="${esc(brandLogo)}" alt="BigWin1CR" width="512" height="512" loading="lazy" decoding="async" onerror="this.onerror=null;this.src='/img/home/brand-logo.webp'" /><span class="pf-mc-pill">Member Center</span><i></i></div>
      <section class="pf-grid" aria-label="Member Center">
        ${items.map(itemHtml).join('')}
      </section>
      <p class="pf-foot-note">${state.meta?.demoMode ? '🧪 DEMO account — সব ব্যালেন্স ও রেকর্ড সিমুলেটেড।' : 'BigWin1CR Member Center'}</p>
    </div>`;

  $('#app').innerHTML = shell('profile', view);

  const sheetData = { p, s, d, fav, promos };
  $$('#app [data-pf-sheet]').forEach((btn) => btn.addEventListener('click', () => openProfileSheet(btn.dataset.pfSheet, sheetData)));

  const refreshBtn = $('#pfRefresh');
  refreshBtn?.addEventListener('click', async () => {
    refreshBtn.classList.add('pf-spin');
    try {
      const me = await api('/auth/me');
      if (me?.user) {
        state.user = { ...state.user, ...me.user };
        updateBalanceChip(me.user.balance);
        const el = $('#pfBalanceAmt');
        if (el) el.textContent = Number(me.user.balance || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        toast('ব্যালেন্স আপডেট হয়েছে', 'success');
      }
    } catch (e) {
      toast(e.message || 'রিফ্রেশ ব্যর্থ', 'error');
    } finally {
      setTimeout(() => refreshBtn.classList.remove('pf-spin'), 450);
    }
  });
}

/* ------------------------------ promotions ------------------------------ */
async function renderPromotions() {
  $('#app').innerHTML = shell('promotions', `<div class="loading-screen"><span class="spinner"></span><span>প্রমোশন লোড হচ্ছে…</span></div>`);
  let promos;
  try { promos = (await api('/promotions')).data; }
  catch (e) { $('#view').innerHTML = `<div class="empty-state"><div class="big">🎁</div><b>প্রমোশন লোড হয়নি</b>${esc(e.message)}</div>`; return; }
  const promoArt = ['/img/rewards/promo-banner.webp', '/img/rewards/levelup-gift.webp', '/img/rewards/deposit-bonus.webp', '/img/rewards/weekly-bonus.webp', '/img/rewards/signin-gift.webp', '/img/rewards/refer-earn.webp', '/img/rewards/monthly-cashback.webp'];
  const activeCount = promos.filter((p) => !p.claimed).length;
  const totalBonus = promos.reduce((a, p) => a + (Number(p.bonus) || 0), 0);
  const view = `
    <div class="rw-page">
      <div class="rw-topbar">
        <a class="rw-back" href="#/lobby" aria-label="লবিতে ফিরুন / Back to lobby">‹</a>
        <div class="rw-topbar-title"><h1>প্রমোশন</h1><small>BigWin1CR Promotions</small></div>
        <span class="rw-topbar-pill"><b>${activeCount}</b> ACTIVE</span>
      </div>
      <div class="rw-promo-hero">
        <img class="rw-promo-hero-art" src="/img/rewards/promo-banner.webp" alt="Promotions artwork" />
        <div class="rw-promo-hero-inner">
          <span class="rw-eyebrow">PROMOTIONS &amp; BONUSES</span>
          <h1>প্রিমিয়াম <span class="g">প্রমোশন</span></h1>
          <p>ডেমো বোনাস অফার — ক্লেইম করলে ডেমো ব্যালেন্সে বোনাস যোগ হবে (সর্বোচ্চ ৳১,০০০ প্রতি অফার, ডেমো ক্যাপ)।</p>
          <div class="rw-promo-hero-stats">
            <span>${activeCount} টি সক্রিয় অফার</span>
            <span>মোট ৳${fmtMoney(totalBonus, 0)} বোনাস</span>
            <span>DEMO</span>
          </div>
        </div>
      </div>
      <div class="rw-promo-grid">
        ${promos.map((p, i) => `<article class="rw-promo-card ${p.claimed ? 'is-claimed' : ''}">
          <div class="rw-promo-top">
            <img class="rw-promo-art" src="${promoArt[i % promoArt.length]}" alt="${esc(p.title)} artwork" loading="lazy" />
            <div class="rw-promo-titles">
              <h3>${esc(p.title)}</h3>
              <div class="bn">${esc(p.titleBn)}</div>
            </div>
            <span class="rw-promo-badge ${p.claimed ? 'claimed' : ''}">${p.claimed ? '✓ CLAIMED' : 'ACTIVE'}</span>
          </div>
          <div class="rw-promo-amount">৳${fmtMoney(p.bonus, 0)} <small>বোনাস</small></div>
          <p class="rw-promo-desc">${esc(p.desc)}</p>
          <p class="rw-promo-desc-bn">${esc(p.descBn)}</p>
          <div class="rw-promo-meta">
            <span class="rw-chip violet">Wagering ${p.wagering}x</span>
            <span class="rw-chip gold">DEMO</span>
          </div>
          <div class="rw-promo-foot">
            <button class="rw-btn ${p.claimed ? '' : 'rw-btn-gold'}" data-claim="${esc(p.id)}" ${p.claimed ? 'disabled' : ''}>${p.claimed ? '✓ Claimed' : 'বোনাস ক্লেইম করুন'}</button>
          </div>
        </article>`).join('')}
      </div>
      <div class="rw-note" style="margin-top:12px"><span class="ico">ℹ</span><div><b>Demo promotions:</b> সব অফার, বোনাস ও শর্ত ডেমো ডেটা। আসল প্রমোশন ক্যাম্পেইন Agsoft merchant admin (${esc(state.meta?.nodeLabel || 'admin')} সংক্রান্ত নয়) থেকে পরিচালিত হবে।</div></div>
    </div>`;
  $('#app').innerHTML = shell('promotions', view);
  $$('[data-claim]').forEach((btn) => btn.addEventListener('click', async () => {
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try {
      const r = (await api(`/promotions/${btn.dataset.claim}/claim`, { method: 'POST' })).data;
      toast(`বোনাস যোগ হয়েছে: ${fmtMoney(r.claim.amount)} (ডেমো)`, 'success');
      updateBalanceChip(r.balance);
      await renderPromotions();
    } catch (e) { toast(e.message, 'error'); btn.disabled = false; btn.textContent = 'বোনাস ক্লেইম করুন'; }
  }));
}

/* ------------------------------ render ------------------------------ */
function renderMaintenance() {
  const msg = state.meta?.maintenanceMessage || 'আমরা কিছু উন্নয়নের কাজ করছি। শীঘ্রই ফিরে আসছি!';
  $('#app').innerHTML = `<div class="maintenance-page">
    <div class="maintenance-card">
      <div class="maintenance-icon">🚧</div>
      <h1>Under Maintenance</h1>
      <p class="muted">সাইটে রক্ষণাবেক্ষণ চলছে / Site is under maintenance</p>
      <div class="alert alert-warn mt-2"><span>🛠️</span><div>${esc(msg)}</div></div>
      <button class="btn btn-primary btn-lg mt-2" id="maintRetry">🔄 আবার চেষ্টা করুন</button>
    </div>
  </div>`;
  $('#maintRetry')?.addEventListener('click', async () => { await loadMeta(); await render(); });
}

async function render() {
  const route = parseHash();
  state.route = route;
  // Route-scoped shell theme: light profile only, restore dark chrome on other routes.
  document.querySelector('.bw-shell')?.classList.toggle('bw-profile-route', route.name === 'profile');
  if (!state.meta) await loadMeta();
  if (state.meta?.maintenance) { renderMaintenance(); return; }

  if (!state.token || !state.user) {
    if (route.name !== 'login') { history.replaceState(null, '', '#/login'); }
    renderLogin();
    return;
  }
  if (route.name === 'login') { history.replaceState(null, '', '#/lobby'); return renderLobby(); }
  try {
    if (route.name === 'lobby') return await renderLobby();
    if (route.name === 'provider') return await renderProvider(route.slug);
    if (route.name === 'game') return await renderGame(route.id);
    if (route.name === 'wallet') return await renderWallet();
    if (route.name === 'history') return await renderHistory();
    if (route.name === 'profile') return await renderProfile();
    if (route.name === 'promotions') return await renderPromotions();
    if (route.name === 'bonuses') return await renderBonuses(bonusCtx);
    if (route.name === 'vip') return await renderVipPage(vipCtx);
    if (['deposit', 'withdraw', 'records'].includes(route.name)) return await renderPayPage(route.name, { shell, state, api, toast, modal, esc, fmtMoney, fmtNum, fmtDate, navigate, updateBalanceChip, query: route.query || {} });
    return await renderLobby();
  } catch (e) {
    if (e.status === 401) {
      state.token = null; state.user = null; localStorage.removeItem('ag_token');
      toast('সেশন শেষ — আবার লগইন করুন', 'error');
      navigate('#/login');
      return;
    }
    if (e.code === 'player_blocked') {
      state.token = null; state.user = null; localStorage.removeItem('ag_token');
      $('#app').innerHTML = `<div class="login-wrap"><section class="login-panel" style="grid-column:1/-1"><div class="login-card text-center"><div style="font-size:52px">🚫</div><h1>অ্যাকাউন্ট ব্লক করা হয়েছে</h1><p class="lead">আপনার অ্যাকাউন্টটি অ্যাডমিন কর্তৃক ব্লক করা হয়েছে। সহায়তার জন্য সাপোর্টে যোগাযোগ করুন।</p><a class="btn btn-primary btn-lg" href="#/login">← লগইন পেজে ফিরুন</a></div></section></div>`;
      return;
    }
    toast(e.message || 'কিছু ভুল হয়েছে', 'error');
    $('#view').innerHTML = `<div class="empty-state"><div class="big">⚠️</div><b>কিছু ভুল হয়েছে</b>${esc(e.message || '')}</div>`;
  }
}

/* ------------------------------ bonuses context ------------------------------ */
const bonusCtx = {
  state, api, toast, modal, esc, fmtMoney, fmtNum, fmtDate, navigate, updateBalanceChip,
  shell: (active, content) => shell(active, content),
};

/* ------------------------------ home context (shared with home.js) ------------------------------ */
const homeCtx = {
  state, api, toast, modal, esc, fmtMoney, fmtNum, fmtDate, navigate, catLabel, providerMeta,
  PROVIDER_FALLBACK, BADGE_CLASS, avatarBg, initials,
  reload: () => render(),
};
const vipCtx = { state, api, toast, modal, esc, fmtMoney, fmtNum, fmtDate, navigate, updateBalanceChip, shell };

/* ------------------------------ PWA service worker ------------------------------ */
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      reg.update().catch(() => {});
    }).catch((err) => {
      console.warn('Service worker registration failed', err);
    });
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
  });
}

boot();
