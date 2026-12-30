import { db, getEventIdFromReq, runTx } from '../db.mjs';
import { requireRoles, newId, HttpError } from '../security.mjs';
import { ADMIN_ROLES, nowIsoUtc } from '../config.mjs';
import { logAudit } from '../audit.mjs';
import { sendCsv } from '../router.mjs';
import { requirePermission } from '../rbac.mjs';

/**
 * RFC-4180 compliant CSV parser (zero-dependency).
 * Supports quoted fields, escaped quotes (""), commas/newlines inside quotes, CRLF & LF, and UTF-8 BOM.
 */
export function parseCsv(text) {
  const clean = String(text || '').replace(/^\uFEFF/, '');
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];
    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && clean[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((c) => c.length > 0)) rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  row.push(field.trim());
  if (row.some((c) => c.length > 0)) rows.push(row);

  if (rows.length < 2) {
    throw new HttpError(400, 'CSV must include a header row and at least one participant row.');
  }

  const headers = rows[0].map((h) => h.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, ''));
  return { headers, dataRows: rows.slice(1) };
}

const HEADER_ALIASES = {
  external_registration_id: ['external_registration_id', 'external_id', 'registration_id', 'reg_id', 'reg_code', 'registration_code', 'ticket_id'],
  full_name: ['full_name', 'name', 'participant_name', 'student_name'],
  email: ['email', 'email_address', 'mail'],
  phone: ['phone', 'mobile', 'phone_number', 'contact', 'whatsapp'],
  college: ['college', 'university', 'institution', 'institute', 'organization'],
  branch: ['branch', 'department', 'course', 'degree'],
  year_of_study: ['year_of_study', 'year', 'semester'],
  team_name: ['team_name', 'team', 'squad'],
  track: ['track', 'theme', 'category', 'domain'],
  is_leader: ['is_leader', 'leader', 'team_leader', 'role'],
};

function findCol(headers, key) {
  const aliases = HEADER_ALIASES[key] || [key];
  return headers.findIndex((h) => aliases.includes(h));
}

function isEmailValid(e) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);
}

function parseBoolLeader(val) {
  const s = String(val || '').trim().toLowerCase();
  return ['1', 'true', 'yes', 'y', 'leader', 'team leader'].includes(s);
}

/**
 * Validates CSV rows, detects duplicates inside the CSV and existing records in the DB.
 * Matching priority: external_registration_id -> registration_code -> email (lower-cased).
 */
