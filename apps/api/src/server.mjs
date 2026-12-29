import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { ADMIN_ROLES, CONFIG, WEB_DIR } from './config.mjs';
import { initSchema, getEventIdFromReq, dbDriver } from './db.mjs';
import { seedDatabase } from './seed.mjs';
import { Router, readJsonBody, sendJson } from './router.mjs';
import { cleanupExpiredSessions, getAuthUser, getClientIp, HttpError, requireAuth, requireRoles } from './security.mjs';
import { addSseClient, getConnectedCount } from './realtime.mjs';
import { registerAuthRoutes } from './modules/auth.mjs';
import { registerOverviewRoutes } from './modules/overview.mjs';
import { registerParticipantRoutes } from './modules/participants.mjs';
import { registerCsvImportRoutes } from './modules/csv-import.mjs';
import { registerLabRoutes } from './modules/labs.mjs';
import { registerCoordinatorRoutes } from './modules/coordinators.mjs';
import { registerJudgeRoutes } from './modules/judges.mjs';
import { registerOperationsRoutes } from './modules/operations.mjs';
import { registerReportRoutes } from './modules/reports.mjs';
import { registerRbacRoutes, requirePermission } from './rbac.mjs';

await initSchema();
await cleanupExpiredSessions();
if (CONFIG.seedOnEmpty) {
  const r = await seedDatabase({ force: false });
  if (r.seeded) console.log('[db] Loaded initial SHASTRA 2027 sample dataset');
}

// Rolling API latency ring buffer (last 500 requests) for P50/P95/P99 monitoring
const MAX_SAMPLES = 500;
const latencySamples = [];
let totalApiRequests = 0;
let totalApiErrors = 0;
let slowApiCount = 0;

function recordLatency(ms, status) {
  totalApiRequests += 1;
  if (status >= 500) totalApiErrors += 1;
  if (ms >= 500) slowApiCount += 1;
  latencySamples.push(ms);
  if (latencySamples.length > MAX_SAMPLES) latencySamples.shift();
}

function getLatencyMetrics() {
  if (latencySamples.length === 0) {
    return { p50Ms: 0, p95Ms: 0, p99Ms: 0, samples: 0, totalRequests: totalApiRequests, errorCount: totalApiErrors, slowCount: slowApiCount };
  }
  const sorted = [...latencySamples].sort((a, b) => a - b);
  const pick = (p) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] * 10) / 10;
  return {
    p50Ms: pick(0.5),
    p95Ms: pick(0.95),
    p99Ms: pick(0.99),
    samples: sorted.length,
    totalRequests: totalApiRequests,
    errorCount: totalApiErrors,
    slowCount: slowApiCount,
  };
}

function logStructured(level, payload) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    service: 'shasthra-command-api',
    ...payload,
  };
  if (level === 'error') console.error(JSON.stringify(entry));
  else console.log(JSON.stringify(entry));
}

// Periodic expired-session cleanup (hourly, unref so it never blocks shutdown)
const sessionPruneTimer = setInterval(() => {
  cleanupExpiredSessions().catch(() => {});
}, 60 * 60 * 1000);
if (sessionPruneTimer.unref) sessionPruneTimer.unref();

const router = new Router();

// Health check (used by load balancers / uptime checks / quota monitoring)
router.get('/api/v1/health', async () => ({
  status: 'ok',
  service: 'shasthra-command-api',
  dbDriver,
  timestampUtc: new Date().toISOString(),
  uptimeSec: Math.round(process.uptime()),
  realtimeConnections: getConnectedCount(),
  p95Ms: getLatencyMetrics().p95Ms,
}));

// Admin-only latency & reliability metrics (Item 32: P95 latency monitoring)
router.get('/api/v1/metrics', async (req) => {
  await requirePermission(req, 'metrics.view');
  const mem = process.memoryUsage();
  return {
    uptimeSec: Math.round(process.uptime()),
    realtimeConnections: getConnectedCount(),
    latency: getLatencyMetrics(),
    memoryMb: {
      rss: Math.round(mem.rss / 1024 / 1024),
      heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
    },
  };
});

// Real-time scoped Server-Sent Events stream (staff ONLY — disabled for participants!)
router.get('/api/v1/events/stream', async (req, res) => {
  const user = requireAuth(req);
  if (user.role === 'participant' || user.role === 'team_leader') {
    throw new HttpError(403, 'Realtime updates are disabled for participant accounts. Use authenticated fetch and manual refresh.');
  }
  const eventId = await getEventIdFromReq(req);
  await addSseClient(req, res, user, eventId);
  return undefined; // keeps connection open
});

