/* ============================================================
   BigWin1CR — VIP player module (#/vip) + lobby VIP chip.
   Renders the LV666-style VIP hero, level ladder, benefits
   comparison, task missions with claim buttons, and My Rewards.
   Data comes from GET /api/vip; claims credit the wallet via
   POST /api/vip/tasks/:id/claim and POST /api/vip/level-gift/claim.
   ============================================================ */

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmtNum = (n) => Number(n || 0).toLocaleString('en-US');
const fmtMoney = (n, d = 2) => '৳' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
const fmtDate = (iso) => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
};
function shortMoney(n) {
  const v = Number(n || 0);
  if (v >= 1e7) return '৳' + (v / 1e7).toFixed(v % 1e7 === 0 ? 0 : 1) + 'Cr';
  if (v >= 1e5) return '৳' + (v / 1e5).toFixed(v % 1e5 === 0 ? 0 : 1) + 'L';
  if (v >= 1e3) return '৳' + (v / 1e3).toFixed(v % 1e3 === 0 ? 0 : 1) + 'K';
  return '৳' + fmtNum(v);
}

let cached = null;
let cachedAt = 0;
let activeTab = 'benefits';
let observerStarted = false;
let scheduled = false;
let badgeCtx = null;
let badgeFetching = false;

/* ------------------------------ VIP badge / chip ------------------------------ */

