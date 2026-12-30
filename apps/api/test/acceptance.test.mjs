import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Use an isolated temporary SQLite DB and ephemeral runtime credentials for tests
const tmpDb = path.join(os.tmpdir(), `shasthra-test-${Date.now()}.sqlite`);
process.env.DB_PATH = tmpDb;
process.env.SEED_ON_EMPTY = 'true';
process.env.SESSION_SECRET = crypto.randomBytes(32).toString('hex');

const randPw = () => crypto.randomBytes(16).toString('base64url');
const TEST_PW = {
  admin: randPw(),
  president: randPw(),
  checkin: randPw(),
  coord1: randPw(),
  coord2: randPw(),
  coord3: randPw(),
  judge1: randPw(),
  judge2: randPw(),
  partLeader: randPw(),
  temp: randPw(),
};

const { createServer } = await import('../src/server.mjs');
const { seedDatabase } = await import('../src/seed.mjs');

let server;
let baseUrl;

async function req(p, { method = 'GET', body, token, headers: extraHeaders } = {}) {
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers['Authorization'] = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${p}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch {}
  return { status: res.status, json, text };
}

async function login(email, password) {
  const r = await req('/api/v1/auth/login', { method: 'POST', body: { email, password } });
  assert.equal(r.status, 200, `Login failed for ${email}: ${r.text}`);
  return r.json.token;
}

before(async () => {
  await seedDatabase({ force: true, passwords: TEST_PW });
  server = createServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  baseUrl = `http://127.0.0.1:${port}`;
});

after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  for (const ext of ['', '-shm', '-wal']) {
    try { fs.unlinkSync(tmpDb + ext); } catch {}
  }
});

test('Health check & public event portal return 200', async () => {
  const h = await req('/api/v1/health');
  assert.equal(h.status, 200);
  assert.equal(h.json.status, 'ok');

  const pub = await req('/api/v1/public/event');
  assert.equal(pub.status, 200);
  assert.equal(pub.json.event.name, 'SHASTRA 2027');
});

test('Unauthorised API requests are rejected with 401', async () => {
  const r = await req('/api/v1/overview');
  assert.equal(r.status, 401);
  const m = await req('/api/v1/movements');
  assert.equal(m.status, 401);
});

test('Critical Rule: 5-member team shows 3 IN and 2 OUT', async () => {
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const { json } = await req('/api/v1/teams', { token: adminToken });
  const neural = json.teams.find((t) => t.name === 'Neural Knights');
  assert.ok(neural, 'Neural Knights seeded');
  assert.equal(neural.member_count, 5);
  assert.equal(neural.in_count, 3);
  assert.equal(neural.out_count, 2);
});

test('Coordinator access boundary: cannot access admin or other labs movement', async () => {
  const coordToken = await login('coord.lab04@shasthra.in', TEST_PW.coord1);

  // Cannot access admin overview
  const ov = await req('/api/v1/overview', { token: coordToken });
  assert.equal(ov.status, 403);

  // Scoped dashboard only shows LAB-04
  const dash = await req('/api/v1/my/coordinator', { token: coordToken });
  assert.equal(dash.status, 200);
  assert.equal(dash.json.activeAssignment.lab_code, 'LAB-04');

  // Get a participant from LAB-01 via admin
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const parts = await req('/api/v1/participants', { token: adminToken });
  const lab1P = parts.json.participants.find((p) => p.lab_code === 'LAB-01' && p.movement_state === 'IN');
  assert.ok(lab1P, 'Found LAB-01 IN participant');

  // Coordinator for LAB-04 MUST be rejected marking LAB-01 participant OUT!
  const cross = await req('/api/v1/movements', {
    method: 'POST',
    token: coordToken,
    body: { participantId: lab1P.id, direction: 'OUT', reason: 'Refreshment' },
  });
  assert.equal(cross.status, 403);

  // Duplicate transition rejected (mark IN when already IN inside LAB-04)
  const lab4In = dash.json.participants.find((p) => p.movement_state === 'IN');
  const dup = await req('/api/v1/movements', {
    method: 'POST',
    token: coordToken,
    body: { participantId: lab4In.id, direction: 'IN' },
  });
  assert.equal(dup.status, 409);

  // Valid OUT then valid IN succeeds
  const outRes = await req('/api/v1/movements', {
    method: 'POST',
    token: coordToken,
    body: { participantId: lab4In.id, direction: 'OUT', reason: 'Washroom', remarks: 'Test pass' },
  });
  assert.equal(outRes.status, 201);

  const inRes = await req('/api/v1/movements', {
    method: 'POST',
    token: coordToken,
    body: { participantId: lab4In.id, direction: 'IN' },
  });
  assert.equal(inRes.status, 201);
});

