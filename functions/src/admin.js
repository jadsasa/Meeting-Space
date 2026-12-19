// Module 3: จัดการห้อง อุปกรณ์ และกฎการจอง (Admin)
import {
  db, FieldValue, Timestamp, callable, fail, requireAdmin, companyRef, col, audit,
  str, int, bool, idList, getSettings,
} from './common.js';
import { PLANS, DEFAULT_PLAN, SETTINGS_LIMITS, SLOT_MINUTES, DEFAULT_SETTINGS } from './config.js';

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;

function optionalId(value, field) {
  if (value === undefined || value === null || value === '') return null;
  if (typeof value !== 'string' || !ID_RE.test(value)) fail('invalid-argument', `${field}ไม่ถูกต้อง`);
  return value;
}

/** สร้าง/แก้ไขห้องประชุม */
export const upsertRoom = callable(async (request) => {
  const actor = requireAdmin(request);
  const d = request.data || {};
  const roomId = optionalId(d.id, 'รหัสห้อง');
  const imagePath = str(d.imagePath, 'รูปห้อง', { max: 300 });
  if (imagePath && !imagePath.startsWith(`companies/${actor.companyId}/rooms/`)) fail('invalid-argument', 'ที่อยู่รูปห้องไม่ถูกต้อง');

  const data = {
    name: str(d.name, 'ชื่อห้อง', { min: 1, max: 80, required: true }),
    capacity: int(d.capacity, 'ความจุ', { min: 1, max: 1000 }),
    location: str(d.location, 'สถานที่/ชั้น', { max: 120 }),
    description: str(d.description, 'รายละเอียด', { max: 500 }),
    equipmentIds: idList(d.equipmentIds, 'อุปกรณ์'),
    requiresApproval: bool(d.requiresApproval, false),
    color: COLOR_RE.test(d.color || '') ? d.color : '#2563eb',
    imagePath,
    imageUrl: str(d.imageUrl, 'URL รูปห้อง', { max: 1000 }),
    sortOrder: int(d.sortOrder, 'ลำดับ', { min: 0, max: 9999, fallback: 0 }),
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actor.uid,
  };
  if (data.imageUrl && !/^https:\/\//.test(data.imageUrl)) fail('invalid-argument', 'URL รูปห้องไม่ถูกต้อง');

  // อุปกรณ์ที่อ้างถึงต้องมีอยู่จริงในบริษัท
  if (data.equipmentIds.length) {
    const refs = data.equipmentIds.map((id) => col(actor.companyId, 'equipment').doc(id));
    const snaps = await db.getAll(...refs);
    const missing = snaps.filter((s) => !s.exists);
    if (missing.length) fail('invalid-argument', 'มีอุปกรณ์บางรายการที่ไม่พบในระบบ');
  }

  const rooms = col(actor.companyId, 'rooms');
  if (!roomId) {
    const [company, activeCount] = await Promise.all([
      companyRef(actor.companyId).get(),
      rooms.where('active', '==', true).count().get(),
    ]);
    const plan = PLANS[company.get('plan')] || PLANS[DEFAULT_PLAN];
    if (activeCount.data().count >= plan.maxRooms) {
      fail('resource-exhausted', `จำนวนห้องครบตามแพ็กเกจ ${plan.label} (${plan.maxRooms} ห้อง) แล้ว — เจ้าของบริษัทอัปเกรดแพ็กเกจได้ที่เมนู "บริษัทและแพ็กเกจ"`);
    }
    const ref = rooms.doc();
    await ref.set({ ...data, active: true, createdAt: FieldValue.serverTimestamp(), createdBy: actor.uid });
    await audit(actor.companyId, actor, 'room.create', `rooms/${ref.id}`, { name: data.name });
    return { id: ref.id };
  }

  const ref = rooms.doc(roomId);
  const before = await ref.get();
  if (!before.exists) fail('not-found', 'ไม่พบห้องนี้');
  await ref.update(data);

  // เปลี่ยนชื่อห้อง → อัปเดตชื่อที่เก็บซ้ำไว้ในการจองที่ยังไม่ถึงเวลา
  if (before.get('name') !== data.name) {
    const future = await col(actor.companyId, 'bookings')
      .where('roomId', '==', roomId).where('start', '>=', Timestamp.now()).limit(450).get();
    if (!future.empty) {
      const batch = db.batch();
      future.docs.forEach((doc) => batch.update(doc.ref, { roomName: data.name }));
      await batch.commit();
    }
  }
  await audit(actor.companyId, actor, 'room.update', `rooms/${roomId}`, { name: data.name, requiresApproval: data.requiresApproval });
  return { id: roomId };
});

/** เปิด/ปิดใช้งานห้อง (ไม่ลบจริง เพื่อเก็บประวัติการจองไว้ในรายงาน) */
export const setRoomActive = callable(async (request) => {
  const actor = requireAdmin(request);
  const roomId = optionalId(request.data?.id, 'รหัสห้อง');
  if (!roomId) fail('invalid-argument', 'กรุณาระบุห้อง');
  const active = request.data?.active === true;
  const ref = col(actor.companyId, 'rooms').doc(roomId);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'ไม่พบห้องนี้');

  if (active && !snap.get('active')) {
    const [company, activeCount] = await Promise.all([
      companyRef(actor.companyId).get(),
      col(actor.companyId, 'rooms').where('active', '==', true).count().get(),
    ]);
    const plan = PLANS[company.get('plan')] || PLANS[DEFAULT_PLAN];
    if (activeCount.data().count >= plan.maxRooms) fail('resource-exhausted', `จำนวนห้องครบตามแพ็กเกจ ${plan.label} แล้ว`);
  }
  let futureCount = 0;
  if (!active) {
    futureCount = (await col(actor.companyId, 'bookings').where('roomId', '==', roomId)
      .where('status', 'in', ['approved', 'pending']).where('start', '>=', Timestamp.now()).count().get()).data().count;
  }
  await ref.update({ active, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
  await audit(actor.companyId, actor, active ? 'room.activate' : 'room.deactivate', `rooms/${roomId}`, { name: snap.get('name'), futureBookings: futureCount });
  return { ok: true, futureBookings: futureCount };
});

/** สร้าง/แก้ไขอุปกรณ์ */
export const upsertEquipment = callable(async (request) => {
  const actor = requireAdmin(request);
  const d = request.data || {};
  const id = optionalId(d.id, 'รหัสอุปกรณ์');
  const data = {
    name: str(d.name, 'ชื่ออุปกรณ์', { min: 1, max: 80, required: true }),
    description: str(d.description, 'รายละเอียด', { max: 300 }),
    quantity: int(d.quantity, 'จำนวน', { min: 0, max: 10000, fallback: 1 }),
    portable: bool(d.portable, false), // อุปกรณ์เคลื่อนย้ายได้ (ขอยืมแนบการจองได้ทุกห้อง)
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: actor.uid,
  };
  const coll = col(actor.companyId, 'equipment');
  if (!id) {
    const ref = coll.doc();
    await ref.set({ ...data, active: true, createdAt: FieldValue.serverTimestamp() });
    await audit(actor.companyId, actor, 'equipment.create', `equipment/${ref.id}`, { name: data.name });
    return { id: ref.id };
  }
  const ref = coll.doc(id);
  if (!(await ref.get()).exists) fail('not-found', 'ไม่พบอุปกรณ์นี้');
  await ref.update(data);
  await audit(actor.companyId, actor, 'equipment.update', `equipment/${id}`, { name: data.name });
  return { id };
});

export const setEquipmentActive = callable(async (request) => {
  const actor = requireAdmin(request);
  const id = optionalId(request.data?.id, 'รหัสอุปกรณ์');
  if (!id) fail('invalid-argument', 'กรุณาระบุอุปกรณ์');
  const active = request.data?.active === true;
  const ref = col(actor.companyId, 'equipment').doc(id);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'ไม่พบอุปกรณ์นี้');
  await ref.update({ active, updatedAt: FieldValue.serverTimestamp() });
  await audit(actor.companyId, actor, active ? 'equipment.activate' : 'equipment.deactivate', `equipment/${id}`, { name: snap.get('name') });
  return { ok: true };
});

const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
function hhmm(value, field) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail('invalid-argument', `${field}ต้องอยู่ในรูปแบบ HH:MM`);
  if (toMin(value) % SLOT_MINUTES !== 0) fail('invalid-argument', `${field}ต้องลงตัวทุก ${SLOT_MINUTES} นาที`);
  return value;
}

