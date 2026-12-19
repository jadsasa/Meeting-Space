// ห้องประชุม อุปกรณ์ กฎการจอง และรายชื่อสมาชิก
import { fail, str, int, bool, id as idField, idList } from '../http.js';
import {
  newId, now, getCompany, getSettings, auditStmt, audit, requireMember, requireAdmin,
  toRoom, toEquipment, toMember, placeholders,
} from '../db.js';
import { PLANS, DEFAULT_PLAN, SETTINGS_LIMITS, SLOT_MINUTES, DEFAULT_SETTINGS } from '../config.js';

const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const planOf = (key) => PLANS[key] || PLANS[DEFAULT_PLAN];

// ---------- อ่าน (สมาชิกทุกคน) ----------
export async function listRooms(ctx) {
  const m = requireMember(ctx);
  const { results } = await ctx.db.prepare('SELECT * FROM rooms WHERE company_id = ? ORDER BY sort_order, name').bind(m.companyId).all();
  return { rooms: results.map(toRoom) };
}

export async function listEquipment(ctx) {
  const m = requireMember(ctx);
  const { results } = await ctx.db.prepare('SELECT * FROM equipment WHERE company_id = ? ORDER BY name').bind(m.companyId).all();
  return { equipment: results.map(toEquipment) };
}

/** รายชื่อสมาชิก (ใช้เลือกผู้เข้าร่วมประชุม) */
export async function listUsers(ctx) {
  const m = requireMember(ctx);
  const { results } = await ctx.db.prepare('SELECT * FROM members WHERE company_id = ? ORDER BY display_name').bind(m.companyId).all();
  return { users: results.map(toMember) };
}

export async function getSettingsFor(ctx) {
  const m = requireMember(ctx);
  return { settings: await getSettings(ctx.db, m.companyId) };
}

