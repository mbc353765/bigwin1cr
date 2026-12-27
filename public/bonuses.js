/* ============================================================
   BigWin1CR — LV666-style Bonuses & Rewards (player module)
   Hash route: #/bonuses  (tabs: overview / sign-in / my bonuses / refer)
   Own styles live in /bonuses.css (scoped .bn-*). Demo-labelled.
   ============================================================ */

const PROGRAM_META = {
  first_deposit: { icon: '🎁', tone: 'gold', en: 'First Deposit Bonus', bn: 'প্রথম ডিপোজিট বোনাস' },
  deposit: { icon: '💎', tone: 'violet', en: 'Deposit Bonus', bn: 'ডিপোজিট বোনাস (রিলোড)' },
  daily_deposit: { icon: '⚡', tone: 'cyan', en: 'Daily Deposit Bonus', bn: 'ডেইলি ডিপোজিট বোনাস' },
  referral: { icon: '🤝', tone: 'green', en: 'Referral Bonus', bn: 'রেফারেল বোনাস' },
  signin: { icon: '📅', tone: 'pink', en: 'Daily Sign-in', bn: 'ডেইলি সাইন-ইন বোনাস' },
  manual: { icon: '🎫', tone: 'violet', en: 'Manual Bonus', bn: 'ম্যানুয়াল বোনাস' },
};

const TABS = [
  { id: 'overview', icon: '🎁', bn: 'বোনাস', en: 'Bonuses' },
  { id: 'signin', icon: '📅', bn: 'ডেইলি সাইন-ইন', en: 'Daily Sign-in' },
  { id: 'grants', icon: '🎫', bn: 'আমার বোনাস', en: 'My Bonuses' },
  { id: 'referral', icon: '🤝', bn: 'রেফার ও আর্ন', en: 'Refer & Earn' },
];

const $ = (sel, root = document) => root.querySelector(sel);
let activeTab = 'overview';
let lastData = null;

const bnEsc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const bnMoney = (n, d = 0) => '৳' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const bnNum = (n) => Number(n || 0).toLocaleString('en-US');
const bnDay = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};
const bnDateTime = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
const daysLeft = (iso) => {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (!Number.isFinite(ms)) return null;
  if (ms <= 0) return 0;
  return Math.ceil(ms / 86400000);
};

async function copyText(text, okMsg, ctx) {
  try {
    if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
    else {
      const ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove();
    }
    ctx.toast(okMsg || 'কপি হয়েছে ✅', 'success');
  } catch {
    ctx.toast('কপি করা যায়নি — ম্যানুয়ালি কপি করুন', 'error');
  }
}

function statusLabel(g) {
  if (g.status === 'active') return { cls: 'is-active', bn: 'চলমান', en: 'ACTIVE' };
  if (g.status === 'completed') return { cls: 'is-done', bn: 'সম্পন্ন', en: 'COMPLETED' };
  return { cls: 'is-expired', bn: 'মেয়াদোত্তীর্ণ', en: 'EXPIRED' };
}

