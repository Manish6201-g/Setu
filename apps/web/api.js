// API client + in-memory session-scoped GET cache + scoped real-time SSE connector
// Private API responses are stored ONLY in RAM (never localStorage) and cleared on logout/401/mutation/SSE.
const API_BASE = window.__SHASTHRA_API_BASE__ || '';
const DEFAULT_GET_TTL_MS = Infinity; // Stays in RAM while app is open; cleared on refresh/mutation/SSE/logout/401
const NO_CACHE_PATHS = new Set(['/api/v1/auth/me', '/api/v1/events/stream']);

const cacheStore = globalThis.__scApiCache || (globalThis.__scApiCache = {
  ownerId: null,
  entries: new Map(),
  inFlight: new Map(),
});

function cacheKeyFor(path) {
  const eventId = localStorage.getItem('sc_event_id') || 'active';
  return `${cacheStore.ownerId || 'anon'}:${eventId}:${path}`;
}

export function setApiCacheOwner(userId) {
  const next = userId ? String(userId) : null;
  if (cacheStore.ownerId !== next) {
    cacheStore.entries.clear();
    cacheStore.inFlight.clear();
    cacheStore.ownerId = next;
  }
}

export function clearApiCache(prefix = '') {
  if (!prefix) {
    cacheStore.entries.clear();
    cacheStore.inFlight.clear();
    return;
  }
  const eventId = localStorage.getItem('sc_event_id') || 'active';
  const fullPrefix = `${cacheStore.ownerId || 'anon'}:${eventId}:${prefix}`;
  for (const key of cacheStore.entries.keys()) {
    if (key.startsWith(fullPrefix)) cacheStore.entries.delete(key);
  }
  for (const key of cacheStore.inFlight.keys()) {
    if (key.startsWith(fullPrefix)) cacheStore.inFlight.delete(key);
  }
}

function isCacheableGet(path, method) {
  if (method !== 'GET') return false;
  const cleanPath = path.split('?')[0];
  if (NO_CACHE_PATHS.has(cleanPath)) return false;
  return true;
}

export async function api(path, { method = 'GET', body, headers = {}, fresh = false, ttlMs = DEFAULT_GET_TTL_MS, skipInvalidate = false } = {}) {
  const upperMethod = String(method || 'GET').toUpperCase();
  const canCache = isCacheableGet(path, upperMethod);
  const key = canCache ? cacheKeyFor(path) : null;

  if (canCache && !fresh) {
    const hit = cacheStore.entries.get(key);
    if (hit && Date.now() < hit.expiresAt) {
      return hit.data;
    }
    if (cacheStore.inFlight.has(key)) {
      return cacheStore.inFlight.get(key);
    }
  }

  const runFetch = async () => {
    const opts = {
      method: upperMethod,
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
      if (res.status === 401) clearApiCache();
      const err = new Error(data?.error || `Request failed (${res.status})`);
      err.status = res.status;
      throw err;
    }
    if (canCache) {
      cacheStore.entries.set(key, { data, expiresAt: Date.now() + ttlMs });
    } else if (upperMethod !== 'GET' && !skipInvalidate) {
      // Any successful mutation invalidates cached GET views so switching tabs stays accurate
      clearApiCache();
    }
    return data;
  };

  if (canCache) {
    const promise = runFetch().finally(() => {
      if (cacheStore.inFlight.get(key) === promise) {
        cacheStore.inFlight.delete(key);
      }
    });
    cacheStore.inFlight.set(key, promise);
    return promise;
  }

  return runFetch();
}

export function prefetchGet(path, ttlMs = DEFAULT_GET_TTL_MS) {
  if (!isCacheableGet(path, 'GET')) return Promise.resolve();
  const key = cacheKeyFor(path);
  const hit = cacheStore.entries.get(key);
  if (hit && Date.now() < hit.expiresAt) return Promise.resolve();
  if (cacheStore.inFlight.has(key)) return Promise.resolve();
  return api(path, { ttlMs }).catch(() => {});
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
      if (hasConnectedOnce) {
        clearApiCache();
        onEvent('realtime.reconnected', {});
      }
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
      'announcement.published',
      'rbac.updated',
    ];
    for (const name of eventNames) {
      es.addEventListener(name, (ev) => {
        clearApiCache();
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
