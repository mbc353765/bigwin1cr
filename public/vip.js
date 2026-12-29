/* ============================================================
   BigWin1CR — Premium 10-level VIP player module (#/vip) + lobby chip.
   Tabs: লেভেল আপ বোনাস · সাপ্তাহিক বোনাস · মাসিক বোনাস · VIP টাস্ক
   Data comes from GET /api/vip; claims credit the wallet via
   POST /api/vip/level-gift/claim (alias /api/vip/levelup/claim),
   POST /api/vip/weekly/claim, POST /api/vip/monthly/claim and
   POST /api/vip/tasks/:id/claim.
   Premium styles live in /rewards.css (scoped .rw-*).
   ============================================================ */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const fmt2 = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtMoney = (n, d = 2) => '৳' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
const fmtDay = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
};

let cached = null;
let cachedAt = 0;
let activeTab = 'levelup';
let observerStarted = false;
let scheduled = false;
let badgeCtx = null;
let badgeFetching = false;

/* ------------------------------ VIP badge / chip ------------------------------ */

function paintChips() {
  document.querySelectorAll('[data-vip-chip]').forEach((el) => {
    const st = cached?.status;
    const lv = st?.level;
    el.style.setProperty('--vc', lv?.color || '#f3b25c');
    el.style.setProperty('--vc2', lv?.color2 || '#8a4b0f');
    if (el.dataset.vipChip === 'top') {
      el.innerHTML = `<span class="bw-vip-chip-ico">👑</span><span class="bw-vip-chip-txt">${esc(st ? st.levelCode : 'VIP')}</span>`;
      el.title = st ? `VIP ${st.levelCode} · ${fmtNum(st.points)} pts` : 'VIP';
    } else {
      const next = st && st.nextLevelInfo;
      const pct = next
        ? Math.max(0, Math.min(100, Math.round(Number(next.pct ?? Math.min(Number(next.depositPct) || 0, Number(next.betPct) || 0)))))
        : 100;
      const nextLine = next
        ? `Next ${esc(next.code)}: ৳${fmt2(next.remainingDeposit)} deposit · ৳${fmt2(next.remainingBet)} bet`
        : (st ? 'Top VIP level reached' : 'VIP levels, bonuses & tasks');
      el.innerHTML = `<span class="bw-vip-chip-aura" aria-hidden="true"></span>
        <span class="bw-vip-chip-left">
          <span class="bw-vip-chip-ico"><span class="bw-vip-crown">👑</span></span>
          <span class="bw-vip-chip-main">
            <span class="bw-vip-chip-kicker">BIGWIN VIP <em>${st ? esc(st.levelCode) : 'MEMBER'}</em></span>
            <b>${st ? `${esc(st.levelCode)}${next ? ` <i>→</i> ${esc(next.code)}` : ' <i>MAX</i>'}` : 'BigWin VIP'}</b>
            <small>${st ? nextLine : 'লেভেল, বোনাস ও টাস্ক দেখুন'}</small>
            <span class="bw-vip-chip-progress" aria-hidden="true"><i style="width:${pct}%"></i></span>
          </span>
        </span>
        <span class="bw-vip-chip-go"><small>${pct}%</small><span>VIP <b>→</b></span></span>`;
    }
  });
}

function ensureChips() {
  const topbar = document.querySelector('.bw-topbar');
  if (topbar && !topbar.querySelector(':scope > .bw-vip-chip')) {
    const a = document.createElement('a');
    a.className = 'bw-vip-chip';
    a.href = '#/vip';
    a.dataset.vipChip = 'top';
    a.setAttribute('aria-label', 'VIP Center');
    a.innerHTML = '<span class="bw-vip-chip-ico">👑</span><span class="bw-vip-chip-txt">VIP</span>';
    const before = topbar.querySelector('.bw-transfer-btn') || topbar.querySelector('.bw-flag');
    if (before) topbar.insertBefore(a, before); else topbar.appendChild(a);
  }
  const view = document.getElementById('view');
  if (view) {
    const isVipPage = Boolean(view.querySelector('.vip-page'));
    const isLobby = Boolean(view.querySelector('.bw-marquee, .bw-hero'));
    const existing = view.querySelector('.bw-vip-chip-lobby');
    const slot = view.querySelector('#bwVipSlot');
    if (isLobby && !isVipPage && !existing) {
      const a = document.createElement('a');
      a.className = 'bw-vip-chip bw-vip-chip-lobby';
      a.href = '#/vip';
      a.dataset.vipChip = 'lobby';
      a.setAttribute('aria-label', 'VIP Center — level progress and rewards');
      // Default lobby: compact VIP card sits right after the first game rows
      // (inside the grid's mid slot, below the compact provider strip).
      // Filtered views: fall back to just after the category chips.
      if (slot) slot.appendChild(a);
      else {
        const cats = view.querySelector(':scope > .bw-cats');
        if (cats) cats.insertAdjacentElement('afterend', a);
        else view.insertBefore(a, view.firstChild);
      }
    } else if ((!isLobby || isVipPage) && existing) {
      existing.remove();
    } else if (existing && isLobby && slot && existing.parentElement !== slot) {
      slot.appendChild(existing);
    }
  }
  paintChips();
}