function overviewCard(program, data, ctx) {
  const meta = PROGRAM_META[program.id] || { icon: '🎁', tone: 'gold', en: program.name, bn: program.nameBn };
  const elig = data.eligibility?.[program.id] || {};
  const { esc, fmtMoney } = ctx;
  let headline = '';
  let sub = '';
  let terms = [];
  let stateBadge = '';
  let cta = '';

  if (program.id === 'first_deposit') {
    headline = `${program.percent}%`;
    sub = `প্রথম ডিপোজিটে · সর্বোচ্চ ${fmtMoney(program.max, 0)}`;
    terms = [`মিন. ডিপোজিট ${fmtMoney(program.minDeposit, 0)}`, `টার্নওভার ${program.turnoverX}x`, `মেয়াদ ${program.validDays} দিন`];
    if (!program.enabled) stateBadge = '<span class="bn-state is-off">⛔ বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="bn-state is-ok">✅ আপনি যোগ্য / Eligible</span>';
    else stateBadge = '<span class="bn-state is-used">✔ ইতিমধ্যে ব্যবহৃত / Used</span>';
    cta = elig.eligible
      ? '<a class="bn-btn bn-btn-gold" href="#/deposit">⬇️ ডিপোজিট করুন</a>'
      : `<button class="bn-btn" type="button" disabled>${program.enabled ? 'ইতিমধ্যে ব্যবহৃত' : 'বন্ধ'}</button>`;
  } else if (program.id === 'deposit') {
    headline = `${program.percent}%`;
    sub = `প্রতিটি পরবর্তী ডিপোজিটে · সর্বোচ্চ ${fmtMoney(program.max, 0)}`;
    terms = [`মিন. ডিপোজিট ${fmtMoney(program.minDeposit, 0)}`, `টার্নওভার ${program.turnoverX}x`, `মেয়াদ ${program.validDays} দিন`];
    if (!program.enabled) stateBadge = '<span class="bn-state is-off">⛔ বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="bn-state is-ok">✅ রিলোড ডিপোজিটে প্রযোজ্য</span>';
    else stateBadge = '<span class="bn-state">ℹ️ প্রথম ডিপোজিটের পর প্রযোজ্য</span>';
    cta = program.enabled
      ? '<a class="bn-btn bn-btn-violet" href="#/deposit">⬇️ রিলোড ডিপোজিট</a>'
      : '<button class="bn-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'daily_deposit') {
    headline = `${program.percent}%`;
    sub = `দিনে একবার · সর্বোচ্চ ${fmtMoney(program.max, 0)}`;
    terms = [`মিন. ডিপোজিট ${fmtMoney(program.minDeposit, 0)}`, `টার্নওভার ${program.turnoverX}x`, 'দিনে ১ বার'];
    if (!program.enabled) stateBadge = '<span class="bn-state is-off">⛔ বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="bn-state is-ok">✅ আজ ক্লেইমযোগ্য / Available today</span>';
    else stateBadge = '<span class="bn-state is-used">✔ আজ ক্লেইম হয়েছে / Claimed today</span>';
    cta = program.enabled
      ? `<a class="bn-btn bn-btn-cyan" href="#/deposit">${elig.eligible ? '⚡ আজ ডিপোজিট করুন' : 'আবার ডিপোজিট'}</a>`
      : '<button class="bn-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'referral') {
    headline = fmtMoney(program.reward, 0);
    sub = `প্রতি সক্রিয় বন্ধু · বন্ধুর ডিপোজিট ≥ ${fmtMoney(program.minFriendDeposit, 0)}`;
    terms = [`টার্নওভার ${program.turnoverX}x`, `মেয়াদ ${program.validDays} দিন`, `দৈনিক সীমা ${program.maxReferralsPerDay}`];
    stateBadge = program.enabled
      ? `<span class="bn-state is-ok">✅ ${bnNum(data.referral?.friends?.length || 0)} বন্ধু যুক্ত · মোট আয় ${fmtMoney(data.referral?.totalEarned || 0, 0)}</span>`
      : '<span class="bn-state is-off">⛔ বন্ধ / Disabled</span>';
    cta = program.enabled
      ? '<button class="bn-btn bn-btn-green" type="button" data-bn-tab="referral">🤝 বন্ধু ইনভাইট করুন</button>'
      : '<button class="bn-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'signin') {
    const rewards = program.rewards || [];
    headline = `${fmtMoney(rewards[0] || 0, 0)}–${fmtMoney(rewards[rewards.length - 1] || 0, 0)}`;
    sub = '৭ দিনের স্ট্রিক · প্রতিদিন বাড়ে';
    terms = ['দিন ৭ শেষে আবার দিন ১', `স্ট্রিক ${data.signin?.streak || 0} দিন 🔥`];
    if (!program.enabled) stateBadge = '<span class="bn-state is-off">⛔ বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = `<span class="bn-state is-ok">🎁 আজ দিন ${data.signin?.todayDay} · ${fmtMoney(data.signin?.todayReward || 0, 0)}</span>`;
    else stateBadge = '<span class="bn-state is-used">✔ আজ ক্লেইমড / Claimed today</span>';
    cta = program.enabled
      ? (elig.eligible
        ? `<button class="bn-btn bn-btn-gold" type="button" data-bn-claim="1">📅 আজ ক্লেইম করুন ${fmtMoney(data.signin?.todayReward || 0, 0)}</button>`
        : '<button class="bn-btn" type="button" disabled>✔ আজ ক্লেইমড — কাল আবার আসুন</button>')
      : '<button class="bn-btn" type="button" disabled>বন্ধ</button>';
  }

  return `<article class="bn-card tone-${meta.tone} ${program.enabled ? '' : 'is-disabled'}" data-program="${esc(program.id)}">
    <div class="bn-card-top">
      <span class="bn-card-ico" aria-hidden="true">${meta.icon}</span>
      <div class="bn-card-titles">
        <h3>${esc(program.nameBn || meta.bn)}</h3>
        <span>${esc(program.name || meta.en)}</span>
      </div>
      <span class="bn-card-chip">${program.enabled ? 'LIVE' : 'OFF'}</span>
    </div>
    <div class="bn-card-headline">${headline}</div>
    <div class="bn-card-sub">${sub}</div>
    <div class="bn-terms">${terms.map((t) => `<span class="bn-term">${esc(t)}</span>`).join('')}</div>
    <div class="bn-card-foot">
      ${stateBadge}
      ${cta}
    </div>
  </article>`;
}