export async function analyzeCsvImport(csvText, eventId) {
  const { headers, dataRows } = parseCsv(csvText);
  if (dataRows.length > 2000) {
    throw new HttpError(400, 'Maximum 2,000 rows per CSV import batch.');
  }

  const idx = {
    extId: findCol(headers, 'external_registration_id'),
    fullName: findCol(headers, 'full_name'),
    email: findCol(headers, 'email'),
    phone: findCol(headers, 'phone'),
    college: findCol(headers, 'college'),
    branch: findCol(headers, 'branch'),
    year: findCol(headers, 'year_of_study'),
    teamName: findCol(headers, 'team_name'),
    track: findCol(headers, 'track'),
    isLeader: findCol(headers, 'is_leader'),
  };

  if (idx.fullName === -1 || idx.email === -1) {
    throw new HttpError(400, 'CSV header must include at least "full_name" (or "name") and "email" columns.');
  }

  const existingByExt = new Map();
  const existingByReg = new Map();
  const existingByEmail = new Map();
  for (const p of await db.prepare('SELECT id, registration_code, external_registration_id, email FROM participants WHERE event_id = ?').all(eventId)) {
    if (p.external_registration_id) existingByExt.set(p.external_registration_id.toLowerCase(), p);
    if (p.registration_code) existingByReg.set(p.registration_code.toLowerCase(), p);
    if (p.email) existingByEmail.set(p.email.toLowerCase(), p);
  }

  const existingTeams = new Map();
  for (const t of await db.prepare('SELECT id, name, team_code FROM teams WHERE event_id = ?').all(eventId)) {
    existingTeams.set(t.name.toLowerCase(), t);
  }

  const seenExt = new Set();
  const seenEmail = new Set();
  const previewRows = [];
  let createCount = 0;
  let updateCount = 0;
  let invalidCount = 0;
  let duplicateInFileCount = 0;
  const newTeamsSet = new Set();

  dataRows.forEach((cols, i) => {
    const rowNum = i + 2; // 1-indexed including header
    const get = (k) => (idx[k] >= 0 ? String(cols[idx[k]] ?? '').trim() : '');
    const externalId = get('extId') || null;
    const fullName = get('fullName');
    const email = get('email').toLowerCase();
    const phone = get('phone') || null;
    const college = get('college') || 'CGC University Mohali';
    const branch = get('branch') || null;
    const yearOfStudy = get('year') || null;
    const teamName = get('teamName') || null;
    const track = get('track') || 'Open Innovation';
    const isLeader = parseBoolLeader(get('isLeader'));

    const errors = [];
    if (!fullName || fullName.length < 2) errors.push('Missing or too-short full_name');
    if (!email || !isEmailValid(email)) errors.push('Invalid email address');

    let isDupInFile = false;
    if (externalId) {
      const ek = externalId.toLowerCase();
      if (seenExt.has(ek)) {
        isDupInFile = true;
        errors.push(`Duplicate external_registration_id '${externalId}' in CSV`);
      } else {
        seenExt.add(ek);
      }
    }
    if (email && isEmailValid(email)) {
      if (seenEmail.has(email)) {
        isDupInFile = true;
        errors.push(`Duplicate email '${email}' in CSV`);
      } else {
        seenEmail.add(email);
      }
    }

    if (errors.length > 0) {
      if (isDupInFile) duplicateInFileCount++;
      else invalidCount++;
      previewRows.push({
        rowNum,
        action: isDupInFile ? 'duplicate' : 'invalid',
        externalId,
        fullName,
        email,
        phone,
        college,
        branch,
        yearOfStudy,
        teamName,
        track,
        isLeader,
        errors,
      });
      return;
    }

    // Match existing record (external_registration_id FIRST -> registration_code -> email)
    const matched =
      (externalId && existingByExt.get(externalId.toLowerCase())) ||
      (externalId && existingByReg.get(externalId.toLowerCase())) ||
      existingByEmail.get(email) ||
      null;

    if (teamName && !existingTeams.has(teamName.toLowerCase())) {
      newTeamsSet.add(teamName);
    }

    if (matched) {
      updateCount++;
      previewRows.push({
        rowNum,
        action: 'update',
        matchedParticipantId: matched.id,
        matchedRegCode: matched.registration_code,
        externalId,
        fullName,
        email,
        phone,
        college,
        branch,
        yearOfStudy,
        teamName,
        track,
        isLeader,
        errors: [],
      });
    } else {
      createCount++;
      previewRows.push({
        rowNum,
        action: 'create',
        externalId,
        fullName,
        email,
        phone,
        college,
        branch,
        yearOfStudy,
        teamName,
        track,
        isLeader,
        errors: [],
      });
    }
  });

  return {
    detectedHeaders: headers,
    summary: {
      totalRows: dataRows.length,
      createCount,
      updateCount,
      invalidCount,
      duplicateInFileCount,
      newTeamsCount: newTeamsSet.size,
      validCount: createCount + updateCount,
    },
    rows: previewRows,
  };
}

