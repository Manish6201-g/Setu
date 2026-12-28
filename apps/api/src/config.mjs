import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../../..');
export const WEB_DIR = path.resolve(ROOT_DIR, 'apps/web');

// Load .env if present (zero-dependency)
const envPath = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envPath)) {
  const raw = fs.readFileSync(envPath, 'utf8');
  for (const line of raw.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let val = trimmed.slice(eq + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) process.env[key] = val;
  }
}

export const CONFIG = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 8080),
  host: process.env.HOST || '0.0.0.0',
  dbPath: path.resolve(ROOT_DIR, process.env.DB_PATH || './data/shasthra.sqlite'),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  pgPoolMax: Number(process.env.PG_POOL_MAX || 10),
  corsOrigin: process.env.CORS_ORIGIN || '',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  seedOnEmpty: process.env.SEED_ON_EMPTY !== 'false',
  sessionSecret: process.env.SESSION_SECRET || crypto.createHash('sha256').update(`shasthra-dev-${ROOT_DIR}`).digest('hex'),
  sessionCookieName: 'sc_session',
  sessionTtlMs: 24 * 60 * 60 * 1000, // 24 hours
};

export function nowIsoUtc() {
  return new Date().toISOString();
}

export function formatIst(isoUtc) {
  if (!isoUtc) return '';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(new Date(isoUtc));
  } catch {
    return String(isoUtc);
  }
}

export const MOVEMENT_REASONS = ['Refreshment', 'Washroom', 'Medical', 'Personal', 'Other'];
export const TASK_STATUSES = ['Not Started', 'In Progress', 'Under Review', 'Completed', 'Blocked', 'Cancelled'];
export const TASK_PRIORITIES = ['Low', 'Medium', 'High', 'Critical'];
export const INCIDENT_SEVERITIES = ['low', 'medium', 'high', 'critical'];
export const INCIDENT_STATUSES = ['open', 'investigating', 'escalated', 'resolved', 'closed'];
export const OFFICIAL_TRACKS = [
  {
    number: 1,
    name: 'Artificial Intelligence & Emerging Technologies',
    description: 'Building intelligent solutions using AI, Machine Learning, Generative AI, and automation to solve real-world problems.',
  },
  {
    number: 2,
    name: 'Cybersecurity, Blockchain & Digital Trust',
    description: 'Developing secure digital systems, protecting sensitive data, preventing cyber threats, and exploring blockchain-based innovations.',
  },
  {
    number: 3,
    name: 'Smart Cities, IoT & Sustainable Innovation',
    description: 'Creating smart solutions through IoT, connected devices, intelligent infrastructure, smart agriculture, and sustainable technologies.',
  },
  {
    number: 4,
    name: 'Healthcare, MedTech & Social Impact',
    description: 'Using technology to improve healthcare accessibility, digital health services, medical innovation, and societal well-being.',
  },
  {
    number: 5,
    name: 'FinTech, EdTech & Digital Transformation',
    description: 'Transforming finance and education through digital platforms, intelligent financial solutions, and innovative learning technologies.',
  },
  {
    number: 6,
    name: 'Open Innovation – Beyond Boundaries',
    description: 'An open platform where participants can identify real-world challenges and develop innovative solutions using any technology, domain, or approach. There are no restrictions on the problem statement or technology.',
  },
];
export const WINNER_STRUCTURE = {
  overallPositions: 3,
  perTrackWinner: true,
  summary: 'Winner in every track (6 Track Winners) plus 1st, 2nd & 3rd Overall Winners',
};
export const ADMIN_ROLES = new Set([
  'super_admin',
  'event_admin',
  'president',
  'vp',
  'gen_sec',
  'joint_sec',
]);
export const CHECKIN_ROLES = new Set([...ADMIN_ROLES, 'checkin_coordinator']);
export const OPS_ROLES = new Set([...ADMIN_ROLES, 'security_staff', 'volunteer']);
