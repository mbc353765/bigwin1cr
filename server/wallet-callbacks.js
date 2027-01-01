/**
 * Agsoft Games single-wallet callbacks (merchant-side).
 *
 * In single-wallet mode Agsoft calls these merchant endpoints server-to-server (POST JSON):
 *   {MERCHANT-URL}/wallet/balance   query player wallet balance
 *   {MERCHANT-URL}/player/info      query player information
 *   {MERCHANT-URL}/wallet/bet       bet notification (debit)
 *   {MERCHANT-URL}/wallet/win       settlement / payout notification (credit; type win | bet_win)
 *   {MERCHANT-URL}/wallet/cancel    order cancellation (refund)
 *
 * They are also mirrored under /api/agsoft/wallet/... (and /api/agsoft/player/info).
 * No session auth: callers are Agsoft servers. An optional shared secret can be enforced with
 * env AGSOFT_CALLBACK_SECRET (header X-CALLBACK-SECRET or ?secret=).
 *
 * Response shape follows the Agsoft V5 common envelope:
 *   { code: 'C10000', msg: 'Request succeeded', success: true, data: { merchantBetId, balance } }
 * balance is always a fixed-point string like "108.50". Money is computed in integer minor
 * units (paisa) and written back to the store as a rounded 2-decimal number, so repeated
 * debits/credits never accumulate floating point drift.
 */
import crypto from 'node:crypto';
import { env } from './env.js';
import * as store from './store.js';

export const CALLBACK_PATHS = [
  { key: 'balance', method: 'POST', path: '/wallet/balance', desc: 'Query player wallet balance' },
  { key: 'playerInfo', method: 'POST', path: '/player/info', desc: 'Query player information' },
  { key: 'bet', method: 'POST', path: '/wallet/bet', desc: 'Bet notification (debit)' },
  { key: 'win', method: 'POST', path: '/wallet/win', desc: 'Settlement / payout notification (credit)' },
  { key: 'cancel', method: 'POST', path: '/wallet/cancel', desc: 'Order cancellation (refund)' },
];

const PLAYER_KEYS = ['playerId', 'player_id', 'playerID', 'playerNo', 'playerCode', 'uid', 'userId', 'userName', 'username'];
const TRACE_KEYS = ['reqTraceId', 'reqTraceID', 'traceId', 'trace_id'];
const TXN_KEYS = ['transactionId', 'transaction_id', 'txnId', 'txn_id', 'transactionNo', 'orderNo', 'orderId', 'merchantTransactionId', 'serialNo', 'id'];
const BET_ID_KEYS = ['betId', 'bet_id', 'betOrderId', 'merchantBetId', 'betNo'];
const ROUND_ID_KEYS = ['roundId', 'round_id', 'gameRoundId', 'roundNo', 'issueNo'];
const ORIG_TXN_KEYS = ['originalTransactionId', 'origTransactionId', 'refTransactionId', 'betTransactionId', 'relatedTransactionId', 'parentTransactionId'];
const GAME_CODE_KEYS = ['gameCode', 'game_code', 'gameId', 'gameNo'];
const CURRENCY_KEYS = ['currencyCode', 'currency_code', 'currency'];
const BET_AMOUNT_KEYS = ['betAmount', 'bet_amount', 'amount', 'betMoney', 'stake', 'betCoin'];
const WIN_AMOUNT_KEYS = ['winAmount', 'win_amount', 'payout', 'payoutAmount', 'winMoney', 'profit'];
const CANCEL_AMOUNT_KEYS = ['cancelAmount', 'cancel_amount', 'refundAmount', 'refund_amount', 'amount', 'betAmount'];
const TYPE_KEYS = ['type', 'notifyType', 'settleType', 'recordType'];
const BET_TIME_KEYS = ['betTime', 'bet_time', 'createdTime', 'createTime'];
const SETTLED_TIME_KEYS = ['settledTime', 'settled_time', 'winTime', 'settleTime'];

const nowIso = () => new Date().toISOString();
const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/* ------------------------------ money helpers (integer minor units) ------------------------------ */

/** Parse a decimal amount (string/number) into integer minor units (1/100). Returns null if invalid. */
export function toMinor(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  let s;
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) return null;
    s = raw.toFixed(6);
  } else {
    s = String(raw).trim().replace(/,/g, '').replace(/\s+/g, '');
  }
  const m = /^([+-]?)(\d+)(?:\.(\d+))?$/.exec(s);
  if (!m) return null;
  const sign = m[1] === '-' ? -1 : 1;
  const intPart = Number(m[2]);
  if (!Number.isSafeInteger(intPart) || intPart > 1e12) return null;
  const frac = m[3] || '';
  const frac2 = (frac + '00').slice(0, 2);
  let minor = intPart * 100 + Number(frac2);
  if (frac.length > 2 && Number(frac[2]) >= 5) minor += 1;
  return sign * minor;
}

