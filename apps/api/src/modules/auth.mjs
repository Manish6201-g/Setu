import { db, getEventIdFromReq, runTx } from '../db.mjs';
import {
  ALL_ROLES,
  newId,
  hashPassword,
  verifyPassword,
  createSession,
  revokeSession,
  invalidateUserSessions,
  setSessionCookie,
  clearSessionCookie,
  requireAuth,
  requireRoles,
  getClientIp,
  HttpError,
  getCoordinatorAssignments,
  getJudgeScope,
} from '../security.mjs';
import { asEmail, asString } from '../validation.mjs';
import { ADMIN_ROLES, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { requirePermission, resolveUserPermissions } from '../rbac.mjs';

async function buildUserProfile(user, eventId) {
  const base = {
    id: user.id,
    email: user.email,
    fullName: user.fullName,
    phone: user.phone,
    role: user.role,
    mfaEnabled: user.mfaEnabled,
    permissions: await resolveUserPermissions(user, eventId),
  };
  if (user.role === 'lab_coordinator' && eventId) {
    base.coordinatorAssignments = await getCoordinatorAssignments(user.id, eventId);
  }
  if (user.role === 'judge' && eventId) {
    const scope = await getJudgeScope(user.id, eventId);
    base.judgeProfile = scope?.judge || null;
  }
  if (['participant', 'team_leader'].includes(user.role) && eventId) {
    base.participant = (await db
      .prepare('SELECT id, registration_code, checked_in, movement_state, qr_token FROM participants WHERE user_id = ? AND event_id = ?')
      .get(user.id, eventId)) || null;
  }
  return base;
}

export function registerAuthRoutes(router) {
  // Public login
  router.post('/api/v1/auth/login', async (req, res) => {
    router.checkRateLimit(`login-ip:${getClientIp(req)}`, 200, 60_000);
    const email = asEmail(req.body?.email);
    router.checkRateLimit(`login-email:${email}`, 10, 60_000);
    const password = asString(req.body?.password, 'Password', { required: true, min: 4, max: 128 });

    const row = await db
      .prepare('SELECT * FROM users WHERE LOWER(email) = ?')
      .get(email);
    if (!row || !row.is_active || !(await verifyPassword(password, row.password_hash))) {
      throw new HttpError(401, 'Invalid email or password');
    }

    const { rawToken, expiresAt } = await createSession(row.id, req);
    await db.prepare('UPDATE users SET last_login_at = ? WHERE id = ?').run(nowIsoUtc(), row.id);
    setSessionCookie(res, rawToken, expiresAt);

    const eventId = await getEventIdFromReq(req);
    const userObj = {
      id: row.id,
      email: row.email,
      fullName: row.full_name,
      phone: row.phone,
      role: row.role_code,
      mfaEnabled: Boolean(row.mfa_enabled),
    };
    await logAudit({
      eventId,
      actor: userObj,
      action: 'auth.login',
      entityType: 'user',
      entityId: row.id,
    });
    return {
      user: await buildUserProfile(userObj, eventId),
      token: rawToken,
      expiresAt,
    };
  });

  // Note: Public participant self-registration has been removed per scope change.
  // Participants register externally and enter SHASTRA COMMAND via admin CSV import.

  router.post('/api/v1/auth/logout', async (req, res) => {
    if (req.user?.rawToken) {
      await revokeSession(req.user.rawToken);
    }
    clearSessionCookie(res);
    return { ok: true };
  });

  router.get('/api/v1/auth/me', async (req) => {
    const user = requireAuth(req);
    const eventId = await getEventIdFromReq(req);
    return { user: await buildUserProfile(user, eventId) };
  });

  // Admin: list users
  router.get('/api/v1/users', async (req) => {
    await requirePermission(req, 'users.view');
    const users = await db
      .prepare(
        `SELECT id, email, full_name, phone, role_code, is_active, mfa_enabled, last_login_at, created_at
         FROM users ORDER BY created_at DESC LIMIT 500`
      )
      .all();
    return { users };
  });

  // Admin: create staff / coordinator / judge user account
  router.post('/api/v1/users', async (req) => {
    const actor = await requirePermission(req, 'users.manage');
    const eventId = await getEventIdFromReq(req);
    const fullName = asString(req.body?.fullName, 'Full name', { required: true, max: 120 });
    const email = asEmail(req.body?.email);
    const password = asString(req.body?.password, 'Password', { required: true, min: 8, max: 128 });
    const phone = asString(req.body?.phone, 'Phone', { max: 30 });
    const roleCode = asString(req.body?.roleCode, 'Role', { required: true, max: 50 });
    if (!ALL_ROLES.has(roleCode)) throw new HttpError(400, 'Invalid role code');
    if (roleCode === 'super_admin' && actor.role !== 'super_admin') {
      throw new HttpError(403, 'Only a Super Admin can assign the super_admin role');
    }

    const exists = await db.prepare('SELECT id FROM users WHERE LOWER(email) = ?').get(email);
    if (exists) throw new HttpError(409, 'Email already in use');

    const userId = newId();
    const ts = nowIsoUtc();
    const passwordHash = await hashPassword(password);
    await runTx(async () => {
      await db.prepare(
        `INSERT INTO users (id, email, password_hash, full_name, phone, role_code, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(userId, email, passwordHash, fullName, phone, roleCode, ts, ts);

      if (roleCode === 'judge' && eventId) {
        const jCount = (await db.prepare('SELECT COUNT(*) AS c FROM judges WHERE event_id = ?').get(eventId)).c;
        await db.prepare(
          `INSERT INTO judges (id, event_id, user_id, judge_code, organisation, expertise, weight)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(
          newId(),
          eventId,
          userId,
          `CZ-JD-${String(jCount + 1).padStart(3, '0')}`,
          asString(req.body?.organisation, 'Organisation', { max: 120 }) || 'External Expert',
          asString(req.body?.expertise, 'Expertise', { max: 160 }) || 'General Engineering',
          1.0
        );
      }

      await logAudit({
        eventId,
        actor,
        action: 'user.created',
        entityType: 'user',
        entityId: userId,
        after: { email, fullName, roleCode },
      });
    });

    return { status: 201, body: { id: userId, email, fullName, roleCode } };
  });

  // Admin: toggle active status or change role
  router.patch('/api/v1/users/:id', async (req) => {
    const actor = await requirePermission(req, 'users.manage');
    const eventId = await getEventIdFromReq(req);
    const target = await db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
    if (!target) throw new HttpError(404, 'User not found');

    const isActive = req.body?.isActive != null ? (req.body.isActive ? 1 : 0) : target.is_active;
    const roleCode = req.body?.roleCode ? asString(req.body.roleCode, 'Role', { required: true }) : target.role_code;
    if (!ALL_ROLES.has(roleCode)) throw new HttpError(400, 'Invalid role code');
    if ((target.role_code === 'super_admin' || roleCode === 'super_admin') && actor.role !== 'super_admin') {
      throw new HttpError(403, 'Only a Super Admin can modify or assign the super_admin role');
    }
    if (isActive === target.is_active && roleCode === target.role_code) {
      return { ok: true, unchanged: true };
    }
    await db.prepare('UPDATE users SET is_active = ?, role_code = ?, updated_at = ? WHERE id = ?').run(
      isActive,
      roleCode,
      nowIsoUtc(),
      target.id
    );
    invalidateUserSessions(target.id);
    await logAudit({
      eventId,
      actor,
      action: 'user.updated',
      entityType: 'user',
      entityId: target.id,
      before: { is_active: target.is_active, role_code: target.role_code },
      after: { is_active: isActive, role_code: roleCode },
    });
    return { ok: true };
  });
}
