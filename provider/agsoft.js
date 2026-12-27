/**
 * Agsoft Games provider adapter (single place that talks to Agsoft).
 *
 * Protocol reference: AG Game Slots API V5.0.0 public docs (aggameapi.com/en/api-docs)
 *   - All platform endpoints are POST, JSON body.
 *   - Headers: X-MERCHANT-CODE, X-TIMESTAMP (ms), X-NONCE, X-SIGN,
 *              X-CONTENT-PROCESSING-TYPE (value comes from the merchant integration config).
 *   - X-SIGN = hex( HMAC-SHA256( secretKey, merchantCode + timestamp + nonce + "HmacSHA256" + rawBody ) )
 *   - The raw body string that is signed must be byte-for-byte what is sent.
 *
 * IMPORTANT: this adapter never fabricates a live response. When a call fails, it returns
 * { ok:false, live:false, error, code, msg } and the caller decides whether to fall back to
 * clearly-labelled demo data.
 */
import crypto from 'node:crypto';
import { env, envBool, envNum } from '../server/env.js';

export const NODES = {
  asia: { key: 'asia', label: 'Asia', labelBn: 'এশিয়া', envKey: 'AGSOFT_API_ASIA', defaultUrl: 'https://pre-api-area.agsoftgames.com' },
  us: { key: 'us', label: 'US', labelBn: 'যুক্তরাষ্ট্র', envKey: 'AGSOFT_API_US', defaultUrl: 'https://pre-api-us.agsoftgames.com' },
  sa: { key: 'sa', label: 'South America', labelBn: 'দক্ষিণ আমেরিকা', envKey: 'AGSOFT_API_SA', defaultUrl: 'https://pre-api.agsoftgames.com' },
};

export const ERROR_CODES = {
  C10000: 'Request succeeded',
  C10001: 'Base service exception',
  C10002: 'Request parameter error',
  C10003: 'Invalid request header',
  C10004: 'Signature verification failed',
  C10009: 'Access path does not exist',
  C20001: 'Merchant code absent',
  G10001: 'Game service exception',
  G20001: 'Player ID empty',
  G20002: 'Game code absent',
  G20003: 'Game offline',
  G30001: 'Game user session expired',
  G30002: 'Merchant balance insufficient',
  G30003: 'Player balance insufficient',
  G40001: 'Third-party service exception',
};

export const ENDPOINTS = {
  providers: '/game/v5/providers',
  categories: '/game/v5/categories',
  games: '/game/v5/games',
  launch: '/game/v5/game/url',
  forceLogout: '/game/v5/player/force/logout',
  records: '/game/v5/game/record',
  cashDeposit: '/game/v5/cash/deposit',
  cashWithdraw: '/game/v5/cash/withdraw',
  cashBalance: '/game/v5/cash/balance',
  cashTransaction: '/game/v5/cash/transaction',
};

let nodeOverride = null;
let lastProbe = null;

export function getConfig() {
  const nodeKey = nodeOverride || env('AGSOFT_NODE', 'asia');
  return {
    merchantName: env('AGSOFT_MERCHANT_NAME', 'Agsoft Merchant'),
    merchantCode: env('AGSOFT_MERCHANT_CODE'),
    username: env('AGSOFT_USERNAME'),
    password: env('AGSOFT_PASSWORD'),
    secretKey: env('AGSOFT_SECRET_KEY'),
    feeRate: envNum('AGSOFT_FEE_RATE', 6),
    walletMode: env('AGSOFT_WALLET_MODE', 'single'),
    adminUrl: env('AGSOFT_ADMIN_URL', ''),
    contentProcessingType: env('AGSOFT_CONTENT_PROCESSING_TYPE', 'HmacSHA256'),
    timeoutMs: envNum('AGSOFT_TIMEOUT_MS', 12000),
    node: nodeKey,
    nodeUrl: nodeUrl(nodeKey),
    demoMode: envBool('DEMO_MODE', true),
    credentialsPresent: Boolean(env('AGSOFT_MERCHANT_CODE') && env('AGSOFT_SECRET_KEY')),
  };
}

export function nodeUrl(key) {
  const def = NODES[key] || NODES.asia;
  return env(def.envKey, def.defaultUrl).replace(/\/+$/, '');
}