/** Format integer minor units as a fixed-point string like "108.50". */
export function fromMinor(minor) {
  const n = Number.isFinite(Number(minor)) ? Math.trunc(Number(minor)) : 0;
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  return sign + Math.floor(abs / 100) + '.' + String(abs % 100).padStart(2, '0');
}

function playerBalanceMinor(player) {
  const v = player && player.balance !== undefined && player.balance !== null ? player.balance : 0;
  const minor = toMinor(v);
  return minor === null ? 0 : minor;
}

function setPlayerBalanceMinor(player, minor) {
  // Existing app code expects a 2-decimal number; derive it from the exact minor value once.
  player.balance = Number(fromMinor(minor));
  return player.balance;
}

/* ------------------------------ payload helpers ------------------------------ */

function readJsonBody(req) {
  let b = req.body;
  if (typeof b === 'string') {
    try { b = JSON.parse(b); } catch { b = null; }
  }
  return b && typeof b === 'object' && !Array.isArray(b) ? b : {};
}

function pick(body, keys) {
  for (const k of keys) {
    if (!Object.prototype.hasOwnProperty.call(body, k)) continue;
    const v = body[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function str(v) {
  if (v === undefined || v === null || typeof v === 'object') return '';
  return String(v).trim();
}

function isoTime(v, fallback) {
  if (v === undefined || v === null || v === '') return fallback;
  const d = new Date(typeof v === 'number' ? v : String(v));
  return Number.isFinite(d.getTime()) ? d.toISOString() : fallback;
}

function findPlayer(rawId) {
  const id = str(rawId);
  if (!id) return null;
  const players = store.getState().players || [];
  return players.find((p) => p.id === id)
    || players.find((p) => p.username === id)
    || players.find((p) => p.externalId !== undefined && p.externalId !== null && String(p.externalId) === id)
    || players.find((p) => p.username && p.username.toLowerCase() === id.toLowerCase())
    || null;
}

function findGame(s, gameCode) {
  const code = str(gameCode);
  if (!code) return null;
  return s.games.find((g) => String(g.code || '').toLowerCase() === code.toLowerCase()) || null;
}

function okPayload(data) {
  return { code: 'C10000', msg: 'Request succeeded', success: true, data };
}

function errPayload(code, msg, data = null) {
  return { code, msg, success: false, data };
}

/* ------------------------------ persistence helpers ------------------------------ */

function recordCallback(s, entry) {
  const row = { id: store.nextId('CB'), at: nowIso(), ...entry };
  s.agsoftCallbacks.unshift(row);
  if (s.agsoftCallbacks.length > 500) s.agsoftCallbacks.length = 500;
  return row;
}

function logIncoming(kind, body, extra = '') {
  const keys = Object.keys(body || {});
  console.log(`[agsoft-callback] ${kind} keys=[${keys.join(',')}]${extra ? ' ' + extra : ''}`);
  return keys;
}

function saveWithAudit(action, detail) {
  store.addAudit('agsoft', action, detail);
  store.save();
}

function checkSecret(req, res, kind) {
  const configured = env('AGSOFT_CALLBACK_SECRET', '');
  if (!configured) return true;
  const provided = str(req.get('x-callback-secret') || req.query?.secret || '');
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(String(configured), 'utf8');
  const ok = a.length === b.length && crypto.timingSafeEqual(a, b);
  if (ok) return true;
  const s = store.getState();
  recordCallback(s, {
    kind, path: req.path, keys: Object.keys(readJsonBody(req)), playerId: '', playerFound: false,
    amount: null, transactionId: '', status: 'unauthorized', code: 'C10003', msg: 'Invalid callback secret',
  });
  saveWithAudit(`agsoft_callback_${kind}`, `rejected ${req.path}: invalid callback secret`);
  res.status(401).json({ code: 'C10003', msg: 'Invalid callback secret', success: false, data: null });
  return false;
}

function findProcessed(s, key, kind) {
  if (!key) return null;
  const direct = s.agsoftTxn[key];
  if (direct && direct.kind === kind) return direct;
  const prefixed = s.agsoftTxn[kind + ':' + key];
  if (prefixed && prefixed.kind === kind) return prefixed;
  return null;
}

function storeProcessed(s, key, kind, entry) {
  if (!s.agsoftTxn[key]) s.agsoftTxn[key] = entry;
  else s.agsoftTxn[kind + ':' + key] = entry;
  return entry;
}

function findBetEntry(s, { betId = '', roundId = '', originalTxnId = '', txnId = '' } = {}) {
  const bets = Object.values(s.agsoftTxn || {}).filter((e) => e && e.kind === 'bet');
  return bets.find((e) => betId && e.betId && String(e.betId) === betId)
    || bets.find((e) => originalTxnId && e.transactionId && String(e.transactionId) === originalTxnId)
    || bets.find((e) => txnId && e.transactionId && String(e.transactionId) === txnId)
    || bets.find((e) => betId && e.transactionId && String(e.transactionId) === betId)
    || bets.find((e) => roundId && e.roundId && String(e.roundId) === roundId)
    || null;
}

/* ------------------------------ callback handlers ------------------------------ */

function handleBalance(req, res) {
  const kind = 'balance';
  if (!checkSecret(req, res, kind)) return;
  const s = store.getState();
  const body = readJsonBody(req);
  const rawPlayerId = str(pick(body, PLAYER_KEYS));
  const keys = logIncoming(kind, body, `playerId=${rawPlayerId || '-'}`);
  const currency = str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT';

  if (!rawPlayerId) {
    const payload = errPayload('C10002', 'playerId is required');
    recordCallback(s, { kind, path: req.path, keys, playerId: '', playerFound: false, amount: null, transactionId: '', status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_balance', 'rejected: playerId missing');
    return res.status(200).json(payload);
  }

  const player = findPlayer(rawPlayerId);
  if (!player) {
    const payload = okPayload({ playerId: rawPlayerId, balance: '0.00', currencyCode: currency });
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: false, amount: null, transactionId: '', status: 'unknown_player', code: payload.code, msg: 'unknown player — returned 0.00', balance: '0.00' });
    saveWithAudit('agsoft_callback_balance', `unknown player ${rawPlayerId} -> balance 0.00`);
    return res.status(200).json(payload);
  }

  const balance = fromMinor(playerBalanceMinor(player));
  const payload = okPayload({ playerId: player.id, balance, currencyCode: currency });
  recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: '', status: 'ok', code: payload.code, msg: 'ok', balance });
  saveWithAudit('agsoft_callback_balance', `${player.id} balance=${balance}`);
  return res.status(200).json(payload);
}

function handlePlayerInfo(req, res) {
  const kind = 'player/info';
  if (!checkSecret(req, res, kind)) return;
  const s = store.getState();
  const body = readJsonBody(req);
  const rawPlayerId = str(pick(body, PLAYER_KEYS));
  const keys = logIncoming(kind, body, `playerId=${rawPlayerId || '-'}`);
  const currency = str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT';

  if (!rawPlayerId) {
    const payload = errPayload('C10002', 'playerId is required');
    recordCallback(s, { kind, path: req.path, keys, playerId: '', playerFound: false, amount: null, transactionId: '', status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_player_info', 'rejected: playerId missing');
    return res.status(200).json(payload);
  }

  const player = findPlayer(rawPlayerId);
  if (!player) {
    const payload = okPayload({ playerId: rawPlayerId, balance: '0.00', currencyCode: currency, exists: false });
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: false, amount: null, transactionId: '', status: 'unknown_player', code: payload.code, msg: 'unknown player', balance: '0.00' });
    saveWithAudit('agsoft_callback_player_info', `unknown player ${rawPlayerId}`);
    return res.status(200).json(payload);
  }

  const balance = fromMinor(playerBalanceMinor(player));
  const payload = okPayload({
    playerId: player.id, username: player.username || '', nickName: player.name || player.username || player.id,
    playerName: player.name || '', name: player.name || '', balance, currencyCode: currency,
    status: player.status || 'active', exists: true,
  });
  recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: '', status: 'ok', code: payload.code, msg: 'ok', balance });
  saveWithAudit('agsoft_callback_player_info', `${player.id} (${player.username || ''})`);
  return res.status(200).json(payload);
}