test('Lab capacity overrun is prevented transactionally', async () => {
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const tinyLab = await req('/api/v1/labs', {
    method: 'POST',
    token: adminToken,
    body: { code: 'LAB-TINY', name: 'Tiny Test Room', building: 'Block Z', floor: 'Ground', seatCapacity: 2 },
  });
  assert.equal(tinyLab.status, 201);

  const teams = await req('/api/v1/teams', { token: adminToken });
  const unalloc = teams.json.teams.find((t) => !t.lab_id);
  assert.ok(unalloc, 'Found unallocated 5-member team');

  const fail = await req('/api/v1/lab-allocations', {
    method: 'POST',
    token: adminToken,
    body: { teamId: unalloc.id, labId: tinyLab.json.id },
  });
  assert.equal(fail.status, 409);
  assert.match(fail.json.error, /Insufficient seats/);
});

test('Judge isolation, criterion max marks, locked submission & approved correction', async () => {
  const judgeToken = await login('judge.arjun@shasthra.in', TEST_PW.judge1);
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);

  const jDash = await req('/api/v1/my/judge', { token: judgeToken });
  assert.equal(jDash.status, 200);
  const rubric = jDash.json.rubric;
  assert.equal(rubric.total_marks, 60);
  assert.equal(rubric.criteria.length, 6);
  assert.ok(rubric.criteria.every((c) => c.max_marks === 10), 'Every criterion must have max_marks = 10 across all tracks');

  // Pick an UNASSIGNED team (SH27-T005 is NOT assigned to judge.arjun)
  const allTeams = await req('/api/v1/teams', { token: adminToken });
  const unassigned = allTeams.json.teams.find((t) => t.team_code === 'SH27-T005');
  const denied = await req('/api/v1/evaluations', {
    method: 'POST',
    token: judgeToken,
    body: {
      teamId: unassigned.id,
      submit: false,
      scores: rubric.criteria.map((c) => ({ criterionId: c.id, marks: 5 })),
    },
  });
  assert.equal(denied.status, 403);

  // Exceeding criterion max marks MUST be rejected
  const draftTeam = jDash.json.teams.find((t) => t.eval_status === 'draft');
  const overMax = await req('/api/v1/evaluations', {
    method: 'POST',
    token: judgeToken,
    body: {
      teamId: draftTeam.id,
      submit: false,
      scores: rubric.criteria.map((c) => ({ criterionId: c.id, marks: c.max_marks + 5 })),
    },
  });
  assert.equal(overMax.status, 400);

  // Locked submitted evaluation cannot be overwritten by judge
  const lockedTeam = jDash.json.teams.find((t) => t.is_locked);
  const silentEdit = await req('/api/v1/evaluations', {
    method: 'POST',
    token: judgeToken,
    body: {
      teamId: lockedTeam.id,
      submit: true,
      scores: rubric.criteria.map((c) => ({ criterionId: c.id, marks: 1 })),
    },
  });
  assert.equal(silentEdit.status, 409);

  // CSV export works for Admin and is forbidden for Judge
  const csvJudge = await req('/api/v1/reports/export/evaluations', { token: judgeToken });
  assert.equal(csvJudge.status, 403);
  const csvAdmin = await req('/api/v1/reports/export/evaluations', { token: adminToken });
  assert.equal(csvAdmin.status, 200);
  assert.match(csvAdmin.text, /Team Code,Team Name/);
});

