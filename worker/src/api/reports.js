// รายงาน (aggregation ด้วย SQL) และ Audit log
import { fail, str } from '../http.js';
import { requireAdmin, toBooking, toAudit, now } from '../db.js';

const USED = "('approved','completed')";
const LOST = "('cancelled','released','rejected','expired')";
const MAX_ROWS = 5000;

export async function getReport(ctx, data) {
  const m = requireAdmin(ctx);
  const from = Number(data.from);
  const to = Number(data.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) fail('invalid-argument', 'ช่วงวันที่ไม่ถูกต้อง');
  if (to - from > 400 * 86_400_000) fail('invalid-argument', 'เลือกช่วงได้ไม่เกิน 400 วัน');
  const db = ctx.db;
  const range = [m.companyId, from, to];
  const [totals, lost, pending, perRoom, topBookers, rows] = await db.batch([
    db.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(duration_minutes), 0) AS minutes FROM bookings
      WHERE company_id = ? AND start >= ? AND start < ? AND status IN ${USED}`).bind(...range),
    db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE company_id = ? AND start >= ? AND start < ? AND status IN ${LOST}`).bind(...range),
    db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE company_id = ? AND start >= ? AND start < ? AND status = 'pending'`).bind(...range),
    db.prepare(`SELECT room_id, COUNT(*) AS n, COALESCE(SUM(duration_minutes), 0) AS minutes FROM bookings
      WHERE company_id = ? AND start >= ? AND start < ? AND status IN ${USED} GROUP BY room_id`).bind(...range),
    db.prepare(`SELECT user_id, MAX(user_name) AS name, MAX(user_email) AS email, COUNT(*) AS bookings, COALESCE(SUM(duration_minutes), 0) AS minutes
      FROM bookings WHERE company_id = ? AND start >= ? AND start < ? AND status IN ${USED}
      GROUP BY user_id ORDER BY bookings DESC, minutes DESC LIMIT 10`).bind(...range),
    db.prepare(`SELECT * FROM bookings WHERE company_id = ? AND start >= ? AND start < ? ORDER BY start LIMIT ${MAX_ROWS}`).bind(...range),
  ]);
  return {
    totals: { used: totals.results[0].n, minutes: totals.results[0].minutes, lost: lost.results[0].n, pending: pending.results[0].n },
    perRoom: perRoom.results.map((r) => ({ roomId: r.room_id, bookings: r.n, minutes: r.minutes })),
    topBookers: topBookers.results.map((u) => ({ uid: u.user_id, name: u.name, email: u.email, bookings: u.bookings, minutes: u.minutes })),
    bookings: rows.results.map(toBooking),
    truncated: rows.results.length >= MAX_ROWS,
  };
}

export async function listAudit(ctx, data) {
  const m = requireAdmin(ctx);
  const before = Number(data.before) || now() + 1;
  const prefixes = { booking: ['booking.'], room: ['room.', 'equipment.'], member: ['member.', 'invite.'], settings: ['settings.', 'company.'] }[str(data.group, 'ประเภท', { max: 20 })];
  const where = prefixes ? `AND (${prefixes.map(() => 'action LIKE ?').join(' OR ')})` : '';
  const { results } = await ctx.db.prepare(`SELECT * FROM audit_logs WHERE company_id = ? AND at < ? ${where} ORDER BY at DESC LIMIT 300`)
    .bind(m.companyId, before, ...(prefixes || []).map((p) => `${p}%`)).all();
  return { logs: results.map(toAudit) };
}
