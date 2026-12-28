/**
 * Zero-dependency HTTP micro-framework (Express-like API) built on node:http.
 * Keeps the app runnable with plain `node server/index.js` — no npm install required.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function compilePath(p) {
  const keys = [];
  let src = '';
  for (let i = 0; i < p.length; i++) {
    const ch = p[i];
    if (ch === ':') {
      let j = i + 1;
      while (j < p.length && /[A-Za-z0-9_]/.test(p[j])) j++;
      keys.push(p.slice(i + 1, j));
      src += '([^/]+)';
      i = j - 1;
    } else if (ch === '*') {
      keys.push('wild');
      src += '(.*)';
    } else {
      src += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
    }
  }
  return { re: new RegExp('^' + src + '/?$'), keys };
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const k = part.slice(0, i).trim();
    try { out[k] = decodeURIComponent(part.slice(i + 1).trim()); } catch { out[k] = part.slice(i + 1).trim(); }
  }
  return out;
}

function truthy(v) {
  return ['1', 'true', 'yes', 'on'].includes(String(v ?? '').trim().toLowerCase());
}

function enhance(req, res) {
  const url = new URL(req.url, 'http://localhost');
  req.path = decodeURIComponent(url.pathname);
  req.query = Object.fromEntries(url.searchParams.entries());
  req.params = {};
  req.cookies = parseCookies(req.headers.cookie);
  // Client IP: only trust X-Forwarded-For when TRUST_PROXY=true (i.e. the app sits behind
  // nginx/Caddy on localhost or a private Docker network). Read at request time so the
  // value from .env is honoured. With TRUST_PROXY unset/false a spoofed header is ignored.
  const socketIp = (req.socket.remoteAddress || '127.0.0.1').replace(/^::ffff:/, '');
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  req.ip = truthy(process.env.TRUST_PROXY) && forwarded ? forwarded : socketIp;
  req.protocol = truthy(process.env.TRUST_PROXY) && req.headers['x-forwarded-proto'] ? String(req.headers['x-forwarded-proto']).split(',')[0].trim() : 'http';
  req.get = (name) => req.headers[String(name).toLowerCase()];
  res.status = (code) => { res.statusCode = code; return res; };
  res.type = (t) => { res.setHeader('Content-Type', t); return res; };
  res.json = (obj) => {
    if (!res.headersSent) res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(obj));
    return res;
  };
  res.send = (data) => {
    if (data === undefined || data === null) { res.end(); return res; }
    if (Buffer.isBuffer(data)) { res.end(data); return res; }
    if (typeof data === 'object') return res.json(data);
    if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.end(String(data));
    return res;
  };
  res.sendFile = (absPath) => {
    try {
      const data = fs.readFileSync(absPath);
      const ext = path.extname(absPath).toLowerCase();
      res.setHeader('Content-Type', sniffMime(data, MIME[ext] || 'application/octet-stream'));
      res.setHeader('Cache-Control', 'no-cache');
      res.end(data);
    } catch {
      res.status(404).json({ ok: false, error: 'not_found' });
    }
    return res;
  };
}

/** Generated art may be JPEG bytes saved with a .png name — trust magic bytes over extension. */
function sniffMime(buf, fallback) {
  if (!buf || buf.length < 12) return fallback;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.slice(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  return fallback;
}

async function readBody(req, limit = 256 * 1024) {
  if (req.method === 'GET' || req.method === 'HEAD') return undefined;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) { const e = new Error('payload_too_large'); e.statusCode = 413; throw e; }
    chunks.push(chunk);
  }
  if (!chunks.length) return undefined;
  const buf = Buffer.concat(chunks);
  const ct = String(req.headers['content-type'] || '').toLowerCase();
  // Raw image uploads (e.g. POST /api/admin/brand/upload with Content-Type: image/png) stay binary.
  if (ct.startsWith('image/') || ct === 'application/octet-stream') return buf;
  const raw = buf.toString('utf8');
  if (ct.includes('application/json') || raw.trim().startsWith('{') || raw.trim().startsWith('[')) {
    try { return JSON.parse(raw); } catch { const e = new Error('bad_json'); e.statusCode = 400; throw e; }
  }
  return raw;
}