test('Check-in Coordinator can access Labs & Allocation history without 403', async () => {
  const checkinToken = await login('checkin@shasthra.in', TEST_PW.checkin);
  const labsRes = await req('/api/v1/labs', { token: checkinToken });
  assert.equal(labsRes.status, 200);
  const histRes = await req('/api/v1/lab-allocations/history', { token: checkinToken });
  assert.equal(histRes.status, 200);
  assert.ok(Array.isArray(histRes.json.history));
});

test('Removed modules & public self-registration return 404', async () => {
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  for (const path of [
    '/api/v1/inventory',
    '/api/v1/finance',
    '/api/v1/hospitality',
    '/api/v1/hospitality/rooms',
    '/api/v1/departments',
    '/api/v1/tasks',
    '/api/v1/my/department',
  ]) {
    const res = await req(path, { token: adminToken });
    assert.equal(res.status, 404, `Expected 404 for removed route ${path}`);
  }
  const reg = await req('/api/v1/auth/register', { method: 'POST', body: { fullName: 'Test', email: 'test@x.com', password: TEST_PW.temp, college: 'CGC' } });
  assert.equal(reg.status, 404, 'Public self-registration must be removed');

  // Volunteers remains available standalone with team_group
  const vols = await req('/api/v1/volunteers', { token: adminToken });
  assert.equal(vols.status, 200);
  assert.ok(vols.json.volunteers.length > 0);
  assert.ok('team_group' in vols.json.volunteers[0], 'Volunteer should include team_group');
});

test('Admin CSV import validates duplicates, imports, and re-imports idempotently', async () => {
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const csv = [
    'external_registration_id,full_name,email,phone,college,team_name,track,is_leader',
    'EXT-9001,Aanya Sharma,aanya9001@example.edu,+91 98765 00091,CGC University Mohali,Vector Minds,AI & Intelligent Systems,yes',
    'EXT-9002,Rohan Verma,rohan9002@example.edu,+91 98765 00092,CGC University Mohali,Vector Minds,AI & Intelligent Systems,no',
    'EXT-9001,Dup Row,dup@example.edu,+91 98765 00093,CGC University Mohali,Vector Minds,AI & Intelligent Systems,no',
    'EXT-9004,Bad Email,not-an-email,+91 98765 00094,CGC University Mohali,Vector Minds,AI & Intelligent Systems,no',
  ].join('\n');

  // Preview finds 2 new, 1 duplicate in file, 1 invalid email
  const prev1 = await req('/api/v1/participants/import/preview', { method: 'POST', token: adminToken, body: { csvText: csv } });
  assert.equal(prev1.status, 200);
  assert.equal(prev1.json.summary.createCount, 2);
  assert.equal(prev1.json.summary.duplicateInFileCount, 1);
  assert.equal(prev1.json.summary.invalidCount, 1);

  // Confirm commits only the 2 valid rows and creates 1 team
  const conf1 = await req('/api/v1/participants/import/confirm', { method: 'POST', token: adminToken, body: { csvText: csv } });
  assert.equal(conf1.status, 201);
  assert.equal(conf1.json.created, 2);
  assert.equal(conf1.json.teamsCreated, 1);

  // Re-importing the exact same CSV MUST update (0 created, 2 updated, 0 new teams!)
  const conf2 = await req('/api/v1/participants/import/confirm', { method: 'POST', token: adminToken, body: { csvText: csv } });
  assert.equal(conf2.status, 201);
  assert.equal(conf2.json.created, 0);
  assert.equal(conf2.json.updated, 2);
  assert.equal(conf2.json.teamsCreated, 0);
});

