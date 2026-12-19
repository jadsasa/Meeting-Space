import { initializeApp, getApps, cert } from 'firebase-admin/app';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions/v2';
import { REGION, ENFORCE_APP_CHECK, ADMIN_ROLES, DEFAULT_SETTINGS } from './config.js';

// บน Cloud Functions ใช้สิทธิ์ของ runtime โดยอัตโนมัติ
// บน Vercel (โหมดฟรี) ใช้ service account จาก Environment Variable FIREBASE_SERVICE_ACCOUNT (JSON ทั้งก้อน)
if (!getApps().length) {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  initializeApp(sa ? { credential: cert(JSON.parse(sa)) } : undefined);
}

export const db = getFirestore();
db.settings({ ignoreUndefinedProperties: true });
export const adminAuth = getAuth();
export { FieldValue, Timestamp, HttpsError, logger };

/** โยน error พร้อมข้อความภาษาไทย (ฝั่ง client แสดง message ได้ทันที) */
export function fail(code, message, details) {
  throw new HttpsError(code, message, details);
}

/** Callable Function มาตรฐานของระบบ: region, App Check, จับ error ที่ไม่คาดคิดเป็นข้อความไทย */
// คืนค่าเป็น Cloud Function (onCall) และแนบ .run ไว้ให้ Vercel Functions เรียก logic เดียวกันได้
export function callable(handler, opts = {}) {
  const run = async (request) => {
      try {
        // ID token ยังใช้ได้สูงสุด 1 ชม. หลังถูกระงับ — ตรวจสถานะสมาชิกล่าสุดทุกครั้งที่มี companyId
        const { companyId } = request.auth?.token || {};
        if (companyId) {
          const member = await db.collection('companies').doc(companyId).collection('users').doc(request.auth.uid).get();
          if (!member.exists || member.get('active') !== true) {
            throw new HttpsError('permission-denied', 'บัญชีของคุณถูกระงับหรือไม่ได้เป็นสมาชิกบริษัทนี้แล้ว');
          }
          // ใช้บทบาทล่าสุดจากฐานข้อมูล (กรณีเพิ่งถูกเปลี่ยนบทบาทแต่ token ยังเป็นค่าเดิม)
          request.auth.token.role = member.get('role');
        }
        return await handler(request);
      } catch (err) {
        if (err instanceof HttpsError) throw err;
        logger.error('Unhandled error', { err: err?.stack || String(err), uid: request.auth?.uid });
        throw new HttpsError('internal', 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง');
      }
  };
  const fn = onCall({ region: REGION, enforceAppCheck: ENFORCE_APP_CHECK, memory: '256MiB', timeoutSeconds: 60, ...opts }, run);
  fn.run = run;
  return fn;
}

export function requireAuth(request) {
  if (!request.auth) fail('unauthenticated', 'กรุณาเข้าสู่ระบบก่อน');
  return request.auth;
}

/** ต้องเป็นสมาชิกบริษัท (มี companyId และ role ใน Custom Claims) */
export function requireMember(request) {
  const auth = requireAuth(request);
  const { companyId, role } = auth.token;
  if (!companyId || !role) fail('permission-denied', 'บัญชีนี้ยังไม่ได้เป็นสมาชิกของบริษัทใด');
  return { uid: auth.uid, companyId, role, email: auth.token.email || '', name: auth.token.name || '' };
}

export function requireAdmin(request) {
  const m = requireMember(request);
  if (!ADMIN_ROLES.includes(m.role)) fail('permission-denied', 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น');
  return m;
}

export function requireCompanyOwner(request) {
  const m = requireMember(request);
  if (m.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทเท่านั้น');
  return m;
}

export const isAdminRole = (role) => ADMIN_ROLES.includes(role);

export const companyRef = (companyId) => db.collection('companies').doc(companyId);
export const col = (companyId, name) => companyRef(companyId).collection(name);

export async function getSettings(companyId, tx) {
  const ref = col(companyId, 'settings').doc('general');
  const snap = tx ? await tx.get(ref) : await ref.get();
  return { ...DEFAULT_SETTINGS, ...(snap.exists ? snap.data() : {}) };
}

/** บันทึก audit log (ใช้ใน transaction ได้ถ้าส่ง tx มา) */
export function audit(companyId, actor, action, target, detail = {}, tx) {
  const ref = col(companyId, 'auditLogs').doc();
  const data = {
    action,
    target,
    detail,
    actorUid: actor.uid,
    actorEmail: actor.email || '',
    actorName: actor.name || '',
    at: FieldValue.serverTimestamp(),
  };
  if (tx) tx.set(ref, data);
  else return ref.set(data);
}

// ---------- ตรวจข้อมูลจาก client ----------
export function str(value, field, { min = 0, max = 200, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) fail('invalid-argument', `กรุณากรอก${field}`);
    return '';
  }
  if (typeof value !== 'string') fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  const v = value.trim();
  if (required && v.length < Math.max(min, 1)) fail('invalid-argument', `กรุณากรอก${field}`);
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

export function bool(value, fallback = false) {
  return typeof value === 'boolean' ? value : fallback;
}

export function idList(value, field, max = 50) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > max) fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  return [...new Set(value.map((v) => {
    if (typeof v !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(v)) fail('invalid-argument', `${field}ไม่ถูกต้อง`);
    return v;
  }))];
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
export function email(value, field = 'อีเมล', required = false) {
  const v = str(value, field, { max: 254, required }).toLowerCase();
  if (v && !EMAIL_RE.test(v)) fail('invalid-argument', `${field}ไม่ถูกต้อง: ${v}`);
  return v;
}

export function randomCode(length = 10) {
  // ตัดตัวที่สับสนง่าย (0/O, 1/I/L)
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}
