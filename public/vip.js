/* ============================================================
   BigWin1CR — LV555-style 10-level VIP player module (#/vip) + lobby chip.
   Tabs: লেভেল আপ বোনাস · সাপ্তাহিক বোনাস · মাসিক বোনাস · VIP টাস্ক
   Data comes from GET /api/vip; claims credit the wallet via
   POST /api/vip/level-gift/claim (alias /api/vip/levelup/claim),
   POST /api/vip/weekly/claim, POST /api/vip/monthly/claim and
   POST /api/vip/tasks/:id/claim.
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
      const next = st && st.nextLevelInfo
        ? `Next ${st.nextLevelInfo.code}: ৳${fmt2(st.nextLevelInfo.remainingDeposit)} deposit · ৳${fmt2(st.nextLevelInfo.remainingBet)} bet`
        : (st ? 'Top VIP level reached' : 'VIP levels, bonuses & tasks');
      el.innerHTML = `<span class="bw-vip-chip-left">
        <span class="bw-vip-chip-ico">👑</span>
        <span class="bw-vip-chip-main">
          <b>${st ? `${esc(st.levelCode)} · ${esc(st.levelName)}` : 'BigWin VIP'}</b>
          <small>${st ? esc(next) : 'লেভেল, বোনাস ও টাস্ক দেখুন'}</small>
        </span>
      </span><span class="bw-vip-chip-go">VIP →</span>`;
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
    const existing = view.querySelector(':scope > .bw-vip-chip-lobby');
    if (isLobby && !isVipPage && !existing) {
      const a = document.createElement('a');
      a.className = 'bw-vip-chip bw-vip-chip-lobby';
      a.href = '#/vip';
      a.dataset.vipChip = 'lobby';
      a.setAttribute('aria-label', 'VIP Center');
      view.insertBefore(a, view.firstChild);
    } else if ((!isLobby || isVipPage) && existing) {
      existing.remove();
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

function statusCard(st, lv) {
  const next = st.nextLevel;
  const rows = next
    ? `<div class="vip-prog-row">
        <div class="vip-prog-head"><span>ডিপোজিট প্রয়োজন</span><b>${fmt2(st.depositTotal)} / ${fmt2(next.reqDeposit)}</b></div>
        <div class="vip-prog-track"><div class="vip-prog-fill" data-vip-bar="${next.depositPct}" style="width:0%"></div></div>
        <div class="vip-prog-foot"><span>আরও <b>৳${fmt2(next.remainingDeposit)}</b> ডিপোজিট বাকি</span><span>${next.depositPct}%</span></div>
      </div>
      <div class="vip-prog-row">
        <div class="vip-prog-head"><span>বেট প্রয়োজন</span><b>${fmt2(st.betTotal)} / ${fmt2(next.reqBet)}</b></div>
        <div class="vip-prog-track"><div class="vip-prog-fill" data-vip-bar="${next.betPct}" style="width:0%"></div></div>
        <div class="vip-prog-foot"><span>আরও <b>৳${fmt2(next.remainingBet)}</b> বেট বাকি</span><span>${next.betPct}%</span></div>
      </div>`
    : `<div class="vip-prog-row is-max">
        <div class="vip-prog-head"><span>সর্বোচ্চ লেভেল অর্জিত</span><b>${fmt2(st.depositTotal)} / ${fmt2(lv.reqDeposit)}</b></div>
        <div class="vip-prog-track"><div class="vip-prog-fill" data-vip-bar="100" style="width:0%"></div></div>
        <div class="vip-prog-foot"><span>সব ভিআইপি সুবিধা আনলক করা হয়েছে</span><span>100%</span></div>
      </div>`;

  return `<section class="vip-status-card" style="--lv:${esc(lv.color)};--lv2:${esc(lv.color2)}">
    <div class="vip-status-top">
      ${crownBadge(lv, { size: 'lg', uid: 'status-' + lv.code })}
      <div class="vip-status-id">
        <div class="vip-status-kicker">আপনার বর্তমান লেভেল</div>
        <div class="vip-status-name">${esc(lv.name)} <span>${esc(lv.nameBn || '')}</span></div>
        <div class="vip-status-sub">${esc(lv.tierNameBn || lv.tierName || '')} ক্রাউন</div>
      </div>
      ${next
    ? `<div class="vip-next-pill"><small>পরবর্তী</small><b>${esc(next.code)}</b></div>`
    : '<div class="vip-next-pill is-max"><small>লেভেল</small><b>MAX</b></div>'}
    </div>
    ${rows}
  </section>`;
}

function levelTable(st, levels) {
  const rows = levels.slice(1).map((l, i) => {
    const idx = i + 1;
    const isCurrent = idx === st.levelIndex;
    const isReached = idx < st.levelIndex;
    const isLocked = idx > st.levelIndex;
    const cls = isCurrent ? 'is-current' : isReached ? 'is-reached' : isLocked ? 'is-locked' : '';
    const tag = isCurrent
      ? '<span class="vip-row-tag current">বর্তমান</span>'
      : isReached
        ? '<span class="vip-row-tag reached">✓ অর্জিত</span>'
        : '<span class="vip-row-tag locked">🔒 লক</span>';
    return `<tr class="${cls}">
      <td class="vip-col-level">
        <div class="vip-level-cell">${crownBadge(l, { size: 'sm', uid: 'row-' + l.code })}${tag}</div>
      </td>
      <td class="vip-col-num">${fmt2(l.reqDeposit)}</td>
      <td class="vip-col-num">${fmt2(l.reqBet)}</td>
      <td class="vip-col-bonus">${fmt2(l.levelUpBonus)}</td>
    </tr>`;
  }).join('');
  return `<div class="vip-table-wrap">
    <table class="vip-level-table" aria-label="VIP লেভেল আপ বোনাস">
      <thead><tr>
        <th class="vip-col-level">লেভেল</th>
        <th>লেভেল আপ করতে<br>ডিপোজিট প্রয়োজন</th>
        <th>লেভেল আপ করতে<br>বেট প্রয়োজন</th>
        <th>লেভেল আপ<br>বোনাস</th>
      </tr></thead>
      <tbody>${rows}</tbody>
    </table>
  </div>`;
}

function levelUpTab(data) {
  const st = data.player;
  const lv = st.level;
  const levels = data.levels || [];
  const claimable = st.claimableTotal > 0;
  const codes = (st.claimableBonuses || []).map((b) => b.code).join(', ');
  const currentIsV1 = st.levelIndex === 0;
  return `${statusCard(st, lv)}
    ${currentIsV1 ? '<div class="vip-start-note">🎯 আপনি <b>V1</b> (শুরুর লেভেল) — উপরে দেখানো ডিপোজিট ও বেট পূরণ করলেই V2 ওপরের লেভেলে উন্নীত হবেন।</div>' : ''}
    ${levelTable(st, levels)}
    <div class="vip-rule-note">
      <b>নিয়ম:</b> লেভেল আপ করতে <b>ডিপোজিট ও বেট দুটোই</b> প্রয়োজন (লাইফটাইম মোট)। প্রতিটি নতুন লেভেলের লেভেল-আপ বোনাস একবারই ক্লেইম করা যায়।
    </div>
    <div class="vip-claim-bar">
      <button class="vip-claim-main" id="vipClaimLevelUp" type="button" ${claimable ? '' : 'disabled'}>
        <span>লেভেল আপ পুরস্কার গ্রহণ করুন</span>${claimable ? `<span class="vip-claim-amt">৳${fmt2(st.claimableTotal)}</span>` : ''}
      </button>
      ${claimable ? `<div class="vip-claim-hint">দাবি করার জন্য প্রস্তুত: ${esc(codes)}${(st.claimableBonuses || []).length > 1 ? ' (সব লেভেল একসাথে)' : ''}</div>` : `<div class="vip-claim-hint">${st.levelIndex > 0 ? 'বর্তমান লেভেলের বোনাস ইতিমধ্যে ক্লেইম করা হয়েছে' : 'পরবর্তী লেভেলে পৌঁছালে বোনাস আনলক হবে'}</div>`}
    </div>`;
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

  let action = '';
  if (claimed) {
    action = `<span class="vip-bonus-state done">✓ ক্লেইম করা হয়েছে${info.claimedAt ? ` · ${esc(fmtDate(info.claimedAt))}` : ''}</span>`;
  } else if (claimable) {
    action = `<button class="vip-claim-btn" id="${btnId}" type="button">ক্লেইম করুন · ৳${fmt2(amount)}</button>`;
  } else if (!eligible) {
    action = '<span class="vip-bonus-state locked">এই লেভেলে প্রযোজ্য নয়</span>';
  } else {
    action = `<span class="vip-bonus-state locked">${periodLabel} ইতিমধ্যে ক্লেইম করা হয়েছে</span>`;
  }

  const rows = levels.map((l, idx) => {
    const isCurrent = idx === st.levelIndex;
    const bonus = isWeekly ? l.weeklyBonus : l.monthlyBonus;
    return `<tr class="${isCurrent ? 'is-current' : ''}">
      <td class="vip-col-level"><div class="vip-level-cell">${crownBadge(l, { size: 'sm', uid: kind + '-' + l.code })}${isCurrent ? '<span class="vip-row-tag current">বর্তমান</span>' : ''}</div></td>
      <td class="vip-col-bonus">৳${fmt2(bonus)}</td>
      <td class="vip-col-num">${fmt2(l.cashbackPct)}%</td>
    </tr>`;
  }).join('');

  return `<section class="vip-bonus-card" style="--lv:${esc(lv.color)};--lv2:${esc(lv.color2)}">
      <div class="vip-bonus-head">
        ${crownBadge(lv, { size: 'lg', uid: kind + '-cur-' + lv.code })}
        <div class="vip-bonus-info">
          <div class="vip-bonus-kicker">${en} · ${esc(lv.code)}</div>
          <div class="vip-bonus-title">${title}</div>
          <div class="vip-bonus-sub">${esc(lv.name)} · ${esc(lv.nameBn || '')} · ক্যাশব্যাক ${fmt2(lv.cashbackPct)}%</div>
        </div>
        <div class="vip-bonus-amount">৳${fmt2(amount)}<small>${periodLabel}</small></div>
      </div>
      <div class="vip-bonus-reset">🕒 ${resetLabel}: <b>${esc(fmtDay(info?.nextReset))}</b></div>
      <div class="vip-bonus-action">${action}</div>
    </section>
    <div class="vip-table-wrap">
      <table class="vip-level-table vip-bonus-table" aria-label="${title}">
        <thead><tr>
          <th class="vip-col-level">লেভেল</th>
          <th>${isWeekly ? 'সাপ্তাহিক বোনাস' : 'মাসিক বোনাস'}</th>
          <th>ক্যাশব্যাক %</th>
        </tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>
    <div class="vip-rule-note">
      ${isWeekly
    ? '<b>নিয়ম:</b> সাপ্তাহিক বোনাস প্রতি সপ্তাহে <b>সোমবার ০০:০০ (এশিয়া/ঢাকা)</b> রিসেট হয়। সপ্তাহে <b>একবার</b> বর্তমান লেভেল অনুযায়ী ক্লেইম করা যায়; রিওয়ার্ড সঙ্গে সঙ্গে ব্যালেন্সে যোগ হয়।'
    : '<b>নিয়ম:</b> মাসিক বোনাস প্রতি মাসের <b>১ তারিখ ০০:০০ (এশিয়া/ঢাকা)</b> রিসেট হয়। মাসে <b>একবার</b> বর্তমান লেভেল অনুযায়ী ক্লেইম করা যায়; রিওয়ার্ড সঙ্গে সঙ্গে ব্যালেন্সে যোগ হয়।'}
    </div>`;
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
  const cls = `vip-task ${ready ? 'is-ready' : ''} ${t.claimed ? 'is-claimed' : ''}`;
  const btnLabel = t.claimed ? '✓ Claimed' : ready ? 'Claim · ক্লেইম' : 'Locked';
  const progText = t.metric === 'bets' || t.metric === 'gameRounds'
    ? `${fmtNum(t.progress)} / ${fmtNum(t.target)} rounds`
    : `${fmtMoney(t.progress, 0)} / ${fmtMoney(t.target, 0)}`;
  const sub = t.claimed
    ? `ক্লেইম হয়েছে · ${fmtDate(t.claimedAt)}`
    : (t.completed ? 'সম্পন্ন — রিওয়ার্ড ক্লেইম করুন / Completed — ready to claim' : (t.titleBn || ''));
  return `<article class="${cls}">
    <div class="vip-task-top">
      <span class="vip-task-ico">${esc(t.icon || '🎯')}</span>
      <div class="vip-task-info">
        <div class="vip-task-title">${esc(t.title)}</div>
        <div class="vip-task-sub">${esc(sub)}</div>
        <div class="vip-task-tags">
          <span class="vip-task-tag">${esc(metricLabel(t))}</span>
          ${t.provider ? `<span class="vip-task-tag provider">${esc(t.provider)}</span>` : ''}
          <span class="vip-task-tag">${esc(t.periodLabel || '')}</span>
        </div>
      </div>
      <span class="vip-task-reward">+${fmtMoney(t.reward, 0)}</span>
    </div>
    <div class="vip-task-bar"><div data-vip-bar="${t.pct}" style="width:0%"></div></div>
    <div class="vip-task-bottom">
      <span class="vip-task-prog">${esc(progText)}<small>${t.pct}% সম্পন্ন</small></span>
      <button class="vip-btn-claim" type="button" data-claim-task="${esc(t.id)}" ${ready ? '' : 'disabled'}>${btnLabel}</button>
    </div>
  </article>`;
}

function tasksHtml(data) {
  const groups = [
    { key: 'daily', icon: '☀️', en: 'Daily Missions', bn: 'ডেইলি মিশন' },
    { key: 'weekly', icon: '📅', en: 'Weekly Missions', bn: 'সাপ্তাহিক মিশন' },
    { key: 'level', icon: '👑', en: 'Level Missions', bn: 'লেভেল মিশন' },
  ];
  const tasks = data.tasks || [];
  if (!tasks.length) {
    return `<div class="vip-panel-body"><div class="vip-task-empty">এই মুহূর্তে কোনো VIP টাস্ক চালু নেই। পরে আবার দেখুন।<br><span class="muted">No VIP tasks are enabled right now.</span></div></div>`;
  }
  const html = groups.map((g) => {
    const list = tasks.filter((t) => t.type === g.key);
    if (!list.length) return '';
    const ready = list.filter((t) => t.claimable).length;
    return `<div class="vip-task-group">
      <div class="vip-section-title"><h2>${g.icon} ${g.bn} <span class="muted" style="font-weight:600;font-size:11px">${g.en}</span></h2><span class="count">${ready ? `${ready} ready` : `${list.length} tasks`}</span></div>
      ${list.map(taskCard).join('')}
    </div>`;
  }).join('');
  return `<div class="vip-panel-body">
    ${html}
    <div class="vip-note"><b>রিওয়ার্ড:</b> টাস্ক সম্পন্ন হলে <b>Claim</b> বাটনে ট্যাপ করুন — রিওয়ার্ড সঙ্গে সঙ্গে আপনার ব্যালেন্সে যোগ হবে। প্রতিটি টাস্ক প্রতি পিরিয়ডে (দৈনিক/সাপ্তাহিক/মাসিক) একবার ক্লেইম করা যায়।</div>
  </div>`;
}

function claimsHistoryHtml(data) {
  const claims = data.claims || [];
  if (!claims.length) return '';
  const kindLabel = (c) => {
    if (c.kind === 'level_up' || c.kind === 'level_gift') return `🎁 লেভেল-আপ বোনাস${c.levelCode ? ' · ' + c.levelCode : (c.levelName ? ' · ' + c.levelName : '')}`;
    if (c.kind === 'weekly') return `📅 সাপ্তাহিক বোনাস${c.levelCode ? ' · ' + c.levelCode : ''}`;
    if (c.kind === 'monthly') return `🗓️ মাসিক বোনাস${c.levelCode ? ' · ' + c.levelCode : ''}`;
    return `🎯 ${c.taskTitle || 'VIP টাস্ক রিওয়ার্ড'}`;
  };
  return `<div class="vip-history-wrap">
    <div class="vip-section-title"><h2>🧾 ক্লেইম হিস্ট্রি <span class="muted" style="font-weight:600;font-size:11px">Claim history</span></h2><span class="count">${claims.length} rewards</span></div>
    <div class="vip-history">
      ${claims.slice(0, 12).map((c) => `<div class="vip-history-row">
        <span class="hi">${c.kind === 'task' ? '🎯' : c.kind === 'weekly' ? '📅' : c.kind === 'monthly' ? '🗓️' : '🎁'}</span>
        <div class="hm"><b>${esc(kindLabel(c))}</b><small>${esc(c.periodKey ? c.periodKey.replace(/^[DWM]:/, '') + ' · ' : '')}${esc(fmtDate(c.claimedAt))}</small></div>
        <div class="ha">+${fmtMoney(c.amount, 0)}</div>
      </div>`).join('')}
    </div>
  </div>`;
}

function renderVipHtml(data) {
  const st = data.player;
  const tasks = data.tasks || [];
  const claimableTasks = tasks.filter((t) => t.claimable).length;
  const claimableBonuses = (st.claimableBonuses || []).length;

  const tabs = [
    { key: 'levelup', label: 'লেভেল আপ বোনাস', badge: claimableBonuses },
    { key: 'weekly', label: 'সাপ্তাহিক বোনাস', badge: st.weekly?.claimable ? 1 : 0 },
    { key: 'monthly', label: 'মাসিক বোনাস', badge: st.monthly?.claimable ? 1 : 0 },
    { key: 'tasks', label: 'VIP টাস্ক', badge: claimableTasks },
  ];

  const body = activeTab === 'weekly'
    ? bonusTab(data, 'weekly')
    : activeTab === 'monthly'
      ? bonusTab(data, 'monthly')
      : activeTab === 'tasks'
        ? tasksHtml(data)
        : levelUpTab(data);

  const history = activeTab === 'tasks' ? '' : claimsHistoryHtml(data);

  return `<div class="vip-page" style="--lv:${esc(st.level.color)};--lv2:${esc(st.level.color2)}">
    <div class="vip-topbar">
      <a class="vip-back" href="#/lobby" aria-label="লবিতে ফিরুন / Back to lobby">‹</a>
      <h1>VIP</h1>
      <span class="vip-topbar-spacer" aria-hidden="true"></span>
    </div>

    <div class="vip-tabs" role="tablist" aria-label="VIP sections">
      ${tabs.map((t) => `<button class="vip-tab ${activeTab === t.key ? 'active' : ''}" type="button" role="tab" aria-selected="${activeTab === t.key ? 'true' : 'false'}" data-vip-tab="${t.key}">${esc(t.label)}${t.badge ? `<span class="tab-badge">${t.badge}</span>` : ''}</button>`).join('')}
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
      view.innerHTML = `<div class="vip-page"><div class="vip-topbar"><a class="vip-back" href="#/lobby">‹</a><h1>VIP</h1><span class="vip-topbar-spacer"></span></div>
        <div class="vip-error"><div class="big">👑</div><b>VIP ডেটা লোড হয়নি</b><div class="small muted">${esc(e.message || '')}</div>
        <div class="mt-2"><button class="btn btn-primary" id="vipRetry" type="button">আবার চেষ্টা করুন</button></div></div></div>`;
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
    const activeTabEl = view.querySelector('.vip-tab.active');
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
