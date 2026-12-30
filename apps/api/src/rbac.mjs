import { db, getEventIdFromReq } from './db.mjs';
import { HttpError, newId, requireAuth, invalidateUserSessions, invalidateAllSessions } from './security.mjs';
import { asString } from './validation.mjs';
import { logAudit } from './audit.mjs';
import { cacheGet, cacheSet, cacheInvalidatePrefix } from './cache.mjs';
import { emitRealtime } from './realtime.mjs';

export const RBAC_ROLES = [
  { code: 'super_admin', label: 'Super Admin', desc: 'Full executive system access (locked)', locked: true },
  { code: 'event_admin', label: 'Event Admin', desc: 'Manage event operations, labs, teams & staff' },
  { code: 'checkin_coordinator', label: 'Check-in Coordinator', desc: 'QR check-in desk, verification & team lab allocation' },
  { code: 'lab_coordinator', label: 'Lab Coordinator', desc: 'Lab-only roster & IN/OUT movement tracking' },
  { code: 'judge', label: 'Judge', desc: 'Assigned team review & 6×10 rubric evaluation' },
  { code: 'team_leader', label: 'Team Leader', desc: 'Participant venue-only pass' },
  { code: 'participant', label: 'Participant', desc: 'Participant venue-only pass' },
];

export const PERMISSION_MODULES = [
  {
    id: 'command',
    title: 'Command Centre',
    desc: 'High-level dashboards, latency health, and official exports',
    permissions: [
      { key: 'overview.view', label: 'View Overview', desc: 'Access live dashboard KPIs, charts and alerts' },
      { key: 'metrics.view', label: 'View System Metrics', desc: 'Inspect API p95 latency and server memory health' },
      { key: 'reports.export', label: 'Export CSV Reports', desc: 'Download teams, check-in, winners and audit CSVs' },
    ],
  },
  {
    id: 'participants',
    title: 'Participants & Teams',
    desc: 'Manage imported attendee rosters, CSV imports, and squads',
    permissions: [
      { key: 'participants.view', label: 'View Participants', desc: 'Browse and search participant records' },
      { key: 'participants.create', label: 'Add Participants', desc: 'Manually add individual participants' },
      { key: 'participants.import', label: 'Import CSV', desc: 'Upload and confirm validated registration CSV batches' },
      { key: 'teams.view', label: 'View Teams', desc: 'Browse teams, tracks and member compositions' },
      { key: 'teams.manage', label: 'Manage Teams', desc: 'Create or edit teams, tracks and project metadata' },
    ],
  },
  {
    id: 'checkin',
    title: 'QR Check-in & Scanner',
    desc: 'Arrival verification and QR pass scanning terminal',
    permissions: [
      { key: 'checkin.access', label: 'Access Check-in Desk', desc: 'Open the QR check-in verification interface' },
      { key: 'checkin.scan', label: 'Check In Attendees', desc: 'Verify identity and mark participants checked in' },
    ],
  },
  {
    id: 'labs',
    title: 'Labs & Allocation',
    desc: 'Lab capacity, venues, and atomic team-wise seat assignment',
    permissions: [
      { key: 'labs.view', label: 'View Labs & History', desc: 'See lab occupancy, capacity and allocation history' },
      { key: 'labs.manage', label: 'Create & Edit Labs', desc: 'Configure lab codes, buildings and seat capacities' },
      { key: 'labs.allocate', label: 'Allocate Teams to Labs', desc: 'Assign or reallocate entire teams to labs' },
    ],
  },
  {
    id: 'coordinators',
    title: 'Coordinators & Movement',
    desc: 'Shift assignments and lab-only IN/OUT movement tracking',
    permissions: [
      { key: 'coordinators.view', label: 'View Coordinator Shifts', desc: 'Inspect active and upcoming lab duty shifts' },
      { key: 'coordinators.assign', label: 'Assign Shifts', desc: 'Assign or extend lab coordinator shifts' },
      { key: 'movement.view', label: 'View Movement Logs', desc: 'Read participant IN/OUT movement history' },
      { key: 'movement.record', label: 'Record IN / OUT', desc: 'Log participant exit or return inside assigned lab' },
      { key: 'movement.correct', label: 'Approve Corrections', desc: 'Record append-only movement log corrections' },
    ],
  },
  {
    id: 'judging',
    title: 'Judges & Evaluation',
    desc: 'Judging assignments, 6×10 uniform rubric, and winner podium',
    permissions: [
      { key: 'judges.view', label: 'View Judges', desc: 'Browse judge profiles and lab/team assignments' },
      { key: 'judges.manage', label: 'Assign Judges', desc: 'Assign judges to labs and specific teams' },
      { key: 'evaluations.view', label: 'View Leaderboard', desc: 'Inspect track winners, overall podium and scores' },
      { key: 'evaluations.score', label: 'Submit Scores', desc: 'Evaluate assigned teams on the 6×10 rubric' },
      { key: 'evaluations.correct', label: 'Correct Locked Marks', desc: 'Apply approved append-only score corrections' },
    ],
  },
  {
    id: 'operations',
    title: 'Operations & People',
    desc: 'Coordinator & volunteer roster, schedule timeline, and live announcements',
    permissions: [
      { key: 'volunteers.view', label: 'View Volunteers', desc: 'Inspect volunteer groups and shift coverage' },
      { key: 'volunteers.manage', label: 'Manage Volunteers', desc: 'Add volunteers and update shift attendance' },
      { key: 'schedule.manage', label: 'Manage Schedule', desc: 'Create or edit hackathon timeline events' },
      { key: 'announcements.manage', label: 'Publish Announcements', desc: 'Send targeted broadcasts to event roles' },
    ],
  },
  {
    id: 'system',
    title: 'System & Security',
    desc: 'User accounts, audit logs, theme sync and permission control',
    permissions: [
      { key: 'users.view', label: 'View Users', desc: 'List accounts, roles and last login times' },
      { key: 'users.manage', label: 'Manage Accounts', desc: 'Create users, change roles and toggle status' },
      { key: 'audit.view', label: 'View Audit Logs', desc: 'Inspect append-only security and action trail' },
      { key: 'settings.appearance', label: 'Change Global Theme', desc: 'Switch public landing and portal theme globally' },
      { key: 'rbac.manage', label: 'Manage RBAC Matrix', desc: 'Configure role permissions and per-user overrides' },
    ],
  },
];