function scheduleChips() {
  if (scheduled) return;
  scheduled = true;
  setTimeout(() => {
    scheduled = false;
    ensureChips();
    if (badgeCtx?.state?.token && badgeCtx?.state?.user && (!cached || Date.now() - cachedAt > 15000)) {
      refreshVipBadge(badgeCtx);
    }
  }, 0);
}

export function initVipBadge(ctx) {
  badgeCtx = ctx;
  if (!observerStarted) {
    observerStarted = true;
    const app = document.getElementById('app');
    if (app && typeof MutationObserver !== 'undefined') {
      const obs = new MutationObserver(() => scheduleChips());
      obs.observe(app, { childList: true, subtree: true });
    }
    window.addEventListener('resize', () => scheduleChips());
  }
  scheduleChips();
  refreshVipBadge(ctx, { force: true });
}

export async function refreshVipBadge(ctx, { force = false } = {}) {
  if (!ctx?.state?.token || !ctx?.state?.user) return;
  if (!force && cached && Date.now() - cachedAt < 15000) { paintChips(); return; }
  if (badgeFetching) return;
  badgeFetching = true;
  try {
    const r = await ctx.api('/vip');
    cached = r.data;
    cachedAt = Date.now();
    paintChips();
  } catch { /* ignore badge errors — the VIP page shows the real error */ } finally {
    badgeFetching = false;
  }
}

/* ------------------------------ crown SVG badge ------------------------------ */

function crownSvg(level, uid) {
  const g = Array.isArray(level.gradient) && level.gradient.length >= 2 ? level.gradient : [level.color || '#c7ccd8', level.color2 || '#5b6475'];
  const gid = 'vcg-' + uid;
  const color = level.color || '#c7ccd8';
  return `<svg class="vip-crown-svg" viewBox="0 0 72 54" aria-hidden="true" focusable="false">
    <defs>
      <linearGradient id="${esc(gid)}" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="${esc(g[0])}"/>
        <stop offset="55%" stop-color="${esc(color)}"/>
        <stop offset="100%" stop-color="${esc(g[1])}"/>
      </linearGradient>
    </defs>
    <path d="M9 37 L5 14 L21 24 L36 7 L51 24 L67 14 L63 37 Z" fill="url(#${esc(gid)})" stroke="rgba(255,255,255,0.55)" stroke-width="1.2" stroke-linejoin="round"/>
    <rect x="9" y="37" width="54" height="9" rx="4" fill="url(#${esc(gid)})" stroke="rgba(255,255,255,0.45)" stroke-width="1"/>
    <circle cx="5" cy="13" r="3.6" fill="${esc(color)}" stroke="rgba(255,255,255,0.6)" stroke-width="0.8"/>
    <circle cx="36" cy="6.5" r="4" fill="${esc(color)}" stroke="rgba(255,255,255,0.6)" stroke-width="0.8"/>
    <circle cx="67" cy="13" r="3.6" fill="${esc(color)}" stroke="rgba(255,255,255,0.6)" stroke-width="0.8"/>
    <rect x="19" y="40.5" width="34" height="2.4" rx="1.2" fill="rgba(255,255,255,0.38)"/>
  </svg>`;
}

function crownBadge(level, { size = 'md', uid = 'x' } = {}) {
  const g = Array.isArray(level.gradient) && level.gradient.length >= 2 ? level.gradient : [level.color || '#c7ccd8', level.color2 || '#5b6475'];
  return `<span class="vip-crown-badge tier-${esc(level.tier || 'silver')} size-${esc(size)}" style="--c1:${esc(g[0])};--c2:${esc(level.color || '#c7ccd8')};--c3:${esc(g[1])}">
    ${crownSvg(level, uid)}
    <span class="vip-crown-code">${esc(level.code || 'V1')}</span>
  </span>`;
}

