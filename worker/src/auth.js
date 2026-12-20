// ระบบล็อกอินของเราเอง: PBKDF2-SHA256 + session cookie (HttpOnly) + รีเซ็ตรหัสผ่านทางอีเมล
import {
  PASSWORD_ITERATIONS, PASSWORD_MIN_LENGTH, SESSION_DAYS, RESET_TOKEN_MINUTES,
  LOGIN_MAX_ATTEMPTS, LOGIN_MAX_ATTEMPTS_PER_IP, LOGIN_WINDOW_MINUTES,
} from './config.js';
import { fail, str, email as emailField, sessionCookie, parseCookies } from './http.js';
import { newId, now, toMember, auditStmt } from './db.js';
import { verifyTurnstile } from './turnstile.js';
import { sendEmail, passwordResetEmail } from './notify.js';

const enc = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)));
const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
export const randomToken = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function sha256(text) {
  return b64(await crypto.subtle.digest('SHA-256', enc.encode(text)));
}

async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations }, key, 256);
}

export async function hashPassword(password, iterations = PASSWORD_ITERATIONS) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(password, salt, iterations);
  return `pbkdf2-sha256$${iterations}$${b64(salt)}$${b64(hash)}`;
}

/** @returns {Promise<{ok:boolean, needsRehash:boolean}>} */
export async function verifyPassword(password, stored) {
  const [algo, iter, salt, hash] = String(stored).split('$');
  if (algo !== 'pbkdf2-sha256' || !hash) return { ok: false, needsRehash: false };
  const iterations = Number(iter);
  const actual = new Uint8Array(await pbkdf2(password, unb64(salt), iterations));
  const expected = unb64(hash);
  let diff = actual.length ^ expected.length;
  for (let i = 0; i < Math.min(actual.length, expected.length); i++) diff |= actual[i] ^ expected[i];
  return { ok: diff === 0, needsRehash: iterations < PASSWORD_ITERATIONS };
}

function validatePassword(password) {
  if (typeof password !== 'string' || password.length < PASSWORD_MIN_LENGTH) fail('invalid-argument', `รหัสผ่านต้องมีอย่างน้อย ${PASSWORD_MIN_LENGTH} ตัวอักษร`);
  if (password.length > 200) fail('invalid-argument', 'รหัสผ่านยาวเกินไป');
  return password;
}

// ---------- Session ----------
async function createSession(db, accountId, userAgent) {
  const token = randomToken(32);
  const t = now();
  await db.prepare('INSERT INTO sessions (id, account_id, created_at, expires_at, user_agent) VALUES (?, ?, ?, ?, ?)')
    .bind(await sha256(token), accountId, t, t + SESSION_DAYS * 86_400_000, String(userAgent || '').slice(0, 200)).run();
  return token;
}

const cookieFor = (req, token, days = SESSION_DAYS) => sessionCookie(token, days * 86_400, new URL(req.url).protocol === 'https:');

/** อ่าน session จาก cookie → { account, member } (null ถ้าไม่ได้ล็อกอิน) */
const parsePrefs = (s) => { try { const v = s ? JSON.parse(s) : null; return v && typeof v === 'object' ? v : null; } catch { return null; } };

export async function loadContext(req, db) {
  const token = parseCookies(req.headers.get('Cookie') || '').sid;
  if (!token) return { account: null, member: null };
  const row = await db.prepare(`SELECT a.id, a.email, a.display_name, a.disabled, a.ui_prefs, s.expires_at
      FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE s.id = ?`).bind(await sha256(token)).first();
  if (!row || row.disabled || row.expires_at < now()) return { account: null, member: null };
  const m = await db.prepare('SELECT * FROM members WHERE account_id = ?').bind(row.id).first();
  return {
    account: { uid: row.id, email: row.email, name: row.display_name, uiPrefs: parsePrefs(row.ui_prefs) },
    member: toMember(m),
    sessionToken: token,
  };
}

// ---------- จำกัดการลองล็อกอิน ----------
async function checkRateLimit(db, keys) {
  const since = now() - LOGIN_WINDOW_MINUTES * 60_000;
  for (const key of keys) {
    const r = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE key = ? AND at > ?').bind(key, since).first();
    const max = /-ip:|^signup:/.test(key) ? LOGIN_MAX_ATTEMPTS_PER_IP : LOGIN_MAX_ATTEMPTS;
    if (r.n >= max) fail('resource-exhausted', `ลองเข้าสู่ระบบผิดหลายครั้งเกินไป กรุณารอ ${LOGIN_WINDOW_MINUTES} นาทีแล้วลองใหม่`);
  }
}
const recordFailure = (db, keys) => db.batch(keys.map((k) => db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(k, now())));

