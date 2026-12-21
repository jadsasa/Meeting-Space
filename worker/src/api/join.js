// เข้าร่วมบริษัทโดยไม่ต้องส่งโค้ดเชิญทุกครั้ง
// - ลิงก์เข้าร่วมถาวรของบริษัท (Admin เปิด/ปิด และสร้างใหม่ได้เมื่อลิงก์หลุด)
// - อีเมลโดเมนบริษัท: ยืนยันอีเมลแล้วเข้าร่วมทันที (ไม่ต้องรอ Admin)
// - อีเมลอื่น: ส่งคำขอ ให้ Admin กดอนุมัติ
import { fail, str, id as idField } from '../http.js';
import { newId, inviteCode, now, auditStmt, requireAuth, requireAdmin, getCompany } from '../db.js';
import { randomToken, sha256 } from '../auth.js';
import { PLANS, DEFAULT_PLAN } from '../config.js';
import { emailEnabled, sendEmail, sendEmailBatch, joinVerifyEmail, joinRequestAdminEmail, joinDecisionEmail } from '../notify.js';

const VERIFY_HOURS = 48;
const RESEND_GAP_MS = 60_000;
// ผู้ให้บริการอีเมลทั่วไป ใช้เป็น "โดเมนบริษัท" ไม่ได้ (ใครก็สมัครได้)
const PUBLIC_DOMAINS = new Set(['gmail.com', 'googlemail.com', 'hotmail.com', 'hotmail.co.th', 'outlook.com', 'outlook.co.th', 'live.com',
  'msn.com', 'yahoo.com', 'yahoo.co.th', 'icloud.com', 'me.com', 'proton.me', 'protonmail.com', 'aol.com', 'gmx.com', 'yandex.com', 'mail.com']);
