// บริษัท สมาชิก และคำเชิญ
import { fail, str, int, email as emailField } from '../http.js';
import {
  newId, inviteCode, now, isAdminRole, getCompany, auditStmt, audit,
  requireAuth, requireMember, requireAdmin, requireOwner, toInvite, toBooking,
} from '../db.js';
import { DEFAULT_SETTINGS, DEFAULT_PLAN, PLANS, TIME_ZONE } from '../config.js';
import { emailEnabled, inviteEmail, sendEmailBatch, notifyBookingEvent } from '../notify.js';
import { buildCompanyBackup } from '../backup.js';

const planOf = (key) => PLANS[key] || PLANS[DEFAULT_PLAN];
const ROLE_TEXT = { admin: 'ผู้ดูแลระบบ', user: 'ผู้ใช้งาน' };
// คำเชิญไม่มีวันหมดอายุ: เก็บเป็นวันที่ไกลมากเพื่อให้ตรงกับ schema เดิม (expires_at NOT NULL)
export const NO_EXPIRY = 253402300799000;
const fmtExpire = (ms) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone: TIME_ZONE, dateStyle: 'long', timeStyle: 'short' }).format(new Date(ms));
const appBase = (ctx) => (ctx.env.APP_URL || ctx.origin).replace(/\/$/, '');

/** ส่งอีเมลเชิญ (ทำงานเบื้องหลัง ไม่ทำให้หน้าเว็บรอ) — คืน true ถ้าระบบอีเมลเปิดอยู่ */
async function queueInviteEmails(ctx, actor, items) {
  if (!items.length || !emailEnabled(ctx.env)) return false;
  const company = await getCompany(ctx.db, actor.companyId);
  const messages = items.map((i) => ({
    to: i.email,
    idempotencyKey: `invite-${i.code}`,
    ...inviteEmail({ companyName: company.name, inviterName: actor.name || actor.email, roleText: ROLE_TEXT[i.role], link: i.link, code: i.code, expiresText: i.expiresAt < NO_EXPIRY ? fmtExpire(i.expiresAt) : '' }),
  }));
  ctx.waitUntil(sendEmailBatch(ctx.env, messages).catch((err) => console.error('invite email', String(err))));
  return true;
}

