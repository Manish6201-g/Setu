import { db, getEventIdFromReq, runTx } from '../db.mjs';
import {
  requireAuth,
  requireRoles,
  isAdmin,
  newId,
  HttpError,
} from '../security.mjs';
import { asString, asEmail, asUrl } from '../validation.mjs';
import { ADMIN_ROLES, CHECKIN_ROLES, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { emitRealtime } from '../realtime.mjs';

export function registerParticipantRoutes(router) {
  // List participants (Admin / Check-in coordinator only; never expose full list to participants/judges)
  router.get('/api/v1/participants', async (req) => {
    requireRoles(req, CHECKIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const q = (req.query?.q || '').trim().toLowerCase();
    const status = req.query?.status || '';

    let sql = `
      SELECT p.*,
        t.id AS team_id, t.team_code, t.name AS team_name, t.track,
        tm.is_leader,
        l.id AS lab_id, l.code AS lab_code, l.name AS lab_name, l.building, l.floor
      FROM participants p
      LEFT JOIN team_members tm ON tm.participant_id = p.id AND tm.is_active = 1
      LEFT JOIN teams t ON t.id = tm.team_id
      LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
      LEFT JOIN labs l ON l.id = la.lab_id
      WHERE p.event_id = ?
    `;
    const params = [eventId];
    if (q) {
      sql += ` AND (LOWER(p.full_name) LIKE ? OR LOWER(p.registration_code) LIKE ? OR LOWER(p.email) LIKE ? OR LOWER(COALESCE(t.name,'')) LIKE ? OR LOWER(COALESCE(p.qr_token,'')) LIKE ?)`;
      const like = `%${q}%`;
      params.push(like, like, like, like, like);
    }
    if (status === 'verified') sql += ' AND p.verified = 1';
    if (status === 'checked_in') sql += ' AND p.checked_in = 1';
    if (status === 'pending') sql += ' AND p.checked_in = 0';
    if (status === 'in') sql += ` AND p.movement_state = 'IN'`;
    if (status === 'out') sql += ` AND p.movement_state = 'OUT'`;

    const limit = Math.min(500, Math.max(1, Number(req.query?.limit) || 200));
    const offset = Math.max(0, Number(req.query?.offset) || 0);
    const totalSql = `
      SELECT COUNT(*) AS c
      FROM participants p
      LEFT JOIN team_members tm ON tm.participant_id = p.id AND tm.is_active = 1
      LEFT JOIN teams t ON t.id = tm.team_id
      WHERE p.event_id = ?
      ${q ? ` AND (LOWER(p.full_name) LIKE ? OR LOWER(p.registration_code) LIKE ? OR LOWER(p.email) LIKE ? OR LOWER(COALESCE(t.name,'')) LIKE ? OR LOWER(COALESCE(p.qr_token,'')) LIKE ?)` : ''}
      ${status === 'verified' ? ' AND p.verified = 1' : ''}
      ${status === 'checked_in' ? ' AND p.checked_in = 1' : ''}
      ${status === 'pending' ? ' AND p.checked_in = 0' : ''}
      ${status === 'in' ? ` AND p.movement_state = 'IN'` : ''}
      ${status === 'out' ? ` AND p.movement_state = 'OUT'` : ''}
    `;
    const total = db.prepare(totalSql).get(...params).c;

    sql += ' ORDER BY p.registration_code ASC LIMIT ? OFFSET ?';
    return { participants: db.prepare(sql).all(...params, limit, offset), total, limit, offset };
  });

  // Admin: create participant
  router.post('/api/v1/participants', async (req) => {
    const actor = requireRoles(req, ADMIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const fullName = asString(req.body?.fullName, 'Full name', { required: true, max: 120 });
    const email = asEmail(req.body?.email);
    const phone = asString(req.body?.phone, 'Phone', { max: 30 });
    const college = asString(req.body?.college, 'College', { max: 160 }) || 'CGC University Mohali';
    const branch = asString(req.body?.branch, 'Branch', { max: 80 });
    const yearOfStudy = asString(req.body?.yearOfStudy, 'Year', { max: 30 });
    const dietaryPref = asString(req.body?.dietaryPref, 'Dietary preference', { max: 40 }) || 'Veg';
    const teamId = asString(req.body?.teamId, 'Team ID', { max: 80 });
    const verified = req.body?.verified ? 1 : 0;

    const result = runTx(() => {
      const count = db.prepare('SELECT COUNT(*) AS c FROM participants WHERE event_id = ?').get(eventId).c;
      const regCode = `SH27-P${String(count + 101).padStart(4, '0')}`;
      const qrToken = `SH27:${regCode}:${newId().slice(0, 8).toUpperCase()}`;
      const id = newId();
      const ts = nowIsoUtc();

      db.prepare(
        `INSERT INTO participants
          (id, event_id, registration_code, full_name, email, phone, college, branch, year_of_study, dietary_pref, verified, checked_in, movement_state, qr_token, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 'NOT_CHECKED_IN', ?, ?)`
      ).run(id, eventId, regCode, fullName, email, phone, college, branch, yearOfStudy, dietaryPref, verified, qrToken, ts);

      if (teamId) {
        const team = db.prepare('SELECT id FROM teams WHERE id = ? AND event_id = ?').get(teamId, eventId);
        if (!team) throw new HttpError(404, 'Team not found');

        // Consistency & capacity check if team is ALREADY allocated to a lab!
        const activeAlloc = db.prepare('SELECT * FROM lab_allocations WHERE team_id = ? AND is_active = 1').get(teamId);
        if (activeAlloc) {
          const lab = db.prepare('SELECT * FROM labs WHERE id = ?').get(activeAlloc.lab_id);
          const usedSeats = db.prepare('SELECT COALESCE(SUM(seats_used),0) AS s FROM lab_allocations WHERE lab_id = ? AND is_active = 1').get(lab.id).s;
          if (usedSeats + 1 > lab.seat_capacity) {
            throw new HttpError(
              409,
              `Cannot add member: team's assigned lab (${lab.code}) has no spare seats (${usedSeats}/${lab.seat_capacity}). Reallocate the team first.`
            );
          }
          db.prepare('UPDATE lab_allocations SET seats_used = seats_used + 1 WHERE id = ?').run(activeAlloc.id);
        }

        db.prepare(
          `INSERT INTO team_members (id, team_id, participant_id, is_leader, is_active, joined_at)
           VALUES (?, ?, ?, 0, 1, ?)`
        ).run(newId(), teamId, id, ts);
      }

      logAudit({
        eventId,
        actor,
        action: 'participant.created',
        entityType: 'participant',
        entityId: id,
        after: { regCode, fullName, teamId },
      });

      return { id, registrationCode: regCode, qrToken };
    });

    return { status: 201, body: result };
  });

  // Verify or update participant
  router.patch('/api/v1/participants/:id', async (req) => {
    const actor = requireRoles(req, CHECKIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const p = db.prepare('SELECT * FROM participants WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!p) throw new HttpError(404, 'Participant not found');

    const verified = req.body?.verified != null ? (req.body.verified ? 1 : 0) : p.verified;
    db.prepare('UPDATE participants SET verified = ? WHERE id = ?').run(verified, p.id);
    logAudit({
      eventId,
      actor,
      action: 'participant.verified_updated',
      entityType: 'participant',
      entityId: p.id,
      before: { verified: p.verified },
      after: { verified },
    });
    return { ok: true, verified: Boolean(verified) };
  });

  // Check-in a participant by ID, registration code, or QR token
  router.post('/api/v1/checkin', async (req) => {
    const actor = requireRoles(req, CHECKIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const lookup = asString(req.body?.code || req.body?.participantId || req.body?.qrToken, 'Code or participant ID', { required: true });
    const checkpoint = asString(req.body?.checkpoint, 'Checkpoint', { max: 80 }) || 'Main Registration Desk';

    const result = runTx(() => {
      const p = db
        .prepare(
          `SELECT * FROM participants
           WHERE event_id = ? AND (id = ? OR LOWER(registration_code) = LOWER(?) OR qr_token = ?)`
        )
        .get(eventId, lookup, lookup, lookup);
      if (!p) throw new HttpError(404, 'No participant found matching that ID or QR code');
      if (p.checked_in) throw new HttpError(409, `${p.full_name} (${p.registration_code}) is already checked in`);

      const ts = nowIsoUtc();
      db.prepare(
        `UPDATE participants SET verified = 1, checked_in = 1, checked_in_at = ?, movement_state = 'IN', last_movement_at = ?
         WHERE id = ?`
      ).run(ts, ts, p.id);

      db.prepare(
        `INSERT INTO checkin_logs (id, event_id, participant_id, actor_id, actor_name, checkpoint, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      ).run(newId(), eventId, p.id, actor.id, actor.fullName, checkpoint, ts);

      const team = db.prepare(`
        SELECT t.id, t.team_code, t.name, l.code AS lab_code, l.name AS lab_name, l.building, l.floor
        FROM team_members tm
        JOIN teams t ON t.id = tm.team_id
        LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
        LEFT JOIN labs l ON l.id = la.lab_id
        WHERE tm.participant_id = ? AND tm.is_active = 1
      `).get(p.id);

      logAudit({
        eventId,
        actor,
        action: 'participant.checked_in',
        entityType: 'participant',
        entityId: p.id,
        after: { regCode: p.registration_code, checkpoint },
      });

      return {
        participant: { ...p, verified: 1, checked_in: 1, checked_in_at: ts, movement_state: 'IN' },
        team: team || null,
      };
    });

    emitRealtime(
      'participant.checked_in',
      {
        participantId: result.participant.id,
        registrationCode: result.participant.registration_code,
        fullName: result.participant.full_name,
        teamName: result.team?.name || null,
      },
      { eventId, labId: result.team?.lab_code ? undefined : null }
    );
    return result;
  });

  // Check-in entire team at once
  router.post('/api/v1/checkin/team/:teamId', async (req) => {
    const actor = requireRoles(req, CHECKIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const checkpoint = asString(req.body?.checkpoint, 'Checkpoint', { max: 80 }) || 'Main Registration Desk';

    const checkedInIds = runTx(() => {
      const members = db.prepare(`
        SELECT p.* FROM team_members tm
        JOIN participants p ON p.id = tm.participant_id
        WHERE tm.team_id = ? AND tm.is_active = 1 AND p.event_id = ?
      `).all(req.params.teamId, eventId);
      if (members.length === 0) throw new HttpError(404, 'Team has no active members');

      const ts = nowIsoUtc();
      const updated = [];
      for (const m of members) {
        if (m.checked_in) continue;
        db.prepare(
          `UPDATE participants SET verified = 1, checked_in = 1, checked_in_at = ?, movement_state = 'IN', last_movement_at = ?
           WHERE id = ?`
        ).run(ts, ts, m.id);
        db.prepare(
          `INSERT INTO checkin_logs (id, event_id, participant_id, actor_id, actor_name, checkpoint, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`
        ).run(newId(), eventId, m.id, actor.id, actor.fullName, checkpoint, ts);
        updated.push(m.id);
      }

      logAudit({
        eventId,
        actor,
        action: 'team.checked_in',
        entityType: 'team',
        entityId: req.params.teamId,
        after: { checkedInCount: updated.length, checkpoint },
      });
      return updated;
    });

    emitRealtime('participant.checked_in', { teamId: req.params.teamId, count: checkedInIds.length }, { eventId });
    return { ok: true, checkedInCount: checkedInIds.length };
  });

  // List teams with member counts, IN/OUT counts, and active lab allocation
  router.get('/api/v1/teams', async (req) => {
    requireRoles(req, CHECKIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const teams = db.prepare(`
      SELECT t.*,
        (SELECT COUNT(*) FROM team_members tm WHERE tm.team_id = t.id AND tm.is_active = 1) AS member_count,
        (SELECT COUNT(*) FROM team_members tm JOIN participants p ON p.id = tm.participant_id WHERE tm.team_id = t.id AND tm.is_active = 1 AND p.checked_in = 1) AS checked_in_count,
        (SELECT COUNT(*) FROM team_members tm JOIN participants p ON p.id = tm.participant_id WHERE tm.team_id = t.id AND tm.is_active = 1 AND p.movement_state = 'IN') AS in_count,
        (SELECT COUNT(*) FROM team_members tm JOIN participants p ON p.id = tm.participant_id WHERE tm.team_id = t.id AND tm.is_active = 1 AND p.movement_state = 'OUT') AS out_count,
        la.id AS allocation_id, la.lab_id, la.allocated_at,
        l.code AS lab_code, l.name AS lab_name, l.building, l.floor
      FROM teams t
      LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
      LEFT JOIN labs l ON l.id = la.lab_id
      WHERE t.event_id = ?
      ORDER BY t.team_code ASC
    `).all(eventId);

    // Attach active members list
    const memberStmt = db.prepare(`
      SELECT p.id, p.registration_code, p.full_name, p.email, p.college, p.verified, p.checked_in, p.movement_state, p.qr_token, tm.is_leader
      FROM team_members tm
      JOIN participants p ON p.id = tm.participant_id
      WHERE tm.team_id = ? AND tm.is_active = 1
      ORDER BY tm.is_leader DESC, p.registration_code ASC
    `);
    const enriched = teams.map((t) => ({ ...t, members: memberStmt.all(t.id) }));
    return { teams: enriched };
  });

  // Create team
  router.post('/api/v1/teams', async (req) => {
    const actor = requireRoles(req, ADMIN_ROLES);
    const eventId = getEventIdFromReq(req);
    const name = asString(req.body?.name, 'Team name', { required: true, max: 120 });
    const track = asString(req.body?.track, 'Track', { max: 80 }) || 'Artificial Intelligence & Emerging Technologies';
    const projectTitle = asString(req.body?.projectTitle, 'Project title', { max: 160 });
    const problemStatement = asString(req.body?.problemStatement, 'Problem statement', { max: 1000 });

    const count = db.prepare('SELECT COUNT(*) AS c FROM teams WHERE event_id = ?').get(eventId).c;
    const teamCode = `SH27-T${String(count + 1).padStart(3, '0')}`;
    const id = newId();
    db.prepare(
      `INSERT INTO teams (id, event_id, team_code, name, track, project_title, problem_statement, submission_status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?)`
    ).run(id, eventId, teamCode, name, track, projectTitle, problemStatement, nowIsoUtc());

    logAudit({ eventId, actor, action: 'team.created', entityType: 'team', entityId: id, after: { teamCode, name } });
    return { status: 201, body: { id, teamCode, name } };
  });

  // Participant Venue-Only endpoint (NO team roster, NO judge/coordinator/admin data, NO Realtime)
  // Identity is taken strictly from the authenticated session; client-supplied IDs are ignored.
  router.get('/api/v1/my/venue', async (req) => {
    const user = requireAuth(req);
    const eventId = getEventIdFromReq(req);
    const p = db.prepare(
      'SELECT id, registration_code, full_name FROM participants WHERE user_id = ? AND event_id = ?'
    ).get(user.id, eventId);
    if (!p && !isAdmin(user)) {
      throw new HttpError(404, 'No participant record linked to this account');
    }
    const participant = p || db.prepare(
      'SELECT id, registration_code, full_name FROM participants WHERE event_id = ? ORDER BY registration_code ASC LIMIT 1'
    ).get(eventId);
    if (!participant) {
      return {
        assigned: false,
        message: 'Venue not assigned yet',
        venue: null,
      };
    }

    const row = db.prepare(`
      SELECT l.code AS lab_code, l.name AS lab_name, l.building, l.floor, l.venue_description, la.allocated_at
      FROM team_members tm
      JOIN lab_allocations la ON la.team_id = tm.team_id AND la.is_active = 1
      JOIN labs l ON l.id = la.lab_id
      WHERE tm.participant_id = ? AND tm.is_active = 1
      LIMIT 1
    `).get(participant.id);

    if (!row) {
      return {
        assigned: false,
        message: 'Venue not assigned yet',
        venue: null,
      };
    }

    return {
      assigned: true,
      message: null,
      venue: {
        labCode: row.lab_code,
        labName: row.lab_name,
        building: row.building,
        floor: row.floor,
        locationInstructions: row.venue_description || null,
        allocatedAt: row.allocated_at,
      },
    };
  });

  // Legacy /api/v1/my/participant — locked to venue-only for participants (no team-wide/marks/movement leaks)
  router.get('/api/v1/my/participant', async (req) => {
    const user = requireAuth(req);
    const eventId = getEventIdFromReq(req);
    const p = db.prepare('SELECT id, registration_code, full_name FROM participants WHERE user_id = ? AND event_id = ?').get(user.id, eventId);
    if (!p && !isAdmin(user)) {
      throw new HttpError(404, 'No participant record linked to this account');
    }
    const participant = p || db.prepare('SELECT id, registration_code, full_name FROM participants WHERE event_id = ? ORDER BY registration_code ASC LIMIT 1').get(eventId);
    if (!participant) return { assigned: false, message: 'Venue not assigned yet', venue: null };

    const row = db.prepare(`
      SELECT l.code AS lab_code, l.name AS lab_name, l.building, l.floor, l.venue_description, la.allocated_at
      FROM team_members tm
      JOIN lab_allocations la ON la.team_id = tm.team_id AND la.is_active = 1
      JOIN labs l ON l.id = la.lab_id
      WHERE tm.participant_id = ? AND tm.is_active = 1
      LIMIT 1
    `).get(participant.id);

    if (!row) return { assigned: false, message: 'Venue not assigned yet', venue: null };
    return {
      assigned: true,
      message: null,
      venue: {
        labCode: row.lab_code,
        labName: row.lab_name,
        building: row.building,
        floor: row.floor,
        locationInstructions: row.venue_description || null,
        allocatedAt: row.allocated_at,
      },
    };
  });

  // Participant Portal: submit or update own team's project details
  router.put('/api/v1/my/project', async (req) => {
    const user = requireAuth(req);
    const eventId = getEventIdFromReq(req);
    const p = db.prepare('SELECT * FROM participants WHERE user_id = ? AND event_id = ?').get(user.id, eventId);
    if (!p) throw new HttpError(403, 'Only participants can update their team submission');
    const tm = db.prepare('SELECT team_id FROM team_members WHERE participant_id = ? AND is_active = 1').get(p.id);
    if (!tm) throw new HttpError(400, 'You are not assigned to a team yet');

    const projectTitle = asString(req.body?.projectTitle, 'Project title', { required: true, max: 160 });
    const problemStatement = asString(req.body?.problemStatement, 'Problem statement', { required: true, max: 1200 });
    const abstractText = asString(req.body?.abstractText, 'Abstract', { max: 2500 });
    const techStack = asString(req.body?.techStack, 'Tech stack', { max: 300 });
    const repoUrl = asUrl(req.body?.repoUrl, 'Repository URL');
    const demoUrl = asUrl(req.body?.demoUrl, 'Demo URL');
    const slidesUrl = asUrl(req.body?.slidesUrl, 'Presentation URL');
    const status = req.body?.submit ? 'submitted' : 'draft';

    db.prepare(
      `UPDATE teams
       SET project_title = ?, problem_statement = ?, abstract_text = ?, tech_stack = ?,
           repo_url = ?, demo_url = ?, slides_url = ?, submission_status = ?,
           submitted_at = CASE WHEN ? = 'submitted' THEN ? ELSE submitted_at END
       WHERE id = ? AND event_id = ?`
    ).run(
      projectTitle, problemStatement, abstractText, techStack,
      repoUrl, demoUrl, slidesUrl, status,
      status, nowIsoUtc(),
      tm.team_id, eventId
    );

    logAudit({
      eventId,
      actor: user,
      action: status === 'submitted' ? 'project.submitted' : 'project.draft_saved',
      entityType: 'team',
      entityId: tm.team_id,
      after: { projectTitle, status },
    });
    return { ok: true, status };
  });
}
