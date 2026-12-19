// ทดสอบฟีเจอร์ชุดที่ 2: Turnstile, ลบบัญชี (PDPA), QR Check-in, .ics, นำเข้าคำเชิญ, สำรองข้อมูล, แจ้งเตือนข้อผิดพลาด
import { test, before, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { buildIcs } from '../../public/js/ics.js';
import { sendErrorAlert, runWeeklyBackup, recordError } from '../src/ops.js';
import { bkkDate, bkkParts } from '../src/time.js';

let env;
const pending = [];
const execCtx = { waitUntil: (p) => pending.push(p) };
const realFetch = globalThis.fetch;
let outbound = [];

/** จำลองบริการภายนอก (Resend / Turnstile) */
function mockFetch({ turnstile = true } = {}) {
  outbound = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = String(url);
    outbound.push({ url: u, init, body: typeof init.body === 'string' ? JSON.parse(init.body) : init.body });
    if (u.includes('turnstile')) return new Response(JSON.stringify({ success: turnstile }), { status: 200 });
    if (u.includes('resend.com')) return new Response(JSON.stringify({ data: [] }), { status: 200 });
    return realFetch(url, init);
  };
}

function client(ip = '10.0.0.9') {
  let cookie = '';
  const req = async (method, path, body) => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip, 'X-Requested-With': 'fetch' };
    if (cookie) headers.Cookie = cookie;
    const res = await worker.fetch(new Request(`https://test.local${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, execCtx);
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  const call = async (name, data = {}) => {
    const r = await req('POST', `/api/call/${name}`, { data });
    if (r.body.error) { const e = new Error(r.body.error.message); e.code = r.body.error.status; e.http = r.status; throw e; }
    return r.body.result;
  };
  return { req, call, signup: (email, name, captcha) => req('POST', '/api/auth/signup', { email, password: 'password123', displayName: name, captcha }) };
}

/** เพิ่มการจองตรงลงฐานข้อมูล (ข้ามกฎธุรกิจ เพื่อจำลองการประชุมที่กำลังจะเริ่ม) */
async function insertBooking({ id, companyId, roomId, userId, userName, userEmail, start, end, status = 'approved', attendees = [] }) {
  const p = bkkParts(new Date(start));
  await env.DB.prepare(`INSERT INTO bookings (id, company_id, room_id, room_name, user_id, user_name, user_email, title, attendees, start, "end",
      duration_minutes, date_key, start_hour, weekday, status, remind_at, check_in_deadline, created_at, updated_at)
    VALUES (?, ?, ?, 'ห้อง A', ?, ?, ?, 'ประชุมทดสอบ', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(id, companyId, roomId, userId, userName, userEmail, JSON.stringify(attendees), start, end, (end - start) / 60000,
      `${p.y}-${p.m}-${p.d}`, p.hh, p.dow, status, start - 900_000, start + 900_000, Date.now(), Date.now()).run();
  await env.DB.prepare('INSERT INTO booking_slots (room_id, slot_start, company_id, booking_id) VALUES (?, ?, ?, ?)').bind(roomId, start, companyId, id).run();
}

before(() => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
});
beforeEach(() => {
  globalThis.fetch = realFetch;
  delete env.RESEND_API_KEY; delete env.EMAIL_FROM; delete env.TURNSTILE_SECRET_KEY; delete env.TURNSTILE_SITE_KEY; delete env.ALERT_EMAIL;
});

// ---------- .ics ----------
test('buildIcs: เวลา UTC, escape อักขระพิเศษ, พับบรรทัดไม่เกิน 75 ไบต์', () => {
  const start = Date.UTC(2026, 11, 21, 3, 0);
  const ics = buildIcs([{ id: 'b1', title: 'ประชุม, งบ; ปี 2570 '.repeat(4), roomName: 'ห้อง A', start, end: start + 3_600_000, userName: 'สมชาย', note: 'บรรทัด1\nบรรทัด2' }], { companyName: 'บริษัท' });
  assert.match(ics, /DTSTART:20261221T030000Z/);
  assert.match(ics, /DTEND:20261221T040000Z/);
  assert.match(ics, /UID:b1@meeting-space/);
  assert.match(ics, /ประชุม\\, งบ\\; ปี/);
  assert.ok(ics.includes('\\n'), 'ขึ้นบรรทัดใหม่ต้อง escape เป็น \\n');
  for (const line of ics.split('\r\n')) assert.ok(new TextEncoder().encode(line).length <= 75, `บรรทัดยาวเกิน: ${line}`);
  const cancel = buildIcs([{ id: 'b1', title: 'x', start, end: start + 1 }], { cancelled: true });
  assert.match(cancel, /METHOD:CANCEL/);
  assert.match(cancel, /STATUS:CANCELLED/);
});

// ---------- Turnstile + config ----------
test('Turnstile: ปิดอยู่ถ้าไม่มี secret, เปิดแล้วต้องมี token ที่ผ่าน', async () => {
  const c = client('10.1.0.1');
  let cfg = await c.req('GET', '/api/config');
  assert.equal(cfg.body.turnstileSiteKey, '', 'ไม่มี secret → หน้าเว็บไม่ต้องแสดงกล่อง');
  assert.equal((await c.signup('nobot@x.co', 'ไม่มีบอท')).status, 200);

  env.TURNSTILE_SITE_KEY = 'site-key';
  env.TURNSTILE_SECRET_KEY = 'secret';
  cfg = await client().req('GET', '/api/config');
  assert.equal(cfg.body.turnstileSiteKey, 'site-key');
  const noToken = await client('10.1.0.2').signup('bot1@x.co', 'บอท');
  assert.equal(noToken.status, 403);
  assert.match(noToken.body.error.message, /ไม่ใช่บอท/);

  mockFetch({ turnstile: false });
  assert.equal((await client('10.1.0.3').signup('bot2@x.co', 'บอท', 'bad')).status, 403);
  mockFetch({ turnstile: true });
  assert.equal((await client('10.1.0.4').signup('human@x.co', 'คนจริง', 'good-token')).status, 200);
  const verify = outbound.find((o) => o.url.includes('siteverify'));
  assert.equal(verify.body.get('response'), 'good-token');
  assert.equal(verify.body.get('remoteip'), '10.1.0.4');

  const forgot = await client('10.1.0.5').req('POST', '/api/auth/forgot', { email: 'human@x.co' });
  assert.equal(forgot.status, 403, 'ลืมรหัสผ่านต้องผ่าน Turnstile ด้วย');
});

test('/api/health ตอบ 503 เมื่อฐานข้อมูลใช้ไม่ได้ และบอกสถานะ captcha/alerts', async () => {
  let r = await worker.fetch(new Request('https://test.local/api/health'), env, execCtx);
  assert.equal(r.status, 200);
  const ok = await r.json();
  assert.equal(ok.captcha, false);
  assert.equal(ok.alerts, false);
  const broken = { ...env, DB: { prepare: () => ({ first: async () => { throw new Error('down'); } }) } };
  r = await worker.fetch(new Request('https://test.local/api/health'), broken, execCtx);
  assert.equal(r.status, 503);
});

// ---------- ข้อมูลตั้งต้น ----------
const owner = client('10.2.0.1');
const staff = client('10.2.0.2');
const outsider = client('10.2.0.3');
let companyId, roomId, otherRoomId, staffUid, ownerUid;

test('ตั้งต้น: บริษัท + ห้อง + พนักงาน', async () => {
  ownerUid = (await owner.signup('boss@co.th', 'เจ้าของ')).body.account.uid;
  companyId = (await owner.call('registerCompany', { companyName: 'บริษัท ทดสอบ', displayName: 'เจ้าของ' })).companyId;
  roomId = (await owner.call('upsertRoom', { name: 'ห้อง A', capacity: 8 })).id;
  const inv = await owner.call('createInvite', { email: 'staff@co.th' });
  assert.equal(inv.emailed, false, 'ยังไม่ตั้งค่าอีเมล → ไม่ส่ง');
  staffUid = (await staff.signup('staff@co.th', 'พนักงาน')).body.account.uid;
  await staff.call('acceptInvite', { code: inv.code, displayName: 'พนักงาน' });
  await outsider.signup('out@other.th', 'คนนอก');
  await outsider.call('registerCompany', { companyName: 'บริษัทอื่น', displayName: 'คนนอก' });
  otherRoomId = (await outsider.call('upsertRoom', { name: 'ห้องบริษัทอื่น', capacity: 4 })).id;
});

// ---------- คำเชิญ ----------
test('createInvite ส่งอีเมลเชิญเมื่อเปิดระบบอีเมล', async () => {
  env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Test <t@x.co>';
  mockFetch();
  const inv = await owner.call('createInvite', { email: 'new1@co.th' });
  await Promise.all(pending.splice(0));
  assert.equal(inv.emailed, true);
  const mail = outbound.find((o) => o.url.endsWith('/emails/batch'));
  assert.equal(mail.body[0].to[0], 'new1@co.th');
  assert.match(mail.body[0].html, new RegExp(inv.code));
});

test('createInvites: นำเข้าหลายคน แยกสถานะรายคน + ส่งอีเมลชุดเดียว', async () => {
  env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Test <t@x.co>';
  mockFetch();
  const res = await owner.call('createInvites', {
    invites: [
      { email: 'a1@co.th' }, { email: 'A1@co.th' }, { email: 'boss2@co.th', role: 'admin' },
      { email: 'staff@co.th' }, { email: 'new1@co.th' }, { email: 'ไม่ใช่อีเมล' }, { email: 'out@other.th' },
    ],
    expiresInDays: 10,
  });
  await Promise.all(pending.splice(0));
  const by = Object.fromEntries(res.results.map((r) => [`${r.email}|${r.status}`, r]));
  assert.ok(by['a1@co.th|created']);
  assert.ok(by['a1@co.th|duplicate']);
  assert.equal(by['boss2@co.th|created'].role, 'admin');
  assert.ok(by['staff@co.th|member']);
  assert.ok(by['new1@co.th|exists'], 'มีคำเชิญค้างอยู่ → ใช้โค้ดเดิม');
  assert.ok(res.results.find((r) => r.status === 'invalid'));
  assert.match(by['out@other.th|created'].warning, /บริษัทอื่น/);
  assert.equal(res.emailed, true);
  const batch = outbound.filter((o) => o.url.endsWith('/emails/batch'));
  assert.equal(batch.length, 1, 'ส่งอีเมลเป็นชุดเดียว');
  assert.equal(batch[0].body.length, 4, 'created 3 + exists 1');

  // ผู้ดูแล (ไม่ใช่เจ้าของ) เชิญ admin ไม่ได้
  await owner.call('updateMember', { uid: staffUid, role: 'admin' });
  const r2 = await staff.call('createInvites', { invites: [{ email: 'x9@co.th', role: 'admin' }, { email: 'x10@co.th' }], sendEmail: false });
  assert.equal(r2.results[0].status, 'forbidden');
  assert.equal(r2.results[1].status, 'created');
  assert.equal(r2.emailed, false);
  await owner.call('updateMember', { uid: staffUid, role: 'user' });

  await assert.rejects(staff.call('createInvites', { invites: [{ email: 'y@co.th' }] }), { code: 'permission-denied' });
  await assert.rejects(owner.call('createInvites', { invites: Array.from({ length: 201 }, (_, i) => ({ email: `u${i}@co.th` })) }), /200/);
});

// ---------- QR Check-in ----------
test('getRoomStatus: Check-in ได้เฉพาะช่วงเวลา และห้องของบริษัทตัวเอง', async () => {
  const t = Date.now();
  await insertBooking({ id: 'live1', companyId, roomId, userId: staffUid, userName: 'พนักงาน', userEmail: 'staff@co.th', start: t - 5 * 60_000, end: t + 55 * 60_000 });
  const s = await staff.call('getRoomStatus', { roomId });
  assert.equal(s.room.name, 'ห้อง A');
  assert.equal(s.checkIn.id, 'live1');
  assert.equal(s.checkIn.mine, true);
  // เจ้าของ (admin) Check-in แทนได้
  assert.equal((await owner.call('getRoomStatus', { roomId })).checkIn.id, 'live1');
  await staff.call('checkInBooking', { bookingId: 'live1' });
  const after = await staff.call('getRoomStatus', { roomId });
  assert.equal(after.checkIn, null);
  assert.match(after.message, /Check-in.*แล้ว/);
  await assert.rejects(staff.call('getRoomStatus', { roomId: otherRoomId }), { code: 'not-found' });
});

test('getRoomStatus: ยังไม่ถึงเวลา Check-in → แจ้งเหตุผล', async () => {
  const start = Date.now() + 3 * 3_600_000;
  await insertBooking({ id: 'later1', companyId, roomId, userId: ownerUid, userName: 'เจ้าของ', userEmail: 'boss@co.th', start, end: start + 1_800_000 });
  const s = await owner.call('getRoomStatus', { roomId });
  if (bkkParts(new Date(start)).d === bkkParts(new Date()).d) {
    assert.equal(s.checkIn, null);
    assert.match(s.message, /ยังไม่ถึงเวลา/);
  }
});

// ---------- สำรองข้อมูล ----------
test('exportCompanyData: เฉพาะเจ้าของ, ไม่มีรหัสผ่าน, ไม่มีข้อมูลบริษัทอื่น', async () => {
  const data = await owner.call('exportCompanyData');
  assert.equal(data.format, 'meeting-space-backup');
  assert.equal(data.company.id, companyId);
  assert.ok(data.members.length >= 2);
  assert.ok(data.rooms.every((r) => r.company_id === companyId));
  assert.ok(!JSON.stringify(data).includes('pbkdf2'), 'ห้ามมี hash รหัสผ่าน');
  assert.ok(!JSON.stringify(data).includes('ห้องบริษัทอื่น'));
  await assert.rejects(staff.call('exportCompanyData'), { code: 'permission-denied' });
});

test('สำรองข้อมูลรายสัปดาห์: ส่งช่วงกลางคืน 1 บริษัทต่อรอบ ไม่ส่งซ้ำในสัปดาห์เดียวกัน', async () => {
  const p = bkkParts(new Date());
  const night = bkkDate(p.y, p.m, p.d, 2, 0).getTime();
  const noon = bkkDate(p.y, p.m, p.d, 12, 0).getTime();
  assert.equal(await runWeeklyBackup(env, night), null, 'ยังไม่เปิดอีเมล → ข้าม');
  env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Test <t@x.co>';
  mockFetch();
  assert.equal(await runWeeklyBackup(env, noon), null, 'กลางวัน → ข้าม');
  const first = await runWeeklyBackup(env, night);
  const second = await runWeeklyBackup(env, night + 300_000);
  assert.ok(first && second && first !== second, 'รอบละ 1 บริษัท');
  assert.equal(await runWeeklyBackup(env, night + 600_000), null, 'ครบทุกบริษัทแล้ว');
  const mails = outbound.filter((o) => o.url.endsWith('/emails'));
  assert.equal(mails.length, 2);
  const att = mails[0].body.attachments[0];
  assert.match(att.filename, /^backup-\d{4}-\d{2}-\d{2}\.json$/);
  const json = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(att.content), (c) => c.charCodeAt(0))));
  assert.equal(json.format, 'meeting-space-backup');
  assert.equal(await runWeeklyBackup(env, night + 6 * 86_400_000), null, 'ยังไม่ครบ 7 วัน');
});

