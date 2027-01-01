/* BigWin1CR — player payment pages (Deposit / Withdrawal / Records).
   Loaded by app.js and rendered through the shared player shell. Live manual mobile-banking deposit/withdraw with admin verification. */

const STATUS_BADGE = { pending: 'badge-amber', completed: 'badge-green', rejected: 'badge-red' };
const STATUS_TEXT = { pending: 'PENDING', completed: 'APPROVED', rejected: 'REJECTED' };

function payTabs(active) {
  const tabs = [['deposit', '⬇️ Deposit'], ['withdraw', '⬆️ Withdraw'], ['records', '🧾 Records']];
  return `<div class="pay-tabs">${tabs.map(([k, l]) => `<a class="pay-tab ${active === k ? 'active' : ''}" href="#/${k}">${l}</a>`).join('')}</div>`;
}

const METHOD_LOGOS = { bkash: '/img/pay/bkash.png', nagad: '/img/pay/nagad.png', rocket: '/img/pay/rocket.png', usdt: '/img/pay/usdt.png' };
function methodLogo(m) {
  const key = Object.keys(METHOD_LOGOS).find((k) => String(m.id || '').toLowerCase().includes(k) || String(m.name || '').toLowerCase().includes(k));
  return key ? METHOD_LOGOS[key] : '';
}
function shortMoney(n) {
  const v = Number(n || 0);
  return v >= 1000 ? `${Math.round(v / 100) / 10}K` : String(v);
}

const ICO = {
  back: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg>',
  msg: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H8l-4 3.5V5a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2z"/><path d="M8 9h8M8 13h5"/></svg>',
  headset: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14v-2a8 8 0 0 1 16 0v2"/><path d="M4 14h3v5H5a1 1 0 0 1-1-1zM20 14h-3v5h2a1 1 0 0 0 1-1z"/><path d="M17 19a3 3 0 0 1-3 3h-2"/></svg>',
  history: '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l3 2"/></svg>',
  copy: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/></svg>',
  plus: '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  check: '<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>',
};

function payTopbar({ title, right = '', back = '#/lobby' }) {
  return `<header class="pw-topbar">
    <a class="pw-tb-btn" href="${back}" aria-label="Back">${ICO.back}</a>
    <div class="pw-tb-title">${title}</div>
    <div class="pw-tb-right">${right}</div>
  </header>`;
}

function methodCards(methods, selectedId) {
  return `<div class="pay-methods">${methods.map((m) => {
    const logo = methodLogo(m);
    return `
    <button type="button" class="pay-method ${m.id === selectedId ? 'active' : ''}" data-method="${m.id}" style="--pm:${m.color || '#7c5cff'}">
      <span class="pm-check" aria-hidden="true">✓</span>
      ${m.bonusPercent ? `<span class="pm-bonus">+${m.bonusPercent}%</span>` : ''}
      <span class="pm-logo">${logo ? `<img src="${logo}" alt="${m.name} logo" loading="lazy" />` : `<span class="pm-icon">${m.icon || '💳'}</span>`}</span>
      <span class="pm-body"><b>${m.name}</b><small>${m.nameBn || ''} · ${m.accountType || ''}</small><span class="pm-range">৳${shortMoney(m.minAmount)} – ৳${shortMoney(m.maxAmount)}</span></span>
      <span class="pm-fee">fee ${m.feePercent || 0}%</span>
    </button>`;
  }).join('')}</div>`;
}

function copyBtn(text) {
  return `<button type="button" class="btn btn-sm" data-copy="${encodeURIComponent(text)}">📋 Copy</button>`;
}

function bindCopy(root, toast) {
  root.querySelectorAll('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    const text = decodeURIComponent(b.dataset.copy);
    try { await navigator.clipboard.writeText(text); toast('কপি হয়েছে', 'success'); }
    catch { toast(text, 'info'); }
  }));
}

function maskAccount(num) {
  const s = String(num || '');
  if (s.length <= 4) return s;
  return '****' + s.slice(-4);
}

function fmtFullDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

function normalizePhone(raw) {
  let s = String(raw ?? '').trim().replace(/[\s\-()]/g, '');
  if (s.startsWith('+880')) s = '0' + s.slice(4);
  else if (s.startsWith('880') && s.length === 13) s = '0' + s.slice(3);
  return s;
}
function isMobileMethod(m) {
  return /bkash|nagad|rocket/i.test(`${m?.id || ''} ${m?.name || ''}`);
}
function logoBlock(m, cls = '') {
  const logo = methodLogo(m);
  return `<span class="${cls}">${logo ? `<img src="${logo}" alt="${m.name}" loading="lazy" />` : `<span class="pw-emoji">${m.icon || '💳'}</span>`}</span>`;
}