/** สมัครบริษัทใหม่ (ผู้สมัครเป็นเจ้าของบริษัท) */
export async function registerCompany(ctx, data) {
  const acc = requireAuth(ctx);
  if (ctx.member) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const companyName = str(data.companyName, 'ชื่อบริษัท', { min: 2, max: 120, required: true });
  const displayName = str(data.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  const db = ctx.db;
  const id = newId();
  const t = now();
  const actor = { uid: acc.uid, email: acc.email, name: displayName };
  await db.batch([
    db.prepare(`INSERT INTO companies (id, name, owner_id, owner_email, plan, status, settings, join_code, join_enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?, 1, ?, ?)`).bind(id, companyName, acc.uid, acc.email, DEFAULT_PLAN, JSON.stringify(DEFAULT_SETTINGS), `J${inviteCode(11)}`, t, t),
    db.prepare(`INSERT INTO members (account_id, company_id, email, display_name, role, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'company', 1, ?, ?)`).bind(acc.uid, id, acc.email, displayName, t, t),
    db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(displayName, t, acc.uid),
    auditStmt(db, id, actor, 'company.create', `companies/${id}`, { companyName }),
  ]);
  return { companyId: id };
}

export async function createInvite(ctx, data) {
  const actor = requireAdmin(ctx);
  const role = ['admin', 'approver'].includes(data.role) ? data.role : 'user';
  if (role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่เชิญผู้ดูแลระบบได้');
  const target = emailField(data.email, 'อีเมลผู้ถูกเชิญ');
  const maxUses = target ? 1 : int(data.maxUses, 'จำนวนครั้งที่ใช้ได้', { min: 1, max: 500, fallback: 1 });
  const code = inviteCode();
  const expiresAt = NO_EXPIRY;
  const db = ctx.db;
  await db.batch([
    db.prepare(`INSERT INTO invites (code, company_id, role, email, max_uses, uses, expires_at, revoked, created_by, created_by_email, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)`).bind(code, actor.companyId, role, target, maxUses, expiresAt, actor.uid, actor.email, now()),
    auditStmt(db, actor.companyId, actor, 'invite.create', `invites/${code}`, { role, email: target, maxUses }),
  ]);
  const link = `${appBase(ctx)}/join?code=${code}`;
  const emailed = target && data.sendEmail !== false ? await queueInviteEmails(ctx, actor, [{ email: target, role, code, link, expiresAt }]) : false;
  return { code, link, expiresAt, emailed };
}

/**
 * เชิญหลายคนพร้อมกัน (นำเข้าจาก Excel/CSV) — คำเชิญผูกกับอีเมล ใช้ได้ครั้งเดียว
 * data: { invites: [{ email, role }], sendEmail }
 * ผลลัพธ์แยกสถานะรายคน: created | exists (มีคำเชิญค้างอยู่ ใช้โค้ดเดิม) | member | other-company | duplicate | invalid | forbidden
 */
export async function createInvites(ctx, data) {
  const actor = requireAdmin(ctx);
  const input = Array.isArray(data.invites) ? data.invites : [];
  if (!input.length) fail('invalid-argument', 'ไม่พบรายชื่อที่จะเชิญ');
  if (input.length > 200) fail('invalid-argument', 'นำเข้าได้ครั้งละไม่เกิน 200 รายชื่อ');
  const db = ctx.db;
  const t = now();
  const expiresAt = NO_EXPIRY;
  const base = appBase(ctx);

  const [mine, open] = await db.batch([
    db.prepare('SELECT lower(email) AS email FROM members WHERE company_id = ?').bind(actor.companyId),
    db.prepare('SELECT code, lower(email) AS email, role, expires_at FROM invites WHERE company_id = ? AND email <> \'\' AND revoked = 0 AND uses < max_uses AND expires_at > ?').bind(actor.companyId, t),
  ]);
  const members = new Set(mine.results.map((r) => r.email));
  const openInvites = new Map(open.results.map((r) => [r.email, r]));

  const results = [];
  const seen = new Set();
  for (const row of input) {
    const raw = String(row?.email ?? '').trim();
    let mail = '';
    try { mail = emailField(raw, 'อีเมล', true); } catch { results.push({ email: raw, status: 'invalid', message: 'อีเมลไม่ถูกต้อง' }); continue; }
    const rr = String(row?.role ?? '').trim().toLowerCase();
    const role = rr === 'admin' ? 'admin' : rr === 'approver' ? 'approver' : 'user';
    if (seen.has(mail)) { results.push({ email: mail, role, status: 'duplicate', message: 'ซ้ำในไฟล์' }); continue; }
    seen.add(mail);
    if (role === 'admin' && actor.role !== 'company') { results.push({ email: mail, role, status: 'forbidden', message: 'เฉพาะเจ้าของบริษัทที่เชิญผู้ดูแลระบบได้' }); continue; }
    if (members.has(mail)) { results.push({ email: mail, role, status: 'member', message: 'เป็นสมาชิกอยู่แล้ว' }); continue; }
    const existing = openInvites.get(mail);
    if (existing) {
      results.push({ email: mail, role: existing.role, status: 'exists', message: 'มีคำเชิญที่ยังใช้ได้อยู่แล้ว (ใช้โค้ดเดิม)', code: existing.code, link: `${base}/join?code=${existing.code}`, expiresAt: existing.expires_at });
      continue;
    }
    results.push({ email: mail, role, status: 'created', code: inviteCode(), expiresAt });
  }

  // อีเมลที่เป็นสมาชิกบริษัทอื่นอยู่แล้ว (หนึ่งบัญชีอยู่ได้บริษัทเดียว) — แจ้งให้ทราบ แต่ยังสร้างคำเชิญไว้ได้
  const created = results.filter((r) => r.status === 'created');
  for (let i = 0; i < created.length; i += 90) {
    const part = created.slice(i, i + 90);
    const { results: others } = await db.prepare(`SELECT lower(email) AS email FROM members WHERE company_id <> ? AND lower(email) IN (${part.map(() => '?').join(',')})`)
      .bind(actor.companyId, ...part.map((r) => r.email)).all();
    const busy = new Set(others.map((r) => r.email));
    for (const r of part) if (busy.has(r.email)) r.warning = 'อีเมลนี้เป็นสมาชิกบริษัทอื่นอยู่ จะเข้าร่วมได้เมื่อออกจากบริษัทเดิมก่อน';
  }

  const stmts = created.map((r) => {
    r.link = `${base}/join?code=${r.code}`;
    return db.prepare(`INSERT INTO invites (code, company_id, role, email, max_uses, uses, expires_at, revoked, created_by, created_by_email, created_at)
      VALUES (?, ?, ?, ?, 1, 0, ?, 0, ?, ?, ?)`).bind(r.code, actor.companyId, r.role, r.email, expiresAt, actor.uid, actor.email, t);
  });
  if (created.length) stmts.push(auditStmt(db, actor.companyId, actor, 'invite.bulkCreate', `companies/${actor.companyId}`, { count: created.length }));
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));

  const company = await getCompany(db, actor.companyId);
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
  const plan = planOf(company.plan);
  const toEmail = results.filter((r) => r.status === 'created' || r.status === 'exists');
  const emailed = data.sendEmail !== false ? await queueInviteEmails(ctx, actor, toEmail) : false;
  return {
    results,
    emailed,
    planWarning: n + created.length > plan.maxUsers
      ? `ถ้าทุกคนตอบรับ จะมีผู้ใช้ ${n + created.length} คน เกินจำนวนสูงสุดของระบบ (${plan.maxUsers} คน) — คนที่เข้าร่วมหลังครบจำนวนจะเข้าไม่ได้`
      : '',
  };
}

