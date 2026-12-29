import zlib from 'node:zlib';
import { HttpError } from './security.mjs';

export class Router {
  constructor() {
    this.routes = [];
    this.rateBuckets = new Map();
  }

  add(method, pattern, handler) {
    const paramNames = [];
    const regexStr = pattern
      .split('/')
      .map((seg) => {
        if (seg.startsWith(':')) {
          paramNames.push(seg.slice(1));
          return '([^/]+)';
        }
        return seg.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      })
      .join('/');
    this.routes.push({
      method: method.toUpperCase(),
      regex: new RegExp(`^${regexStr}$`),
      paramNames,
      handler,
    });
  }

  get(p, h) { this.add('GET', p, h); }
  post(p, h) { this.add('POST', p, h); }
  patch(p, h) { this.add('PATCH', p, h); }
  put(p, h) { this.add('PUT', p, h); }
  delete(p, h) { this.add('DELETE', p, h); }

  match(method, pathname) {
    for (const r of this.routes) {
      if (r.method !== method) continue;
      const m = pathname.match(r.regex);
      if (!m) continue;
      const params = {};
      r.paramNames.forEach((name, idx) => {
        params[name] = decodeURIComponent(m[idx + 1]);
      });
      return { handler: r.handler, params };
    }
    return null;
  }

  checkRateLimit(key, limit = 180, windowMs = 60_000) {
    const now = Date.now();
    let bucket = this.rateBuckets.get(key);
    if (!bucket || now - bucket.start > windowMs) {
      bucket = { start: now, count: 0 };
      this.rateBuckets.set(key, bucket);
    }
    bucket.count += 1;
    if (this.rateBuckets.size > 5000) {
      for (const [k, b] of this.rateBuckets) {
        if (now - b.start > windowMs) this.rateBuckets.delete(k);
      }
    }
    if (bucket.count > limit) {
      const retryAfterSec = Math.max(1, Math.ceil((bucket.start + windowMs - now) / 1000));
      const err = new HttpError(429, `Too many requests. Please retry in ${retryAfterSec}s.`);
      err.retryAfterSec = retryAfterSec;
      throw err;
    }
  }
}

export async function readJsonBody(req, maxBytes = 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        req.destroy();
        reject(new HttpError(413, 'Request body too large'));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

const jsonCompressCache = new Map();
const MAX_JSON_CACHE = 100;

function getCompressedJson(raw, enc) {
  const canCache = raw.length >= 1024 && raw.length <= 65_536;
  const key = canCache ? `${enc}:${raw.toString('utf8')}` : null;
  if (key && jsonCompressCache.has(key)) return jsonCompressCache.get(key);
  const body =
    enc === 'br'
      ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 1 } })
      : zlib.gzipSync(raw, { level: 5 });
  if (key) {
    if (jsonCompressCache.size >= MAX_JSON_CACHE) {
      jsonCompressCache.delete(jsonCompressCache.keys().next().value);
    }
    jsonCompressCache.set(key, body);
  }
  return body;
}

export function sendJson(res, status, data, req = null) {
  const raw = Buffer.from(JSON.stringify(data), 'utf8');
  const headers = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    Vary: 'Accept-Encoding',
  };
  const acceptEnc = String(req?.headers?.['accept-encoding'] || '');
  let body = raw;
  if (raw.length >= 1024 && /\bbr\b/i.test(acceptEnc)) {
    body = getCompressedJson(raw, 'br');
    headers['Content-Encoding'] = 'br';
  } else if (raw.length >= 1024 && /\bgzip\b/i.test(acceptEnc)) {
    body = getCompressedJson(raw, 'gzip');
    headers['Content-Encoding'] = 'gzip';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(body);
}

export function sendCsv(res, filename, csvBody) {
  res.writeHead(200, {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(csvBody);
}