function recordCard(t, esc, fmtMoney, fmtDate) {
  const st = t.status === 'completed' ? 'approved' : t.status;
  const isDep = t.type === 'deposit';
  return `<div class="pay-record">
    <div class="pr-top">
      <div class="row" style="gap:10px;min-width:0">
        <span class="txn-icon txn-${esc(t.type)}">${isDep ? '⬇️' : '⬆️'}</span>
        <div style="min-width:0">
          <div style="font-weight:800;font-size:13.5px">${isDep ? 'Deposit' : 'Withdrawal'} · ${esc(t.method || '—')}</div>
          <div class="muted small">${esc(t.id)} · ${esc(fmtDate(t.createdAt))}</div>
        </div>
      </div>
      <div class="text-right nowrap">
        <div style="font-weight:800" class="${isDep ? 'green' : 'red'}">${fmtMoney(t.amount)}</div>
        <span class="badge ${STATUS_BADGE[t.status] || ''}">${STATUS_TEXT[t.status] || esc(t.status)}</span>
      </div>
    </div>
    <div class="pr-meta">
      ${t.accountNumber ? `<span>${isDep ? 'From' : 'To'}: <b>${esc(t.accountNumber)}</b></span>` : ''}
      ${isDep && t.bonusAmount ? `<span class="green">Bonus +${fmtMoney(t.bonusAmount)} (${t.bonusPercent}%)</span>` : ''}
      ${isDep && t.netAmount ? `<span>Net credit: <b>${fmtMoney(t.netAmount)}</b></span>` : ''}
      ${!isDep && t.feeAmount ? `<span>Fee ${fmtMoney(t.feeAmount)} (${t.feePercent}%)</span>` : ''}
      ${!isDep && t.netAmount ? `<span>Net payout: <b>${fmtMoney(t.netAmount)}</b></span>` : ''}
      ${t.ref ? `<span class="mono muted">${esc(t.ref)}</span>` : ''}
    </div>
    ${t.note ? `<div class="muted small" style="margin-top:6px">${esc(t.note)}</div>` : ''}
  </div>`;
}

