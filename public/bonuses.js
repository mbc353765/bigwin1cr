/* ============================================================
   BigWin1CR — Premium Bonuses & Rewards (player module)
   Hash route: #/bonuses  (tabs: overview / sign-in / my bonuses / refer)
   Premium styles live in /rewards.css (scoped .rw-*). Demo-labelled.
   ============================================================ */

const PROGRAM_META = {
  first_deposit: { tone: 'gold', en: 'First Deposit Bonus', bn: 'প্রথম ডিপোজিট বোনাস', art: '/img/rewards/levelup-gift.webp' },
  deposit: { tone: 'violet', en: 'Deposit Bonus', bn: 'ডিপোজিট বোনাস (রিলোড)', art: '/img/rewards/deposit-bonus.webp' },
  daily_deposit: { tone: 'cyan', en: 'Daily Deposit Bonus', bn: 'ডেইলি ডিপোজিট বোনাস', art: '/img/rewards/promo-banner.webp' },
  referral: { tone: 'green', en: 'Referral Bonus', bn: 'রেফারেল বোনাস', art: '/img/rewards/refer-earn.webp' },
  signin: { tone: 'pink', en: 'Daily Sign-in', bn: 'ডেইলি সাইন-ইন বোনাস', art: '/img/rewards/signin-gift.webp' },
  manual: { tone: 'violet', en: 'Manual Bonus', bn: 'ম্যানুয়াল বোনাস', art: '/img/rewards/promo-banner.webp' },
};

