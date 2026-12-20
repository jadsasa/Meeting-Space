// ทดสอบ: ลิงก์ประชุมออนไลน์ + หน้าจอสถานะหน้าห้อง
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { buildIcs } from '../../public/js/ics.js';
import { render } from '../src/templates.js';
import { bkkDate, bkkParts } from '../src/time.js';

let env;
const execCtx = { waitUntil: () => {} };

function client(ip) {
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
    if (r.body.error) { const e = new Error(r.body.error.message); e.code = r.body.error.status; throw e; }
    return r.body.result;
  };
  return { req, call };
}

/** วันทำการถัดไป เวลา 10:00 น. */
function nextWorkday(hh = 10) {
  let d = new Date(Date.now() + 86_400_000);
  for (;;) { const p = bkkParts(d); if (p.dow >= 1 && p.dow <= 5) return bkkDate(p.y, p.m, p.d, hh, 0); d = new Date(d.getTime() + 86_400_000); }
}

const owner = client('10.9.0.1');
const user = client('10.9.0.2');
const other = client('10.9.0.3');
let roomId, otherRoomId;

before(async () => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
  await owner.req('POST', '/api/auth/signup', { email: 'own@d.co', password: 'password123', displayName: 'เจ้าของ' });
  await owner.call('registerCompany', { companyName: 'บริษัทจอ', displayName: 'เจ้าของ' });
  roomId = (await owner.call('upsertRoom', { name: 'ห้องจอ', capacity: 6 })).id;
  const inv = await owner.call('createInvite', {});
  await user.req('POST', '/api/auth/signup', { email: 'u@d.co', password: 'password123', displayName: 'พนักงาน' });
  await user.call('acceptInvite', { code: inv.code, displayName: 'พนักงาน' });
  await other.req('POST', '/api/auth/signup', { email: 'o@x.co', password: 'password123', displayName: 'อื่น' });
  await other.call('registerCompany', { companyName: 'บริษัทอื่น', displayName: 'อื่น' });
  otherRoomId = (await other.call('upsertRoom', { name: 'ห้องอื่น', capacity: 4 })).id;
});

test('ลิงก์ประชุมออนไลน์: บันทึก แก้ไข ลบ และตรวจรูปแบบ', async () => {
  const start = nextWorkday(10);
  const end = new Date(start.getTime() + 3_600_000);
  const base = { roomId, title: 'ประชุมออนไลน์', start: start.toISOString(), end: end.toISOString() };
  await assert.rejects(user.call('createBooking', { ...base, meetingUrl: 'http://zoom.us/j/1' }), /https/);
  await assert.rejects(user.call('createBooking', { ...base, meetingUrl: 'ไม่ใช่ลิงก์' }), /ไม่ถูกต้อง/);
  const { ids } = await user.call('createBooking', { ...base, meetingUrl: '  https://teams.microsoft.com/l/meetup-join/abc  ' });
  let b = (await user.call('listMyBookings')).bookings.find((x) => x.id === ids[0]);
  assert.equal(b.meetingUrl, 'https://teams.microsoft.com/l/meetup-join/abc');
  await user.call('updateBooking', { bookingId: ids[0], meetingUrl: 'https://meet.google.com/abc-defg-hij' });
  b = (await user.call('listMyBookings')).bookings.find((x) => x.id === ids[0]);
  assert.equal(b.meetingUrl, 'https://meet.google.com/abc-defg-hij');
  assert.equal(b.status, 'approved', 'เปลี่ยนแค่ลิงก์ไม่ต้องอนุมัติใหม่');
  // อีเมล + ไฟล์ปฏิทินมีลิงก์
  const mail = render('created', [b], { appUrl: 'https://app.test', companyName: 'บริษัทจอ' });
  assert.match(mail.html, /เข้าร่วมประชุมออนไลน์/);
  assert.match(mail.text, /meet\.google\.com/);
  const ics = buildIcs([b]);
  assert.match(ics, /\r\nURL:https:\/\/meet\.google\.com\/abc-defg-hij\r\n/);
  await user.call('updateBooking', { bookingId: ids[0], meetingUrl: '' });
  b = (await user.call('listMyBookings')).bookings.find((x) => x.id === ids[0]);
  assert.equal(b.meetingUrl, '');
});

