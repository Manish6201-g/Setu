import fs from 'node:fs';
import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';
import { CONFIG } from './config.mjs';
import { toPgPlaceholders } from './db-sql-util.mjs';

export const dbDriver = /^postgres(ql)?:\/\//i.test(CONFIG.databaseUrl) ? 'postgres' : 'sqlite';

const txStorage = new AsyncLocalStorage();
let sqliteDb = null;
let pgPool = null;

if (dbDriver === 'postgres') {
  const pgMod = await import('pg');
  const pg = pgMod.default || pgMod;
  // Return JS numbers for PostgreSQL BIGINT (COUNT/SUM) and NUMERIC aggregates so responses match SQLite
  pg.types.setTypeParser(20, (val) => (val === null ? null : Number(val)));
  pg.types.setTypeParser(1700, (val) => (val === null ? null : Number(val)));

  const isLocal = /localhost|127\.0\.0\.1/i.test(CONFIG.databaseUrl);
  pgPool = new pg.Pool({
    connectionString: CONFIG.databaseUrl,
    max: Math.max(2, Math.min(20, CONFIG.pgPoolMax || 10)),
    idleTimeoutMillis: 120_000,
    keepAlive: true,
    connectionTimeoutMillis: 10_000,
    statement_timeout: 10_000,
    query_timeout: 12_000,
    ssl: isLocal ? false : { rejectUnauthorized: false },
  });
} else {
  const { DatabaseSync } = await import('node:sqlite');
  fs.mkdirSync(path.dirname(CONFIG.dbPath), { recursive: true });
  sqliteDb = new DatabaseSync(CONFIG.dbPath);
  sqliteDb.exec('PRAGMA journal_mode = WAL;');
  sqliteDb.exec('PRAGMA foreign_keys = ON;');
  sqliteDb.exec('PRAGMA busy_timeout = 5000;');
}

function getPgRunner() {
  return txStorage.getStore() || pgPool;
}

export const db =
  dbDriver === 'postgres'
    ? {
        exec: async (sql) => {
          await getPgRunner().query(sql);
        },
        prepare: (sql) => {
          const pgSql = toPgPlaceholders(sql);
          return {
            get: async (...params) => {
              const res = await getPgRunner().query(pgSql, params);
              return res.rows[0];
            },
            all: async (...params) => {
              const res = await getPgRunner().query(pgSql, params);
              return res.rows;
            },
            run: async (...params) => {
              const res = await getPgRunner().query(pgSql, params);
              return { changes: res.rowCount ?? 0 };
            },
          };
        },
      }
    : sqliteDb;

export async function runTx(fn) {
  if (dbDriver === 'postgres') {
    const client = await pgPool.connect();
    try {
      await client.query('BEGIN');
      const result = await txStorage.run(client, () => fn());
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try { await client.query('ROLLBACK'); } catch {}
      throw err;
    } finally {
      client.release();
    }
  }

  sqliteDb.exec('BEGIN IMMEDIATE;');
  try {
    const result = await fn();
    sqliteDb.exec('COMMIT;');
    return result;
  } catch (err) {
    try { sqliteDb.exec('ROLLBACK;'); } catch {}
    throw err;
  }
}

export async function closeDb() {
  if (pgPool) {
    await pgPool.end();
    pgPool = null;
  } else if (sqliteDb) {
    sqliteDb.close();
  }
}

