-- =============================================================================
-- SHASTRA 2027 (Setu) — Supabase RLS Lockdown
-- Run this SECOND in Supabase Dashboard -> SQL Editor
--
-- Why? Because our Node.js backend connects directly via Postgres DATABASE_URL
-- (server-side role) and enforces ALL RBAC, lab/team isolation, and venue-only
-- rules. Enabling RLS with NO public policies guarantees the Supabase anon /
-- authenticated REST endpoint (PostgREST) exposes ZERO rows directly.
-- =============================================================================

DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'events',
    'event_settings',
    'users',
    'sessions',
    'audit_logs',
    'participants',
    'teams',
    'team_members',
    'labs',
    'lab_allocations',
    'checkin_logs',
    'coordinator_lab_assignments',
    'movement_logs',
    'judges',
    'judge_lab_assignments',
    'judge_team_assignments',
    'rubric_versions',
    'evaluation_criteria',
    'evaluations',
    'evaluation_scores',
    'evaluation_corrections',
    'volunteers',
    'schedule_items',
    'incidents',
    'announcements'
  ]
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM anon, authenticated;', tbl);
  END LOOP;
END $$;