/* ------------------------------ page fragments ------------------------------ */

function vipTopbar(st) {
  return `<div class="rw-topbar">
    <a class="rw-back" href="#/lobby" aria-label="লবিতে ফিরুন / Back to lobby">‹</a>
    <div class="rw-topbar-title">
      <h1>VIP সেন্টার</h1>
      <small>BigWin1CR VIP Rewards</small>
    </div>
    <span class="rw-topbar-pill">${esc(st.levelCode)} <b>· ${fmtNum(st.points)} pts</b></span>
  </div>`;
}

function vipHero(st) {
  const lv = st.level;
  const next = st.nextLevel;
  const prog = next
    ? `<div class="rw-prog-item">
        <div class="rw-prog-head"><span>ডিপোজিট প্রয়োজন</span><b>৳${fmt2(st.depositTotal)} / ৳${fmt2(next.reqDeposit)}</b></div>
        <div class="rw-prog-track"><div class="rw-prog-fill" data-vip-bar="${next.depositPct}" style="width:0%"></div></div>
        <div class="rw-prog-foot"><span>আরও <b>৳${fmt2(next.remainingDeposit)}</b> ডিপোজিট বাকি</span><span>${next.depositPct}%</span></div>
      </div>
      <div class="rw-prog-item">
        <div class="rw-prog-head"><span>বেট প্রয়োজন</span><b>৳${fmt2(st.betTotal)} / ৳${fmt2(next.reqBet)}</b></div>
        <div class="rw-prog-track"><div class="rw-prog-fill violet" data-vip-bar="${next.betPct}" style="width:0%"></div></div>
        <div class="rw-prog-foot"><span>আরও <b>৳${fmt2(next.remainingBet)}</b> বেট বাকি</span><span>${next.betPct}%</span></div>
      </div>`
    : `<div class="rw-prog-item">
        <div class="rw-prog-head"><span>সর্বোচ্চ লেভেল অর্জিত</span><b>৳${fmt2(st.depositTotal)} / ৳${fmt2(lv.reqDeposit)}</b></div>
        <div class="rw-prog-track"><div class="rw-prog-fill" data-vip-bar="100" style="width:0%"></div></div>
        <div class="rw-prog-foot"><span>সব ভিআইপি সুবিধা আনলক করা হয়েছে</span><span>100%</span></div>
      </div>`;

  return `<section class="rw-vip-hero" style="--lv:${esc(lv.color)};--lv2:${esc(lv.color2)}">
    <img class="rw-vip-hero-art" src="/img/rewards/vip-hero.webp" alt="VIP crown trophy" />
    <div class="rw-vip-hero-inner">
      <span class="rw-hero-kicker">আপনার বর্তমান লেভেল</span>
      <div class="rw-hero-level-row">
        ${crownBadge(lv, { size: 'lg', uid: 'hero-' + lv.code })}
        <div class="rw-hero-tier">
          <span class="rw-hero-code">${esc(lv.code)}</span>
          <span>${esc(lv.nameBn || lv.name)} · ${esc(lv.tierNameBn || lv.tierName || '')} ক্রাউন</span>
          <small>${esc(lv.name)} · ${esc(lv.tierName || '')}</small>
        </div>
      </div>
      <div class="rw-hero-points">VIP পয়েন্ট · ${fmtNum(st.points)} pts</div>
    </div>
    <div class="rw-vip-next ${next ? '' : 'is-max'}"><small>${next ? 'পরবর্তী' : 'লেভেল'}</small><b>${next ? esc(next.code) : 'MAX'}</b></div>
    <div class="rw-prog-panel">${prog}</div>
  </section>`;
}

