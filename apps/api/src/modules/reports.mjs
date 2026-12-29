import { db, getEventIdFromReq } from '../db.mjs';
import { requireRoles, csvCell, HttpError } from '../security.mjs';
import { ADMIN_ROLES, OFFICIAL_TRACKS, formatIst } from '../config.mjs';
import { sendCsv } from '../router.mjs';
import { requirePermission } from '../rbac.mjs';

export function registerReportRoutes(router) {
  // Audit logs (Admin only)
  router.get('/api/v1/audit-logs', async (req) => {
    await requirePermission(req, 'audit.view');
    const eventId = await getEventIdFromReq(req);
    const action = (req.query?.action || '').trim();
    let sql = 'SELECT * FROM audit_logs WHERE event_id = ?';
    const params = [eventId];
    if (action) {
      sql += ' AND action LIKE ?';
      params.push(`%${action}%`);
    }
    const limit = Math.min(200, Math.max(1, Number(req.query?.limit) || 100));
    const offset = Math.max(0, Number(req.query?.offset) || 0);
    const total = (await db.prepare(sql.replace('SELECT *', 'SELECT COUNT(*) AS c')).get(...params)).c;
    sql += ' ORDER BY recorded_at DESC LIMIT ? OFFSET ?';
    params.push(limit, offset);
    return { logs: await db.prepare(sql).all(...params), pagination: { total, limit, offset } };
  });

  // CSV Exports (formula-injection safe!)
  router.get('/api/v1/reports/export/:type', async (req, res) => {
    await requirePermission(req, 'reports.export');
    const eventId = await getEventIdFromReq(req);
    const type = req.params.type;
    let headers = [];
    let rows = [];

    if (type === 'participants') {
      headers = ['Registration Code', 'Full Name', 'Email', 'Phone', 'College', 'Team', 'Lab', 'Verified', 'Checked In', 'Movement State', 'Check-in Time (IST)'];
      const data = await db.prepare(`
        SELECT p.*, t.name AS team_name, l.code AS lab_code
        FROM participants p
        LEFT JOIN team_members tm ON tm.participant_id = p.id AND tm.is_active = 1
        LEFT JOIN teams t ON t.id = tm.team_id
        LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
        LEFT JOIN labs l ON l.id = la.lab_id
        WHERE p.event_id = ? ORDER BY p.registration_code ASC
      `).all(eventId);
      rows = data.map((r) => [
        r.registration_code, r.full_name, r.email, r.phone, r.college,
        r.team_name || '', r.lab_code || '', r.verified ? 'Yes' : 'No',
        r.checked_in ? 'Yes' : 'No', r.movement_state, formatIst(r.checked_in_at),
      ]);
    } else if (type === 'movements') {
      headers = ['Recorded At (IST)', 'Recorded At (UTC)', 'Participant', 'Reg Code', 'Team', 'Lab', 'Direction', 'Reason', 'Remarks', 'Actor', 'Correction'];
      const data = await db.prepare(`
        SELECT m.*, p.full_name, p.registration_code, t.name AS team_name, l.code AS lab_code
        FROM movement_logs m
        JOIN participants p ON p.id = m.participant_id
        JOIN teams t ON t.id = m.team_id
        JOIN labs l ON l.id = m.lab_id
        WHERE m.event_id = ? ORDER BY m.recorded_at DESC
      `).all(eventId);
      rows = data.map((r) => [
        formatIst(r.recorded_at), r.recorded_at, r.full_name, r.registration_code,
        r.team_name, r.lab_code, r.direction, r.reason || '', r.remarks || '',
        r.actor_name, r.is_correction ? 'YES' : 'NO',
      ]);
    } else if (type === 'evaluations') {
      headers = ['Team Code', 'Team Name', 'Track', 'Project Title', 'Judge Code', 'Judge Name', 'Status', 'Total Score', 'Rubric Version', 'Submitted At (IST)', 'Feedback'];
      const data = await db.prepare(`
        SELECT e.*, t.team_code, t.name AS team_name, t.track, t.project_title,
          j.judge_code, u.full_name AS judge_name, rv.version AS rubric_version
        FROM evaluations e
        JOIN teams t ON t.id = e.team_id
        JOIN judges j ON j.id = e.judge_id
        JOIN users u ON u.id = j.user_id
        JOIN rubric_versions rv ON rv.id = e.rubric_version_id
        WHERE e.event_id = ? ORDER BY t.team_code ASC, e.total_score DESC
      `).all(eventId);
      rows = data.map((r) => [
        r.team_code, r.team_name, r.track, r.project_title || '',
        r.judge_code, r.judge_name, r.status, r.total_score, `v${r.rubric_version}`,
        formatIst(r.submitted_at), r.overall_feedback || '',
      ]);
    } else if (type === 'labs') {
      headers = ['Lab Code', 'Lab Name', 'Building', 'Floor', 'Seat Capacity', 'Allocated Seats', 'Available Seats', 'Teams', 'IN Now', 'OUT Now', 'Status'];
      const data = await db.prepare(`
        SELECT l.*,
          COALESCE((SELECT SUM(la.seats_used) FROM lab_allocations la WHERE la.lab_id = l.id AND la.is_active = 1), 0) AS allocated_seats,
          COALESCE((SELECT COUNT(*) FROM lab_allocations la WHERE la.lab_id = l.id AND la.is_active = 1), 0) AS teams_count,
          COALESCE((SELECT COUNT(DISTINCT tm.participant_id) FROM lab_allocations la JOIN team_members tm ON tm.team_id = la.team_id AND tm.is_active = 1 JOIN participants p ON p.id = tm.participant_id WHERE la.lab_id = l.id AND la.is_active = 1 AND p.movement_state = 'IN'), 0) AS in_count,
          COALESCE((SELECT COUNT(DISTINCT tm.participant_id) FROM lab_allocations la JOIN team_members tm ON tm.team_id = la.team_id AND tm.is_active = 1 JOIN participants p ON p.id = tm.participant_id WHERE la.lab_id = l.id AND la.is_active = 1 AND p.movement_state = 'OUT'), 0) AS out_count
        FROM labs l WHERE l.event_id = ? ORDER BY l.code ASC
      `).all(eventId);
      rows = data.map((r) => [
        r.code, r.name, r.building, r.floor, r.seat_capacity, r.allocated_seats,
        r.seat_capacity - r.allocated_seats, r.teams_count, r.in_count, r.out_count, r.status,
      ]);
    } else if (type === 'winners') {
      headers = ['Category', 'Award / Track', 'Team Code', 'Team Name', 'Project Title', 'Judges', 'Avg Score', 'Weighted Avg'];
      const evalRows = await db.prepare(`
        SELECT e.team_id, e.total_score, j.weight AS judge_weight,
          t.team_code, t.name AS team_name, t.track, t.project_title
        FROM evaluations e
        JOIN teams t ON t.id = e.team_id
        JOIN judges j ON j.id = e.judge_id
        WHERE e.event_id = ? AND e.status = 'submitted'
      `).all(eventId);
      const agg = new Map();
      for (const r of evalRows) {
        if (!agg.has(r.team_id)) {
          agg.set(r.team_id, {
            teamCode: r.team_code, teamName: r.team_name, track: r.track, projectTitle: r.project_title || '',
            judgeCount: 0, sumScore: 0, weightedSum: 0, weightTotal: 0,
          });
        }
        const a = agg.get(r.team_id);
        const w = r.judge_weight || 1;
        a.judgeCount += 1; a.sumScore += r.total_score; a.weightedSum += r.total_score * w; a.weightTotal += w;
      }
      const ranked = Array.from(agg.values())
        .map((a) => ({
          ...a,
          avgScore: Number((a.sumScore / a.judgeCount).toFixed(2)),
          weightedAvg: Number((a.weightedSum / a.weightTotal).toFixed(2)),
        }))
        .sort((a, b) => (b.weightedAvg - a.weightedAvg) || (b.avgScore - a.avgScore) || (b.judgeCount - a.judgeCount));
      ['1st Place', '2nd Place', '3rd Place'].forEach((label, idx) => {
        const w = ranked[idx];
        rows.push(w
          ? ['Overall', label, w.teamCode, w.teamName, w.projectTitle, w.judgeCount, w.avgScore, w.weightedAvg]
          : ['Overall', label, '—', 'Pending judging', '', 0, '', '']);
      });
      OFFICIAL_TRACKS.forEach((tr) => {
        const w = ranked.find((r) => (r.track || '').trim().toLowerCase() === tr.name.toLowerCase());
        rows.push(w
          ? ['Track Winner', `Track ${tr.number}: ${tr.name}`, w.teamCode, w.teamName, w.projectTitle, w.judgeCount, w.avgScore, w.weightedAvg]
          : ['Track Winner', `Track ${tr.number}: ${tr.name}`, '—', 'Pending judging', '', 0, '', '']);
      });
    } else {
      throw new HttpError(400, `Unsupported export type '${type}'. Use participants, movements, evaluations, labs, or winners.`);
    }

    const csv = [headers, ...rows].map((row) => row.map(csvCell).join(',')).join('\n');
    sendCsv(res, `shastra-2027-${type}.csv`, csv);
    return undefined;
  });
}
