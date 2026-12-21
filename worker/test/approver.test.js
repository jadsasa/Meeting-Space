// ทดสอบ: บทบาท "ผู้อนุมัติ" อนุมัติได้อย่างเดียว จัดการห้อง/อุปกรณ์/ผู้ใช้/กฎไม่ได้
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';
import { bkkParts, bkkDate } from '../src/time.js';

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
  const join = async (email, name, code) => {
    await req('POST', '/api/auth/signup', { email, password: 'password123', displayName: name });
    await call('acceptInvite', { code, displayName: name });
  };
  return { req, call, join };
}
function nextWorkday(offset = 2) {
  for (let i = offset; i < offset + 10; i++) {
    const p = bkkParts(new Date(Date.now() + i * 86_400_000));
    if (p.dow >= 1 && p.dow <= 5) return (hh, mm = 0) => bkkDate(p.y, p.m, p.d, hh, mm).toISOString();
  }
}
const day = nextWorkday(2);
const owner = client('10.6.0.1');
const admin = client('10.6.0.2');
const appr = client('10.6.0.3');
const staff = client('10.6.0.4');
let roomId, eqId, apprId, staffId;

before(async () => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
  await owner.req('POST', '/api/auth/signup', { email: 'own@a.co', password: 'password123', displayName: 'เจ้าของ' });
  await owner.call('registerCompany', { companyName: 'บริษัทอนุมัติ', displayName: 'เจ้าของ' });
  await admin.join('adm@a.co', 'แอดมิน', (await owner.call('createInvite', { email: 'adm@a.co', role: 'admin' })).code);
  await appr.join('boss@a.co', 'ผู้จัดการ', (await owner.call('createInvite', { email: 'boss@a.co', role: 'approver' })).code);
  await staff.join('st@a.co', 'พนักงาน', (await admin.call('createInvite', { email: 'st@a.co' })).code);
  roomId = (await owner.call('upsertRoom', { name: 'ห้องผู้บริหาร', capacity: 10, requiresApproval: true })).id;
  eqId = (await owner.call('upsertEquipment', { name: 'โปรเจกเตอร์', quantity: 1 })).id;
  const users = (await owner.call('listUsers')).users || await owner.call('listUsers');
  apprId = users.find((u) => u.email === 'boss@a.co').id;
  staffId = users.find((u) => u.email === 'st@a.co').id;
});

test('approver joins with role approver; admin (non-owner) can invite approvers', async () => {
  const me = (await appr.req('GET', '/api/auth/me')).body;
  assert.equal(me.member.role, 'approver');
  const inv = await admin.call('createInvite', { email: 'x@a.co', role: 'approver' });
  assert.equal(inv.role ?? 'approver', 'approver');
});

test('approver can list, count and approve pending bookings', async () => {
  const b = await staff.call('createBooking', { roomId, start: day(9), end: day(10), title: 'ประชุมผู้บริหาร' });
  const id = b.id || b.booking?.id || b.bookings?.[0]?.id || b.created?.[0]?.id || (await appr.call('listPending')).bookings[0].id;
  assert.equal((await appr.call('countPending')).count, 1);
  assert.equal((await appr.call('listPending')).bookings.length, 1);
  await appr.call('approveBooking', { bookingId: id, approve: true });
  assert.equal((await appr.call('countPending')).count, 0);
  await assert.rejects(staff.call('countPending'), (e) => e.code === 'permission-denied');
});

test('approver cannot delete rooms, change equipment, manage users or rules', async () => {
  const denied = (e) => e.code === 'permission-denied';
  await assert.rejects(appr.call('upsertRoom', { id: roomId, name: 'แก้ชื่อ', capacity: 2 }), denied);
  await assert.rejects(appr.call('setRoomActive', { id: roomId, active: false }), denied);
  await assert.rejects(appr.call('upsertRoom', { name: 'ใหม่', capacity: 2 }), denied);
  await assert.rejects(appr.call('upsertEquipment', { id: eqId, name: 'หาย', quantity: 0 }), denied);
  await assert.rejects(appr.call('updateMember', { uid: staffId, active: false }), denied);
  await assert.rejects(appr.call('updateSettings', { maxAdvanceDays: 90 }), denied);
  await assert.rejects(appr.call('applySetup', { rooms: [{ name: 'ก', capacity: 2 }] }), denied);
  await assert.rejects(appr.call('createInvite', { email: 'y@a.co' }), denied);
});

test('role changes: admin may set user<->approver, only owner may make admin', async () => {
  await admin.call('updateMember', { uid: staffId, role: 'approver' });
  await admin.call('updateMember', { uid: staffId, role: 'user' });
  await assert.rejects(admin.call('updateMember', { uid: staffId, role: 'admin' }), (e) => e.code === 'permission-denied');
  await owner.call('updateMember', { uid: apprId, role: 'user' });
  assert.equal((await appr.req('GET', '/api/auth/me')).body.member.role, 'user');
  await assert.rejects(owner.call('updateMember', { uid: apprId, role: 'boss' }), (e) => e.code === 'invalid-argument');
});

test('remove member: keeps history, cancels future bookings, permissions', async () => {
  const roomFree = (await owner.call('upsertRoom', { name: 'ห้องทั่วไป', capacity: 6 })).id;
  const leaver = client('10.6.0.9');
  await leaver.join('bye@a.co', 'คนลาออก', (await admin.call('createInvite', { email: 'bye@a.co' })).code);
  const users = (await owner.call('listUsers')).users || await owner.call('listUsers');
  const byeId = users.find((u) => u.email === 'bye@a.co').id;
  const adminId = users.find((u) => u.email === 'adm@a.co').id;
  await leaver.call('createBooking', { roomId: roomFree, start: day(13), end: day(14), title: 'ประชุมก่อนลาออก' });
  // ผู้อนุมัติ/ผู้ใช้ นำคนออกไม่ได้ · Admin นำ Admin ออกไม่ได้ · นำตัวเองออกไม่ได้
  await assert.rejects(appr.call('removeMember', { uid: byeId }), (e) => e.code === 'permission-denied');
  await assert.rejects(admin.call('removeMember', { uid: adminId }), (e) => e.code === 'failed-precondition'); // ตัวเอง
  await owner.call('updateMember', { uid: staffId, role: 'admin' });
  await assert.rejects(admin.call('removeMember', { uid: staffId }), (e) => e.code === 'permission-denied'); // Admin นำ Admin ออกไม่ได้
  await owner.call('updateMember', { uid: staffId, role: 'user' });
  const r = await admin.call('removeMember', { uid: byeId });
  assert.equal(r.cancelledBookings, 1);
  // ออกจากระบบทันที
  assert.equal((await leaver.req('GET', '/api/auth/me')).status === 401 || !(await leaver.req('GET', '/api/auth/me')).body.member, true);
  const after = (await owner.call('listUsers')).users || await owner.call('listUsers');
  assert.ok(!after.some((u) => u.id === byeId));
  // ห้องว่างแล้ว จองช่วงเดิมได้
  await owner.call('createBooking', { roomId: roomFree, start: day(13), end: day(14), title: 'ใช้ห้องแทน' });
  // ประวัติยังอยู่
  const audit = JSON.stringify(await owner.call('listAudit', {}));
  assert.ok(audit.includes('member.remove') && audit.includes('คนลาออก'));
});