function ladderRow(l, idx, st, kind) {
  const isCurrent = idx === st.levelIndex;
  const isReached = idx < st.levelIndex;
  const cls = isCurrent ? 'is-current' : isReached ? 'is-reached' : 'is-locked';
  const tag = isCurrent
    ? '<span class="rw-tag current">বর্তমান</span>'
    : isReached
      ? '<span class="rw-tag reached">✓ অর্জিত</span>'
      : '<span class="rw-tag locked">লক</span>';
  const bonus = kind === 'levelup' ? l.levelUpBonus : kind === 'weekly' ? l.weeklyBonus : l.monthlyBonus;
  const bonusText = Number(bonus) > 0 ? `৳${fmt2(bonus)}` : '—';
  const reqs = kind === 'levelup'
    ? `<div class="rw-req-line"><span>ডিপোজিট</span><b>৳${fmt2(l.reqDeposit)}</b></div>
       <div class="rw-req-line"><span>বেট</span><b>৳${fmt2(l.reqBet)}</b></div>`
    : `<div class="rw-req-line"><span>লেভেল</span><b>${esc(l.nameBn || l.name)}</b></div>
       <div class="rw-req-line"><span>ক্যাশব্যাক</span><b>${fmt2(l.cashbackPct)}%</b></div>`;
  return `<div class="rw-ladder-row ${cls}">
    <div class="rw-ladder-lv">${crownBadge(l, { size: 'sm', uid: kind + '-row-' + l.code })}</div>
    <div class="rw-ladder-reqs">${reqs}</div>
    <div class="rw-ladder-bonus"><b>${bonusText}</b><small>${tag}</small></div>
  </div>`;
}

function levelUpTab(data) {
  const st = data.player;
  const levels = data.levels || [];
  const claimable = st.claimableTotal > 0;
  const codes = (st.claimableBonuses || []).map((b) => b.code).join(', ');
  const currentIsV1 = st.levelIndex === 0;
  let claimState = '';
  if (claimable) {
    claimState = `<button class="rw-btn rw-btn-gold rw-btn-lg rw-btn-block" id="vipClaimLevelUp" type="button">লেভেল আপ পুরস্কার গ্রহণ করুন · ৳${fmt2(st.claimableTotal)}</button>
      <div class="rw-claim-hint">দাবি করার জন্য প্রস্তুত: ${esc(codes)}${(st.claimableBonuses || []).length > 1 ? ' (সব লেভেল একসাথে)' : ''}</div>`;
  } else {
    claimState = `<button class="rw-btn rw-btn-gold rw-btn-lg rw-btn-block" id="vipClaimLevelUp" type="button" disabled>লেভেল আপ পুরস্কার গ্রহণ করুন</button>
      <div class="rw-claim-hint">${st.levelIndex > 0 ? 'বর্তমান লেভেলের বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে' : 'পরবর্তী লেভেলে পৌঁছালে বোনাস আনলক হবে'}</div>`;
  }
  return `${vipHero(st)}
    <section class="rw-claim-banner">
      <img class="rw-claim-art" src="/img/rewards/levelup-gift.webp" alt="Level-up gift" />
      <div class="rw-claim-copy">
        <h3>লেভেল-আপ বোনাস</h3>
        <p>নতুন লেভেলে উন্নীত হলে এককালীন বোনাস — এখনই দাবি করুন।</p>
        <div class="rw-claim-amt">${claimable ? `৳${fmt2(st.claimableTotal)}` : '৳0.00'}</div>
      </div>
      ${claimState}
    </section>
    ${currentIsV1 ? '<div class="rw-note" style="margin-bottom:12px"><span class="ico">★</span><div>আপনি <b>V1</b> (শুরুর লেভেল) — উপরে দেখানো ডিপোজিট ও বেট পূরণ করলেই V2-তে উন্নীত হবেন।</div></div>' : ''}
    <section class="rw-card">
      <div class="rw-card-head">
        <h2>VIP লেভেল ল্যাডার <span>V1 – V10</span></h2>
        <span class="rw-chip gold rw-count">${levels.length} LEVELS</span>
      </div>
      <div class="rw-ladder">
        ${levels.map((l, i) => ladderRow(l, i, st, 'levelup')).join('')}
      </div>
    </section>
    <div class="rw-note"><span class="ico">ℹ</span><div><b>নিয়ম:</b> লেভেল আপ করতে <b>ডিপোজিট ও বেট দুটোই</b> প্রয়োজন (লাইফটাইম মোট)। প্রতিটি নতুন লেভেলের লেভেল-আপ বোনাস একবারই ক্লেইম করা যায়।</div></div>`;
}