const TABS = [
  { id: 'overview', bn: 'বোনাস', en: 'Bonuses' },
  { id: 'signin', bn: 'সাইন-ইন', en: 'Daily Sign-in' },
  { id: 'grants', bn: 'আমার বোনাস', en: 'My Bonuses' },
  { id: 'referral', bn: 'রেফার ও আর্ন', en: 'Refer & Earn' },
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
  const meta = PROGRAM_META[program.id] || { tone: 'gold', en: program.name, bn: program.nameBn, art: '/img/rewards/promo-banner.webp' };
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
    if (!program.enabled) stateBadge = '<span class="rw-state is-off">বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="rw-state is-ok">✓ আপনি যোগ্য / Eligible</span>';
    else stateBadge = '<span class="rw-state is-used">✓ ইতিমধ্যে ব্যবহৃত / Used</span>';
    cta = elig.eligible
      ? '<a class="rw-btn rw-btn-gold" href="#/deposit">ডিপোজিট করুন</a>'
      : `<button class="rw-btn" type="button" disabled>${program.enabled ? 'ইতিমধ্যে ব্যবহৃত' : 'বন্ধ'}</button>`;
  } else if (program.id === 'deposit') {
    headline = `${program.percent}%`;
    sub = `প্রতিটি পরবর্তী ডিপোজিটে · সর্বোচ্চ ${fmtMoney(program.max, 0)}`;
    terms = [`মিন. ডিপোজিট ${fmtMoney(program.minDeposit, 0)}`, `টার্নওভার ${program.turnoverX}x`, `মেয়াদ ${program.validDays} দিন`];
    if (!program.enabled) stateBadge = '<span class="rw-state is-off">বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="rw-state is-ok">✓ রিলোড ডিপোজিটে প্রযোজ্য</span>';
    else stateBadge = '<span class="rw-state is-used">প্রথম ডিপোজিটের পর প্রযোজ্য</span>';
    cta = program.enabled
      ? '<a class="rw-btn rw-btn-violet" href="#/deposit">রিলোড ডিপোজিট</a>'
      : '<button class="rw-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'daily_deposit') {
    headline = `${program.percent}%`;
    sub = `দিনে একবার · সর্বোচ্চ ${fmtMoney(program.max, 0)}`;
    terms = [`মিন. ডিপোজিট ${fmtMoney(program.minDeposit, 0)}`, `টার্নওভার ${program.turnoverX}x`, 'দিনে ১ বার'];
    if (!program.enabled) stateBadge = '<span class="rw-state is-off">বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = '<span class="rw-state is-ok">✓ আজ ক্লেইমযোগ্য / Available today</span>';
    else stateBadge = '<span class="rw-state is-used">✓ আজ ক্লেইম হয়েছে / Claimed today</span>';
    cta = program.enabled
      ? `<a class="rw-btn rw-btn-magenta" href="#/deposit">${elig.eligible ? 'আজ ডিপোজিট করুন' : 'আবার ডিপোজিট'}</a>`
      : '<button class="rw-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'referral') {
    headline = fmtMoney(program.reward, 0);
    sub = `প্রতি সক্রিয় বন্ধু · বন্ধুর ডিপোজিট ≥ ${fmtMoney(program.minFriendDeposit, 0)}`;
    terms = [`টার্নওভার ${program.turnoverX}x`, `মেয়াদ ${program.validDays} দিন`, `দৈনিক সীমা ${program.maxReferralsPerDay}`];
    stateBadge = program.enabled
      ? `<span class="rw-state is-ok">✓ ${bnNum(data.referral?.friends?.length || 0)} বন্ধু যুক্ত · মোট আয় ${fmtMoney(data.referral?.totalEarned || 0, 0)}</span>`
      : '<span class="rw-state is-off">বন্ধ / Disabled</span>';
    cta = program.enabled
      ? '<button class="rw-btn rw-btn-magenta" type="button" data-bn-tab="referral">বন্ধু ইনভাইট করুন</button>'
      : '<button class="rw-btn" type="button" disabled>বন্ধ</button>';
  } else if (program.id === 'signin') {
    const rewards = program.rewards || [];
    headline = `${fmtMoney(rewards[0] || 0, 0)}–${fmtMoney(rewards[rewards.length - 1] || 0, 0)}`;
    sub = '৭ দিনের স্ট্রিক · প্রতিদিন বাড়ে';
    terms = ['দিন ৭ শেষে আবার দিন ১', `স্ট্রিক ${data.signin?.streak || 0} দিন`];
    if (!program.enabled) stateBadge = '<span class="rw-state is-off">বন্ধ / Disabled</span>';
    else if (elig.eligible) stateBadge = `<span class="rw-state is-ok">আজ দিন ${data.signin?.todayDay} · ${fmtMoney(data.signin?.todayReward || 0, 0)}</span>`;
    else stateBadge = '<span class="rw-state is-used">✓ আজ ক্লেইমড / Claimed today</span>';
    cta = program.enabled
      ? (elig.eligible
        ? `<button class="rw-btn rw-btn-gold" type="button" data-bn-claim="1">আজ ক্লেইম করুন ${fmtMoney(data.signin?.todayReward || 0, 0)}</button>`
        : '<button class="rw-btn" type="button" disabled>✓ আজ ক্লেইমড — কাল আবার আসুন</button>')
      : '<button class="rw-btn" type="button" disabled>বন্ধ</button>';
  }

  return `<article class="rw-program tone-${meta.tone} ${program.enabled ? '' : 'is-disabled'}" data-program="${esc(program.id)}">
    <div class="rw-program-top">
      <img class="rw-program-art" src="${esc(meta.art)}" alt="${esc(program.nameBn || meta.bn)} artwork" loading="lazy" />
      <div class="rw-program-titles">
        <h3>${esc(program.nameBn || meta.bn)}</h3>
        <span>${esc(program.name || meta.en)}</span>
      </div>
      <span class="rw-program-chip">${program.enabled ? 'ACTIVE' : 'OFF'}</span>
    </div>
    <div class="rw-program-headline">${headline}</div>
    <div class="rw-program-sub">${sub}</div>
    <div class="rw-terms">${terms.map((t) => `<span class="rw-term">${esc(t)}</span>`).join('')}</div>
    <div class="rw-program-foot">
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
    <div class="rw-hero">
      <img class="rw-hero-art" src="/img/rewards/promo-banner.webp" alt="Bonuses and rewards" />
      <div class="rw-hero-inner">
        <span class="rw-eyebrow">BONUS CENTER · BIGWIN1CR</span>
        <h2>বোনাস ও রিওয়ার্ড <span class="g">Rewards</span></h2>
        <p>ডিপোজিট বোনাস, ডেইলি সাইন-ইন ও রেফারেল রিওয়ার্ড — সব এক জায়গায়। ডিপোজিট অনুমোদনের পর বোনাস স্বয়ংক্রিয়ভাবে ব্যালেন্সে যোগ হয়।</p>
        <div class="rw-hero-stats">
          <div><b>${bnMoney(s.activeAmount || 0)}</b><small>চলমান বোনাস / Active</small></div>
          <div><b>${bnNum(s.activeCount || 0)}</b><small>অ্যাক্টিভ গ্রান্ট</small></div>
          <div><b>${bnMoney(s.totalGranted || 0)}</b><small>মোট পাওয়া / Earned</small></div>
        </div>
      </div>
    </div>
    <div class="rw-card-head" style="padding:0 2px">
      <h2 style="font-size:15px">সব বোনাস প্রোগ্রাম <span>All bonus programs</span></h2>
      <span class="rw-chip gold rw-count">PREMIUM</span>
    </div>
    <div class="rw-program-grid">${sorted.map((p) => overviewCard(p, data, ctx)).join('')}</div>
    <div class="rw-note" style="margin-top:12px"><span class="ico">ℹ</span><div>বোনাস ক্লেইম করলে টার্নওভার শর্ত (বেটের পরিমাণ) পূরণ করতে হয় এবং নির্দিষ্ট মেয়াদের মধ্যে ব্যবহার করতে হয়। শর্ত ও শতাংশ অ্যাডমিন প্যানেল থেকে নিয়ন্ত্রিত হয়।</div></div>`;
}

