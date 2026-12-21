// แจ้งเตือนทางอีเมลผ่าน Resend REST API (secret: RESEND_API_KEY, var: EMAIL_FROM)
// เตรียมโครงสำหรับ LINE Messaging API ไว้ใน sendLine() (ไม่ใช้ LINE Notify เพราะปิดบริการแล้ว)
import { render } from './templates.js';
import { getSettings } from './db.js';
import { buildIcs } from '../../public/js/ics.js';
import { ICON_URL, ICONS8_FOOTER } from './templates.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const emailEnabled = (env) => Boolean(env.RESEND_API_KEY && env.EMAIL_FROM);

const RESEND = 'https://api.resend.com';
const MAX_ATTACHMENT_RECIPIENTS = 20; // ไฟล์แนบต้องส่งทีละฉบับ (batch ของ Resend ไม่รองรับไฟล์แนบ) — จำกัดเพื่อไม่ให้เกินโควตา subrequest

/** แปลงข้อความ UTF-8 เป็น base64 (สำหรับไฟล์แนบ) */
export function toBase64(textOrBytes) {
  const bytes = typeof textOrBytes === 'string' ? new TextEncoder().encode(textOrBytes) : textOrBytes;
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

/**
 * ส่งอีเมล (ส่งแยกทีละผู้รับ เพื่อไม่เปิดเผยอีเมลผู้รับคนอื่น) — คืนจำนวนที่ส่ง
 * attachments: [{ filename, content (base64), contentType }]
 */
export async function sendEmail(env, { to, subject, html, text, idempotencyKey, attachments }) {
  const recipients = [...new Set((to || []).filter(Boolean).map((e) => e.toLowerCase()))];
  if (!recipients.length) return 0;
  if (!emailEnabled(env)) {
    console.log('ยังไม่ได้ตั้งค่า RESEND_API_KEY/EMAIL_FROM — ข้ามการส่งอีเมล', subject);
    return 0;
  }
  const headers = (key) => ({
    Authorization: `Bearer ${env.RESEND_API_KEY}`,
    'Content-Type': 'application/json',
    ...(key ? { 'Idempotency-Key': key.slice(0, 256) } : {}),
  });
  let sent = 0;

  if (attachments?.length) {
    const files = attachments.map((a) => ({ filename: a.filename, content: a.content, content_type: a.contentType }));
    for (const [i, email] of recipients.slice(0, MAX_ATTACHMENT_RECIPIENTS).entries()) {
      const res = await fetch(`${RESEND}/emails`, {
        method: 'POST',
        headers: headers(idempotencyKey && `${idempotencyKey}-a${i}`),
        body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], subject, html, text, attachments: files }),
      });
      if (res.ok) sent++;
      else console.error('Resend error', res.status, await res.text());
    }
    return sent;
  }

  for (let i = 0; i < recipients.length; i += 100) {
    const batch = recipients.slice(i, i + 100).map((email) => ({ from: env.EMAIL_FROM, to: [email], subject, html, text }));
    const res = await fetch(`${RESEND}/emails/batch`, {
      method: 'POST',
      headers: headers(idempotencyKey && `${idempotencyKey}-${i}`),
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

/** ส่งอีเมลหลายฉบับที่เนื้อหาต่างกัน (เช่น คำเชิญคนละโค้ด) ครั้งละไม่เกิน 100 ฉบับต่อคำขอ */
export async function sendEmailBatch(env, messages) {
  if (!messages.length || !emailEnabled(env)) return 0;
  let sent = 0;
  for (let i = 0; i < messages.length; i += 100) {
    const part = messages.slice(i, i + 100);
    const res = await fetch(`${RESEND}/emails/batch`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': `${part[0].idempotencyKey || 'batch'}-${part.length}-${i}`.slice(0, 256),
      },
      body: JSON.stringify(part.map((m) => ({ from: env.EMAIL_FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text }))),
    });
    if (res.ok) sent += part.length;
    else console.error('Resend error', res.status, await res.text());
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

/** กรอบอีเมลแบบเรียบง่าย (ใช้กับอีเมลระบบที่ไม่ใช่การจอง) */
function simpleEmail(title, paragraphs, button, iconName = 'calendar') {
  const html = `<!doctype html><html lang="th"><body style="font-family:Prompt,'Segoe UI',Tahoma,sans-serif;background:#f1f5f9;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
    <img src="${ICON_URL(iconName)}" width="56" height="56" alt="" style="display:block;margin-bottom:8px">
    <h2 style="margin:0 0 12px;color:#1e3a8a">${esc(title)}</h2>
    ${paragraphs.map((p) => `<p style="white-space:pre-line">${esc(p)}</p>`).join('')}
    ${button ? `<p><a href="${esc(button.link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">${esc(button.label)}</a></p>` : ''}
    <p style="color:#94a3b8;font-size:12px">อีเมลนี้ส่งอัตโนมัติจากระบบจองห้องประชุม · ${ICONS8_FOOTER}</p>
  </div></body></html>`;
  const text = [title, '', ...paragraphs, button ? `\n${button.label}: ${button.link}` : ''].join('\n');
  return { html, text };
}

export function inviteEmail({ companyName, inviterName, roleText, link, code, expiresText }) {
  const subject = `คำเชิญเข้าร่วม ${companyName} — ระบบจองห้องประชุม`;
  return {
    subject,
    ...simpleEmail(`คุณได้รับเชิญเข้าร่วม ${companyName}`, [
      `${inviterName || 'ผู้ดูแลระบบ'} เชิญคุณเข้าใช้ระบบจองห้องประชุมของ ${companyName} ในบทบาท ${roleText}`,
      expiresText ? `โค้ดเชิญ: ${code}\nใช้ได้ถึง ${expiresText}` : `โค้ดเชิญ: ${code}\nใช้ได้ครั้งเดียวสำหรับอีเมลนี้`,
      'กดปุ่มด้านล่างเพื่อสมัครบัญชีและเข้าร่วมบริษัท',
    ], { label: 'เข้าร่วมบริษัท', link }, 'new-post'),
  };
}

export function joinVerifyEmail({ companyName, name, link, hours }) {
  return {
    subject: `ยืนยันอีเมลเพื่อเข้าร่วม ${companyName} — ระบบจองห้องประชุม`,
    ...simpleEmail('ยืนยันอีเมลของคุณ', [
      `สวัสดี ${name}`,
      `กดปุ่มด้านล่างเพื่อยืนยันอีเมลและเข้าร่วมระบบจองห้องประชุมของ ${companyName} ทันที`,
      `ลิงก์ใช้ได้ ${hours} ชั่วโมงและใช้ได้ครั้งเดียว ถ้าคุณไม่ได้สมัคร ไม่ต้องทำอะไร`,
    ], { label: 'ยืนยันและเข้าร่วม', link }, 'checked--v1'),
  };
}

export function joinRequestAdminEmail({ companyName, name, email, link }) {
  return {
    subject: `มีคำขอเข้าร่วม ${companyName} จาก ${name}`,
    ...simpleEmail('มีคำขอเข้าร่วมบริษัท', [
      `${name} (${email}) ขอเข้าใช้ระบบจองห้องประชุมของ ${companyName} ผ่านลิงก์เข้าร่วม`,
      'ตรวจว่าเป็นพนักงานจริง แล้วกดอนุมัติหรือปฏิเสธที่หน้า "ผู้ใช้งาน"',
    ], { label: 'ดูคำขอ', link }, 'add-user-male'),
  };
}

export function joinDecisionEmail({ companyName, name, approved, link }) {
  return approved
    ? { subject: `เข้าร่วม ${companyName} เรียบร้อย — ระบบจองห้องประชุม`, ...simpleEmail('คำขอได้รับการอนุมัติแล้ว', [`สวัสดี ${name}`, `ตอนนี้คุณเข้าใช้ระบบจองห้องประชุมของ ${companyName} ได้แล้ว`], { label: 'เข้าใช้งาน', link }, 'checked--v1') }
    : { subject: `คำขอเข้าร่วม ${companyName} ไม่ได้รับการอนุมัติ`, ...simpleEmail('คำขอไม่ได้รับการอนุมัติ', [`สวัสดี ${name}`, `ผู้ดูแลระบบของ ${companyName} ไม่ได้อนุมัติคำขอเข้าร่วม หากคิดว่าเป็นความผิดพลาด กรุณาติดต่อผู้ดูแลระบบของบริษัท`], null, 'cancel') };
}

export function backupEmail({ companyName, dateText, counts }) {
  return {
    subject: `สำรองข้อมูลรายสัปดาห์ — ${companyName} (${dateText})`,
    ...simpleEmail('สำรองข้อมูลรายสัปดาห์', [
      `ไฟล์แนบคือข้อมูลทั้งหมดของ ${companyName} ณ ${dateText}`,
      `ห้อง ${counts.rooms} · ผู้ใช้ ${counts.members} · การจอง ${counts.bookings} รายการ`,
      'เก็บไฟล์นี้ไว้ในที่ปลอดภัย เพราะมีชื่อและอีเมลของพนักงาน ใช้กู้ข้อมูลกรณีฉุกเฉินหรือย้ายระบบได้',
    ], null, 'download'),
  };
}

export function alertEmail({ appUrl, count, samples }) {
  return {
    subject: `⚠️ ระบบจองห้องประชุมพบข้อผิดพลาด ${count} ครั้ง`,
    ...simpleEmail('ระบบพบข้อผิดพลาด', [
      `ในชั่วโมงที่ผ่านมามีข้อผิดพลาดฝั่ง server ${count} ครั้ง`,
      `ตัวอย่าง:\n${samples.join('\n')}`,
      'ดูรายละเอียดเพิ่มที่ Cloudflare → Workers & Pages → meeting-space → Observability',
    ], appUrl ? { label: 'ตรวจสถานะระบบ', link: `${appUrl}/health` } : null, 'error'),
  };
}

export function passwordResetEmail({ name, link, minutes }) {
  const subject = 'ตั้งรหัสผ่านใหม่ — ระบบจองห้องประชุม';
  const text = `สวัสดี ${name}\n\nกดลิงก์นี้เพื่อตั้งรหัสผ่านใหม่ (ใช้ได้ ${minutes} นาที ครั้งเดียว):\n${link}\n\nถ้าคุณไม่ได้ขอรีเซ็ตรหัสผ่าน ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้`;
  const html = `<!doctype html><html lang="th"><body style="font-family:Prompt,'Segoe UI',Tahoma,sans-serif;background:#f1f5f9;padding:24px">
  <div style="max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:24px">
    <img src="${ICON_URL('key')}" width="56" height="56" alt="" style="display:block;margin-bottom:8px">
    <h2 style="margin:0 0 12px;color:#1e3a8a">ตั้งรหัสผ่านใหม่</h2>
    <p>สวัสดี ${esc(name)}</p><p>กดปุ่มด้านล่างเพื่อตั้งรหัสผ่านใหม่ ลิงก์ใช้ได้ ${minutes} นาทีและใช้ได้ครั้งเดียว</p>
    <p><a href="${esc(link)}" style="display:inline-block;background:#2563eb;color:#fff;padding:10px 20px;border-radius:999px;text-decoration:none">ตั้งรหัสผ่านใหม่</a></p>
    <p style="color:#64748b;font-size:13px">ถ้าคุณไม่ได้ขอรีเซ็ตรหัสผ่าน ไม่ต้องทำอะไร รหัสผ่านเดิมยังใช้ได้</p>
    <p style="color:#94a3b8;font-size:12px">${ICONS8_FOOTER}</p>
  </div></body></html>`;
  return { subject, text, html };
}

const ICS_TYPES = { created: false, approved: false, updated: false, cancelled: true };

/** ไฟล์ .ics แนบไปกับอีเมลยืนยัน/แก้ไข/ยกเลิก เพื่อเพิ่มลงปฏิทิน Outlook / Google ได้ทันที */
function calendarAttachment(type, bookings, meta) {
  if (!(type in ICS_TYPES)) return undefined;
  const cancelled = ICS_TYPES[type];
  const list = cancelled ? bookings : bookings.filter((b) => b.status === 'approved');
  if (!list.length) return undefined;
  const ics = buildIcs(list, { companyName: meta.companyName, appUrl: meta.appUrl, cancelled });
  return [{ filename: cancelled ? 'cancel.ics' : 'meeting.ics', content: toBase64(ics), contentType: `text/calendar; charset=utf-8; method=${cancelled ? 'CANCEL' : 'PUBLISH'}` }];
}

async function dispatch(env, type, bookings, recipients, meta) {
  const msg = render(type, bookings, meta);
  return sendEmail(env, {
    to: recipients.map((r) => r.email),
    subject: msg.subject, html: msg.html, text: msg.text,
    idempotencyKey: `${type}-${bookings[0].id}-${meta.version || ''}`,
    attachments: calendarAttachment(type, bookings, meta),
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
      const { results } = await db.prepare("SELECT email, account_id FROM members WHERE company_id = ? AND active = 1 AND role IN ('admin','approver','company')")
        .bind(companyId).all();
      const admins = results.filter((a) => a.account_id !== b.userId).map((a) => ({ email: a.email }));
      if (admins.length) n += await dispatch(env, 'pendingAdmin', bookings, admins, meta);
    }
    return n;
  }
  if (type === 'reminder' || type === 'cancelled') return dispatch(env, type, bookings, [booker, ...attendees], meta);
  return dispatch(env, type, bookings, [booker], meta);
}
