/* ============================================================
   BigWin1CR Admin — Bonuses management view (LV666-style engine)
   Rendered inside public/admin.js via renderAdminBonuses(ctx).
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const PROGRAM_META = {
  first_deposit: { icon: '🎁', kind: 'deposit' },
  deposit: { icon: '💎', kind: 'deposit' },
  daily_deposit: { icon: '⚡', kind: 'deposit' },
  referral: { icon: '🤝', kind: 'referral' },
  signin: { icon: '📅', kind: 'signin' },
  manual: { icon: '🎫', kind: 'manual' },
};

let adminStyleInjected = false;
function injectAdminStyle() {
  if (adminStyleInjected || document.getElementById('bnAdminStyle')) return;
  adminStyleInjected = true;
  const st = document.createElement('style');
  st.id = 'bnAdminStyle';
  st.textContent = `
    .bn-admin-prog-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 12px; }
    .bn-admin-prog { border: 1px solid rgba(255,255,255,.09); border-radius: 16px; padding: 14px; background: linear-gradient(165deg, rgba(24,30,58,.85), rgba(14,18,36,.9)); }
    .bn-admin-prog.is-off { opacity: .72; }
    .bn-admin-prog-head { display: flex; align-items: center; gap: 10px; margin-bottom: 10px; }
    .bn-admin-prog-head .ico { font-size: 24px; }
    .bn-admin-prog-head b { display: block; font-size: 14px; }
    .bn-admin-prog-head small { display: block; color: #8792b4; font-size: 11px; }
    .bn-admin-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
    .bn-admin-fields .field { gap: 4px; }
    .bn-admin-fields .field label { font-size: 11px; color: #9aa3c0; }
    .bn-admin-fields .input { min-height: 38px; padding: 6px 9px; font-size: 12.5px; }
    .bn-admin-fields .wide { grid-column: 1 / -1; }
    .bn-admin-grant-form { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; align-items: end; }
    .bn-admin-grant-form .field { gap: 4px; }
    .bn-admin-grant-form .input, .bn-admin-grant-form .select { min-height: 40px; }
    .bn-admin-top-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 14px; }
    .bn-admin-top-grid > * { min-width: 0; }
    .bn-admin-top-grid .table-wrap { max-width: 100%; }
    @media (max-width: 760px) {
      .bn-admin-top-grid { grid-template-columns: minmax(0, 1fr); }
      .bn-admin-fields { grid-template-columns: repeat(2, minmax(0, 1fr)); }
      .bn-admin-grant-form { grid-template-columns: 1fr 1fr; }
      .bn-admin-grant-form .wide { grid-column: 1 / -1; }
    }
    @media (max-width: 420px) {
      .bn-admin-grant-form { grid-template-columns: 1fr; }
    }
  `;
  document.head.appendChild(st);
}

function numField(id, name, label, value, opts = {}) {
  return `<div class="field"><label>${label}</label><input class="input" type="number" name="${id}.${name}" value="${Number(value) || 0}" min="${opts.min ?? 0}" max="${opts.max ?? ''}" step="${opts.step ?? 1}" /></div>`;
}

function programCard(p) {
  const meta = PROGRAM_META[p.id] || { icon: '🎁', kind: 'deposit' };
  let fields = '';
  if (meta.kind === 'deposit') {
    fields = `
      ${numField(p.id, 'percent', 'Bonus %', p.percent, { max: 1000, step: 0.1 })}
      ${numField(p.id, 'max', 'সর্বোচ্চ বোনাস ৳ (cap)', p.max, { max: 10000000 })}
      ${numField(p.id, 'minDeposit', 'সর্বনিম্ন ডিপোজিট ৳', p.minDeposit, { max: 10000000 })}
      ${numField(p.id, 'turnoverX', 'টার্নওভার x', p.turnoverX, { max: 500, step: 0.5 })}
      ${numField(p.id, 'validDays', 'মেয়াদ (দিন)', p.validDays, { min: 1, max: 365 })}
      ${p.id === 'daily_deposit' ? `<label class="switch wide" style="grid-column:1/-1"><input type="checkbox" name="${p.id}.oncePerDay" ${p.oncePerDay !== false ? 'checked' : ''} /><span class="track"></span><span>দিনে একবার (once per day)</span></label>` : ''}`;
  } else if (meta.kind === 'referral') {
    fields = `
      ${numField(p.id, 'reward', 'রিওয়ার্ড ৳ (প্রতি বন্ধু)', p.reward, { max: 1000000 })}
      ${numField(p.id, 'minFriendDeposit', 'বন্ধুর ন্যূনতম ডিপোজিট ৳', p.minFriendDeposit, { max: 10000000 })}
      ${numField(p.id, 'turnoverX', 'টার্নওভার x', p.turnoverX, { max: 500, step: 0.5 })}
      ${numField(p.id, 'validDays', 'মেয়াদ (দিন)', p.validDays, { min: 1, max: 365 })}
      ${numField(p.id, 'maxReferralsPerDay', 'দৈনিক রেফারেল সীমা', p.maxReferralsPerDay, { max: 10000 })}`;
  } else if (meta.kind === 'signin') {
    fields = `
      <div class="field wide"><label>দৈনিক রিওয়ার্ড তালিকা (৳, কমা দিয়ে আলাদা — দিন ১ থেকে)</label>
        <input class="input" type="text" name="${p.id}.rewards" value="${(p.rewards || []).join(', ')}" placeholder="10, 20, 30, 50, 75, 100, 150" />
      </div>
      <label class="switch" style="grid-column:1/-1"><input type="checkbox" name="${p.id}.streakReset" ${p.streakReset !== false ? 'checked' : ''} /><span class="track"></span><span>দিন শেষে স্ট্রিক রিসেট (streak reset)</span></label>`;
  }
  return `<div class="bn-admin-prog ${p.enabled ? '' : 'is-off'}" data-prog-card="${p.id}">
    <div class="bn-admin-prog-head">
      <span class="ico">${meta.icon}</span>
      <div style="flex:1;min-width:0"><b>${p.nameBn || p.name} <span class="muted" style="font-weight:500;font-size:11px">${p.name || p.id}</span></b><small class="mono">${p.id}</small></div>
      <label class="switch"><input type="checkbox" name="${p.id}.enabled" ${p.enabled ? 'checked' : ''} /><span class="track"></span><span>${p.enabled ? 'Enabled' : 'Off'}</span></label>
    </div>
    <div class="bn-admin-fields">${fields}</div>
  </div>`;
}

function grantBadge(status) {
  const cls = status === 'active' ? 'badge-gold' : status === 'completed' ? 'badge-green' : 'badge-red';
  return `<span class="badge ${cls}">${status.toUpperCase()}</span>`;
}

export async function renderAdminBonuses(ctx) {
  const { api, toast, esc, fmtMoney, fmtNum, fmtDate } = ctx;
  injectAdminStyle();
  let data;
  try { data = (await api('/admin/bonuses')).data; }
  catch (e) {
    const view = $('#adminView');
    if (view) view.innerHTML = `<div class="empty-state"><div class="big">⚠️</div><b>বোনাস লোড করা যায়নি</b>${esc(e.message || '')}</div>`;
    return;
  }
  const programs = data.config?.programs || [];
  const stats = data.stats || {};
  const content = `
    <div class="panel-head">
      <div><h2 style="margin:0;font-size:18px">💰 বোনাস ম্যানেজমেন্ট <span class="muted" style="font-size:12px;font-weight:500">LV666-style bonus engine</span></h2>
      <div class="muted small">ডিপোজিট অনুমোদনের সময় প্রথম/রিলোড/ডেইলি ডিপোজিট বোনাস, রেফারেল রিওয়ার্ড ও ডেইলি সাইন-ইন স্বয়ংক্রিয়ভাবে প্রয়োগ হয়।</div></div>
      <button class="btn btn-sm" id="bnAdminRefresh">↻ Refresh</button>
    </div>

    <div class="stat-grid mb-2">
      <div class="stat-card" style="--accent:#f5b942"><span class="icon">🎁</span><div class="label">মোট গ্রান্ট (Total granted)</div><div class="value">${fmtMoney(stats.totalGrantedAmount || 0, 0)}</div><div class="foot">${fmtNum(stats.totalGrantedCount || 0)} grants · active ${fmtNum(stats.activeCount || 0)} · completed ${fmtNum(stats.completedCount || 0)} · expired ${fmtNum(stats.expiredCount || 0)}</div></div>
      <div class="stat-card" style="--accent:#22c55e"><span class="icon">⚡</span><div class="label">চলমান বোনাস (Active liability)</div><div class="value">${fmtMoney(stats.activeAmount || 0, 0)}</div><div class="foot">${fmtNum(stats.activeCount || 0)} active grants awaiting turnover</div></div>
      <div class="stat-card" style="--accent:#22d3ee"><span class="icon">📅</span><div class="label">সাইন-ইন ক্লেইম (Sign-in claims)</div><div class="value">${fmtNum(stats.signinClaimsCount || 0)}</div><div class="foot">Daily check-in claims recorded</div></div>
      <div class="stat-card" style="--accent:#7c5cff"><span class="icon">🤝</span><div class="label">রেফারেল রিওয়ার্ড (Referrals)</div><div class="value">${fmtMoney(stats.totalReferralReward || 0, 0)}</div><div class="foot">${fmtNum(stats.rewardedReferrals || 0)} rewarded / ${fmtNum(stats.referralsCount || 0)} total referrals</div></div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>⚙️ বোনাস প্রোগ্রাম কনফিগারেশন <span class="muted small" style="font-weight:500">Edit programs</span></h3>
        <button class="btn btn-violet btn-sm" type="submit" form="bonusProgramsForm" id="bnSavePrograms">💾 সব পরিবর্তন সেভ করুন</button></div>
      <form id="bonusProgramsForm">
        <div class="bn-admin-prog-grid">${programs.map(programCard).join('')}</div>
      </form>
      <div class="muted small mt-1">শতাংশ/সীমা/টার্নওভার/মেয়াদ এখানে বদলালে নতুন গ্রান্ট থেকে সঙ্গে সঙ্গে প্রযোজ্য হবে; আগের গ্রান্টের শর্ত অপরিবর্তিত থাকে।</div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>🎫 ম্যানুয়াল বোনাস গ্রান্ট <span class="muted small" style="font-weight:500">Support cases</span></h3></div>
      <form id="bnManualGrantForm" class="bn-admin-grant-form">
        <div class="field"><label>প্লেয়ার / Player</label>
          <select class="select input" name="playerId" required>
            <option value="">— নির্বাচন করুন —</option>
            ${(stats.players || []).map((p) => `<option value="${esc(p.id)}">${esc(p.name)} (@${esc(p.username)}) · ${esc(p.id)}${p.status !== 'active' ? ' [' + esc(p.status) + ']' : ''}</option>`).join('')}
          </select>
        </div>
        <div class="field"><label>প্রোগ্রাম / Program</label>
          <select class="select input" name="program">
            ${programs.map((p) => `<option value="${esc(p.id)}">${esc(p.nameBn || p.name)} (${esc(p.id)})</option>`).join('')}
            <option value="manual" selected>Manual / Support bonus</option>
          </select>
        </div>
        <div class="field"><label>পরিমাণ ৳ / Amount</label><input class="input" type="number" name="amount" min="1" step="1" placeholder="যেমন 500" required /></div>
        <div class="field"><label>টার্নওভার x (ঐচ্ছিক)</label><input class="input" type="number" name="turnoverX" min="0" max="500" step="0.5" placeholder="auto" /></div>
        <div class="field"><label>মেয়াদ দিন (ঐচ্ছিক)</label><input class="input" type="number" name="validDays" min="1" max="365" placeholder="auto" /></div>
        <div class="field" style="grid-column:1/-1"><label>নোট / Reason (support ticket)</label><input class="input" type="text" name="note" maxlength="160" placeholder="যেমন: Support compensation — ticket #1234" /></div>
        <div class="field" style="grid-column:1/-1"><button class="btn btn-primary" type="submit" id="bnManualGrantBtn">🎁 গ্রান্ট করুন</button></div>
      </form>
    </div>

    <div class="bn-admin-top-grid mb-2">
      <div class="card">
        <div class="panel-head"><h3>🏆 টপ রেফারার <span class="muted small" style="font-weight:500">Top referrers</span></h3></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>প্লেয়ার</th><th class="text-right">রেফারেল</th><th class="text-right">রিওয়ার্ডেড</th><th class="text-right">মোট রিওয়ার্ড</th></tr></thead>
          <tbody>${(stats.topReferrers || []).length ? stats.topReferrers.map((r) => `<tr><td><b>${esc(r.name)}</b><div class="muted small">@${esc(r.username)} · ${esc(r.playerId)}</div></td><td class="text-right">${fmtNum(r.referrals)}</td><td class="text-right">${fmtNum(r.rewarded)}</td><td class="text-right gold"><b>${fmtMoney(r.totalReward || 0, 0)}</b></td></tr>`).join('') : '<tr><td colspan="4" class="empty">কোনো রেফারেল নেই</td></tr>'}</tbody>
        </table></div>
      </div>
      <div class="card">
        <div class="panel-head"><h3>🕘 সাম্প্রতিক সাইন-ইন ক্লেইম <span class="muted small" style="font-weight:500">Recent claims</span></h3></div>
        <div class="table-wrap"><table class="table">
          <thead><tr><th>প্লেয়ার</th><th>দিন / স্ট্রিক</th><th class="text-right">রিওয়ার্ড</th><th>সময়</th></tr></thead>
          <tbody>${(stats.recentSignins || []).length ? stats.recentSignins.map((c) => `<tr><td><b>${esc(c.playerName)}</b><div class="muted small">@${esc(c.playerUsername)}</div></td><td>দিন ${fmtNum(c.day)} · স্ট্রিক ${fmtNum(c.streak)}</td><td class="text-right gold"><b>+${fmtMoney(c.reward || 0, 0)}</b></td><td class="nowrap muted small">${esc(fmtDate(c.createdAt))}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">কোনো সাইন-ইন ক্লেইম নেই</td></tr>'}</tbody>
        </table></div>
      </div>
    </div>

    <div class="card mb-2">
      <div class="panel-head"><h3>🎫 সাম্প্রতিক বোনাস গ্রান্ট <span class="muted small" style="font-weight:500">Recent grants</span></h3><span class="badge badge-gold">${fmtNum((stats.recentGrants || []).length)} shown</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Grant ID</th><th>প্লেয়ার</th><th>প্রোগ্রাম</th><th class="text-right">পরিমাণ</th><th>স্ট্যাটাস</th><th>টার্নওভার</th><th>মেয়াদ</th><th>তৈরি</th></tr></thead>
        <tbody>${(stats.recentGrants || []).length ? stats.recentGrants.map((g) => {
          const meta = PROGRAM_META[g.program] || { icon: '🎁' };
          return `<tr>
            <td class="mono small">${esc(g.id)}<div class="muted small">${esc(g.ref || '')}</div></td>
            <td><b>${esc(g.playerName)}</b><div class="muted small">@${esc(g.playerUsername)}</div></td>
            <td>${meta.icon} ${esc(g.program)}</td>
            <td class="text-right gold"><b>+${fmtMoney(g.amount || 0, 2)}</b></td>
            <td>${grantBadge(g.status)}</td>
            <td class="small nowrap">${fmtMoney(g.turnoverDone || 0, 0)} / ${fmtMoney(g.turnoverRequired || 0, 0)}</td>
            <td class="small nowrap muted">${esc(fmtDate(g.expiresAt))}</td>
            <td class="small nowrap muted">${esc(fmtDate(g.createdAt))}</td>
          </tr>`;
        }).join('') : '<tr><td colspan="8" class="empty">কোনো বোনাস গ্রান্ট নেই</td></tr>'}</tbody>
      </table></div>
    </div>

    <div class="card">
      <div class="panel-head"><h3>🤝 রেফারেল রিওয়ার্ড হিস্ট্রি <span class="muted small" style="font-weight:500">Referral rewards</span></h3></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>রেফারার</th><th>রেফার্ড প্লেয়ার</th><th class="text-right">রিওয়ার্ড</th><th>স্ট্যাটাস</th><th>সময়</th></tr></thead>
        <tbody>${(stats.recentReferralRewards || []).length ? stats.recentReferralRewards.map((r) => `<tr>
          <td><b>${esc(r.referrerName)}</b><div class="muted small">@${esc(r.referrerUsername)}</div></td>
          <td><b>${esc(r.refereeName)}</b><div class="muted small">@${esc(r.refereeUsername)}</div></td>
          <td class="text-right gold"><b>+${fmtMoney(r.rewardAmount || 0, 0)}</b></td>
          <td><span class="badge badge-green">REWARDED</span></td>
          <td class="small nowrap muted">${esc(fmtDate(r.rewardedAt || r.createdAt))}</td>
        </tr>`).join('') : '<tr><td colspan="5" class="empty">কোনো রেফারেল রিওয়ার্ড নেই</td></tr>'}</tbody>
      </table></div>
    </div>`;

  $('#app').innerHTML = ctx.adminShell('bonuses', { bn: 'বোনাস', en: 'Bonuses' }, content);
  ctx.bindShell();

  $('#bnAdminRefresh')?.addEventListener('click', () => ctx.render());

  // Save programs
  $('#bonusProgramsForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = programs.map((p) => {
      const meta = PROGRAM_META[p.id] || { kind: 'deposit' };
      const out = { id: p.id, enabled: fd.get(`${p.id}.enabled`) === 'on' };
      const num = (name) => Number(fd.get(`${p.id}.${name}`));
      if (meta.kind === 'deposit') {
        out.percent = num('percent'); out.max = num('max'); out.minDeposit = num('minDeposit');
        out.turnoverX = num('turnoverX'); out.validDays = num('validDays');
        if (p.id === 'daily_deposit') out.oncePerDay = fd.get(`${p.id}.oncePerDay`) === 'on';
      } else if (meta.kind === 'referral') {
        out.reward = num('reward'); out.minFriendDeposit = num('minFriendDeposit');
        out.turnoverX = num('turnoverX'); out.validDays = num('validDays'); out.maxReferralsPerDay = num('maxReferralsPerDay');
      } else if (meta.kind === 'signin') {
        const raw = String(fd.get(`${p.id}.rewards`) || '');
        out.rewards = raw.split(/[,\s]+/).filter(Boolean).map(Number);
        out.streakReset = fd.get(`${p.id}.streakReset`) === 'on';
      }
      return out;
    });
    const btn = $('#bnSavePrograms');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> সেভ হচ্ছে…'; }
    try {
      const r = await api('/admin/bonuses', { method: 'PUT', body: { programs: payload } });
      toast(r.data.changed?.length ? `বোনাস কনফিগ সেভ হয়েছে (${r.data.changed.join(', ')})` : 'কোনো পরিবর্তন নেই', 'success');
      await ctx.render();
    } catch (err) {
      toast(err.message || 'কনফিগ সেভ ব্যর্থ', 'error');
      if (btn) { btn.disabled = false; btn.textContent = '💾 সব পরিবর্তন সেভ করুন'; }
    }
  });

  // Manual grant
  $('#bnManualGrantForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = {
      playerId: fd.get('playerId'),
      program: fd.get('program') || 'manual',
      amount: Number(fd.get('amount')),
      note: String(fd.get('note') || '').trim(),
    };
    if (fd.get('turnoverX') !== '') body.turnoverX = Number(fd.get('turnoverX'));
    if (fd.get('validDays') !== '') body.validDays = Number(fd.get('validDays'));
    if (!body.playerId) { toast('প্লেয়ার নির্বাচন করুন', 'error'); return; }
    if (!Number.isFinite(body.amount) || body.amount <= 0) { toast('সঠিক পরিমাণ দিন', 'error'); return; }
    const btn = $('#bnManualGrantBtn');
    if (btn) { btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> গ্রান্ট হচ্ছে…'; }
    try {
      const r = await api('/admin/bonuses/grant', { method: 'POST', body });
      toast(`ম্যানুয়াল বোনাস গ্রান্ট সফল: ${fmtMoney(r.data.grant.amount)} → ${r.data.grant.playerId}`, 'success');
      await ctx.render();
    } catch (err) {
      toast(err.message || 'গ্রান্ট ব্যর্থ', 'error');
      if (btn) { btn.disabled = false; btn.textContent = '🎁 গ্রান্ট করুন'; }
    }
  });
}