export async function initSchema() {
  if (dbDriver === 'postgres') {
    // Schema is applied via database/supabase/001_schema.sql + 002_rls_lockdown.sql
    await pgPool.query('SELECT 1');
    return;
  }

  sqliteDb.exec(`
    CREATE TABLE IF NOT EXISTS events (
      id TEXT PRIMARY KEY,
      code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      theme TEXT,
      organiser TEXT NOT NULL,
      venue TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS event_settings (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      value TEXT NOT NULL,
      UNIQUE(event_id, key)
    );

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      phone TEXT,
      role_code TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      mfa_enabled INTEGER NOT NULL DEFAULT 0,
      last_login_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      token_hash TEXT UNIQUE NOT NULL,
      expires_at TEXT NOT NULL,
      ip_address TEXT,
      user_agent TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      event_id TEXT,
      actor_id TEXT,
      actor_name TEXT,
      actor_role TEXT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      before_json TEXT,
      after_json TEXT,
      reason TEXT,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_audit_event_time ON audit_logs(event_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS participants (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id TEXT UNIQUE REFERENCES users(id) ON DELETE SET NULL,
      registration_code TEXT UNIQUE NOT NULL,
      external_registration_id TEXT,
      full_name TEXT NOT NULL,
      email TEXT NOT NULL,
      phone TEXT,
      college TEXT,
      branch TEXT,
      year_of_study TEXT,
      dietary_pref TEXT DEFAULT 'Veg',
      tshirt_size TEXT DEFAULT 'L',
      verified INTEGER NOT NULL DEFAULT 0,
      checked_in INTEGER NOT NULL DEFAULT 0,
      checked_in_at TEXT,
      movement_state TEXT NOT NULL DEFAULT 'NOT_CHECKED_IN',
      last_movement_at TEXT,
      qr_token TEXT UNIQUE NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_participants_event ON participants(event_id);
    CREATE INDEX IF NOT EXISTS idx_participants_reg ON participants(event_id, registration_code);
    CREATE INDEX IF NOT EXISTS idx_participants_state ON participants(event_id, movement_state);

    CREATE TABLE IF NOT EXISTS teams (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      team_code TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      track TEXT,
      project_title TEXT,
      problem_statement TEXT,
      abstract_text TEXT,
      tech_stack TEXT,
      repo_url TEXT,
      demo_url TEXT,
      slides_url TEXT,
      submission_status TEXT NOT NULL DEFAULT 'draft',
      submitted_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_teams_event ON teams(event_id);

    CREATE TABLE IF NOT EXISTS team_members (
      id TEXT PRIMARY KEY,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      participant_id TEXT NOT NULL REFERENCES participants(id) ON DELETE CASCADE,
      is_leader INTEGER NOT NULL DEFAULT 0,
      is_active INTEGER NOT NULL DEFAULT 1,
      joined_at TEXT NOT NULL,
      UNIQUE(team_id, participant_id)
    );
    CREATE INDEX IF NOT EXISTS idx_tm_participant ON team_members(participant_id);
    CREATE INDEX IF NOT EXISTS idx_tm_team ON team_members(team_id);

    CREATE TABLE IF NOT EXISTS labs (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      code TEXT NOT NULL,
      name TEXT NOT NULL,
      building TEXT NOT NULL,
      floor TEXT NOT NULL,
      venue_description TEXT,
      seat_capacity INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      UNIQUE(event_id, code)
    );
    CREATE INDEX IF NOT EXISTS idx_labs_event ON labs(event_id);

    CREATE TABLE IF NOT EXISTS lab_allocations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      lab_id TEXT NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
      seats_used INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      allocated_by TEXT NOT NULL,
      reason TEXT,
      allocated_at TEXT NOT NULL,
      released_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_alloc_team_active ON lab_allocations(event_id, team_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_alloc_lab_active ON lab_allocations(event_id, lab_id, is_active);
    CREATE UNIQUE INDEX IF NOT EXISTS uq_one_active_team_alloc
      ON lab_allocations(event_id, team_id) WHERE is_active = 1;

    CREATE TABLE IF NOT EXISTS checkin_logs (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      participant_id TEXT NOT NULL REFERENCES participants(id),
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      checkpoint TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_checkin_event_time ON checkin_logs(event_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS coordinator_lab_assignments (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      coordinator_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      coordinator_code TEXT NOT NULL,
      lab_id TEXT NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
      venue TEXT NOT NULL,
      duty_date TEXT NOT NULL,
      shift_label TEXT NOT NULL,
      reporting_time TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      is_extended INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_coord_assign_user ON coordinator_lab_assignments(event_id, coordinator_id);
    CREATE INDEX IF NOT EXISTS idx_coord_assign_lab ON coordinator_lab_assignments(event_id, lab_id);

    CREATE TABLE IF NOT EXISTS movement_logs (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      participant_id TEXT NOT NULL REFERENCES participants(id),
      team_id TEXT NOT NULL REFERENCES teams(id),
      lab_id TEXT NOT NULL REFERENCES labs(id),
      coordinator_assignment_id TEXT,
      actor_id TEXT NOT NULL,
      actor_name TEXT NOT NULL,
      direction TEXT NOT NULL CHECK(direction IN ('IN', 'OUT')),
      reason TEXT,
      remarks TEXT,
      is_correction INTEGER NOT NULL DEFAULT 0,
      corrects_log_id TEXT,
      approved_by TEXT,
      recorded_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_move_lab_time ON movement_logs(event_id, lab_id, recorded_at DESC);
    CREATE INDEX IF NOT EXISTS idx_move_part_time ON movement_logs(event_id, participant_id, recorded_at DESC);

    CREATE TABLE IF NOT EXISTS judges (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      user_id TEXT UNIQUE NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      judge_code TEXT UNIQUE NOT NULL,
      organisation TEXT,
      expertise TEXT,
      weight REAL NOT NULL DEFAULT 1.0
    );
    CREATE INDEX IF NOT EXISTS idx_judges_event ON judges(event_id);

    CREATE TABLE IF NOT EXISTS judge_lab_assignments (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      judge_id TEXT NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
      lab_id TEXT NOT NULL REFERENCES labs(id) ON DELETE CASCADE,
      venue TEXT NOT NULL,
      duty_date TEXT NOT NULL,
      reporting_time TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      round_name TEXT NOT NULL DEFAULT 'Final Evaluation'
    );
    CREATE INDEX IF NOT EXISTS idx_jla_judge ON judge_lab_assignments(event_id, judge_id);

    CREATE TABLE IF NOT EXISTS judge_team_assignments (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      judge_id TEXT NOT NULL REFERENCES judges(id) ON DELETE CASCADE,
      team_id TEXT NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      round_name TEXT NOT NULL DEFAULT 'Final Evaluation',
      assigned_at TEXT NOT NULL,
      UNIQUE(judge_id, team_id, round_name)
    );
    CREATE INDEX IF NOT EXISTS idx_jta_judge ON judge_team_assignments(event_id, judge_id);

    CREATE TABLE IF NOT EXISTS rubric_versions (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      version INTEGER NOT NULL,
      title TEXT NOT NULL,
      total_marks INTEGER NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL,
      UNIQUE(event_id, version)
    );

    CREATE TABLE IF NOT EXISTS evaluation_criteria (
      id TEXT PRIMARY KEY,
      rubric_version_id TEXT NOT NULL REFERENCES rubric_versions(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      description TEXT,
      max_marks INTEGER NOT NULL,
      sort_order INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS evaluations (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      judge_id TEXT NOT NULL REFERENCES judges(id),
      team_id TEXT NOT NULL REFERENCES teams(id),
      rubric_version_id TEXT NOT NULL REFERENCES rubric_versions(id),
      round_name TEXT NOT NULL DEFAULT 'Final Evaluation',
      status TEXT NOT NULL DEFAULT 'draft',
      total_score REAL NOT NULL DEFAULT 0,
      overall_feedback TEXT,
      is_locked INTEGER NOT NULL DEFAULT 0,
      submitted_at TEXT,
      updated_at TEXT NOT NULL,
      UNIQUE(judge_id, team_id, round_name)
    );
    CREATE INDEX IF NOT EXISTS idx_eval_event_team ON evaluations(event_id, team_id);

    CREATE TABLE IF NOT EXISTS evaluation_scores (
      id TEXT PRIMARY KEY,
      evaluation_id TEXT NOT NULL REFERENCES evaluations(id) ON DELETE CASCADE,
      criterion_id TEXT NOT NULL REFERENCES evaluation_criteria(id),
      marks REAL NOT NULL,
      comment TEXT,
      UNIQUE(evaluation_id, criterion_id)
    );

    CREATE TABLE IF NOT EXISTS evaluation_corrections (
      id TEXT PRIMARY KEY,
      evaluation_id TEXT NOT NULL REFERENCES evaluations(id),
      original_scores_json TEXT NOT NULL,
      new_scores_json TEXT NOT NULL,
      original_total REAL NOT NULL,
      new_total REAL NOT NULL,
      reason TEXT NOT NULL,
      approver_id TEXT NOT NULL,
      approver_name TEXT NOT NULL,
      recorded_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS volunteers (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      volunteer_code TEXT UNIQUE NOT NULL,
      team_group TEXT NOT NULL DEFAULT 'Operations',
      full_name TEXT NOT NULL,
      responsibility TEXT NOT NULL,
      shift_label TEXT NOT NULL,
      supervisor TEXT NOT NULL,
      attendance_status TEXT NOT NULL DEFAULT 'scheduled',
      emergency_contact TEXT
    );

    CREATE TABLE IF NOT EXISTS schedule_items (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      venue TEXT NOT NULL,
      day_label TEXT NOT NULL,
      starts_at TEXT NOT NULL,
      ends_at TEXT NOT NULL,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS incidents (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      severity TEXT NOT NULL,
      location TEXT,
      description TEXT NOT NULL,
      owner TEXT,
      status TEXT NOT NULL DEFAULT 'open',
      reported_by TEXT,
      reported_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS announcements (
      id TEXT PRIMARY KEY,
      event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      message TEXT NOT NULL,
      audience TEXT NOT NULL,
      target_ref TEXT,
      priority TEXT NOT NULL DEFAULT 'normal',
      created_by TEXT NOT NULL,
      created_at TEXT NOT NULL
    );
  `);

  const vCols = sqliteDb.prepare('PRAGMA table_info(volunteers)').all().map((c) => c.name);
  if (vCols.length && !vCols.includes('team_group')) {
    sqliteDb.exec(`
      PRAGMA foreign_keys = OFF;
      CREATE TABLE volunteers_new (
        id TEXT PRIMARY KEY,
        event_id TEXT NOT NULL REFERENCES events(id) ON DELETE CASCADE,
        volunteer_code TEXT UNIQUE NOT NULL,
        team_group TEXT NOT NULL DEFAULT 'Operations',
        full_name TEXT NOT NULL,
        responsibility TEXT NOT NULL,
        shift_label TEXT NOT NULL,
        supervisor TEXT NOT NULL,
        attendance_status TEXT NOT NULL DEFAULT 'scheduled',
        emergency_contact TEXT
      );
      INSERT INTO volunteers_new (id, event_id, volunteer_code, team_group, full_name, responsibility, shift_label, supervisor, attendance_status, emergency_contact)
      SELECT v.id, v.event_id, v.volunteer_code, COALESCE(d.name, 'Operations'), v.full_name, v.responsibility, v.shift_label, v.supervisor, v.attendance_status, v.emergency_contact
      FROM volunteers v LEFT JOIN departments d ON d.id = v.department_id;
      DROP TABLE volunteers;
      ALTER TABLE volunteers_new RENAME TO volunteers;
      PRAGMA foreign_keys = ON;
    `);
  }

  sqliteDb.exec(`
    PRAGMA foreign_keys = OFF;
    DROP TABLE IF EXISTS expenses;
    DROP TABLE IF EXISTS budget_categories;
    DROP TABLE IF EXISTS resources;
    DROP TABLE IF EXISTS accommodation_rooms;
    DROP TABLE IF EXISTS meal_plans;
    DROP TABLE IF EXISTS task_history;
    DROP TABLE IF EXISTS tasks;
    DROP TABLE IF EXISTS department_members;
    DROP TABLE IF EXISTS departments;
    PRAGMA foreign_keys = ON;
  `);

  const pCols = sqliteDb.prepare('PRAGMA table_info(participants)').all().map((c) => c.name);
  if (!pCols.includes('external_registration_id')) {
    sqliteDb.exec('ALTER TABLE participants ADD COLUMN external_registration_id TEXT;');
  }
  sqliteDb.exec('CREATE UNIQUE INDEX IF NOT EXISTS uq_participants_ext_reg ON participants(event_id, external_registration_id) WHERE external_registration_id IS NOT NULL;');

  sqliteDb.exec(`
    CREATE INDEX IF NOT EXISTS idx_participants_event_state ON participants(event_id, movement_state);
    CREATE INDEX IF NOT EXISTS idx_participants_user ON participants(user_id);
    CREATE INDEX IF NOT EXISTS idx_team_members_part_active ON team_members(participant_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_lab_alloc_team_active ON lab_allocations(team_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_lab_alloc_lab_active ON lab_allocations(lab_id, is_active);
    CREATE INDEX IF NOT EXISTS idx_coord_assign_event_coord ON coordinator_lab_assignments(event_id, coordinator_id, status);
    CREATE INDEX IF NOT EXISTS idx_judge_team_assign_judge ON judge_team_assignments(judge_id, event_id);
    CREATE INDEX IF NOT EXISTS idx_evaluations_event_status ON evaluations(event_id, status);
    CREATE INDEX IF NOT EXISTS idx_audit_event_time ON audit_logs(event_id, recorded_at);
  `);
}

let cachedActiveEvent = { id: null, exp: 0 };

export async function getActiveEventId() {
  const now = Date.now();
  if (cachedActiveEvent.id && cachedActiveEvent.exp > now) return cachedActiveEvent.id;
  const row = await db.prepare(`SELECT id FROM events WHERE status = 'active' ORDER BY created_at DESC LIMIT 1`).get();
  if (row?.id) cachedActiveEvent = { id: row.id, exp: now + 60_000 };
  return row?.id || null;
}

export async function getEventIdFromReq(req) {
  const requested = req.headers?.['x-event-id'] || req.query?.eventId;
  if (requested) {
    const found = await db.prepare('SELECT id FROM events WHERE id = ?').get(String(requested));
    if (found) return found.id;
  }
  return getActiveEventId();
}
