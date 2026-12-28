import { HttpError } from './security.mjs';

export function asString(val, field, { required = false, min = 0, max = 500, trim = true } = {}) {
  if (val == null || val === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  if (typeof val !== 'string') throw new HttpError(400, `${field} must be a string`);
  const out = trim ? val.trim() : val;
  if (required && out.length === 0) throw new HttpError(400, `${field} is required`);
  if (out.length < min) throw new HttpError(400, `${field} must be at least ${min} characters`);
  if (out.length > max) throw new HttpError(400, `${field} must be at most ${max} characters`);
  return out;
}

export function asEmail(val, field = 'Email') {
  const s = asString(val, field, { required: true, max: 180 });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) {
    throw new HttpError(400, `${field} must be a valid email address`);
  }
  return s.toLowerCase();
}

export function asNumber(val, field, { required = false, min = -Infinity, max = Infinity, integer = false } = {}) {
  if (val == null || val === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  const num = Number(val);
  if (!Number.isFinite(num)) throw new HttpError(400, `${field} must be a valid number`);
  if (integer && !Number.isInteger(num)) throw new HttpError(400, `${field} must be an integer`);
  if (num < min) throw new HttpError(400, `${field} must be >= ${min}`);
  if (num > max) throw new HttpError(400, `${field} must be <= ${max}`);
  return num;
}

export function asEnum(val, field, allowed, { required = true } = {}) {
  if (val == null || val === '') {
    if (required) throw new HttpError(400, `${field} is required`);
    return null;
  }
  const s = String(val).trim();
  if (!allowed.includes(s)) {
    throw new HttpError(400, `${field} must be one of: ${allowed.join(', ')}`);
  }
  return s;
}

export function asUrl(val, field) {
  const s = asString(val, field, { required: false, max: 500 });
  if (!s) return null;
  try {
    const parsed = new URL(s);
    if (!['http:', 'https:'].includes(parsed.protocol)) {
      throw new HttpError(400, `${field} must start with http:// or https://`);
    }
    return parsed.toString();
  } catch {
    throw new HttpError(400, `${field} must be a valid URL`);
  }
}
