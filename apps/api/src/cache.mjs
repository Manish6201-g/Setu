/**
 * Tiny zero-dependency in-memory TTL cache.
 * Protects Supabase Free / SQLite from synchronized read bursts
 * (e.g., 1,000 participants refreshing GET /api/v1/my/venue at once).
 */
const store = new Map();

export function cacheGet(key) {
  const entry = store.get(key);
  if (!entry) return undefined;
  if (Date.now() > entry.expiresAt) {
    store.delete(key);
    return undefined;
  }
  return entry.value;
}

export function cacheSet(key, value, ttlMs = 30_000) {
  store.set(key, { value, expiresAt: Date.now() + ttlMs });
  return value;
}

export function cacheDelete(key) {
  store.delete(key);
}

export function cacheInvalidatePrefix(prefix) {
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key);
  }
}

export function cacheInvalidateMatching(predicate) {
  for (const [key, entry] of store.entries()) {
    if (predicate(key, entry.value)) store.delete(key);
  }
}

export function cacheClear() {
  store.clear();
}