export const ALL_PERMISSION_KEYS = PERMISSION_MODULES.flatMap((m) => m.permissions.map((p) => p.key));
const ALL_PERM_SET = new Set(ALL_PERMISSION_KEYS);
const ROLE_CODE_SET = new Set(RBAC_ROLES.map((r) => r.code));

const ADMIN_DEFAULTS = ALL_PERMISSION_KEYS.filter((k) => k !== 'rbac.manage');

export const DEFAULT_ROLE_PERMISSIONS = {
  super_admin: [...ALL_PERMISSION_KEYS],
  event_admin: [...ADMIN_DEFAULTS],
  checkin_coordinator: [
    'participants.view', 'teams.view', 'checkin.access', 'checkin.scan', 'labs.view', 'labs.allocate',
  ],
  lab_coordinator: [
    'labs.view', 'movement.view', 'movement.record',
  ],
  judge: [
    'evaluations.score', 'teams.view',
  ],
  team_leader: [],
  participant: [],
};

const KEY_ROLE_PERMS = 'rbac_role_permissions';
const KEY_USER_OVERRIDES = 'rbac_user_overrides';

async function readSettingJson(eventId, key, fallback) {
  if (!eventId) return fallback;
  const row = await db.prepare('SELECT value FROM event_settings WHERE event_id = ? AND key = ?').get(eventId, key);
  if (!row?.value) return fallback;
  try {
    const parsed = JSON.parse(row.value);
    return parsed && typeof parsed === 'object' ? parsed : fallback;
  } catch {
    return fallback;
  }
}

async function writeSettingJson(eventId, key, value) {
  const json = JSON.stringify(value);
  const existing = await db.prepare('SELECT id FROM event_settings WHERE event_id = ? AND key = ?').get(eventId, key);
  if (existing) {
    await db.prepare('UPDATE event_settings SET value = ? WHERE id = ?').run(json, existing.id);
  } else {
    await db.prepare('INSERT INTO event_settings (id, event_id, key, value) VALUES (?, ?, ?, ?)').run(newId(), eventId, key, json);
  }
}