function bonusTab(data, kind) {
  const st = data.player;
  const lv = st.level;
  const levels = data.levels || [];
  const isWeekly = kind === 'weekly';
  const info = isWeekly ? st.weekly : st.monthly;
  const amount = Number(info?.amount || 0);
  const claimed = Boolean(info?.claimed);
  const eligible = Boolean(info?.eligible);
  const claimable = Boolean(info?.claimable);
  const title = isWeekly ? 'সাপ্তাহিক বোনাস' : 'মাসিক বোনাস';
  const en = isWeekly ? 'Weekly Bonus' : 'Monthly Bonus';
  const resetLabel = isWeekly ? 'পরবর্তী রিসেট (প্রতি সোমবার)' : 'পরবর্তী রিসেট (প্রতি মাসের ১ তারিখ)';
  const btnId = isWeekly ? 'vipClaimWeekly' : 'vipClaimMonthly';
  const periodLabel = isWeekly ? 'এই সপ্তাহ' : 'এই মাস';
  const art = isWeekly ? '/img/rewards/weekly-bonus.webp' : '/img/rewards/monthly-cashback.webp';

  let action = '';
  if (claimed) {
    action = `<span class="rw-bonus-state done">✓ ক্লেইম করা হয়েছে${info.claimedAt ? ` · ${esc(fmtDate(info.claimedAt))}` : ''}</span>`;
  } else if (claimable) {
    action = `<button class="rw-btn rw-btn-gold rw-btn-lg rw-btn-block" id="${btnId}" type="button">ক্লেইম করুন · ৳${fmt2(amount)}</button>`;
  } else if (!eligible) {
    action = '<span class="rw-bonus-state locked">এই লেভেলে প্রযোজ্য নয়</span>';
  } else {
    action = `<span class="rw-bonus-state locked">${periodLabel} ইতিমধ্যে ক্লেইম করা হয়েছে</span>`;
  }

  return `<section class="rw-bonus-hero" style="--lv:${esc(lv.color)};--lv2:${esc(lv.color2)}">
      <img class="rw-bonus-hero-art" src="${art}" alt="${title} artwork" />
      <div class="rw-bonus-hero-inner">
        <div class="rw-bonus-top">
          ${crownBadge(lv, { size: 'lg', uid: kind + '-cur-' + lv.code })}
          <div class="rw-bonus-titles">
            <span class="k">${en} · ${esc(lv.code)}</span>
            <h2>${title}</h2>
            <p>${esc(lv.nameBn || lv.name)} · ক্যাশব্যাক ${fmt2(lv.cashbackPct)}%</p>
          </div>
          <div class="rw-bonus-amount">৳${fmt2(amount)}<small>${periodLabel}</small></div>
        </div>
        <div class="rw-bonus-meta">
          <span class="rw-chip ${claimable ? 'green' : claimed ? 'gold' : ''}">${claimed ? 'CLAIMED' : claimable ? 'CLAIMABLE' : eligible ? 'LOCKED' : 'NOT ELIGIBLE'}</span>
          <span class="rw-chip">${esc(lv.name)}</span>
          <span class="rw-chip violet">${fmt2(lv.cashbackPct)}% CASHBACK</span>
        </div>
        <div class="rw-reset-line">${resetLabel}: <b>${esc(fmtDay(info?.nextReset))}</b></div>
        <div class="rw-bonus-actions">${action}</div>
      </div>
    </section>
    <section class="rw-card">
      <div class="rw-card-head">
        <h2>${isWeekly ? 'সাপ্তাহিক বোনাস' : 'মাসিক বোনাস'} তালিকা <span>V1 – V10</span></h2>
        <span class="rw-chip gold rw-count">${levels.length} LEVELS</span>
      </div>
      <div class="rw-ladder">
        ${levels.map((l, idx) => ladderRow(l, idx, st, kind)).join('')}
      </div>
    </section>
    <div class="rw-note"><span class="ico">ℹ</span><div>${isWeekly
    ? '<b>নিয়ম:</b> সাপ্তাহিক বোনাস প্রতি সপ্তাহে <b>সোমবার ০০:০০ (এশিয়া/ঢাকা)</b> রিসেট হয়। সপ্তাহে <b>একবার</b> বর্তমান লেভেল অনুযায়ী ক্লেইম করা যায়; রিওয়ার্ড সঙ্গে সঙ্গে ব্যালেন্সে যোগ হয়।'
    : '<b>নিয়ম:</b> মাসিক বোনাস প্রতি মাসের <b>১ তারিখ ০০:০০ (এশিয়া/ঢাকা)</b> রিসেট হয়। মাসে <b>একবার</b> বর্তমান লেভেল অনুযায়ী ক্লেইম করা যায়; রিওয়ার্ড সঙ্গে সঙ্গে ব্যালেন্সে যোগ হয়।'}</div></div>`;
}

