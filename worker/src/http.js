// ตัวช่วย HTTP: error ภาษาไทย, ตอบ JSON, cookie, ตรวจข้อมูลจาก client

const STATUS = {
  'invalid-argument': 400, 'failed-precondition': 400, 'out-of-range': 400,
  unauthenticated: 401, 'permission-denied': 403, 'not-found': 404,
  'already-exists': 409, aborted: 409, 'resource-exhausted': 429,
  'deadline-exceeded': 410, unavailable: 503, internal: 500,
};

/** error ที่ส่งกลับให้ client ได้ (message เป็นภาษาไทย) */
export class ApiError extends Error {
  constructor(code, message, details) {
    super(message);
    this.code = code;
    this.details = details;
  }
}

export function fail(code, message, details) {
  throw new ApiError(code, message, details);
}

const SECURITY_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

export function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), { status, headers: { ...SECURITY_HEADERS, ...headers } });
}

export function errorResponse(err) {
  if (err instanceof ApiError) {
    return json({ error: { status: err.code, message: err.message, details: err.details } }, STATUS[err.code] || 400);
  }
  console.error('Unhandled', err?.stack || String(err));
  return json({ error: { status: 'internal', message: 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง' } }, 500);
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of header.split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

export function sessionCookie(token, maxAgeSeconds, secure) {
  return [
    `sid=${token}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAgeSeconds}`, secure ? 'Secure' : '',
  ].filter(Boolean).join('; ');
}

// ---------- ตรวจข้อมูลจาก client ----------
export function str(value, field, { min = 0, max = 200, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) fail('invalid-argument', `กรุณากรอก${field}`);
    return '';
  }
  if (typeof value !== 'string') fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  const v = value.trim();
  if (required && !v) fail('invalid-argument', `กรุณากรอก${field}`);
  if (v.length < min) fail('invalid-argument', `${field}ต้องมีอย่างน้อย ${min} ตัวอักษร`);
  if (v.length > max) fail('invalid-argument', `${field}ยาวเกิน ${max} ตัวอักษร`);
  return v;
}

export function int(value, field, { min = -Infinity, max = Infinity, fallback } = {}) {
  if ((value === undefined || value === null || value === '') && fallback !== undefined) return fallback;
  const n = Number(value);
  if (!Number.isInteger(n)) fail('invalid-argument', `${field}ต้องเป็นจำนวนเต็ม`);
  if (n < min || n > max) fail('invalid-argument', `${field}ต้องอยู่ระหว่าง ${min} ถึง ${max}`);
  return n;
}

export const bool = (value, fallback = false) => (typeof value === 'boolean' ? value : fallback);

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export function id(value, field, required = true) {
  if (value === undefined || value === null || value === '') {
    if (required) fail('invalid-argument', `กรุณาระบุ${field}`);
    return null;
  }
  if (typeof value !== 'string' || !ID_RE.test(value)) fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  return value;
}

export function idList(value, field, max = 50) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  return [...new Set(value.map((v) => id(v, field)))];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function email(value, field = 'อีเมล', required = false) {
  const v = str(value, field, { max: 254, required }).toLowerCase();
  if (v && !EMAIL_RE.test(v)) fail('invalid-argument', `${field}ไม่ถูกต้อง: ${v}`);
  return v;
}

export function parseDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}
