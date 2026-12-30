/* BigWin1CR — Baji9-style player payment pages (Deposit / Withdraw / Records).
   Loaded by app.js and rendered through the shared player shell. All flows are demo-labelled. */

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
  const activeNav = ['deposit', 'withdraw', 'records'].includes(name) ? 'deposit' : 'wallet';
  const view = (html) => { document.querySelector('#app').innerHTML = shell(activeNav, html); };

  if (name === 'deposit') {
    view(`<div class="loading-screen"><span class="spinner"></span><span>ডিপোজিট লোড হচ্ছে…</span></div>`);
    let data;
    try { data = (await api('/payment-methods')).data; } catch (e) { view(`<div class="empty-state"><div class="big">💳</div><b>পেমেন্ট মেথড লোড হয়নি</b>${esc(e.message)}</div>`); return; }
    const methods = data.methods || [];
    if (!methods.length) { view(`<div class="empty-state"><div class="big">💳</div><b>কোনো পেমেন্ট মেথড চালু নেই</b>এডমিন Payment Methods থেকে মেথড চালু করুন।</div>`); return; }
    let selected = methods[0];
    const bal = state.user?.balance ?? 0;
    const html = `
      ${payTabs('deposit')}
      <div class="pay-head">
        <div><h1>⬇️ ডিপোজিট <span class="muted" style="font-size:15px;font-weight:500">Deposit</span></h1><p class="muted small">মেথড বেছে নিন, অ্যামাউন্ট দিন — ডিপোজিট অ্যাডমিন ভেরিফিকেশনের জন্য pending থাকবে।</p></div>
        <div class="pay-balance">ব্যালেন্স <b>${fmtMoney(bal)}</b></div>
      </div>
      <div class="alert alert-demo mb-2"><span>🧪</span><div><strong>DEMO PAYMENT:</strong> সব মেথড, নাম্বার ও বোনাস সিমুলেটেড — কোনো আসল টাকা লেনদেন হয় না। Approve হলে ডেমো ব্যালেন্সে টাকা যোগ হয়।</div></div>
      <div class="card mb-2">
        <div class="card-title">১. পেমেন্ট মেথড <span class="sub">Method</span></div>
        <div id="methodCards">${methodCards(methods, selected.id)}</div>
        <div id="methodDetails" class="pay-method-details"></div>
      </div>
      <div class="card">
        <div class="card-title">২. ডিপোজিট অ্যামাউন্ট <span class="sub">Amount</span></div>
        <form id="payDepositForm" class="col">
          <div class="field"><label>পরিমাণ / Amount (৳)</label>
            <div class="input-group"><span class="prefix">৳</span><input class="input" name="amount" type="number" step="50" placeholder="যেমন 1000" required /></div>
            <div class="quick-amounts" id="depPresets">${[500, 1000, 2000, 5000, 10000].map((a) => `<button type="button" class="chip" data-amount="${a}">৳${fmtNum(a)}</button>`).join('')}</div>
          </div>
          <div class="field"><label>প্রেরকের নাম্বার / Sender number (ঐচ্ছিক)</label><input class="input" name="senderNumber" placeholder="যে নাম্বার থেকে পাঠিয়েছেন (ডেমো)" /></div>
          <div class="pay-summary" id="depSummary"></div>
          <button class="btn btn-primary btn-lg btn-block" type="submit">⬇️ ডিপোজিট রিকোয়েস্ট পাঠান</button>
        </form>
      </div>`;
    view(html);
    const detailsEl = document.querySelector('#methodDetails');
    const amountInput = document.querySelector('#payDepositForm [name=amount]');
    const summaryEl = document.querySelector('#depSummary');
    const drawDetails = () => {
      detailsEl.innerHTML = `<div class="pmd-row"><div><div class="muted small">${esc(selected.name)} ${esc(selected.accountType || '')} নাম্বারে পাঠান</div><div class="pmd-account mono" id="payAccount">${esc(selected.accountNumber || '—')}</div></div>${selected.accountNumber ? copyBtn(selected.accountNumber) : ''}</div>
        <div class="row wrap gap-sm"><span class="badge badge-gold">Min ৳${fmtNum(selected.minAmount)}</span><span class="badge badge-gold">Max ৳${fmtNum(selected.maxAmount)}</span><span class="badge badge-green">Bonus ${selected.bonusPercent || 0}%</span><span class="badge">Fee ${selected.feePercent || 0}%</span><span class="badge badge-demo">DEMO</span></div>
        ${selected.instructions ? `<div class="muted small" style="margin-top:8px">${esc(selected.instructions)}</div>` : ''}`;
      bindCopy(detailsEl, toast);
      drawSummary();
    };
    const drawSummary = () => {
      const amt = Number(amountInput.value || 0);
      if (!amt) { summaryEl.innerHTML = ''; return; }
      const bonus = Math.round(amt * (selected.bonusPercent || 0)) / 100;
      const fee = Math.round(amt * (selected.feePercent || 0)) / 100;
      const net = Math.round((amt + bonus - fee) * 100) / 100;
      summaryEl.innerHTML = `<div class="ps-row"><span>Deposit amount</span><b>${fmtMoney(amt)}</b></div>
        <div class="ps-row green"><span>Bonus (${selected.bonusPercent || 0}%)</span><b>+${fmtMoney(bonus)}</b></div>
        ${fee ? `<div class="ps-row"><span>Fee (${selected.feePercent || 0}%)</span><b>−${fmtMoney(fee)}</b></div>` : ''}
        <div class="ps-row ps-total"><span>Net credit after approval</span><b>${fmtMoney(net)}</b></div>`;
    };
    drawDetails();
    document.querySelectorAll('[data-method]').forEach((b) => b.addEventListener('click', () => {
      selected = methods.find((m) => m.id === b.dataset.method);
      document.querySelectorAll('[data-method]').forEach((x) => x.classList.toggle('active', x === b));
      amountInput.min = selected.minAmount; amountInput.max = selected.maxAmount;
      drawDetails();
    }));
    amountInput.min = selected.minAmount; amountInput.max = selected.maxAmount;
    document.querySelectorAll('#depPresets [data-amount]').forEach((b) => b.addEventListener('click', () => { amountInput.value = b.dataset.amount; drawSummary(); }));
    amountInput.addEventListener('input', drawSummary);
    document.querySelector('#payDepositForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> পাঠানো হচ্ছে…';
      const fd = new FormData(e.target);
      try {
        const r = (await api('/payments/deposit', { method: 'POST', body: { methodId: selected.id, amount: Number(fd.get('amount')), senderNumber: fd.get('senderNumber') } })).data;
        toast(`ডিপোজিট রিকোয়েস্ট তৈরি হয়েছে (${r.transaction.id}) — অ্যাডমিন অনুমোদনের অপেক্ষায়`, 'success');
        modal({
          title: '✅ ডিপোজিট রিকোয়েস্ট জমা হয়েছে',
          html: `<div class="pay-summary"><div class="ps-row"><span>Status</span><b><span class="badge badge-amber">PENDING</span></b></div><div class="ps-row"><span>Amount</span><b>${fmtMoney(r.transaction.amount)}</b></div><div class="ps-row green"><span>Bonus (${r.transaction.bonusPercent}%)</span><b>+${fmtMoney(r.transaction.bonusAmount || 0)}</b></div><div class="ps-row ps-total"><span>Net credit after approval</span><b>${fmtMoney(r.transaction.netAmount || r.transaction.amount)}</b></div></div>
            <p class="muted small mt-2" style="margin-bottom:0">অ্যাডমিন approve করলে ব্যালেন্সে টাকা যোগ হবে। রেফারেন্স: <span class="mono">${esc(r.transaction.id)}</span></p>`,
          actions: [{ label: 'Records দেখুন', cls: 'btn-ghost', onClick: () => navigate('#/records') }, { label: 'ঠিক আছে', cls: 'btn-primary' }],
        });
        navigate('#/records');
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '⬇️ ডিপোজিট রিকোয়েস্ট পাঠান'; }
    });
    return;
  }

  if (name === 'withdraw') {
    view(`<div class="loading-screen"><span class="spinner"></span><span>উইথড্র লোড হচ্ছে…</span></div>`);
    let data;
    try { data = (await api('/payment-methods')).data; } catch (e) { view(`<div class="empty-state"><div class="big">💳</div><b>পেমেন্ট মেথড লোড হয়নি</b>${esc(e.message)}</div>`); return; }
    const methods = data.methods || [];
    if (!methods.length) { view(`<div class="empty-state"><div class="big">💳</div><b>কোনো পেমেন্ট মেথড চালু নেই</b></div>`); return; }
    let selected = methods[0];
    const bal = state.user?.balance ?? 0;
    const html = `
      ${payTabs('withdraw')}
      <div class="pay-head">
        <div><h1>⬆️ উইথড্র <span class="muted" style="font-size:15px;font-weight:500">Withdraw</span></h1><p class="muted small">মেথড ও একাউন্ট নাম্বার দিন — রিকোয়েস্ট pending থাকবে, অ্যাডমিন approve করলে পেআউট হবে।</p></div>
        <div class="pay-balance">উপলব্ধ <b>${fmtMoney(bal)}</b></div>
      </div>
      <div class="alert alert-demo mb-2"><span>🧪</span><div><strong>DEMO WITHDRAWAL:</strong> কোনো আসল পেআউট হয় না। রিকোয়েস্ট করলে অ্যামাউন্ট হোল্ড হয়; reject হলে ব্যালেন্সে ফেরত যায়।</div></div>
      <div class="card mb-2">
        <div class="card-title">১. পেমেন্ট মেথড <span class="sub">Method</span></div>
        <div id="wMethodCards">${methodCards(methods, selected.id)}</div>
        <div id="wMethodDetails" class="pay-method-details"></div>
      </div>
      <div class="card">
        <div class="card-title">২. উইথড্র তথ্য <span class="sub">Withdraw details</span></div>
        <form id="payWithdrawForm" class="col">
          <div class="field"><label>একাউন্ট নাম্বার / Account number</label><input class="input" name="accountNumber" placeholder="যেমন 01712-345678 বা USDT address" required /></div>
          <div class="field"><label>পরিমাণ / Amount (৳)</label>
            <div class="input-group"><span class="prefix">৳</span><input class="input" name="amount" type="number" step="50" placeholder="যেমন 1000" required /></div>
            <div class="quick-amounts" id="wPresets">${[500, 1000, 2000, 5000].map((a) => `<button type="button" class="chip" data-amount="${a}">৳${fmtNum(a)}</button>`).join('')}</div>
          </div>
          <div class="pay-summary" id="wSummary"></div>
          <button class="btn btn-violet btn-lg btn-block" type="submit">⬆️ উইথড্র রিকোয়েস্ট পাঠান</button>
        </form>
      </div>`;
    view(html);
    const detailsEl = document.querySelector('#wMethodDetails');
    const amountInput = document.querySelector('#payWithdrawForm [name=amount]');
    const summaryEl = document.querySelector('#wSummary');
    const drawSummary = () => {
      const amt = Number(amountInput.value || 0);
      if (!amt) { summaryEl.innerHTML = ''; return; }
      const fee = Math.round(amt * (selected.feePercent || 0)) / 100;
      const net = Math.round((amt - fee) * 100) / 100;
      summaryEl.innerHTML = `<div class="ps-row"><span>Withdraw amount (held)</span><b>${fmtMoney(amt)}</b></div>
        <div class="ps-row"><span>Fee (${selected.feePercent || 0}%)</span><b>−${fmtMoney(fee)}</b></div>
        <div class="ps-row ps-total"><span>Net payout you receive</span><b>${fmtMoney(net)}</b></div>`;
    };
    const drawDetails = () => {
      detailsEl.innerHTML = `<div class="row wrap gap-sm"><span class="badge badge-gold">Min ৳${fmtNum(Math.max(Number(selected.minAmount || 0), 200))}</span><span class="badge badge-gold">Max ৳${fmtNum(selected.maxAmount)}</span><span class="badge badge-amber">Fee ${selected.feePercent || 0}%</span><span class="badge badge-demo">DEMO</span></div>`;
      amountInput.min = Math.max(Number(selected.minAmount || 0), 200); amountInput.max = selected.maxAmount;
      drawSummary();
    };
    drawDetails();
    document.querySelectorAll('#wMethodCards [data-method]').forEach((b) => b.addEventListener('click', () => {
      selected = methods.find((m) => m.id === b.dataset.method);
      document.querySelectorAll('#wMethodCards [data-method]').forEach((x) => x.classList.toggle('active', x === b));
      drawDetails();
    }));
    document.querySelectorAll('#wPresets [data-amount]').forEach((b) => b.addEventListener('click', () => { amountInput.value = b.dataset.amount; drawSummary(); }));
    amountInput.addEventListener('input', drawSummary);
    document.querySelector('#payWithdrawForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true; btn.innerHTML = '<span class="spinner"></span> পাঠানো হচ্ছে…';
      const fd = new FormData(e.target);
      try {
        const r = (await api('/payments/withdraw', { method: 'POST', body: { methodId: selected.id, amount: Number(fd.get('amount')), accountNumber: fd.get('accountNumber') } })).data;
        updateBalanceChip(r.balance);
        toast(`উইথড্র রিকোয়েস্ট তৈরি হয়েছে (${r.transaction.id})`, 'success');
        navigate('#/records');
      } catch (err) { toast(err.message, 'error'); btn.disabled = false; btn.textContent = '⬆️ উইথড্র রিকোয়েস্ট পাঠান'; }
    });
    return;
  }

  // records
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
