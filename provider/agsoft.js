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
    contentProcessingType: env('AGSOFT_CONTENT_PROCESSING_TYPE', 'JSON'),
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
  const probe = await request(ENDPOINTS.games, { pageNum: 1, pageSize: 1 }, { rememberProbe: true });
  const result = {
    checkedAt: new Date().toISOString(),
    node: probe.node || cfg.node,
    nodeUrl: probe.nodeUrl || nodeUrl(cfg.node),
    endpoint: ENDPOINTS.games,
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

export async function listProviders() { return request(ENDPOINTS.providers, {}); }
export async function listCategories() { return request(ENDPOINTS.categories, {}); }
export async function listGames(params = { pageNum: 1, pageSize: 50 }) { return request(ENDPOINTS.games, params); }
export async function listRecords({ pageNum = 1, pageSize = 50, startTime, endTime, sort = 'DESC' } = {}) {
  return request(ENDPOINTS.records, { pageNum, pageSize, reqData: { startTime, endTime }, sort });
}
export async function launchGame({ gameCode, playerId, currencyCode = 'BDT', language = 'en', terminalType = 'PC', returnUrl, ipAddress = '127.0.0.1', nickName }) {
  const body = {
    reqTraceId: 'trace-' + crypto.randomUUID(),
    gameCode,
    playerId: String(playerId),
    currencyCode,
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
  return request(ENDPOINTS.cashBalance, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode });
}
export async function cashTransaction({ pageNum = 1, pageSize = 50, startTime, endTime, sort = 'DESC' } = {}) {
  return request(ENDPOINTS.cashTransaction, { reqTraceId: 'trace-' + crypto.randomUUID(), pageNum, pageSize, reqData: { startTime, endTime }, sort });
}
export async function cashDeposit({ playerId, amount, currencyCode = 'BDT', merchantTransactionId }) {
  return request(ENDPOINTS.cashDeposit, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode, amount: Number(amount).toFixed(2), merchantTransactionId });
}
export async function cashWithdraw({ playerId, amount, currencyCode = 'BDT', merchantTransactionId }) {
  return request(ENDPOINTS.cashWithdraw, { reqTraceId: 'trace-' + crypto.randomUUID(), playerId: String(playerId), currencyCode, amount: Number(amount).toFixed(2), merchantTransactionId });
}

export default {
  NODES, ENDPOINTS, ERROR_CODES,
  getConfig, nodeUrl, setNode, getNodeOverride, maskSecret, maskMerchantCode,
  signV5, buildSignedHeaders, request, probeLive, getLastProbe,
  listProviders, listCategories, listGames, listRecords, launchGame, forceLogout,
  cashBalance, cashTransaction, cashDeposit, cashWithdraw,
};