/** ดาวน์โหลดข้อมูลทั้งหมดของบริษัท (สำรองข้อมูล / ขอข้อมูลตาม PDPA) */
export async function exportCompanyData(ctx) {
  const actor = requireOwner(ctx);
  const backup = await buildCompanyBackup(ctx.db, actor.companyId);
  await audit(ctx.db, actor.companyId, actor, 'company.export', `companies/${actor.companyId}`, { bookings: backup.bookings.length });
  return backup;
}

export async function revokeInvite(ctx, data) {
  const actor = requireAdmin(ctx);
  const code = str(data.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const res = await ctx.db.prepare('UPDATE invites SET revoked = 1 WHERE code = ? AND company_id = ?').bind(code, actor.companyId).run();
  if (!res.meta.changes) fail('not-found', 'ไม่พบคำเชิญนี้ หรือถูกลบไปแล้ว');
  await audit(ctx.db, actor.companyId, actor, 'invite.revoke', `invites/${code}`);
  return { ok: true };
}

async function loadInvite(db, code) {
  const inv = await db.prepare(`SELECT i.*, c.name AS company_name, c.plan, c.status AS company_status
      FROM invites i JOIN companies c ON c.id = i.company_id WHERE i.code = ?`).bind(code).first();
  if (!inv || inv.revoked) fail('not-found', 'โค้ดคำเชิญไม่ถูกต้องหรือถูกยกเลิกแล้ว');
  if (inv.expires_at < now()) fail('deadline-exceeded', 'คำเชิญนี้หมดอายุแล้ว กรุณาขอคำเชิญใหม่จากผู้ดูแล');
  if (inv.uses >= inv.max_uses) fail('resource-exhausted', 'คำเชิญนี้ถูกใช้ครบจำนวนแล้ว');
  if (inv.company_status !== 'active') fail('failed-precondition', 'บริษัทนี้ไม่ได้เปิดใช้งาน');
  return inv;
}

/** ดูข้อมูลคำเชิญก่อนตอบรับ (ไม่ต้องล็อกอิน) */
export async function getInviteInfo(ctx, data) {
  const code = str(data.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const inv = await loadInvite(ctx.db, code);
  return { companyName: inv.company_name, role: inv.role, email: inv.email, expiresAt: inv.expires_at };
}

export async function acceptInvite(ctx, data) {
  const acc = requireAuth(ctx);
  if (ctx.member) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const code = str(data.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const displayName = str(data.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  const db = ctx.db;
  const inv = await loadInvite(db, code);
  if (inv.email && inv.email !== acc.email.toLowerCase()) fail('permission-denied', `คำเชิญนี้สำหรับอีเมล ${inv.email} เท่านั้น`);
  const plan = planOf(inv.plan);
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(inv.company_id).first();
  if (n >= plan.maxUsers) fail('resource-exhausted', `บริษัทมีผู้ใช้ครบจำนวนสูงสุดของระบบ (${plan.maxUsers} คน) แล้ว กรุณาติดต่อผู้ดูแลระบบ`);

  // ใช้สิทธิ์คำเชิญแบบมีเงื่อนไข กันการใช้เกินจำนวนเมื่อมีคนกดพร้อมกัน
  const used = await db.prepare('UPDATE invites SET uses = uses + 1 WHERE code = ? AND uses < max_uses AND revoked = 0').bind(code).run();
  if (!used.meta.changes) fail('resource-exhausted', 'คำเชิญนี้ถูกใช้ครบจำนวนแล้ว');
  const t = now();
  await db.batch([
    db.prepare(`INSERT INTO members (account_id, company_id, email, display_name, role, active, invited_by, invite_code, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`).bind(acc.uid, inv.company_id, acc.email.toLowerCase(), displayName, inv.role, inv.created_by, code, t, t),
    db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(displayName, t, acc.uid),
    auditStmt(db, inv.company_id, { uid: acc.uid, email: acc.email, name: displayName }, 'member.join', `users/${acc.uid}`, { code, role: inv.role }),
  ]);
  return { companyId: inv.company_id, role: inv.role };
}

/**
 * นำผู้ใช้ออกจากบริษัท (เช่น ลาออก) — ไม่ลบประวัติ
 * - ลบสถานะสมาชิกและออกจากระบบทันที (บัญชียังอยู่ เจ้าตัวลบเองได้ตาม PDPA)
 * - การจองที่ยังไม่เริ่ม/รออนุมัติถูกยกเลิก ห้องว่างให้คนอื่น
 * - การจองเก่า รายงาน และประวัติการใช้งานยังเก็บชื่อผู้จองไว้ตามเดิม
 */
export async function removeMember(ctx, data) {
  const actor = requireAdmin(ctx);
  const uid = str(data.uid, 'ผู้ใช้', { max: 64, required: true });
  const db = ctx.db;
  if (uid === actor.uid) fail('failed-precondition', 'ไม่สามารถนำตัวเองออกจากบริษัทได้');
  const target = await db.prepare('SELECT * FROM members WHERE account_id = ? AND company_id = ?').bind(uid, actor.companyId).first();
  if (!target) fail('not-found', 'ไม่พบผู้ใช้นี้ในบริษัท');
  if (target.role === 'company') fail('permission-denied', 'ไม่สามารถนำเจ้าของบริษัทออกได้');
  if (target.role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่นำผู้ดูแลระบบออกได้');
  const t = now();
  const reason = 'ผู้จองถูกนำออกจากบริษัท';
  const { results: future } = await db.prepare(`SELECT * FROM bookings WHERE company_id = ? AND user_id = ? AND status IN ('approved','pending') AND start > ?
    ORDER BY start LIMIT 500`).bind(actor.companyId, uid, t).all();
  const stmts = [];
  for (const b of future) {
    stmts.push(db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').bind(b.id));
    stmts.push(db.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?`).bind(actor.uid, reason, t, b.id));
  }
  stmts.push(
    db.prepare('DELETE FROM members WHERE account_id = ? AND company_id = ?').bind(uid, actor.companyId),
    db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(uid),
    db.prepare("UPDATE join_requests SET status = 'cancelled', decided_at = ? WHERE account_id = ? AND status IN ('verifying','pending')").bind(t, uid),
    auditStmt(db, actor.companyId, actor, 'member.remove', `users/${uid}`, {
      name: target.display_name, email: target.email, role: target.role, cancelledBookings: future.length,
    }),
  );
  for (let i = 0; i < stmts.length; i += 50) await db.batch(stmts.slice(i, i + 50));
  if (future.length) {
    const cancelled = future.map((r) => ({ ...toBooking(r), status: 'cancelled', cancelReason: reason }));
    ctx.waitUntil(notifyBookingEvent(ctx.env, 'cancelled', actor.companyId, cancelled, actor).catch((e) => console.error('remove member notify', String(e))));
  }
  return { ok: true, cancelledBookings: future.length, name: target.display_name };
}

/** แก้ไขสมาชิก: ชื่อ / บทบาท / ระงับ-เปิดใช้ (มีผลทันทีเพราะสิทธิ์ตรวจจากฐานข้อมูลทุก request) */
export async function updateMember(ctx, data) {
  const actor = requireMember(ctx);
  const uid = str(data.uid, 'ผู้ใช้', { max: 64, required: true });
  const db = ctx.db;
  const target = await db.prepare('SELECT * FROM members WHERE account_id = ? AND company_id = ?').bind(uid, actor.companyId).first();
  if (!target) fail('not-found', 'ไม่พบผู้ใช้นี้ในบริษัท');
  const isSelf = uid === actor.uid;
  const sets = [];
  const vals = [];
  const stmts = [];
  const detail = { email: target.email };

  if (data.displayName !== undefined) {
    if (!isSelf && !isAdminRole(actor.role)) fail('permission-denied', 'แก้ไขได้เฉพาะชื่อของตัวเอง');
    const name = str(data.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
    sets.push('display_name = ?'); vals.push(name); detail.displayName = name;
    stmts.push(db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(name, now(), uid));
  }
  const wantsRole = data.role !== undefined;
  const wantsActive = data.active !== undefined;
  if (wantsRole || wantsActive) {
    if (!isAdminRole(actor.role)) fail('permission-denied', 'เฉพาะผู้ดูแลระบบเท่านั้น');
    if (isSelf) fail('failed-precondition', 'ไม่สามารถเปลี่ยนบทบาทหรือระงับบัญชีของตัวเองได้');
    if (target.role === 'company') fail('permission-denied', 'ไม่สามารถแก้ไขบัญชีเจ้าของบริษัทได้');
    if (target.role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่แก้ไขผู้ดูแลระบบได้');
  }
  if (wantsRole) {
    if (!['admin', 'approver', 'user'].includes(data.role)) fail('invalid-argument', 'บทบาทไม่ถูกต้อง');
    if (data.role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่แต่งตั้งผู้ดูแลระบบได้');
    sets.push('role = ?'); vals.push(data.role); detail.role = data.role;
  }
  if (wantsActive) {
    const active = data.active === true;
    if (active && !target.active) {
      const company = await getCompany(db, actor.companyId);
      const { n } = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
      if (n >= planOf(company.plan).maxUsers) fail('resource-exhausted', 'จำนวนผู้ใช้ครบจำนวนสูงสุดของระบบแล้ว');
    }
    sets.push('active = ?'); vals.push(active ? 1 : 0); detail.active = active;
    if (!active) stmts.push(db.prepare('DELETE FROM sessions WHERE account_id = ?').bind(uid)); // ออกจากระบบทันที
  }
  if (!sets.length) fail('invalid-argument', 'ไม่มีข้อมูลที่ต้องแก้ไข');

  await db.batch([
    db.prepare(`UPDATE members SET ${sets.join(', ')}, updated_at = ? WHERE account_id = ?`).bind(...vals, now(), uid),
    ...stmts,
    auditStmt(db, actor.companyId, actor, 'member.update', `users/${uid}`, detail),
  ]);
  return { ok: true };
}

export async function updateCompany(ctx, data) {
  const actor = requireOwner(ctx);
  const db = ctx.db;
  const company = await getCompany(db, actor.companyId);
  const stmts = [];
  if (data.name !== undefined) {
    const name = str(data.name, 'ชื่อบริษัท', { min: 2, max: 120, required: true });
    stmts.push(db.prepare('UPDATE companies SET name = ?, updated_at = ? WHERE id = ?').bind(name, now(), actor.companyId));
    stmts.push(auditStmt(db, actor.companyId, actor, 'company.update', `companies/${actor.companyId}`, { companyName: name }));
  }
  if (data.plan !== undefined) {
    const plan = PLANS[data.plan];
    if (!plan) fail('invalid-argument', 'แพ็กเกจไม่ถูกต้อง');
    const rooms = await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
    const users = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
    if (rooms.n > plan.maxRooms) fail('failed-precondition', `มีห้องที่ใช้งาน ${rooms.n} ห้อง เกินขีดจำกัดของแพ็กเกจ ${plan.label} (${plan.maxRooms} ห้อง) — ปิดใช้งานห้องก่อนเปลี่ยนแพ็กเกจ`);
    if (users.n > plan.maxUsers) fail('failed-precondition', `มีผู้ใช้ ${users.n} คน เกินขีดจำกัดของแพ็กเกจ ${plan.label} (${plan.maxUsers} คน)`);
    stmts.push(db.prepare('UPDATE companies SET plan = ?, updated_at = ? WHERE id = ?').bind(data.plan, now(), actor.companyId));
    stmts.push(auditStmt(db, actor.companyId, actor, 'company.plan', `companies/${actor.companyId}`, { from: company.plan, to: data.plan }));
  }
  if (!stmts.length) fail('invalid-argument', 'ไม่มีข้อมูลที่ต้องแก้ไข');
  await db.batch(stmts);
  return { ok: true };
}

export async function getPlans() {
  return { plans: PLANS };
}

/** ข้อมูลหน้า "บริษัทและแพ็กเกจ" */
export async function getCompanyOverview(ctx) {
  const actor = requireOwner(ctx);
  const db = ctx.db;
  const since = now() - 30 * 86_400_000;
  const [rooms, users, bookings] = await db.batch([
    db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId),
    db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(actor.companyId),
    db.prepare('SELECT COUNT(*) AS n FROM bookings WHERE company_id = ? AND start >= ?').bind(actor.companyId, since),
  ]);
  return { plans: PLANS, usage: { rooms: rooms.results[0].n, users: users.results[0].n, bookings: bookings.results[0].n } };
}

export async function listInvites(ctx) {
  const actor = requireAdmin(ctx);
  // แสดงทุกคำเชิญที่ยังไม่ถูกลบ ทั้งที่ใช้แล้วและยังไม่ใช้ พร้อมชื่อคนที่ใช้
  const { results } = await ctx.db.prepare(`SELECT i.*,
      (SELECT group_concat(m.display_name, ', ') FROM members m WHERE m.invite_code = i.code AND m.company_id = i.company_id) AS used_by,
      (SELECT max(m.created_at) FROM members m WHERE m.invite_code = i.code AND m.company_id = i.company_id) AS used_at
    FROM invites i WHERE i.company_id = ? AND i.revoked = 0
    ORDER BY (i.uses >= i.max_uses), i.created_at DESC LIMIT 300`).bind(actor.companyId).all();
  return { invites: results.map((r) => ({ ...toInvite(r), usedBy: r.used_by || '', usedAt: r.used_at || null })) };
}