/** Settings page node selector persists through here; env remains the default. */
export function setNode(key) {
  if (!NODES[key]) throw new Error('Unknown Agsoft node: ' + key);
  nodeOverride = key;
}

export function getNodeOverride() {
  return nodeOverride;
}

/** Never expose secrets to the browser: show only a masked form. */
export function maskSecret(value) {
  if (!value) return '';
  const s = String(value);
  if (s.length <= 8) return '*'.repeat(s.length);
  return s.slice(0, 4) + '*'.repeat(Math.max(6, s.length - 8)) + s.slice(-4);
}

export function maskMerchantCode(value) {
  if (!value) return '';
  const s = String(value);
  if (s.length <= 10) return s.slice(0, 2) + '****';
  return s.slice(0, 6) + '…' + s.slice(-4);
}

/** V5 signature: HMAC-SHA256 over merchantCode + timestamp + nonce + "HmacSHA256" + rawBody. */
export function signV5({ merchantCode, secretKey, timestamp, nonce, body, signType = 'HmacSHA256' }) {
  const signingText = String(merchantCode) + String(timestamp) + String(nonce) + signType + body;
  return crypto.createHmac('sha256', String(secretKey)).update(signingText, 'utf8').digest('hex');
}

export function buildSignedHeaders({ body, timestamp = String(Date.now()), nonce = crypto.randomBytes(16).toString('hex'), cfg = getConfig() }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
    'X-MERCHANT-CODE': cfg.merchantCode,
    'X-TIMESTAMP': timestamp,
    'X-NONCE': nonce,
    'X-SIGN': signV5({ merchantCode: cfg.merchantCode, secretKey: cfg.secretKey, timestamp, nonce, body }),
    'X-CONTENT-PROCESSING-TYPE': cfg.contentProcessingType,
  };
  return headers;
}

function candidateNodes(cfg) {
  const order = [cfg.node, 'sa', 'us', 'asia'].filter((v, i, a) => v && a.indexOf(v) === i && NODES[v]);
  return envBool('AGSOFT_NODE_FALLBACK', true) ? order : [cfg.node];
}

function classifyError(err) {
  const cause = err?.cause?.code || err?.code || err?.name || 'Error';
  return { network: true, reason: String(cause), message: err?.cause?.message || err?.message || String(err) };
}

/**
 * Low-level signed POST. Tries the configured node first, then (if enabled) other nodes
 * only on transport errors (DNS / connect / timeout), never on business errors.
 * Returns a normalised result and never throws.
 */
export async function request(endpoint, payload = {}, opts = {}) {
  const cfg = getConfig();
  if (!cfg.merchantCode || !cfg.secretKey) {
    return { ok: false, live: false, transportError: true, error: 'missing_credentials', code: null, msg: 'Agsoft credentials are not configured', data: null };
  }
  const rawBody = JSON.stringify(payload ?? {});
  const errors = [];

  for (const nodeKey of candidateNodes(cfg)) {
    const url = nodeUrl(nodeKey) + endpoint;
    const headers = buildSignedHeaders({ body: rawBody, cfg });
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), opts.timeoutMs || cfg.timeoutMs);
    const started = Date.now();
    try {
      const res = await fetch(url, { method: 'POST', headers, body: rawBody, signal: controller.signal });
      clearTimeout(timer);
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch { /* non-JSON */ }
      const code = json?.code ?? null;
      const msg = json?.msg ?? (json ? '' : text.slice(0, 200));
      const ok = res.ok && code === 'C10000';
      const result = {
        ok,
        live: true,
        transportError: false,
        httpStatus: res.status,
        code,
        msg: msg || (code ? ERROR_CODES[code] || '' : ''),
        data: json?.data ?? null,
        node: nodeKey,
        nodeUrl: nodeUrl(nodeKey),
        endpoint,
        durationMs: Date.now() - started,
        error: ok ? null : code === 'C10000' ? null : `agsoft_${code || 'http_' + res.status}`,
      };
      if (ok || !res.ok || code) {
        // A business-level answer came back from this node: do not try another node.
        if (opts.rememberProbe) lastProbe = result;
        return result;
      }
    } catch (err) {
      clearTimeout(timer);
      errors.push({ node: nodeKey, url, ...classifyError(err) });
    }
  }

  return {
    ok: false,
    live: false,
    transportError: true,
    error: 'network_unreachable',
    code: null,
    msg: errors.map((e) => `${e.node}: ${e.reason}`).join('; ') || 'All Agsoft nodes unreachable',
    data: null,
    node: cfg.node,
    endpoint,
    attempts: errors,
  };
}

