// หน้าจอสถานะหน้าห้อง (แท็บเล็ตติดผนัง)
// ผู้ดูแลสร้าง "ลิงก์หน้าจอ" ต่อห้อง → แท็บเล็ตเปิดลิงก์นั้นได้โดยไม่ต้องล็อกอิน (อ่านอย่างเดียว เห็นเฉพาะห้องนั้นวันนี้)
// เก็บเฉพาะ SHA-256 ของโทเคน — สร้างใหม่ = ลิงก์เก่าใช้ไม่ได้ทันที
import { fail, id as idField } from '../http.js';
import { now, getSettings, auditStmt, requireAdmin } from '../db.js';
import { randomToken, sha256 } from '../auth.js';
import { bkkParts, bkkDate } from '../time.js';

const appBase = (ctx) => (ctx.env.APP_URL || ctx.origin).replace(/\/$/, '');

async function loadRoom(ctx, actor, roomId) {
  const room = await ctx.db.prepare('SELECT id, name FROM rooms WHERE id = ? AND company_id = ?').bind(roomId, actor.companyId).first();
  if (!room) fail('not-found', 'ไม่พบห้องนี้');
  return room;
}

/** สร้าง (หรือสร้างใหม่แทนของเดิม) ลิงก์หน้าจอสถานะของห้อง */
export async function createRoomDisplay(ctx, data) {
  const actor = requireAdmin(ctx);
  const room = await loadRoom(ctx, actor, idField(data.roomId, 'ห้อง'));
  const token = randomToken(24);
  const t = now();
  await ctx.db.batch([
    ctx.db.prepare('UPDATE rooms SET display_token_hash = ?, display_created_at = ?, updated_at = ? WHERE id = ?').bind(await sha256(token), t, t, room.id),
    auditStmt(ctx.db, actor.companyId, actor, 'room.displayLink', `rooms/${room.id}`, { name: room.name }),
  ]);
  return { url: `${appBase(ctx)}/display#${token}`, createdAt: t };
}

/** ยกเลิกลิงก์หน้าจอ (แท็บเล็ตเดิมจะขึ้นว่าลิงก์ใช้ไม่ได้) */
export async function revokeRoomDisplay(ctx, data) {
  const actor = requireAdmin(ctx);
  const room = await loadRoom(ctx, actor, idField(data.roomId, 'ห้อง'));
  await ctx.db.batch([
    ctx.db.prepare('UPDATE rooms SET display_token_hash = NULL, display_created_at = NULL, updated_at = ? WHERE id = ?').bind(now(), room.id),
    auditStmt(ctx.db, actor.companyId, actor, 'room.displayRevoke', `rooms/${room.id}`, { name: room.name }),
  ]);
  return { ok: true };
}

/**
 * ข้อมูลสำหรับหน้าจอ (ไม่ต้องล็อกอิน — ใช้โทเคน)
 * ไม่ส่งอีเมล/รายชื่อผู้เข้าร่วม/หมายเหตุ/ลิงก์ประชุม — เฉพาะที่ควรเห็นหน้าห้อง
 */
export async function displayStatus(env, body, origin) {
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) fail('not-found', 'ลิงก์หน้าจอไม่ถูกต้อง');
  const db = env.DB;
  const room = await db.prepare(`SELECT r.id, r.name, r.location, r.color, r.capacity, r.active, r.company_id, c.name AS company_name, c.status AS company_status
    FROM rooms r JOIN companies c ON c.id = r.company_id WHERE r.display_token_hash = ?`).bind(await sha256(token)).first();
  if (!room || room.company_status !== 'active') fail('not-found', 'ลิงก์หน้าจอนี้ถูกยกเลิกแล้ว — ขอลิงก์ใหม่จากผู้ดูแลระบบ');
  const settings = await getSettings(db, room.company_id);
  const t = now();
  const p = bkkParts(new Date(t));
  const dayStart = bkkDate(p.y, p.m, p.d).getTime();
  const { results } = await db.prepare(`SELECT id, title, start, "end", user_name, status, checked_in, check_in_deadline FROM bookings
    WHERE room_id = ? AND company_id = ? AND status IN ('approved','pending') AND start < ? AND "end" > ? ORDER BY start LIMIT 40`)
    .bind(room.id, room.company_id, dayStart + 86_400_000, dayStart).all();
  const base = (env.APP_URL || origin).replace(/\/$/, '');
  return {
    now: t,
    company: { name: room.company_name },
    room: { id: room.id, name: room.name, location: room.location, color: room.color, capacity: room.capacity, active: !!room.active },
    hours: { start: settings.businessStart, end: settings.businessEnd, workingDays: settings.workingDays },
    checkInRequired: !!settings.checkInRequired,
    bookings: results.map((b) => ({
      id: b.id, title: b.title, start: b.start, end: b.end, userName: b.user_name, status: b.status,
      checkedIn: !!b.checked_in, checkInDeadline: b.check_in_deadline,
    })),
    links: { checkIn: `${base}/checkin?room=${room.id}`, book: `${base}/app#/calendar?room=${room.id}&quick=1` },
  };
}