function renderSignin(data, ctx) {
  const { esc, fmtMoney } = ctx;
  const prog = (data.programs || []).find((p) => p.id === 'signin') || {};
  const s = data.signin || {};
  const calendar = s.calendar || [];
  const canClaim = Boolean(prog.enabled && s.enabled && !s.claimedToday);
  const reward = s.todayReward || 0;
  const btnText = !prog.enabled ? 'সাইন-ইন বোনাস বন্ধ' : s.claimedToday ? '✓ আজ ক্লেইমড — কাল আবার আসুন' : `আজকের ${fmtMoney(reward, 0)} ক্লেইম করুন`;
  return `
    <div class="rw-signin-hero">
      <img class="rw-signin-art" src="/img/rewards/signin-gift.webp" alt="Daily sign-in gift" />
      <div class="rw-signin-inner">
        <div class="rw-signin-top">
          <div>
            <span class="rw-eyebrow">DAILY CHECK-IN</span>
            <h2>ডেইলি সাইন-ইন বোনাস</h2>
            <p>প্রতিদিন লগইন করে চেক-ইন করুন — স্ট্রিক বাড়লে রিওয়ার্ড বাড়ে। দিন ৭ শেষ হলে আবার দিন ১ থেকে শুরু।</p>
          </div>
          <div class="rw-streak"><b>${bnNum(s.streak || 0)}</b><small>দিনের স্ট্রিক</small></div>
        </div>
        <div class="rw-today-reward">
          <div class="lbl">আজকের রিওয়ার্ড · Today's reward<b>${s.claimedToday ? 'ক্লেইমড ✓' : `দিন ${bnNum(s.todayDay || 1)} / ${bnNum(calendar.length || 7)}`}</b></div>
          <div class="amt">${fmtMoney(reward, 0)}</div>
        </div>
        <div class="rw-cal" role="list" aria-label="7 day sign-in calendar">
          ${calendar.map((c) => {
    const mark = c.claimed ? '✓' : c.isToday ? '★' : String(c.day);
    const label = c.state === 'claimed-today' ? 'আজ' : c.claimed ? 'পেয়েছেন' : c.isToday ? 'আজ' : 'আসছে';
    return `<div class="rw-cal-day ${esc(c.state || '')} ${c.isToday ? 'is-today' : ''}" role="listitem" data-day="${c.day}">
              <span class="d">দিন ${c.day}</span>
              <span class="mark">${mark}</span>
              <b>${fmtMoney(c.reward, 0)}</b>
              <small>${label}</small>
            </div>`;
  }).join('')}
        </div>
        <button class="rw-btn rw-btn-gold rw-btn-lg rw-btn-block" id="bnSigninClaim" type="button" ${canClaim ? '' : 'disabled'}>${btnText}</button>
      </div>
    </div>
    <div class="rw-card">
      <div class="rw-card-head"><h2>৭ দিনের রিওয়ার্ড তালিকা <span>7-day rewards</span></h2></div>
      <div class="rw-reward-strip">
        ${(prog.rewards || []).map((r, i) => `<div class="rw-reward-pill ${s.todayDay === i + 1 ? 'today' : ''}"><small>দিন ${i + 1}</small><b>${fmtMoney(r, 0)}</b></div>`).join('')}
      </div>
      ${(s.recentClaims || []).length ? `<div class="rw-section-title" style="margin-top:14px"><h3>সাম্প্রতিক চেক-ইন <span>Recent check-ins</span></h3></div>
      <div class="rw-mini-list">${s.recentClaims.slice(0, 5).map((c) => `<div class="rw-mini-row"><span>দিন ${c.day} · স্ট্রিক ${c.streak}</span><b>+${fmtMoney(c.reward, 0)}</b><small>${esc(bnDateTime(c.createdAt))}</small></div>`).join('')}</div>` : ''}
    </div>
    <div class="rw-note"><span class="ico">ℹ</span><div>প্রতিদিন একবার (বাংলাদেশ সময় অনুযায়ী) ক্লেইম করা যায়। একদিন বাদ পড়লে স্ট্রিক রিসেট হয়ে আবার দিন ১ থেকে শুরু হবে।</div></div>`;
}

