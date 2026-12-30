import { db, getEventIdFromReq, runTx } from '../db.mjs';
import {
  requireAuth,
  requireRoles,
  isAdmin,
  newId,
  HttpError,
  getJudgeScope,
} from '../security.mjs';
import { asString, asNumber } from '../validation.mjs';
import { ADMIN_ROLES, OFFICIAL_TRACKS, WINNER_STRUCTURE, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { emitRealtime } from '../realtime.mjs';
import { requirePermission, requireAnyPermission } from '../rbac.mjs';

async function getActiveRubric(eventId) {
  const rubric = await db
    .prepare('SELECT * FROM rubric_versions WHERE event_id = ? AND is_active = 1 ORDER BY version DESC LIMIT 1')
    .get(eventId);
  if (!rubric) return null;
  const criteria = await db
    .prepare('SELECT * FROM evaluation_criteria WHERE rubric_version_id = ? ORDER BY sort_order ASC')
    .all(rubric.id);
  return { ...rubric, criteria };
}

export function registerJudgeRoutes(router) {
  // Active rubric + version history
  router.get('/api/v1/rubrics', async (req) => {
    requireAuth(req);
    const eventId = await getEventIdFromReq(req);
    const versions = await db.prepare('SELECT * FROM rubric_versions WHERE event_id = ? ORDER BY version DESC').all(eventId);
    const critStmt = db.prepare('SELECT * FROM evaluation_criteria WHERE rubric_version_id = ? ORDER BY sort_order ASC');
    return {
      active: await getActiveRubric(eventId),
      versions: await Promise.all(versions.map(async (v) => ({ ...v, criteria: await critStmt.all(v.id) }))),
    };
  });

  // Admin: create new versioned rubric (preserves old versions for existing evaluations!)
  router.post('/api/v1/rubrics', async (req) => {
    const actor = await requirePermission(req, 'judges.manage');
    const eventId = await getEventIdFromReq(req);
    const title = asString(req.body?.title, 'Rubric title', { required: true, max: 120 });
    const rawCriteria = Array.isArray(req.body?.criteria) ? req.body.criteria : [];
    if (rawCriteria.length < 1) throw new HttpError(400, 'At least one criterion is required');

    const criteria = rawCriteria.map((c, idx) => ({
      name: asString(c.name, `Criterion ${idx + 1} name`, { required: true, max: 100 }),
      description: asString(c.description, 'Description', { max: 240 }) || '',
      maxMarks: asNumber(c.maxMarks, `Criterion ${idx + 1} max marks`, { required: true, integer: true, min: 1, max: 100 }),
    }));
    const totalMarks = criteria.reduce((acc, c) => acc + c.maxMarks, 0);

    const created = await runTx(async () => {
      const latest = (await db.prepare('SELECT COALESCE(MAX(version), 0) AS v FROM rubric_versions WHERE event_id = ?').get(eventId)).v;
      const version = latest + 1;
      const rubricId = newId();
      await db.prepare('UPDATE rubric_versions SET is_active = 0 WHERE event_id = ?').run(eventId);
      await db.prepare(
        `INSERT INTO rubric_versions (id, event_id, version, title, total_marks, is_active, created_at)
         VALUES (?, ?, ?, ?, ?, 1, ?)`
      ).run(rubricId, eventId, version, title, totalMarks, nowIsoUtc());
      for (let idx = 0; idx < criteria.length; idx++) {
        const c = criteria[idx];
        await db.prepare(
          `INSERT INTO evaluation_criteria (id, rubric_version_id, name, description, max_marks, sort_order)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(newId(), rubricId, c.name, c.description, c.maxMarks, idx + 1);
      }
      await logAudit({
        eventId,
        actor,
        action: 'rubric.version_created',
        entityType: 'rubric_version',
        entityId: rubricId,
        after: { version, title, totalMarks, criteriaCount: criteria.length },
      });
      return { id: rubricId, version, title, totalMarks };
    });

    return { status: 201, body: created };
  });

  // Admin: list judges with assignment & completion stats
  router.get('/api/v1/judges', async (req) => {
    await requireAnyPermission(req, ['judges.view', 'judges.manage']);
    const eventId = await getEventIdFromReq(req);
    const judges = await db.prepare(`
      SELECT j.*, u.full_name, u.email, u.phone, u.is_active,
        (SELECT COUNT(*) FROM judge_team_assignments jta WHERE jta.judge_id = j.id) AS assigned_teams_count,
        (SELECT COUNT(*) FROM evaluations e WHERE e.judge_id = j.id AND e.status = 'submitted') AS submitted_count,
        (SELECT COUNT(*) FROM evaluations e WHERE e.judge_id = j.id AND e.status = 'draft') AS draft_count
      FROM judges j
      JOIN users u ON u.id = j.user_id
      WHERE j.event_id = ?
      ORDER BY j.judge_code ASC
    `).all(eventId);

    const labStmt = db.prepare(`
      SELECT jla.*, l.code AS lab_code, l.name AS lab_name
      FROM judge_lab_assignments jla JOIN labs l ON l.id = jla.lab_id
      WHERE jla.judge_id = ?
    `);
    const teamStmt = db.prepare(`
      SELECT jta.*, t.team_code, t.name AS team_name
      FROM judge_team_assignments jta JOIN teams t ON t.id = jta.team_id
      WHERE jta.judge_id = ?
    `);

    return {
      judges: await Promise.all(judges.map(async (j) => ({
        ...j,
        labAssignments: await labStmt.all(j.id),
        teamAssignments: await teamStmt.all(j.id),
      }))),
    };
  });

  // Admin: assign judge to a lab and/or specific team(s)
  router.post('/api/v1/judge-assignments', async (req) => {
    const actor = await requirePermission(req, 'judges.manage');
    const eventId = await getEventIdFromReq(req);
    const judgeId = asString(req.body?.judgeId, 'Judge', { required: true });
    const labId = asString(req.body?.labId, 'Lab', { max: 80 });
    const teamId = asString(req.body?.teamId, 'Team', { max: 80 });
    const roundName = asString(req.body?.roundName, 'Round name', { max: 80 }) || 'Final Evaluation';

    const judge = await db.prepare('SELECT j.*, u.full_name, u.id AS user_id FROM judges j JOIN users u ON u.id = j.user_id WHERE j.id = ? AND j.event_id = ?').get(judgeId, eventId);
    if (!judge) throw new HttpError(404, 'Judge not found');

    const created = await runTx(async () => {
      let labAssignId = null;
      let teamAssignId = null;

      if (labId) {
        const lab = await db.prepare('SELECT * FROM labs WHERE id = ? AND event_id = ?').get(labId, eventId);
        if (!lab) throw new HttpError(404, 'Lab not found');
        const venue = `${lab.building}, ${lab.floor} (${lab.code})`;
        const dutyDate = asString(req.body?.dutyDate, 'Duty date', { max: 40 }) || 'Event Day 2';
        const reportingTime = asString(req.body?.reportingTime, 'Reporting time', { max: 40 }) || '09:30 AM';
        const startTime = asString(req.body?.startTime, 'Start time', { max: 60 }) || '2027-02-21T04:00:00.000Z';
        const endTime = asString(req.body?.endTime, 'End time', { max: 60 }) || '2027-02-21T08:00:00.000Z';
        labAssignId = newId();
        await db.prepare(
          `INSERT INTO judge_lab_assignments (id, event_id, judge_id, lab_id, venue, duty_date, reporting_time, start_time, end_time, round_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(labAssignId, eventId, judge.id, lab.id, venue, dutyDate, reportingTime, startTime, endTime, roundName);
      }

      if (teamId) {
        const team = await db.prepare('SELECT * FROM teams WHERE id = ? AND event_id = ?').get(teamId, eventId);
        if (!team) throw new HttpError(404, 'Team not found');
        const dup = await db.prepare('SELECT id FROM judge_team_assignments WHERE judge_id = ? AND team_id = ? AND round_name = ?').get(judge.id, team.id, roundName);
        if (dup) throw new HttpError(409, `${judge.full_name} is already assigned to team ${team.name} for ${roundName}`);
        teamAssignId = newId();
        await db.prepare(
          `INSERT INTO judge_team_assignments (id, event_id, judge_id, team_id, round_name, assigned_at)
           VALUES (?, ?, ?, ?, ?, ?)`
        ).run(teamAssignId, eventId, judge.id, team.id, roundName, nowIsoUtc());
      }

      if (!labAssignId && !teamAssignId) {
        throw new HttpError(400, 'Specify a labId or teamId to assign');
      }

      await logAudit({
        eventId,
        actor,
        action: 'judge.assigned',
        entityType: 'judge',
        entityId: judge.id,
        after: { judgeName: judge.full_name, labId, teamId, roundName },
      });
      return { labAssignId, teamAssignId };
    });

    emitRealtime(
      'judge.lab_assigned',
      { judgeId: judge.id, labId, teamId, roundName },
      { eventId, userId: judge.user_id }
    );
    return { status: 201, body: created };
  });

  // Judge Personal Dashboard (STRICT team-level isolation: NEVER exposes unassigned teams or other judges' marks!)
  router.get('/api/v1/my/judge', async (req) => {
    const user = requireAuth(req);
    if (user.role !== 'judge' && !isAdmin(user)) {
      throw new HttpError(403, 'Judge access required');
    }
    const eventId = await getEventIdFromReq(req);
    let judge = await db.prepare('SELECT j.*, u.full_name, u.email FROM judges j JOIN users u ON u.id = j.user_id WHERE j.event_id = ? AND j.user_id = ?').get(eventId, user.id);
    if (!judge && isAdmin(user)) {
      judge = await db.prepare('SELECT j.*, u.full_name, u.email FROM judges j JOIN users u ON u.id = j.user_id WHERE j.event_id = ? LIMIT 1').get(eventId);
    }
    if (!judge) {
      return { judge: null, rubric: await getActiveRubric(eventId), labAssignments: [], teams: [], notifications: [] };
    }

    const labAssignments = await db.prepare(`
      SELECT jla.*, l.code AS lab_code, l.name AS lab_name
      FROM judge_lab_assignments jla
      JOIN labs l ON l.id = jla.lab_id
      WHERE jla.event_id = ? AND jla.judge_id = ?
      ORDER BY jla.start_time ASC
    `).all(eventId, judge.id);

    const assignedTeams = await db.prepare(`
      SELECT t.id, t.team_code, t.name, t.track, t.project_title, t.problem_statement,
        t.abstract_text, t.tech_stack, t.repo_url, t.demo_url, t.slides_url, t.submission_status,
        jta.round_name, jta.assigned_at,
        l.code AS lab_code, l.name AS lab_name,
        e.id AS evaluation_id, e.status AS eval_status, e.total_score, e.overall_feedback, e.is_locked, e.submitted_at, e.rubric_version_id
      FROM judge_team_assignments jta
      JOIN teams t ON t.id = jta.team_id
      LEFT JOIN lab_allocations la ON la.team_id = t.id AND la.is_active = 1
      LEFT JOIN labs l ON l.id = la.lab_id
      LEFT JOIN evaluations e ON e.judge_id = jta.judge_id AND e.team_id = jta.team_id AND e.round_name = jta.round_name
      WHERE jta.event_id = ? AND jta.judge_id = ?
      ORDER BY t.team_code ASC
    `).all(eventId, judge.id);

    const scoreStmt = db.prepare('SELECT criterion_id, marks, comment FROM evaluation_scores WHERE evaluation_id = ?');
    const memberStmt = db.prepare(`
      SELECT p.full_name, p.college, tm.is_leader
      FROM team_members tm JOIN participants p ON p.id = tm.participant_id
      WHERE tm.team_id = ? AND tm.is_active = 1
    `);

    const teams = await Promise.all(assignedTeams.map(async (t) => ({
      ...t,
      members: await memberStmt.all(t.id),
      scores: t.evaluation_id ? await scoreStmt.all(t.evaluation_id) : [],
    })));

    const notifications = await db.prepare(
      `SELECT * FROM announcements WHERE event_id = ? AND audience IN ('all', 'judges') ORDER BY created_at DESC LIMIT 10`
    ).all(eventId);

    const stats = {
      assigned: teams.length,
      submitted: teams.filter((t) => t.eval_status === 'submitted').length,
      draft: teams.filter((t) => t.eval_status === 'draft').length,
      pending: teams.filter((t) => !t.eval_status).length,
    };

    return {
      judge,
      rubric: await getActiveRubric(eventId),
      labAssignments,
      teams,
      stats,
      notifications,
    };
  });

  // Judge: save draft or submit LOCKED final evaluation
  router.post('/api/v1/evaluations', async (req) => {
    const actor = requireAuth(req);
    if (actor.role !== 'judge') {
      throw new HttpError(403, 'Only assigned judges can submit evaluations');
    }
    const eventId = await getEventIdFromReq(req);
    const scope = await getJudgeScope(actor.id, eventId);
    if (!scope) throw new HttpError(403, 'No judge profile found');

    const teamId = asString(req.body?.teamId, 'Team ID', { required: true });
    const roundName = asString(req.body?.roundName, 'Round name', { max: 80 }) || 'Final Evaluation';
    const overallFeedback = asString(req.body?.overallFeedback, 'Overall feedback', { max: 2000 }) || '';
    const submitFinal = Boolean(req.body?.submit);
    const scoreItems = Array.isArray(req.body?.scores) ? req.body.scores : [];

    if (!scope.teamIds.has(teamId)) {
      throw new HttpError(403, 'Access denied: This team is not assigned to you for evaluation.');
    }

    const rubric = await getActiveRubric(eventId);
    if (!rubric) throw new HttpError(400, 'No active rubric configured');
    const critMap = new Map(rubric.criteria.map((c) => [c.id, c]));

    const result = await runTx(async () => {
      const existing = await db.prepare(
        'SELECT * FROM evaluations WHERE judge_id = ? AND team_id = ? AND round_name = ?'
      ).get(scope.judge.id, teamId, roundName);

      if (existing && existing.is_locked) {
        throw new HttpError(409, 'This evaluation is already submitted and LOCKED. Authorised admin correction is required to alter marks.');
      }

      let totalScore = 0;
      const validatedScores = [];
      for (const item of scoreItems) {
        const crit = critMap.get(item.criterionId);
        if (!crit) throw new HttpError(400, `Invalid rubric criterion ID: ${item.criterionId}`);
        const marks = asNumber(item.marks, crit.name, { required: true, min: 0, max: crit.max_marks });
        const comment = asString(item.comment, 'Comment', { max: 500 }) || '';
        totalScore += marks;
        validatedScores.push({ criterionId: crit.id, marks, comment });
      }
      if (submitFinal && validatedScores.length !== rubric.criteria.length) {
        throw new HttpError(400, `All ${rubric.criteria.length} rubric criteria must be scored before final submission`);
      }

      const ts = nowIsoUtc();
      const evalId = existing?.id || newId();
      const status = submitFinal ? 'submitted' : 'draft';
      const isLocked = submitFinal ? 1 : 0;

      if (existing) {
        await db.prepare(
          `UPDATE evaluations
           SET status = ?, total_score = ?, overall_feedback = ?, is_locked = ?,
               submitted_at = CASE WHEN ? = 1 THEN ? ELSE submitted_at END, updated_at = ?
           WHERE id = ?`
        ).run(status, totalScore, overallFeedback, isLocked, isLocked, ts, ts, evalId);
        await db.prepare('DELETE FROM evaluation_scores WHERE evaluation_id = ?').run(evalId);
      } else {
        await db.prepare(
          `INSERT INTO evaluations
            (id, event_id, judge_id, team_id, rubric_version_id, round_name, status, total_score, overall_feedback, is_locked, submitted_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(evalId, eventId, scope.judge.id, teamId, rubric.id, roundName, status, totalScore, overallFeedback, isLocked, submitFinal ? ts : null, ts);
      }

      for (const sc of validatedScores) {
        await db.prepare(
          `INSERT INTO evaluation_scores (id, evaluation_id, criterion_id, marks, comment)
           VALUES (?, ?, ?, ?, ?)`
        ).run(newId(), evalId, sc.criterionId, sc.marks, sc.comment);
      }

      await logAudit({
        eventId,
        actor,
        action: submitFinal ? 'evaluation.submitted' : 'evaluation.draft_saved',
        entityType: 'evaluation',
        entityId: evalId,
        after: { teamId, roundName, totalScore, status, rubricVersion: rubric.version },
      });
      return { id: evalId, status, totalScore, isLocked: Boolean(isLocked), rubricVersion: rubric.version };
    });

    if (result.status === 'submitted') {
      emitRealtime(
        'evaluation.submitted',
        { evaluationId: result.id, teamId, totalScore: result.totalScore },
        { eventId, userId: actor.id }
      );
    }
    return result;
  });

  // Admin: view all evaluations, aggregated leaderboard (weighted/average), and correction history
  router.get('/api/v1/evaluations', async (req) => {
    await requireAnyPermission(req, ['evaluations.view', 'evaluations.correct']);
    const eventId = await getEventIdFromReq(req);
    const evals = await db.prepare(`
      SELECT e.*, t.team_code, t.name AS team_name, t.track, t.project_title,
        j.judge_code, j.weight AS judge_weight, u.full_name AS judge_name,
        rv.version AS rubric_version, rv.total_marks AS max_total
      FROM evaluations e
      JOIN teams t ON t.id = e.team_id
      JOIN judges j ON j.id = e.judge_id
      JOIN users u ON u.id = j.user_id
      JOIN rubric_versions rv ON rv.id = e.rubric_version_id
      WHERE e.event_id = ?
      ORDER BY e.submitted_at DESC, e.updated_at DESC
    `).all(eventId);

    const scoreStmt = db.prepare(`
      SELECT es.criterion_id, ec.name AS criterion_name, ec.max_marks, es.marks, es.comment
      FROM evaluation_scores es
      JOIN evaluation_criteria ec ON ec.id = es.criterion_id
      WHERE es.evaluation_id = ?
      ORDER BY ec.sort_order ASC
    `);

    const enriched = await Promise.all(evals.map(async (e) => ({ ...e, scores: await scoreStmt.all(e.id) })));

    // Aggregated team results (average & weighted average across submitted evaluations)
    const teamAgg = new Map();
    for (const e of enriched) {
      if (e.status !== 'submitted') continue;
      if (!teamAgg.has(e.team_id)) {
        teamAgg.set(e.team_id, {
          teamId: e.team_id,
          teamCode: e.team_code,
          teamName: e.team_name,
          track: e.track,
          projectTitle: e.project_title,
          judgeCount: 0,
          sumScore: 0,
          weightedSum: 0,
          weightTotal: 0,
          maxTotal: e.max_total,
        });
      }
      const agg = teamAgg.get(e.team_id);
      agg.judgeCount += 1;
      agg.sumScore += e.total_score;
      agg.weightedSum += e.total_score * (e.judge_weight || 1);
      agg.weightTotal += e.judge_weight || 1;
    }

    const leaderboard = Array.from(teamAgg.values())
      .map((a) => ({
        ...a,
        avgScore: Number((a.sumScore / a.judgeCount).toFixed(2)),
        weightedAvg: Number((a.weightedSum / a.weightTotal).toFixed(2)),
      }))
      .sort((a, b) => (b.weightedAvg - a.weightedAvg) || (b.avgScore - a.avgScore) || (b.judgeCount - a.judgeCount))
      .map((row, idx) => ({ ...row, overallRank: idx + 1 }));

    const OVERALL_LABELS = ['1st Place', '2nd Place', '3rd Place'];
    const overallWinners = leaderboard.slice(0, 3).map((team, idx) => ({
      rank: idx + 1,
      award: OVERALL_LABELS[idx],
      ...team,
    }));

    const trackWinnerIds = new Set();
    const trackWinners = OFFICIAL_TRACKS.map((tr) => {
      const winner = leaderboard.find(
        (row) => (row.track || '').trim().toLowerCase() === tr.name.toLowerCase()
      ) || null;
      if (winner) trackWinnerIds.add(winner.teamId);
      return {
        trackNumber: tr.number,
        trackName: tr.name,
        description: tr.description,
        winner,
      };
    });

    const enrichedLeaderboard = leaderboard.map((row) => ({
      ...row,
      isTrackWinner: trackWinnerIds.has(row.teamId),
    }));

    const corrections = await db.prepare(`
      SELECT ec.*, t.team_code, t.name AS team_name, u.full_name AS judge_name
      FROM evaluation_corrections ec
      JOIN evaluations e ON e.id = ec.evaluation_id
      JOIN teams t ON t.id = e.team_id
      JOIN judges j ON j.id = e.judge_id
      JOIN users u ON u.id = j.user_id
      WHERE e.event_id = ?
      ORDER BY ec.recorded_at DESC
    `).all(eventId);

    return {
      evaluations: enriched,
      leaderboard: enrichedLeaderboard,
      overallWinners,
      trackWinners,
      tracks: OFFICIAL_TRACKS,
      winnerStructure: WINNER_STRUCTURE,
      corrections,
    };
  });

  // Admin: authorised correction of a LOCKED evaluation (preserves original values + reason + approver!)
  router.post('/api/v1/evaluations/:id/correct', async (req) => {
    const actor = await requirePermission(req, 'evaluations.correct');
    const eventId = await getEventIdFromReq(req);
    const evalRow = await db.prepare('SELECT * FROM evaluations WHERE id = ? AND event_id = ?').get(req.params.id, eventId);
    if (!evalRow) throw new HttpError(404, 'Evaluation not found');

    const reason = asString(req.body?.reason, 'Approval reason', { required: true, min: 5, max: 500 });
    const scoreItems = Array.isArray(req.body?.scores) ? req.body.scores : [];
    const criteria = await db.prepare('SELECT * FROM evaluation_criteria WHERE rubric_version_id = ?').all(evalRow.rubric_version_id);
    const critMap = new Map(criteria.map((c) => [c.id, c]));

    const result = await runTx(async () => {
      const originalScores = await db.prepare('SELECT criterion_id, marks, comment FROM evaluation_scores WHERE evaluation_id = ?').all(evalRow.id);
      let newTotal = 0;
      const newScores = [];
      for (const item of scoreItems) {
        const crit = critMap.get(item.criterionId);
        if (!crit) throw new HttpError(400, `Invalid criterion ID: ${item.criterionId}`);
        const marks = asNumber(item.marks, crit.name, { required: true, min: 0, max: crit.max_marks });
        newTotal += marks;
        newScores.push({ criterion_id: crit.id, marks, comment: asString(item.comment, 'Comment', { max: 500 }) || '' });
      }
      if (newScores.length === 0) throw new HttpError(400, 'Provide updated criterion scores');

      const ts = nowIsoUtc();
      await db.prepare(
        `INSERT INTO evaluation_corrections
          (id, evaluation_id, original_scores_json, new_scores_json, original_total, new_total, reason, approver_id, approver_name, recorded_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        newId(), evalRow.id, JSON.stringify(originalScores), JSON.stringify(newScores),
        evalRow.total_score, newTotal, reason, actor.id, actor.fullName, ts
      );

      await db.prepare('DELETE FROM evaluation_scores WHERE evaluation_id = ?').run(evalRow.id);
      for (const ns of newScores) {
        await db.prepare('INSERT INTO evaluation_scores (id, evaluation_id, criterion_id, marks, comment) VALUES (?, ?, ?, ?, ?)').run(
          newId(), evalRow.id, ns.criterion_id, ns.marks, ns.comment
        );
      }
      await db.prepare('UPDATE evaluations SET total_score = ?, updated_at = ? WHERE id = ?').run(newTotal, ts, evalRow.id);

      await logAudit({
        eventId,
        actor,
        action: 'evaluation.corrected',
        entityType: 'evaluation',
        entityId: evalRow.id,
        before: { totalScore: evalRow.total_score },
        after: { totalScore: newTotal },
        reason,
      });
      return { evaluationId: evalRow.id, originalTotal: evalRow.total_score, newTotal };
    });

    return result;
  });
}
