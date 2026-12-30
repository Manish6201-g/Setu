import { db, getEventIdFromReq } from '../db.mjs';
import { requireAuth, requireRoles, newId, HttpError } from '../security.mjs';
import { asString, asEnum } from '../validation.mjs';
import { ADMIN_ROLES, OPS_ROLES, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { emitRealtime } from '../realtime.mjs';
import { cacheInvalidatePrefix } from '../cache.mjs';
import { hasPermission, requirePermission, requireAnyPermission } from '../rbac.mjs';

export function registerOperationsRoutes(router) {
  // Schedule
  router.get('/api/v1/schedule', async (req) => {
    const eventId = await getEventIdFromReq(req);
    const items = await db.prepare('SELECT * FROM schedule_items WHERE event_id = ? ORDER BY starts_at ASC').all(eventId);
    return { schedule: items };
  });

  router.post('/api/v1/schedule', async (req) => {
    const actor = await requirePermission(req, 'schedule.manage');
    const eventId = await getEventIdFromReq(req);
    const title = asString(req.body?.title, 'Title', { required: true, max: 140 });
    const category = asString(req.body?.category, 'Category', { required: true, max: 60 });
    const venue = asString(req.body?.venue, 'Venue', { required: true, max: 120 });
    const dayLabel = asString(req.body?.dayLabel, 'Day', { required: true, max: 30 });
    const startsAt = asString(req.body?.startsAt, 'Start time', { required: true });
    const endsAt = asString(req.body?.endsAt, 'End time', { required: true });
    const description = asString(req.body?.description, 'Description', { max: 500 });
    const id = newId();
    await db.prepare(
      `INSERT INTO schedule_items (id, event_id, title, category, venue, day_label, starts_at, ends_at, description)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, eventId, title, category, venue, dayLabel, startsAt, endsAt, description);
    cacheInvalidatePrefix('public:');
    await logAudit({ eventId, actor, action: 'schedule.created', entityType: 'schedule_item', entityId: id, after: { title, venue } });
    return { status: 201, body: { id } };
  });

  // Volunteers (standalone — Departments & Tasks removed per scope change)
  router.get('/api/v1/volunteers', async (req) => {
    const user = await requireAnyPermission(req, ['volunteers.view', 'volunteers.manage']);
    const eventId = await getEventIdFromReq(req);
    const canSeeEmergency = ADMIN_ROLES.has(user.role) || await hasPermission(user, 'volunteers.manage', eventId);
    const rows = await db.prepare('SELECT * FROM volunteers WHERE event_id = ? ORDER BY volunteer_code ASC').all(eventId);
    return {
      volunteers: rows.map((v) => ({
        ...v,
        emergency_contact: canSeeEmergency ? v.emergency_contact : 'Restricted',
      })),
    };
  });

  router.post('/api/v1/volunteers', async (req) => {
    const actor = await requirePermission(req, 'volunteers.manage');
    const eventId = await getEventIdFromReq(req);
    const teamGroup = asString(req.body?.teamGroup, 'Team / Group', { max: 80 }) || 'Operations';
    const fullName = asString(req.body?.fullName, 'Full name', { required: true, max: 120 });
    const responsibility = asString(req.body?.responsibility, 'Responsibility', { required: true, max: 160 });
    const shiftLabel = asString(req.body?.shiftLabel, 'Shift', { required: true, max: 80 });
    const supervisor = asString(req.body?.supervisor, 'Supervisor', { required: true, max: 120 });
    const emergencyContact = asString(req.body?.emergencyContact, 'Emergency contact', { max: 40 });

    const count = (await db.prepare('SELECT COUNT(*) AS c FROM volunteers WHERE event_id = ?').get(eventId)).c;
    const code = `CZ-VL-${String(count + 1).padStart(3, '0')}`;
    const id = newId();
    await db.prepare(
      `INSERT INTO volunteers (id, event_id, volunteer_code, team_group, full_name, responsibility, shift_label, supervisor, attendance_status, emergency_contact)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?)`
    ).run(id, eventId, code, teamGroup, fullName, responsibility, shiftLabel, supervisor, emergencyContact);
    await logAudit({ eventId, actor, action: 'volunteer.created', entityType: 'volunteer', entityId: id, after: { code, fullName, teamGroup } });
    return { status: 201, body: { id, volunteerCode: code } };
  });

  router.patch('/api/v1/volunteers/:id', async (req) => {
    const actor = await requirePermission(req, 'volunteers.manage');
    const eventId = await getEventIdFromReq(req);
    const status = asEnum(req.body?.attendanceStatus, 'Attendance status', ['scheduled', 'present', 'absent', 'completed']);
    const existing = await db.prepare('SELECT id, attendance_status FROM volunteers WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!existing) throw new HttpError(404, 'Volunteer not found');
    if (existing.attendance_status === status) return { ok: true, unchanged: true };
    await db.prepare('UPDATE volunteers SET attendance_status = ? WHERE id = ? AND event_id = ?').run(status, req.params.id, eventId);
    await logAudit({ eventId, actor, action: 'volunteer.attendance_updated', entityType: 'volunteer', entityId: req.params.id, before: { status: existing.attendance_status }, after: { status } });
    return { ok: true };
  });

  // Announcements (targeted audience + real-time scoped push)
  router.get('/api/v1/announcements', async (req) => {
    const user = requireAuth(req);
    const eventId = await getEventIdFromReq(req);
    let audienceFilter = `('all')`;
    if (ADMIN_ROLES.has(user.role) || await hasPermission(user, 'announcements.manage', eventId)) {
      return { announcements: await db.prepare('SELECT * FROM announcements WHERE event_id = ? ORDER BY created_at DESC LIMIT 50').all(eventId) };
    }
    if (user.role === 'lab_coordinator' || user.role === 'checkin_coordinator') audienceFilter = `('all', 'coordinators')`;
    else if (user.role === 'judge') audienceFilter = `('all', 'judges')`;
    else if (['participant', 'team_leader'].includes(user.role)) audienceFilter = `('all', 'participants')`;
    return {
      announcements: await db.prepare(`SELECT * FROM announcements WHERE event_id = ? AND audience IN ${audienceFilter} ORDER BY created_at DESC LIMIT 30`).all(eventId),
    };
  });

  router.post('/api/v1/announcements', async (req) => {
    const actor = await requirePermission(req, 'announcements.manage');
    const eventId = await getEventIdFromReq(req);
    const title = asString(req.body?.title, 'Title', { required: true, max: 140 });
    const message = asString(req.body?.message, 'Message', { required: true, max: 1000 });
    const audience = asEnum(req.body?.audience || 'all', 'Audience', ['all', 'participants', 'coordinators', 'judges']);
    const priority = asEnum(req.body?.priority || 'normal', 'Priority', ['normal', 'important', 'urgent']);
    const id = newId();
    await db.prepare(
      `INSERT INTO announcements (id, event_id, title, message, audience, priority, created_by, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, eventId, title, message, audience, priority, actor.fullName, nowIsoUtc());
    cacheInvalidatePrefix('public:');
    await logAudit({ eventId, actor, action: 'announcement.published', entityType: 'announcement', entityId: id, after: { title, audience, priority } });
    emitRealtime('announcement.published', { id, title, message, audience, priority }, { eventId, audience });
    return { status: 201, body: { id } };
  });
}