function handleBet(req, res) {
  const kind = 'bet';
  if (!checkSecret(req, res, kind)) return;
  const s = store.getState();
  const body = readJsonBody(req);
  const rawPlayerId = str(pick(body, PLAYER_KEYS));
  const rawTxnId = str(pick(body, TXN_KEYS));
  const betId = str(pick(body, BET_ID_KEYS));
  const roundId = str(pick(body, ROUND_ID_KEYS));
  const gameCode = str(pick(body, GAME_CODE_KEYS));
  const type = str(pick(body, TYPE_KEYS)) || 'bet';
  const traceId = str(pick(body, TRACE_KEYS));
  const keys = logIncoming(kind, body, `playerId=${rawPlayerId || '-'} txn=${rawTxnId || '-'} betId=${betId || '-'} roundId=${roundId || '-'}`);

  if (!rawPlayerId) {
    const payload = errPayload('C10002', 'playerId is required');
    recordCallback(s, { kind, path: req.path, keys, playerId: '', playerFound: false, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_bet', 'rejected: playerId missing');
    return res.status(200).json(payload);
  }

  const player = findPlayer(rawPlayerId);
  const rawBetAmount = pick(body, BET_AMOUNT_KEYS);
  const betMinor = toMinor(rawBetAmount);
  const amountStr = betMinor === null ? '' : fromMinor(betMinor);

  if (!player) {
    const payload = errPayload('G20001', `Player not found: ${rawPlayerId}`);
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: false, amount: amountStr || null, transactionId: rawTxnId, betId, roundId, type, status: 'unknown_player', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_bet', `unknown player ${rawPlayerId} txn=${rawTxnId || '-'}`);
    return res.status(200).json(payload);
  }

  if (betMinor === null || betMinor < 0) {
    const payload = errPayload('C10002', 'betAmount is invalid');
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_bet', `${player.id} invalid betAmount txn=${rawTxnId || '-'}`);
    return res.status(200).json(payload);
  }

  const key = rawTxnId || `auto-bet-${betId || roundId || traceId || Date.now()}`;
  const existing = findProcessed(s, key, 'bet');
  if (existing) {
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: amountStr, transactionId: rawTxnId || key, betId, roundId, type, status: 'duplicate', code: 'C10000', msg: 'duplicate transaction — previous result returned', balance: fromMinor(playerBalanceMinor(player)) });
    saveWithAudit('agsoft_callback_bet', `duplicate ${rawTxnId || key} (${player.id}) — no change`);
    return res.status(200).json(existing.result);
  }

  const balBefore = playerBalanceMinor(player);
  if (balBefore < betMinor) {
    const payload = errPayload('G30003', 'Player balance insufficient');
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: amountStr, transactionId: rawTxnId || key, betId, roundId, type, status: 'insufficient_balance', code: payload.code, msg: payload.msg, balance: fromMinor(balBefore) });
    saveWithAudit('agsoft_callback_bet', `${player.id} insufficient balance for ${amountStr} (has ${fromMinor(balBefore)}) txn=${rawTxnId || key}`);
    return res.status(200).json(payload);
  }

  const newBal = balBefore - betMinor;
  setPlayerBalanceMinor(player, newBal);
  const at = nowIso();
  const betTime = isoTime(pick(body, BET_TIME_KEYS), at);
  const g = findGame(s, gameCode);
  const gameName = g?.name || gameCode || 'Agsoft game';
  const betRow = {
    id: store.nextId('BT'),
    roundId: roundId || ('AGR-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
    playerId: player.id,
    gameId: g?.id || ('ag-' + String(gameCode || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')),
    gameName,
    provider: g?.provider || 'Agsoft',
    category: g?.category || 'slots',
    betAmount: Number(fromMinor(betMinor)),
    winAmount: 0,
    multiplier: 0,
    createdAt: betTime,
    demo: false,
    source: 'agsoft',
    agsoftBetId: betId || null,
    agsoftRoundId: roundId || null,
    agsoftTransactionId: rawTxnId || null,
  };
  s.bets.unshift(betRow);

  const txn = {
    id: store.nextId('TX'),
    playerId: player.id,
    type: 'bet',
    amount: Number(fromMinor(betMinor)),
    status: 'completed',
    method: gameName,
    ref: roundId || betId || rawTxnId || key,
    note: `Agsoft wallet/bet${betId ? ' betId=' + betId : ''}${gameCode ? ' game=' + gameCode : ''}`,
    createdAt: betTime,
    processedAt: at,
    processedBy: 'agsoft',
    demo: false,
    source: 'agsoft',
    agsoftTxnId: rawTxnId || null,
    agsoftBetId: betId || null,
    agsoftRoundId: roundId || null,
  };
  s.transactions.unshift(txn);

  const payload = okPayload({
    merchantBetId: betId || txn.id,
    balance: fromMinor(newBal),
    currencyCode: str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT',
  });
  const entry = {
    kind: 'bet',
    playerId: player.id,
    transactionId: rawTxnId || key,
    betId: betId || null,
    roundId: roundId || null,
    gameCode: gameCode || null,
    betType: type,
    amountMinor: betMinor,
    betRowId: betRow.id,
    txnId: txn.id,
    balanceMinor: newBal,
    refunded: false,
    at,
    result: payload,
  };
  storeProcessed(s, key, 'bet', entry);

  recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: amountStr, transactionId: rawTxnId || key, betId, roundId, type, status: 'ok', code: payload.code, msg: 'debited', balance: payload.data.balance });
  saveWithAudit('agsoft_callback_bet', `${player.id} -${amountStr} txn=${rawTxnId || key} balance=${payload.data.balance}`);
  return res.status(200).json(payload);
}

