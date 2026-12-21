// ตัวช่วย D1: id, เวลา, แปลงแถว → อ็อบเจกต์ camelCase, audit log
import { DEFAULT_SETTINGS, ADMIN_ROLES, APPROVER_ROLES } from './config.js';
import { fail } from './http.js';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
export function newId(length = 20) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}

/** โค้ดคำเชิญ: ตัวพิมพ์ใหญ่ ตัดตัวที่สับสนง่าย (0/O, 1/I/L) */
export function inviteCode(length = 10) {
  const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => chars[b % chars.length]).join('');
}

export const now = () => Date.now();
export const isAdminRole = (role) => ADMIN_ROLES.includes(role);
export const isApproverRole = (role) => APPROVER_ROLES.includes(role);

const parseJson = (v, fallback) => {
  if (v === null || v === undefined || v === '') return fallback;
  try { return JSON.parse(v); } catch { return fallback; }
};

export const toRoom = (r) => r && ({
  id: r.id, name: r.name, capacity: r.capacity, location: r.location, description: r.description,
  equipmentIds: parseJson(r.equipment_ids, []), requiresApproval: !!r.requires_approval, color: r.color,
  imageUrl: r.image_url, sortOrder: r.sort_order, active: !!r.active, createdAt: r.created_at, updatedAt: r.updated_at,
  hasDisplay: Boolean(r.display_token_hash), displayCreatedAt: r.display_created_at || null,
});

export const toEquipment = (r) => r && ({
  id: r.id, name: r.name, description: r.description, quantity: r.quantity, portable: !!r.portable,
  active: !!r.active, createdAt: r.created_at,
});

export const toMember = (r) => r && ({
  id: r.account_id, uid: r.account_id, email: r.email, displayName: r.display_name, role: r.role,
  active: !!r.active, createdAt: r.created_at, companyId: r.company_id,
});

export const toInvite = (r) => r && ({
  code: r.code, role: r.role, email: r.email, maxUses: r.max_uses, uses: r.uses, expiresAt: r.expires_at,
  revoked: !!r.revoked, createdAt: r.created_at, createdByEmail: r.created_by_email,
});

export const toBooking = (r) => r && ({
  id: r.id, roomId: r.room_id, roomName: r.room_name, roomColor: r.room_color,
  userId: r.user_id, userName: r.user_name, userEmail: r.user_email,
  title: r.title, attendees: parseJson(r.attendees, []), attendeeCount: r.attendee_count,
  equipmentIds: parseJson(r.equipment_ids, []), equipmentNames: parseJson(r.equipment_names, []), note: r.note, meetingUrl: r.meeting_url || '',
  start: r.start, end: r.end, durationMinutes: r.duration_minutes, dateKey: r.date_key, startHour: r.start_hour, weekday: r.weekday,
  status: r.status, requiresApproval: !!r.requires_approval,
  recurrenceId: r.recurrence_id, recurrenceRule: parseJson(r.recurrence_rule, null),
  occurrenceIndex: r.occurrence_index, occurrenceTotal: r.occurrence_total,
  remindAt: r.remind_at, reminderSent: !!r.reminder_sent, checkedIn: !!r.checked_in, checkedInAt: r.checked_in_at,
  checkInDeadline: r.check_in_deadline, approvedBy: r.approved_by, approvedAt: r.approved_at,
  rejectReason: r.reject_reason, cancelReason: r.cancel_reason, createdAt: r.created_at, updatedAt: r.updated_at,
});

export const toAudit = (r) => r && ({
  id: r.id, action: r.action, target: r.target, detail: parseJson(r.detail, {}),
  actorUid: r.actor_id, actorEmail: r.actor_email, actorName: r.actor_name, at: r.at,
});

export async function getCompany(db, companyId) {
  const c = await db.prepare('SELECT * FROM companies WHERE id = ?').bind(companyId).first();
  if (!c) return null;
  return {
    id: c.id, name: c.name, ownerId: c.owner_id, ownerEmail: c.owner_email, plan: c.plan, status: c.status,
    createdAt: c.created_at, settings: { ...DEFAULT_SETTINGS, ...parseJson(c.settings, {}) },
    themeDefault: parseJson(c.theme_default, null),
  };
}

export async function getSettings(db, companyId) {
  const row = await db.prepare('SELECT settings FROM companies WHERE id = ?').bind(companyId).first();
  return { ...DEFAULT_SETTINGS, ...parseJson(row?.settings, {}) };
}

/** คำสั่ง INSERT audit log (ใช้ใน batch ได้) */
export function auditStmt(db, companyId, actor, action, target, detail = {}) {
  return db.prepare(`INSERT INTO audit_logs (id, company_id, action, target, detail, actor_id, actor_email, actor_name, at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).bind(newId(), companyId, action, target, JSON.stringify(detail),
    actor.uid, actor.email || '', actor.name || '', now());
}

export const audit = (db, ...args) => auditStmt(db, ...args).run();

// ---------- สิทธิ์ ----------
export function requireAuth(ctx) {
  if (!ctx.account) fail('unauthenticated', 'กรุณาเข้าสู่ระบบก่อน');
  return ctx.account;
}

/** ต้องเป็นสมาชิกบริษัทที่ยังใช้งาน (ตรวจจากฐานข้อมูลทุก request) */
export function requireMember(ctx) {
  requireAuth(ctx);
  const m = ctx.member;
  if (!m) fail('permission-denied', 'บัญชีนี้ยังไม่ได้เป็นสมาชิกของบริษัทใด');
  if (!m.active) fail('permission-denied', 'บัญชีของคุณถูกระงับ กรุณาติดต่อผู้ดูแลระบบ');
  return { uid: m.uid, companyId: m.companyId, role: m.role, email: m.email, name: m.displayName };
}

export function requireAdmin(ctx) {
  const m = requireMember(ctx);
  if (!isAdminRole(m.role)) fail('permission-denied', 'เฉพาะผู้ดูแลระบบ (Admin) เท่านั้น');
  return m;
}

export function requireApprover(ctx) {
  const m = requireMember(ctx);
  if (!isApproverRole(m.role)) fail('permission-denied', 'เฉพาะผู้อนุมัติหรือผู้ดูแลระบบเท่านั้น');
  return m;
}

export function requireOwner(ctx) {
  const m = requireMember(ctx);
  if (m.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทเท่านั้น');
  return m;
}

/** แบ่ง array เป็นชุดเล็ก (D1 รับ bound parameter ได้สูงสุด 100 ตัวต่อคำสั่ง) */
export function chunk(arr, size) {
  const out = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export const placeholders = (n) => Array(n).fill('?').join(', ');
