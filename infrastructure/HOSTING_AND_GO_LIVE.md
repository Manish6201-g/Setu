# SHASTRA 2027 — Hosting, Security & Go-Live Checklist (Node.js)

Architecture decision: **Keep the existing zero-dependency Node.js (`node:http` + `node:sqlite`) modular monolith** and ES-module frontend. No rewrite required.

## Core Security & Realtime Rules Enforced
1. **Participant venue-only access**:
   - `GET /api/v1/my/venue` identifies the participant strictly from the authenticated session (ignoring any client-supplied IDs).
   - Returns **only** `assigned`, `message` (`"Venue not assigned yet"` when unassigned), and minimal `venue` fields (`labCode`, `labName`, `building`, `floor`, `locationInstructions`, `allocatedAt`).
   - Exposes **no** team-wide roster, judge details, coordinator details, marks, or admin data.
2. **Participant Realtime disabled**:
   - `GET /api/v1/events/stream` returns **HTTP 403** for `participant` / `team_leader` roles.
   - `apps/web/app.js` never opens an SSE connection for participants and displays **Manual refresh**.
   - Staff roles (Coordinators, Judges, Admin/Super Admin) retain scoped SSE streams.
3. **Monitoring & Indexes**:
   - `GET /api/v1/health` exposes live `realtimeConnections` count for quota/load monitoring.
   - `GET /api/v1/participants` supports `limit` / `offset` pagination (default 200, max 500) and returns `{ participants, total, limit, offset }`.
   - Indexes added in `apps/api/src/db.mjs` for participants, team memberships, active lab allocations, coordinator shifts, judge team assignments, evaluations, and audit logs.
4. **Judging & Tracks**:
   - 6 official SHASTRA tracks & themes.
   - Winner in every track (6 Track Winners) plus Overall 1st, 2nd & 3rd Place.
   - Uniform `6 criteria × 10 max marks = 60 total` rubric enforced server-side.
   - Locked final submissions cannot be overwritten; duplicate submissions are prevented by unique constraints.

## Hosting Options
- **Primary (AWS Free Tier — $0/mo target)**: See [aws-free/DEPLOY_AWS_FREE.md](aws-free/DEPLOY_AWS_FREE.md) (`EC2 t3.micro` + Caddy HTTPS + systemd + daily SQLite `.backup`).
- **Capacity caveat**: 500–1,000 concurrent users is a **staging load-test target, not a free-tier guarantee**. Run staged load tests before event day.

## Staging Load Testing (Grafana k6)
Do **not** run unplanned 1,000-user tests against production. Run stages sequentially against staging:

```bash
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=smoke infrastructure/load-tests/k6/shastra-staging.js
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=ramp1 infrastructure/load-tests/k6/shastra-staging.js
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=ramp2 infrastructure/load-tests/k6/shastra-staging.js
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=ramp3 infrastructure/load-tests/k6/shastra-staging.js
# Only after ramp1–ramp3 pass and resource headroom is confirmed:
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=peak  infrastructure/load-tests/k6/shastra-staging.js
k6 run -e BASE_URL=https://staging.yourdomain.com -e STAGE=soak  infrastructure/load-tests/k6/shastra-staging.js
```

Acceptance targets:
- HTTP / app error rate `< 1%`
- Read API p95 `< 1s`, Write API p95 `< 2s`
- Zero unauthorized cross-team/lab access, zero duplicate marks, zero DB lock exhaustion

## Pre-Event Backup & Go-Live Checklist
- [ ] Set strong `SESSION_SECRET`, replace all seeded demo passwords, and set `SEED_ON_EMPTY=false` before importing real data.
- [ ] Keep at least **two authorized admin accounts** tested and ready.
- [ ] Export backup before the event (`sqlite3 data/shasthra.sqlite ".backup 'backup-pre-event.sqlite'"`) and perform a **restore rehearsal** in a separate folder.
- [ ] Download manual fallback CSVs from **Reports & Exports** (`participants`, `labs`, `winners`, `evaluations`) before major milestones.
- [ ] Freeze non-essential changes during the 24-hour event and keep the previous known-good release ready for rollback.
- [ ] Monitor `GET /api/v1/health` (`realtimeConnections`, `uptimeSec`), CPU/RAM, and disk space.