// Register all domain modules (Modular Monolith)
registerAuthRoutes(router);
registerOverviewRoutes(router);
registerParticipantRoutes(router);
registerCsvImportRoutes(router);
registerLabRoutes(router);
registerCoordinatorRoutes(router);
registerJudgeRoutes(router);
registerOperationsRoutes(router);
registerReportRoutes(router);
registerRbacRoutes(router);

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
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function applySecurityHeaders(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(self)');

  const origin = req.headers.origin;
  if (origin && CONFIG.corsOrigin && CONFIG.corsOrigin.split(',').map((s) => s.trim()).includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Event-Id');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  }
}

const COMPRESSIBLE_EXTS = new Set(['.html', '.js', '.mjs', '.css', '.json', '.webmanifest', '.svg']);
const staticCache = new Map();

function getCachedStatic(filePath) {
  const stat = fs.statSync(filePath);
  const hit = staticCache.get(filePath);
  if (hit && hit.mtimeMs === stat.mtimeMs && CONFIG.nodeEnv === 'production') return hit;
  const raw = fs.readFileSync(filePath);
  const entry = {
    mtimeMs: stat.mtimeMs,
    raw,
    br: raw.length >= 1024 ? zlib.brotliCompressSync(raw, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }) : raw,
    gz: raw.length >= 1024 ? zlib.gzipSync(raw, { level: 6 }) : raw,
  };
  if (CONFIG.nodeEnv === 'production') staticCache.set(filePath, entry);
  return entry;
}

function serveStatic(req, res, pathname) {
  const clean = pathname === '/' ? '/index.html' : pathname;
  let filePath = path.normalize(path.join(WEB_DIR, clean));
  // Prevent directory traversal
  if (!filePath.startsWith(WEB_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // SPA fallback for client routes
    if (path.extname(clean)) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    filePath = path.join(WEB_DIR, 'index.html');
  }
  const ext = path.extname(filePath).toLowerCase();
  const isHtml = ext === '.html';
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': isHtml || CONFIG.nodeEnv !== 'production' ? 'no-cache' : 'public, max-age=300, must-revalidate',
  };
  if (COMPRESSIBLE_EXTS.has(ext)) {
    const entry = getCachedStatic(filePath);
    const acceptEnc = String(req.headers['accept-encoding'] || '');
    headers.Vary = 'Accept-Encoding';
    let body = entry.raw;
    if (entry.raw.length >= 1024 && /\bbr\b/i.test(acceptEnc)) {
      body = entry.br;
      headers['Content-Encoding'] = 'br';
    } else if (entry.raw.length >= 1024 && /\bgzip\b/i.test(acceptEnc)) {
      body = entry.gz;
      headers['Content-Encoding'] = 'gzip';
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(body);
    return;
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
    const incomingReqId = String(req.headers['x-request-id'] || '').trim();
    const requestId = /^[a-zA-Z0-9._-]{6,64}$/.test(incomingReqId) ? incomingReqId : crypto.randomUUID();
    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);

    applySecurityHeaders(req, res);
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
    const pathname = url.pathname;
    req.query = Object.fromEntries(url.searchParams.entries());

    if (pathname.startsWith('/api/')) {
      const started = performance.now();
      let statusCode = 200;
      try {
        if (pathname !== '/api/v1/health') {
          router.checkRateLimit(`api-ip:${getClientIp(req)}`, 2000, 60_000);
        }
        const match = router.match(req.method, pathname);
        if (!match) throw new HttpError(404, `Endpoint not found: ${req.method} ${pathname}`);
        req.params = match.params;
        req.user = await getAuthUser(req);
        if (req.user) {
          router.checkRateLimit(`api-user:${req.user.id}`, 600, 60_000);
        }
        if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
          req.body = await readJsonBody(req);
        } else {
          req.body = {};
        }

        const out = await match.handler(req, res);
        if (res.headersSent || out === undefined) return;
        if (out && typeof out === 'object' && 'status' in out && 'body' in out) {
          statusCode = out.status;
          sendJson(res, out.status, out.body, req);
        } else {
          statusCode = 200;
          sendJson(res, 200, out, req);
        }
      } catch (err) {
        statusCode = err instanceof HttpError ? err.status : 500;
        if (statusCode === 429 && err?.retryAfterSec) {
          res.setHeader('Retry-After', String(err.retryAfterSec));
        }
        if (statusCode >= 500) {
          logStructured('error', {
            requestId,
            method: req.method,
            path: pathname,
            status: statusCode,
            userRole: req.user?.role || null,
            error: err?.message || 'Internal server error',
          });
        }
        if (!res.headersSent) {
          sendJson(res, statusCode, {
            error: err instanceof HttpError ? err.message : 'Internal server error',
            requestId,
            ...(err?.details ? { details: err.details } : {}),
          }, req);
        }
      } finally {
        const ms = performance.now() - started;
        if (pathname !== '/api/v1/events/stream') {
          recordLatency(ms, statusCode);
          if (ms >= 500 && statusCode < 500) {
            logStructured('warn', {
              requestId,
              event: 'slow_request',
              method: req.method,
              path: pathname,
              status: statusCode,
              durationMs: Math.round(ms * 10) / 10,
            });
          }
        }
      }
      return;
    }

    serveStatic(req, res, pathname);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`\n  SHASTRA COMMAND server running at http://localhost:${CONFIG.port}`);
    console.log(`  Database: ${dbDriver === 'postgres' ? 'Supabase PostgreSQL (pooled)' : CONFIG.dbPath}\n`);
  });
}
