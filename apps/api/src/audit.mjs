import { db } from './db.mjs';
import { newId } from './security.mjs';
import { nowIsoUtc } from './config.mjs';

export async function logAudit({
  eventId = null,
  actor = null,
  action,
  entityType,
  entityId = null,
  before = null,
  after = null,
  reason = null,
}) {
  await db.prepare(
    `INSERT INTO audit_logs
      (id, event_id, actor_id, actor_name, actor_role, action, entity_type, entity_id, before_json, after_json, reason, recorded_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    newId(),
    eventId,
    actor?.id || null,
    actor?.fullName || 'System',
    actor?.role || 'system',
    action,
    entityType,
    entityId,
    before != null ? JSON.stringify(before) : null,
    after != null ? JSON.stringify(after) : null,
    reason,
    nowIsoUtc()
  );
}