function paintChips() {
  document.querySelectorAll('[data-vip-chip]').forEach((el) => {
    const st = cached?.status;
    const lv = st?.level;
    el.style.setProperty('--vc', lv?.color || '#ffc94a');
    el.style.setProperty('--vc2', lv?.color2 || '#8a5a08');
    if (el.dataset.vipChip === 'top') {
      el.innerHTML = `<span class="bw-vip-chip-ico">${esc(lv?.icon || '👑')}</span><span class="bw-vip-chip-txt">${esc(st ? st.levelName : 'VIP')}</span>`;
      el.title = st ? `VIP ${st.levelName} · ${fmtNum(st.points)} pts` : 'VIP';
    } else {
      const next = st && st.progress?.nextLevelId
        ? `Next ${st.progress.nextLevelName}: ${fmtMoney(st.progress.remaining, 0)} more`
        : (st ? 'Top VIP level reached' : 'VIP levels, tasks & rewards');
      el.innerHTML = `<span class="bw-vip-chip-left">
        <span class="bw-vip-chip-ico">${esc(lv?.icon || '👑')}</span>
        <span class="bw-vip-chip-main">
          <b>${st ? `${esc(st.levelName)} VIP · ${esc(st.levelNameBn || '')}` : 'BigWin VIP'}</b>
          <small>${st ? `${fmtNum(st.points)} pts · ${esc(next)}` : 'লেভেল, টাস্ক ও রিওয়ার্ড দেখুন'}</small>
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

/* ------------------------------ page rendering ------------------------------ */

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

function benefitsHtml(data) {
  const st = data.status;
  const levels = data.levels;
  const lv = st.level;
  const isCur = (l) => l.id === lv.id;
  const rows = [
    ['Monthly turnover', 'মাসিক টার্নওভার', (l) => (Number(l.minTurnover) === 0 ? 'Free / ফ্রি' : fmtMoney(l.minTurnover, 0))],
    ['Keep requirement (50%)', 'লেভেল ধরে রাখার শর্ত', (l) => (Number(l.keepTurnover) > 0 ? fmtMoney(l.keepTurnover, 0) : '—')],
    ['Weekly cashback', 'সাপ্তাহিক ক্যাশব্যাক', (l) => `${l.cashbackPct}%`],
    ['Daily withdrawal limit', 'দৈনিক উইথড্র লিমিট', (l) => fmtMoney(l.dailyWithdrawLimit, 0)],
    ['Level-up gift', 'লেভেল-আপ গিফট', (l) => (Number(l.levelUpGift) > 0 ? fmtMoney(l.levelUpGift, 0) : '—')],
    ['Birthday bonus', 'জন্মদিন বোনাস', (l) => (Number(l.birthdayBonus) > 0 ? fmtMoney(l.birthdayBonus, 0) : '—')],
    ['Withdrawal priority', 'উইথড্র প্রায়োরিটি', (l) => `${esc(l.withdrawalPriority)}${l.withdrawalPriorityBn ? `<br><small>${esc(l.withdrawalPriorityBn)}</small>` : ''}`],
    ['Personal manager', 'পার্সোনাল ম্যানেজার', (l) => (l.personalManager ? '<span class="yes">✓ Yes</span>' : '<span class="no">—</span>')],
  ];
  const table = `<div class="vip-compare-wrap">
    <table class="vip-compare">
      <thead><tr><th>Benefit · সুবিধা</th>
        ${levels.map((l) => `<th class="${isCur(l) ? 'is-current' : ''}"><span class="ci">${esc(l.icon)}</span>${esc(l.name)}<small>${esc(l.nameBn || '')}</small></th>`).join('')}
      </tr></thead>
      <tbody>
        ${rows.map(([en, bn, fn]) => `<tr><td>${en}<br><small style="color:#8f98b8;font-weight:600">${bn}</small></td>${levels.map((l) => `<td class="${isCur(l) ? 'is-current' : ''}">${fn(l)}</td>`).join('')}</tr>`).join('')}
      </tbody>
    </table>
  </div>`;
  const perks = (lv.perksBn && lv.perksBn.length ? lv.perksBn : lv.perks || []).map((p, i) => {
    const en = lv.perks?.[i] || '';
    return `<li><span class="tick">✓</span><span>${esc(p)}${en && en !== p ? `<small>${esc(en)}</small>` : ''}</span></li>`;
  }).join('');
  return `<div class="vip-panel-body">
    <div class="vip-current-perks">
      <h3>${esc(lv.icon)} ${esc(lv.name)} ${esc(lv.nameBn || '')} — আপনার সুবিধা / Your benefits</h3>
      <ul class="vip-perk-list">${perks || '<li><span class="tick">✓</span><span>VIP benefits</span></li>'}</ul>
    </div>
    <div class="vip-section-title"><h2>📊 সব লেভেল তুলনা <span class="muted" style="font-weight:600;font-size:11px">Compare all levels</span></h2><span class="count">← swipe →</span></div>
    ${table}
    <div class="vip-rule-note">
      <b>নিয়ম / Rules:</b> লেভেল মাসিক টার্নওভার (বেটের মোট পরিমাণ) থেকে স্বয়ংক্রিয়ভাবে নির্ধারিত হয় — প্রতি ৳১০০ বেটে ১টি VIP পয়েন্ট। লেভেল ধরে রাখতে সেই লেভেলের টার্নওভারের <b>৫০%</b> প্রয়োজন, প্রতি মাসের ১ তারিখে রিভিউ হয়। Birthday bonus সিলভার থেকে চালু, পার্সোনাল ম্যানেজার প্ল্যাটিনাম থেকে।
    </div>
  </div>`;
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

function rewardsHtml(data) {
  const st = data.status;
  const lv = st.level;
  const g = st.levelGift;
  const nextGift = st.nextLevel && Number(st.nextLevel.levelUpGift) > 0
    ? `পরবর্তী ${esc(st.nextLevel.name)} লেভেলে গিফট ${fmtMoney(st.nextLevel.levelUpGift, 0)}`
    : '';
  let giftAction = '';
  if (g.claimed) {
    giftAction = `<span class="vip-claim-state done">✓ Claimed · ${fmtDate(g.claimedAt)}</span>`;
  } else if (g.claimable) {
    giftAction = `<button class="vip-btn-claim" type="button" id="vipClaimGift">Claim · ক্লেইম</button>`;
  } else {
    giftAction = '<span class="vip-claim-state locked">🔒 সিলভার থেকে চালু / From Silver</span>';
  }
  const claims = data.claims || [];
  const history = claims.length
    ? claims.map((c) => {
      const isGift = c.kind === 'level_gift';
      const icon = isGift ? '🎁' : '🎯';
      const title = isGift ? `${c.levelName || 'VIP'} level-up gift` : (c.taskTitle || 'VIP task reward');
      const sub = `${isGift ? 'Level-up gift' : 'Task reward'}${c.periodKey ? ' · ' + c.periodKey.replace(/^[DWM]:/, '') : ''} · ${fmtDate(c.claimedAt)}`;
      return `<div class="vip-history-row">
        <span class="hi">${icon}</span>
        <div class="hm"><b>${esc(title)}</b><small>${esc(sub)}</small></div>
        <div class="ha">+${fmtMoney(c.amount, 0)}<small>credited</small></div>
      </div>`;
    }).join('')
    : `<div class="vip-task-empty">এখনো কোনো রিওয়ার্ড ক্লেইম করেননি। টাস্ক বা লেভেল-আপ গিফট ক্লেইম করলে এখানে দেখা যাবে।<br><span class="muted">No rewards claimed yet.</span></div>`;
  return `<div class="vip-panel-body">
    <div class="vip-gift-card">
      <div class="vip-gift-head">
        <span class="vip-gift-ico">🎁</span>
        <div class="vip-gift-info">
          <div class="k">Level-up gift · লেভেল-আপ গিফট</div>
          <div class="t">${esc(lv.name)} ${esc(lv.nameBn || '')}</div>
          <div class="s">${g.eligible ? 'আপনার বর্তমান লেভেলের ওয়ান-টাইম গিফট' : 'ব্রোঞ্জ লেভেলে গিফট নেই — সিলভার থেকে শুরু'}</div>
        </div>
        <div class="vip-gift-amount">${g.eligible ? fmtMoney(g.amount, 0) : '—'}</div>
      </div>
      <div class="vip-gift-foot">
        <div class="note">${nextGift || (g.eligible ? 'লেভেল-আপ গিফট প্রতি লেভেলে একবার ক্লেইম করা যায়।' : 'লেভেল আপগ্রেড করলেই গিফট ক্লেইম করতে পারবেন।')}</div>
        ${giftAction}
      </div>
    </div>
    <div class="vip-section-title"><h2>🧾 ক্লেইম হিস্ট্রি <span class="muted" style="font-weight:600;font-size:11px">Claim history</span></h2><span class="count">${claims.length} rewards</span></div>
    <div class="vip-history">${history}</div>
    <div class="vip-note"><b>মনে রাখুন:</b> সব রিওয়ার্ড ডেমো ব্যালেন্সে যোগ হয় এবং <span class="mono">vip_reward</span> / <span class="mono">vip_gift</span> ট্রানজেকশন হিসেবে ওয়ালেট হিস্ট্রিতে দেখা যায়।</div>
  </div>`;
}

function renderVipHtml(data) {
  const st = data.status;
  const lv = st.level;
  const levels = data.levels || [];
  const tasks = data.tasks || [];
  const claimableTasks = tasks.filter((t) => t.claimable).length;
  const giftReady = st.levelGift.claimable ? 1 : 0;
  const p = st.progress || {};
  const keepOk = st.keep?.ok;

  const ladder = levels.map((l, i) => {
    const cls = i < st.levelIndex ? 'done' : i === st.levelIndex ? 'current' : '';
    return `<div class="vip-step ${cls}" style="--sc:${esc(l.color)}">
      <span class="si">${esc(l.icon)}</span>
      <span class="sn">${esc(l.name)}</span>
      <span class="st">${Number(l.minTurnover) === 0 ? 'Free' : shortMoney(l.minTurnover)}</span>
    </div>`;
  }).join('');

  const progressHtml = p.nextLevelId
    ? `<div class="vip-progress-block">
        <div class="vip-progress-head">
          <span class="lbl">${esc(lv.name)} → ${esc(p.nextLevelName)} ${esc(p.nextLevelNameBn || '')}</span>
          <span class="num">${fmtMoney(p.current, 0)} / ${fmtMoney(p.target, 0)}</span>
        </div>
        <div class="vip-progress"><div class="vip-progress-fill" data-vip-bar="${p.pct}" style="width:0%"></div></div>
        <div class="vip-progress-foot">
          <span>আরও <b>${fmtMoney(p.remaining, 0)}</b> টার্নওভার বাকি · ${fmtNum(p.pointsRemaining)} pts to go</span>
          <span><b>${p.pct}%</b></span>
        </div>
      </div>`
    : `<div class="vip-progress-block">
        <div class="vip-progress-head"><span class="lbl">🏆 সর্বোচ্চ লেভেল — Diamond</span><span class="num">MAX</span></div>
        <div class="vip-progress"><div class="vip-progress-fill" data-vip-bar="100" style="width:0%"></div></div>
        <div class="vip-progress-foot"><span>আপনি সব VIP সুবিধা আনলক করেছেন / All VIP benefits unlocked</span></div>
      </div>`;

  const nextPreview = st.nextLevel
    ? `<div class="vip-next-preview">
        <div class="np-l"><div class="np-k">Next level reward preview</div>
          <div class="np-v">${esc(st.nextLevel.icon)} ${esc(st.nextLevel.name)} ${esc(st.nextLevel.nameBn || '')}</div>
          <div class="np-sub">Cashback ${st.nextLevel.cashbackPct}% · Withdraw ${fmtMoney(st.nextLevel.dailyWithdrawLimit, 0)} · ${esc(st.nextLevel.withdrawalPriority)} priority${st.nextLevel.personalManager ? ' · 👤 Manager' : ''}</div>
        </div>
        <div class="np-gift">🎁<small>Level-up gift</small>${fmtMoney(st.nextLevel.levelUpGift, 0)}</div>
      </div>`
    : `<div class="vip-next-preview">
        <div class="np-l"><div class="np-k">Diamond VIP</div><div class="np-v">${esc(lv.icon)} সর্বোচ্চ টিয়ার</div>
          <div class="np-sub">Cashback ${lv.cashbackPct}% · Withdraw ${fmtMoney(lv.dailyWithdrawLimit, 0)} · ${lv.personalManager ? '👤 Personal manager' : ''}</div></div>
        <div class="np-gift">💎<small>Top tier</small>MAX</div>
      </div>`;

  const body = activeTab === 'tasks' ? tasksHtml(data) : activeTab === 'rewards' ? rewardsHtml(data) : benefitsHtml(data);

  return `<div class="vip-page" style="--lv:${esc(lv.color)};--lv2:${esc(lv.color2)}">
    <div class="vip-back-row">
      <a class="vip-back" href="#/lobby">← লবি / Lobby</a>
      <span class="vip-page-title">VIP Center · ভিআইপি সেন্টার</span>
    </div>

    <section class="vip-hero">
      <div class="vip-hero-top">
        <div class="vip-shield" aria-hidden="true"><span>${esc(lv.icon)}</span></div>
        <div class="vip-hero-id">
          <div class="vip-hero-kicker">VIP LEVEL ${st.levelIndex + 1} / ${levels.length}</div>
          <div class="vip-hero-level"><h1>${esc(lv.name)}</h1><span class="bn">${esc(lv.nameBn || '')}</span></div>
          <div class="vip-hero-player">${esc(st.player.name)} · @${esc(st.player.username)}</div>
        </div>
        <div class="vip-points-pill"><b>${fmtNum(st.points)}</b><small>VIP Points</small></div>
      </div>

      <div class="vip-hero-stats">
        <div class="vip-hstat"><div class="k">Monthly turnover</div><div class="v">${fmtMoney(st.monthlyTurnover, 0)}</div><div class="s">এই মাসের টার্নওভার</div></div>
        <div class="vip-hstat"><div class="k">Lifetime turnover</div><div class="v">${fmtMoney(st.totalTurnover, 0)}</div><div class="s">${fmtNum(st.totalBets)} rounds played</div></div>
        <div class="vip-hstat"><div class="k">Weekly cashback</div><div class="v gold">${lv.cashbackPct}%</div><div class="s">সাপ্তাহিক ক্যাশব্যাক</div></div>
        <div class="vip-hstat"><div class="k">Daily withdraw</div><div class="v">${fmtMoney(lv.dailyWithdrawLimit, 0)}</div><div class="s">${esc(lv.withdrawalPriority)} priority</div></div>
      </div>

      ${progressHtml}

      <div class="vip-keep-chip ${keepOk ? 'ok' : 'warn'}">
        ${keepOk
    ? `✓ লেভেল ধরে রাখার শর্ত পূরণ (${fmtMoney(st.keep.required, 0)} / ৫০%) · Keep requirement met`
    : `⚠️ ${esc(lv.name)} ধরে রাখতে আরও ${fmtMoney(st.keep.shortfall, 0)} টার্নওভার দরকার (${fmtMoney(st.keep.required, 0)})`}
      </div>

      ${nextPreview}
    </section>

    <div class="vip-ladder" aria-label="VIP level ladder">${ladder}</div>

    <div class="vip-tabs" role="tablist">
      <button class="vip-tab ${activeTab === 'benefits' ? 'active' : ''}" type="button" role="tab" data-vip-tab="benefits">সুবিধা<small>VIP Benefits</small></button>
      <button class="vip-tab ${activeTab === 'tasks' ? 'active' : ''}" type="button" role="tab" data-vip-tab="tasks">টাস্ক${claimableTasks ? `<span class="tab-badge">${claimableTasks}</span>` : ''}<small>VIP Tasks</small></button>
      <button class="vip-tab ${activeTab === 'rewards' ? 'active' : ''}" type="button" role="tab" data-vip-tab="rewards">রিওয়ার্ড${giftReady ? `<span class="tab-badge">${giftReady}</span>` : ''}<small>My Rewards</small></button>
    </div>

    ${body}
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
      view.innerHTML = `<div class="vip-page"><div class="vip-back-row"><a class="vip-back" href="#/lobby">← লবি / Lobby</a></div>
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

  const bind = () => {
    const view = document.getElementById('view');
    if (!view) return;
    view.querySelectorAll('[data-vip-tab]').forEach((b) => b.addEventListener('click', () => {
      activeTab = b.dataset.vipTab;
      draw();
    }));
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
    const giftBtn = view.querySelector('#vipClaimGift');
    if (giftBtn) {
      giftBtn.addEventListener('click', async () => {
        if (giftBtn.disabled) return;
        giftBtn.disabled = true;
        giftBtn.innerHTML = '<span class="spinner"></span>';
        try {
          const r = (await api('/vip/level-gift/claim', { method: 'POST' })).data;
          current = r.vip;
          cached = current;
          cachedAt = Date.now();
          ctx.toast(`লেভেল-আপ গিফট যোগ হয়েছে: ${fmtMoney(r.claim.amount, 0)} 🎁`, 'success');
          ctx.updateBalanceChip(r.balance);
          draw();
        } catch (e) {
          ctx.toast(e.message || 'গিফট ক্লেইম করা যায়নি', 'error');
          await reload();
        }
      });
    }
  };

  draw();
}