// ---------- แจ้งเตือนข้อผิดพลาด ----------
test('แจ้งเตือนข้อผิดพลาด: รวมเป็นอีเมลเดียว ไม่เกินชั่วโมงละครั้ง', async () => {
  const t = Date.now();
  await recordError(env, 'api:/api/call/x', new Error('พังทดสอบ'));
  assert.equal(await sendErrorAlert(env, t), 0, 'ยังไม่ตั้ง ALERT_EMAIL');
  env.ALERT_EMAIL = 'ops@co.th'; env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Test <t@x.co>';
  mockFetch();
  assert.equal(await sendErrorAlert(env, t), 1);
  const mail = outbound.find((o) => o.url.endsWith('/emails/batch'));
  assert.equal(mail.body[0].to[0], 'ops@co.th');
  assert.match(mail.body[0].text, /พังทดสอบ/);
  await recordError(env, 'cron', new Error('อีกครั้ง'));
  assert.equal(await sendErrorAlert(env, t + 60_000), 0, 'ยังไม่ครบชั่วโมง');
  assert.equal(await sendErrorAlert(env, t + 3_700_000), 1);
});

test('ข้อผิดพลาด 500 ของ API ถูกบันทึกไว้', async () => {
  const before = (await env.DB.prepare('SELECT COUNT(*) AS n FROM error_events').first()).n;
  const broken = { ...env, DB: new Proxy(env.DB, { get: (o, k) => (k === 'prepare' ? (sql) => (/FROM sessions/.test(sql) ? { bind: () => ({ first: async () => { throw new Error('boom'); } }) } : o.prepare(sql)) : o[k]) }) };
  const res = await worker.fetch(new Request('https://test.local/api/call/listRooms', { method: 'POST', headers: { 'X-Requested-With': 'fetch', Cookie: 'sid=x' }, body: '{}' }), broken, execCtx);
  assert.equal(res.status, 500);
  await Promise.all(pending.splice(0));
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM error_events').first()).n, before + 1);
});

