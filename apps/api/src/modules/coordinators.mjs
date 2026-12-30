import { db, getEventIdFromReq, runTx } from '../db.mjs';
import {
  requireAuth,
  requireRoles,
  isAdmin,
  newId,
  HttpError,
  getCoordinatorAssignments,
} from '../security.mjs';
import { asString, asEnum } from '../validation.mjs';
import { ADMIN_ROLES, MOVEMENT_REASONS, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { emitRealtime, refreshCoordinatorScope } from '../realtime.mjs';
import { getRbacConfig, hasPermission, requirePermission, requireAnyPermission } from '../rbac.mjs';

function hasOverlap(aStart, aEnd, bStart, bEnd) {
  return new Date(aStart).getTime() < new Date(bEnd).getTime() && new Date(bStart).getTime() < new Date(aEnd).getTime();
}

export function registerCoordinatorRoutes(router) {
  // Admin: list all coordinator accounts (both Lab & Check-in coordinators)
  router.get('/api/v1/coordinators', async (req) => {
    await requireAnyPermission(req, ['coordinators.view', 'coordinators.assign', 'volunteers.view', 'volunteers.manage']);
    const eventId = await getEventIdFromReq(req);
    const users = await db
      .prepare(
        `SELECT u.id, u.full_name, u.email, u.phone, u.role_code, u.is_active, u.last_login_at,
                COALESCE((
                  SELECT COUNT(*) FROM coordinator_lab_assignments ca
                  WHERE ca.coordinator_id = u.id AND ca.event_id = ? AND ca.status != 'cancelled'
                ), 0) AS assignment_count
         FROM users u
         WHERE u.role_code IN ('lab_coordinator', 'checkin_coordinator')
         ORDER BY u.role_code ASC, u.full_name ASC`
      )
      .all(eventId);
    return { coordinators: users };
  });

  // Admin: list coordinator lab assignments (with live lab occupancy)
  router.get('/api/v1/coordinator-assignments', async (req) => {
    const user = requireAuth(req);
    const eventId = await getEventIdFromReq(req);
    if (isAdmin(user) || await hasPermission(user, 'coordinators.view', eventId) || await hasPermission(user, 'coordinators.assign', eventId)) {
      const rows = await db.prepare(`
        SELECT ca.*, u.full_name AS coordinator_name, u.email AS coordinator_email,
          l.code AS lab_code, l.name AS lab_name, l.building, l.floor, l.seat_capacity
        FROM coordinator_lab_assignments ca
        JOIN users u ON u.id = ca.coordinator_id
        JOIN labs l ON l.id = ca.lab_id
        WHERE ca.event_id = ?
        ORDER BY ca.start_time ASC
      `).all(eventId);
      return { assignments: rows };
    }
    if (user.role === 'lab_coordinator') {
      return { assignments: await getCoordinatorAssignments(user.id, eventId) };
    }
    throw new HttpError(403, 'Access denied');
  });

  // Admin: create coordinator lab assignment (detects overlapping shifts!)
  router.post('/api/v1/coordinator-assignments', async (req) => {
    const actor = await requirePermission(req, 'coordinators.assign');
    const eventId = await getEventIdFromReq(req);
    const coordinatorId = asString(req.body?.coordinatorId, 'Coordinator', { required: true });
    const labId = asString(req.body?.labId, 'Lab', { required: true });
    const dutyDate = asString(req.body?.dutyDate, 'Duty date', { required: true, max: 40 });
    const shiftLabel = asString(req.body?.shiftLabel, 'Shift label', { required: true, max: 80 });
    const reportingTime = asString(req.body?.reportingTime, 'Reporting time', { required: true, max: 40 });
    const startTime = asString(req.body?.startTime, 'Start time', { required: true });
    const endTime = asString(req.body?.endTime, 'End time', { required: true });
    const status = asEnum(req.body?.status || 'active', 'Status', ['active', 'upcoming', 'completed', 'cancelled']);

    if (new Date(endTime).getTime() <= new Date(startTime).getTime()) {
      throw new HttpError(400, 'End time must be after start time');
    }

    const coord = await db.prepare(`SELECT * FROM users WHERE id = ? AND role_code = 'lab_coordinator'`).get(coordinatorId);
    if (!coord) throw new HttpError(404, 'Coordinator account not found');
    const lab = await db.prepare('SELECT * FROM labs WHERE id = ? AND event_id = ?').get(labId, eventId);
    if (!lab) throw new HttpError(404, 'Lab not found');

    const existing = await db.prepare(
      `SELECT * FROM coordinator_lab_assignments WHERE event_id = ? AND coordinator_id = ? AND status != 'cancelled'`
    ).all(eventId, coordinatorId);
    const conflict = existing.find((e) => hasOverlap(e.start_time, e.end_time, startTime, endTime));
    if (conflict && !req.body?.allowOverlap) {
      throw new HttpError(
        409,
        `Shift conflict: ${coord.full_name} already has shift '${conflict.shift_label}' (${conflict.venue}) overlapping this time window.`
      );
    }

    const count = (await db.prepare('SELECT COUNT(*) AS c FROM coordinator_lab_assignments WHERE event_id = ?').get(eventId)).c;
    const coordCode = `CZ-CO-${String(count + 1).padStart(3, '0')}`;
    const id = newId();
    const venue = `${lab.building}, ${lab.floor} (${lab.code})`;

    await db.prepare(
      `INSERT INTO coordinator_lab_assignments
        (id, event_id, coordinator_id, coordinator_code, lab_id, venue, duty_date, shift_label, reporting_time, start_time, end_time, status, is_extended, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).run(id, eventId, coordinatorId, coordCode, labId, venue, dutyDate, shiftLabel, reportingTime, startTime, endTime, status, nowIsoUtc());

    await refreshCoordinatorScope(coordinatorId, eventId);
    await logAudit({
      eventId,
      actor,
      action: 'coordinator.lab_assigned',
      entityType: 'coordinator_lab_assignment',
      entityId: id,
      after: { coordinatorName: coord.full_name, labCode: lab.code, shiftLabel, dutyDate, status },
    });
    emitRealtime(
      'coordinator.lab_assigned',
      { assignmentId: id, labCode: lab.code, shiftLabel, venue },
      { eventId, userId: coordinatorId, labId }
    );

    return { status: 201, body: { id, coordinatorCode: coordCode, venue, conflictWarning: Boolean(conflict) } };
  });

  // Admin: update assignment status (activate, extend, cancel)
  router.patch('/api/v1/coordinator-assignments/:id', async (req) => {
    const actor = await requirePermission(req, 'coordinators.assign');
    const eventId = await getEventIdFromReq(req);
    const row = await db.prepare('SELECT * FROM coordinator_lab_assignments WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!row) throw new HttpError(404, 'Assignment not found');

    const status = req.body?.status ? asEnum(req.body.status, 'Status', ['active', 'upcoming', 'completed', 'cancelled']) : row.status;
    const isExtended = req.body?.isExtended != null ? (req.body.isExtended ? 1 : 0) : row.is_extended;
    if (status === row.status && isExtended === row.is_extended) {
      return { ok: true, unchanged: true };
    }
    await db.prepare('UPDATE coordinator_lab_assignments SET status = ?, is_extended = ? WHERE id = ?').run(status, isExtended, row.id);
    await refreshCoordinatorScope(row.coordinator_id, eventId);

    await logAudit({
      eventId,
      actor,
      action: 'coordinator.assignment_updated',
      entityType: 'coordinator_lab_assignment',
      entityId: row.id,
      before: { status: row.status, is_extended: row.is_extended },
      after: { status, is_extended: isExtended },
    });
    return { ok: true };
  });

  // Coordinator Personal Dashboard (strictly scoped to assigned lab(s)!)
  router.get('/api/v1/my/coordinator', async (req) => {
    const user = requireAuth(req);
    if (user.role !== 'lab_coordinator' && !isAdmin(user)) {
      throw new HttpError(403, 'Coordinator access required');
    }
    const eventId = await getEventIdFromReq(req);
    let assignments = await getCoordinatorAssignments(user.id, eventId);
    if (assignments.length === 0 && isAdmin(user)) {
      assignments = await db.prepare(`
        SELECT ca.*, l.code AS lab_code, l.name AS lab_name, l.building, l.floor, l.seat_capacity
        FROM coordinator_lab_assignments ca
        JOIN labs l ON l.id = ca.lab_id
        WHERE ca.event_id = ? AND ca.status != 'cancelled'
        ORDER BY ca.status = 'active' DESC, ca.start_time ASC LIMIT 5
      `).all(eventId);
    }

    const activeAssignment =
      assignments.find((a) => a.id === req.query?.assignmentId) ||
      assignments.find((a) => a.status === 'active') ||
      assignments[0] ||
      null;

    if (!activeAssignment) {
      return { assignments: [], activeAssignment: null, labStats: null, participants: [], teams: [], history: [], notifications: [] };
    }

    const labId = activeAssignment.lab_id;

    // Fetch ONLY participants whose team has an active allocation in THIS assigned lab
    const participants = await db.prepare(`
      SELECT p.id, p.registration_code, p.full_name, p.college, p.verified, p.checked_in,
        p.movement_state, p.last_movement_at, p.qr_token,
        t.id AS team_id, t.team_code, t.name AS team_name, tm.is_leader
      FROM lab_allocations la
      JOIN teams t ON t.id = la.team_id
      JOIN team_members tm ON tm.team_id = t.id AND tm.is_active = 1
      JOIN participants p ON p.id = tm.participant_id
      WHERE la.event_id = ? AND la.lab_id = ? AND la.is_active = 1
      ORDER BY t.team_code ASC, tm.is_leader DESC, p.full_name ASC
    `).all(eventId, labId);

    // Per-team live IN/OUT summary (Critical rule: 5-member team with 2 OUT shows 3 IN / 2 OUT!)
    const teamMap = new Map();
    for (const p of participants) {
      if (!teamMap.has(p.team_id)) {
        teamMap.set(p.team_id, { teamId: p.team_id, teamCode: p.team_code, teamName: p.team_name, total: 0, checkedIn: 0, inCount: 0, outCount: 0 });
      }
      const tm = teamMap.get(p.team_id);
      tm.total += 1;
      if (p.checked_in) tm.checkedIn += 1;
      if (p.movement_state === 'IN') tm.inCount += 1;
      if (p.movement_state === 'OUT') tm.outCount += 1;
    }

    const inCount = participants.filter((p) => p.movement_state === 'IN').length;
    const outCount = participants.filter((p) => p.movement_state === 'OUT').length;
    const checkedInCount = participants.filter((p) => p.checked_in).length;

    const history = await db.prepare(`
      SELECT m.*, p.full_name AS participant_name, p.registration_code, t.name AS team_name, l.code AS lab_code
      FROM movement_logs m
      JOIN participants p ON p.id = m.participant_id
      JOIN teams t ON t.id = m.team_id
      JOIN labs l ON l.id = m.lab_id
      WHERE m.event_id = ? AND m.lab_id = ?
      ORDER BY m.recorded_at DESC LIMIT 80
    `).all(eventId, labId);

    const notifications = await db.prepare(
      `SELECT * FROM announcements WHERE event_id = ? AND audience IN ('all', 'coordinators') ORDER BY created_at DESC LIMIT 10`
    ).all(eventId);

    return {
      assignments,
      activeAssignment,
      labStats: {
        capacity: activeAssignment.seat_capacity,
        allocatedSeats: participants.length,
        checkedInCount,
        inCount,
        outCount,
      },
      teams: Array.from(teamMap.values()),
      participants,
      history,
      notifications,
    };
  });

  // Record LAB-ONLY Participant OUT / IN movement (strictly enforced!)
  router.post('/api/v1/movements', async (req) => {
    const actor = requireAuth(req);
    if (actor.role !== 'lab_coordinator' && !isAdmin(actor)) {
      throw new HttpError(403, 'Only authorised Lab Coordinators or Event Admins can record lab movement');
    }
    const eventId = await getEventIdFromReq(req);
    const lookup = asString(req.body?.participantId || req.body?.code || req.body?.qrToken, 'Participant ID or QR code', { required: true });
    const direction = asEnum(req.body?.direction, 'Direction', ['IN', 'OUT']);
    const reason = direction === 'OUT'
      ? asEnum(req.body?.reason, 'Reason', MOVEMENT_REASONS, { required: true })
      : asString(req.body?.reason, 'Reason', { max: 80 }) || 'Returned to lab';
    const remarks = asString(req.body?.remarks, 'Remarks', { max: 300 });
    const assignmentId = asString(req.body?.assignmentId, 'Assignment ID', { max: 80 });

    const result = await runTx(async () => {
      const p = await db
        .prepare(
          `SELECT * FROM participants
           WHERE event_id = ? AND (id = ? OR LOWER(registration_code) = LOWER(?) OR qr_token = ?)`
        )
        .get(eventId, lookup, lookup, lookup);
      if (!p) throw new HttpError(404, 'Participant not found');

      if (!p.checked_in) {
        throw new HttpError(409, `${p.full_name} has not checked in yet. Movement is only allowed for checked-in participants.`);
      }

      const teamAlloc = await db.prepare(`
        SELECT t.id AS team_id, t.team_code, t.name AS team_name, la.lab_id, l.code AS lab_code, l.name AS lab_name
        FROM team_members tm
        JOIN teams t ON t.id = tm.team_id
        JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
        JOIN labs l ON l.id = la.lab_id
        WHERE tm.participant_id = ? AND tm.is_active = 1 AND t.event_id = ?
      `).get(p.id, eventId);

      if (!teamAlloc) {
        throw new HttpError(409, `${p.full_name}'s team does not have an active lab allocation.`);
      }

      let activeAssign = null;
      if (actor.role === 'lab_coordinator') {
        activeAssign = await db.prepare(`
          SELECT * FROM coordinator_lab_assignments
          WHERE event_id = ? AND coordinator_id = ? AND lab_id = ?
            AND (status = 'active' OR is_extended = 1)
          LIMIT 1
        `).get(eventId, actor.id, teamAlloc.lab_id);
        if (!activeAssign) {
          throw new HttpError(
            403,
            `Scope violation: You are not assigned an active duty shift for ${teamAlloc.lab_code}. ${p.full_name} belongs to ${teamAlloc.lab_code}.`
          );
        }
      } else if (assignmentId) {
        activeAssign = (await db.prepare('SELECT * FROM coordinator_lab_assignments WHERE id = ?').get(assignmentId)) || null;
      }

      if (direction === 'OUT' && p.movement_state !== 'IN') {
        throw new HttpError(409, `Invalid transition: ${p.full_name} is already marked OUT of ${teamAlloc.lab_code}.`);
      }
      if (direction === 'IN' && p.movement_state !== 'OUT') {
        throw new HttpError(409, `Invalid transition: ${p.full_name} is already marked IN inside ${teamAlloc.lab_code}.`);
      }

      const ts = nowIsoUtc();
      const logId = newId();
      await db.prepare('UPDATE participants SET movement_state = ?, last_movement_at = ? WHERE id = ?').run(direction, ts, p.id);

      await db.prepare(
        `INSERT INTO movement_logs
          (id, event_id, participant_id, team_id, lab_id, coordinator_assignment_id, actor_id, actor_name, direction, reason, remarks, is_correction, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).run(logId, eventId, p.id, teamAlloc.team_id, teamAlloc.lab_id, activeAssign?.id || null, actor.id, actor.fullName, direction, reason, remarks, ts);

      await logAudit({
        eventId,
        actor,
        action: direction === 'OUT' ? 'participant.marked_out' : 'participant.marked_in',
        entityType: 'movement_log',
        entityId: logId,
        after: { regCode: p.registration_code, teamCode: teamAlloc.team_code, labCode: teamAlloc.lab_code, direction, reason, remarks },
      });

      return {
        id: logId,
        participantId: p.id,
        participantName: p.full_name,
        registrationCode: p.registration_code,
        teamId: teamAlloc.team_id,
        teamName: teamAlloc.team_name,
        labId: teamAlloc.lab_id,
        labCode: teamAlloc.lab_code,
        direction,
        reason,
        remarks,
        recordedAt: ts,
      };
    });

    emitRealtime(
      result.direction === 'OUT' ? 'participant.marked_out' : 'participant.marked_in',
      result,
      { eventId, labId: result.labId }
    );
    emitRealtime('lab.occupancy_updated', { labId: result.labId, labCode: result.labCode }, { eventId, labId: result.labId });
    return { status: 201, body: result };
  });

  // List movement logs (Admin: all labs; Coordinator: strictly assigned labs only!)
  router.get('/api/v1/movements', async (req) => {
    const user = requireAuth(req);
    const eventId = await getEventIdFromReq(req);
    const labId = req.query?.labId || '';
    const direction = req.query?.direction || '';

    const rbacCfg = await getRbacConfig(eventId);
    const hasExplicitMoveGrant = Boolean(rbacCfg.userOverrides[user.id]?.grant?.includes('movement.view'));
    const canViewAllMovements = isAdmin(user) || await hasPermission(user, 'movement.correct', eventId) || hasExplicitMoveGrant || (user.role !== 'lab_coordinator' && await hasPermission(user, 'movement.view', eventId));
    if (canViewAllMovements) {
      let sql = `
        SELECT m.*, p.full_name AS participant_name, p.registration_code, t.team_code, t.name AS team_name, l.code AS lab_code
        FROM movement_logs m
        JOIN participants p ON p.id = m.participant_id
        JOIN teams t ON t.id = m.team_id
        JOIN labs l ON l.id = m.lab_id
        WHERE m.event_id = ?
      `;
      const params = [eventId];
      if (labId) { sql += ' AND m.lab_id = ?'; params.push(labId); }
      if (direction) { sql += ' AND m.direction = ?'; params.push(direction); }
      sql += ' ORDER BY m.recorded_at DESC LIMIT 300';
      return { movements: await db.prepare(sql).all(...params) };
    }

    if (user.role === 'lab_coordinator') {
      const assignedLabIds = (await getCoordinatorAssignments(user.id, eventId)).map((a) => a.lab_id);
      if (assignedLabIds.length === 0) return { movements: [] };
      const placeholders = assignedLabIds.map(() => '?').join(',');
      const rows = await db.prepare(`
        SELECT m.*, p.full_name AS participant_name, p.registration_code, t.team_code, t.name AS team_name, l.code AS lab_code
        FROM movement_logs m
        JOIN participants p ON p.id = m.participant_id
        JOIN teams t ON t.id = m.team_id
        JOIN labs l ON l.id = m.lab_id
        WHERE m.event_id = ? AND m.lab_id IN (${placeholders})
        ORDER BY m.recorded_at DESC LIMIT 200
      `).all(eventId, ...assignedLabIds);
      return { movements: rows };
    }

    throw new HttpError(403, 'Access denied');
  });

  // Supervisor-approved movement correction (append-only: NEVER overwrites original record!)
  router.post('/api/v1/movements/:id/correct', async (req) => {
    const actor = await requirePermission(req, 'movement.correct');
    const eventId = await getEventIdFromReq(req);
    const orig = await db.prepare('SELECT * FROM movement_logs WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!orig) throw new HttpError(404, 'Movement log not found');

    const newDirection = asEnum(req.body?.direction, 'Corrected direction', ['IN', 'OUT']);
    const reason = asString(req.body?.reason, 'Correction reason', { required: true, min: 5, max: 300 });
    const remarks = asString(req.body?.remarks, 'Remarks', { max: 300 });

    const correctionId = newId();
    const ts = nowIsoUtc();
    await runTx(async () => {
      await db.prepare('UPDATE participants SET movement_state = ?, last_movement_at = ? WHERE id = ?').run(
        newDirection, ts, orig.participant_id
      );
      await db.prepare(
        `INSERT INTO movement_logs
          (id, event_id, participant_id, team_id, lab_id, coordinator_assignment_id, actor_id, actor_name, direction, reason, remarks, is_correction, corrects_log_id, approved_by, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(
        correctionId, eventId, orig.participant_id, orig.team_id, orig.lab_id,
        orig.coordinator_assignment_id, actor.id, actor.fullName, newDirection,
        reason, remarks || `Supervisor correction of log ${orig.id.slice(0, 8)}`,
        orig.id, actor.fullName, ts
      );
      await logAudit({
        eventId,
        actor,
        action: 'movement.corrected',
        entityType: 'movement_log',
        entityId: correctionId,
        before: { originalLogId: orig.id, direction: orig.direction },
        after: { direction: newDirection },
        reason,
      });
    });
    emitRealtime('lab.occupancy_updated', { labId: orig.lab_id }, { eventId, labId: orig.lab_id });
    return { status: 201, body: { id: correctionId, correctsLogId: orig.id, direction: newDirection } };
  });
}
