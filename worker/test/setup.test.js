// ทดสอบ: ตัวช่วยตั้งค่าครั้งแรก (อุปกรณ์/ห้อง/กฎ)
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';
import { D1Shim } from './d1-shim.js';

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
const owner = client('10.7.0.1');
const EQ = [
  { key: 'tv', name: 'จอทีวี', quantity: 1 },
  { key: 'hdmi', name: 'สาย HDMI', quantity: 2 },
  { key: 'mic', name: 'ไมค์ลอย', quantity: 2, portable: true },
];

before(async () => {
  env = { DB: D1Shim.withMigrations(), ASSETS: { fetch: async () => new Response('asset') }, APP_URL: 'https://app.test' };
  await owner.req('POST', '/api/auth/signup', { email: 'o@s.co', password: 'password123', displayName: 'เจ้าของ' });
  await owner.call('registerCompany', { companyName: 'บริษัทตั้งค่า', displayName: 'เจ้าของ' });
});

test('status: no sales package, internal cap only', async () => {
  const s = await owner.call('setupStatus');
  assert.deepEqual([s.rooms, s.equipment, s.maxRooms, s.roomsLeft], [0, 0, 200, 200]);
  assert.equal(s.planLabel, undefined);
});

test('apply equipment + rooms + rules in one go, rooms linked to equipment', async () => {
  const r = await owner.call('applySetup', {
    equipment: EQ,
    rooms: [
      { name: 'ห้องประชุมเล็ก 1', capacity: 8, location: 'ชั้น 2', equipmentKeys: ['tv', 'hdmi', 'nope'] },
      { name: 'ห้องผู้บริหาร', capacity: 12, equipmentKeys: ['tv'], requiresApproval: true, color: '#7c3aed' },
    ],
    settings: { maxAdvanceDays: 14, maxDurationMinutes: 120 },
  });
  assert.equal(r.equipmentAdded, 3);
  assert.equal(r.roomsAdded, 2);
  assert.equal(r.settings.maxDurationMinutes, 120);
  const rooms = await owner.call('listRooms');
  const list = rooms.rooms || rooms;
  const small = list.find((x) => x.name === 'ห้องประชุมเล็ก 1');
  assert.equal(small.equipmentIds.length, 2);
  assert.equal(list.find((x) => x.name === 'ห้องผู้บริหาร').requiresApproval, true);
});

test('re-apply reuses equipment by name, unique room names, more than 3 rooms allowed, rooms without equipment', async () => {
  await assert.rejects(owner.call('applySetup', { equipment: EQ, rooms: [{ name: 'ห้องประชุมเล็ก 1', capacity: 4 }] }), (e) => e.code === 'already-exists');
  const r = await owner.call('applySetup', { equipment: EQ, rooms: [{ name: 'ห้องคุยงาน', capacity: 4, equipmentKeys: ['tv'] }] });
  assert.equal(r.equipmentAdded, 0);
  assert.equal(r.equipmentReused, 3);
  const r2 = await owner.call('applySetup', { rooms: [{ name: 'ห้อง ก', capacity: 2 }, { name: 'ห้อง ข', capacity: 2 }] }); // ข้ามอุปกรณ์
  assert.equal(r2.roomsAdded, 2);
  assert.equal((await owner.call('setupStatus')).rooms, 5);
});

test('invalid settings rejected before anything is written', async () => {
  const before = await owner.call('setupStatus');
  await assert.rejects(owner.call('applySetup', { equipment: [{ key: 'x', name: 'ของใหม่' }], settings: { maxDurationMinutes: 45 } }));
  assert.equal((await owner.call('setupStatus')).equipment, before.equipment);
});