// ---------- อีเมลยืนยันแนบ .ics ----------
test('อีเมลยืนยันการจองแนบไฟล์ .ics', async () => {
  env.RESEND_API_KEY = 're_test'; env.EMAIL_FROM = 'Test <t@x.co>';
  mockFetch();
  const { notifyBookingEvent } = await import('../src/notify.js');
  const start = Date.now() + 86_400_000;
  await notifyBookingEvent(env, 'created', companyId, [{ id: 'm1', title: 'ประชุม', roomName: 'ห้อง A', start, end: start + 3_600_000, status: 'approved', userName: 'เจ้าของ', userEmail: 'boss@co.th', attendees: [] }]);
  const mail = outbound.find((o) => o.url.endsWith('/emails'));
  assert.equal(mail.body.attachments[0].filename, 'meeting.ics');
  assert.match(mail.body.attachments[0].content_type, /text\/calendar/);
  const ics = new TextDecoder().decode(Uint8Array.from(atob(mail.body.attachments[0].content), (c) => c.charCodeAt(0)));
  assert.match(ics, /UID:m1@meeting-space/);
  outbound = [];
  await notifyBookingEvent(env, 'pending', companyId, [{ id: 'm2', title: 'x', roomName: 'A', start, end: start + 1, status: 'pending', userName: 'a', userEmail: 'boss@co.th', attendees: [] }]);
  assert.ok(outbound.every((o) => !o.body?.attachments), 'รออนุมัติ → ยังไม่แนบปฏิทิน');
});