function renderOverview(data, ctx) {
  const programs = data.programs || [];
  const order = ['first_deposit', 'deposit', 'daily_deposit', 'referral', 'signin'];
  const sorted = [...programs].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  const s = data.summary || {};
  return `
    <div class="bn-hero">
      <div class="bn-hero-glow" aria-hidden="true"></div>
      <div class="bn-hero-copy">
        <span class="bn-eyebrow">💰 BONUS CENTER · LV666 STYLE</span>
        <h2>বোনাস ও রিওয়ার্ড <span>Bonuses &amp; Rewards</span></h2>
        <p>ডিপোজিট বোনাস, ডেইলি সাইন-ইন ও রেফারেল রিওয়ার্ড — সব এক জায়গায়। ডিপোজিট অনুমোদনের পর বোনাস স্বয়ংক্রিয়ভাবে ব্যালেন্সে যোগ হয়।</p>
      </div>
      <div class="bn-hero-stats">
        <div><b>${bnMoney(s.activeAmount || 0)}</b><small>চলমান বোনাস / Active</small></div>
        <div><b>${bnNum(s.activeCount || 0)}</b><small>অ্যাক্টিভ গ্রান্ট</small></div>
        <div><b>${bnMoney(s.totalGranted || 0)}</b><small>মোট পাওয়া / Earned</small></div>
      </div>
    </div>
    <div class="bn-sec-head"><h3>🎁 সব বোনাস প্রোগ্রাম <span>All bonus programs</span></h3><span class="bn-demo-chip">🧪 DEMO</span></div>
    <div class="bn-grid">${sorted.map((p) => overviewCard(p, data, ctx)).join('')}</div>
    <div class="bn-note"><span>ℹ️</span><div>বোনাস ক্লেইম করলে টার্নওভার শর্ত (বেটের পরিমাণ) পূরণ করতে হয় এবং নির্দিষ্ট মেয়াদের মধ্যে ব্যবহার করতে হয়। শর্ত ও শতাংশ অ্যাডমিন প্যানেল থেকে নিয়ন্ত্রিত হয়। সবকিছু ডেমো — আসল টাকা নয়।</div></div>`;
}