function metricLabel(task) {
  if (task.metric === 'turnover') return 'Turnover / টার্নওভার';
  if (task.metric === 'deposit') return 'Deposit / ডিপোজিট';
  if (task.metric === 'bets') return 'Rounds / রাউন্ড';
  if (task.metric === 'gameRounds') return task.provider ? `${task.provider} rounds / রাউন্ড` : 'Rounds / রাউন্ড';
  return task.metric;
}

function taskCard(t) {
  const ready = t.claimable;
  const cls = `rw-task ${ready ? 'is-ready' : ''} ${t.claimed ? 'is-claimed' : ''}`;
  const btnLabel = t.claimed ? '✓ Claimed' : ready ? 'Claim · ক্লেইম' : 'Locked';
  const progText = t.metric === 'bets' || t.metric === 'gameRounds'
    ? `${fmtNum(t.progress)} / ${fmtNum(t.target)} rounds`
    : `${fmtMoney(t.progress, 0)} / ${fmtMoney(t.target, 0)}`;
  const sub = t.claimed
    ? `ক্লেইম হয়েছে · ${fmtDate(t.claimedAt)}`
    : (t.completed ? 'সম্পন্ন — রিওয়ার্ড ক্লেইম করুন / Completed — ready to claim' : (t.titleBn || ''));
  return `<article class="${cls}">
    <div class="rw-task-top">
      <span class="rw-task-ico">${esc(t.icon || '🎯')}</span>
      <div class="rw-task-info">
        <b>${esc(t.title)}</b>
        <small>${esc(sub)}</small>
        <div class="rw-task-tags">
          <span class="rw-chip">${esc(metricLabel(t))}</span>
          ${t.provider ? `<span class="rw-chip violet">${esc(t.provider)}</span>` : ''}
          <span class="rw-chip">${esc(t.periodLabel || '')}</span>
        </div>
      </div>
      <span class="rw-task-reward">+${fmtMoney(t.reward, 0)}</span>
    </div>
    <div class="rw-task-bar"><div data-vip-bar="${t.pct}" style="width:0%"></div></div>
    <div class="rw-task-bottom">
      <span class="rw-task-prog"><b>${esc(progText)}</b><small>${t.pct}% সম্পন্ন</small></span>
      <button class="rw-btn rw-btn-sm ${ready ? 'rw-btn-gold' : ''}" type="button" data-claim-task="${esc(t.id)}" ${ready ? '' : 'disabled'}>${btnLabel}</button>
    </div>
  </article>`;
}

function tasksHtml(data) {
  const groups = [
    { key: 'daily', bn: 'ডেইলি মিশন', en: 'Daily Missions' },
    { key: 'weekly', bn: 'সাপ্তাহিক মিশন', en: 'Weekly Missions' },
    { key: 'level', bn: 'লেভেল মিশন', en: 'Level Missions' },
  ];
  const tasks = data.tasks || [];
  if (!tasks.length) {
    return `<div class="rw-card"><div class="rw-empty"><b>এই মুহূর্তে কোনো VIP টাস্ক চালু নেই</b>পরে আবার দেখুন।<br>No VIP tasks are enabled right now.</div></div>`;
  }
  return `<div class="rw-card">
    ${groups.map((g) => {
    const list = tasks.filter((t) => t.type === g.key);
    if (!list.length) return '';
    const ready = list.filter((t) => t.claimable).length;
    return `<div class="rw-task-group">
      <div class="rw-section-title"><h3>${g.bn} <span>${g.en}</span></h3><span class="rw-chip gold rw-count">${ready ? `${ready} ready` : `${list.length} tasks`}</span></div>
      ${list.map(taskCard).join('')}
    </div>`;
  }).join('')}
    <div class="rw-note"><span class="ico">ℹ</span><div><b>রিওয়ার্ড:</b> টাস্ক সম্পন্ন হলে <b>Claim</b> বাটনে ট্যাপ করুন — রিওয়ার্ড সঙ্গে সঙ্গে আপনার ব্যালেন্সে যোগ হবে। প্রতিটি টাস্ক প্রতি পিরিয়ডে একবার ক্লেইম করা যায়।</div></div>
  </div>`;
}