function renderGrants(data, ctx) {
  const { esc, fmtMoney } = ctx;
  const grants = data.grants || [];
  const s = data.summary || {};
  if (!grants.length) {
    return `<div class="rw-card"><div class="rw-empty">
      <b>এখনো কোনো বোনাস নেই</b>
      <p>ডিপোজিট করুন বা ডেইলি সাইন-ইন ক্লেইম করুন — আপনার বোনাস ও টার্নওভার প্রগ্রেস এখানে দেখা যাবে।</p>
      <div style="display:flex;gap:8px;justify-content:center;flex-wrap:wrap;margin-top:12px">
        <a class="rw-btn rw-btn-gold" href="#/deposit">ডিপোজিট করুন</a>
        <button class="rw-btn" type="button" data-bn-tab="signin">সাইন-ইন বোনাস</button>
      </div>
    </div></div>`;
  }
  return `
    <div class="rw-grant-summary">
      <div><small>মোট পাওয়া</small><b>${fmtMoney(s.totalGranted || 0, 2)}</b></div>
      <div><small>চলমান</small><b class="gold">${fmtMoney(s.activeAmount || 0, 2)}</b></div>
      <div><small>মোট গ্রান্ট</small><b>${bnNum(s.totalCount || 0)}</b></div>
    </div>
    <div class="rw-grant-list">
      ${grants.map((g) => {
    const meta = PROGRAM_META[g.program] || { tone: 'gold', en: g.programName || g.program, bn: g.programNameBn || g.programName || g.program, art: '/img/rewards/promo-banner.webp' };
    const st = statusLabel(g);
    const pct = Math.round((Number(g.progress) || 0) * 100);
    const left = daysLeft(g.expiresAt);
    const req = Number(g.turnoverRequired) || 0;
    const done = Number(g.turnoverDone) || 0;
    const note = String(g.note || '').replace(/^Demo\s+/i, '').replace(/\s*\(demo\)/gi, '').trim();
    return `<article class="rw-grant ${st.cls} tone-${meta.tone}">
          <div class="rw-grant-head">
            <img class="rw-grant-ico" src="${esc(meta.art)}" alt="" loading="lazy" />
            <div class="rw-grant-title">
              <b>${esc(meta.bn)} <span>${esc(meta.en)}</span></b>
              <small>${esc(bnDateTime(g.createdAt))} · ${esc(g.ref || g.id)}</small>
            </div>
            <div class="rw-grant-amt">
              <b>+${fmtMoney(g.amount, 2)}</b>
              <span class="rw-badge ${st.cls}">${st.bn} · ${st.en}</span>
            </div>
          </div>
          ${note ? `<div class="rw-grant-note">${esc(note)}</div>` : ''}
          <div class="rw-turnover">
            <div class="rw-turnover-top">
              <span>টার্নওভার প্রগ্রেস · Turnover</span>
              <b>${req > 0 ? `${fmtMoney(done, 0)} / ${fmtMoney(req, 0)}` : 'শর্ত নেই · No requirement'}</b>
            </div>
            <div class="rw-bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${Math.max(req > 0 ? 3 : 100, Math.min(100, pct))}%"></span></div>
            <div class="rw-turnover-foot">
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
  const rewardAmt = prog.reward || r.reward || 0;
  const minDep = prog.minFriendDeposit || r.minFriendDeposit || 0;
  return `
    <div class="rw-refer-hero">
      <img class="rw-refer-art" src="/img/rewards/refer-earn.webp" alt="Refer and earn gift boxes" />
      <div class="rw-refer-inner">
        <div>
          <span class="rw-eyebrow">REFER &amp; EARN</span>
          <h2>বন্ধু ইনভাইট করুন, <span class="g">${fmtMoney(rewardAmt, 0)}</span> পান</h2>
          <p>আপনার রেফারেল কোড শেয়ার করুন। বন্ধু যুক্ত হয়ে কমপক্ষে <b>${fmtMoney(minDep, 0)}</b> ডিপোজিট করলে (অ্যাডমিন অনুমোদনের পর) আপনি <b>${fmtMoney(rewardAmt, 0)}</b> বোনাস পাবেন — টার্নওভার ${prog.turnoverX || r.turnoverX || 0}x, মেয়াদ ${prog.validDays || r.validDays || 0} দিন।</p>
        </div>
        <div class="rw-code-box">
          <small>আপনার রেফারেল কোড · Your code</small>
          <div class="rw-code-row">
            <code id="bnRefCode">${esc(r.code || '—')}</code>
            <button class="rw-btn rw-btn-gold rw-btn-sm" type="button" id="bnCopyCode">কপি</button>
          </div>
          <div class="rw-link-row">
            <span title="${esc(shareUrl)}">${esc(shareUrl)}</span>
            <button class="rw-btn rw-btn-sm" type="button" id="bnCopyLink">লিংক কপি</button>
            <button class="rw-btn rw-btn-sm rw-btn-magenta" type="button" id="bnShareLink">শেয়ার</button>
          </div>
        </div>
        <div class="rw-refer-stats">
          <div><b>${bnNum(friends.length)}</b><small>মোট বন্ধু / Invited</small></div>
          <div><b class="gold">${bnNum(r.joinedCount || 0)}</b><small>যুক্ত / Joined</small></div>
          <div><b class="green">${bnNum(r.rewardedCount || 0)}</b><small>রিওয়ার্ডেড / Rewarded</small></div>
          <div><b class="green">${fmtMoney(r.totalEarned || 0, 0)}</b><small>মোট আয় / Earned</small></div>
        </div>
      </div>
    </div>
    ${!r.referredBy && prog.enabled ? `<div class="rw-redeem">
      <div>
        <b>রেফারেল কোড আছে?</b>
        <small>বন্ধুর কোড রিডিম করুন — আপনার প্রথম যোগ্য ডিপোজিটে বন্ধু রিওয়ার্ড পাবে।</small>
      </div>
      <form id="bnRedeemForm" class="rw-redeem-form" autocomplete="off">
        <input class="rw-input" id="bnRedeemInput" name="code" placeholder="যেমন BWP001" maxlength="24" aria-label="Referral code" />
        <button class="rw-btn rw-btn-gold" type="submit" id="bnRedeemBtn">রিডিম করুন</button>
      </form>
    </div>` : ''}
    ${r.referredBy ? `<div class="rw-referred-by"><span>●</span><div>আপনি রেফারেল কোড <b class="mono">${esc(r.referredBy.code)}</b> দিয়ে যুক্ত হয়েছেন · স্ট্যাটাস: <b>${r.referredBy.status === 'rewarded' ? 'রিওয়ার্ডেড' : 'যুক্ত (প্রথম ডিপোজিটের অপেক্ষায়)'}</b></div></div>` : ''}
    <div class="rw-card">
      <div class="rw-card-head"><h2>আপনার রেফার করা বন্ধুরা <span>Referred friends</span></h2><span class="rw-chip gold rw-count">${friends.length} জন</span></div>
      ${friends.length ? `<div class="rw-friend-list">
        ${friends.map((f) => {
    const st = statusInfo(f.status);
    const initials = String(f.name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
    return `<div class="rw-friend">
            <span class="rw-avatar">${esc(initials)}</span>
            <div class="rw-friend-info">
              <b>${esc(f.name)}</b>
              <small>@${esc(f.username)} · যোগদান ${esc(bnDay(f.joinedAt))}</small>
            </div>
            <div class="rw-friend-right">
              <span class="rw-badge ${st.cls}">${st.bn} · ${st.en}</span>
              ${f.status === 'rewarded' ? `<small class="green">+${fmtMoney(f.rewardAmount || 0, 0)}</small>` : '<small class="muted">প্রথম ডিপোজিট ≥ ৳' + bnNum(minDep) + '</small>'}
            </div>
          </div>`;
  }).join('')}
      </div>` : `<div class="rw-empty"><b>এখনো কেউ যুক্ত হয়নি</b><p>আপনার কোড শেয়ার করুন — বন্ধু রেজিস্টার/লগইন করে কোড রিডিম করলে এখানে দেখাবে।</p></div>`}
    </div>
    <div class="rw-note"><span class="ico">ℹ</span><div>রেফারেল রিওয়ার্ড বন্ধুর প্রথম যোগ্য ডিপোজিট (≥ ${fmtMoney(minDep, 0)}) অ্যাডমিন অনুমোদনের পর স্বয়ংক্রিয়ভাবে আপনার ব্যালেন্সে যোগ হয়। দৈনিক রেফারেল সীমা: ${bnNum(prog.maxReferralsPerDay || 0)} জন।</div></div>`;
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
  root.querySelectorAll('[data-bn-claim]').forEach((el) => el.addEventListener('click', () => {
    activeTab = 'signin';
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
    if (view) view.innerHTML = `<div class="rw-page"><div class="rw-card rw-error"><div class="big">✦</div><b>বোনাস লোড করা যায়নি</b><div class="rw-muted" style="font-size:12px;margin-top:4px">${esc(e.message)}</div><div style="margin-top:12px"><a class="rw-btn rw-btn-gold" href="#/lobby">লবিতে ফিরুন</a></div></div></div>`;
    return;
  }
  lastData = data;
  const root = document.getElementById('view');
  const draw = async (refetch = false) => {
    if (refetch) {
      try { data = (await api('/bonuses')).data; lastData = data; } catch (e) { ctx.toast(e.message || 'রিফ্রেশ ব্যর্থ', 'error'); }
    }
    root.innerHTML = `
      <div class="rw-page bn-page">
        <div class="rw-topbar">
          <a class="rw-back" href="#/lobby" aria-label="লবি / Lobby">‹</a>
          <div class="rw-topbar-title"><h1>বোনাস</h1><small>Bonuses &amp; Rewards</small></div>
          <a class="rw-btn rw-btn-gold rw-btn-sm" href="#/deposit">ডিপোজিট</a>
        </div>
        <p class="rw-bonus-lead">প্রথম ডিপোজিট, রিলোড, ডেইলি ডিপোজিট, রেফারেল ও ডেইলি সাইন-ইন — সব প্রিমিয়াম বোনাস এক জায়গায়।</p>
        <div class="rw-tabs" role="tablist" aria-label="Bonus sections">
          ${TABS.map((t) => `<button class="rw-tab ${activeTab === t.id ? 'active' : ''}" type="button" role="tab" aria-selected="${activeTab === t.id}" data-bn-tab="${t.id}">
            <span>${t.bn}</span><span class="en">${t.en}</span>
            ${t.id === 'signin' && data.eligibility?.signin?.eligible ? '<i class="rw-tab-badge" aria-label="claimable">1</i>' : ''}
          </button>`).join('')}
        </div>
        <div class="rw-body">${renderContent(data, ctx)}</div>
      </div>`;
    const activeTabEl = root.querySelector('.rw-tab.active');
    if (activeTabEl && typeof activeTabEl.scrollIntoView === 'function') activeTabEl.scrollIntoView({ inline: 'center', block: 'nearest' });
    bind(root, data, ctx, draw);
  };
  await draw(false);
}