function renderSignin(data, ctx) {
  const { esc, fmtMoney } = ctx;
  const prog = (data.programs || []).find((p) => p.id === 'signin') || {};
  const s = data.signin || {};
  const calendar = s.calendar || [];
  const canClaim = Boolean(prog.enabled && s.enabled && !s.claimedToday);
  const reward = s.todayReward || 0;
  return `
    <div class="bn-signin-hero">
      <div class="bn-signin-top">
        <div>
          <span class="bn-eyebrow">📅 DAILY CHECK-IN</span>
          <h2>ডেইলি সাইন-ইন বোনাস</h2>
          <p>প্রতিদিন লগইন করে চেক-ইন করুন — স্ট্রিক বাড়লে রিওয়ার্ড বাড়ে। দিন ৭ শেষ হলে আবার দিন ১ থেকে শুরু।</p>
        </div>
        <div class="bn-streak-badge"><span class="flame">🔥</span><b>${bnNum(s.streak || 0)}</b><small>দিনের স্ট্রিক</small></div>
      </div>
      <div class="bn-signin-today">
        <div class="lbl">আজকের রিওয়ার্ড · Today's reward${s.claimedToday ? ' (ক্লেইমড ✓)' : ''}</div>
        <div class="amt">${fmtMoney(reward, 0)}</div>
        <div class="day">দিন ${bnNum(s.todayDay || 1)} / ${bnNum(calendar.length || 7)}</div>
      </div>
      <div class="bn-cal" role="list" aria-label="7 day sign-in calendar">
        ${calendar.map((c) => `<div class="bn-cal-day ${c.state}" role="listitem" data-day="${c.day}">
          <span class="d">দিন ${c.day}</span>
          <span class="ico">${c.claimed ? '✅' : c.isToday ? '🎁' : '🔒'}</span>
          <b>${fmtMoney(c.reward, 0)}</b>
          <small>${c.state === 'claimed-today' ? 'আজ' : c.claimed ? 'পেয়েছেন' : c.isToday ? 'আজ' : 'আসছে'}</small>
        </div>`).join('')}
      </div>
      <button class="bn-btn bn-btn-gold bn-btn-lg bn-btn-block" id="bnSigninClaim" type="button" ${canClaim ? '' : 'disabled'}>
        ${!prog.enabled ? '⛔ সাইন-ইন বোনাস বন্ধ' : s.claimedToday ? '✅ আজ ক্লেইমড — কাল আবার আসুন' : `🎁 আজকের ${fmtMoney(reward, 0)} ক্লেইম করুন`}
      </button>
      <div class="bn-note" style="margin-top:12px"><span>ℹ️</span><div>প্রতিদিন একবার (বাংলাদেশ সময় অনুযায়ী) ক্লেইম করা যায়। একদিন বাদ পড়লে স্ট্রিক রিসেট হয়ে আবার দিন ১ থেকে শুরু হবে।</div></div>
    </div>
    <div class="bn-card bn-signin-rules">
      <h4>📋 ৭ দিনের রিওয়ার্ড তালিকা</h4>
      <div class="bn-reward-strip">
        ${(prog.rewards || []).map((r, i) => `<div class="bn-reward-pill ${s.todayDay === i + 1 ? 'today' : ''}"><small>দিন ${i + 1}</small><b>${fmtMoney(r, 0)}</b></div>`).join('')}
      </div>
      ${(s.recentClaims || []).length ? `<h4 style="margin-top:14px">🕘 সাম্প্রতিক চেক-ইন</h4>
      <div class="bn-mini-list">${s.recentClaims.slice(0, 5).map((c) => `<div class="bn-mini-row"><span>দিন ${c.day} · স্ট্রিক ${c.streak}</span><b class="gold">+${fmtMoney(c.reward, 0)}</b><small>${esc(bnDateTime(c.createdAt))}</small></div>`).join('')}</div>` : ''}
    </div>`;
}

