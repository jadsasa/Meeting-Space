// ทดสอบ Firestore Security Rules กับ Emulator
// รัน: firebase emulators:exec --only firestore "npm --prefix functions test"
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { initializeTestEnvironment, assertFails, assertSucceeds } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, getDocs, collection, deleteDoc } from 'firebase/firestore';

const hasEmulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
const opts = { skip: hasEmulator ? false : 'ต้องรันผ่าน firebase emulators:exec (ไม่พบ FIRESTORE_EMULATOR_HOST)' };

let env;
const A = 'companyA';
const B = 'companyB';

before(async () => {
  if (!hasEmulator) return;
  env = await initializeTestEnvironment({
    projectId: 'demo-meeting-space-rules',
    firestore: { rules: readFileSync(fileURLToPath(new URL('../../firestore.rules', import.meta.url)), 'utf8') },
  });
  await env.withSecurityRulesDisabled(async (ctx) => {
    const db = ctx.firestore();
    for (const c of [A, B]) {
      await setDoc(doc(db, 'companies', c), { name: c });
      await setDoc(doc(db, `companies/${c}/rooms/r1`), { name: 'ห้อง 1' });
      await setDoc(doc(db, `companies/${c}/bookings/b1`), { title: 'ประชุม' });
      await setDoc(doc(db, `companies/${c}/bookingSlots/r1_2026-01-01T01:00:00.000Z`), { bookingId: 'b1' });
      await setDoc(doc(db, `companies/${c}/auditLogs/l1`), { action: 'x' });
      await setDoc(doc(db, `companies/${c}/users/u1`), { role: 'user' });
      await setDoc(doc(db, `companies/${c}/invites/CODE`), { role: 'user' });
    }
    await setDoc(doc(db, 'inviteCodes/CODE'), { companyId: A });
  });
});

after(async () => { if (env) await env.cleanup(); });

const user = () => env.authenticatedContext('u1', { companyId: A, role: 'user' }).firestore();
const admin = () => env.authenticatedContext('a1', { companyId: A, role: 'admin' }).firestore();
const owner = () => env.authenticatedContext('o1', { companyId: A, role: 'company' }).firestore();
const outsider = () => env.authenticatedContext('x1', {}).firestore();
const anon = () => env.unauthenticatedContext().firestore();

test('ผู้ไม่ได้ล็อกอิน อ่านอะไรไม่ได้', opts, async () => {
  await assertFails(getDoc(doc(anon(), 'companies', A)));
  await assertFails(getDocs(collection(anon(), `companies/${A}/bookings`)));
});

test('ผู้ใช้ที่ยังไม่มีบริษัท อ่านข้อมูลบริษัทไม่ได้', opts, async () => {
  await assertFails(getDoc(doc(outsider(), 'companies', A)));
});

test('สมาชิกอ่านข้อมูลบริษัทตัวเองได้', opts, async () => {
  const db = user();
  await assertSucceeds(getDoc(doc(db, 'companies', A)));
  await assertSucceeds(getDocs(collection(db, `companies/${A}/rooms`)));
  await assertSucceeds(getDocs(collection(db, `companies/${A}/bookings`)));
  await assertSucceeds(getDocs(collection(db, `companies/${A}/bookingSlots`)));
  await assertSucceeds(getDocs(collection(db, `companies/${A}/users`)));
});

test('แยกข้อมูลข้ามบริษัท (tenant isolation)', opts, async () => {
  for (const db of [user(), admin(), owner()]) {
    await assertFails(getDoc(doc(db, 'companies', B)));
    await assertFails(getDocs(collection(db, `companies/${B}/bookings`)));
    await assertFails(getDocs(collection(db, `companies/${B}/rooms`)));
  }
});

test('client เขียน bookings / bookingSlots ตรงไม่ได้ (แม้เป็น Admin)', opts, async () => {
  for (const db of [user(), admin(), owner()]) {
    await assertFails(setDoc(doc(db, `companies/${A}/bookings/new`), { title: 'x' }));
    await assertFails(setDoc(doc(db, `companies/${A}/bookingSlots/r1_2026-01-02T01:00:00.000Z`), { bookingId: 'x' }));
    await assertFails(deleteDoc(doc(db, `companies/${A}/bookingSlots/r1_2026-01-01T01:00:00.000Z`)));
  }
});

test('client เขียนห้อง/ตั้งค่า/สมาชิกตรงไม่ได้ (ต้องผ่าน Cloud Functions)', opts, async () => {
  const db = owner();
  await assertFails(setDoc(doc(db, `companies/${A}/rooms/r2`), { name: 'x' }));
  await assertFails(setDoc(doc(db, `companies/${A}/settings/general`), { maxAdvanceDays: 999 }));
  await assertFails(setDoc(doc(db, `companies/${A}/users/u1`), { role: 'admin' }));
});

test('audit log และคำเชิญ อ่านได้เฉพาะ Admin', opts, async () => {
  await assertFails(getDocs(collection(user(), `companies/${A}/auditLogs`)));
  await assertFails(getDocs(collection(user(), `companies/${A}/invites`)));
  await assertSucceeds(getDocs(collection(admin(), `companies/${A}/auditLogs`)));
  await assertSucceeds(getDocs(collection(owner(), `companies/${A}/invites`)));
});

test('inviteCodes ปิดสนิท', opts, async () => {
  await assertFails(getDoc(doc(owner(), 'inviteCodes/CODE')));
  assert.ok(true);
});