export function registerCsvImportRoutes(router) {
  // Download sample CSV template for external registration exports
  router.get('/api/v1/participants/import/template', async (req, res) => {
    await requirePermission(req, 'participants.import');
    const csv = [
      'external_registration_id,full_name,email,phone,college,branch,year_of_study,team_name,track,is_leader',
      'EXT-2027-001,Aanya Sharma,aanya.sharma@example.edu,+91 98765 43210,CGC University Mohali,CSE,3rd Year,Vector Minds,AI & Intelligent Systems,yes',
      'EXT-2027-002,Rohan Verma,rohan.verma@example.edu,+91 98765 43211,CGC University Mohali,IT,3rd Year,Vector Minds,AI & Intelligent Systems,no',
      'EXT-2027-003,Mehul Gupta,mehul.gupta@example.edu,+91 98765 43212,PEC Chandigarh,ECE,2nd Year,GridPulse,Sustainability & Energy,yes',
    ].join('\n');
    sendCsv(res, 'shastra-2027-registration-import-template.csv', csv);
    return undefined;
  });

  // Step 1: Validate CSV and return dry-run preview (no DB writes!)
  router.post('/api/v1/participants/import/preview', async (req) => {
    await requirePermission(req, 'participants.import');
    const eventId = await getEventIdFromReq(req);
    const csvText = String(req.body?.csvText || '');
    if (!csvText.trim()) throw new HttpError(400, 'Please upload or paste a CSV file.');
    return await analyzeCsvImport(csvText, eventId);
  });

  // Step 2: Confirm & commit valid rows transactionally (idempotent re-imports!)
  router.post('/api/v1/participants/import/confirm', async (req) => {
    const actor = await requirePermission(req, 'participants.import');
    const eventId = await getEventIdFromReq(req);
    const csvText = String(req.body?.csvText || '');
    if (!csvText.trim()) throw new HttpError(400, 'CSV content is required to confirm import.');

    const analysis = await analyzeCsvImport(csvText, eventId);
    const validRows = analysis.rows.filter((r) => r.action === 'create' || r.action === 'update');
    if (validRows.length === 0) {
      throw new HttpError(400, 'No valid rows to import. Fix validation errors and retry.');
    }

    const stats = await runTx(async () => {
      const ts = nowIsoUtc();
      let created = 0;
      let updated = 0;
      let teamsCreated = 0;
      let warnings = [];

      const findTeam = db.prepare('SELECT * FROM teams WHERE event_id = ? AND LOWER(name) = LOWER(?)');
      const getNextPSeq = async () => (await db.prepare('SELECT COUNT(*) AS c FROM participants WHERE event_id = ?').get(eventId)).c + 101;
      const getNextTSeq = async () => (await db.prepare('SELECT COUNT(*) AS c FROM teams WHERE event_id = ?').get(eventId)).c + 1;

      for (const r of validRows) {
        let participantId = r.matchedParticipantId || null;

        if (r.action === 'update' && participantId) {
          await db.prepare(
            `UPDATE participants
             SET external_registration_id = COALESCE(?, external_registration_id),
                 full_name = ?, email = ?, phone = COALESCE(?, phone),
                 college = ?, branch = COALESCE(?, branch),
                 year_of_study = COALESCE(?, year_of_study), verified = 1
             WHERE id = ? AND event_id = ?`
          ).run(r.externalId, r.fullName, r.email, r.phone, r.college, r.branch, r.yearOfStudy, participantId, eventId);
          updated++;
        } else {
          participantId = newId();
          const regCode = r.externalId && /^SH27-/i.test(r.externalId)
            ? r.externalId.toUpperCase()
            : `SH27-P${String(await getNextPSeq()).padStart(4, '0')}`;
          const finalRegCode = await db.prepare('SELECT id FROM participants WHERE registration_code = ?').get(regCode)
            ? `SH27-P${String(await getNextPSeq()).padStart(4, '0')}-${newId().slice(0, 3).toUpperCase()}`
            : regCode;
          const qrToken = `SH27:${finalRegCode}:${newId().slice(0, 8).toUpperCase()}`;

          await db.prepare(
            `INSERT INTO participants
              (id, event_id, external_registration_id, registration_code, full_name, email, phone, college, branch, year_of_study, verified, checked_in, movement_state, qr_token, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 0, 'NOT_CHECKED_IN', ?, ?)`
          ).run(
            participantId, eventId, r.externalId, finalRegCode,
            r.fullName, r.email, r.phone, r.college, r.branch, r.yearOfStudy, qrToken, ts
          );
          created++;
        }

        if (r.teamName) {
          let team = await findTeam.get(eventId, r.teamName);
          if (!team) {
            const teamId = newId();
            const teamCode = `SH27-T${String(await getNextTSeq()).padStart(3, '0')}`;
            await db.prepare(
              `INSERT INTO teams (id, event_id, team_code, name, track, submission_status, created_at)
               VALUES (?, ?, ?, ?, ?, 'draft', ?)`
            ).run(teamId, eventId, teamCode, r.teamName, r.track, ts);
            team = { id: teamId, name: r.teamName, team_code: teamCode };
            teamsCreated++;
          }

          const existingLink = await db.prepare('SELECT id FROM team_members WHERE team_id = ? AND participant_id = ?').get(team.id, participantId);
          if (!existingLink) {
            const activeAlloc = await db.prepare('SELECT * FROM lab_allocations WHERE team_id = ? AND is_active = 1').get(team.id);
            if (activeAlloc) {
              const lab = await db.prepare('SELECT * FROM labs WHERE id = ?').get(activeAlloc.lab_id);
              const usedSeats = (await db.prepare('SELECT COALESCE(SUM(seats_used),0) AS s FROM lab_allocations WHERE lab_id = ? AND is_active = 1').get(lab.id)).s;
              if (usedSeats + 1 > lab.seat_capacity) {
                warnings.push(`Row ${r.rowNum} (${r.fullName}): team '${team.name}' lab ${lab.code} is full; member imported without lab seat.`);
              } else {
                await db.prepare('UPDATE lab_allocations SET seats_used = seats_used + 1 WHERE id = ?').run(activeAlloc.id);
                await db.prepare('INSERT INTO team_members (id, team_id, participant_id, is_leader, is_active, joined_at) VALUES (?, ?, ?, ?, 1, ?)').run(newId(), team.id, participantId, r.isLeader ? 1 : 0, ts);
              }
            } else {
              await db.prepare('INSERT INTO team_members (id, team_id, participant_id, is_leader, is_active, joined_at) VALUES (?, ?, ?, ?, 1, ?)').run(newId(), team.id, participantId, r.isLeader ? 1 : 0, ts);
            }
          }
        }
      }

      await logAudit({
        eventId,
        actor,
        action: 'participants.csv_imported',
        entityType: 'participant',
        entityId: eventId,
        after: { created, updated, teamsCreated, skipped: analysis.summary.invalidCount + analysis.summary.duplicateInFileCount },
      });

      return { created, updated, teamsCreated, skipped: analysis.summary.invalidCount + analysis.summary.duplicateInFileCount, warnings };
    });

    return { status: 201, body: stats };
  });
}