function renderGrants(data, ctx) {
  const { esc, fmtMoney } = ctx;
  const grants = data.grants || [];
  const s = data.summary || {};
  if (!grants.length) {
    return `<div class="bn-empty">
      <div class="big">🎫</div>
      <b>এখনো কোনো বোনাস নেই</b>
      <p>ডিপোজিট করুন বা ডেইলি সাইন-ইন ক্লেইম করুন — আপনার বোনাস ও টার্নওভার প্রগ্রেস এখানে দেখা যাবে।</p>
      <div class="row wrap" style="justify-content:center;gap:8px">
        <a class="bn-btn bn-btn-gold" href="#/deposit">⬇️ ডিপোজিট করুন</a>
        <button class="bn-btn" type="button" data-bn-tab="signin">📅 সাইন-ইন বোনাস</button>
      </div>
    </div>`;
  }
  return `
    <div class="bn-grant-summary">
      <div><small>মোট পাওয়া</small><b>${fmtMoney(s.totalGranted || 0, 2)}</b></div>
      <div><small>চলমান</small><b class="gold">${fmtMoney(s.activeAmount || 0, 2)}</b></div>
      <div><small>মোট গ্রান্ট</small><b>${bnNum(s.totalCount || 0)}</b></div>
    </div>
    <div class="bn-grant-list">
      ${grants.map((g) => {
        const meta = PROGRAM_META[g.program] || { icon: '🎁', tone: 'gold', en: g.programName || g.program, bn: g.programNameBn || g.programName || g.program };
        const st = statusLabel(g);
        const pct = Math.round((Number(g.progress) || 0) * 100);
        const left = daysLeft(g.expiresAt);
        const req = Number(g.turnoverRequired) || 0;
        const done = Number(g.turnoverDone) || 0;
        return `<article class="bn-grant ${st.cls}">
          <div class="bn-grant-head">
            <span class="bn-grant-ico tone-${meta.tone}">${meta.icon}</span>
            <div class="bn-grant-title">
              <b>${esc(meta.bn)} <span>${esc(meta.en)}</span></b>
              <small>${esc(bnDateTime(g.createdAt))} · ${esc(g.ref || g.id)}</small>
            </div>
            <div class="bn-grant-amt">
              <b>+${fmtMoney(g.amount, 2)}</b>
              <span class="bn-badge ${st.cls}">${st.bn} · ${st.en}</span>
            </div>
          </div>
          ${g.note ? `<div class="bn-grant-note">${esc(g.note)}</div>` : ''}
          <div class="bn-turnover">
            <div class="bn-turnover-top">
              <span>টার্নওভার প্রগ্রেস · Turnover</span>
              <b>${req > 0 ? `${fmtMoney(done, 0)} / ${fmtMoney(req, 0)}` : 'শর্ত নেই · No requirement'}</b>
            </div>
            <div class="bn-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${Math.max(req > 0 ? 3 : 100, Math.min(100, pct))}%"></span></div>
            <div class="bn-turnover-foot">
              <span>${req > 0 ? `${pct}% সম্পন্ন${g.status === 'active' ? ` · বাকি ${fmtMoney(g.turnoverRemaining || 0, 0)}` : ''}` : 'সরাসরি ব্যালেন্সে যোগ হয়েছে'}</span>
              <span>${g.status === 'expired' ? `মেয়াদ শেষ ${esc(bnDay(g.expiresAt))}` : `মেয়াদ ${esc(bnDay(g.expiresAt))}${g.status === 'active' && left !== null ? ` (${left} দিন বাকি)` : ''}`}</span>
            </div>
          </div>
        </article>`;
      }).join('')}
    </div>`;
}

