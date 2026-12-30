import { nowIsoUtc, ADMIN_ROLES } from './config.mjs';
import { getCoordinatorAssignments, getJudgeScope } from './security.mjs';
import { cacheDelete, cacheInvalidatePrefix } from './cache.mjs';

/**
 * Connected SSE clients. Every broadcast is strictly scoped by role and lab/team scope
 * so confidential participant or judge data is NEVER broadcast to unauthorised clients.
 */
const clients = new Set();

export async function addSseClient(req, res, user, eventId) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  const coordLabIds = new Set(
    user.role === 'lab_coordinator' ? (await getCoordinatorAssignments(user.id, eventId)).map((a) => a.lab_id) : []
  );
  const judgeScope = user.role === 'judge' ? await getJudgeScope(user.id, eventId) : null;

  const client = {
    res,
    userId: user.id,
    role: user.role,
    eventId,
    coordLabIds,
    judgeTeamIds: judgeScope?.teamIds || new Set(),
    judgeLabIds: judgeScope?.labIds || new Set(),
  };
  clients.add(client);

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, at: nowIsoUtc() })}\n\n`);

  const heartbeat = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(heartbeat);
      clients.delete(client);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(heartbeat);
    clients.delete(client);
  });
}

function canReceive(client, eventName, payload, scope) {
  if (scope.eventId && client.eventId !== scope.eventId) return false;
  // Allow RBAC update push directly to an affected user; otherwise participants never receive Realtime pushes
  if (eventName === 'rbac.updated') {
    if (scope.userId && client.userId === scope.userId) return true;
    if (scope.audience === 'all' && client.role !== 'participant' && client.role !== 'team_leader') return true;
    return false;
  }
  // Participants never receive Realtime pushes (load/manual refresh only)
  if (client.role === 'participant' || client.role === 'team_leader') return false;
  if (ADMIN_ROLES.has(client.role)) return true;

  if (scope.audience === 'all') return true;
  if (scope.audience === 'coordinators' && ['lab_coordinator', 'checkin_coordinator'].includes(client.role)) return true;
  if (scope.audience === 'judges' && client.role === 'judge') return true;

  // Strictly scoped lab events
  if (scope.labId && client.role === 'lab_coordinator' && client.coordLabIds.has(scope.labId)) {
    return true;
  }
  // Strictly scoped judge events (team-level only for evaluations!)
  if (eventName === 'evaluation.submitted' || eventName === 'judge.lab_assigned') {
    if (scope.userId && client.userId === scope.userId) return true;
    return false;
  }
  if (scope.userId && client.userId === scope.userId) return true;
  return false;
}

export function emitRealtime(eventName, payload, scope = {}) {
  if (scope.eventId) cacheDelete(`overview:${scope.eventId}`);
  else cacheInvalidatePrefix('overview:');
  const wire = `event: ${eventName}\ndata: ${JSON.stringify({ ...payload, _at: nowIsoUtc() })}\n\n`;
  for (const client of clients) {
    if (!canReceive(client, eventName, payload, scope)) continue;
    try {
      client.res.write(wire);
    } catch {
      clients.delete(client);
    }
  }
}

export async function refreshCoordinatorScope(userId, eventId) {
  const newLabIds = new Set((await getCoordinatorAssignments(userId, eventId)).map((a) => a.lab_id));
  for (const client of clients) {
    if (client.userId === userId && client.eventId === eventId) {
      client.coordLabIds = newLabIds;
    }
  }
}

export function getConnectedCount() {
  return clients.size;
}