/* ------------------------------------------------------------------ */
/* High-level helpers used by the app. Each returns provider result.  */
/* ------------------------------------------------------------------ */

export async function probeLive() {
  const cfg = getConfig();
  const probe = await request(ENDPOINTS.providers, {}, { rememberProbe: true });
  const result = {
    checkedAt: new Date().toISOString(),
    node: probe.node || cfg.node,
    nodeUrl: probe.nodeUrl || nodeUrl(cfg.node),
    endpoint: ENDPOINTS.providers,
    reachable: !probe.transportError,
    httpStatus: probe.httpStatus ?? null,
    code: probe.code ?? null,
    msg: probe.msg || probe.error || '',
    authVerified: Boolean(probe.ok),
    mode: probe.ok ? 'live' : 'demo',
    detail: probe.ok ? 'Signed request accepted (C10000)' : probe.transportError ? 'Transport failure' : 'Signed request rejected by Agsoft',
  };
  lastProbe = result;
  return result;
}

export function getLastProbe() {
  return lastProbe;
}


/* ------------------------------------------------------------------ */
/* Defensive payload mapping (live payload shapes are not yet known)  */
/* ------------------------------------------------------------------ */

function pickValue(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null && v !== '') return v;
  }
  return undefined;
}

function firstString(obj, keys) {
  const v = pickValue(obj, keys);
  if (v === undefined || v === null || typeof v === 'object') return '';
  return String(v).trim();
}

function isImageUrl(v) {
  return typeof v === 'string' && /^(\/\/|https?:\/\/|\/)/i.test(v.trim());
}

function pickImageUrl(obj, keys) {
  if (!obj || typeof obj !== 'object') return '';
  for (const k of keys) {
    const v = obj[k];
    if (isImageUrl(v)) {
      const s = v.trim();
      return s.startsWith('//') ? 'https:' + s : s;
    }
  }
  return '';
}

function truthyFlag(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v > 0;
  const s = String(v ?? '').trim().toLowerCase();
  return !['0', 'false', 'no', 'off', 'offline', 'disabled', 'disable', 'inactive', 'down', 'closed', 'maintenance'].includes(s);
}

/** Map provider status/online flags defensively; unknown status defaults to online. */
export function mapAgsoftOnline(raw) {
  if (!raw || typeof raw !== 'object') return true;
  for (const key of ['online', 'isOnline', 'onLine', 'enabled', 'isEnabled', 'isEnable', 'enable']) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return truthyFlag(raw[key]);
  }
  for (const key of ['offline', 'isOffline', 'disabled', 'isDisabled']) {
    if (raw[key] !== undefined && raw[key] !== null && raw[key] !== '') return !truthyFlag(raw[key]);
  }
  for (const key of ['status', 'gameStatus', 'providerStatus', 'state', 'statusCode', 'statusName']) {
    if (raw[key] === undefined || raw[key] === null || raw[key] === '') continue;
    const s = String(raw[key]).trim().toLowerCase();
    if (['0', 'false', 'off', 'offline', 'disabled', 'disable', 'inactive', 'down', 'closed', 'maintenance', 'unavailable', 'unenable'].includes(s)) return false;
    if (['1', 'true', 'on', 'online', 'enabled', 'enable', 'active', 'up', 'open', 'normal', 'available'].includes(s)) return true;
    if (typeof raw[key] === 'number') return raw[key] > 0;
    return true;
  }
  return true;
}

/**
 * Accept an array or a common envelope shape and return { list, total, pageNum, pageSize }.
 * Handles data being an array, { list/records/rows/games/items/content }, or nested data.
 */