// ---------- Endpoints: /api/auth/* ----------
export async function signup(req, env, body) {
  const db = env.DB;
  const mail = emailField(body.email, 'อีเมล', true);
  const password = validatePassword(body.password);
  const displayName = str(body.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  await checkRateLimit(db, [`signup:${ip}`]);
  await verifyTurnstile(env, body.captcha, ip);

  const exists = await db.prepare('SELECT 1 FROM accounts WHERE email = ?').bind(mail).first();
  if (exists) fail('already-exists', 'อีเมลนี้ถูกใช้สมัครแล้ว กรุณาเข้าสู่ระบบแทน');
  const id = newId();
  const t = now();
  await db.batch([
    db.prepare('INSERT INTO accounts (id, email, password_hash, display_name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(id, mail, await hashPassword(password), displayName, t, t),
    db.prepare('INSERT INTO login_attempts (key, at) VALUES (?, ?)').bind(`signup:${ip}`, t), // นับการสมัครต่อ IP ด้วย
  ]);
  const token = await createSession(db, id, req.headers.get('User-Agent'));
  return { body: { account: { uid: id, email: mail, displayName } }, cookie: cookieFor(req, token) };
}

export async function login(req, env, body) {
  const db = env.DB;
  const mail = emailField(body.email, 'อีเมล', true);
  const password = typeof body.password === 'string' ? body.password : '';
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  const keys = [`login:${mail}`, `login-ip:${ip}`];
  await checkRateLimit(db, keys);

  const acc = await db.prepare('SELECT * FROM accounts WHERE email = ?').bind(mail).first();
  const result = acc ? await verifyPassword(password, acc.password_hash) : { ok: false };
  if (!acc || !result.ok) {
    await recordFailure(db, keys);
    fail('unauthenticated', 'อีเมลหรือรหัสผ่านไม่ถูกต้อง');
  }
  if (acc.disabled) fail('permission-denied', 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ');

  const stmts = [db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(keys[0])];
  if (result.needsRehash) stmts.push(db.prepare('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(password), now(), acc.id));
  await db.batch(stmts);
  const token = await createSession(db, acc.id, req.headers.get('User-Agent'));
  return { body: { account: { uid: acc.id, email: acc.email, displayName: acc.display_name } }, cookie: cookieFor(req, token) };
}

export async function logout(req, env, _body, ctx) {
  if (ctx.sessionToken) await env.DB.prepare('DELETE FROM sessions WHERE id = ?').bind(await sha256(ctx.sessionToken)).run();
  return { body: { ok: true }, cookie: cookieFor(req, '', 0) };
}

export async function forgotPassword(req, env, body) {
  const db = env.DB;
  const mail = emailField(body.email, 'อีเมล', true);
  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  await checkRateLimit(db, [`forgot:${mail}`, `forgot-ip:${ip}`]);
  await verifyTurnstile(env, body.captcha, ip);
  await recordFailure(db, [`forgot:${mail}`, `forgot-ip:${ip}`]); // นับทุกคำขอ เพื่อกันส่งอีเมลรัว ๆ

  const acc = await db.prepare('SELECT id, email, display_name, disabled FROM accounts WHERE email = ?').bind(mail).first();
  // ตอบเหมือนกันเสมอ เพื่อไม่เปิดเผยว่ามีอีเมลนี้ในระบบหรือไม่
  if (acc && !acc.disabled) {
    const token = randomToken(32);
    await db.prepare('INSERT INTO password_resets (id, account_id, expires_at) VALUES (?, ?, ?)')
      .bind(await sha256(token), acc.id, now() + RESET_TOKEN_MINUTES * 60_000).run();
    const base = (env.APP_URL || new URL(req.url).origin).replace(/\/$/, '');
    const msg = passwordResetEmail({ name: acc.display_name, link: `${base}/reset?token=${encodeURIComponent(token)}`, minutes: RESET_TOKEN_MINUTES });
    await sendEmail(env, { to: [acc.email], ...msg });
  }
  return { body: { ok: true } };
}

export async function resetPassword(req, env, body) {
  const db = env.DB;
  const token = str(body.token, 'ลิงก์รีเซ็ต', { max: 100, required: true });
  const password = validatePassword(body.password);
  const row = await db.prepare('SELECT * FROM password_resets WHERE id = ?').bind(await sha256(token)).first();
  if (!row || row.used_at || row.expires_at < now()) fail('failed-precondition', 'ลิงก์รีเซ็ตรหัสผ่านไม่ถูกต้องหรือหมดอายุแล้ว กรุณาขอใหม่');
  const t = now();
  await db.batch([
    db.prepare('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(password), t, row.account_id),
    db.prepare('UPDATE password_resets SET used_at = ? WHERE id = ?').bind(t, row.id),
    db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(row.account_id), // ออกจากระบบทุกอุปกรณ์
  ]);
  return { body: { ok: true } };
}

export async function changePassword(req, env, body, ctx) {
  if (!ctx.account) fail('unauthenticated', 'กรุณาเข้าสู่ระบบก่อน');
  const db = env.DB;
  const acc = await db.prepare('SELECT password_hash FROM accounts WHERE id = ?').bind(ctx.account.uid).first();
  const ok = await verifyPassword(typeof body.currentPassword === 'string' ? body.currentPassword : '', acc.password_hash);
  if (!ok.ok) fail('permission-denied', 'รหัสผ่านปัจจุบันไม่ถูกต้อง');
  const password = validatePassword(body.newPassword);
  const keep = await sha256(ctx.sessionToken);
  await db.batch([
    db.prepare('UPDATE accounts SET password_hash = ?, updated_at = ? WHERE id = ?').bind(await hashPassword(password), now(), ctx.account.uid),
    db.prepare('DELETE FROM sessions WHERE account_id = ? AND id <> ?').bind(ctx.account.uid, keep), // ออกจากอุปกรณ์อื่น
  ]);
  return { body: { ok: true } };
}

// ---------- ลบบัญชี (PDPA: สิทธิ์ขอให้ลบข้อมูล) ----------
export const DELETED_NAME = 'ผู้ใช้ที่ลบบัญชีแล้ว';

/**
 * ลบบัญชีของตัวเอง
 * - ผู้ใช้/ผู้ดูแล: ยกเลิกการจองที่ยังไม่ถึงเวลา, ลบชื่อ-อีเมลออกจากประวัติการจองและ audit log แล้วลบบัญชี
 * - เจ้าของบริษัท: ลบบริษัทและข้อมูลทั้งหมดของบริษัท (ต้องพิมพ์ชื่อบริษัทยืนยัน) แล้วลบบัญชี
 */
export async function deleteAccount(req, env, body, ctx) {
  if (!ctx.account) fail('unauthenticated', 'กรุณาเข้าสู่ระบบก่อน');
  const db = env.DB;
  const uid = ctx.account.uid;
  const key = `delete:${uid}`;
  await checkRateLimit(db, [key]);
  const acc = await db.prepare('SELECT password_hash FROM accounts WHERE id = ?').bind(uid).first();
  const ok = await verifyPassword(typeof body.password === 'string' ? body.password : '', acc?.password_hash);
  if (!ok.ok) {
    await recordFailure(db, [key]);
    fail('permission-denied', 'รหัสผ่านไม่ถูกต้อง');
  }
  const m = ctx.member;
  const t = now();
  const stmts = [];
  if (m && m.role === 'company') {
    const company = await db.prepare('SELECT id, name FROM companies WHERE id = ?').bind(m.companyId).first();
    if (String(body.confirmCompanyName ?? '').trim() !== company.name) {
      fail('failed-precondition', 'กรุณาพิมพ์ชื่อบริษัทให้ตรงทุกตัวอักษร เพื่อยืนยันการลบบริษัทและข้อมูลทั้งหมด');
    }
    // ON DELETE CASCADE: สมาชิก ห้อง อุปกรณ์ คำเชิญ การจอง ช่องเวลา และ audit log ของบริษัทถูกลบตามไปด้วย
    stmts.push(db.prepare('DELETE FROM system_state WHERE key = ?').bind(`backup:${company.id}`));
    stmts.push(db.prepare('DELETE FROM companies WHERE id = ?').bind(company.id));
  } else if (m) {
    const c = m.companyId;
    stmts.push(
      db.prepare(`DELETE FROM booking_slots WHERE booking_id IN (SELECT id FROM bookings WHERE company_id = ? AND user_id = ?
        AND status IN ('pending','approved') AND start > ?)`).bind(c, uid, t),
      db.prepare(`UPDATE bookings SET status = 'cancelled', cancel_reason = 'ผู้จองลบบัญชีผู้ใช้', cancelled_by = ?, updated_at = ?
        WHERE company_id = ? AND user_id = ? AND status IN ('pending','approved') AND start > ?`).bind(uid, t, c, uid, t),
      db.prepare("UPDATE bookings SET user_name = ?, user_email = '' WHERE company_id = ? AND user_id = ?").bind(DELETED_NAME, c, uid),
      db.prepare(`UPDATE bookings SET attendees = (SELECT json_group_array(json(value)) FROM json_each(bookings.attendees)
        WHERE json_extract(value, '$.uid') IS NOT ?) WHERE company_id = ? AND attendees LIKE ?`).bind(uid, c, `%${uid}%`),
      db.prepare("UPDATE audit_logs SET actor_email = '', actor_name = ? WHERE company_id = ? AND actor_id = ?").bind(DELETED_NAME, c, uid),
      auditStmt(db, c, { uid, email: '', name: DELETED_NAME }, 'member.deleteAccount', `users/${uid}`, {}),
    );
  }
  stmts.push(db.prepare('DELETE FROM login_attempts WHERE key = ?').bind(key));
  stmts.push(db.prepare('DELETE FROM accounts WHERE id = ?').bind(uid)); // CASCADE: sessions, password_resets, members
  await db.batch(stmts);
  return { body: { ok: true }, cookie: cookieFor(req, '', 0) };
}
