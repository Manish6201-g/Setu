import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { CONFIG, nowIsoUtc, ADMIN_ROLES } from './config.mjs';
import { db } from './db.mjs';
import { cacheGet, cacheSet, cacheDelete, cacheInvalidateMatching } from './cache.mjs';

const scryptAsync = promisify(crypto.scrypt);

export function newId() {
  return crypto.randomUUID();
}

export async function hashPassword(password) {
  if (typeof password !== 'string' || !password) {
    throw new Error('Password must be a non-empty string');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = await scryptAsync(password, salt, 64);
  return `scrypt:${salt}:${derived.toString('hex')}`;
}

export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || !password) return false;
  if (typeof stored !== 'string' || !stored.startsWith('scrypt:')) return false;
  const parts = stored.split(':');
  if (parts.length !== 3) return false;
  const [, salt, originalHash] = parts;
  if (!salt || !originalHash || !/^[0-9a-f]+$/i.test(originalHash)) return false;
  const derived = await scryptAsync(password, salt, 64);
  const original = Buffer.from(originalHash, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export function hashToken(token) {
  return crypto.createHmac('sha256', CONFIG.sessionSecret).update(token).digest('hex');
}

export function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) return fwd.split(',')[0].trim().slice(0, 64);
  return req?.socket?.remoteAddress || 'anon';
}

export async function createSession(userId, req) {
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashToken(rawToken);
  const id = newId();
  const createdAt = nowIsoUtc();
  const expiresAt = new Date(Date.now() + CONFIG.sessionTtlMs).toISOString();
  await db.prepare(
    `INSERT INTO sessions (id, user_id, token_hash, expires_at, ip_address, user_agent, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    userId,
    tokenHash,
    expiresAt,
    getClientIp(req),
    (req?.headers?.['user-agent'] || '').slice(0, 200),
    createdAt
  );
  return { rawToken, expiresAt };
}

export const ALL_ROLES = new Set([
  'super_admin',
  'event_admin',
  'president',
  'vp',
  'gen_sec',
  'joint_sec',
  'checkin_coordinator',
  'lab_coordinator',
  'judge',
  'security_staff',
  'volunteer',
  'team_leader',
  'participant',
]);

export async function cleanupExpiredSessions() {
  try {
    const res = await db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(nowIsoUtc());
    return res?.changes || 0;
  } catch {
    return 0;
  }
}

export async function revokeSession(rawToken) {
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  cacheDelete(`session:${tokenHash}`);
  await db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
}

export function invalidateUserSessions(userId) {
  if (!userId) return;
  cacheInvalidateMatching((key, value) => key.startsWith('session:') && value?.id === userId);
}

export function invalidateAllSessions() {
  cacheInvalidateMatching((key) => key.startsWith('session:'));
}

export function parseCookies(cookieHeader) {
  const out = {};
  if (!cookieHeader) return out;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const k = part.slice(0, idx).trim();
    const v = part.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

export function extractToken(req) {
  const auth = req.headers?.authorization;
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const cookies = parseCookies(req.headers?.cookie);
  if (cookies[CONFIG.sessionCookieName]) return cookies[CONFIG.sessionCookieName];
  if (req.query?.token) return String(req.query.token);
  return null;
}

export async function getAuthUser(req) {
  const rawToken = extractToken(req);
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const cacheKey = `session:${tokenHash}`;
  const cached = cacheGet(cacheKey);
  if (cached) {
    if (cached.expiresAtMs <= Date.now()) {
      cacheDelete(cacheKey);
      await db.prepare('DELETE FROM sessions WHERE id = ?').run(cached.sessionId);
      return null;
    }
    return {
      id: cached.id,
      email: cached.email,
      fullName: cached.fullName,
      phone: cached.phone,
      role: cached.role,
      mfaEnabled: cached.mfaEnabled,
      sessionId: cached.sessionId,
      rawToken,
    };
  }
  const row = await db
    .prepare(
      `SELECT s.id AS session_id, s.expires_at,
              u.id, u.email, u.full_name, u.phone, u.role_code, u.is_active, u.mfa_enabled
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`
    )
    .get(tokenHash);
  if (!row || !row.is_active) return null;
  const expiresAtMs = new Date(row.expires_at).getTime();
  if (expiresAtMs <= Date.now()) {
    await db.prepare('DELETE FROM sessions WHERE id = ?').run(row.session_id);
    return null;
  }
  const entry = {
    id: row.id,
    email: row.email,
    fullName: row.full_name,
    phone: row.phone,
    role: row.role_code,
    mfaEnabled: Boolean(row.mfa_enabled),
    sessionId: row.session_id,
    expiresAtMs,
  };
  cacheSet(cacheKey, entry, 15_000);
  return {
    id: entry.id,
    email: entry.email,
    fullName: entry.fullName,
    phone: entry.phone,
    role: entry.role,
    mfaEnabled: entry.mfaEnabled,
    sessionId: entry.sessionId,
    rawToken,
  };
}

export function setSessionCookie(res, rawToken, expiresAt) {
  const maxAge = Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 1000));
  const parts = [
    `${CONFIG.sessionCookieName}=${encodeURIComponent(rawToken)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAge}`,
  ];
  if (CONFIG.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const parts = [
    `${CONFIG.sessionCookieName}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (CONFIG.cookieSecure) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export class HttpError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function requireAuth(req) {
  if (!req.user) throw new HttpError(401, 'Authentication required');
  return req.user;
}

export function requireRoles(req, allowedSet) {
  const user = requireAuth(req);
  if (!allowedSet.has(user.role)) {
    throw new HttpError(403, `Access denied for role '${user.role}'`);
  }
  return user;
}

export function isAdmin(user) {
  return Boolean(user && ADMIN_ROLES.has(user.role));
}

/**
 * Returns the coordinator's active or all assigned labs for scoping.
 */
export async function getCoordinatorAssignments(userId, eventId) {
  return await db
    .prepare(
      `SELECT ca.*, l.code AS lab_code, l.name AS lab_name, l.building, l.floor, l.seat_capacity
       FROM coordinator_lab_assignments ca
       JOIN labs l ON l.id = ca.lab_id
       WHERE ca.event_id = ? AND ca.coordinator_id = ? AND ca.status != 'cancelled'
       ORDER BY ca.start_time ASC`
    )
    .all(eventId, userId);
}

/**
 * Returns the judge profile & assigned lab/team IDs for scoping.
 */
export async function getJudgeScope(userId, eventId) {
  const judge = await db.prepare('SELECT * FROM judges WHERE event_id = ? AND user_id = ?').get(eventId, userId);
  if (!judge) return null;
  const [labRows, teamRows] = await Promise.all([
    db.prepare('SELECT lab_id FROM judge_lab_assignments WHERE event_id = ? AND judge_id = ?').all(eventId, judge.id),
    db.prepare('SELECT team_id FROM judge_team_assignments WHERE event_id = ? AND judge_id = ?').all(eventId, judge.id),
  ]);
  return {
    judge,
    labIds: new Set(labRows.map((r) => r.lab_id)),
    teamIds: new Set(teamRows.map((r) => r.team_id)),
  };
}

/**
 * Escapes CSV cell values safely and prevents formula injection.
 */
export function csvCell(val) {
  let s = val == null ? '' : String(val);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (s.includes('"') || s.includes(',') || s.includes('\n')) {
    return `"${s.replaceAll('"', '""')}"`;
  }
  return s;
}