export function extractAgsoftList(data, depth = 0) {
  if (Array.isArray(data)) return { list: data, total: null, pageNum: null, pageSize: null };
  if (!data || typeof data !== 'object' || depth > 3) return { list: [], total: null, pageNum: null, pageSize: null };
  let list = null;
  for (const key of ['list', 'records', 'rows', 'games', 'gameItemList', 'categoryDataList', 'providerList', 'providers', 'items', 'content', 'result', 'results', 'data']) {
    const v = data[key];
    if (Array.isArray(v)) { list = v; break; }
  }
  if (!list) {
    for (const key of ['list', 'records', 'rows', 'games', 'gameItemList', 'categoryDataList', 'providerList', 'items', 'content', 'result', 'results', 'data', 'page']) {
      const v = data[key];
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        const nested = extractAgsoftList(v, depth + 1);
        if (nested.list.length || nested.total !== null) return nested;
      }
    }
    list = [];
  }
  const num = (v) => {
    if (v === undefined || v === null || v === '') return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    list,
    total: num(pickValue(data, ['total', 'totalCount', 'totalNum', 'totalSize', 'recordsTotal', 'count'])),
    pageNum: num(pickValue(data, ['pageNum', 'page', 'current', 'currentPage', 'pageNo'])),
    pageSize: num(pickValue(data, ['pageSize', 'size', 'limit', 'perPage'])),
  };
}

const APP_CATEGORY_IDS = ['slots', 'fish', 'live', 'table', 'crash', 'arcade'];
const CATEGORY_RULES = [
  ['fish', /fish|fishing|shoot|hunt/i],
  ['live', /live|dealer|casino/i],
  ['table', /table|poker|blackjack|baccarat|roulette|patti|rummy|board|card/i],
  ['crash', /crash|aviator|jet|rocket|limbo|dive/i],
  ['arcade', /arcade|mini|dice|mines|plinko|keno|lottery|sport|virtual|puzzle/i],
  ['slots', /slot|jackpot|reel|spin/i],
];

/** Normalize an arbitrary Agsoft category label/code to one of the app's category ids. */
export function normalizeAgsoftCategory(rawCategory, rawName = '') {
  const raw = String(rawCategory ?? '').trim().toLowerCase();
  if (APP_CATEGORY_IDS.includes(raw)) return raw;
  const combined = `${raw} ${String(rawName ?? '').trim().toLowerCase()}`;
  for (const [id, re] of CATEGORY_RULES) if (re.test(combined)) return id;
  return 'slots';
}

/** Agsoft category codes look like AG_HOT_JILI / AG_HOT_PG / HOT_EVO — derive the provider from them. */
const PROVIDER_BY_CATEGORY = {
  AG_HOT_PG: 'PGSoft', AG_HOT_PP: 'Pragmatic Play', AG_HOT_JILI: 'JILI', AG_HOT_WG: 'WG Games',
  AG_HOT_CP: 'CP Games', AG_HOT_JDB: 'JDB', AG_HOT_FC: 'FC', AG_HOT_BG: 'BG', AG_HOT_TADA: 'TADA',
  AG_HOT_HSD: 'HSD', HOT_EVO: 'Evoplay', HOT_CQ9: 'CQ9', HOT_OAKS: '3 Oaks Gaming',
};
export function providerFromCategoryCode(categoryCode) {
  const c = String(categoryCode || '').trim().toUpperCase();
  if (PROVIDER_BY_CATEGORY[c]) return PROVIDER_BY_CATEGORY[c];
  const m = c.match(/^AG_HOT_([A-Z0-9]+)$/);
  return m ? m[1] : '';
}

/** Agsoft expects currency codes like BD_BDT (country_currency). */
export function providerCurrency(code) {
  const c = String(code || '').trim().toUpperCase();
  if (!c) return 'BD_BDT';
  if (c.includes('_')) return c;
  if (c === 'BDT') return 'BD_BDT';
  return c;
}