function renderReferral(data, ctx) {
  const { esc, fmtMoney } = ctx;
  const r = data.referral || {};
  const prog = (data.programs || []).find((p) => p.id === 'referral') || {};
  const friends = r.friends || [];
  const shareUrl = `${location.origin}${r.link || '/?ref=' + (r.code || '')}`;
  const statusInfo = (st) => st === 'rewarded'
    ? { cls: 'is-done', bn: 'রিওয়ার্ড দেওয়া হয়েছে', en: 'Rewarded' }
    : { cls: 'is-joined', bn: 'যুক্ত হয়েছে', en: 'Joined' };
  return `
    <div class="bn-refer-hero">
      <div class="bn-refer-glow" aria-hidden="true"></div>
      <div class="bn-refer-copy">
        <span class="bn-eyebrow">🤝 REFER &amp; EARN</span>
        <h2>বন্ধু ইনভাইট করুন, <span class="gold">${fmtMoney(prog.reward || r.reward || 0, 0)}</span> পান</h2>
        <p>আপনার রেফারেল কোড শেয়ার করুন। বন্ধু যুক্ত হয়ে কমপক্ষে <b>${fmtMoney(prog.minFriendDeposit || r.minFriendDeposit || 0, 0)}</b> ডিপোজিট করলে (অ্যাডমিন অনুমোদনের পর) আপনি <b>${fmtMoney(prog.reward || r.reward || 0, 0)}</b> বোনাস পাবেন — টার্নওভার ${prog.turnoverX || r.turnoverX || 0}x, মেয়াদ ${prog.validDays || r.validDays || 0} দিন।</p>
      </div>
      <div class="bn-code-box">
        <small>আপনার রেফারেল কোড · Your code</small>
        <div class="bn-code-row">
          <code id="bnRefCode">${esc(r.code || '—')}</code>
          <button class="bn-btn bn-btn-gold bn-btn-sm" type="button" id="bnCopyCode">📋 কপি</button>
        </div>
        <div class="bn-link-row">
          <span title="${esc(shareUrl)}">${esc(shareUrl)}</span>
          <button class="bn-btn bn-btn-sm" type="button" id="bnCopyLink">🔗 লিংক কপি</button>
          <button class="bn-btn bn-btn-sm bn-btn-green" type="button" id="bnShareLink">📤 শেয়ার</button>
        </div>
      </div>
      <div class="bn-refer-stats">
        <div><b>${bnNum(friends.length)}</b><small>মোট বন্ধু / Invited</small></div>
        <div><b class="gold">${bnNum(r.joinedCount || 0)}</b><small>যুক্ত / Joined</small></div>
        <div><b class="green">${bnNum(r.rewardedCount || 0)}</b><small>রিওয়ার্ডেড / Rewarded</small></div>
        <div><b class="green">${fmtMoney(r.totalEarned || 0, 0)}</b><small>মোট আয় / Earned</small></div>
      </div>
    </div>
    ${!r.referredBy && prog.enabled ? `<div class="bn-redeem">
      <div>
        <b>🎟️ রেফারেল কোড আছে?</b>
        <small>বন্ধুর কোড রিডিম করুন — আপনার প্রথম যোগ্য ডিপোজিটে বন্ধু রিওয়ার্ড পাবে।</small>
      </div>
      <form id="bnRedeemForm" class="bn-redeem-form" autocomplete="off">
        <input class="bn-input" id="bnRedeemInput" name="code" placeholder="যেমন BWP001" maxlength="24" aria-label="Referral code" />
        <button class="bn-btn bn-btn-gold" type="submit" id="bnRedeemBtn">রিডিম করুন</button>
      </form>
    </div>` : ''}
    ${r.referredBy ? `<div class="bn-referred-by"><span>🔗</span><div>আপনি রেফারেল কোড <b class="mono">${esc(r.referredBy.code)}</b> দিয়ে যুক্ত হয়েছেন · স্ট্যাটাস: <b>${r.referredBy.status === 'rewarded' ? 'রিওয়ার্ডেড' : 'যুক্ত (প্রথম ডিপোজিটের অপেক্ষায়)'}</b></div></div>` : ''}
    <div class="bn-card bn-friends-card">
      <div class="bn-card-title-row"><h3>👥 আপনার রেফার করা বন্ধুরা <span>Referred friends</span></h3><span class="bn-demo-chip">${friends.length} জন</span></div>
      ${friends.length ? `<div class="bn-friend-list">
        ${friends.map((f) => {
          const st = statusInfo(f.status);
          const initials = String(f.name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
          return `<div class="bn-friend">
            <span class="bn-avatar">${esc(initials)}</span>
            <div class="bn-friend-info">
              <b>${esc(f.name)}</b>
              <small>@${esc(f.username)} · যোগদান ${esc(bnDay(f.joinedAt))}</small>
            </div>
            <div class="bn-friend-right">
              <span class="bn-badge ${st.cls}">${st.bn} · ${st.en}</span>
              ${f.status === 'rewarded' ? `<small class="green">+${fmtMoney(f.rewardAmount || 0, 0)}</small>` : '<small class="muted">প্রথম ডিপোজিট ≥ ৳' + bnNum(prog.minFriendDeposit || r.minFriendDeposit || 0) + '</small>'}
            </div>
          </div>`;
        }).join('')}
      </div>` : `<div class="bn-empty small-empty"><div class="big">🤝</div><b>এখনো কেউ যুক্ত হয়নি</b><p>আপনার কোড শেয়ার করুন — বন্ধু রেজিস্টার/লগইন করে কোড রিডিম করলে এখানে দেখাবে।</p></div>`}
    </div>
    <div class="bn-note"><span>ℹ️</span><div>রেফারেল রিওয়ার্ড বন্ধুর প্রথম যোগ্য ডিপোজিট (≥ ${fmtMoney(prog.minFriendDeposit || 0, 0)}) অ্যাডমিন অনুমোদনের পর স্বয়ংক্রিয়ভাবে আপনার ব্যালেন্সে যোগ হয়। দৈনিক রেফারেল সীমা: ${bnNum(prog.maxReferralsPerDay || 0)} জন।</div></div>`;
}

function renderContent(data, ctx) {
  if (activeTab === 'signin') return renderSignin(data, ctx);
  if (activeTab === 'grants') return renderGrants(data, ctx);
  if (activeTab === 'referral') return renderReferral(data, ctx);
  return renderOverview(data, ctx);
}

function bind(root, data, ctx, rerender) {
  const { api, toast, state, updateBalanceChip } = ctx;
  root.querySelectorAll('[data-bn-tab]').forEach((el) => el.addEventListener('click', () => {
    activeTab = el.dataset.bnTab;
    rerender();
  }));

  const claimBtn = root.querySelector('#bnSigninClaim');
  if (claimBtn) claimBtn.addEventListener('click', async () => {
    if (claimBtn.disabled) return;
    claimBtn.disabled = true;
    const prev = claimBtn.innerHTML;
    claimBtn.innerHTML = '<span class="spinner"></span> ক্লেইম হচ্ছে…';
    try {
      const r = (await api('/bonuses/signin', { method: 'POST', body: {} })).data;
      if (state.user && r.balance !== undefined) state.user.balance = r.balance;
      if (updateBalanceChip && r.balance !== undefined) updateBalanceChip(r.balance);
      toast(`🎉 সাইন-ইন বোনাস +${bnMoney(r.claim.reward)} যোগ হয়েছে (দিন ${r.claim.day}, স্ট্রিক ${r.claim.streak})`, 'success');
      await rerender(true);
    } catch (e) {
      toast(e.message || 'ক্লেইম ব্যর্থ হয়েছে', 'error');
      claimBtn.disabled = false; claimBtn.innerHTML = prev;
    }
  });

  const copyBtn = root.querySelector('#bnCopyCode');
  if (copyBtn) copyBtn.addEventListener('click', () => copyText(data.referral?.code || '', 'রেফারেল কোড কপি হয়েছে ✅', ctx));
  const copyLink = root.querySelector('#bnCopyLink');
  if (copyLink) copyLink.addEventListener('click', () => copyText(`${location.origin}${data.referral?.link || ''}`, 'রেফারেল লিংক কপি হয়েছে ✅', ctx));
  const shareBtn = root.querySelector('#bnShareLink');
  if (shareBtn) shareBtn.addEventListener('click', async () => {
    const url = `${location.origin}${data.referral?.link || ''}`;
    const text = `BigWin1CR-এ যোগ দিন! আমার রেফারেল কোড: ${data.referral?.code || ''} · ${url}`;
    if (navigator.share) {
      try { await navigator.share({ title: 'BigWin1CR Refer & Earn', text, url }); } catch { /* cancelled */ }
    } else copyText(text, 'শেয়ার টেক্সট কপি হয়েছে ✅', ctx);
  });

  const form = root.querySelector('#bnRedeemForm');
  if (form) form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = root.querySelector('#bnRedeemInput');
    const btn = root.querySelector('#bnRedeemBtn');
    const code = String(input?.value || '').trim();
    if (!code) { toast('রেফারেল কোড দিন', 'error'); input?.focus(); return; }
    btn.disabled = true; btn.innerHTML = '<span class="spinner"></span>';
    try {
      await api('/bonuses/referral/redeem', { method: 'POST', body: { code } });
      toast('রেফারেল কোড রিডিম সফল ✅', 'success');
      await rerender(true);
    } catch (err) {
      toast(err.message || 'কোড রিডিম ব্যর্থ', 'error');
      btn.disabled = false; btn.textContent = 'রিডিম করুন';
    }
  });
}

