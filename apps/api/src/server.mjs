import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CONFIG, WEB_DIR } from './config.mjs';
import { initSchema, getEventIdFromReq, dbDriver } from './db.mjs';
import { seedDatabase } from './seed.mjs';
import { Router, readJsonBody, sendJson } from './router.mjs';
import { getAuthUser, HttpError, requireAuth } from './security.mjs';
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

await initSchema();
if (CONFIG.seedOnEmpty) {
  const r = await seedDatabase({ force: false });
  if (r.seeded) console.log('[db] Loaded initial SHASTRA 2027 sample dataset');
}

const router = new Router();

// Health check (used by load balancers / uptime checks / quota monitoring)
router.get('/api/v1/health', async () => ({
  status: 'ok',
  service: 'shasthra-command-api',
  dbDriver,
  timestampUtc: new Date().toISOString(),
  uptimeSec: Math.round(process.uptime()),
  realtimeConnections: getConnectedCount(),
}));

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

function serveStatic(res, pathname) {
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
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Cache-Control': isHtml || CONFIG.nodeEnv !== 'production' ? 'no-cache' : 'public, max-age=300, must-revalidate',
  });
  fs.createReadStream(filePath).pipe(res);
}

export function createServer() {
  return http.createServer(async (req, res) => {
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
      try {
        router.checkRateLimit(`api:${req.socket.remoteAddress || 'anon'}`, 300, 60_000);
        const match = router.match(req.method, pathname);
        if (!match) throw new HttpError(404, `Endpoint not found: ${req.method} ${pathname}`);
        req.params = match.params;
        req.user = await getAuthUser(req);
        if (['POST', 'PUT', 'PATCH'].includes(req.method)) {
          req.body = await readJsonBody(req);
        } else {
          req.body = {};
        }

        const out = await match.handler(req, res);
        if (res.headersSent || out === undefined) return;
        if (out && typeof out === 'object' && 'status' in out && 'body' in out) {
          sendJson(res, out.status, out.body);
        } else {
          sendJson(res, 200, out);
        }
      } catch (err) {
        const status = err instanceof HttpError ? err.status : 500;
        if (status >= 500) console.error('[api error]', req.method, pathname, err);
        if (!res.headersSent) {
          sendJson(res, status, {
            error: err instanceof HttpError ? err.message : 'Internal server error',
            ...(err?.details ? { details: err.details } : {}),
          });
        }
      }
      return;
    }

    serveStatic(res, pathname);
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createServer();
  server.listen(CONFIG.port, CONFIG.host, () => {
    console.log(`\n  SHASTRA COMMAND server running at http://localhost:${CONFIG.port}`);
    console.log(`  Database: ${dbDriver === 'postgres' ? 'Supabase PostgreSQL (pooled)' : CONFIG.dbPath}\n`);
  });
}