const DOMAIN_RE = /^(?=.{3,120}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/;

const planOf = (key) => PLANS[key] || PLANS[DEFAULT_PLAN];
const appBase = (ctx) => (ctx.env.APP_URL || ctx.origin).replace(/\/$/, '');
const joinLink = (ctx, code) => `${appBase(ctx)}/join?company=${encodeURIComponent(code)}`;
const domainsOf = (s) => String(s || '').split(',').map((d) => d.trim()).filter(Boolean);
const domainOfEmail = (email) => String(email).toLowerCase().split('@')[1] || '';

/** แปลง/ตรวจรายชื่อโดเมน: ตัด @ และช่องว่าง, ห้ามโดเมนอีเมลสาธารณะ */
export function cleanDomains(input) {
  const list = (Array.isArray(input) ? input : String(input ?? '').split(/[\s,;]+/))
    .map((d) => String(d).trim().toLowerCase().replace(/^@/, '')).filter(Boolean);
  const out = [...new Set(list)];
  if (out.length > 10) fail('invalid-argument', 'ใส่โดเมนได้ไม่เกิน 10 โดเมน');
  for (const d of out) {
    if (!DOMAIN_RE.test(d)) fail('invalid-argument', `โดเมน "${d}" ไม่ถูกต้อง ตัวอย่างที่ถูก: jjandm.com`);
    if (PUBLIC_DOMAINS.has(d)) fail('invalid-argument', `ใช้ ${d} เป็นโดเมนบริษัทไม่ได้ เพราะใครก็สมัครอีเมลนี้ได้`);
  }
  return out;
}

async function loadCompanyByCode(db, code) {
  const c = await db.prepare('SELECT id, name, plan, status, join_enabled, join_domains FROM companies WHERE join_code = ?').bind(code).first();
  if (!c || !c.join_enabled) fail('not-found', 'ลิงก์เข้าร่วมนี้ใช้ไม่ได้แล้ว กรุณาขอลิงก์ใหม่จากผู้ดูแลระบบ');
  if (c.status !== 'active') fail('failed-precondition', 'บริษัทนี้ถูกระงับการใช้งาน');
  return c;
}

async function assertSeat(db, company) {
  const plan = planOf(company.plan);
  const { n } = await db.prepare('SELECT COUNT(*) AS n FROM members WHERE company_id = ? AND active = 1').bind(company.id).first();
  if (n >= plan.maxUsers) fail('resource-exhausted', `บริษัทมีผู้ใช้ครบตามแพ็กเกจ ${plan.label} (${plan.maxUsers} คน) แล้ว กรุณาติดต่อผู้ดูแลระบบ`);
}

/** เพิ่มเป็นสมาชิก (บทบาทผู้ใช้งาน) และปิดคำขอ */
function joinStmts(db, req, role, decidedBy, actor) {
  const t = now();
  return [
    db.prepare(`INSERT INTO members (account_id, company_id, email, display_name, role, active, invited_by, invite_code, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?)`).bind(req.account_id, req.company_id, req.email, req.display_name, role, decidedBy, 'JOIN-LINK', t, t),
    db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(req.display_name, t, req.account_id),
    db.prepare("UPDATE join_requests SET status = 'approved', decided_by = ?, decided_at = ?, verify_hash = NULL WHERE id = ?").bind(decidedBy, t, req.id),
    auditStmt(db, req.company_id, actor, 'member.join', `users/${req.account_id}`, { via: decidedBy === 'email-domain' ? 'email-domain' : 'join-request', role }),
  ];
}

// ---------- Admin ----------

export async function getJoinSettings(ctx) {
  const actor = requireAdmin(ctx);
  const c = await ctx.db.prepare('SELECT join_code, join_enabled, join_domains FROM companies WHERE id = ?').bind(actor.companyId).first();
  if (!c.join_code || !c.join_enabled) return updateJoinSettings(ctx, {}); // สร้าง/เปิดลิงก์ให้อัตโนมัติ
  const { n } = await ctx.db.prepare("SELECT COUNT(*) AS n FROM join_requests WHERE company_id = ? AND status = 'pending'").bind(actor.companyId).first();
  return {
    enabled: !!c.join_enabled,
    code: c.join_code || '',
    link: c.join_code ? joinLink(ctx, c.join_code) : '',
    domains: domainsOf(c.join_domains),
    pending: n,
    emailEnabled: emailEnabled(ctx.env),
  };
}

/** data: { enabled?, domains?, regenerate? } */
export async function updateJoinSettings(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const cur = await db.prepare('SELECT join_code, join_enabled, join_domains FROM companies WHERE id = ?').bind(actor.companyId).first();
  const enabled = true; // ลิงก์เข้าร่วมเปิดตลอด (ปิดลิงก์เก่าด้วยการสร้างลิงก์ใหม่)
  const domains = data.domains === undefined ? domainsOf(cur.join_domains) : cleanDomains(data.domains);
  let code = cur.join_code;
  if (!code || data.regenerate) code = `J${inviteCode(11)}`;
  const detail = { enabled, domains };
  if (data.regenerate) detail.regenerated = true;
  await db.batch([
    db.prepare('UPDATE companies SET join_code = ?, join_enabled = ?, join_domains = ?, updated_at = ? WHERE id = ?')
      .bind(code, enabled ? 1 : 0, domains.join(','), now(), actor.companyId),
    auditStmt(db, actor.companyId, actor, 'company.joinLink', `companies/${actor.companyId}`, detail),
  ]);
  return getJoinSettings(ctx);
}

export async function listJoinRequests(ctx) {
  const actor = requireAdmin(ctx);
  const { results } = await ctx.db.prepare(`SELECT id, email, display_name, status, created_at FROM join_requests
    WHERE company_id = ? AND status IN ('pending', 'verifying') ORDER BY created_at DESC LIMIT 200`).bind(actor.companyId).all();
  return results.map((r) => ({ id: r.id, email: r.email, displayName: r.display_name, status: r.status, createdAt: r.created_at }));
}

/** data: { id, approve: boolean, role?: 'user' | 'admin' } */
export async function decideJoinRequest(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const id = idField(data.id, 'คำขอ');
  const req = await db.prepare('SELECT * FROM join_requests WHERE id = ? AND company_id = ?').bind(id, actor.companyId).first();
  if (!req) fail('not-found', 'ไม่พบคำขอนี้');
  if (req.status !== 'pending' && req.status !== 'verifying') fail('failed-precondition', 'คำขอนี้ถูกดำเนินการไปแล้ว');
  const company = await getCompany(db, actor.companyId);
  if (data.approve) {
    const role = data.role === 'admin' ? 'admin' : 'user';
    const already = await db.prepare('SELECT 1 FROM members WHERE account_id = ?').bind(req.account_id).first();
    if (already) {
      await db.prepare("UPDATE join_requests SET status = 'cancelled', decided_at = ? WHERE id = ?").bind(now(), id).run();
      fail('failed-precondition', 'ผู้ใช้นี้เป็นสมาชิกบริษัทอื่นอยู่แล้ว');
    }
    await assertSeat(db, { id: actor.companyId, plan: company.plan });
    await db.batch(joinStmts(db, req, role, actor.uid, actor));
  } else {
    await db.batch([
      db.prepare("UPDATE join_requests SET status = 'rejected', decided_by = ?, decided_at = ?, verify_hash = NULL WHERE id = ?").bind(actor.uid, now(), id),
      auditStmt(db, actor.companyId, actor, 'join.reject', `join_requests/${id}`, { email: req.email }),
    ]);
  }
  if (emailEnabled(ctx.env)) {
    const msg = joinDecisionEmail({ companyName: company.name, name: req.display_name, approved: !!data.approve, link: `${appBase(ctx)}/app` });
    ctx.waitUntil(sendEmail(ctx.env, { to: [req.email], idempotencyKey: `join-decision-${id}`, ...msg }).catch((e) => console.error('join decision email', String(e))));
  }
  return { ok: true };
}

// ---------- ผู้สมัคร ----------

/** ข้อมูลบริษัทจากลิงก์เข้าร่วม (ไม่ต้องล็อกอิน) */
export async function getJoinInfo(ctx, data) {
  const code = str(data.code, 'ลิงก์เข้าร่วม', { max: 20, required: true }).toUpperCase();
  const c = await loadCompanyByCode(ctx.db, code);
  return { companyName: c.name, hasDomains: domainsOf(c.join_domains).length > 0 };
}

async function sendVerify(ctx, req, companyName) {
  const token = randomToken(32);
  const t = now();
  await ctx.db.prepare('UPDATE join_requests SET verify_hash = ?, verify_expires = ?, verify_sent_at = ? WHERE id = ?')
    .bind(await sha256(token), t + VERIFY_HOURS * 3_600_000, t, req.id).run();
  const link = `${appBase(ctx)}/join?verify=${token}`;
  const msg = joinVerifyEmail({ companyName, name: req.display_name, link, hours: VERIFY_HOURS });
  ctx.waitUntil(sendEmail(ctx.env, { to: [req.email], idempotencyKey: `join-verify-${req.id}-${t}`, ...msg }).catch((e) => console.error('join verify email', String(e))));
}

async function notifyAdmins(ctx, company, req) {
  if (!emailEnabled(ctx.env)) return;
  const { results } = await ctx.db.prepare("SELECT email FROM members WHERE company_id = ? AND active = 1 AND role IN ('company', 'admin')").bind(company.id).all();
  if (!results.length) return;
  const msg = joinRequestAdminEmail({ companyName: company.name, name: req.display_name, email: req.email, link: `${appBase(ctx)}/app#/admin/users` });
  ctx.waitUntil(sendEmailBatch(ctx.env, results.map((a) => ({ to: a.email, idempotencyKey: `join-req-${req.id}-${a.email}`, ...msg })))
    .catch((e) => console.error('join admin email', String(e))));
}

/** ขอเข้าร่วมผ่านลิงก์ถาวร: data { code, displayName } */
export async function requestJoin(ctx, data) {
  const acc = requireAuth(ctx);
  if (ctx.member) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const code = str(data.code, 'ลิงก์เข้าร่วม', { max: 20, required: true }).toUpperCase();
  const displayName = str(data.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  const db = ctx.db;
  const company = await loadCompanyByCode(db, code);
  const email = acc.email.toLowerCase();
  const byDomain = domainsOf(company.join_domains).includes(domainOfEmail(email));
  if (byDomain && !emailEnabled(ctx.env)) fail('unavailable', 'ระบบส่งอีเมลยืนยันยังไม่พร้อม กรุณาติดต่อผู้ดูแลระบบ');

  const open = await db.prepare("SELECT * FROM join_requests WHERE account_id = ? AND status IN ('verifying', 'pending')").bind(acc.uid).first();
  if (open) {
    if (open.company_id !== company.id) fail('failed-precondition', 'บัญชีนี้มีคำขอเข้าร่วมบริษัทอื่นค้างอยู่ ยกเลิกคำขอเดิมก่อน');
    if (open.status === 'verifying') {
      if (now() - (open.verify_sent_at || 0) < RESEND_GAP_MS) fail('resource-exhausted', 'เพิ่งส่งอีเมลยืนยันไป กรุณารอ 1 นาทีก่อนขอส่งใหม่');
      await sendVerify(ctx, open, company.name);
    }
    return { status: open.status, email, companyName: company.name, id: open.id };
  }
  await assertSeat(db, company);
  const req = { id: newId(), company_id: company.id, account_id: acc.uid, email, display_name: displayName, status: byDomain ? 'verifying' : 'pending' };
  await db.batch([
    db.prepare(`INSERT INTO join_requests (id, company_id, account_id, email, display_name, status, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .bind(req.id, req.company_id, req.account_id, email, displayName, req.status, now()),
    db.prepare('UPDATE accounts SET display_name = ?, updated_at = ? WHERE id = ?').bind(displayName, now(), acc.uid),
    auditStmt(db, company.id, { uid: acc.uid, email, name: displayName }, 'join.request', `join_requests/${req.id}`, { via: byDomain ? 'email-domain' : 'approval' }),
  ]);
  if (byDomain) await sendVerify(ctx, req, company.name);
  else await notifyAdmins(ctx, company, req);
  return { status: req.status, email, companyName: company.name, id: req.id };
}

/** ส่งอีเมลยืนยันอีกครั้ง (คำขอที่รอยืนยันอีเมลของตัวเอง) */
export async function resendJoinVerify(ctx) {
  const acc = requireAuth(ctx);
  const req = await ctx.db.prepare("SELECT j.*, c.name AS company_name FROM join_requests j JOIN companies c ON c.id = j.company_id WHERE j.account_id = ? AND j.status = 'verifying'").bind(acc.uid).first();
  if (!req) fail('not-found', 'ไม่มีคำขอที่รอยืนยันอีเมล');
  if (now() - (req.verify_sent_at || 0) < RESEND_GAP_MS) fail('resource-exhausted', 'เพิ่งส่งอีเมลยืนยันไป กรุณารอ 1 นาทีก่อนขอส่งใหม่');
  await sendVerify(ctx, req, req.company_name);
  return { ok: true, email: req.email };
}

/** กดลิงก์ยืนยันจากอีเมล: data { token } */
export async function verifyJoin(ctx, data) {
  const acc = requireAuth(ctx);
  const token = str(data.token, 'ลิงก์ยืนยัน', { min: 20, max: 200, required: true });
  const db = ctx.db;
  const req = await db.prepare("SELECT * FROM join_requests WHERE verify_hash = ? AND status = 'verifying'").bind(await sha256(token)).first();
  if (!req) fail('not-found', 'ลิงก์ยืนยันนี้ใช้ไม่ได้หรือถูกใช้ไปแล้ว');
  if (req.account_id !== acc.uid) fail('permission-denied', `ลิงก์นี้สำหรับบัญชี ${req.email} กรุณาเข้าสู่ระบบด้วยบัญชีนั้น`);
  if ((req.verify_expires || 0) < now()) fail('deadline-exceeded', 'ลิงก์ยืนยันหมดอายุแล้ว กรุณากดส่งอีเมลยืนยันอีกครั้ง');
  if (ctx.member) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const company = await db.prepare('SELECT id, name, plan, join_enabled, join_domains FROM companies WHERE id = ?').bind(req.company_id).first();
  // Admin อาจปิดลิงก์หรือเอาโดเมนออกหลังส่งอีเมล: ส่งต่อให้ Admin อนุมัติแทน
  if (!company.join_enabled || !domainsOf(company.join_domains).includes(domainOfEmail(req.email))) {
    await db.prepare("UPDATE join_requests SET status = 'pending', verify_hash = NULL WHERE id = ?").bind(req.id).run();
    await notifyAdmins(ctx, company, req);
    return { status: 'pending', companyName: company.name };
  }
  await assertSeat(db, company);
  await db.batch(joinStmts(db, req, 'user', 'email-domain', { uid: acc.uid, email: req.email, name: req.display_name }));
  return { status: 'approved', companyName: company.name };
}

/** สถานะคำขอของตัวเอง (หน้ารออนุมัติใช้ตรวจเป็นระยะ) */
export async function myJoinRequest(ctx) {
  const acc = requireAuth(ctx);
  if (ctx.member) return { status: 'member' };
  const r = await ctx.db.prepare(`SELECT j.id, j.status, j.email, c.name AS company_name FROM join_requests j JOIN companies c ON c.id = j.company_id
    WHERE j.account_id = ? ORDER BY j.created_at DESC LIMIT 1`).bind(acc.uid).first();
  if (!r) return { status: 'none' };
  return { id: r.id, status: r.status, email: r.email, companyName: r.company_name };
}

export async function cancelJoinRequest(ctx) {
  const acc = requireAuth(ctx);
  await ctx.db.prepare("UPDATE join_requests SET status = 'cancelled', decided_at = ?, verify_hash = NULL WHERE account_id = ? AND status IN ('verifying', 'pending')")
    .bind(now(), acc.uid).run();
  return { ok: true };
}
