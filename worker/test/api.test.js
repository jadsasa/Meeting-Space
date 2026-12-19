// ทดสอบ Worker แบบครบ flow กับ D1 จำลอง (node:sqlite)
// รัน: node --test worker/test/
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { bkkParts, bkkDate } from '../src/time.js';
import { runHousekeeping } from '../src/cron.js';

let env;
const pending = [];
const execCtx = { waitUntil: (p) => pending.push(p) };

/** client ที่จำ cookie ได้ (แทนเบราว์เซอร์หนึ่งเครื่อง) */
function client() {
  let cookie = '';
  const req = async (method, path, body, { csrf = true } = {}) => {
    const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '10.0.0.1' };
    if (csrf) headers['X-Requested-With'] = 'fetch';
    if (cookie) headers.Cookie = cookie;
    const res = await worker.fetch(new Request(`https://test.local${path}`, { method, headers, body: body ? JSON.stringify(body) : undefined }), env, execCtx);
    const set = res.headers.get('Set-Cookie');
    if (set) cookie = set.split(';')[0];
    return { status: res.status, body: await res.json() };
  };
  return {
    req,
    signup: (email, name) => req('POST', '/api/auth/signup', { email, password: 'password123', displayName: name }),
    call: async (name, data = {}) => {
      const r = await req('POST', `/api/call/${name}`, { data });
      if (r.body.error) { const e = new Error(r.body.error.message); e.code = r.body.error.status; e.details = r.body.error.details; e.http = r.status; throw e; }
      return r.body.result;
    },
  };
}

// วันทำการถัดไปที่อยู่ห่างจากวันนี้อย่างน้อย 2 วัน (เวลาไทย)
function nextWorkday(offset = 2) {
  for (let i = offset; i < offset + 10; i++) {
    const d = new Date(Date.now() + i * 86_400_000);
    const p = bkkParts(d);
    if (p.dow >= 1 && p.dow <= 5) return (hh, mm = 0) => bkkDate(p.y, p.m, p.d, hh, mm).toISOString();
  }
}
const day = nextWorkday(2);

const owner = client();
const staff = client();
const other = client();
let roomId, room2Id, eqId, inviteCode;

before(() => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
});

test('สมัครบัญชี + สร้างบริษัท + /api/auth/me', async () => {
  assert.equal((await owner.signup('owner@a.co', 'เจ้าของ เอ')).status, 200);
  const r = await owner.call('registerCompany', { companyName: 'บริษัท เอ จำกัด', displayName: 'เจ้าของ เอ' });
  assert.ok(r.companyId);
  const me = await owner.req('GET', '/api/auth/me');
  assert.equal(me.body.member.role, 'company');
  assert.equal(me.body.company.name, 'บริษัท เอ จำกัด');
  assert.equal(me.body.company.settings.maxAdvanceDays, 30);
});

test('สมัครซ้ำอีเมลเดิมไม่ได้ / รหัสผ่านสั้นไม่ได้', async () => {
  const dup = await client().signup('OWNER@a.co', 'x x');
  assert.equal(dup.status, 409);
  const short = await client().req('POST', '/api/auth/signup', { email: 'z@a.co', password: '123', displayName: 'ซี ซี' });
  assert.equal(short.status, 400);
});

test('ไม่มี header X-Requested-With → ปฏิเสธ (กัน CSRF)', async () => {
  const r = await owner.req('POST', '/api/call/listRooms', { data: {} }, { csrf: false });
  assert.equal(r.status, 403);
});

test('Admin เพิ่มอุปกรณ์และห้อง', async () => {
  eqId = (await owner.call('upsertEquipment', { name: 'โปรเจกเตอร์', quantity: 1 })).id;
  roomId = (await owner.call('upsertRoom', { name: 'ห้องใหญ่', capacity: 12, equipmentIds: [eqId] })).id;
  room2Id = (await owner.call('upsertRoom', { name: 'ห้องผู้บริหาร', capacity: 6, requiresApproval: true })).id;
  const { rooms } = await owner.call('listRooms');
  assert.equal(rooms.length, 2);
  assert.deepEqual(rooms.find((r) => r.id === roomId).equipmentIds, [eqId]);
});

test('เชิญผู้ใช้ด้วยโค้ด แล้วเข้าร่วมบริษัท', async () => {
  const inv = await owner.call('createInvite', { role: 'user', maxUses: 5 });
  inviteCode = inv.code;
  assert.match(inv.link, /\/join\?code=/);
  const info = await client().call('getInviteInfo', { code: inviteCode });
  assert.equal(info.companyName, 'บริษัท เอ จำกัด');
  await staff.signup('staff@a.co', 'พนักงาน บี');
  const r = await staff.call('acceptInvite', { code: inviteCode, displayName: 'พนักงาน บี' });
  assert.equal(r.role, 'user');
  // ผู้ใช้ทั่วไปทำงาน Admin ไม่ได้
  await assert.rejects(staff.call('upsertRoom', { name: 'x', capacity: 1 }), { code: 'permission-denied' });
});

