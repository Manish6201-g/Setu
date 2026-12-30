import crypto from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { db, dbDriver, initSchema, runTx, closeDb } from './db.mjs';
import { hashPassword, newId } from './security.mjs';
import { nowIsoUtc } from './config.mjs';

function resolveSeedPassword(key, overrides = {}) {
  if (overrides[key]) return { value: overrides[key], generated: false };
  if (key === 'admin' && process.env.SEED_ADMIN_PASSWORD) {
    return { value: process.env.SEED_ADMIN_PASSWORD, generated: false };
  }
  if (process.env.SEED_DEFAULT_PASSWORD) {
    return { value: process.env.SEED_DEFAULT_PASSWORD, generated: false };
  }
  return { value: crypto.randomBytes(18).toString('base64url'), generated: true };
}

export async function seedDatabase({ force = false, passwords = {} } = {}) {
  await initSchema();

  const existing = (await db.prepare('SELECT COUNT(*) AS c FROM events').get()).c;
  if (existing > 0 && !force) return { seeded: false, reason: 'Database already populated' };

  if (force) {
    if (dbDriver === 'postgres') {
      await db.exec(`
        TRUNCATE TABLE
          evaluation_corrections, evaluation_scores, evaluations, evaluation_criteria, rubric_versions,
          judge_team_assignments, judge_lab_assignments, judges,
          movement_logs, coordinator_lab_assignments, checkin_logs, lab_allocations, labs,
          team_members, teams, participants, volunteers, schedule_items, incidents, announcements,
          audit_logs, sessions, users, event_settings, events
        CASCADE;
      `);
    } else {
      await db.exec(`
        PRAGMA foreign_keys = OFF;
        DELETE FROM evaluation_corrections;
        DELETE FROM evaluation_scores;
        DELETE FROM evaluations;
        DELETE FROM evaluation_criteria;
        DELETE FROM rubric_versions;
        DELETE FROM judge_team_assignments;
        DELETE FROM judge_lab_assignments;
        DELETE FROM judges;
        DELETE FROM movement_logs;
        DELETE FROM coordinator_lab_assignments;
        DELETE FROM checkin_logs;
        DELETE FROM lab_allocations;
        DELETE FROM labs;
        DELETE FROM team_members;
        DELETE FROM teams;
        DELETE FROM participants;
        DELETE FROM volunteers;
        DELETE FROM schedule_items;
        DELETE FROM incidents;
        DELETE FROM announcements;
        DELETE FROM audit_logs;
        DELETE FROM sessions;
        DELETE FROM users;
        DELETE FROM event_settings;
        DELETE FROM events;
        PRAGMA foreign_keys = ON;
      `);
    }
  }

  const generatedCredentials = [];

  await runTx(async () => {
    const ts = nowIsoUtc();
    const eventId = newId();

    // 1. Active Event Edition: SHASTRA 2027
    await db.prepare(
      `INSERT INTO events (id, code, name, theme, organiser, venue, starts_at, ends_at, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active', ?)`
    ).run(
      eventId,
      'SHASTRA-2027',
      'SHASTRA 2027',
      'Mind Over Weapon',
      'CodeZen, CGC University Mohali',
      'CGC University Mohali, Landran, Punjab',
      '2027-02-20T03:30:00.000Z',
      '2027-02-21T09:30:00.000Z',
      ts
    );

    // 2. Users (passwords come from args, env vars, or random generation — no hardcoded passwords)
    const userDefs = [
      ['admin', 'admin@shasthra.in', 'Manish Sharma', '+91 98765 00001', 'super_admin'],
      ['president', 'president@codezen.in', 'Riya Kapoor', '+91 98765 00002', 'event_admin'],
      ['checkin', 'checkin@shasthra.in', 'Ananya Verma', '+91 98765 00003', 'checkin_coordinator'],
      ['coord1', 'coord.lab04@shasthra.in', 'Kabir Mehta', '+91 98765 00011', 'lab_coordinator'],
      ['coord2', 'coord.lab01@shasthra.in', 'Sneha Gill', '+91 98765 00012', 'lab_coordinator'],
      ['coord3', 'coord.lab07@shasthra.in', 'Rohan Arora', '+91 98765 00013', 'lab_coordinator'],
      ['judge1', 'judge.arjun@shasthra.in', 'Dr. Arjun Malhotra', '+91 98765 00021', 'judge'],
      ['judge2', 'judge.meera@shasthra.in', 'Meera Nair', '+91 98765 00022', 'judge'],
      ['partLeader', 'aarav@team.shasthra.in', 'Aarav Sharma', '+91 98765 11001', 'team_leader'],
    ];
    const users = {};

    const insertUser = db.prepare(
      `INSERT INTO users (id, email, password_hash, full_name, phone, role_code, is_active, mfa_enabled, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?, ?)`
    );
    for (const [key, email, name, phone, role] of userDefs) {
      const id = newId();
      const { value: pw, generated } = resolveSeedPassword(key, passwords);
      users[key] = { id, email, name, phone, role };
      await insertUser.run(id, email, await hashPassword(pw), name, phone, role, 0, ts, ts);
      if (generated) generatedCredentials.push({ role, email, password: pw });
    }

    // 3. Labs (sample university labs — flagged as pending university confirmation)
    const labDefs = [
      { code: 'LAB-01', name: 'AI & Systems Lab', building: 'Block A', floor: '2nd Floor', desc: 'High-speed LAN, 60 workstations, projector', cap: 60 },
      { code: 'LAB-02', name: 'Cloud Computing Lab', building: 'Block A', floor: '3rd Floor', desc: 'Power strips on every row, dual AP Wi-Fi', cap: 60 },
      { code: 'LAB-04', name: 'Cyber & Core Lab', building: 'Block B', floor: '1st Floor', desc: 'Main demo corner, AC, dedicated UPS', cap: 64 },
      { code: 'LAB-05', name: 'Innovation Studio', building: 'Block B', floor: '2nd Floor', desc: 'Collaborative tables, whiteboard walls', cap: 56 },
      { code: 'LAB-07', name: 'Software Eng. Lab', building: 'Block C', floor: '1st Floor', desc: 'Quiet coding zone, ethernet drops', cap: 60 },
      { code: 'LAB-09', name: 'IoT & Hardware Lab', building: 'Block C', floor: '2nd Floor', desc: 'Hardware soldering bay & safety kit', cap: 48 },
    ];
    const labIds = {};
    const insertLab = db.prepare(
      `INSERT INTO labs (id, event_id, code, name, building, floor, venue_description, seat_capacity, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'active')`
    );
    for (const l of labDefs) {
      const id = newId();
      labIds[l.code] = id;
      await insertLab.run(id, eventId, l.code, l.name, l.building, l.floor, l.desc, l.cap);
    }

    // 5. Teams & Participants (8 sample teams, 40 participants)
    const teamDefs = [
      {
        code: 'SH27-T001', name: 'Neural Knights', track: 'Healthcare, MedTech & Social Impact', lab: 'LAB-04',
        title: 'MedTriage AI', problem: 'Rural primary health clinics lack fast, multilingual symptom triage during emergencies.',
        abstract: 'Offline-first clinical triage assistant with voice input in Hindi/Punjabi/English and risk escalation.',
        stack: 'Next.js, FastAPI, ONNX, PostgreSQL', repo: 'https://github.com/shasthra-demo/medtriage-ai',
        demo: 'https://medtriage-demo.example.com', slides: 'https://slides.example.com/medtriage', status: 'submitted',
        members: ['Aarav Sharma', 'Diya Verma', 'Vihaan Gupta', 'Sanya Malhotra', 'Arjun Khanna'],
        states: ['IN', 'IN', 'IN', 'OUT', 'OUT'], // Demonstrates exact PDF rule: 3 IN, 2 OUT!
      },
      {
        code: 'SH27-T002', name: 'Cipher Sentinels', track: 'Cybersecurity, Blockchain & Digital Trust', lab: 'LAB-04',
        title: 'ZeroTrust Campus', problem: 'Campus IoT devices frequently run weak defaults without traffic anomaly visibility.',
        abstract: 'Lightweight eBPF telemetry agent paired with automated VLAN quarantine recommendations.',
        stack: 'Go, React, eBPF, SQLite', repo: 'https://github.com/shasthra-demo/zerotrust-campus',
        demo: '', slides: 'https://slides.example.com/zerotrust', status: 'submitted',
        members: ['Raghav Sood', 'Mehak Preet', 'Tanvi Sharma', 'Kunal Jain', 'Nikhil Rao'],
        states: ['IN', 'IN', 'IN', 'IN', 'OUT'],
      },
      {
        code: 'SH27-T003', name: 'GreenGrid', track: 'Smart Cities, IoT & Sustainable Innovation', lab: 'LAB-01',
        title: 'SolarPulse Forecast', problem: 'Hostel & campus microgrids waste peak solar due to static load scheduling.',
        abstract: 'Weather-aware demand response scheduler predicting 6-hour rooftop solar generation.',
        stack: 'Python, PyTorch, Node.js, TimescaleDB', repo: 'https://github.com/shasthra-demo/solarpulse',
        demo: 'https://solarpulse-demo.example.com', slides: '', status: 'submitted',
        members: ['Pranav Iyer', 'Aisha Khan', 'Ritika Jain', 'Siddharth Paul', 'Gaurav Singh'],
        states: ['IN', 'IN', 'IN', 'IN', 'IN'],
      },
      {
        code: 'SH27-T004', name: 'Orbit Builders', track: 'Smart Cities, IoT & Sustainable Innovation', lab: 'LAB-01',
        title: 'CrowdFlow Transit', problem: 'University shuttle congestion causes unpredictable wait times at peak hours.',
        abstract: 'Anonymous seat-count estimation + dynamic shuttle dispatch dashboard for campus transport.',
        stack: 'TypeScript, React, Express, Redis', repo: 'https://github.com/shasthra-demo/crowdflow',
        demo: '', slides: '', status: 'draft',
        members: ['Zoya Ali', 'Manav Tiwari', 'Harleen Kaur', 'Chirag Bansal', 'Esha Gupta'],
        states: ['IN', 'IN', 'OUT', 'IN', 'IN'],
      },
      {
        code: 'SH27-T005', name: 'ByteForge', track: 'Cybersecurity, Blockchain & Digital Trust', lab: 'LAB-02',
        title: 'VerifyCert Lite', problem: 'Event & university certificates are easy to forge and slow to verify for recruiters.',
        abstract: 'Tamper-evident signed credential ledger with instant QR verification and revocation support.',
        stack: 'Node.js, Ed25519, Vite, PostgreSQL', repo: 'https://github.com/shasthra-demo/verifycert',
        demo: 'https://verifycert.example.com', slides: 'https://slides.example.com/verifycert', status: 'submitted',
        members: ['Vikram Sethi', 'Anika Bose', 'Tushar Arora', 'Palak Jain', 'Varun Dutta'],
        states: ['IN', 'IN', 'IN', 'IN', 'IN'],
      },
      {
        code: 'SH27-T006', name: 'PulseCraft', track: 'Healthcare, MedTech & Social Impact', lab: 'LAB-02',
        title: 'CareLoop Reminders', problem: 'Elderly patients miss chronic medication schedules and lack caregiver alerts.',
        abstract: 'SMS + missed-dose confirmation loop with local language audio reminders.',
        stack: 'Flutter, Node.js, Twilio, SQLite', repo: '', demo: '', slides: '', status: 'draft',
        members: ['Neha Sharma', 'Parth Kulkarni', 'Shruti Mishra', 'Aditya Roy', 'Kriti Nair'],
        states: ['NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN'],
      },
      {
        code: 'SH27-T007', name: 'KisanLens', track: 'Artificial Intelligence & Emerging Technologies', lab: 'LAB-09',
        title: 'CropShield Vision', problem: 'Early blight in Punjab wheat crops goes undetected until yield loss occurs.',
        abstract: 'Phone-camera leaf pathology classifier with actionable organic treatment guidelines.',
        stack: 'TensorFlow Lite, React PWA, FastAPI', repo: 'https://github.com/shasthra-demo/cropshield',
        demo: '', slides: 'https://slides.example.com/cropshield', status: 'submitted',
        members: ['Jaspreet Singh', 'Navdeep Kaur', 'Samarjeet Gill', 'Muskan Jindal', 'Lakshay Garg'],
        states: ['IN', 'IN', 'IN', 'IN', 'IN'],
      },
      {
        code: 'SH27-T008', name: 'CivicStack', track: 'Open Innovation – Beyond Boundaries', lab: null, // Unallocated team for testing!
        title: 'DrainWatch Mohali', problem: 'Urban waterlogging complaints lack geo-tagged severity prioritization.',
        abstract: 'Citizen photo reporting with automated flood-depth estimation and ward escalation.',
        stack: 'React, Leaflet, Node.js, PostgreSQL', repo: '', demo: '', slides: '', status: 'draft',
        members: ['Akash Verma', 'Bhavna Sharma', 'Deepak Chauhan', 'Rhea Kapoor', 'Surya Nair'],
        states: ['NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN', 'NOT_CHECKED_IN'],
      },
    ];

    const colleges = ['CGC University Mohali', 'PEC Chandigarh', 'NIT Jalandhar', 'Thapar University', 'Chitkara University', 'UIET Chandigarh'];
    const insertTeam = db.prepare(
      `INSERT INTO teams (id, event_id, team_code, name, track, project_title, problem_statement, abstract_text, tech_stack, repo_url, demo_url, slides_url, submission_status, submitted_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertPart = db.prepare(
      `INSERT INTO participants (id, event_id, user_id, registration_code, full_name, email, phone, college, branch, year_of_study, dietary_pref, tshirt_size, verified, checked_in, checked_in_at, movement_state, last_movement_at, qr_token, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const insertTm = db.prepare(
      `INSERT INTO team_members (id, team_id, participant_id, is_leader, is_active, joined_at) VALUES (?, ?, ?, ?, 1, ?)`
    );
    const insertAlloc = db.prepare(
      `INSERT INTO lab_allocations (id, event_id, team_id, lab_id, seats_used, is_active, allocated_by, reason, allocated_at)
       VALUES (?, ?, ?, ?, ?, 1, ?, 'Initial team check-in allocation', ?)`
    );
    const insertMove = db.prepare(
      `INSERT INTO movement_logs (id, event_id, participant_id, team_id, lab_id, actor_id, actor_name, direction, reason, remarks, is_correction, recorded_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    );

    const teamIds = {};
    let pSeq = 101;
    const oneHourAgo = new Date(Date.now() - 62 * 60 * 1000).toISOString(); // Flagged long-duration OUT!
    const twelveMinAgo = new Date(Date.now() - 12 * 60 * 1000).toISOString();
    const twoHoursAgo = new Date(Date.now() - 120 * 60 * 1000).toISOString();

    for (let tIdx = 0; tIdx < teamDefs.length; tIdx++) {
      const td = teamDefs[tIdx];
      const teamId = newId();
      teamIds[td.code] = teamId;
      await insertTeam.run(
        teamId, eventId, td.code, td.name, td.track, td.title, td.problem, td.abstract, td.stack,
        td.repo || null, td.demo || null, td.slides || null, td.status,
        td.status === 'submitted' ? twoHoursAgo : null, ts
      );

      for (let mIdx = 0; mIdx < td.members.length; mIdx++) {
        const mName = td.members[mIdx];
        const pid = newId();
        const regCode = `SH27-P${String(pSeq++).padStart(4, '0')}`;
        const qrToken = `SH27:${regCode}:KEY${tIdx}${mIdx}`;
        const state = td.states[mIdx];
        const checkedIn = state !== 'NOT_CHECKED_IN' ? 1 : 0;
        const verified = checkedIn || tIdx < 7 ? 1 : 0;
        const isLeader = mIdx === 0;
        const linkedUserId = tIdx === 0 && mIdx === 0 ? users.partLeader.id : null;
        const email = linkedUserId ? users.partLeader.email : `${mName.toLowerCase().replace(/[^a-z]/g, '.')}@college.edu`;
        const lastMoveAt = state === 'OUT' ? (tIdx === 0 && mIdx === 3 ? oneHourAgo : twelveMinAgo) : (checkedIn ? twoHoursAgo : null);

        await insertPart.run(
          pid, eventId, linkedUserId, regCode, mName, email,
          `+91 98100 ${String(pSeq).padStart(5, '0')}`,
          colleges[(tIdx + mIdx) % colleges.length],
          mIdx % 2 === 0 ? 'CSE' : 'IT / AI-DS',
          mIdx < 2 ? '3rd Year' : '2nd Year',
          mIdx % 4 === 0 ? 'Jain' : 'Veg',
          ['M', 'L', 'XL', 'M', 'S'][mIdx],
          verified, checkedIn, checkedIn ? twoHoursAgo : null, state, lastMoveAt, qrToken, ts
        );
        await insertTm.run(newId(), teamId, pid, isLeader ? 1 : 0, ts);

        if (checkedIn && td.lab) {
          await db.prepare(
            `INSERT INTO checkin_logs (id, event_id, participant_id, actor_id, actor_name, checkpoint, recorded_at)
             VALUES (?, ?, ?, ?, ?, 'Main Registration Desk', ?)`
          ).run(newId(), eventId, pid, users.checkin.id, users.checkin.name, twoHoursAgo);

          if (state === 'OUT') {
            await insertMove.run(
              newId(), eventId, pid, teamId, labIds[td.lab],
              users.coord1.id, users.coord1.name,
              'OUT',
              mIdx === 3 ? 'Medical' : 'Refreshment',
              mIdx === 3 ? 'Went to first-aid desk near Block B lobby' : 'Tea break outside lab',
              lastMoveAt
            );
          }
        }
      }

      if (td.lab) {
        await insertAlloc.run(newId(), eventId, teamId, labIds[td.lab], td.members.length, users.checkin.name, twoHoursAgo);
      }
    }

    // 6. Coordinator Assignments (Active + Upcoming)
    const shiftStart = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
    const shiftEnd = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();
    const nextStart = new Date(Date.now() + 5 * 60 * 60 * 1000).toISOString();
    const nextEnd = new Date(Date.now() + 13 * 60 * 60 * 1000).toISOString();

    await db.prepare(
      `INSERT INTO coordinator_lab_assignments (id, event_id, coordinator_id, coordinator_code, lab_id, venue, duty_date, shift_label, reporting_time, start_time, end_time, status, is_extended, created_at)
       VALUES (?, ?, ?, 'CZ-CO-001', ?, 'Block B, 1st Floor (LAB-04)', 'Event Day 1', 'Day Shift (08:00 AM–04:00 PM)', '07:45 AM', ?, ?, 'active', 0, ?)`
    ).run(newId(), eventId, users.coord1.id, labIds['LAB-04'], shiftStart, shiftEnd, ts);

    await db.prepare(
      `INSERT INTO coordinator_lab_assignments (id, event_id, coordinator_id, coordinator_code, lab_id, venue, duty_date, shift_label, reporting_time, start_time, end_time, status, is_extended, created_at)
       VALUES (?, ?, ?, 'CZ-CO-002', ?, 'Block A, 2nd Floor (LAB-01)', 'Event Day 1', 'Day Shift (08:00 AM–04:00 PM)', '07:45 AM', ?, ?, 'active', 0, ?)`
    ).run(newId(), eventId, users.coord2.id, labIds['LAB-01'], shiftStart, shiftEnd, ts);

    await db.prepare(
      `INSERT INTO coordinator_lab_assignments (id, event_id, coordinator_id, coordinator_code, lab_id, venue, duty_date, shift_label, reporting_time, start_time, end_time, status, is_extended, created_at)
       VALUES (?, ?, ?, 'CZ-CO-003', ?, 'Block C, 1st Floor (LAB-07)', 'Event Day 1', 'Night Shift (04:00 PM–12:00 AM)', '03:45 PM', ?, ?, 'upcoming', 0, ?)`
    ).run(newId(), eventId, users.coord3.id, labIds['LAB-07'], nextStart, nextEnd, ts);

    // 7. Judges, Lab/Team Assignments & Versioned Rubric (6 criteria × 10 max marks = 60 total across all tracks)
    const judge1Id = newId();
    const judge2Id = newId();
    await db.prepare(`INSERT INTO judges (id, event_id, user_id, judge_code, organisation, expertise, weight) VALUES (?, ?, ?, 'CZ-JD-001', 'Google Developer Expert / IIT Ropar', 'AI Systems & Cloud Architecture', 1.0)`).run(judge1Id, eventId, users.judge1.id);
    await db.prepare(`INSERT INTO judges (id, event_id, user_id, judge_code, organisation, expertise, weight) VALUES (?, ?, ?, 'CZ-JD-002', 'Principal Engineer, Atlassian', 'Security, Distributed Systems & Product', 1.0)`).run(judge2Id, eventId, users.judge2.id);

    await db.prepare(
      `INSERT INTO judge_lab_assignments (id, event_id, judge_id, lab_id, venue, duty_date, reporting_time, start_time, end_time, round_name)
       VALUES (?, ?, ?, ?, 'Block B, 1st Floor (LAB-04)', 'Event Day 2', '09:30 AM', '2027-02-21T04:00:00.000Z', '2027-02-21T08:00:00.000Z', 'Final Evaluation')`
    ).run(newId(), eventId, judge1Id, labIds['LAB-04']);
    await db.prepare(
      `INSERT INTO judge_lab_assignments (id, event_id, judge_id, lab_id, venue, duty_date, reporting_time, start_time, end_time, round_name)
       VALUES (?, ?, ?, ?, 'Block A, 2nd Floor (LAB-01)', 'Event Day 2', '09:30 AM', '2027-02-21T04:00:00.000Z', '2027-02-21T08:00:00.000Z', 'Final Evaluation')`
    ).run(newId(), eventId, judge2Id, labIds['LAB-01']);

    // Assign specific teams to judges (team-level isolation!)
    const j1Teams = ['SH27-T001', 'SH27-T002', 'SH27-T003'];
    const j2Teams = ['SH27-T001', 'SH27-T005', 'SH27-T007'];
    for (const tc of j1Teams) {
      await db.prepare(`INSERT INTO judge_team_assignments (id, event_id, judge_id, team_id, round_name, assigned_at) VALUES (?, ?, ?, ?, 'Final Evaluation', ?)`).run(newId(), eventId, judge1Id, teamIds[tc], ts);
    }
    for (const tc of j2Teams) {
      await db.prepare(`INSERT INTO judge_team_assignments (id, event_id, judge_id, team_id, round_name, assigned_at) VALUES (?, ?, ?, ?, 'Final Evaluation', ?)`).run(newId(), eventId, judge2Id, teamIds[tc], ts);
    }

    // Rubric v1 (Uniform scale: max 10 marks per criterion across every track = 60 total)
    const rubricId = newId();
    await db.prepare(`INSERT INTO rubric_versions (id, event_id, version, title, total_marks, is_active, created_at) VALUES (?, ?, 1, 'SHASTRA 2027 Standard Rubric', 60, 1, ?)`).run(rubricId, eventId, ts);
    const criteriaDefs = [
      { name: 'Innovation and originality', desc: 'Novelty of idea and differentiation from existing solutions', max: 10 },
      { name: 'Technical implementation', desc: 'Architecture quality, working prototype, reliability and code craft', max: 10 },
      { name: 'Problem relevance', desc: 'Clarity of problem statement and fit with real-world needs', max: 10 },
      { name: 'Practical feasibility', desc: 'Deployment viability, cost practicality and operational readiness', max: 10 },
      { name: 'Presentation and demonstration', desc: 'Clarity of pitch, live demo stability and Q&A handling', max: 10 },
      { name: 'Impact and scalability', desc: 'Potential reach, adoption path and scalability under growth', max: 10 },
    ];
    const critIds = [];
    for (let idx = 0; idx < criteriaDefs.length; idx++) {
      const c = criteriaDefs[idx];
      const cid = newId();
      critIds.push(cid);
      await db.prepare(`INSERT INTO evaluation_criteria (id, rubric_version_id, name, description, max_marks, sort_order) VALUES (?, ?, ?, ?, ?, ?)`).run(cid, rubricId, c.name, c.desc, c.max, idx + 1);
    }

    // Seed submitted evaluations + 1 draft for live Overall (1st/2nd/3rd) & Track Winners demo (each criterion max 10, total 60)
    const evalRows = [
      { judge: judge1Id, team: 'SH27-T003', status: 'submitted', scores: [9, 9.5, 9, 8.5, 9, 9], fb: 'Outstanding solar forecasting accuracy and clean demand-response dashboard.' },
      { judge: judge1Id, team: 'SH27-T001', status: 'submitted', scores: [9, 8.5, 9, 8.5, 9, 8], fb: 'Compelling offline-first clinical workflow. Voice model performed reliably.' },
      { judge: judge2Id, team: 'SH27-T001', status: 'submitted', scores: [8.5, 8.5, 9.5, 8, 8, 8.5], fb: 'Strong rural impact case; consider adding audit logs for clinician overrides.' },
      { judge: judge1Id, team: 'SH27-T002', status: 'draft', scores: [8, 8, 8.5, 7.5, 7, 7], fb: 'Good eBPF prototype; waiting to verify live quarantine demo.' },
      { judge: judge2Id, team: 'SH27-T005', status: 'submitted', scores: [8, 8, 8, 9, 8.5, 8], fb: 'Clean cryptography design and instant QR verification UX.' },
      { judge: judge2Id, team: 'SH27-T007', status: 'submitted', scores: [8, 7.5, 8.5, 8.5, 8, 8], fb: 'Practical on-device crop blight detection with multilingual guidance.' },
    ];
    for (const ev of evalRows) {
      const eid = newId();
      const total = ev.scores.reduce((a, b) => a + b, 0);
      await db.prepare(
        `INSERT INTO evaluations (id, event_id, judge_id, team_id, rubric_version_id, round_name, status, total_score, overall_feedback, is_locked, submitted_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 'Final Evaluation', ?, ?, ?, ?, ?, ?)`
      ).run(eid, eventId, ev.judge, teamIds[ev.team], rubricId, ev.status, total, ev.fb, ev.status === 'submitted' ? 1 : 0, ev.status === 'submitted' ? ts : null, ts);
      for (let i = 0; i < ev.scores.length; i++) {
        await db.prepare(`INSERT INTO evaluation_scores (id, evaluation_id, criterion_id, marks, comment) VALUES (?, ?, ?, ?, '')`).run(newId(), eid, critIds[i], ev.scores[i]);
      }
    }

    // 8. Volunteers (standalone — Departments & Tasks removed per scope change)
    const volDefs = [
      { group: 'Technical', name: 'Amanpreet Singh', resp: 'QR Check-in Support', shift: 'Day Shift (07:30–16:00)', sup: 'Devansh Joshi', att: 'present', ec: '+91 98111 22001' },
      { group: 'Operations', name: 'Ritika Verma', resp: 'Lab 04 Runner', shift: 'Day Shift (08:00–16:00)', sup: 'Simran Kaur', att: 'present', ec: '+91 98111 22002' },
      { group: 'PR & Helpdesk', name: 'Samar Kapoor', resp: 'Judge Escort & Helpdesk', shift: 'Day Shift (09:00–17:00)', sup: 'Karan Bedi', att: 'scheduled', ec: '+91 98111 22003' },
      { group: 'Coordination', name: 'Tanya Bhatia', resp: 'Volunteer Attendance Desk', shift: 'Night Shift (16:00–00:00)', sup: 'Ishita Bhatia', att: 'scheduled', ec: '+91 98111 22004' },
    ];
    for (let i = 0; i < volDefs.length; i++) {
      const v = volDefs[i];
      await db.prepare(
        `INSERT INTO volunteers (id, event_id, volunteer_code, team_group, full_name, responsibility, shift_label, supervisor, attendance_status, emergency_contact)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(newId(), eventId, `CZ-VL-${String(i + 1).padStart(3, '0')}`, v.group, v.name, v.resp, v.shift, v.sup, v.att, v.ec);
    }

    // 10. Event Schedule
    const schedDefs = [
      ['Registration & QR Check-in', 'Operations', 'Block A Atrium', 'Day 1', '2027-02-20T02:30:00.000Z', '2027-02-20T04:00:00.000Z', 'Team verification, kit distribution and team-wise lab allocation.'],
      ['Opening Ceremony', 'Ceremony', 'Main Auditorium', 'Day 1', '2027-02-20T04:00:00.000Z', '2027-02-20T05:00:00.000Z', 'Keynote, rules briefing and problem statement reveal.'],
      ['Hackathon Build Starts', 'Milestone', 'All Assigned Labs', 'Day 1', '2027-02-20T05:30:00.000Z', '2027-02-20T06:00:00.000Z', '24-hour coding clock officially begins.'],
      ['Mentoring Round 1', 'Mentoring', 'Assigned Labs', 'Day 1', '2027-02-20T09:30:00.000Z', '2027-02-20T11:30:00.000Z', 'Industry mentors review architecture & problem fit.'],
      ['Dinner & Refreshment Break', 'Hospitality', 'Hostel Mess Hall', 'Day 1', '2027-02-20T14:30:00.000Z', '2027-02-20T15:30:00.000Z', 'University-provided dinner service.'],
      ['DJ Night & Midnight Energizer', 'Culture', 'Central Lawn', 'Day 1', '2027-02-20T17:30:00.000Z', '2027-02-20T19:00:00.000Z', 'Short break zone for teams; lab movement tracked as OUT/IN.'],
      ['Final Code Freeze & Judging', 'Judging', 'Labs 01–09', 'Day 2', '2027-02-21T04:00:00.000Z', '2027-02-21T07:30:00.000Z', 'Independent rubric evaluations by assigned judges.'],
      ['Prize Distribution & Closing', 'Ceremony', 'Main Auditorium', 'Day 2', '2027-02-21T08:00:00.000Z', '2027-02-21T09:30:00.000Z', 'Winner announcement, certificates and closing vote of thanks.'],
    ];
    for (const s of schedDefs) {
      await db.prepare(
        `INSERT INTO schedule_items (id, event_id, title, category, venue, day_label, starts_at, ends_at, description)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(newId(), eventId, ...s);
    }

    // 11. Incidents & Announcements
    await db.prepare(`INSERT INTO incidents (id, event_id, title, category, severity, location, description, owner, status, reported_by, reported_at, updated_at) VALUES (?, ?, 'Intermittent Wi-Fi packet loss on Row 4', 'Network', 'high', 'LAB-04 (Block B)', 'Two teams reported brief disconnects near window seats. IT Cell inspecting AP-B14.', 'Devansh Joshi', 'investigating', 'Kabir Mehta', ?, ?)`).run(newId(), eventId, ts, ts);
    await db.prepare(`INSERT INTO incidents (id, event_id, title, category, severity, location, description, owner, status, reported_by, reported_at, updated_at) VALUES (?, ?, 'Participant requested ice pack for mild sprain', 'Medical', 'medium', 'Block B Lobby', 'Checked out via coordinator movement log (Reason: Medical). Campus nurse notified.', 'Medical Desk', 'open', 'Kabir Mehta', ?, ?)`).run(newId(), eventId, ts, ts);

    await db.prepare(`INSERT INTO announcements (id, event_id, title, message, audience, priority, created_by, created_at) VALUES (?, ?, 'Welcome to SHASTRA 2027 — Mind Over Weapon', 'All participants must complete QR check-in at Block A Atrium. Lab assignments are team-wise; keep your digital slip handy.', 'all', 'important', 'Manish Sharma', ?)`).run(newId(), eventId, ts);
    await db.prepare(`INSERT INTO announcements (id, event_id, title, message, audience, priority, created_by, created_at) VALUES (?, ?, 'Coordinator Reminder: Lab-Only IN/OUT Policy', 'Record every participant exit with a reason (Refreshment, Washroom, Medical, Personal, Other) and mark IN immediately upon return.', 'coordinators', 'urgent', 'Manish Sharma', ?)`).run(newId(), eventId, ts);
    await db.prepare(`INSERT INTO announcements (id, event_id, title, message, audience, priority, created_by, created_at) VALUES (?, ?, 'Judge Briefing at 09:30 AM (Day 2)', 'Evaluation uses Standard Rubric v1 (6 criteria × 10 max marks = 60 total across all 6 tracks). Final submissions lock immediately; contact Event Admin for approved corrections.', 'judges', 'normal', 'Manish Sharma', ?)`).run(newId(), eventId, ts);

    // 15. Initial Audit Entry
    await db.prepare(`INSERT INTO audit_logs (id, event_id, actor_id, actor_name, actor_role, action, entity_type, entity_id, reason, recorded_at) VALUES (?, ?, ?, 'System', 'system', 'system.seeded', 'event', ?, 'Sample SHASTRA 2027 operational dataset loaded for preview (replace before production).', ?)`).run(newId(), eventId, users.admin.id, eventId, ts);
  });

  return { seeded: true, generatedCredentials };
}

// Allow CLI execution: node apps/api/src/seed.mjs --force
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const force = process.argv.includes('--force');
  const res = await seedDatabase({ force });
  console.log('Seed result:', { seeded: res.seeded, reason: res.reason });
  if (res.generatedCredentials?.length) {
    console.log('Generated one-time local seed passwords (not stored in code):');
    for (const c of res.generatedCredentials) {
      console.log(`  [${c.role}] ${c.email} -> ${c.password}`);
    }
  }
  await closeDb();
}
