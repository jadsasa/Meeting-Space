// งานดูแลระบบ: บันทึกข้อผิดพลาด, แจ้งเตือนผู้ดูแลทางอีเมล, สำรองข้อมูลรายสัปดาห์
import { sendEmail, emailEnabled, alertEmail, backupEmail, toBase64 } from './notify.js';
import { buildCompanyBackup } from './backup.js';
import { bkkParts } from './time.js';
import { TIME_ZONE } from './config.js';

const HOUR = 3_600_000;

export async function recordError(env, source, err) {
  const message = err?.message || String(err);
  try {
    await env.DB.prepare('INSERT INTO error_events (at, source, message) VALUES (?, ?, ?)')
      .bind(Date.now(), String(source).slice(0, 120), message.slice(0, 500)).run();
  } catch (e) {
    console.error('recordError failed', String(e));
  }
}

const getState = (db, key) => db.prepare('SELECT value, updated_at FROM system_state WHERE key = ?').bind(key).first();
export const setStateStmt = (db, key, value, at = Date.now()) => db.prepare(`INSERT INTO system_state (key, value, updated_at) VALUES (?, ?, ?)
  ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`).bind(key, String(value), at);

/**
 * แจ้งเตือนเมื่อมีข้อผิดพลาดฝั่ง server — ส่งไม่เกินชั่วโมงละ 1 ฉบับ ไปที่ var ALERT_EMAIL
 * @returns จำนวนข้อผิดพลาดที่แจ้ง (0 = ไม่ได้ส่ง)
 */
export async function sendErrorAlert(env, t = Date.now()) {
  const db = env.DB;
  if (!env.ALERT_EMAIL || !emailEnabled(env)) return 0;
  const last = await getState(db, 'alert:last');
  if (last && t - last.updated_at < HOUR) return 0;
  // ข้อผิดพลาดที่ยังไม่เคยแจ้ง (นับจาก id ล่าสุดที่แจ้งไปแล้ว) ย้อนไม่เกิน 24 ชั่วโมง
  const lastId = Number(last?.value) || 0;
  const { results } = await db.prepare('SELECT id, source, message FROM error_events WHERE id > ? AND at > ? ORDER BY id DESC LIMIT 200')
    .bind(lastId, t - 24 * HOUR).all();
  if (!results.length) return 0;
  const samples = [...new Set(results.map((r) => `• ${r.source}: ${r.message}`))].slice(0, 8);
  const msg = alertEmail({ appUrl: (env.APP_URL || '').replace(/\/$/, ''), count: results.length, samples });
  await setStateStmt(db, 'alert:last', results[0].id, t).run();
  await sendEmail(env, { to: String(env.ALERT_EMAIL).split(',').map((s) => s.trim()), ...msg });
  return results.length;
}

/**
 * สำรองข้อมูลรายสัปดาห์: ส่งไฟล์ JSON ให้เจ้าของบริษัททางอีเมล
 * ทำช่วงกลางคืนเวลาไทย (01:00–05:59) ครั้งละ 1 บริษัทต่อรอบ เพื่อไม่ให้เกินโควตา CPU ของแพ็กเกจฟรี
 * @returns รหัสบริษัทที่ส่ง หรือ null
 */
export async function runWeeklyBackup(env, t = Date.now()) {
  const db = env.DB;
  if (!emailEnabled(env)) return null;
  const hh = bkkParts(new Date(t)).hh;
  if (hh < 1 || hh > 5) return null;
  const due = await db.prepare(`SELECT c.id, c.name, c.owner_email FROM companies c
      LEFT JOIN system_state s ON s.key = 'backup:' || c.id
    WHERE c.status = 'active' AND (s.updated_at IS NULL OR s.updated_at < ?)
    ORDER BY COALESCE(s.updated_at, 0) LIMIT 1`).bind(t - 7 * 24 * HOUR + HOUR).first();
  if (!due) return null;
  // บันทึกก่อนส่ง: ถ้าส่งไม่สำเร็จจะลองใหม่สัปดาห์หน้า (ไม่วนส่งซ้ำทุก 5 นาที)
  await setStateStmt(db, `backup:${due.id}`, 'sending', t).run();
  const backup = await buildCompanyBackup(db, due.id);
  const dateText = new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone: TIME_ZONE, dateStyle: 'long' }).format(new Date(t));
  const p = bkkParts(new Date(t));
  const file = `backup-${p.y + 543}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}.json`;
  const msg = backupEmail({ companyName: due.name, dateText, counts: { rooms: backup.rooms.length, members: backup.members.length, bookings: backup.bookings.length } });
  const sent = await sendEmail(env, {
    to: [due.owner_email],
    ...msg,
    idempotencyKey: `backup-${due.id}-${p.y}${p.m}${p.d}`,
    attachments: [{ filename: file, content: toBase64(JSON.stringify(backup)), contentType: 'application/json' }],
  });
  await setStateStmt(db, `backup:${due.id}`, sent ? 'sent' : 'failed', t).run();
  return due.id;
}