export async function renderBonuses(ctx) {
  const { shell, api, esc } = ctx;
  $('#app').innerHTML = shell('bonuses', `<div class="loading-screen"><span class="spinner"></span><span>বোনাস লোড হচ্ছে… / Loading bonuses…</span></div>`);
  let data;
  try { data = (await api('/bonuses')).data; }
  catch (e) {
    const view = document.getElementById('view');
    if (view) view.innerHTML = `<div class="empty-state"><div class="big">🎁</div><b>বোনাস লোড করা যায়নি</b>${esc(e.message)}<div class="mt-2"><a class="bn-btn bn-btn-gold" href="#/lobby">← লবিতে ফিরুন</a></div></div>`;
    return;
  }
  lastData = data;
  const root = document.getElementById('view');
  const draw = async (refetch = false) => {
    if (refetch) {
      try { data = (await api('/bonuses')).data; lastData = data; } catch (e) { ctx.toast(e.message || 'রিফ্রেশ ব্যর্থ', 'error'); }
    }
    root.innerHTML = `
      <div class="bn-page">
        <div class="bn-page-head">
          <div>
            <a class="bn-back" href="#/lobby">← লবি / Lobby</a>
            <h1>💰 বোনাস <span>Bonuses &amp; Rewards</span></h1>
            <p>প্রথম ডিপোজিট, রিলোড, ডেইলি ডিপোজিট, রেফারেল ও ডেইলি সাইন-ইন — সব LV666-স্টাইল বোনাস এক জায়গায়।</p>
          </div>
          <a class="bn-btn bn-btn-gold bn-head-deposit" href="#/deposit">⬇️ ডিপোজিট</a>
        </div>
        <div class="bn-tabs" role="tablist" aria-label="Bonus sections">
          ${TABS.map((t) => `<button class="bn-tab ${activeTab === t.id ? 'active' : ''}" type="button" role="tab" aria-selected="${activeTab === t.id}" data-bn-tab="${t.id}">
            <span class="ic">${t.icon}</span><span class="tx"><b>${t.bn}</b><small>${t.en}</small></span>
            ${t.id === 'signin' && data.eligibility?.signin?.eligible ? '<i class="dot" aria-label="claimable"></i>' : ''}
          </button>`).join('')}
        </div>
        <div class="bn-body">${renderContent(data, ctx)}</div>
      </div>`;
    bind(root, data, ctx, draw);
  };
  await draw(false);
}
