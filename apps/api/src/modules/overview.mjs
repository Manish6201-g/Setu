import { db, getEventIdFromReq } from '../db.mjs';
import { requireRoles, newId, HttpError } from '../security.mjs';
import { asString } from '../validation.mjs';
import { ADMIN_ROLES, OFFICIAL_TRACKS, WINNER_STRUCTURE, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { getConnectedCount } from '../realtime.mjs';
import { cacheGet, cacheSet, cacheInvalidatePrefix } from '../cache.mjs';
import { requirePermission, requireAnyPermission } from '../rbac.mjs';

export function registerOverviewRoutes(router) {
  // Singleflight in-flight maps + stale-while-revalidate snapshot prevent cache stampedes
  const publicInFlight = new Map();
  const publicStale = new Map();
  const overviewInFlight = new Map();

  async function loadPublicEventPayload(requested, req) {
    const eventId = await getEventIdFromReq(req);
    if (!eventId) return { event: null, schedule: [], stats: {} };

    const [
      event,
      schedule,
      announcements,
      teamsRow,
      labsRow,
      seatsRow,
      settingRows,
    ] = await Promise.all([
      db.prepare('SELECT id, code, name, theme, organiser, venue, starts_at, ends_at, status FROM events WHERE id = ?').get(eventId),
      db.prepare('SELECT id, title, category, venue, day_label, starts_at, ends_at, description FROM schedule_items WHERE event_id = ? ORDER BY starts_at ASC').all(eventId),
      db.prepare(`SELECT id, title, message, priority, created_at FROM announcements WHERE event_id = ? AND audience IN ('all', 'participants') ORDER BY created_at DESC LIMIT 6`).all(eventId),
      db.prepare('SELECT COUNT(*) AS c FROM teams WHERE event_id = ?').get(eventId),
      db.prepare(`SELECT COUNT(*) AS c FROM labs WHERE event_id = ? AND status = 'active'`).get(eventId),
      db.prepare(`SELECT COALESCE(SUM(seat_capacity), 0) AS s FROM labs WHERE event_id = ? AND status = 'active'`).get(eventId),
      db.prepare(`SELECT key, value FROM event_settings WHERE event_id = ? AND key IN ('ui_theme', 'ui_palette')`).all(eventId),
    ]);
    const teamsCount = teamsRow?.c ?? 0;
    const labsCount = labsRow?.c ?? 0;
    const seatsTotal = seatsRow?.s ?? 0;
    const settingsMap = Object.fromEntries(settingRows.map((r) => [r.key, r.value]));
    const appearance = {
      theme: settingsMap.ui_theme === 'dark' ? 'dark' : 'light',
      palette: ['studio', 'gold', 'mono', 'pastel', 'ocean', 'sage'].includes(settingsMap.ui_palette) ? settingsMap.ui_palette : 'studio',
    };
    const payload = {
      event,
      schedule,
      announcements,
      tracks: OFFICIAL_TRACKS,
      winnerStructure: WINNER_STRUCTURE,
      appearance,
      stats: { teamsCount, labsCount, seatsTotal },
    };
    const fastKey = `public:${requested || 'active'}`;
    cacheSet(`public:${eventId}`, payload, 60_000);
    cacheSet(fastKey, payload, 60_000);
    publicStale.set(fastKey, payload);
    return payload;
  }

  // Public event info for landing page (cache-first + singleflight + stale-while-revalidate!)
  router.get('/api/v1/public/event', async (req) => {
    const requested = String(req.headers?.['x-event-id'] || req.query?.eventId || '').trim();
    const fastKey = `public:${requested || 'active'}`;
    const fastHit = cacheGet(fastKey);
    if (fastHit) return fastHit;

    // If a stale snapshot exists, return it IMMEDIATELY (0ms DB wait) and refresh once in background
    const stale = publicStale.get(fastKey);
    if (!publicInFlight.has(fastKey)) {
      const p = loadPublicEventPayload(requested, req).finally(() => publicInFlight.delete(fastKey));
      publicInFlight.set(fastKey, p);
      if (stale) p.catch(() => {});
    }
    if (stale) return stale;
    return publicInFlight.get(fastKey);
  });

  // Update global public + portal theme/palette (Admin only, stored in event_settings)
  router.put('/api/v1/event/appearance', async (req) => {
    const actor = await requirePermission(req, 'settings.appearance');
    const eventId = await getEventIdFromReq(req);
    if (!eventId) throw new HttpError(404, 'No active event');
    const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
    const paletteRaw = asString(req.body?.palette, 'Palette', { required: true, max: 20 }).toLowerCase();
    const allowedPalettes = new Set(['studio', 'gold', 'mono', 'pastel', 'ocean', 'sage']);
    if (!allowedPalettes.has(paletteRaw)) {
      throw new HttpError(400, 'Invalid palette');
    }

    const existingRows = await db.prepare(`SELECT id, key, value FROM event_settings WHERE event_id = ? AND key IN ('ui_theme', 'ui_palette')`).all(eventId);
    const byKey = new Map(existingRows.map((r) => [r.key, r]));
    const prevTheme = byKey.get('ui_theme')?.value || null;
    const prevPalette = byKey.get('ui_palette')?.value || null;
    if (prevTheme === theme && prevPalette === paletteRaw) {
      return { appearance: { theme, palette: paletteRaw }, unchanged: true };
    }

    const upsert = async (key, value) => {
      const existing = byKey.get(key);
      if (existing) {
        await db.prepare('UPDATE event_settings SET value = ? WHERE id = ?').run(value, existing.id);
      } else {
        await db.prepare('INSERT INTO event_settings (id, event_id, key, value) VALUES (?, ?, ?, ?)').run(newId(), eventId, key, value);
      }
    };
    await Promise.all([
      prevTheme !== theme ? upsert('ui_theme', theme) : Promise.resolve(),
      prevPalette !== paletteRaw ? upsert('ui_palette', paletteRaw) : Promise.resolve(),
    ]);
    cacheInvalidatePrefix('public:');
    publicStale.clear();

    await logAudit({
      eventId,
      actor,
      action: 'event.appearance_updated',
      entityType: 'event_settings',
      entityId: eventId,
      before: { theme: prevTheme, palette: prevPalette },
      after: { theme, palette: paletteRaw },
    });
    return { appearance: { theme, palette: paletteRaw } };
  });

  // List all event editions (multi-edition reuse via event_id boundary)
  router.get('/api/v1/events', async (req) => {
    await requireAnyPermission(req, ['overview.view', 'settings.appearance']);
    const events = await db.prepare('SELECT * FROM events ORDER BY created_at DESC').all();
    return { events };
  });

  // Create new event edition
  router.post('/api/v1/events', async (req) => {
    const actor = requireRoles(req, ADMIN_ROLES);
    const code = asString(req.body?.code, 'Event code', { required: true, max: 40 });
    const name = asString(req.body?.name, 'Event name', { required: true, max: 120 });
    const theme = asString(req.body?.theme, 'Theme', { max: 160 }) || 'CodeZen Flagship Hackathon';
    const organiser = asString(req.body?.organiser, 'Organiser', { max: 160 }) || 'CodeZen, CGC University Mohali';
    const venue = asString(req.body?.venue, 'Venue', { max: 160 }) || 'CGC University Mohali';
    const startsAt = asString(req.body?.startsAt, 'Start date', { required: true });
    const endsAt = asString(req.body?.endsAt, 'End date', { required: true });

    const existing = await db.prepare('SELECT id FROM events WHERE code = ?').get(code);
    if (existing) throw new HttpError(409, 'Event code already exists');

    const id = newId();
    await db.prepare(
      `INSERT INTO events (id, code, name, theme, organiser, venue, starts_at, ends_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'planned', ?)`
    ).run(id, code, name, theme, organiser, venue, startsAt, endsAt, nowIsoUtc());

    cacheInvalidatePrefix('public:');
    publicStale.clear();
    await logAudit({
      eventId: id,
      actor,
      action: 'event.created',
      entityType: 'event',
      entityId: id,
      after: { code, name },
    });
    return { status: 201, body: { id, code, name } };
  });

  // Update event settings
  router.patch('/api/v1/events/:id', async (req) => {
    const actor = requireRoles(req, ADMIN_ROLES);
    const ev = await db.prepare('SELECT * FROM events WHERE id = ?').get(req.params.id);
    if (!ev) throw new HttpError(404, 'Event not found');
    const name = asString(req.body?.name, 'Event name', { max: 120 }) || ev.name;
    const theme = asString(req.body?.theme, 'Theme', { max: 160 }) || ev.theme;
    const venue = asString(req.body?.venue, 'Venue', { max: 160 }) || ev.venue;
    const status = asString(req.body?.status, 'Status', { max: 30 }) || ev.status;

    await db.prepare('UPDATE events SET name = ?, theme = ?, venue = ?, status = ? WHERE id = ?').run(
      name, theme, venue, status, ev.id
    );
    cacheInvalidatePrefix('public:');
    cacheInvalidatePrefix('overview:');
    publicStale.clear();
    await logAudit({
      eventId: ev.id,
      actor,
      action: 'event.updated',
      entityType: 'event',
      entityId: ev.id,
      after: { name, theme, venue, status },
    });
    return { ok: true };
  });

  // Command Centre live DB-backed overview metrics (Admin & Leadership)
  // Short 10s cache + singleflight + parallel Promise.all queries cuts cross-region latency sharply
  router.get('/api/v1/overview', async (req) => {
    await requirePermission(req, 'overview.view');
    const eventId = await getEventIdFromReq(req);
    if (!eventId) throw new HttpError(404, 'No active event');

    const cacheKey = `overview:${eventId}`;
    const hit = cacheGet(cacheKey);
    if (hit) {
      return { ...hit, connectedClients: getConnectedCount() };
    }
    if (overviewInFlight.has(cacheKey)) {
      const data = await overviewInFlight.get(cacheKey);
      return { ...data, connectedClients: getConnectedCount() };
    }

    const loadOverview = async () => {
      const longOutThreshold = new Date(Date.now() - 45 * 60 * 1000).toISOString();
      const [
        event,
        pStats,
        tStats,
        allocatedRow,
        labStats,
        coordStats,
        evalStats,
        volStats,
        labs,
        recentMovements,
        longOutAlerts,
        recentAudit,
      ] = await Promise.all([
        db.prepare('SELECT * FROM events WHERE id = ?').get(eventId),
        db.prepare(`
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN verified = 1 THEN 1 ELSE 0 END) AS verified,
            SUM(CASE WHEN checked_in = 1 THEN 1 ELSE 0 END) AS checked_in,
            SUM(CASE WHEN movement_state = 'IN' THEN 1 ELSE 0 END) AS inside_lab,
            SUM(CASE WHEN movement_state = 'OUT' THEN 1 ELSE 0 END) AS outside_lab
          FROM participants WHERE event_id = ?
        `).get(eventId),
        db.prepare(`
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN submission_status = 'submitted' THEN 1 ELSE 0 END) AS submitted
          FROM teams WHERE event_id = ?
        `).get(eventId),
        db.prepare(`SELECT COUNT(*) AS c FROM lab_allocations WHERE event_id = ? AND is_active = 1`).get(eventId),
        db.prepare(`
          SELECT
            COUNT(*) AS total_labs,
            COALESCE(SUM(seat_capacity), 0) AS total_seats,
            COALESCE((SELECT SUM(seats_used) FROM lab_allocations WHERE event_id = ? AND is_active = 1), 0) AS allocated_seats
          FROM labs WHERE event_id = ? AND status = 'active'
        `).get(eventId, eventId),
        db.prepare(`
          SELECT
            COUNT(*) AS total_assignments,
            SUM(CASE WHEN status = 'active' THEN 1 ELSE 0 END) AS active_shifts,
            COUNT(DISTINCT lab_id) AS labs_covered
          FROM coordinator_lab_assignments WHERE event_id = ? AND status != 'cancelled'
        `).get(eventId),
        db.prepare(`
          SELECT
            (SELECT COUNT(*) FROM judge_team_assignments WHERE event_id = ?) AS assigned_pairs,
            (SELECT COUNT(*) FROM evaluations WHERE event_id = ? AND status = 'submitted') AS submitted_evals,
            (SELECT COUNT(*) FROM evaluations WHERE event_id = ? AND status = 'draft') AS draft_evals,
            (SELECT COUNT(*) FROM judges WHERE event_id = ?) AS total_judges
        `).get(eventId, eventId, eventId, eventId),
        db.prepare(`
          SELECT
            COUNT(*) AS total,
            SUM(CASE WHEN attendance_status = 'present' THEN 1 ELSE 0 END) AS present
          FROM volunteers WHERE event_id = ?
        `).get(eventId),
        db.prepare(`
          SELECT l.id, l.code, l.name, l.building, l.floor, l.seat_capacity, l.status,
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
          FROM labs l WHERE l.event_id = ? ORDER BY l.code ASC
        `).all(eventId),
        db.prepare(`
          SELECT m.*, p.full_name AS participant_name, p.registration_code, t.name AS team_name, l.code AS lab_code
          FROM movement_logs m
          JOIN participants p ON p.id = m.participant_id
          JOIN teams t ON t.id = m.team_id
          JOIN labs l ON l.id = m.lab_id
          WHERE m.event_id = ?
          ORDER BY m.recorded_at DESC LIMIT 12
        `).all(eventId),
        db.prepare(`
          SELECT p.id, p.full_name, p.registration_code, p.last_movement_at, t.name AS team_name, l.code AS lab_code
          FROM participants p
          JOIN team_members tm ON tm.participant_id = p.id AND tm.is_active = 1
          JOIN teams t ON t.id = tm.team_id
          LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
          LEFT JOIN labs l ON l.id = la.lab_id
          WHERE p.event_id = ? AND p.movement_state = 'OUT' AND p.last_movement_at < ?
          ORDER BY p.last_movement_at ASC LIMIT 20
        `).all(eventId, longOutThreshold),
        db.prepare(`
          SELECT id, actor_name, actor_role, action, entity_type, reason, recorded_at
          FROM audit_logs WHERE event_id = ? ORDER BY recorded_at DESC LIMIT 10
        `).all(eventId),
      ]);

      const payload = {
        event,
        participants: pStats,
        teams: { ...tStats, allocated: allocatedRow?.c ?? 0 },
        labs: labStats,
        coordinators: coordStats,
        evaluations: evalStats,
        volunteers: volStats,
        labBreakdown: labs,
        recentMovements,
        longOutAlerts,
        recentAudit,
      };
      cacheSet(cacheKey, payload, 10_000);
      return payload;
    };

    const p = loadOverview().finally(() => overviewInFlight.delete(cacheKey));
    overviewInFlight.set(cacheKey, p);
    const data = await p;
    return { ...data, connectedClients: getConnectedCount() };
  });
}