export async function getRbacConfig(eventId) {
  const cacheKey = `rbac:${eventId || 'default'}`;
  const cached = cacheGet(cacheKey);
  if (cached) return cached;

  const savedRoles = await readSettingJson(eventId, KEY_ROLE_PERMS, {});
  const savedUsers = await readSettingJson(eventId, KEY_USER_OVERRIDES, {});

  const rolePermissions = {};
  for (const r of RBAC_ROLES) {
    if (r.code === 'super_admin') {
      rolePermissions[r.code] = [...ALL_PERMISSION_KEYS];
    } else if (Array.isArray(savedRoles[r.code])) {
      rolePermissions[r.code] = savedRoles[r.code].filter((k) => ALL_PERM_SET.has(k) && k !== 'rbac.manage');
    } else {
      rolePermissions[r.code] = [...(DEFAULT_ROLE_PERMISSIONS[r.code] || [])];
    }
  }

  const userOverrides = {};
  for (const [uid, ov] of Object.entries(savedUsers)) {
    if (!ov || typeof ov !== 'object') continue;
    userOverrides[uid] = {
      grant: Array.isArray(ov.grant) ? ov.grant.filter((k) => ALL_PERM_SET.has(k) && k !== 'rbac.manage') : [],
      deny: Array.isArray(ov.deny) ? ov.deny.filter((k) => ALL_PERM_SET.has(k)) : [],
    };
  }

  return cacheSet(cacheKey, { rolePermissions, userOverrides }, 60_000);
}

export async function resolveUserPermissions(user, eventId) {
  if (!user) return [];
  if (user.role === 'super_admin') return [...ALL_PERMISSION_KEYS];
  const cfg = await getRbacConfig(eventId);
  const perms = new Set(cfg.rolePermissions[user.role] || []);
  const ov = cfg.userOverrides[user.id];
  if (ov) {
    for (const g of ov.grant) perms.add(g);
    for (const d of ov.deny) perms.delete(d);
  }
  return Array.from(perms);
}

export async function hasPermission(user, permKey, eventId) {
  if (!user) return false;
  if (user.role === 'super_admin') return true;
  const list = await resolveUserPermissions(user, eventId);
  return list.includes(permKey);
}

export async function requirePermission(req, permKey) {
  const user = requireAuth(req);
  const eventId = await getEventIdFromReq(req);
  const allowed = await hasPermission(user, permKey, eventId);
  if (!allowed) {
    throw new HttpError(403, `Permission denied: '${permKey}' is not granted to your account`);
  }
  return user;
}

export async function requireAnyPermission(req, permKeys) {
  const user = requireAuth(req);
  if (user.role === 'super_admin') return user;
  const eventId = await getEventIdFromReq(req);
  const granted = await resolveUserPermissions(user, eventId);
  const grantedSet = new Set(granted);
  if (permKeys.some((k) => grantedSet.has(k))) return user;
  throw new HttpError(403, `Permission denied: requires one of [${permKeys.join(', ')}]`);
}