export async function renderPayPage(name, ctx) {
  const { shell, state, api, toast, modal, esc, fmtMoney, fmtNum, fmtDate, navigate, updateBalanceChip } = ctx;
  document.querySelectorAll('.pw-overlay').forEach((el) => el.remove());
  const activeNav = ['deposit', 'withdraw', 'records'].includes(name) ? 'deposit' : 'wallet';
  const view = (html, mode = '') => {
    document.querySelector('#app').innerHTML = shell(activeNav, html);
    document.querySelector('.bw-shell')?.classList.toggle('pw-mode', mode === 'pay');
  };

  /* ================================ DEPOSIT ================================ */
  if (name === 'deposit') {
    view(`<div class="loading-screen"><span class="spinner"></span><span>ডিপোজিট লোড হচ্ছে…</span></div>`, 'pay');
    let data;
    try { data = (await api('/payment-methods')).data; }
    catch (e) { view(`<div class="empty-state"><div class="big">💳</div><b>পেমেন্ট মেথড লোড হয়নি</b>${esc(e.message)}</div>`, 'pay'); return; }
    const methods = data.methods || [];
    if (!methods.length) { view(`<div class="empty-state"><div class="big">💳</div><b>কোনো পেমেন্ট মেথড চালু নেই</b>এডমিন Payment Methods থেকে মেথড চালু করুন।</div>`, 'pay'); return; }
    const limits = data.limits || {};
    let selected = methods[0];
    let joinPromo = true;
    let amount = 0;
    const QUICK = [100, 200, 500, 1000, 3000, 5000, 10000, 20000];

    const rangeFor = (m) => {
      const min = Math.max(Number(m.minAmount || 0), Number(limits.minDeposit ?? 0));
      const max = Math.min(Number(m.maxAmount || 500000), Number(limits.maxDeposit ?? 500000));
      return { min, max };
    };

    const html = `
      <div class="pw-page pw-deposit">
        ${payTopbar({
          title: 'Deposit',
          right: `<a class="pw-tb-btn pw-tb-badge" href="#/records" aria-label="Messages"><span class="pw-badge">6</span>${ICO.msg}</a><button type="button" class="pw-tb-btn" id="pwSupportBtn" aria-label="Support">${ICO.headset}</button>`,
        })}
        <div class="pw-inner">
          <section class="pw-card">
            <div class="pw-card-head"><h3><i class="pw-dot"></i>Deposit Method</h3><a class="pw-more" href="#/records">More ›</a></div>
            <div class="pw-method-grid" id="depMethodGrid">
              ${methods.map((m) => `
                <button type="button" class="pw-method-card ${m.id === selected.id ? 'active' : ''}" data-dep-method="${m.id}" style="--pm:${m.color || '#e2136e'}">
                  ${logoBlock(m, 'pw-m-logo')}
                  <span class="pw-m-text"><b>${esc(m.name)}</b>${m.accountType ? `<small>${esc(m.accountType)}</small>` : ''}</span>
                  ${m.bonusPercent ? `<span class="pw-m-bonus">+${m.bonusPercent}%</span>` : ''}
                </button>`).join('')}
            </div>
          </section>

          <section class="pw-card">
            <div class="pw-card-head"><h3><i class="pw-dot"></i>Payment Channel</h3><span class="pw-more pw-muted">More ›</span></div>
            <div id="depChannel"></div>
          </section>

          <section class="pw-card">
            <div class="pw-card-head"><h3><i class="pw-dot"></i>Deposit Amount</h3></div>
            <div class="pw-amount-box">
              <span class="pw-taka">৳</span>
              <input id="depAmount" class="pw-amount-input" type="number" inputmode="numeric" min="0" step="1" placeholder="Please enter amount" autocomplete="off" />
            </div>
            <div class="pw-limit" id="depLimit"></div>
            <div class="pw-quick-grid" id="depQuick">
              ${QUICK.map((a) => `<button type="button" class="pw-quick" data-quick="${a}">${fmtNum(a)}</button>`).join('')}
            </div>
          </section>

          <section class="pw-card">
            <div class="pw-card-head">
              <h3><i class="pw-dot"></i>Promotion</h3>
              <div class="pw-promo-toggle" role="group" aria-label="Promotion">
                <button type="button" data-promo="join" class="active">Join</button>
                <button type="button" data-promo="skip">Don't Join</button>
              </div>
            </div>
            <div class="pw-promo-hint" id="depPromoHint"></div>
          </section>
        </div>

        <div class="pw-stickybar">
          <div class="pw-sticky-inner">
            <div class="pw-summary-row">
              <div class="pw-sum-cell"><small>DEPOSIT</small><b id="depSumDeposit">৳0</b></div>
              <span class="pw-sum-div"></span>
              <div class="pw-sum-cell"><small>GET</small><b id="depSumGet">৳0</b></div>
              <span class="pw-sum-div"></span>
              <div class="pw-sum-cell"><small>BONUS</small><b id="depSumBonus">—</b></div>
              <button type="button" class="pw-detail-link" id="depDetailBtn">Detail ›</button>
            </div>
            <button type="button" class="pw-confirm-btn" id="depConfirmBtn">Confirm Deposit</button>
          </div>
        </div>
      </div>`;
    view(html, 'pay');

    const amountInput = document.querySelector('#depAmount');
    const channelEl = document.querySelector('#depChannel');
    const limitEl = document.querySelector('#depLimit');
    const promoHintEl = document.querySelector('#depPromoHint');
    const quickEl = document.querySelector('#depQuick');

    const drawChannel = () => {
      const { min, max } = rangeFor(selected);
      channelEl.innerHTML = `<div class="pw-channel-card active">
        <b>${esc(selected.name)} · Manual</b>
        <span>৳${fmtNum(min)} – ৳${fmtNum(max)}</span>
      </div>
      <div class="pw-channel-note">${selected.accountType ? esc(selected.accountType) + ' · ' : ''}সরাসরি মোবাইল ব্যাংকিং — অ্যাডমিন যাচাই করে ব্যালেন্স যোগ করবে।</div>`;
      limitEl.textContent = `Limit: ৳${fmtNum(min)} - ৳${fmtNum(max)}`;
      amountInput.min = String(min); amountInput.max = String(max);
    };
    const drawPromo = () => {
      promoHintEl.innerHTML = `<span>প্রতিটি জমার জন্য পুরস্কার অর্জন করুন</span><b>≥ ৳${fmtNum(Math.max(100, Number(selected.minAmount || 0)))}</b>
        <small>${selected.bonusPercent ? `${esc(selected.name)} ডিপোজিটে ${selected.bonusPercent}% বোনাস (অ্যাডমিন অনুমোদনের পর)` : 'এই মেথডে বর্তমানে কোনো বোনাস নেই'}</small>`;
    };
    const calc = () => {
      const amt = Number(amountInput.value || 0);
      const bonus = joinPromo ? Math.round(amt * (Number(selected.bonusPercent) || 0)) / 100 : 0;
      return { amt, bonus, get: Math.round((amt + bonus) * 100) / 100 };
    };
    const drawSummary = () => {
      const { amt, bonus, get } = calc();
      document.querySelector('#depSumDeposit').textContent = fmtMoney(amt);
      document.querySelector('#depSumGet').textContent = fmtMoney(get);
      document.querySelector('#depSumBonus').textContent = bonus > 0 ? `+${fmtMoney(bonus)}` : '—';
      quickEl.querySelectorAll('[data-quick]').forEach((b) => b.classList.toggle('active', Number(b.dataset.quick) === amt));
      amount = amt;
    };

    const selectMethod = (m) => {
      selected = m;
      document.querySelectorAll('[data-dep-method]').forEach((b) => b.classList.toggle('active', b.dataset.depMethod === m.id));
      drawChannel(); drawPromo(); drawSummary();
    };

    document.querySelectorAll('[data-dep-method]').forEach((b) => b.addEventListener('click', () => {
      const m = methods.find((x) => x.id === b.dataset.depMethod);
      if (m) selectMethod(m);
    }));
    quickEl.querySelectorAll('[data-quick]').forEach((b) => b.addEventListener('click', () => {
      amountInput.value = b.dataset.quick; drawSummary();
    }));
    amountInput.addEventListener('input', drawSummary);
    document.querySelectorAll('[data-promo]').forEach((b) => b.addEventListener('click', () => {
      joinPromo = b.dataset.promo === 'join';
      document.querySelectorAll('[data-promo]').forEach((x) => x.classList.toggle('active', x === b));
      drawPromo(); drawSummary();
    }));
    document.querySelector('#pwSupportBtn')?.addEventListener('click', () => toast('সাপোর্টের জন্য ২৪/৭ হেল্পডেস্কে যোগাযোগ করুন', 'info'));
    document.querySelector('#depDetailBtn').addEventListener('click', () => {
      const { amt, bonus, get } = calc();
      modal({
        title: 'Deposit Detail',
        html: `<div class="pay-summary">
          <div class="ps-row"><span>Deposit amount</span><b>${fmtMoney(amt)}</b></div>
          <div class="ps-row green"><span>Bonus (${joinPromo ? (selected.bonusPercent || 0) : 0}%)</span><b>+${fmtMoney(bonus)}</b></div>
          <div class="ps-row"><span>Method</span><b>${esc(selected.name)}</b></div>
          <div class="ps-row ps-total"><span>Net credit after approval</span><b>${fmtMoney(get)}</b></div>
        </div>
        <p class="muted small mt-2" style="margin-bottom:0">অ্যাডমিন যাচাই করলে ব্যালেন্স যোগ হবে।</p>`,
        actions: [{ label: 'ঠিক আছে', cls: 'btn-primary' }],
      });
    });

    const openPayInstruction = (amt) => {
      const { min, max } = rangeFor(selected);
      if (!Number.isFinite(amt) || amt < min) { toast(`সর্বনিম্ন ডিপোজিট ৳${fmtNum(min)}`, 'error'); return; }
      if (amt > max) { toast(`সর্বোচ্চ ডিপোজিট ৳${fmtNum(max)}`, 'error'); return; }
      const accountNumber = String(selected.accountNumber || '').trim();
      const overlay = document.createElement('div');
      overlay.className = 'pw-overlay';
      overlay.innerHTML = `<div class="pw-pi-sheet" role="dialog" aria-modal="true" aria-label="Payment instruction">
        <div class="pw-pi-head">
          <div class="pw-pi-head-l">
            <div class="pw-pi-amt">BDT ${amt.toFixed(2)}</div>
            <div class="pw-pi-sub">কম বা বেশি ক্যাশআউট করবেন না</div>
          </div>
          <div class="pw-pi-head-r">
            <div class="pw-pi-brand"><b>PAY</b> SERVICE</div>
            <div class="pw-pi-lang"><span class="on">EN</span><span>বাং</span></div>
          </div>
          <button type="button" class="pw-pi-close" aria-label="Close">${ICO.close}</button>
        </div>
        <div class="pw-pi-body">
          <p class="pw-pi-warn">আপনি যদি টাকার পরিমাণ পরিবর্তন করেন (BDT ${amt.toFixed(2)}), আপনি ক্রেডিট পেতে সক্ষম হবেন না।</p>
          <div class="pw-pi-banner">
            ${logoBlock(selected, 'pw-pi-logo')}
            <b>${esc(selected.name)} Deposit</b>
          </div>
          <label class="pw-pi-label">Wallet No<span>*</span></label>
          <p class="pw-pi-note">এই ${esc(selected.name)} নাম্বারে শুধুমাত্র ক্যাশআউট গ্রহণ করা হয়</p>
          <div class="pw-pi-wallet">
            <span class="mono">${accountNumber ? esc(accountNumber) : '—'}</span>
            ${accountNumber ? `<button type="button" class="pw-pi-copy" data-copy="${encodeURIComponent(accountNumber)}" aria-label="Copy wallet number">${ICO.copy}</button>` : ''}
          </div>
          <label class="pw-pi-label" for="pwTrxInput">ক্যাশআউটের TrxID নাম্বারটি লিখুন <span>*</span> <em>(প্রয়োজন)</em></label>
          <button type="button" class="pw-pi-help" id="pwTrxHelp">কিভাবে TrxID পেতে হয় তা দেখতে ক্লিক করুন</button>
          <input id="pwTrxInput" class="pw-pi-input" type="text" autocomplete="off" placeholder="TrxID অবশ্যই পূরণ করতে হবে!" />
          <input id="pwSenderInput" class="pw-pi-input pw-pi-sender" type="text" inputmode="tel" autocomplete="off" placeholder="প্রেরকের নাম্বার (optional)" />
          <div class="pw-pi-error" id="pwTrxError" hidden></div>
          <button type="button" class="pw-pi-submit" id="pwTrxSubmit">নিশ্চিত</button>
          <div class="pw-pi-foot">
            <b>সতর্কতা:</b>
            <p>লেনদেন আইডি সঠিকভাবে পূরণ করতে হবে, অন্যথায় স্কোর বাতিল হবে!</p>
            <p>অনুগ্রহ করে নিশ্চিত হয়ে নিন যে আপনি ${esc(selected.name)} ডিপোজিট ওয়ালেট নাম্বারে ক্যাশআউট করেছেন। এই নাম্বারের অন্য কোন ওয়ালেট থেকে ক্যাশআউট করলে সেই টাকা পাওয়ার কোন সম্ভাবনা নাই।</p>
          </div>
        </div>
      </div>`;
      (document.querySelector('.pw-page') || document.body).appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelector('.pw-pi-close').addEventListener('click', close);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
      bindCopy(overlay, toast);
      overlay.querySelector('#pwTrxHelp').addEventListener('click', () => toast('অ্যাপ থেকে টাকা পাঠানোর পর SMS/হিস্ট্রিতে TrxID দেখুন', 'info'));
      const input = overlay.querySelector('#pwTrxInput');
      const senderInput = overlay.querySelector('#pwSenderInput');
      const errEl = overlay.querySelector('#pwTrxError');
      const submitBtn = overlay.querySelector('#pwTrxSubmit');
      const showErr = (msg) => { errEl.textContent = msg; errEl.hidden = false; };
      submitBtn.addEventListener('click', async () => {
        const trxId = input.value.trim();
        const senderNumber = senderInput.value.trim();
        errEl.hidden = true;
        if (!trxId) { showErr('TrxID অবশ্যই পূরণ করতে হবে!'); input.focus(); return; }
        submitBtn.disabled = true; submitBtn.innerHTML = '<span class="spinner"></span> যাচাই হচ্ছে…';
        try {
          const r = (await api('/payments/deposit', {
            method: 'POST',
            body: { methodId: selected.id, amount: amt, senderNumber, trxId },
          })).data;
          const tx = r.transaction;
          overlay.querySelector('.pw-pi-sheet').innerHTML = `
            <div class="pw-pi-success">
              <div class="pw-success-ico">${ICO.check}</div>
              <h3>ডিপোজিট রিকোয়েস্ট জমা হয়েছে</h3>
              <p class="pw-success-msg">অ্যাডমিন যাচাই করলে ব্যালেন্স যোগ হবে</p>
              <div class="pw-success-rows">
                <div><span>Amount</span><b>${fmtMoney(tx.amount)}</b></div>
                <div><span>Method</span><b>${esc(tx.method || selected.name)}</b></div>
                <div><span>Status</span><b class="pw-pending-pill">PENDING</b></div>
                <div><span>Transaction</span><b class="mono">${esc(tx.id)}</b></div>
              </div>
              <div class="pw-success-actions">
                <button type="button" class="pw-confirm-btn" id="pwSuccessRecords">Records দেখুন</button>
                <button type="button" class="pw-ghost-btn" id="pwSuccessClose">ঠিক আছে</button>
              </div>
            </div>`;
          overlay.querySelector('#pwSuccessRecords').addEventListener('click', () => { close(); navigate('#/records'); });
          overlay.querySelector('#pwSuccessClose').addEventListener('click', close);
          toast('ডিপোজিট রিকোয়েস্ট তৈরি হয়েছে — অ্যাডমিন যাচাইয়ের অপেক্ষায়', 'success');
        } catch (err) {
          showErr(err.message || 'রিকোয়েস্ট পাঠানো যায়নি');
          submitBtn.disabled = false; submitBtn.textContent = 'নিশ্চিত';
        }
      });
    };

    document.querySelector('#depConfirmBtn').addEventListener('click', () => {
      const amt = Number(amountInput.value || 0);
      const { min } = rangeFor(selected);
      if (!Number.isFinite(amt) || amt <= 0) { toast('অনুগ্রহ করে ডিপোজিট অ্যামাউন্ট দিন', 'error'); amountInput.focus(); return; }
      if (amt < min) { toast(`সর্বনিম্ন ডিপোজিট ৳${fmtNum(min)}`, 'error'); amountInput.focus(); return; }
      openPayInstruction(amt);
    });

    selectMethod(selected);
    return;
  }

  /* ================================ WITHDRAW ================================ */
  if (name === 'withdraw') {
    view(`<div class="loading-screen"><span class="spinner"></span><span>উইথড্র লোড হচ্ছে…</span></div>`, 'pay');
    let data, wallet, accData;
    try {
      const [mRes, wRes, aRes] = await Promise.all([
        api('/payment-methods'),
        api('/wallet'),
        api('/wallet/payout-accounts').catch(() => ({ data: { accounts: [] } })),
      ]);
      data = mRes.data; wallet = wRes.data; accData = aRes.data;
    } catch (e) {
      view(`<div class="empty-state"><div class="big">💳</div><b>উইথড্র লোড হয়নি</b>${esc(e.message)}</div>`, 'pay'); return;
    }
    const methods = data.methods || [];
    if (!methods.length) { view(`<div class="empty-state"><div class="big">💳</div><b>কোনো পেমেন্ট মেথড চালু নেই</b></div>`, 'pay'); return; }
    const limits = data.limits || {};
    let selected = methods[0];
    let accounts = Array.isArray(accData.accounts) ? accData.accounts : [];
    let selectedAccountId = null;
    let balance = Number(wallet.balance ?? state.user?.balance ?? 0);
    let todayCount = Number(wallet.todayWithdrawals ?? 0);
    if (state.user) state.user.balance = balance;

    const rangeFor = (m) => {
      const min = Math.max(200, Number(limits.minWithdraw ?? wallet.minWithdraw ?? 200), Number(m.minAmount || 0));
      const max = Math.min(Number(limits.maxWithdraw ?? wallet.maxWithdraw ?? m.maxAmount ?? 50000), Number(m.maxAmount || 500000));
      return { min, max };
    };
    const accountsFor = (m) => accounts.filter((a) => a.methodId === m.id);
    const currentAccount = () => accounts.find((a) => a.id === selectedAccountId) || accountsFor(selected)[0] || null;

    const html = `
      <div class="pw-page pw-withdraw">
        ${payTopbar({
          title: 'Withdrawal',
          right: `<a class="pw-tb-btn" href="#/records?type=withdrawal" aria-label="Withdrawal history">${ICO.history}</a>`,
        })}
        <div class="pw-inner pw-wd-inner">
          <div class="pw-wd-tabs" id="wdTabs"></div>

          <section class="pw-card pw-wd-card">
            <div class="pw-wd-bound" id="wdBoundTitle"></div>
            <div id="wdAccounts"></div>
            <div class="pw-wd-dots" id="wdDots"></div>
            <div class="pw-wd-addrow">
              <button type="button" class="pw-wd-add" id="wdAddBtn" aria-label="Add payout account">${ICO.plus}</button>
            </div>
          </section>

          <div class="pw-wd-info">
            <div class="pw-wd-time">Withdrawal time: <b>24 hours</b></div>
            <div class="pw-wd-daily" id="wdDaily"></div>
            <div class="pw-wd-bal">Main Wallet : <b id="wdMainWallet">${fmtMoney(balance)}</b></div>
            <div class="pw-wd-bal">Available Amount : <b id="wdAvail">${fmtMoney(balance)}</b></div>
            <button type="button" class="pw-refresh" id="wdRefreshBtn">${ICO.refresh} Refresh Balance</button>
          </div>

          <section class="pw-wd-form">
            <label class="pw-wd-label" for="wdAmount">Withdrawal Amount:</label>
            <div class="pw-wd-input-wrap">
              <span class="pw-wd-prefix">Amount</span>
              <input id="wdAmount" class="pw-wd-input" type="number" inputmode="numeric" min="0" step="1" autocomplete="off" placeholder="" />
            </div>
            <div class="pw-wd-limit" id="wdLimit"></div>
            <button type="button" class="pw-wd-submit" id="wdSubmitBtn">Submit</button>
          </section>
        </div>
      </div>`;
    view(html, 'pay');

    const tabsEl = document.querySelector('#wdTabs');
    const accountsEl = document.querySelector('#wdAccounts');
    const dotsEl = document.querySelector('#wdDots');
    const boundTitleEl = document.querySelector('#wdBoundTitle');
    const dailyEl = document.querySelector('#wdDaily');
    const amountInput = document.querySelector('#wdAmount');
    const limitEl = document.querySelector('#wdLimit');
    const submitBtn = document.querySelector('#wdSubmitBtn');

    const drawInfo = () => {
      dailyEl.textContent = `Daily withdrawal 999 (Times), Remaining withdrawal ${Math.max(0, 999 - todayCount)} (Times)`;
      document.querySelector('#wdMainWallet').textContent = fmtMoney(balance);
      document.querySelector('#wdAvail').textContent = fmtMoney(balance);
    };
    const drawLimit = () => {
      const { min, max } = rangeFor(selected);
      amountInput.placeholder = `Amount ${fmtNum(min)} ~ ${fmtNum(max)}`;
      amountInput.min = String(min); amountInput.max = String(max);
      limitEl.textContent = `সর্বনিম্ন ৳${fmtNum(min)} · সর্বোচ্চ ৳${fmtNum(max)}`;
    };
    const drawTabs = () => {
      tabsEl.innerHTML = methods.map((m) => `
        <button type="button" class="pw-wd-tab ${m.id === selected.id ? 'active' : ''}" data-wd-method="${m.id}" style="--pm:${m.color || '#e2136e'}">
          ${logoBlock(m, 'pw-wd-tab-logo')}
          <span>${esc(m.name)}</span>
        </button>`).join('');
      tabsEl.querySelectorAll('[data-wd-method]').forEach((b) => b.addEventListener('click', () => {
        const m = methods.find((x) => x.id === b.dataset.wdMethod);
        if (!m || m.id === selected.id) return;
        selected = m;
        selectedAccountId = null;
        drawTabs(); drawAccounts(); drawLimit();
      }));
    };
    const drawAccounts = () => {
      const list = accountsFor(selected);
      const active = currentAccount();
      if (active) selectedAccountId = active.id;
      boundTitleEl.textContent = `Bound ${String(selected.name || '').toUpperCase()} (${list.length}/2)`;
      if (!list.length) {
        accountsEl.innerHTML = `<div class="pw-wd-empty">এই মেথডের জন্য কোনো নাম্বার যোগ করা হয়নি। নিচের + বাটনে চেপে নাম্বার যোগ করুন।</div>`;
      } else {
        accountsEl.innerHTML = `<div class="pw-bank-list">${list.map((a) => `
          <button type="button" class="pw-bank-card ${a.id === selectedAccountId ? 'selected' : ''}" data-acc="${a.id}">
            <span class="pw-bank-top">${logoBlock(selected, 'pw-bank-logo')}<b>${esc(selected.name)}</b></span>
            <span class="pw-bank-num">${esc(maskAccount(a.accountNumber))}</span>
            <span class="pw-bank-date">${esc(fmtFullDate(a.addedAt))}</span>
          </button>`).join('')}</div>`;
        accountsEl.querySelectorAll('[data-acc]').forEach((b) => b.addEventListener('click', () => {
          selectedAccountId = b.dataset.acc;
          drawAccounts();
        }));
      }
      dotsEl.innerHTML = list.length > 1 ? list.map((a) => `<i class="${a.id === selectedAccountId ? 'active' : ''}"></i>`).join('') : '';
    };
    const openAddAccount = () => {
      const list = accountsFor(selected);
      if (list.length >= 2) { toast('এই মেথডে সর্বোচ্চ ২টি নাম্বার যোগ করা যাবে', 'error'); return; }
      const mobile = isMobileMethod(selected);
      const overlay = document.createElement('div');
      overlay.className = 'pw-overlay';
      overlay.innerHTML = `<div class="pw-add-sheet" role="dialog" aria-modal="true" aria-label="Add payout account">
        <div class="pw-add-head"><b>${esc(selected.name)} নাম্বার যোগ করুন</b><button type="button" class="pw-add-close" aria-label="Close">${ICO.close}</button></div>
        <label class="pw-add-label" for="pwAddInput">${mobile ? 'মোবাইল নাম্বার *' : 'একাউন্ট নাম্বার / Address *'}</label>
        <input id="pwAddInput" class="pw-add-input" type="text" inputmode="${mobile ? 'tel' : 'text'}" autocomplete="off" placeholder="${mobile ? 'যেমন 01712345678' : 'Account number / wallet address'}" />
        <div class="pw-pi-error" id="pwAddError" hidden></div>
        <button type="button" class="pw-confirm-btn" id="pwAddSave">Save</button>
        <button type="button" class="pw-ghost-btn" id="pwAddCancel">Cancel</button>
      </div>`;
      (document.querySelector('.pw-page') || document.body).appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelector('.pw-add-close').addEventListener('click', close);
      overlay.querySelector('#pwAddCancel').addEventListener('click', close);
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
      const input = overlay.querySelector('#pwAddInput');
      const errEl = overlay.querySelector('#pwAddError');
      const saveBtn = overlay.querySelector('#pwAddSave');
      input.focus();
      saveBtn.addEventListener('click', async () => {
        const raw = input.value.trim();
        errEl.hidden = true;
        const value = mobile ? normalizePhone(raw) : raw;
        if (mobile && !/^01[3-9]\d{8}$/.test(value)) { errEl.textContent = 'সঠিক মোবাইল নাম্বার দিন (যেমন 01712345678)'; errEl.hidden = false; input.focus(); return; }
        if (!mobile && value.length < 4) { errEl.textContent = 'সঠিক একাউন্ট নাম্বার দিন'; errEl.hidden = false; input.focus(); return; }
        saveBtn.disabled = true; saveBtn.innerHTML = '<span class="spinner"></span> Saving…';
        try {
          const r = (await api('/wallet/payout-accounts', { method: 'POST', body: { methodId: selected.id, accountNumber: value } })).data;
          accounts = Array.isArray(r.accounts) ? r.accounts : accounts.concat([r.account]);
          selectedAccountId = r.account?.id || null;
          close();
          drawAccounts();
          toast('পেআউট নাম্বার যোগ হয়েছে', 'success');
        } catch (err) {
          errEl.textContent = err.message || 'নাম্বার যোগ করা যায়নি';
          errEl.hidden = false;
          saveBtn.disabled = false; saveBtn.textContent = 'Save';
        }
      });
    };
    document.querySelector('#wdAddBtn').addEventListener('click', openAddAccount);

    document.querySelector('#wdRefreshBtn').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      try {
        const w = (await api('/wallet')).data;
        balance = Number(w.balance ?? 0);
        todayCount = Number(w.todayWithdrawals ?? todayCount);
        if (state.user) state.user.balance = balance;
        updateBalanceChip(balance);
        drawInfo();
        toast('ব্যালেন্স আপডেট হয়েছে', 'success');
      } catch (err) { toast(err.message || 'ব্যালেন্স আপডেট হয়নি', 'error'); }
      btn.disabled = false;
    });

    const openWithdrawSuccess = (tx, newBalance) => {
      const overlay = document.createElement('div');
      overlay.className = 'pw-overlay';
      overlay.innerHTML = `<div class="pw-add-sheet pw-success-sheet" role="dialog" aria-modal="true" aria-label="Withdrawal submitted">
        <div class="pw-success-ico">${ICO.check}</div>
        <h3>উইথড্র রিকোয়েস্ট জমা হয়েছে</h3>
        <p class="pw-success-msg">অ্যাডমিন approve করলে পেআউট সম্পন্ন হবে</p>
        <div class="pw-success-rows">
          <div><span>Amount</span><b>${fmtMoney(tx.amount)}</b></div>
          <div><span>Method</span><b>${esc(tx.method || selected.name)}</b></div>
          <div><span>Account</span><b>${esc(tx.accountNumber || '—')}</b></div>
          <div><span>Status</span><b class="pw-pending-pill">PENDING</b></div>
          <div><span>Transaction</span><b class="mono">${esc(tx.id)}</b></div>
        </div>
        <button type="button" class="pw-confirm-btn" id="pwWdSuccessRecords">Records দেখুন</button>
        <button type="button" class="pw-ghost-btn" id="pwWdSuccessClose">ঠিক আছে</button>
      </div>`;
      (document.querySelector('.pw-page') || document.body).appendChild(overlay);
      const close = () => overlay.remove();
      overlay.querySelector('#pwWdSuccessClose').addEventListener('click', close);
      overlay.querySelector('#pwWdSuccessRecords').addEventListener('click', () => { close(); navigate('#/records?type=withdrawal'); });
      overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    };

    submitBtn.addEventListener('click', async () => {
      const acc = currentAccount();
      const { min, max } = rangeFor(selected);
      const amt = Number(amountInput.value || 0);
      if (!acc) { toast('আগে পেআউট নাম্বার যোগ করুন', 'error'); openAddAccount(); return; }
      if (!Number.isFinite(amt) || amt <= 0) { toast('উইথড্র অ্যামাউন্ট দিন', 'error'); amountInput.focus(); return; }
      if (amt < min) { toast(`সর্বনিম্ন উইথড্র ৳${fmtNum(min)}`, 'error'); amountInput.focus(); return; }
      if (amt > max) { toast(`সর্বোচ্চ উইথড্র ৳${fmtNum(max)}`, 'error'); amountInput.focus(); return; }
      if (amt > balance) { toast('পর্যাপ্ত ব্যালেন্স নেই', 'error'); amountInput.focus(); return; }
      submitBtn.disabled = true; submitBtn.innerHTML = '<span class="spinner"></span> পাঠানো হচ্ছে…';
      try {
        const r = (await api('/payments/withdraw', {
          method: 'POST',
          body: { methodId: selected.id, amount: amt, accountNumber: acc.accountNumber },
        })).data;
        balance = Number(r.balance ?? balance);
        todayCount += 1;
        if (state.user) state.user.balance = balance;
        updateBalanceChip(balance);
        amountInput.value = '';
        drawInfo();
        toast('উইথড্র রিকোয়েস্ট তৈরি হয়েছে', 'success');
        openWithdrawSuccess(r.transaction, balance);
      } catch (err) {
        toast(err.message || 'উইথড্র রিকোয়েস্ট পাঠানো যায়নি', 'error');
      }
      submitBtn.disabled = false; submitBtn.textContent = 'Submit';
    });

    drawTabs(); drawAccounts(); drawInfo(); drawLimit();
    return;
  }

  /* ================================ RECORDS ================================ */
  const qType = ctx.query?.type;
  const f = { type: qType === 'deposit' || qType === 'withdrawal' ? qType : 'all', status: 'all' };
  view(`<div class="loading-screen"><span class="spinner"></span><span>রেকর্ড লোড হচ্ছে…</span></div>`);
  const draw = async () => {
    let d;
    try { d = (await api(`/payments/records?type=${f.type}&status=${f.status}`)).data; }
    catch (e) { view(`<div class="empty-state"><div class="big">🧾</div><b>রেকর্ড লোড হয়নি</b>${esc(e.message)}</div>`); return; }
    const html = `
      ${payTabs('records')}
      <div class="pay-head">
        <div><h1>🧾 পেমেন্ট রেকর্ড <span class="muted" style="font-size:15px;font-weight:500">Deposit / Withdrawal Records</span></h1><p class="muted small">সব ডিপোজিট ও উইথড্র রিকোয়েস্ট, স্ট্যাটাস ও বোনাস/ফি সহ।</p></div>
        <div class="pay-balance">ব্যালেন্স <b>${fmtMoney(d.balance)}</b></div>
      </div>
      <div class="row wrap mb-2">
        <span class="badge badge-green">Deposits ${fmtMoney(d.summary.deposits)}</span>
        <span class="badge badge-red">Withdrawals ${fmtMoney(d.summary.withdrawals)}</span>
        <span class="badge badge-amber">Pending ${d.summary.pending}</span>
        <span class="badge">Rejected ${d.summary.rejected}</span>
        <a class="btn btn-sm btn-primary" href="#/deposit" style="margin-left:auto">⬇️ Deposit</a>
        <a class="btn btn-sm btn-violet" href="#/withdraw">⬆️ Withdraw</a>
      </div>
      <div class="filter-row">
        <div class="seg" id="recTypeSeg">${[['all', 'সব'], ['deposit', 'Deposit'], ['withdrawal', 'Withdraw']].map(([v, l]) => `<button data-rec-type="${v}" class="${f.type === v ? 'active' : ''}">${l}</button>`).join('')}</div>
        <div class="seg" id="recStatusSeg">${[['all', 'সব স্ট্যাটাস'], ['pending', 'Pending'], ['approved', 'Approved'], ['rejected', 'Rejected']].map(([v, l]) => `<button data-rec-status="${v}" class="${f.status === v ? 'active' : ''}">${l}</button>`).join('')}</div>
      </div>
      <div class="pay-records">${d.records.length ? d.records.map((t) => recordCard(t, esc, fmtMoney, fmtDate)).join('') : '<div class="empty-state"><div class="big">🧾</div><b>কোনো রেকর্ড নেই</b>এই ফিল্টারে কোনো ডিপোজিট/উইথড্র পাওয়া যায়নি।</div>'}</div>`;
    view(html);
    document.querySelectorAll('[data-rec-type]').forEach((b) => b.addEventListener('click', () => { f.type = b.dataset.recType; draw(); }));
    document.querySelectorAll('[data-rec-status]').forEach((b) => b.addEventListener('click', () => { f.status = b.dataset.recStatus; draw(); }));
  };
  await draw();
}
