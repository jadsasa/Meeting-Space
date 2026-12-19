// งานตั้งเวลา (Cron Trigger ทุก 5 นาที เขตเวลาไม่มีผล — ใช้เวลา UTC ms)
// 1) แจ้งเตือนก่อนเริ่มประชุม  2) ปล่อยห้องเมื่อไม่ Check-in  3) ยกเลิกการจองที่หมดเวลาอนุมัติ
// 4) ปิดงานที่สิ้นสุดแล้ว  5) ล้าง session/รหัสรีเซ็ต/ประวัติการลองล็อกอิน/บันทึกข้อผิดพลาดที่หมดอายุ
// 6) แจ้งเตือนข้อผิดพลาดของระบบ (ALERT_EMAIL)  7) สำรองข้อมูลรายสัปดาห์ส่งอีเมลให้เจ้าของบริษัท
// ทำซ้ำได้อย่างปลอดภัย: ทุกการเปลี่ยนสถานะมีเงื่อนไขสถานะเดิมใน WHERE
import { MAX_EMAILS_PER_RUN, LOGIN_WINDOW_MINUTES } from './config.js';
import { toBooking, newId } from './db.js';
import { notifyBookingEvent } from './notify.js';
import { sendErrorAlert, runWeeklyBackup, recordError } from './ops.js';

const SYSTEM = { uid: 'system', name: 'ระบบอัตโนมัติ', email: '' };

function auditSystem(db, b, action) {
  return db.prepare(`INSERT INTO audit_logs (id, company_id, action, target, detail, actor_id, actor_email, actor_name, at)
    VALUES (?, ?, ?, ?, ?, 'system', '', ?, ?)`).bind(newId(), b.company_id, action, `bookings/${b.id}`,
    JSON.stringify({ title: b.title, roomName: b.room_name, ownerUid: b.user_id }), SYSTEM.name, Date.now());
}

/** ปิดการจอง + ลบช่องเวลา ใน batch เดียว; คืนแถวที่ปิดสำเร็จ */
async function closeBookings(db, rows, fromStatus, toStatus, extraWhere = '') {
  const closed = [];
  for (const b of rows) {
    const res = await db.batch([
      db.prepare(`UPDATE bookings SET status = ?, updated_at = ? WHERE id = ? AND status = ? ${extraWhere}`).bind(toStatus, Date.now(), b.id, fromStatus),
      db.prepare(`DELETE FROM booking_slots WHERE booking_id = ? AND EXISTS (SELECT 1 FROM bookings WHERE id = ? AND status = ?)`).bind(b.id, b.id, toStatus),
      ...(toStatus === 'completed' ? [] : [auditSystem(db, b, `booking.${toStatus}`)]),
    ]);
    if (res[0].meta.changes) closed.push(b);
  }
  return closed;
}

export async function runHousekeeping(env) {
  const db = env.DB;
  const t = Date.now();
  let emailBudget = MAX_EMAILS_PER_RUN;
  const notify = async (type, b) => {
    if (emailBudget <= 0) return;
    emailBudget--;
    try { await notifyBookingEvent(env, type, b.company_id, [toBooking(b)], SYSTEM, { version: type }); } catch (err) { console.error('notify', type, String(err)); }
  };

  // 1) เตือนก่อนเริ่ม (จองสถานะ reminder_sent ก่อนส่ง เพื่อไม่ส่งซ้ำ)
  const reminders = (await db.prepare(`SELECT * FROM bookings WHERE status = 'approved' AND reminder_sent = 0 AND remind_at <= ?
    ORDER BY remind_at LIMIT ?`).bind(t, MAX_EMAILS_PER_RUN).all()).results;
  let reminded = 0;
  for (const b of reminders) {
    const res = await db.prepare('UPDATE bookings SET reminder_sent = 1 WHERE id = ? AND reminder_sent = 0').bind(b.id).run();
    if (!res.meta.changes || b.start <= t) continue; // เริ่มไปแล้ว ไม่ต้องเตือน
    await notify('reminder', b);
    reminded++;
  }

  // 2) ไม่ Check-in ภายในเวลา → ปล่อยห้อง
  const noShows = (await db.prepare(`SELECT * FROM bookings WHERE status = 'approved' AND checked_in = 0
    AND check_in_deadline IS NOT NULL AND check_in_deadline <= ? ORDER BY check_in_deadline LIMIT 200`).bind(t).all()).results;
  const released = await closeBookings(db, noShows, 'approved', 'released', 'AND checked_in = 0');
  for (const b of released) await notify('released', b);

  // 3) รออนุมัติจนเลยเวลาเริ่ม → หมดเวลา
  const stale = (await db.prepare(`SELECT * FROM bookings WHERE status = 'pending' AND start <= ? ORDER BY start LIMIT 200`).bind(t).all()).results;
  const expired = await closeBookings(db, stale, 'pending', 'expired');
  for (const b of expired) await notify('expired', b);

  // 4) จบการประชุม → completed (ลบช่องเวลาที่ผ่านไปแล้ว)
  const finished = (await db.prepare(`SELECT * FROM bookings WHERE status = 'approved' AND "end" <= ? ORDER BY "end" LIMIT 200`).bind(t).all()).results;
  const completed = await closeBookings(db, finished, 'approved', 'completed');

  // 5) ล้างข้อมูลหมดอายุ
  await db.batch([
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(t),
    db.prepare('DELETE FROM password_resets WHERE expires_at < ?').bind(t - 86_400_000),
    db.prepare('DELETE FROM login_attempts WHERE at < ?').bind(t - LOGIN_WINDOW_MINUTES * 60_000 * 4),
    db.prepare('DELETE FROM error_events WHERE at < ?').bind(t - 30 * 86_400_000),
  ]);

  // 6–7) งานเสริม — ถ้าล้มเหลวไม่กระทบงานหลักข้างบน
  let alerted = 0;
  let backup = null;
  try { alerted = await sendErrorAlert(env, t); } catch (err) { console.error('alert', String(err)); }
  try { backup = await runWeeklyBackup(env, t); } catch (err) { console.error('backup', String(err)); await recordError(env, 'cron:backup', err); }

  const result = { reminders: reminded, released: released.length, expired: expired.length, completed: completed.length, alerted, backup };
  console.log('housekeeping', JSON.stringify(result));
  return result;
}