export function registerRbacRoutes(router) {
  // Fetch full RBAC catalog, active role grants, and per-user overrides (Super Admin only)
  router.get('/api/v1/rbac', async (req) => {
    const user = requireAuth(req);
    if (user.role !== 'super_admin') {
      throw new HttpError(403, 'Only Super Admin can manage Roles & Permissions');
    }
    const eventId = await getEventIdFromReq(req);
    const cfg = await getRbacConfig(eventId);
    const users = await db
      .prepare('SELECT id, full_name, email, role_code, is_active FROM users ORDER BY full_name ASC')
      .all();

    return {
      roles: RBAC_ROLES,
      modules: PERMISSION_MODULES,
      allPermissionKeys: ALL_PERMISSION_KEYS,
      rolePermissions: cfg.rolePermissions,
      userOverrides: cfg.userOverrides,
      defaults: DEFAULT_ROLE_PERMISSIONS,
      users,
    };
  });

  // Update permissions for a specific role
  router.put('/api/v1/rbac/roles/:role', async (req) => {
    const actor = requireAuth(req);
    if (actor.role !== 'super_admin') {
      throw new HttpError(403, 'Only Super Admin can update role permissions');
    }
    const roleCode = asString(req.params.role, 'Role', { required: true, max: 40 });
    if (!ROLE_CODE_SET.has(roleCode)) throw new HttpError(400, 'Unknown role code');
    if (roleCode === 'super_admin') {
      throw new HttpError(400, 'Super Admin permissions are locked to full access');
    }

    const incoming = Array.isArray(req.body?.permissions) ? req.body.permissions : null;
    if (!incoming) throw new HttpError(400, 'permissions array is required');
    const clean = Array.from(new Set(incoming.filter((k) => ALL_PERM_SET.has(k) && k !== 'rbac.manage')));

    const eventId = await getEventIdFromReq(req);
    if (!eventId) throw new HttpError(404, 'No active event');

    const savedRoles = await readSettingJson(eventId, KEY_ROLE_PERMS, {});
    const before = savedRoles[roleCode] || DEFAULT_ROLE_PERMISSIONS[roleCode] || [];
    savedRoles[roleCode] = clean;
    await writeSettingJson(eventId, KEY_ROLE_PERMS, savedRoles);
    cacheInvalidatePrefix('rbac:');
    invalidateAllSessions();
    emitRealtime('rbac.updated', { role: roleCode }, { eventId, audience: 'all' });

    await logAudit({
      eventId,
      actor,
      action: 'rbac.role_updated',
      entityType: 'rbac_role',
      entityId: roleCode,
      before: { count: before.length },
      after: { count: clean.length, permissions: clean },
    });

    return { role: roleCode, permissions: clean };
  });

  // Update per-user permission overrides (grant / deny relative to user's role)
  router.put('/api/v1/rbac/users/:userId', async (req) => {
    const actor = requireAuth(req);
    if (actor.role !== 'super_admin') {
      throw new HttpError(403, 'Only Super Admin can update user permissions');
    }
    const target = await db.prepare('SELECT id, email, role_code FROM users WHERE id = ?').get(req.params.userId);
    if (!target) throw new HttpError(404, 'User not found');
    if (target.role_code === 'super_admin') {
      throw new HttpError(400, 'Super Admin accounts always have full access');
    }

    const grant = Array.from(new Set((Array.isArray(req.body?.grant) ? req.body.grant : []).filter((k) => ALL_PERM_SET.has(k) && k !== 'rbac.manage')));
    const deny = Array.from(new Set((Array.isArray(req.body?.deny) ? req.body.deny : []).filter((k) => ALL_PERM_SET.has(k))));
    const grantFiltered = grant.filter((k) => !deny.includes(k));

    const eventId = await getEventIdFromReq(req);
    if (!eventId) throw new HttpError(404, 'No active event');

    const savedUsers = await readSettingJson(eventId, KEY_USER_OVERRIDES, {});
    if (grantFiltered.length === 0 && deny.length === 0) {
      delete savedUsers[target.id];
    } else {
      savedUsers[target.id] = { grant: grantFiltered, deny };
    }
    await writeSettingJson(eventId, KEY_USER_OVERRIDES, savedUsers);
    cacheInvalidatePrefix('rbac:');
    invalidateUserSessions(target.id);
    emitRealtime('rbac.updated', { userId: target.id }, { eventId, userId: target.id });

    await logAudit({
      eventId,
      actor,
      action: 'rbac.user_override_updated',
      entityType: 'user',
      entityId: target.id,
      after: { email: target.email, grant: grantFiltered, deny },
    });

    return { userId: target.id, override: savedUsers[target.id] || { grant: [], deny: [] } };
  });

  // Reset all roles (or a single role) back to recommended defaults
  router.post('/api/v1/rbac/reset', async (req) => {
    const actor = requireAuth(req);
    if (actor.role !== 'super_admin') {
      throw new HttpError(403, 'Only Super Admin can reset RBAC permissions');
    }
    const eventId = await getEventIdFromReq(req);
    if (!eventId) throw new HttpError(404, 'No active event');

    const roleCode = req.body?.role ? asString(req.body.role, 'Role', { max: 40 }) : null;
    if (roleCode) {
      if (!ROLE_CODE_SET.has(roleCode) || roleCode === 'super_admin') {
        throw new HttpError(400, 'Invalid role to reset');
      }
      const savedRoles = await readSettingJson(eventId, KEY_ROLE_PERMS, {});
      delete savedRoles[roleCode];
      await writeSettingJson(eventId, KEY_ROLE_PERMS, savedRoles);
    } else {
      await writeSettingJson(eventId, KEY_ROLE_PERMS, {});
      await writeSettingJson(eventId, KEY_USER_OVERRIDES, {});
    }
    cacheInvalidatePrefix('rbac:');
    invalidateAllSessions();
    emitRealtime('rbac.updated', { role: roleCode || 'all' }, { eventId, audience: 'all' });

    await logAudit({
      eventId,
      actor,
      action: 'rbac.reset',
      entityType: 'rbac',
      entityId: roleCode || 'all',
    });

    return { ok: true, config: await getRbacConfig(eventId) };
  });
}