test('จองห้อง → สำเร็จ, จองทับ → "ห้องนี้ถูกจองในช่วงเวลานี้แล้ว", จองต่อกันพอดี → สำเร็จ', async () => {
  const a = await staff.call('createBooking', { roomId, start: day(9), end: day(10), title: 'ประชุมทีม', equipmentIds: [eqId] });
  assert.equal(a.status, 'approved');
  await assert.rejects(owner.call('createBooking', { roomId, start: day(9, 30), end: day(10, 30), title: 'ทับ' }),
    (e) => e.code === 'already-exists' && e.message === 'ห้องนี้ถูกจองในช่วงเวลานี้แล้ว' && e.details.conflicts.length === 1);
  const b = await owner.call('createBooking', { roomId, start: day(10), end: day(11), title: 'ต่อกัน' });
  assert.equal(b.status, 'approved');
});

test('กฎธุรกิจตรวจที่ server: นอกเวลาทำการ / เกิน 4 ชม. / ไม่ลงตัว 30 นาที / อดีต', async () => {
  await assert.rejects(staff.call('createBooking', { roomId, start: day(7), end: day(8), title: 'x' }), /เวลาทำการ/);
  await assert.rejects(staff.call('createBooking', { roomId, start: day(12), end: day(17), title: 'x' }), /ไม่เกิน 4 ชั่วโมง/);
  await assert.rejects(staff.call('createBooking', { roomId, start: day(12, 15), end: day(13), title: 'x' }), /ลงตัว/);
  await assert.rejects(staff.call('createBooking', { roomId, start: new Date(Date.now() - 86_400_000).toISOString(), end: new Date(Date.now() - 82_800_000).toISOString(), title: 'x' }));
});

test('จองซ้ำรายสัปดาห์: ชนครั้งแรก → รายงานทั้งชุดและไม่บันทึกเลย', async () => {
  const before = (await owner.call('listMyBookings')).bookings.length;
  await assert.rejects(owner.call('createBooking', { roomId, start: day(9), end: day(10), title: 'ซ้ำ', recurrence: { freq: 'weekly', count: 4 } }),
    (e) => e.code === 'already-exists' && e.details.total === 4 && e.details.conflicts.length >= 1 && /จองซ้ำไม่สำเร็จ/.test(e.message));
  assert.equal((await owner.call('listMyBookings')).bookings.length, before);
  const ok = await owner.call('createBooking', { roomId, start: day(14), end: day(15), title: 'ประชุมประจำสัปดาห์', recurrence: { freq: 'weekly', count: 3 } });
  assert.equal(ok.count, 3);
});

test('แก้ไขการจอง: ย้ายไปช่วงที่ชน → ปฏิเสธ, ย้ายไปช่วงว่าง → ช่องเดิมว่างให้คนอื่นจองได้', async () => {
  const mine = (await staff.call('listMyBookings')).bookings.find((b) => b.title === 'ประชุมทีม');
  await assert.rejects(staff.call('updateBooking', { bookingId: mine.id, start: day(10), end: day(11) }), { code: 'already-exists' });
  const r = await staff.call('updateBooking', { bookingId: mine.id, start: day(15, 30), end: day(16, 30) });
  assert.equal(r.status, 'approved');
  const again = await owner.call('createBooking', { roomId, start: day(9), end: day(10), title: 'ใช้ช่องที่ว่างแล้ว' });
  assert.equal(again.status, 'approved');
});

test('ยกเลิกการจอง → คืนช่องเวลา', async () => {
  const b = (await owner.call('listMyBookings')).bookings.find((x) => x.title === 'ใช้ช่องที่ว่างแล้ว');
  await assert.rejects(staff.call('cancelBooking', { bookingId: b.id }), { code: 'permission-denied' });
  assert.equal((await owner.call('cancelBooking', { bookingId: b.id, reason: 'เลื่อน' })).count, 1);
  assert.equal((await staff.call('createBooking', { roomId, start: day(9), end: day(9, 30), title: 'จองแทน' })).status, 'approved');
});

