import http from 'k6/http';
import { check, sleep, group } from 'k6';
import { Rate, Trend } from 'k6/metrics';

/**
 * SHASTRA 2027 — Grafana k6 Staging Load Test
 * Run ONLY against a staging deployment — NEVER unplanned against production!
 *
 * Select stage via STAGE env var:
 *   STAGE=smoke  (10–25 VUs,  2m)
 *   STAGE=ramp1  (100 VUs,    3m)
 *   STAGE=ramp2  (250 VUs,    4m)
 *   STAGE=ramp3  (500 VUs,    5m)
 *   STAGE=peak   (750–1000,   5m) — only after ramp1–ramp3 pass!
 *   STAGE=soak   (200 VUs,   60m)
 *
 * Example:
 *   k6 run -e BASE_URL=https://staging.example.com -e STAGE=smoke infrastructure/load-tests/k6/shastra-staging.js
 */

const BASE_URL = __ENV.BASE_URL || 'http://127.0.0.1:8080';
const STAGE = (__ENV.STAGE || 'smoke').toLowerCase();

const PART_EMAIL = __ENV.PART_EMAIL || '';
const PART_PASS = __ENV.PART_PASS || '';
const COORD_EMAIL = __ENV.COORD_EMAIL || '';
const COORD_PASS = __ENV.COORD_PASS || '';

const readLatency = new Trend('read_api_duration', true);
const writeLatency = new Trend('write_api_duration', true);
const failedRequests = new Rate('app_error_rate');

const STAGE_MAP = {
  smoke: [
    { duration: '30s', target: 10 },
    { duration: '1m', target: 25 },
    { duration: '30s', target: 0 },
  ],
  ramp1: [
    { duration: '1m', target: 100 },
    { duration: '1m30s', target: 100 },
    { duration: '30s', target: 0 },
  ],
  ramp2: [
    { duration: '1m', target: 250 },
    { duration: '2m30s', target: 250 },
    { duration: '30s', target: 0 },
  ],
  ramp3: [
    { duration: '1m30s', target: 500 },
    { duration: '3m', target: 500 },
    { duration: '30s', target: 0 },
  ],
  peak: [
    { duration: '1m30s', target: 750 },
    { duration: '2m', target: 1000 },
    { duration: '1m', target: 750 },
    { duration: '30s', target: 0 },
  ],
  soak: [
    { duration: '2m', target: 200 },
    { duration: '56m', target: 200 },
    { duration: '2m', target: 0 },
  ],
};

export const options = {
  stages: STAGE_MAP[STAGE] || STAGE_MAP.smoke,
  thresholds: {
    http_req_failed: ['rate<0.01'],
    app_error_rate: ['rate<0.01'],
    read_api_duration: ['p(95)<1000'],
    write_api_duration: ['p(95)<2000'],
  },
};

function login(email, password) {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email, password }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  writeLatency.add(res.timings.duration);
  const ok = check(res, { 'login 200': (r) => r.status === 200 && !!r.json('token') });
  failedRequests.add(!ok);
  return ok ? res.json('token') : null;
}

export function setup() {
  if (!PART_EMAIL || !PART_PASS || !COORD_EMAIL || !COORD_PASS) {
    throw new Error('Set PART_EMAIL, PART_PASS, COORD_EMAIL, and COORD_PASS via k6 -e env vars.');
  }
  const partToken = login(PART_EMAIL, PART_PASS);
  const coordToken = login(COORD_EMAIL, COORD_PASS);
  return { partToken, coordToken };
}

export default function (data) {
  // 80% participant venue-only fetches (no Realtime), 20% staff lab reads
  const isParticipant = Math.random() < 0.8;

  if (isParticipant && data.partToken) {
    group('participant_venue_only', () => {
      const res = http.get(`${BASE_URL}/api/v1/my/venue`, {
        headers: { Authorization: `Bearer ${data.partToken}` },
      });
      readLatency.add(res.timings.duration);
      const ok = check(res, {
        'venue 200': (r) => r.status === 200,
        'no team leak': (r) => !r.body.includes('"members"') && !r.body.includes('"evaluations"'),
      });
      failedRequests.add(!ok);
    });
  } else if (data.coordToken) {
    group('coordinator_assigned_lab', () => {
      const res = http.get(`${BASE_URL}/api/v1/my/coordinator`, {
        headers: { Authorization: `Bearer ${data.coordToken}` },
      });
      readLatency.add(res.timings.duration);
      const ok = check(res, { 'coord 200': (r) => r.status === 200 });
      failedRequests.add(!ok);
    });
  }

  // Randomized think time prevents synchronized refresh spikes
  sleep(1 + Math.random() * 4);
}
