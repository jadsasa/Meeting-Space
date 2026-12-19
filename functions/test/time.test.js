import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bkkDate, bkkParts, slotIdsFor, validateWindow, expandRecurrence, dateKey, deriveTimes } from '../src/time.js';
import { DEFAULT_SETTINGS } from '../src/config.js';

const S = { ...DEFAULT_SETTINGS };
// วันจันทร์ที่ 4 ม.ค. 2027 (2570) 09:00 น. เวลาไทย
const MON = (hh, mm = 0) => bkkDate(2027, 1, 4, hh, mm);
const NOW = bkkDate(2027, 1, 1, 12, 0); // ศุกร์ 1 ม.ค. 2027

test('bkkDate/bkkParts กลับไปกลับมาได้ตรง (UTC+7)', () => {
  const d = MON(9);
  assert.equal(d.toISOString(), '2027-01-04T02:00:00.000Z');
  assert.deepEqual(bkkParts(d), { y: 2027, m: 1, d: 4, hh: 9, mm: 0, dow: 1 });
  assert.equal(dateKey(bkkDate(2027, 1, 4, 23, 59)), '2027-01-04');
});

test('slot IDs: 09:00–10:30 = 3 ช่อง, รูปแบบ {roomId}_{ISO}', () => {
  const ids = slotIdsFor('roomA', MON(9), MON(10, 30));
  assert.deepEqual(ids, ['roomA_2027-01-04T02:00:00.000Z', 'roomA_2027-01-04T02:30:00.000Z', 'roomA_2027-01-04T03:00:00.000Z']);
});

test('การจองที่ทับกันบางส่วนจะมี slot ID ซ้ำ (ทำให้ transaction ล้มเหลว)', () => {
  const a = new Set(slotIdsFor('r', MON(9), MON(10)));
  const b = slotIdsFor('r', MON(9, 30), MON(11));
  assert.ok(b.some((id) => a.has(id)));
  const c = slotIdsFor('r', MON(10), MON(11)); // ต่อกันพอดี ไม่ชน
  assert.ok(!c.some((id) => a.has(id)));
  const otherRoom = slotIdsFor('r2', MON(9), MON(10));
  assert.ok(!otherRoom.some((id) => a.has(id)));
});

test('validateWindow: ผ่านเมื่อถูกทุกกฎ', () => {
  assert.equal(validateWindow({ start: MON(9), end: MON(10), now: NOW, settings: S }), null);
});

test('validateWindow: ตรวจกฎธุรกิจครบ', () => {
  const v = (start, end, extra = {}) => validateWindow({ start, end, now: NOW, settings: S, ...extra });
  assert.match(v(MON(10), MON(9)), /หลังเวลาเริ่ม/);
  assert.match(v(MON(9, 15), MON(10)), /ลงตัว/);
  assert.match(v(bkkDate(2026, 12, 31, 9), bkkDate(2026, 12, 31, 10)), /ผ่านมาแล้ว/);
  assert.match(v(MON(8), MON(12, 30)), /ไม่เกิน 4 ชั่วโมง/);
  assert.match(v(MON(7, 30), MON(8, 30)), /เวลาทำการ 08:00–18:00/);
  assert.match(v(MON(17, 30), MON(18, 30)), /เวลาทำการ/);
  assert.equal(v(MON(17), MON(18)), null);
  assert.match(v(bkkDate(2027, 1, 2, 9), bkkDate(2027, 1, 2, 10)), /เสาร์ไม่ใช่วันทำการ/);
  assert.match(v(bkkDate(2027, 2, 8, 9), bkkDate(2027, 2, 8, 10)), /ล่วงหน้าได้ไม่เกิน 30 วัน/);
  assert.equal(v(bkkDate(2027, 2, 8, 9), bkkDate(2027, 2, 8, 10), { recurring: true }), null);
});

test('expandRecurrence: รายสัปดาห์ตามจำนวนครั้ง', () => {
  const occ = expandRecurrence(MON(9), MON(10), { freq: 'weekly', count: 4 }, { maxOccurrences: 20 });
  assert.equal(occ.length, 4);
  assert.deepEqual(occ.map((o) => dateKey(o.start)), ['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  assert.ok(occ.every((o) => o.end - o.start === 3_600_000));
});

test('expandRecurrence: รายวันข้ามเสาร์-อาทิตย์ และหยุดที่ until', () => {
  const occ = expandRecurrence(bkkDate(2027, 1, 7, 9), bkkDate(2027, 1, 7, 10), { freq: 'daily', until: '2027-01-12' }, { maxOccurrences: 20, workingDays: [1, 2, 3, 4, 5] });
  assert.deepEqual(occ.map((o) => dateKey(o.start)), ['2027-01-07', '2027-01-08', '2027-01-11', '2027-01-12']);
});

test('expandRecurrence: รายเดือนข้ามเดือนที่ไม่มีวันที่ 31', () => {
  const occ = expandRecurrence(bkkDate(2027, 1, 29, 9), bkkDate(2027, 1, 29, 10), { freq: 'monthly', count: 3 }, { maxOccurrences: 20 });
  assert.deepEqual(occ.map((o) => dateKey(o.start)), ['2027-01-29', '2027-03-29', '2027-04-29']);
});

test('expandRecurrence: จำกัดตาม maxOccurrences', () => {
  const occ = expandRecurrence(MON(9), MON(10), { freq: 'weekly', count: 99 }, { maxOccurrences: 5 });
  assert.equal(occ.length, 5);
});

test('deriveTimes: เตือนก่อน 15 นาที, เส้นตาย Check-in หลังเริ่ม 15 นาที', () => {
  const t = deriveTimes(MON(9), S);
  assert.equal(t.remindAt.getTime(), MON(8, 45).getTime());
  assert.equal(t.checkInDeadline.getTime(), MON(9, 15).getTime());
  assert.equal(deriveTimes(MON(9), { ...S, checkInRequired: false }).checkInDeadline, null);
});