// ---------- ห้อง ----------
export async function upsertRoom(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const roomId = idField(data.id, 'รหัสห้อง', false);
  const imageUrl = str(data.imageUrl, 'ลิงก์รูปห้อง', { max: 1000 });
  if (imageUrl && !/^https:\/\//.test(imageUrl)) fail('invalid-argument', 'ลิงก์รูปห้องต้องขึ้นต้นด้วย https://');
  const r = {
    name: str(data.name, 'ชื่อห้อง', { min: 1, max: 80, required: true }),
    capacity: int(data.capacity, 'ความจุ', { min: 1, max: 1000 }),
    location: str(data.location, 'สถานที่/ชั้น', { max: 120 }),
    description: str(data.description, 'รายละเอียด', { max: 500 }),
    equipmentIds: idList(data.equipmentIds, 'อุปกรณ์'),
    requiresApproval: bool(data.requiresApproval, false),
    color: COLOR_RE.test(data.color || '') ? data.color : '#2563eb',
    sortOrder: int(data.sortOrder, 'ลำดับ', { min: 0, max: 9999, fallback: 0 }),
  };
  if (r.equipmentIds.length) {
    const { n } = await db.prepare(`SELECT COUNT(*) AS n FROM equipment WHERE company_id = ? AND id IN (${placeholders(r.equipmentIds.length)})`)
      .bind(actor.companyId, ...r.equipmentIds).first();
    if (n !== r.equipmentIds.length) fail('invalid-argument', 'มีอุปกรณ์บางรายการที่ไม่พบในระบบ');
  }
  const t = now();
  if (!roomId) {
    const company = await getCompany(db, actor.companyId);
    const plan = planOf(company.plan);
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
    if (n >= plan.maxRooms) fail('resource-exhausted', `จำนวนห้องครบตามแพ็กเกจ ${plan.label} (${plan.maxRooms} ห้อง) แล้ว — เจ้าของบริษัทอัปเกรดแพ็กเกจได้ที่เมนู "บริษัทและแพ็กเกจ"`);
    const newRoomId = newId();
    await db.batch([
      db.prepare(`INSERT INTO rooms (id, company_id, name, capacity, location, description, equipment_ids, requires_approval, color, image_url, sort_order, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`).bind(newRoomId, actor.companyId, r.name, r.capacity, r.location, r.description,
        JSON.stringify(r.equipmentIds), r.requiresApproval ? 1 : 0, r.color, imageUrl, r.sortOrder, t, t),
      auditStmt(db, actor.companyId, actor, 'room.create', `rooms/${newRoomId}`, { name: r.name }),
    ]);
    return { id: newRoomId };
  }
  const before = await db.prepare('SELECT name FROM rooms WHERE id = ? AND company_id = ?').bind(roomId, actor.companyId).first();
  if (!before) fail('not-found', 'ไม่พบห้องนี้');
  const stmts = [
    db.prepare(`UPDATE rooms SET name = ?, capacity = ?, location = ?, description = ?, equipment_ids = ?, requires_approval = ?,
      color = ?, image_url = ?, sort_order = ?, updated_at = ? WHERE id = ?`).bind(r.name, r.capacity, r.location, r.description,
      JSON.stringify(r.equipmentIds), r.requiresApproval ? 1 : 0, r.color, imageUrl, r.sortOrder, t, roomId),
    auditStmt(db, actor.companyId, actor, 'room.update', `rooms/${roomId}`, { name: r.name, requiresApproval: r.requiresApproval }),
  ];
  // ชื่อ/สีห้องที่เก็บซ้ำในการจองที่ยังไม่ถึงเวลา
  stmts.push(db.prepare('UPDATE bookings SET room_name = ?, room_color = ? WHERE room_id = ? AND start >= ?').bind(r.name, r.color, roomId, t));
  await db.batch(stmts);
  return { id: roomId };
}

export async function setRoomActive(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const roomId = idField(data.id, 'ห้อง');
  const active = data.active === true;
  const room = await db.prepare('SELECT * FROM rooms WHERE id = ? AND company_id = ?').bind(roomId, actor.companyId).first();
  if (!room) fail('not-found', 'ไม่พบห้องนี้');
  if (active && !room.active) {
    const company = await getCompany(db, actor.companyId);
    const { n } = await db.prepare('SELECT COUNT(*) AS n FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
    if (n >= planOf(company.plan).maxRooms) fail('resource-exhausted', `จำนวนห้องครบตามแพ็กเกจ ${planOf(company.plan).label} แล้ว`);
  }
  let futureBookings = 0;
  if (!active) {
    futureBookings = (await db.prepare("SELECT COUNT(*) AS n FROM bookings WHERE room_id = ? AND status IN ('approved','pending') AND start >= ?")
      .bind(roomId, now()).first()).n;
  }
  await db.batch([
    db.prepare('UPDATE rooms SET active = ?, updated_at = ? WHERE id = ?').bind(active ? 1 : 0, now(), roomId),
    auditStmt(db, actor.companyId, actor, active ? 'room.activate' : 'room.deactivate', `rooms/${roomId}`, { name: room.name, futureBookings }),
  ]);
  return { ok: true, futureBookings };
}

// ---------- อุปกรณ์ ----------
export async function upsertEquipment(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const eqId = idField(data.id, 'รหัสอุปกรณ์', false);
  const e = {
    name: str(data.name, 'ชื่ออุปกรณ์', { min: 1, max: 80, required: true }),
    description: str(data.description, 'รายละเอียด', { max: 300 }),
    quantity: int(data.quantity, 'จำนวน', { min: 0, max: 10000, fallback: 1 }),
    portable: bool(data.portable, false),
  };
  const t = now();
  if (!eqId) {
    const newEqId = newId();
    await db.batch([
      db.prepare(`INSERT INTO equipment (id, company_id, name, description, quantity, portable, active, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`).bind(newEqId, actor.companyId, e.name, e.description, e.quantity, e.portable ? 1 : 0, t, t),
      auditStmt(db, actor.companyId, actor, 'equipment.create', `equipment/${newEqId}`, { name: e.name }),
    ]);
    return { id: newEqId };
  }
  const res = await db.prepare('UPDATE equipment SET name = ?, description = ?, quantity = ?, portable = ?, updated_at = ? WHERE id = ? AND company_id = ?')
    .bind(e.name, e.description, e.quantity, e.portable ? 1 : 0, t, eqId, actor.companyId).run();
  if (!res.meta.changes) fail('not-found', 'ไม่พบอุปกรณ์นี้');
  await audit(db, actor.companyId, actor, 'equipment.update', `equipment/${eqId}`, { name: e.name });
  return { id: eqId };
}

export async function setEquipmentActive(ctx, data) {
  const actor = requireAdmin(ctx);
  const eqId = idField(data.id, 'อุปกรณ์');
  const active = data.active === true;
  const row = await ctx.db.prepare('SELECT name FROM equipment WHERE id = ? AND company_id = ?').bind(eqId, actor.companyId).first();
  if (!row) fail('not-found', 'ไม่พบอุปกรณ์นี้');
  await ctx.db.batch([
    ctx.db.prepare('UPDATE equipment SET active = ?, updated_at = ? WHERE id = ?').bind(active ? 1 : 0, now(), eqId),
    auditStmt(ctx.db, actor.companyId, actor, active ? 'equipment.activate' : 'equipment.deactivate', `equipment/${eqId}`, { name: row.name }),
  ]);
  return { ok: true };
}

// ---------- กฎการจอง ----------
const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
function hhmm(value, field) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) fail('invalid-argument', `${field}ต้องอยู่ในรูปแบบ HH:MM`);
  if (toMin(value) % SLOT_MINUTES !== 0) fail('invalid-argument', `${field}ต้องลงตัวทุก ${SLOT_MINUTES} นาที`);
  return value;
}