function handleWin(req, res) {
  const kind = 'win';
  if (!checkSecret(req, res, kind)) return;
  const s = store.getState();
  const body = readJsonBody(req);
  const rawPlayerId = str(pick(body, PLAYER_KEYS));
  const rawTxnId = str(pick(body, TXN_KEYS));
  const betId = str(pick(body, BET_ID_KEYS));
  const roundId = str(pick(body, ROUND_ID_KEYS));
  const gameCode = str(pick(body, GAME_CODE_KEYS));
  const type = str(pick(body, TYPE_KEYS)) || 'win';
  const traceId = str(pick(body, TRACE_KEYS));
  const keys = logIncoming(kind, body, `playerId=${rawPlayerId || '-'} txn=${rawTxnId || '-'} betId=${betId || '-'} roundId=${roundId || '-'} type=${type}`);

  if (!rawPlayerId) {
    const payload = errPayload('C10002', 'playerId is required');
    recordCallback(s, { kind, path: req.path, keys, playerId: '', playerFound: false, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_win', 'rejected: playerId missing');
    return res.status(200).json(payload);
  }

  const player = findPlayer(rawPlayerId);
  const rawWinAmount = pick(body, WIN_AMOUNT_KEYS);
  const winMinor = toMinor(rawWinAmount);
  const amountStr = winMinor === null ? '' : fromMinor(winMinor);

  if (!player) {
    const payload = errPayload('G20001', `Player not found: ${rawPlayerId}`);
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: false, amount: amountStr || null, transactionId: rawTxnId, betId, roundId, type, status: 'unknown_player', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_win', `unknown player ${rawPlayerId} txn=${rawTxnId || '-'}`);
    return res.status(200).json(payload);
  }

  if (winMinor === null || winMinor < 0) {
    const payload = errPayload('C10002', 'winAmount is invalid');
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_win', `${player.id} invalid winAmount txn=${rawTxnId || '-'}`);
    return res.status(200).json(payload);
  }

  const key = rawTxnId || `auto-win-${betId || roundId || traceId || Date.now()}`;
  const existing = findProcessed(s, key, 'win');
  if (existing) {
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: amountStr, transactionId: rawTxnId || key, betId, roundId, type, status: 'duplicate', code: 'C10000', msg: 'duplicate transaction — previous result returned', balance: fromMinor(playerBalanceMinor(player)) });
    saveWithAudit('agsoft_callback_win', `duplicate ${rawTxnId || key} (${player.id}) — no change`);
    return res.status(200).json(existing.result);
  }

  const at = nowIso();
  const settledAt = isoTime(pick(body, SETTLED_TIME_KEYS), at);
  const g = findGame(s, gameCode);
  const gameName = g?.name || gameCode || 'Agsoft game';

  // Each bet_win callback is one bet (unique betId/transactionId). Fish/multi-bet games
  // send many bets under the same roundId, so never match a previous bet by roundId here.
  const betEntry = findBetEntry(s, { betId, txnId: rawTxnId });
  let betRow = betEntry?.betRowId ? s.bets.find((b) => b.id === betEntry.betRowId) : null;
  if (!betRow) {
    betRow = s.bets.find((b) => b.source === 'agsoft'
      && ((betId && b.agsoftBetId === betId) || (rawTxnId && b.agsoftTransactionId === rawTxnId)));
  }

  // Single-wallet games (slots, fish, etc.) send betAmount together with the win callback
  // and never call /wallet/bet separately. Debit the bet once per round unless a separate
  // bet callback already debited it (or a previous win callback for this round did).
  const payloadBetMinor = toMinor(pick(body, BET_AMOUNT_KEYS));
  const betAmountMinor = payloadBetMinor !== null && payloadBetMinor > 0
    ? payloadBetMinor
    : (betRow ? (toMinor(betRow.betAmount ?? 0) ?? 0) : 0);
  const betAlreadyDebited = !!betEntry || !!(betRow && betRow.agsoftBetDebited);
  const debitMinor = betAlreadyDebited ? 0 : betAmountMinor;

  const balBefore = playerBalanceMinor(player);
  const newBal = balBefore - debitMinor + winMinor;
  setPlayerBalanceMinor(player, newBal);

  let betDebitTxn = null;
  if (debitMinor > 0) {
    betDebitTxn = {
      id: store.nextId('TX'),
      playerId: player.id,
      type: 'bet',
      amount: Number(fromMinor(debitMinor)),
      status: 'completed',
      method: gameName,
      ref: roundId || betId || rawTxnId || key,
      note: `Agsoft wallet/win bet debit${betId ? ' betId=' + betId : ''}${gameCode ? ' game=' + gameCode : ''}`,
      createdAt: isoTime(pick(body, BET_TIME_KEYS), at),
      processedAt: at,
      processedBy: 'agsoft',
      demo: false,
      source: 'agsoft',
      agsoftTxnId: rawTxnId || null,
      agsoftBetId: betId || null,
      agsoftRoundId: roundId || null,
    };
    s.transactions.unshift(betDebitTxn);
  }

  if (betRow) {
    const prevWinMinor = toMinor(betRow.winAmount ?? 0) ?? 0;
    const nextWinMinor = prevWinMinor + winMinor;
    betRow.winAmount = Number(fromMinor(nextWinMinor));
    const rowBetMinor = toMinor(betRow.betAmount ?? 0) ?? 0;
    betRow.multiplier = rowBetMinor > 0 ? round2(Number(fromMinor(nextWinMinor)) / Number(fromMinor(rowBetMinor))) : (betRow.multiplier || 0);
    betRow.settledAt = settledAt;
    if (debitMinor > 0) betRow.agsoftBetDebited = true;
    if (rawTxnId) betRow.lastAgsoftTransactionId = rawTxnId;
    if (type) betRow.lastWinType = type;
  } else {
    const safeBetMinor = betAmountMinor;
    betRow = {
      id: store.nextId('BT'),
      roundId: roundId || ('AGR-' + crypto.randomBytes(3).toString('hex').toUpperCase()),
      playerId: player.id,
      gameId: g?.id || ('ag-' + String(gameCode || 'unknown').toLowerCase().replace(/[^a-z0-9]+/g, '-')),
      gameName,
      provider: g?.provider || 'Agsoft',
      category: g?.category || 'slots',
      betAmount: Number(fromMinor(safeBetMinor)),
      winAmount: Number(fromMinor(winMinor)),
      multiplier: safeBetMinor > 0 ? round2(Number(fromMinor(winMinor)) / Number(fromMinor(safeBetMinor))) : 0,
      createdAt: isoTime(pick(body, BET_TIME_KEYS), at),
      settledAt,
      demo: false,
      source: 'agsoft',
      agsoftBetId: betId || null,
      agsoftRoundId: roundId || null,
      agsoftTransactionId: rawTxnId || null,
      agsoftBetDebited: debitMinor > 0 || betAlreadyDebited,
    };
    s.bets.unshift(betRow);
  }

  let winTxn = null;
  if (winMinor > 0) {
    winTxn = {
      id: store.nextId('TX'),
      playerId: player.id,
      type: 'win',
      amount: Number(fromMinor(winMinor)),
      status: 'completed',
      method: gameName,
      ref: roundId || betId || rawTxnId || key,
      note: `Agsoft wallet/win (${type})${betId ? ' betId=' + betId : ''}${gameCode ? ' game=' + gameCode : ''}`,
      createdAt: settledAt,
      processedAt: at,
      processedBy: 'agsoft',
      demo: false,
      source: 'agsoft',
      agsoftTxnId: rawTxnId || null,
      agsoftBetId: betId || null,
      agsoftRoundId: roundId || null,
    };
    s.transactions.unshift(winTxn);
  }

  const payload = okPayload({
    merchantBetId: betId || betEntry?.betId || betRow.id,
    balance: fromMinor(newBal),
    currencyCode: str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT',
  });
  const entry = {
    kind: 'win',
    playerId: player.id,
    transactionId: rawTxnId || key,
    betId: betId || betEntry?.betId || null,
    roundId: roundId || betEntry?.roundId || null,
    gameCode: gameCode || null,
    winType: type,
    amountMinor: winMinor,
    betRowId: betRow.id,
    txnId: winTxn?.id || null,
    betDebitMinor: debitMinor,
    betDebitTxnId: betDebitTxn?.id || null,
    balanceMinor: newBal,
    at,
    result: payload,
  };
  storeProcessed(s, key, 'win', entry);

  recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: amountStr, betDebit: debitMinor > 0 ? fromMinor(debitMinor) : null, transactionId: rawTxnId || key, betId, roundId, type, status: 'ok', code: payload.code, msg: debitMinor > 0 ? 'bet debited + win credited' : 'credited', balance: payload.data.balance });
  saveWithAudit('agsoft_callback_win', `${player.id} ${debitMinor > 0 ? '-' + fromMinor(debitMinor) + ' +' : '+'}${amountStr} (${type}) txn=${rawTxnId || key} balance=${payload.data.balance}`);
  return res.status(200).json(payload);
}