test('Official 6 tracks, every-track winner, and overall 1st/2nd/3rd podium', async () => {
  const pub = await req('/api/v1/public/event');
  assert.equal(pub.status, 200);
  assert.equal(pub.json.tracks.length, 6);
  assert.equal(pub.json.tracks[0].name, 'Artificial Intelligence & Emerging Technologies');
  assert.equal(pub.json.tracks[5].name, 'Open Innovation – Beyond Boundaries');

  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const evals = await req('/api/v1/evaluations', { token: adminToken });
  assert.equal(evals.status, 200);
  assert.equal(evals.json.overallWinners.length, 3);
  assert.equal(evals.json.overallWinners[0].award, '1st Place');
  assert.equal(evals.json.overallWinners[1].award, '2nd Place');
  assert.equal(evals.json.overallWinners[2].award, '3rd Place');
  assert.ok(evals.json.overallWinners[0].weightedAvg >= evals.json.overallWinners[1].weightedAvg);
  assert.ok(evals.json.overallWinners[1].weightedAvg >= evals.json.overallWinners[2].weightedAvg);
  assert.equal(evals.json.trackWinners.length, 6);
  assert.ok(evals.json.trackWinners.filter((t) => t.winner).length >= 4);

  const winnersCsv = await req('/api/v1/reports/export/winners', { token: adminToken });
  assert.equal(winnersCsv.status, 200);
  assert.match(winnersCsv.text, /1st Place/);
  assert.match(winnersCsv.text, /Track Winner/);
});

test('Participant venue-only access, disabled Realtime, pagination & health metric', async () => {
  const partToken = await login('aarav@team.shasthra.in', TEST_PW.partLeader);

  // Participant SSE Realtime MUST be blocked with 403
  const sseRes = await req('/api/v1/events/stream', { token: partToken });
  assert.equal(sseRes.status, 403, 'Participants must not connect to Realtime SSE');

  // Participant venue-only endpoint returns ONLY venue fields and ignores spoofed IDs
  const venueRes = await req('/api/v1/my/venue?participantId=fake-id&teamId=other-team', { token: partToken });
  assert.equal(venueRes.status, 200);
  assert.equal(venueRes.json.assigned, true);
  assert.equal(venueRes.json.venue.labCode, 'LAB-04');
  assert.ok(!('members' in venueRes.json), 'Must not leak team members');
  assert.ok(!('evaluations' in venueRes.json), 'Must not leak judge marks');
  assert.ok(!('recentMoves' in venueRes.json), 'Must not leak movement history');

  // Health endpoint exposes realtimeConnections counter
  const h = await req('/api/v1/health');
  assert.equal(h.status, 200);
  assert.equal(typeof h.json.realtimeConnections, 'number');

  // Admin participant directory supports pagination
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const page = await req('/api/v1/participants?limit=5&offset=0', { token: adminToken });
  assert.equal(page.status, 200);
  assert.equal(page.json.participants.length, 5);
  assert.equal(page.json.limit, 5);
  assert.equal(page.json.offset, 0);
  assert.ok(page.json.total >= 40);

  // Unassigned participant gets explicit "Venue not assigned yet" state
  const tempEmail = `unassigned-${Date.now()}@test.shasthra.in`;
  const userRes = await req('/api/v1/users', {
    method: 'POST',
    token: adminToken,
    body: { fullName: 'Unassigned User', email: tempEmail, password: TEST_PW.temp, roleCode: 'participant' },
  });
  assert.equal(userRes.status, 201);
  const { db, getActiveEventId } = await import('../src/db.mjs');
  const eventId = await getActiveEventId();
  const teamRow = await db.prepare(`SELECT id FROM teams WHERE event_id = ? AND team_code = 'SH27-T008'`).get(eventId);
  const partId = `unassigned-part-${Date.now()}`;
  const now = new Date().toISOString();
  await db.prepare(`INSERT INTO participants (id, event_id, user_id, registration_code, full_name, email, verified, checked_in, movement_state, qr_token, created_at) VALUES (?, ?, ?, ?, 'Unassigned User', ?, 1, 0, 'NOT_CHECKED_IN', ?, ?)`).run(partId, eventId, userRes.json.id, `SH27-TU${Date.now().toString().slice(-4)}`, tempEmail, `QR-TU-${Date.now()}`, now);
  await db.prepare(`INSERT INTO team_members (id, team_id, participant_id, is_leader, is_active, joined_at) VALUES (?, ?, ?, 1, 1, ?)`).run(`tm-${Date.now()}`, teamRow.id, partId, now);

  const uToken = await login(tempEmail, TEST_PW.temp);
  const noVenue = await req('/api/v1/my/venue', { token: uToken });
  assert.equal(noVenue.status, 200);
  assert.equal(noVenue.json.assigned, false);
  assert.equal(noVenue.json.message, 'Venue not assigned yet');
  assert.equal(noVenue.json.venue, null);
});