function claimsHistoryHtml(data) {
  const claims = data.claims || [];
  if (!claims.length) return '';
  const kindInfo = (c) => {
    if (c.kind === 'level_up' || c.kind === 'level_gift') return { mark: 'L', label: `লেভেল-আপ বোনাস${c.levelCode ? ' · ' + c.levelCode : (c.levelName ? ' · ' + c.levelName : '')}` };
    if (c.kind === 'weekly') return { mark: 'W', label: `সাপ্তাহিক বোনাস${c.levelCode ? ' · ' + c.levelCode : ''}` };
    if (c.kind === 'monthly') return { mark: 'M', label: `মাসিক বোনাস${c.levelCode ? ' · ' + c.levelCode : ''}` };
    return { mark: 'T', label: c.taskTitle || 'VIP টাস্ক রিওয়ার্ড' };
  };
  return `<section class="rw-card">
    <div class="rw-card-head"><h2>ক্লেইম হিস্ট্রি <span>Claim history</span></h2><span class="rw-chip rw-count">${claims.length} rewards</span></div>
    <div class="rw-history">
      ${claims.slice(0, 12).map((c) => {
    const k = kindInfo(c);
    return `<div class="rw-history-row">
        <span class="hi">${k.mark}</span>
        <div class="hm"><b>${esc(k.label)}</b><small>${esc(c.periodKey ? c.periodKey.replace(/^[DWM]:/, '') + ' · ' : '')}${esc(fmtDate(c.claimedAt))}</small></div>
        <div class="ha">+${fmtMoney(c.amount, 0)}</div>
      </div>`;
  }).join('')}
    </div>
  </section>`;
}

function renderVipHtml(data) {
  const st = data.player;
  const tasks = data.tasks || [];
  const claimableTasks = tasks.filter((t) => t.claimable).length;
  const claimableBonuses = (st.claimableBonuses || []).length;

  const tabs = [
    { key: 'levelup', label: 'লেভেল আপ', full: 'লেভেল আপ বোনাস', badge: claimableBonuses },
    { key: 'weekly', label: 'সাপ্তাহিক', full: 'সাপ্তাহিক বোনাস', badge: st.weekly?.claimable ? 1 : 0 },
    { key: 'monthly', label: 'মাসিক', full: 'মাসিক বোনাস', badge: st.monthly?.claimable ? 1 : 0 },
    { key: 'tasks', label: 'VIP টাস্ক', full: 'VIP টাস্ক', badge: claimableTasks },
  ];

  const body = activeTab === 'weekly'
    ? bonusTab(data, 'weekly')
    : activeTab === 'monthly'
      ? bonusTab(data, 'monthly')
      : activeTab === 'tasks'
        ? tasksHtml(data)
        : levelUpTab(data);

  const history = activeTab === 'tasks' ? '' : claimsHistoryHtml(data);

  return `<div class="rw-page vip-page" style="--lv:${esc(st.level.color)};--lv2:${esc(st.level.color2)}">
    ${vipTopbar(st)}
    <div class="rw-tabs" role="tablist" aria-label="VIP sections">
      ${tabs.map((t) => `<button class="rw-tab ${activeTab === t.key ? 'active' : ''}" type="button" role="tab" title="${esc(t.full)}" aria-label="${esc(t.full)}" aria-selected="${activeTab === t.key ? 'true' : 'false'}" data-vip-tab="${t.key}">${esc(t.label)}${t.badge ? `<span class="rw-tab-badge">${t.badge}</span>` : ''}</button>`).join('')}
    </div>
    <div class="rw-level-rail" aria-label="VIP level ladder">
      ${(data.levels || []).map((l, i) => `<span class="rw-level-step ${i === st.levelIndex ? 'is-current' : i < st.levelIndex ? 'is-reached' : ''}">${esc(l.code)}</span>`).join('')}
    </div>
    ${body}
    ${history}
  </div>`;
}

function animateBars() {
  const bars = [...document.querySelectorAll('[data-vip-bar]')];
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      bars.forEach((el) => {
        const pct = Math.max(0, Math.min(100, Number(el.dataset.vipBar) || 0));
        el.style.width = pct + '%';
      });
    });
  });
}

