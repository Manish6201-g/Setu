# SHASTRA COMMAND — SHASTRA 2027

**SHASTRA 2027 | Mind Over Weapon**  
Organised by **CodeZen, CGC University Mohali**

A centralised, multi-edition (`event_id`-scoped), zero-dependency event-management web platform designed for ~1,000 participants, 24-hour hackathon operations, and **$0/month AWS Free Tier hosting**.

---

## Quick Start (Local)

Requires **Node.js >= 22.5** (built-in `node:sqlite`, zero `npm install` needed!).

```bash
npm start
```

Open **http://localhost:8080**

To reset and re-seed the sample dataset:
```bash
npm run seed
```

To run the automated API & business-rule test suite:
```bash
npm test
```

---

## Demo Accounts (Seeded Preview Data)

| Role | Portal | Email | Password |
|---|---|---|---|
| **Super Admin** | Command Centre (All active modules) | `admin@shasthra.in` | `Admin@2027` |
| **Check-in Coordinator** | Check-in & Allocation Desk | `checkin@shasthra.in` | `Checkin@2027` |
| **Lab Coordinator (LAB-04)** | Coordinator Portal (Lab-Only) | `coord.lab04@shasthra.in` | `Coord@2027` |
| **Judge** | Judge Evaluation Portal | `judge.arjun@shasthra.in` | `Judge@2027` |
| **Participant (Team Leader)** | Participant Portal (QR Slip) | `aarav@team.shasthra.in` | `Part@2027` |

> Replace all seeded passwords and set `SEED_ON_EMPTY=false` before importing real participant data.

---

## Implemented Operating Decisions (Backend-Enforced)

1. **External registration + Admin CSV import**: No public self-registration or payment checkout. Admins upload or paste CSV exports from the external registration site, preview validation & duplicate checks (keyed by `external_registration_id`, then email), and confirm idempotent imports with automatic QR credential generation.
2. **Team-wise lab allocation**: All active team members inherit one lab; seat capacity is checked inside an exclusive SQLite `BEGIN IMMEDIATE` transaction. Reallocation requires Admin permission and keeps history.
3. **Lab-only IN/OUT movement**: No campus-gate or GPS tracking. Individual presence is tracked per participant (e.g., team `Neural Knights` starts seeded with **3 IN / 2 OUT**). Only checked-in participants in the coordinator's active assigned lab shift can transition `IN -> OUT` or `OUT -> IN`. Corrections are append-only.
4. **Coordinator scope isolation**: Coordinators only see their assigned lab(s), venue, shift timings, roster, and movement history. Shift overlaps are detected automatically.
5. **Judge evaluation isolation**: Judges only see explicitly assigned teams and never see other judges' marks. Rubric is versioned with uniform scoring across all 6 tracks (6 criteria × 10 max marks = 60 total). Final submissions are locked; authorised admin corrections preserve original marks, reason, approver, and timestamp.
6. **Out-of-scope modules removed**: Inventory, Finance & Expense, Hospitality, Accommodation, and Departments & Tasks modules are fully removed (routes, UI, DB tables, Prisma models, and seed records). Volunteers remain available standalone with a plain `team_group` label.
7. **Security & Auditability**: Salted `scrypt` password hashing, HMAC-signed `HttpOnly` session cookies, backend RBAC + resource scopes, rate limiting, security headers, formula-safe CSV exports, and append-only `audit_logs`.
8. **Real-time updates**: Role- and lab-scoped Server-Sent Events (`/api/v1/events/stream`).

---

## AWS Free Tier Hosting ($0/month)

See [`infrastructure/aws-free/DEPLOY_AWS_FREE.md`](infrastructure/aws-free/DEPLOY_AWS_FREE.md) for the complete step-by-step guide, including:
- `ec2-user-data.sh` (Ubuntu 24.04 + Node.js 24 + Caddy HTTPS + swapfile)
- `Caddyfile` (auto Let's Encrypt HTTPS + unbuffered SSE)
- `shasthra-api.service` (systemd auto-restart)
- `cloudformation-free.yaml` (1-click AWS Free Tier stack)
- `npm run build:web` (optional static build for S3 + CloudFront / Amplify)

For future scale-out to managed PostgreSQL + Prisma, see [`database/prisma/schema.prisma`](database/prisma/schema.prisma).