// ---------- ลบบัญชี ----------
test('ลบบัญชีพนักงาน: ยกเลิกการจองอนาคต คืนช่องเวลา ลบชื่อออกจากประวัติ', async () => {
  const start = Date.now() + 2 * 86_400_000;
  await insertBooking({ id: 'future1', companyId, roomId, userId: staffUid, userName: 'พนักงาน', userEmail: 'staff@co.th', start, end: start + 1_800_000 });
  await insertBooking({ id: 'withme', companyId, roomId, userId: ownerUid, userName: 'เจ้าของ', userEmail: 'boss@co.th', start: start + 7_200_000, end: start + 9_000_000,
    attendees: [{ uid: staffUid, name: 'พนักงาน', email: 'staff@co.th' }, { uid: '', name: 'แขก', email: 'guest@x.co' }] });

  const wrong = await staff.req('POST', '/api/auth/delete-account', { password: 'wrong-pass' });
  assert.equal(wrong.status, 403);
  const ok = await staff.req('POST', '/api/auth/delete-account', { password: 'password123' });
  assert.equal(ok.status, 200);

  const f = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind('future1').first();
  assert.equal(f.status, 'cancelled');
  assert.equal(f.user_email, '');
  assert.equal(f.user_name, 'ผู้ใช้ที่ลบบัญชีแล้ว');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM booking_slots WHERE booking_id = ?').bind('future1').first()).n, 0);
  const past = await env.DB.prepare('SELECT * FROM bookings WHERE id = ?').bind('live1').first();
  assert.equal(past.status, 'approved', 'การประชุมที่เริ่มไปแล้วไม่ถูกยกเลิก');
  assert.equal(past.user_email, '');
  const w = JSON.parse((await env.DB.prepare('SELECT attendees FROM bookings WHERE id = ?').bind('withme').first()).attendees);
  assert.deepEqual(w.map((a) => a.name), ['แขก'], 'ลบออกจากรายชื่อผู้เข้าร่วมของคนอื่น');
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM audit_logs WHERE actor_email = ?').bind('staff@co.th').first()).n, 0);
  assert.equal(await env.DB.prepare('SELECT 1 FROM accounts WHERE id = ?').bind(staffUid).first(), null);
  assert.equal((await staff.req('GET', '/api/auth/me')).status, 401, 'ออกจากระบบแล้ว');
});

test('ลบบัญชีเจ้าของ: ต้องพิมพ์ชื่อบริษัท แล้วลบบริษัทและข้อมูลทั้งหมด', async () => {
  const bad = await owner.req('POST', '/api/auth/delete-account', { password: 'password123', confirmCompanyName: 'ชื่อผิด' });
  assert.equal(bad.status, 400);
  const ok = await owner.req('POST', '/api/auth/delete-account', { password: 'password123', confirmCompanyName: 'บริษัท ทดสอบ' });
  assert.equal(ok.status, 200);
  for (const table of ['companies', 'members', 'rooms', 'bookings', 'booking_slots', 'invites', 'audit_logs']) {
    const col = table === 'companies' ? 'id' : 'company_id';
    assert.equal((await env.DB.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${col} = ?`).bind(companyId).first()).n, 0, `${table} ต้องถูกลบ`);
  }
  // บริษัทอื่นไม่กระทบ
  assert.equal((await outsider.call('listRooms')).rooms.length, 1);
});

test.after(() => { globalThis.fetch = realFetch; });
