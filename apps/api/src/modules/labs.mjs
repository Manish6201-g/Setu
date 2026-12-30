import { db, getEventIdFromReq, runTx } from '../db.mjs';
import { requireRoles, newId, HttpError } from '../security.mjs';
import { asString, asNumber, asEnum } from '../validation.mjs';
import { ADMIN_ROLES, CHECKIN_ROLES, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { emitRealtime } from '../realtime.mjs';
import { cacheInvalidatePrefix } from '../cache.mjs';
import { requirePermission, requireAnyPermission } from '../rbac.mjs';

export function registerLabRoutes(router) {
  // List labs with derived live allocated seats, team count, IN/OUT participant counts
  router.get('/api/v1/labs', async (req) => {
    await requireAnyPermission(req, ['labs.view', 'labs.manage', 'labs.allocate', 'checkin.access', 'checkin.scan', 'coordinators.view', 'coordinators.assign', 'judges.view', 'judges.manage']);
    const eventId = await getEventIdFromReq(req);
    const labs = await db.prepare(`
      SELECT l.*,
        COALESCE((SELECT SUM(la.seats_used) FROM lab_allocations la WHERE la.lab_id = l.id AND la.is_active = 1), 0) AS allocated_seats,
        COALESCE((SELECT COUNT(*) FROM lab_allocations la WHERE la.lab_id = l.id AND la.is_active = 1), 0) AS teams_count,
        COALESCE((
          SELECT COUNT(DISTINCT tm.participant_id)
          FROM lab_allocations la
          JOIN team_members tm ON tm.team_id = la.team_id AND tm.is_active = 1
          JOIN participants p ON p.id = tm.participant_id
          WHERE la.lab_id = l.id AND la.is_active = 1 AND p.movement_state = 'IN'
        ), 0) AS in_count,
        COALESCE((
          SELECT COUNT(DISTINCT tm.participant_id)
          FROM lab_allocations la
          JOIN team_members tm ON tm.team_id = la.team_id AND tm.is_active = 1
          JOIN participants p ON p.id = tm.participant_id
          WHERE la.lab_id = l.id AND la.is_active = 1 AND p.movement_state = 'OUT'
        ), 0) AS out_count
      FROM labs l
      WHERE l.event_id = ?
      ORDER BY l.code ASC
    `).all(eventId);
    return { labs };
  });

  // Create lab (Admin)
  router.post('/api/v1/labs', async (req) => {
    const actor = await requirePermission(req, 'labs.manage');
    const eventId = await getEventIdFromReq(req);
    const code = asString(req.body?.code, 'Lab code', { required: true, max: 30 }).toUpperCase();
    const name = asString(req.body?.name, 'Lab name', { required: true, max: 120 });
    const building = asString(req.body?.building, 'Building', { required: true, max: 80 });
    const floor = asString(req.body?.floor, 'Floor', { required: true, max: 40 });
    const venueDescription = asString(req.body?.venueDescription, 'Venue description', { max: 300 });
    const seatCapacity = asNumber(req.body?.seatCapacity, 'Seat capacity', { required: true, integer: true, min: 1, max: 1000 });
    const status = asEnum(req.body?.status || 'active', 'Status', ['active', 'maintenance', 'closed']);

    const dup = await db.prepare('SELECT id FROM labs WHERE event_id = ? AND code = ?').get(eventId, code);
    if (dup) throw new HttpError(409, `Lab ${code} already exists in this event`);

    const id = newId();
    await db.prepare(
      `INSERT INTO labs (id, event_id, code, name, building, floor, venue_description, seat_capacity, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, eventId, code, name, building, floor, venueDescription, seatCapacity, status);

    cacheInvalidatePrefix('public:');
    await logAudit({ eventId, actor, action: 'lab.created', entityType: 'lab', entityId: id, after: { code, name, seatCapacity } });
    return { status: 201, body: { id, code, name, seatCapacity } };
  });

  // Update lab capacity / status (prevents shrinking below currently allocated seats!)
  router.patch('/api/v1/labs/:id', async (req) => {
    const actor = await requirePermission(req, 'labs.manage');
    const eventId = await getEventIdFromReq(req);
    const lab = await db.prepare('SELECT * FROM labs WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!lab) throw new HttpError(404, 'Lab not found');

    const name = asString(req.body?.name, 'Lab name', { max: 120 }) || lab.name;
    const building = asString(req.body?.building, 'Building', { max: 80 }) || lab.building;
    const floor = asString(req.body?.floor, 'Floor', { max: 40 }) || lab.floor;
    const seatCapacity = asNumber(req.body?.seatCapacity, 'Seat capacity', { integer: true, min: 1, max: 1000 }) ?? lab.seat_capacity;
    const status = req.body?.status ? asEnum(req.body.status, 'Status', ['active', 'maintenance', 'closed']) : lab.status;

    const allocated = (await db.prepare('SELECT COALESCE(SUM(seats_used),0) AS s FROM lab_allocations WHERE lab_id = ? AND is_active = 1').get(lab.id)).s;
    if (seatCapacity < allocated) {
      throw new HttpError(409, `Cannot reduce capacity to ${seatCapacity}; ${allocated} seats are currently allocated`);
    }

    await db.prepare('UPDATE labs SET name = ?, building = ?, floor = ?, seat_capacity = ?, status = ? WHERE id = ?').run(
      name, building, floor, seatCapacity, status, lab.id
    );
    cacheInvalidatePrefix('venue:');
    cacheInvalidatePrefix('public:');
    await logAudit({
      eventId,
      actor,
      action: 'lab.updated',
      entityType: 'lab',
      entityId: lab.id,
      before: { seat_capacity: lab.seat_capacity, status: lab.status },
      after: { seat_capacity: seatCapacity, status },
    });
    return { ok: true };
  });

  // Transactional TEAM-WISE lab allocation (enforces seat capacity & preserves reassignment history!)
  router.post('/api/v1/lab-allocations', async (req) => {
    const actor = await requirePermission(req, 'labs.allocate');
    const eventId = await getEventIdFromReq(req);
    const teamId = asString(req.body?.teamId, 'Team ID', { required: true });
    const labId = asString(req.body?.labId, 'Lab ID', { required: true });
    const reason = asString(req.body?.reason, 'Reason', { max: 300 }) || 'Initial team check-in allocation';

    const allocation = await runTx(async () => {
      const team = await db.prepare('SELECT * FROM teams WHERE id = ? AND event_id = ?').get(teamId, eventId);
      if (!team) throw new HttpError(404, 'Team not found');

      const lab = await db.prepare('SELECT * FROM labs WHERE id = ? AND event_id = ?').get(labId, eventId);
      if (!lab) throw new HttpError(404, 'Lab not found');
      if (lab.status !== 'active') throw new HttpError(409, `Lab ${lab.code} is currently '${lab.status}'`);

      const seatCount = (await db.prepare('SELECT COUNT(*) AS c FROM team_members WHERE team_id = ? AND is_active = 1').get(teamId)).c;
      if (seatCount === 0) throw new HttpError(400, 'Team has no active members to allocate');

      const existingActive = await db.prepare('SELECT * FROM lab_allocations WHERE event_id = ? AND team_id = ? AND is_active = 1').get(eventId, teamId);
      if (existingActive && existingActive.lab_id === labId) {
        throw new HttpError(409, `Team ${team.name} is already allocated to ${lab.code}`);
      }

      // Compute used seats inside the atomic transaction (prevents race/over-allocation!)
      const usedSeats = (await db.prepare(
        'SELECT COALESCE(SUM(seats_used), 0) AS s FROM lab_allocations WHERE event_id = ? AND lab_id = ? AND is_active = 1'
      ).get(eventId, labId)).s;

      if (usedSeats + seatCount > lab.seat_capacity) {
        throw new HttpError(
          409,
          `Insufficient seats in ${lab.code}: needs ${seatCount} seats for team '${team.name}', only ${lab.seat_capacity - usedSeats} available (${usedSeats}/${lab.seat_capacity} used)`
        );
      }

      const ts = nowIsoUtc();
      let previousLabId = null;
      if (existingActive) {
        if (!ADMIN_ROLES.has(actor.role)) {
          throw new HttpError(403, 'Reallocating a team to a different lab requires Event Admin permission');
        }
        previousLabId = existingActive.lab_id;
        await db.prepare('UPDATE lab_allocations SET is_active = 0, released_at = ? WHERE id = ?').run(ts, existingActive.id);
      }

      const allocId = newId();
      await db.prepare(
        `INSERT INTO lab_allocations (id, event_id, team_id, lab_id, seats_used, is_active, allocated_by, reason, allocated_at)
         VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?)`
      ).run(allocId, eventId, teamId, labId, seatCount, actor.fullName, reason, ts);

      await logAudit({
        eventId,
        actor,
        action: existingActive ? 'team.lab_reallocated' : 'team.lab_allocated',
        entityType: 'lab_allocation',
        entityId: allocId,
        before: existingActive ? { labId: existingActive.lab_id, seatsUsed: existingActive.seats_used } : null,
        after: { teamCode: team.team_code, teamName: team.name, labCode: lab.code, seatsUsed: seatCount },
        reason,
      });

      return {
        id: allocId,
        teamId,
        teamName: team.name,
        teamCode: team.team_code,
        labId,
        labCode: lab.code,
        labName: lab.name,
        building: lab.building,
        floor: lab.floor,
        seatsUsed: seatCount,
        previousLabId,
        remainingSeats: lab.seat_capacity - (usedSeats + seatCount),
      };
    });

    cacheInvalidatePrefix('venue:');
    emitRealtime(
      'team.lab_allocated',
      {
        teamId: allocation.teamId,
        teamName: allocation.teamName,
        labId: allocation.labId,
        labCode: allocation.labCode,
        seatsUsed: allocation.seatsUsed,
      },
      { eventId, labId: allocation.labId }
    );
    emitRealtime('lab.occupancy_updated', { labId: allocation.labId, labCode: allocation.labCode }, { eventId, labId: allocation.labId });
    if (allocation.previousLabId) {
      emitRealtime('lab.occupancy_updated', { labId: allocation.previousLabId }, { eventId, labId: allocation.previousLabId });
    }
    return { status: 201, body: allocation };
  });

  // View allocation history (including released reallocations)
  router.get('/api/v1/lab-allocations/history', async (req) => {
    await requireAnyPermission(req, ['labs.view', 'labs.manage', 'labs.allocate']);
    const eventId = await getEventIdFromReq(req);
    const rows = await db.prepare(`
      SELECT la.*, t.team_code, t.name AS team_name, l.code AS lab_code, l.name AS lab_name
      FROM lab_allocations la
      JOIN teams t ON t.id = la.team_id
      JOIN labs l ON l.id = la.lab_id
      WHERE la.event_id = ?
      ORDER BY la.allocated_at DESC LIMIT 200
    `).all(eventId);
    return { history: rows };
  });
}