function runChain(handlers, req, res) {
  return new Promise((resolve) => {
    let i = 0;
    const next = (err) => {
      if (res.writableEnded) return resolve();
      if (err) {
        const code = err.statusCode || 500;
        if (code >= 500) console.error('[server] handler error:', err.message);
        if (!res.headersSent) res.status(code).json({ ok: false, error: code === 400 ? 'bad_json' : code === 413 ? 'payload_too_large' : 'server_error' });
        else res.end();
        return resolve();
      }
      const h = handlers[i++];
      if (!h) return resolve();
      try {
        const out = h(req, res, next);
        if (out && typeof out.then === 'function') out.catch((e) => next(e));
      } catch (e) { next(e); }
    };
    next();
  });
}

export function createApp({ publicDir }) {
  const routes = [];
  function add(method, patterns, handlers) {
    const list = Array.isArray(patterns) ? patterns : [patterns];
    for (const pat of list) {
      if (pat instanceof RegExp) routes.push({ method, re: pat, keys: [], handlers });
      else { const { re, keys } = compilePath(pat); routes.push({ method, re, keys, handlers }); }
    }
  }
  const app = {
    get: (p, ...h) => add('GET', p, h),
    post: (p, ...h) => add('POST', p, h),
    put: (p, ...h) => add('PUT', p, h),
    patch: (p, ...h) => add('PATCH', p, h),
    delete: (p, ...h) => add('DELETE', p, h),
  };

  function serveStatic(req, res) {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ ok: false, error: 'method_not_allowed' });
    const rel = req.path.replace(/^\/+/, '');
    const abs = path.resolve(publicDir, rel);
    if (abs.startsWith(path.resolve(publicDir) + path.sep) && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      const ext = path.extname(abs).toLowerCase();
      try {
        const data = fs.readFileSync(abs);
        res.setHeader('Content-Type', sniffMime(data, MIME[ext] || 'application/octet-stream'));
        const noCache = ext === '.html' || ext === '.webmanifest' || ext === '.js' || ext === '.css' || rel === 'sw.js';
        res.setHeader('Cache-Control', noCache ? 'no-cache, must-revalidate' : 'public, max-age=60');
        res.status(200).end(req.method === 'HEAD' ? undefined : data);
        return;
      } catch { /* fallthrough */ }
    }
    // SPA fallbacks: /admin* -> admin.html, everything else -> index.html (only for extension-less paths)
    if (req.path.startsWith('/api')) return res.status(404).json({ ok: false, error: 'not_found' });
    if (path.extname(req.path)) return res.status(404).type('text/plain').send('Not found');
    const target = req.path === '/admin' || req.path.startsWith('/admin/') ? 'admin.html' : 'index.html';
    return res.sendFile(path.join(publicDir, target));
  }

  async function handler(req, res) {
    enhance(req, res);
    // Optional access log (LOG_REQUESTS=true): method, path, status, client IP, duration.
    // Never logs headers, cookies, bodies, tokens or credentials.
    if (truthy(process.env.LOG_REQUESTS)) {
      const started = Date.now();
      res.on('finish', () => {
        console.log(`[access] ${req.ip} ${req.method} ${req.path} ${res.statusCode} ${Date.now() - started}ms`);
      });
    }
    try {
      // Brand image uploads accept base64 JSON (~6.7 MB for a 5 MB image) or raw image bytes.
      const bodyLimit = req.path === '/api/admin/brand/upload' ? 10 * 1024 * 1024 : 256 * 1024;
      req.body = await readBody(req, bodyLimit);
    } catch (e) {
      return res.status(e.statusCode || 400).json({ ok: false, error: e.message === 'bad_json' ? 'bad_json' : e.message });
    }
    for (const route of routes) {
      // HEAD is served by the matching GET route (Node suppresses the response body).
      if (route.method !== req.method && !(req.method === 'HEAD' && route.method === 'GET')) continue;
      const m = route.re.exec(req.path);
      if (!m) continue;
      route.keys.forEach((k, i) => { req.params[k] = decodeURIComponent(m[i + 1] ?? ''); });
      await runChain(route.handlers, req, res);
      return;
    }
    serveStatic(req, res);
  }

  return { app, handler };
}

export function listen(handler, port, cb) {
  const server = http.createServer((req, res) => { handler(req, res); });
  server.listen(port, cb);
  return server;
}