function handleCancel(req, res) {
  const kind = 'cancel';
  if (!checkSecret(req, res, kind)) return;
  const s = store.getState();
  const body = readJsonBody(req);
  const rawPlayerId = str(pick(body, PLAYER_KEYS));
  const rawTxnId = str(pick(body, TXN_KEYS));
  const betId = str(pick(body, BET_ID_KEYS));
  const roundId = str(pick(body, ROUND_ID_KEYS));
  const originalTxnId = str(pick(body, ORIG_TXN_KEYS));
  const traceId = str(pick(body, TRACE_KEYS));
  const type = str(pick(body, TYPE_KEYS)) || 'cancel';
  const keys = logIncoming(kind, body, `playerId=${rawPlayerId || '-'} txn=${rawTxnId || '-'} betId=${betId || '-'} roundId=${roundId || '-'} origTxn=${originalTxnId || '-'}`);

  if (!rawPlayerId) {
    const payload = errPayload('C10002', 'playerId is required');
    recordCallback(s, { kind, path: req.path, keys, playerId: '', playerFound: false, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_cancel', 'rejected: playerId missing');
    return res.status(200).json(payload);
  }

  const player = findPlayer(rawPlayerId);
  if (!player) {
    const payload = errPayload('G20001', `Player not found: ${rawPlayerId}`);
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: false, amount: null, transactionId: rawTxnId, betId, roundId, type, status: 'unknown_player', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_cancel', `unknown player ${rawPlayerId} txn=${rawTxnId || '-'}`);
    return res.status(200).json(payload);
  }

  const keyBase = rawTxnId || originalTxnId || betId || roundId || traceId || String(Date.now());
  const key = 'cancel:' + keyBase;
  const existing = findProcessed(s, key, 'cancel');
  if (existing) {
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: fromMinor(existing.amountMinor), transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'duplicate', code: 'C10000', msg: 'duplicate cancel — previous result returned', balance: fromMinor(playerBalanceMinor(player)) });
    saveWithAudit('agsoft_callback_cancel', `duplicate ${rawTxnId || keyBase} (${player.id}) — no change`);
    return res.status(200).json(existing.result);
  }

  const betEntry = findBetEntry(s, { betId, roundId, originalTxnId: originalTxnId || rawTxnId, txnId: rawTxnId });
  if (!betEntry) {
    const payload = errPayload('G10001', 'Original bet not found for cancel');
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_cancel', `${player.id} original bet not found txn=${rawTxnId || keyBase} betId=${betId || '-'} roundId=${roundId || '-'}`);
    return res.status(200).json(payload);
  }
  if (betEntry.playerId && betEntry.playerId !== player.id) {
    const payload = errPayload('G10001', 'Cancel player does not match original bet player');
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
    saveWithAudit('agsoft_callback_cancel', `${player.id} player mismatch for bet ${betEntry.transactionId}`);
    return res.status(200).json(payload);
  }

  if (betEntry.refunded) {
    const payload = okPayload({
      merchantBetId: betId || betEntry.betId || betEntry.betRowId,
      balance: fromMinor(playerBalanceMinor(player)),
      currencyCode: str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT',
    });
    storeProcessed(s, key, 'cancel', { kind: 'cancel', playerId: player.id, transactionId: rawTxnId || keyBase, originalTransactionId: betEntry.transactionId, betId: betId || betEntry.betId || null, roundId: roundId || betEntry.roundId || null, amountMinor: 0, balanceMinor: playerBalanceMinor(player), at: nowIso(), result: payload });
    recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: '0.00', transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'duplicate', code: payload.code, msg: 'bet already refunded — no change', balance: payload.data.balance });
    saveWithAudit('agsoft_callback_cancel', `${player.id} bet ${betEntry.transactionId} already refunded — no change`);
    return res.status(200).json(payload);
  }

  let refundMinor = betEntry.amountMinor;
  const rawCancelAmount = pick(body, CANCEL_AMOUNT_KEYS);
  if (rawCancelAmount !== undefined) {
    const parsed = toMinor(rawCancelAmount);
    if (parsed === null || parsed < 0) {
      const payload = errPayload('C10002', 'cancelAmount is invalid');
      recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: null, transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'error', code: payload.code, msg: payload.msg });
      saveWithAudit('agsoft_callback_cancel', `${player.id} invalid cancelAmount txn=${rawTxnId || keyBase}`);
      return res.status(200).json(payload);
    }
    refundMinor = parsed > 0 ? parsed : betEntry.amountMinor;
  }
  // Never refund more than the original debit.
  if (refundMinor > betEntry.amountMinor) refundMinor = betEntry.amountMinor;

  const balBefore = playerBalanceMinor(player);
  const newBal = balBefore + refundMinor;
  setPlayerBalanceMinor(player, newBal);
  const at = nowIso();
  const g = findGame(s, betEntry.gameCode);
  const gameName = g?.name || betEntry.gameCode || 'Agsoft game';

  betEntry.refunded = true;
  betEntry.refundedAt = at;
  betEntry.refundTransactionId = rawTxnId || keyBase;
  betEntry.refundMinor = refundMinor;
  const betRow = betEntry.betRowId ? s.bets.find((b) => b.id === betEntry.betRowId) : null;
  if (betRow) {
    betRow.cancelled = true;
    betRow.cancelledAt = at;
  }

  const refundTxn = {
    id: store.nextId('TX'),
    playerId: player.id,
    type: 'refund',
    amount: Number(fromMinor(refundMinor)),
    status: 'completed',
    method: gameName,
    ref: roundId || betId || betEntry.transactionId || keyBase,
    note: `Agsoft wallet/cancel refund of ${betEntry.transactionId || betId || roundId || 'bet'}`,
    createdAt: at,
    processedAt: at,
    processedBy: 'agsoft',
    demo: false,
    source: 'agsoft',
    agsoftTxnId: rawTxnId || null,
    agsoftBetId: betId || betEntry.betId || null,
    agsoftRoundId: roundId || betEntry.roundId || null,
  };
  s.transactions.unshift(refundTxn);

  const payload = okPayload({
    merchantBetId: betId || betEntry.betId || betEntry.betRowId || refundTxn.id,
    balance: fromMinor(newBal),
    currencyCode: str(pick(body, CURRENCY_KEYS)) || s.settings.currency || 'BDT',
  });
  storeProcessed(s, key, 'cancel', {
    kind: 'cancel',
    playerId: player.id,
    transactionId: rawTxnId || keyBase,
    originalTransactionId: betEntry.transactionId,
    betId: betId || betEntry.betId || null,
    roundId: roundId || betEntry.roundId || null,
    amountMinor: refundMinor,
    refundedBetKey: betEntry.transactionId,
    txnId: refundTxn.id,
    balanceMinor: newBal,
    at,
    result: payload,
  });

  recordCallback(s, { kind, path: req.path, keys, playerId: rawPlayerId, playerFound: true, playerRowId: player.id, amount: fromMinor(refundMinor), transactionId: rawTxnId || keyBase, betId, roundId, type, status: 'ok', code: payload.code, msg: 'refunded', balance: payload.data.balance });
  saveWithAudit('agsoft_callback_cancel', `${player.id} refund +${fromMinor(refundMinor)} of ${betEntry.transactionId} txn=${rawTxnId || keyBase} balance=${payload.data.balance}`);
  return res.status(200).json(payload);
}