/** แก้กฎการจองของบริษัท */
export const updateSettings = callable(async (request) => {
  const actor = requireAdmin(request);
  const d = request.data || {};
  const current = await getSettings(actor.companyId);
  const next = { ...current };

  for (const [key, [min, max]] of Object.entries(SETTINGS_LIMITS)) {
    if (d[key] !== undefined) next[key] = int(d[key], `ค่า ${key}`, { min, max });
  }
  for (const key of ['checkInRequired', 'allowUserEditAfterApproval', 'notifyAdminsOnPending']) {
    if (d[key] !== undefined) next[key] = bool(d[key], DEFAULT_SETTINGS[key]);
  }
  if (d.businessStart !== undefined) next.businessStart = hhmm(d.businessStart, 'เวลาเริ่มทำการ');
  if (d.businessEnd !== undefined) next.businessEnd = hhmm(d.businessEnd, 'เวลาปิดทำการ');
  if (d.workingDays !== undefined) {
    if (!Array.isArray(d.workingDays) || !d.workingDays.length) fail('invalid-argument', 'ต้องเลือกวันทำการอย่างน้อย 1 วัน');
    next.workingDays = [...new Set(d.workingDays.map((x) => int(x, 'วันทำการ', { min: 0, max: 6 })))].sort();
  }

  if (toMin(next.businessStart) >= toMin(next.businessEnd)) fail('invalid-argument', 'เวลาเริ่มทำการต้องก่อนเวลาปิดทำการ');
  if (next.minDurationMinutes > next.maxDurationMinutes) fail('invalid-argument', 'ระยะเวลาจองขั้นต่ำต้องไม่มากกว่าสูงสุด');
  for (const key of ['minDurationMinutes', 'maxDurationMinutes']) {
    if (next[key] % SLOT_MINUTES !== 0) fail('invalid-argument', `ระยะเวลาจองต้องลงตัวทุก ${SLOT_MINUTES} นาที`);
  }
  if (next.maxRecurringAdvanceDays < next.maxAdvanceDays) next.maxRecurringAdvanceDays = next.maxAdvanceDays;

  const changed = Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k]));
  await col(actor.companyId, 'settings').doc('general').set({ ...next, updatedAt: FieldValue.serverTimestamp(), updatedBy: actor.uid });
  await audit(actor.companyId, actor, 'settings.update', 'settings/general', Object.fromEntries(changed.map((k) => [k, next[k]])));
  return { settings: next };
});
