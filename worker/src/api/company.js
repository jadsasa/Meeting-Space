// บริษัท สมาชิก คำเชิญ และแพ็กเกจ
import { fail, str, int, email as emailField } from '../http.js';
import {
  newId, inviteCode, now, isAdminRole, getCompany, auditStmt, audit,
  requireAuth, requireMember, requireAdmin, requireOwner, toInvite,
} from '../db.js';
import { DEFAULT_SETTINGS, DEFAULT_PLAN, PLANS } from '../config.js';

const planOf = (key) => PLANS[key] || PLANS[DEFAULT_PLAN];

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
    db.prepare(`INSERT INTO companies (id, name, owner_id, owner_email, plan, status, settings, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 'active', ?, ?, ?)`).bind(id, companyName, acc.uid, acc.email, DEFAULT_PLAN, JSON.stringify(DEFAULT_SETTINGS), t, t),
    db.prepare(`INSERT INTO members (account_id, company_id, email, display_name, role, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'company', 1, ?, ?)`).bind(acc.uid, id, acc.email, displayName, t, t),
    db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(displayName, t, acc.uid),
    auditStmt(db, id, actor, 'company.create', `companies/${id}`, { companyName }),
  ]);
  return { companyId: id };
}

export async function createInvite(ctx, data) {
  const actor = requireAdmin(ctx);
  const role = data.role === 'admin' ? 'admin' : 'user';
  if (role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่เชิญผู้ดูแลระบบได้');
  const target = emailField(data.email, 'อีเมลผู้ถูกเชิญ');
  const days = int(data.expiresInDays, 'อายุคำเชิญ', { min: 1, max: 30, fallback: 7 });
  const maxUses = target ? 1 : int(data.maxUses, 'จำนวนครั้งที่ใช้ได้', { min: 1, max: 500, fallback: 1 });
  const code = inviteCode();
  const expiresAt = now() + days * 86_400_000;
  const db = ctx.db;
  await db.batch([
    db.prepare(`INSERT INTO invites (code, company_id, role, email, max_uses, uses, expires_at, revoked, created_by, created_by_email, created_at)
      VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?)`).bind(code, actor.companyId, role, target, maxUses, expiresAt, actor.uid, actor.email, now()),
    auditStmt(db, actor.companyId, actor, 'invite.create', `invites/${code}`, { role, email: target, maxUses, expiresInDays: days }),
  ]);
  const base = (ctx.env.APP_URL || ctx.origin).replace(/\/$/, '');
  return { code, link: `${base}/join?code=${code}`, expiresAt };
}

export async function revokeInvite(ctx, data) {
  const actor = requireAdmin(ctx);
  const code = str(data.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const res = await ctx.db.prepare('UPDATE invites SET revoked = 1 WHERE code = ? AND company_id = ?').bind(code, actor.companyId).run();
  if (!res.meta.changes) fail('not-found', 'ไม่พบคำเชิญนี้');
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
  if (n >= plan.maxUsers) fail('resource-exhausted', `บริษัทมีผู้ใช้ครบตามแพ็กเกจ ${plan.label} (${plan.maxUsers} คน) แล้ว`);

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
    if (!['admin', 'user'].includes(data.role)) fail('invalid-argument', 'บทบาทไม่ถูกต้อง');
    if (data.role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่แต่งตั้งผู้ดูแลระบบได้');
    sets.push('role = ?'); vals.push(data.role); detail.role = data.role;
  }
  if (wantsActive) {
    const active = data.active === true;
    if (active && !target.active) {
      const company = await getCompany(db, actor.companyId);
      const { n } = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
      if (n >= planOf(company.plan).maxUsers) fail('resource-exhausted', 'จำนวนผู้ใช้ครบตามแพ็กเกจแล้ว');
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
  const { results } = await ctx.db.prepare(`SELECT * FROM invites WHERE company_id = ? AND revoked = 0 AND uses < max_uses AND expires_at > ?
    ORDER BY created_at DESC LIMIT 100`).bind(actor.companyId, now()).all();
  return { invites: results.map(toInvite) };
}