/* ------------------------------ base URL + registration ------------------------------ */

/** Base URL for the callback URLs shown to the merchant/admin (PUBLIC_BASE_URL wins, else request host). */
export function publicBaseUrl(req) {
  const configured = String(env('PUBLIC_BASE_URL', '') || '').trim().replace(/\/+$/, '');
  if (configured) return configured;
  const proto = req?.protocol || 'http';
  const host = (typeof req?.get === 'function' ? req.get('host') : req?.headers?.host) || 'localhost';
  return `${proto}://${host}`;
}

export function callbackUrls(req) {
  const base = publicBaseUrl(req);
  return {
    baseUrl: base,
    paths: CALLBACK_PATHS.map((p) => p.path),
    urls: CALLBACK_PATHS.map((p) => ({ ...p, url: base + p.path })),
    mirrorBaseUrl: base + '/api/agsoft',
    secretConfigured: Boolean(env('AGSOFT_CALLBACK_SECRET', '')),
  };
}

export function registerWalletCallbacks(app) {
  app.post(['/wallet/balance', '/api/agsoft/wallet/balance'], handleBalance);
  app.post(['/player/info', '/api/agsoft/player/info', '/api/agsoft/wallet/player/info'], handlePlayerInfo);
  app.post(['/wallet/bet', '/api/agsoft/wallet/bet'], handleBet);
  app.post(['/wallet/win', '/api/agsoft/wallet/win'], handleWin);
  app.post(['/wallet/cancel', '/api/agsoft/wallet/cancel'], handleCancel);
}

export default { CALLBACK_PATHS, registerWalletCallbacks, callbackUrls, publicBaseUrl, toMinor, fromMinor };