test('หน้าจอหน้าห้อง: สร้างลิงก์ ดูสถานะไม่ต้องล็อกอิน ไม่เปิดเผยข้อมูลส่วนตัว', async () => {
  await assert.rejects(user.call('createRoomDisplay', { roomId }), { code: 'permission-denied' });
  await assert.rejects(owner.call('createRoomDisplay', { roomId: otherRoomId }), { code: 'not-found' });
  const { url } = await owner.call('createRoomDisplay', { roomId });
  assert.match(url, /^https:\/\/app\.test\/display#[A-Za-z0-9_-]{30,}$/);
  const token = url.split('#')[1];
  const rooms = (await owner.call('listRooms')).rooms;
  assert.equal(rooms.find((r) => r.id === roomId).hasDisplay, true);
  assert.ok(!JSON.stringify(rooms).includes('display_token_hash'), 'ไม่ส่ง hash ออกไป');

  // จองที่กำลังเกิดขึ้นตอนนี้ (ใส่ตรงฐานข้อมูล)
  const t = Date.now();
  const me = await env.DB.prepare("SELECT account_id, company_id FROM members WHERE email = 'u@d.co'").first();
  await env.DB.prepare(`INSERT INTO bookings (id, company_id, room_id, room_name, user_id, user_name, user_email, title, attendees, note, meeting_url, start, "end",
      duration_minutes, date_key, start_hour, weekday, status, remind_at, check_in_deadline, created_at, updated_at)
    VALUES ('live9', ?, ?, 'ห้องจอ', ?, 'พนักงาน', 'u@d.co', 'ประชุมตอนนี้', '[{"name":"ลับ","email":"secret@d.co"}]', 'หมายเหตุลับ', 'https://zoom.us/j/999', ?, ?, 60, 'x', 0, 0, 'approved', ?, ?, ?, ?)`)
    .bind(me.company_id, roomId, me.account_id, t - 300_000, t + 3_300_000, t, t + 600_000, t, t).run();

  const anon = client('10.9.0.9');
  const r = await anon.req('POST', '/api/display', { token });
  assert.equal(r.status, 200);
  const d = r.body.result;
  assert.equal(d.room.name, 'ห้องจอ');
  assert.equal(d.company.name, 'บริษัทจอ');
  assert.ok(d.bookings.some((b) => b.id === 'live9' && b.title === 'ประชุมตอนนี้'));
  const raw = JSON.stringify(d);
  for (const secret of ['u@d.co', 'secret@d.co', 'หมายเหตุลับ', 'zoom.us/j/999']) assert.ok(!raw.includes(secret), `ห้ามมี ${secret}`);
  assert.equal(d.links.checkIn, `https://app.test/checkin?room=${roomId}`);
  assert.match(d.links.book, /#\/calendar\?room=.+&quick=1$/);

  // ต้องมี header กัน CSRF และโทเคนผิดรูปแบบ → 404
  const noHeader = await worker.fetch(new Request('https://test.local/api/display', { method: 'POST', body: JSON.stringify({ token }) }), env, execCtx);
  assert.equal(noHeader.status, 403);
  assert.equal((await anon.req('POST', '/api/display', { token: 'x' })).status, 404);
  assert.equal((await anon.req('POST', '/api/display', { token: 'A'.repeat(32) })).status, 404);

  // สร้างใหม่ → ลิงก์เก่าใช้ไม่ได้
  const { url: url2 } = await owner.call('createRoomDisplay', { roomId });
  assert.equal((await anon.req('POST', '/api/display', { token })).status, 404);
  const token2 = url2.split('#')[1];
  assert.equal((await anon.req('POST', '/api/display', { token: token2 })).status, 200);
  // ยกเลิก → ใช้ไม่ได้
  await owner.call('revokeRoomDisplay', { roomId });
  assert.equal((await anon.req('POST', '/api/display', { token: token2 })).status, 404);
  assert.equal((await owner.call('listRooms')).rooms.find((x) => x.id === roomId).hasDisplay, false);
});