export async function renderVipPage(ctx) {
  const { shell, api } = ctx;
  const app = document.getElementById('app');
  app.innerHTML = shell('vip', `<div class="loading-screen"><span class="spinner"></span><span>VIP লোড হচ্ছে… / Loading VIP…</span></div>`);
  let data;
  try {
    data = (await api('/vip')).data;
    cached = data;
    cachedAt = Date.now();
  } catch (e) {
    const view = document.getElementById('view');
    if (view) {
      view.innerHTML = `<div class="rw-page vip-page"><div class="rw-topbar"><a class="rw-back" href="#/lobby">‹</a><div class="rw-topbar-title"><h1>VIP সেন্টার</h1><small>BigWin1CR VIP Rewards</small></div></div>
        <div class="rw-card rw-error"><div class="big">♛</div><b>VIP ডেটা লোড হয়নি</b><div class="rw-muted" style="font-size:12px;margin-top:4px">${esc(e.message || '')}</div>
        <div style="margin-top:12px"><button class="rw-btn rw-btn-gold" id="vipRetry" type="button">আবার চেষ্টা করুন</button></div></div></div>`;
      document.getElementById('vipRetry')?.addEventListener('click', () => renderVipPage(ctx));
    }
    return;
  }

  let current = data;
  const draw = () => {
    const view = document.getElementById('view');
    if (!view) return;
    view.innerHTML = renderVipHtml(current);
    ensureChips();
    paintChips();
    animateBars();
    bind();
    const activeTabEl = view.querySelector('.rw-tab.active');
    if (activeTabEl && typeof activeTabEl.scrollIntoView === 'function') {
      activeTabEl.scrollIntoView({ inline: 'center', block: 'nearest' });
    }
  };

  const reload = async () => {
    try {
      const r = await api('/vip');
      current = r.data;
      cached = current;
      cachedAt = Date.now();
    } catch { /* keep previous data */ }
    draw();
  };

  const runClaim = async (btn, path, successMsg) => {
    if (btn.disabled) return;
    btn.disabled = true;
    btn.innerHTML = '<span class="spinner"></span>';
    try {
      const r = (await api(path, { method: 'POST' })).data;
      current = r.vip;
      cached = current;
      cachedAt = Date.now();
      const amount = Number(r.amount ?? r.claim?.amount ?? 0);
      ctx.toast(`${successMsg}: ${fmtMoney(amount, 2)} 🎉`, 'success');
      if (r.balance !== undefined) ctx.updateBalanceChip(r.balance);
      draw();
    } catch (e) {
      ctx.toast(e.message || 'ক্লেইম করা যায়নি', 'error');
      await reload();
    }
  };

  const bind = () => {
    const view = document.getElementById('view');
    if (!view) return;
    view.querySelectorAll('[data-vip-tab]').forEach((b) => b.addEventListener('click', () => {
      activeTab = b.dataset.vipTab;
      draw();
    }));
    const levelUpBtn = view.querySelector('#vipClaimLevelUp');
    if (levelUpBtn) levelUpBtn.addEventListener('click', () => runClaim(levelUpBtn, '/vip/level-gift/claim', 'লেভেল আপ বোনাস যোগ হয়েছে'));
    const weeklyBtn = view.querySelector('#vipClaimWeekly');
    if (weeklyBtn) weeklyBtn.addEventListener('click', () => runClaim(weeklyBtn, '/vip/weekly/claim', 'সাপ্তাহিক বোনাস যোগ হয়েছে'));
    const monthlyBtn = view.querySelector('#vipClaimMonthly');
    if (monthlyBtn) monthlyBtn.addEventListener('click', () => runClaim(monthlyBtn, '/vip/monthly/claim', 'মাসিক বোনাস যোগ হয়েছে'));
    view.querySelectorAll('[data-claim-task]').forEach((btn) => btn.addEventListener('click', async () => {
      if (btn.disabled) return;
      const taskId = btn.dataset.claimTask;
      btn.disabled = true;
      btn.innerHTML = '<span class="spinner"></span>';
      try {
        const r = (await api(`/vip/tasks/${encodeURIComponent(taskId)}/claim`, { method: 'POST' })).data;
        current = r.vip;
        cached = current;
        cachedAt = Date.now();
        ctx.toast(`রিওয়ার্ড যোগ হয়েছে: ${fmtMoney(r.claim.amount, 0)} 🎉`, 'success');
        ctx.updateBalanceChip(r.balance);
        draw();
      } catch (e) {
        ctx.toast(e.message || 'ক্লেইম করা যায়নি', 'error');
        await reload();
      }
    }));
  };

  draw();
}