test('PostgreSQL placeholder converter and in-memory TTL cache', async () => {
  const { toPgPlaceholders } = await import('../src/db-sql-util.mjs');
  assert.equal(
    toPgPlaceholders(`SELECT * FROM users WHERE email = ? AND note = 'why?' AND status = ?`),
    `SELECT * FROM users WHERE email = $1 AND note = 'why?' AND status = $2`
  );
  assert.equal(
    toPgPlaceholders(`INSERT INTO t VALUES (?, 'it''s?', ?)`),
    `INSERT INTO t VALUES ($1, 'it''s?', $2)`
  );

  const { cacheGet, cacheSet, cacheInvalidatePrefix, cacheClear } = await import('../src/cache.mjs');
  cacheClear();
  cacheSet('venue:u1:e1', { ok: true }, 5000);
  assert.deepEqual(cacheGet('venue:u1:e1'), { ok: true });
  cacheInvalidatePrefix('venue:');
  assert.equal(cacheGet('venue:u1:e1'), undefined);
});

test('Plan hardening: X-Request-Id, RBAC super_admin lock, pagination cap, metrics & appearance sync', async () => {
  // 1. X-Request-Id header & p95Ms on health
  const healthRes = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(healthRes.status, 200);
  assert.ok(healthRes.headers.get('x-request-id'));
  const healthBody = await healthRes.json();
  assert.equal(typeof healthBody.p95Ms, 'number');

  // 2. Non-super_admin (president) cannot create or assign super_admin; invalid role returns 400
  const presidentToken = await login('president@codezen.in', TEST_PW.president);
  const escCreate = await req('/api/v1/users', {
    method: 'POST',
    token: presidentToken,
    body: { fullName: 'Bad Actor', email: 'bad.actor@test.in', password: TEST_PW.temp, roleCode: 'super_admin' },
  });
  assert.equal(escCreate.status, 403);

  const badRole = await req('/api/v1/users', {
    method: 'POST',
    token: presidentToken,
    body: { fullName: 'Bad Role', email: 'bad.role@test.in', password: TEST_PW.temp, roleCode: 'root_hacker' },
  });
  assert.equal(badRole.status, 400);

  // 3. Metrics endpoint requires admin (403 for participant, 200 for super_admin)
  const partToken = await login('aarav@team.shasthra.in', TEST_PW.partLeader);
  const deniedMetrics = await req('/api/v1/metrics', { token: partToken });
  assert.equal(deniedMetrics.status, 403);

  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const metrics = await req('/api/v1/metrics', { token: adminToken });
  assert.equal(metrics.status, 200);
  assert.equal(typeof metrics.json.latency.p95Ms, 'number');

  // 4. Server-side pagination max cap (200) on participants & audit-logs
  const pCap = await req('/api/v1/participants?limit=9999', { token: adminToken });
  assert.equal(pCap.status, 200);
  assert.ok(pCap.json.limit <= 200);

  const aCap = await req('/api/v1/audit-logs?limit=9999', { token: adminToken });
  assert.equal(aCap.status, 200);
  assert.equal(aCap.json.pagination.limit, 200);

  // 5. Appearance global sync persists & updates public event immediately
  const setApp = await req('/api/v1/event/appearance', {
    method: 'PUT',
    token: adminToken,
    body: { theme: 'dark', palette: 'gold' },
  });
  assert.equal(setApp.status, 200);
  const pubAfter = await req('/api/v1/public/event');
  assert.equal(pubAfter.status, 200);
  assert.deepEqual(pubAfter.json.appearance, { theme: 'dark', palette: 'gold' });
});