test('ห้องที่ต้องอนุมัติ: รออนุมัติ (กันช่องไว้) → ไม่อนุมัติ → ช่องว่าง → อนุมัติ', async () => {
  const p = await staff.call('createBooking', { roomId: room2Id, start: day(13), end: day(14), title: 'ขอใช้ห้องผู้บริหาร' });
  assert.equal(p.status, 'pending');
  assert.equal((await owner.call('countPending')).count, 1);
  await assert.rejects(owner.call('createBooking', { roomId: room2Id, start: day(13), end: day(14), title: 'ทับ' }), { code: 'already-exists' });
  await assert.rejects(owner.call('approveBooking', { bookingId: p.ids[0], approve: false }), /เหตุผล/);
  await owner.call('approveBooking', { bookingId: p.ids[0], approve: false, reason: 'ห้องไม่ว่าง' });
  const p2 = await staff.call('createBooking', { roomId: room2Id, start: day(13), end: day(14), title: 'ขอใหม่' });
  await owner.call('approveBooking', { bookingId: p2.ids[0], approve: true });
  const { bookings } = await staff.call('listBookings', { from: Date.parse(day(0)), to: Date.parse(day(23)) });
  assert.equal(bookings.find((b) => b.id === p2.ids[0]).status, 'approved');
});

test('แยกข้อมูลข้ามบริษัท (tenant isolation)', async () => {
  await other.signup('boss@b.co', 'เจ้าของ บี');
  await other.call('registerCompany', { companyName: 'บริษัท บี', displayName: 'เจ้าของ บี' });
  assert.equal((await other.call('listRooms')).rooms.length, 0);
  assert.equal((await other.call('listBookings', { from: Date.parse(day(0)), to: Date.parse(day(23)) })).bookings.length, 0);
  const victim = (await staff.call('listMyBookings')).bookings[0];
  await assert.rejects(other.call('cancelBooking', { bookingId: victim.id }), { code: 'not-found' });
  await assert.rejects(other.call('createBooking', { roomId, start: day(16), end: day(17), title: 'x' }), { code: 'not-found' });
  await assert.rejects(other.call('acceptInvite', { code: inviteCode, displayName: 'x x' }), /สมาชิกบริษัทอยู่แล้ว/);
});

test('ระงับผู้ใช้ → ออกจากระบบทันที', async () => {
  const { users } = await owner.call('listUsers');
  const s = users.find((u) => u.email === 'staff@a.co');
  await owner.call('updateMember', { uid: s.uid, active: false });
  const r = await staff.req('POST', '/api/call/listRooms', { data: {} });
  assert.equal(r.status, 401);
  await owner.call('updateMember', { uid: s.uid, active: true });
  assert.equal((await staff.req('POST', '/api/auth/login', { email: 'staff@a.co', password: 'password123' })).status, 200);
});

test('ล็อกอินผิดซ้ำ ๆ → ถูกจำกัด', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 9; i++) last = await c.req('POST', '/api/auth/login', { email: 'owner@a.co', password: 'wrong-password' });
  assert.equal(last.status, 429);
  assert.equal((await client().req('POST', '/api/auth/login', { email: 'staff@a.co', password: 'password123' })).status, 200);
});

test('รายงาน (aggregation) และ audit log', async () => {
  const r = await owner.call('getReport', { from: Date.parse(day(0)), to: Date.parse(day(23)) + 30 * 86_400_000 });
  assert.ok(r.totals.used >= 4);
  assert.ok(r.perRoom.find((x) => x.roomId === roomId).minutes > 0);
  assert.ok(r.topBookers.length >= 2);
  const { logs } = await owner.call('listAudit', { group: 'booking' });
  assert.ok(logs.some((l) => l.action === 'booking.reject'));
  await assert.rejects(staff.call('getReport', { from: 0, to: 1 }), { code: 'permission-denied' });
});

test('งานตั้งเวลา: ปล่อยห้องเมื่อไม่ Check-in และคืนช่องเวลา', async () => {
  const db = env.DB;
  const b = (await staff.call('listMyBookings')).bookings.find((x) => x.status === 'approved' && x.roomId === roomId);
  // จำลองว่าเลยเส้นตาย Check-in แล้ว
  await db.prepare('UPDATE bookings SET check_in_deadline = ? WHERE id = ?').bind(Date.now() - 1000, b.id).run();
  const res = await runHousekeeping(env);
  assert.equal(res.released, 1);
  const after = await db.prepare('SELECT status FROM bookings WHERE id = ?').bind(b.id).first();
  assert.equal(after.status, 'released');
  const slots = await db.prepare('SELECT COUNT(*) AS n FROM booking_slots WHERE booking_id = ?').bind(b.id).first();
  assert.equal(slots.n, 0);
  assert.equal((await runHousekeeping(env)).released, 0); // รันซ้ำไม่ซ้ำซ้อน
  await Promise.allSettled(pending);
});
