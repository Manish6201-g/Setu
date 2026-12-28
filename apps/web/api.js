// API client + scoped real-time SSE connector
const API_BASE = window.__SHASTHRA_API_BASE__ || '';

export async function api(path, { method = 'GET', body, headers = {} } = {}) {
  const opts = {
    method,
    credentials: 'include',
    headers: { ...headers },
  };
  const eventId = localStorage.getItem('sc_event_id');
  if (eventId) opts.headers['X-Event-Id'] = eventId;

  if (body !== undefined) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(body);
  }
  const res = await fetch(`${API_BASE}${path}`, opts);
  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : await res.text();
  if (!res.ok) {
    const err = new Error(data?.error || `Request failed (${res.status})`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export function exportUrl(type) {
  return `${API_BASE}/api/v1/reports/export/${encodeURIComponent(type)}`;
}

let activeStream = null;
export function connectRealtime(onEvent, onStatus) {
  disconnectRealtime();
  try {
    let hasConnectedOnce = false;
    const es = new EventSource(`${API_BASE}/api/v1/events/stream`, { withCredentials: true });
    es.addEventListener('connected', () => {
      if (onStatus) onStatus('connected');
      // Refetch database-backed view after a reconnect so UI is never stale
      if (hasConnectedOnce) onEvent('realtime.reconnected', {});
      hasConnectedOnce = true;
    });
    es.onerror = () => {
      if (onStatus) onStatus('reconnecting');
    };
    const eventNames = [
      'participant.checked_in',
      'team.lab_allocated',
      'participant.marked_out',
      'participant.marked_in',
      'lab.occupancy_updated',
      'coordinator.lab_assigned',
      'judge.lab_assigned',
      'evaluation.submitted',
      'incident.created',
      'announcement.published',
    ];
    for (const name of eventNames) {
      es.addEventListener(name, (ev) => {
        try {
          onEvent(name, JSON.parse(ev.data));
        } catch {
          onEvent(name, {});
        }
      });
    }
    activeStream = es;
    return es;
  } catch {
    return null;
  }
}

export function disconnectRealtime() {
  if (activeStream) {
    activeStream.close();
    activeStream = null;
  }
}