export async function updateSettings(ctx, data) {
  const actor = requireAdmin(ctx);
  const current = await getSettings(ctx.db, actor.companyId);
  const next = { ...current };
  for (const [key, [min, max]] of Object.entries(SETTINGS_LIMITS)) {
    if (data[key] !== undefined) next[key] = int(data[key], `ค่า ${key}`, { min, max });
  }
  for (const key of ['checkInRequired', 'allowUserEditAfterApproval', 'notifyAdminsOnPending']) {
    if (data[key] !== undefined) next[key] = bool(data[key], DEFAULT_SETTINGS[key]);
  }
  if (data.businessStart !== undefined) next.businessStart = hhmm(data.businessStart, 'เวลาเริ่มทำการ');
  if (data.businessEnd !== undefined) next.businessEnd = hhmm(data.businessEnd, 'เวลาปิดทำการ');
  if (data.workingDays !== undefined) {
    if (!Array.isArray(data.workingDays) || !data.workingDays.length) fail('invalid-argument', 'ต้องเลือกวันทำการอย่างน้อย 1 วัน');
    next.workingDays = [...new Set(data.workingDays.map((x) => int(x, 'วันทำการ', { min: 0, max: 6 })))].sort();
  }
  if (toMin(next.businessStart) >= toMin(next.businessEnd)) fail('invalid-argument', 'เวลาเริ่มทำการต้องก่อนเวลาปิดทำการ');
  if (next.minDurationMinutes > next.maxDurationMinutes) fail('invalid-argument', 'ระยะเวลาจองขั้นต่ำต้องไม่มากกว่าสูงสุด');
  for (const key of ['minDurationMinutes', 'maxDurationMinutes']) {
    if (next[key] % SLOT_MINUTES !== 0) fail('invalid-argument', `ระยะเวลาจองต้องลงตัวทุก ${SLOT_MINUTES} นาที`);
  }
  if (next.maxRecurringAdvanceDays < next.maxAdvanceDays) next.maxRecurringAdvanceDays = next.maxAdvanceDays;

  const changed = Object.fromEntries(Object.keys(next).filter((k) => JSON.stringify(next[k]) !== JSON.stringify(current[k])).map((k) => [k, next[k]]));
  await ctx.db.batch([
    ctx.db.prepare('UPDATE companies SET settings = ?, updated_at = ? WHERE id = ?').bind(JSON.stringify(next), now(), actor.companyId),
    auditStmt(ctx.db, actor.companyId, actor, 'settings.update', 'settings/general', changed),
  ]);
  return { settings: next };
}