test('RBAC Matrix: Super Admin controls role permissions and per-user overrides', async () => {
  const adminToken = await login('admin@shasthra.in', TEST_PW.admin);
  const presToken = await login('president@codezen.in', TEST_PW.president);

  // Non-super_admin cannot open RBAC matrix
  const denied = await req('/api/v1/rbac', { token: presToken });
  assert.equal(denied.status, 403);

  // Super Admin fetches matrix
  const matrix = await req('/api/v1/rbac', { token: adminToken });
  assert.equal(matrix.status, 200);
  assert.ok(matrix.json.modules.length >= 8);
  assert.ok(matrix.json.allPermissionKeys.length >= 30);

  // Super Admin role is locked
  const lockTry = await req('/api/v1/rbac/roles/super_admin', {
    method: 'PUT',
    token: adminToken,
    body: { permissions: [] },
  });
  assert.equal(lockTry.status, 400);

  // Revoke 'audit.view' from event_admin -> event_admin immediately gets 403 on /api/v1/audit-logs
  const adminRolePerms = matrix.json.rolePermissions.event_admin.filter((k) => k !== 'audit.view');
  const updRole = await req('/api/v1/rbac/roles/event_admin', {
    method: 'PUT',
    token: adminToken,
    body: { permissions: adminRolePerms },
  });
  assert.equal(updRole.status, 200);
  const blockedAudit = await req('/api/v1/audit-logs', { token: presToken });
  assert.equal(blockedAudit.status, 403);

  // Per-user override: grant 'audit.view' back ONLY to this event_admin user -> succeeds (200)
  const presUser = matrix.json.users.find((u) => u.email === 'president@codezen.in');
  const ovRes = await req(`/api/v1/rbac/users/${presUser.id}`, {
    method: 'PUT',
    token: adminToken,
    body: { grant: ['audit.view'], deny: [] },
  });
  assert.equal(ovRes.status, 200);
  const allowedAudit = await req('/api/v1/audit-logs', { token: presToken });
  assert.equal(allowedAudit.status, 200);

  // Reset RBAC back to clean defaults -> event_admin keeps 'audit.view'
  const reset = await req('/api/v1/rbac/reset', { method: 'POST', token: adminToken, body: {} });
  assert.equal(reset.status, 200);
  const afterReset = await req('/api/v1/audit-logs', { token: presToken });
  assert.equal(afterReset.status, 200);
});

test('Async scrypt password hashing rejects wrong/tampered inputs and keeps exact format', async () => {
  const { hashPassword, verifyPassword } = await import('../src/security.mjs');
  const pw = randPw();
  const stored = await hashPassword(pw);
  assert.match(stored, /^scrypt:[0-9a-f]{32}:[0-9a-f]{128}$/);
  assert.equal(await verifyPassword(pw, stored), true);
  assert.equal(await verifyPassword(`${pw}x`, stored), false);
  assert.equal(await verifyPassword('', stored), false);
  assert.equal(await verifyPassword(pw, `${stored}:extra`), false);
  assert.equal(await verifyPassword(pw, 'scrypt:abc:not-hex'), false);
  assert.equal(await verifyPassword(pw, null), false);

  // HTTP login with wrong password MUST return 401 (guards against accidental un-awaited Promise)
  const badLogin = await req('/api/v1/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': '198.51.100.25' },
    body: { email: 'judge.meera@shasthra.in', password: `${TEST_PW.judge2}-wrong` },
  });
  assert.equal(badLogin.status, 401);
});