/** Map one Agsoft game record to the app's internal game shape (no fabrication). */
export function mapAgsoftGame(raw, ctx = {}) {
  if (!raw || typeof raw !== 'object') return null;
  const code = firstString(raw, ['gameCode', 'code', 'game_code', 'gameId', 'gameNo', 'id']);
  const name = firstString(raw, ['gameName', 'name', 'game_name', 'title', 'gameTitle', 'gameTitleEn']);
  if (!code && !name) return null;

  const providerRaw = pickValue(raw, ['providerName', 'provider', 'gameProviderName', 'gameProvider', 'providerCode', 'vendor', 'platform']);
  let provider = '';
  let providerCode = firstString(raw, ['providerCode', 'providerId', 'vendorCode', 'gameProviderCode']);
  if (providerRaw && typeof providerRaw === 'object') {
    provider = firstString(providerRaw, ['providerName', 'name', 'title', 'code', 'providerCode']);
    providerCode = providerCode || firstString(providerRaw, ['providerCode', 'code', 'id']);
  } else if (providerRaw !== undefined) {
    provider = String(providerRaw).trim();
  }

  if (!provider && ctx.categoryCode) {
    provider = providerFromCategoryCode(ctx.categoryCode);
    providerCode = providerCode || provider;
  }
  const categoryRaw = pickValue(raw, ['categoryName', 'category', 'gameCategoryName', 'gameCategory', 'categoryCode', 'gameTypeName', 'gameType', 'type']);
  const categoryText = categoryRaw && typeof categoryRaw === 'object'
    ? firstString(categoryRaw, ['categoryName', 'name', 'title', 'code', 'categoryCode', 'id'])
    : String(categoryRaw ?? '').trim();

  const image = pickImageUrl(raw, [
    'imageUrl', 'iconUrl', 'coverUrl', 'gameImageUrl', 'gameIconUrl', 'gameCoverUrl',
    'image', 'cover', 'gameImage', 'gameIcon', 'icon', 'picture', 'pic', 'picUrl',
    'thumbnail', 'thumb', 'thumbUrl', 'logoUrl', 'logo',
  ]);
  const iconRaw = firstString(raw, ['icon', 'emoji', 'symbol']);
  const icon = iconRaw && !isImageUrl(iconRaw) ? [...iconRaw].slice(0, 2).join('') : '';

  const rtpRaw = pickValue(raw, ['rtp', 'rtpRate', 'payoutRate', 'returnRate', 'rtpPercent']);
  const rtpNum = Number(rtpRaw);
  const rtp = Number.isFinite(rtpNum) && rtpNum > 0 && rtpNum <= 100 ? Math.round(rtpNum * 100) / 100 : null;
  const sortRaw = pickValue(raw, ['sort', 'sortOrder', 'order', 'sortNo', 'displayOrder', 'sequence', 'weight', 'priority']);
  const sortNum = Number(sortRaw);
  const sort = Number.isFinite(sortNum) ? sortNum : null;
  const minRaw = Number(pickValue(raw, ['minBet', 'minBetAmount', 'minStake', 'minBetLimit']));
  const maxRaw = Number(pickValue(raw, ['maxBet', 'maxBetAmount', 'maxStake', 'maxBetLimit']));

  const safeCode = code || name.toUpperCase().replace(/[^A-Z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 48);
  return {
    code: safeCode,
    rawCode: code,
    name: name || code,
    nameBn: firstString(raw, ['nameBn', 'gameNameBn', 'localName', 'nameLocal']) || '',
    provider: provider || 'Agsoft',
    providerCode,
    category: normalizeAgsoftCategory(categoryText, name || code),
    categoryRaw: categoryText,
    image,
    icon,
    rtp,
    sort,
    minBet: Number.isFinite(minRaw) && minRaw > 0 ? minRaw : null,
    maxBet: Number.isFinite(maxRaw) && maxRaw > 0 ? maxRaw : null,
    online: mapAgsoftOnline(raw),
  };
}

/** Map one Agsoft provider record to the app's internal provider shape. */
export function mapAgsoftProvider(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = firstString(raw, ['providerName', 'name', 'provider', 'title', 'providerTitle', 'code', 'providerCode']);
  if (!name) return null;
  const code = firstString(raw, ['providerCode', 'code', 'providerId', 'id']) || name;
  const image = pickImageUrl(raw, ['logoUrl', 'iconUrl', 'imageUrl', 'logo', 'icon', 'image', 'cover']);
  const iconRaw = firstString(raw, ['icon', 'emoji', 'symbol']);
  const icon = iconRaw && !isImageUrl(iconRaw) ? [...iconRaw].slice(0, 2).join('') : '';
  const sortRaw = Number(pickValue(raw, ['sort', 'sortOrder', 'order', 'sortNo', 'displayOrder', 'sequence']));
  return {
    name,
    code,
    nameBn: firstString(raw, ['nameBn', 'providerNameBn', 'localName']) || '',
    image,
    icon,
    online: mapAgsoftOnline(raw),
    sort: Number.isFinite(sortRaw) ? sortRaw : null,
  };
}

/** Map one Agsoft category record to the app's internal category shape. */
export function mapAgsoftCategory(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = firstString(raw, ['categoryName', 'name', 'category', 'title', 'label', 'categoryCode', 'code', 'id']);
  if (!name) return null;
  const code = firstString(raw, ['categoryCode', 'code', 'categoryId', 'id']) || name;
  return {
    code,
    name,
    appCategory: normalizeAgsoftCategory(name),
    online: mapAgsoftOnline(raw),
  };
}

export async function listProviders() { return request(ENDPOINTS.providers, {}); }
export async function listCategories(params = {}) {
  return request(ENDPOINTS.categories, {
    reqTraceId: 'trace-' + crypto.randomUUID(),
    lang: params.lang || env('AGSOFT_LANG', 'bn'),
    currencyCode: params.currencyCode || providerCurrency(env('AGSOFT_CURRENCY', 'BD_BDT')),
  });
}
export async function listGames(params = {}) {
  const body = {
    reqTraceId: 'trace-' + crypto.randomUUID(),
    pageIndex: params.pageIndex || 1,
    lang: params.lang || env('AGSOFT_LANG', 'bn'),
    currencyCode: params.currencyCode || providerCurrency(env('AGSOFT_CURRENCY', 'BD_BDT')),
  };
  if (params.categoryCode) body.categoryCode = params.categoryCode;
  return request(ENDPOINTS.games, body);
}
export async function listRecords({ pageNum = 1, pageSize = 50, startTime, endTime, sort = 'DESC' } = {}) {
  return request(ENDPOINTS.records, { pageNum, pageSize, reqData: { startTime, endTime }, sort });
}
export async function launchGame({ gameCode, playerId, currencyCode = 'BDT', language = 'en', terminalType = 'PC', returnUrl, ipAddress = '127.0.0.1', nickName }) {
  const body = {
    reqTraceId: 'trace-' + crypto.randomUUID(),
    gameCode,
    playerId: String(playerId),
    currencyCode: providerCurrency(currencyCode),
    language,
    terminalType,
    ipAddress,
  };
  if (returnUrl) body.returnUrl = returnUrl;
  if (nickName) body.nickName = nickName;
  return request(ENDPOINTS.launch, body);
}
export async function forceLogout(playerId) {
  return request(ENDPOINTS.forceLogout, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId) });
}
export async function cashBalance(playerId, currencyCode = 'BDT') {
  return request(ENDPOINTS.cashBalance, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode: providerCurrency(currencyCode) });
}
export async function cashTransaction({ pageNum = 1, pageSize = 50, startTime, endTime, sort = 'DESC' } = {}) {
  return request(ENDPOINTS.cashTransaction, { reqTraceId: 'trace-' + crypto.randomUUID(), pageNum, pageSize, reqData: { startTime, endTime }, sort });
}
export async function cashDeposit({ playerId, amount, currencyCode = 'BDT', merchantTransactionId }) {
  return request(ENDPOINTS.cashDeposit, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode: providerCurrency(currencyCode), amount: Number(amount).toFixed(2), merchantTransactionId });
}
export async function cashWithdraw({ playerId, amount, currencyCode = 'BDT', merchantTransactionId }) {
  return request(ENDPOINTS.cashWithdraw, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode: providerCurrency(currencyCode), amount: Number(amount).toFixed(2), merchantTransactionId });
}

export default {
  NODES, ENDPOINTS, ERROR_CODES,
  getConfig, nodeUrl, setNode, getNodeOverride, maskSecret, maskMerchantCode,
  signV5, buildSignedHeaders, request, probeLive, getLastProbe,
  mapAgsoftGame, mapAgsoftProvider, mapAgsoftCategory, normalizeAgsoftCategory, mapAgsoftOnline, extractAgsoftList,
  providerFromCategoryCode, providerCurrency,
  listProviders, listCategories, listGames, listRecords, launchGame, forceLogout,
  cashBalance, cashTransaction, cashDeposit, cashWithdraw,
};
