// Vercel Function: เรียก logic เดียวกับ Cloud Functions (โหมดฟรี — Firebase แพ็กเกจ Spark ไม่ต้องผูกบัตร)
// POST /api/call/<ชื่อฟังก์ชัน>  body: { data }  header: Authorization: Bearer <Firebase ID token>
import * as functions from '../../functions/index.js';
import { adminAuth, HttpsError, logger } from '../../functions/src/common.js';

const HTTP_STATUS = {
  'invalid-argument': 400, 'failed-precondition': 400, 'out-of-range': 400,
  unauthenticated: 401, 'permission-denied': 403, 'not-found': 404,
  'already-exists': 409, aborted: 409, 'resource-exhausted': 429,
  cancelled: 499, unimplemented: 501, unavailable: 503, 'deadline-exceeded': 504,
};

const sendError = (res, code, message, details) =>
  res.status(HTTP_STATUS[code] || 500).json({ error: { status: code, message, details } });

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') return sendError(res, 'unimplemented', 'รองรับเฉพาะ POST');

  const name = String(req.query.name || '');
  const fn = Object.hasOwn(functions, name) ? functions[name] : null;
  if (!fn || typeof fn.run !== 'function') return sendError(res, 'not-found', 'ไม่พบฟังก์ชันนี้');

  let auth = null;
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    try {
      const decoded = await adminAuth.verifyIdToken(header.slice(7), true);
      auth = { uid: decoded.uid, token: decoded };
    } catch (err) {
      const revoked = err?.code === 'auth/id-token-revoked' || err?.code === 'auth/user-disabled';
      return sendError(res, 'unauthenticated', revoked ? 'บัญชีนี้ถูกระงับหรือต้องเข้าสู่ระบบใหม่' : 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }
  }

  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  try {
    const result = await fn.run({ auth, data: body.data ?? {}, rawRequest: req });
    return res.status(200).json({ result: result ?? null });
  } catch (err) {
    if (err instanceof HttpsError) return sendError(res, err.code, err.message, err.details);
    logger.error('api/call unhandled', { name, err: err?.stack || String(err) });
    return sendError(res, 'internal', 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่อีกครั้ง');
  }
}
