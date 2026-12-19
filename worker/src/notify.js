// แจ้งเตือนทางอีเมลผ่าน Resend REST API (secret: RESEND_API_KEY, var: EMAIL_FROM)
// เตรียมโครงสำหรับ LINE Messaging API ไว้ใน sendLine() (ไม่ใช้ LINE Notify เพราะปิดบริการแล้ว)
import { render } from './templates.js';
import { getSettings } from './db.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const emailEnabled = (env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

/** ส่งอีเมล (ส่งแยกทีละผู้รับ เพื่อไม่เปิดเผยอีเมลผู้รับคนอื่น) — คืนจำนวนที่ส่ง */
export async function sendEmail(env, { to, subject, html, text, idempotencyKey }) {
  const recipients = [...new Set((to || []).filter(Boolean).map((e) => e.toLowerCase()))];
  if (!recipients.length) return 0;
  if (!emailEnabled(env)) {
    console.log('ยังไม่ได้ตั้งค่า RESEND_API_KEY/EMAIL_FROM — ข้ามการส่งอีเมล', subject);
    return 0;
  }
  let sent = 0;
  for (let i = 0; i < recipients.length; i += 100) {
    const batch = recipients.slice(i, i + 100).map((email) => ({ from: env.EMAIL_FROM, to: [email], subject, html, text }));
    const res = await fetch('https://api.resend.com/emails/batch', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        ...(idempotencyKey ? { 'Idempotency-Key': `${idempotencyKey}-${i}`.slice(0, 256) } : {}),
      },
      body: JSON.stringify(batch),
    });
    if (!res.ok) {
      console.error('Resend error', res.status, await res.text());
      continue;
    }
    sent += batch.length;
  }
  return sent;
}

/**
 * LINE Messaging API (ปิดอยู่) — วิธีเปิด:
 * 1) สร้าง Messaging API channel ที่ LINE Developers แล้วออก Channel access token
 * 2) ตั้ง secret: wrangler secret put LINE_CHANNEL_ACCESS_TOKEN
 * 3) เพิ่มคอลัมน์ line_user_id ใน members แล้วเรียก sendLine() คู่กับ sendEmail() ใน dispatch()
 */
export async function sendLine(env, lineUserIds, text) {
  if (!env.LINE_CHANNEL_ACCESS_TOKEN) return 0;
  let sent = 0;
  for (const to of [...new Set(lineUserIds.filter(Boolean))]) {
    const res = await fetch('https://api.line.me/v2/bot/message/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${env.LINE_CHANNEL_ACCESS_TOKEN}` },
      body: JSON.stringify({ to, messages: [{ type: 'text', text: text.slice(0, 5000) }] }),
    });
    if (res.ok) sent++;
  }
  return sent;
}

export function passwordResetEmail({ name, link, minutes }) {
  const subject = 'ตั้งรหัสผ่านใหม่ — ระบบจองห้องประชุม';
  const text = `สวัสดี ${name}\n\nกดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ ${minutes} นาที ครั้งเดียว):\n${link}\n\nถ้าคุณไม่ได้ขอรีเซ็ตรหัสผ่าน ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้`;
  const html = `<!doctype html><html lang="th"><body style="font-family:Prompt,'Segoe UI',Tahoma,sans-serif;background:#f1f5f9;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
    <h2 style="margin:0 0 12px;color:#1e3a8a">ตั้งรหัสผ่านใหม่</h2>
    <p>สวัสดี ${esc(name)}</p><p>กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านใหม่ ลิงก์ใช้ได้ ${minutes} นาทีและใช้ได้ครั้งเดียว</p>
    <p><a href="${esc(link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">ตั้งรหัสผ่านใหม่</a></p>
    <p style="color:#64748b;font-size:13px">ถ้าคุณไม่ได้ขอรีเซ็ตรหัสผ่าน ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้</p>
  </div></body></html>`;
  return { subject, text, html };
}

async function dispatch(env, type, bookings, recipients, meta) {
  const msg = render(type, bookings, meta);
  return sendEmail(env, {
    to: recipients.map((r) => r.email),
    subject: msg.subject, html: msg.html, text: msg.text,
    idempotencyKey: `${type}-${bookings[0].id}-${meta.version || ''}`,
  });
}

/**
 * แจ้งเหตุการณ์ของการจอง
 * @param {'created'|'pending'|'approved'|'rejected'|'updated'|'cancelled'|'reminder'|'released'|'expired'} type
 * @param {object[]} bookings รายการในชุดเดียวกัน (อ็อบเจกต์จาก toBooking)
 */
export async function notifyBookingEvent(env, type, companyId, bookings, actor = {}, extra = {}) {
  if (!bookings?.length || !emailEnabled(env)) return 0;
  const db = env.DB;
  const [company, settings] = await Promise.all([
    db.prepare('SELECT name FROM companies WHERE id = ?').bind(companyId).first(),
    getSettings(db, companyId),
  ]);
  const meta = {
    appUrl: (env.APP_URL || '').replace(/\/$/, ''),
    companyName: company?.name || 'บริษัท',
    actorName: actor.name || actor.email || '',
    reminderMinutes: settings.reminderMinutes,
    version: extra.version || Date.now(),
    ...extra,
  };
  const b = bookings[0];
  const booker = { email: b.userEmail, uid: b.userId };
  const attendees = (b.attendees || []).map((a) => ({ email: a.email, uid: a.uid }));

  if (type === 'pending') {
    let n = await dispatch(env, 'pending', bookings, [booker], meta);
    if (settings.notifyAdminsOnPending) {
      const { results } = await db.prepare("SELECT email, account_id FROM members WHERE company_id = ? AND active = 1 AND role IN ('admin','company')")
        .bind(companyId).all();
      const admins = results.filter((a) => a.account_id !== b.userId).map((a) => ({ email: a.email }));
      if (admins.length) n += await dispatch(env, 'pendingAdmin', bookings, admins, meta);
    }
    return n;
  }
  if (type === 'reminder' || type === 'cancelled') return dispatch(env, type, bookings, [booker, ...attendees], meta);
  return dispatch(env, type, bookings, [booker], meta);
}
