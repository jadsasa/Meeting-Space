// ตัวช่วยตั้งค่าครั้งแรก: เพิ่มอุปกรณ์ชุดมาตรฐาน + ห้องจากเทมเพลต + ชุดกฎการจอง ในครั้งเดียว
import { fail, str, int, bool } from '../http.js';
import { newId, now, auditStmt, requireAdmin, getCompany } from '../db.js';
import { PLANS, DEFAULT_PLAN } from '../config.js';
import { updateSettings } from './admin.js';

const planOf = (key) => PLANS[key] || PLANS[DEFAULT_PLAN];
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;
const norm = (s) => String(s).trim().toLowerCase().replace(/\s+/g, ' ');

/** จำนวนห้อง/อุปกรณ์ปัจจุบันและโควตาตามแพ็กเกจ */
export async function setupStatus(ctx) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const company = await getCompany(db, actor.companyId);
  const plan = planOf(company.plan);
  const { rooms } = await db.prepare('SELECT COUNT(*) AS rooms FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
  const { equipment } = await db.prepare('SELECT COUNT(*) AS equipment FROM equipment WHERE company_id = ? AND active = 1').bind(actor.companyId).first();
  return { rooms, equipment, planLabel: plan.label, maxRooms: plan.maxRooms, roomsLeft: Math.max(0, plan.maxRooms - rooms) };
}

/**
 * data: {
 *   equipment: [{ key, name, description?, quantity?, portable? }],   // ชื่อซ้ำกับที่มีอยู่จะใช้รายการเดิม
 *   rooms: [{ name, capacity, location?, description?, equipmentKeys: [key], requiresApproval?, color? }],
 *   settings?: { ...ค่ากฎการจอง }                                       // ตรวจด้วย updateSettings เดิม
 * }
 */
export async function applySetup(ctx, data) {
  const actor = requireAdmin(ctx);
  const db = ctx.db;
  const eqIn = Array.isArray(data.equipment) ? data.equipment : [];
  const roomsIn = Array.isArray(data.rooms) ? data.rooms : [];
  if (eqIn.length > 60) fail('invalid-argument', 'เพิ่มอุปกรณ์ได้ครั้งละไม่เกิน 60 รายการ');
  if (roomsIn.length > 50) fail('invalid-argument', 'เพิ่มห้องได้ครั้งละไม่เกิน 50 ห้อง');
  if (!eqIn.length && !roomsIn.length && !data.settings) fail('invalid-argument', 'ยังไม่ได้เลือกสิ่งที่จะเพิ่ม');

  const status = await setupStatus(ctx);
  if (roomsIn.length > status.roomsLeft) {
    fail('resource-exhausted', `แพ็กเกจ ${status.planLabel} เพิ่มห้องได้อีก ${status.roomsLeft} ห้อง (เลือกไว้ ${roomsIn.length} ห้อง) — เจ้าของบริษัทอัปเกรดแพ็กเกจได้ที่เมนู "บริษัทและแพ็กเกจ"`);
  }

  // ตรวจข้อมูลทั้งหมดก่อนบันทึก (ทั้งชุดสำเร็จหรือไม่บันทึกเลย)
  const { results: existing } = await db.prepare('SELECT id, name FROM equipment WHERE company_id = ? AND active = 1').bind(actor.companyId).all();
  const byName = new Map(existing.map((e) => [norm(e.name), e.id]));
  const keyToId = new Map();
  const newEq = [];
  for (const [i, e] of eqIn.entries()) {
    const key = str(e.key, `รหัสอุปกรณ์ลำดับที่ ${i + 1}`, { min: 1, max: 40, required: true });
    const name = str(e.name, 'ชื่ออุปกรณ์', { min: 1, max: 80, required: true });
    const found = byName.get(norm(name));
    if (found) { keyToId.set(key, found); continue; }
    const id = newId();
    byName.set(norm(name), id);
    keyToId.set(key, id);
    newEq.push({
      id, name,
      description: str(e.description, 'รายละเอียดอุปกรณ์', { max: 300 }),
      quantity: int(e.quantity, `จำนวน ${name}`, { min: 0, max: 10000, fallback: 1 }),
      portable: bool(e.portable, false),
    });
  }
  const { results: roomNames } = await db.prepare('SELECT name FROM rooms WHERE company_id = ? AND active = 1').bind(actor.companyId).all();
  const usedNames = new Set(roomNames.map((r) => norm(r.name)));
  const newRooms = roomsIn.map((r, i) => {
    const name = str(r.name, `ชื่อห้องลำดับที่ ${i + 1}`, { min: 1, max: 80, required: true });
    if (usedNames.has(norm(name))) fail('already-exists', `มีห้องชื่อ "${name}" อยู่แล้ว กรุณาเปลี่ยนชื่อ`);
    usedNames.add(norm(name));
    const keys = Array.isArray(r.equipmentKeys) ? r.equipmentKeys : [];
    const equipmentIds = [...new Set(keys.map((k) => keyToId.get(String(k))).filter(Boolean))];
    return {
      id: newId(), name,
      capacity: int(r.capacity, `ความจุ ${name}`, { min: 1, max: 1000 }),
      location: str(r.location, `ชั้น/สถานที่ ${name}`, { max: 120 }),
      description: str(r.description, `รายละเอียด ${name}`, { max: 500 }),
      equipmentIds,
      requiresApproval: bool(r.requiresApproval, false),
      color: COLOR_RE.test(r.color || '') ? r.color : '#2563eb',
      sortOrder: status.rooms + i,
    };
  });

  // กฎการจอง: บันทึกก่อน (ถ้าค่าผิด updateSettings จะแจ้งก่อนเพิ่มห้อง/อุปกรณ์)
  let settings = null;
  if (data.settings && typeof data.settings === 'object') settings = (await updateSettings(ctx, data.settings)).settings;
  const t = now();
  const stmts = [
    ...newEq.map((e) => db.prepare(`INSERT INTO equipment (id, company_id, name, description, quantity, portable, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`).bind(e.id, actor.companyId, e.name, e.description, e.quantity, e.portable ? 1 : 0, t, t)),
    ...newRooms.map((r) => db.prepare(`INSERT INTO rooms (id, company_id, name, capacity, location, description, equipment_ids, requires_approval, color, image_url, sort_order, active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, 1, ?, ?)`).bind(r.id, actor.companyId, r.name, r.capacity, r.location, r.description,
      JSON.stringify(r.equipmentIds), r.requiresApproval ? 1 : 0, r.color, r.sortOrder, t, t)),
  ];
  if (stmts.length) {
    stmts.push(auditStmt(db, actor.companyId, actor, 'setup.apply', `companies/${actor.companyId}`, {
      equipment: newEq.map((e) => e.name), rooms: newRooms.map((r) => r.name),
    }));
    await db.batch(stmts);
  }
  return {
    equipmentAdded: newEq.length,
    equipmentReused: eqIn.length - newEq.length,
    roomsAdded: newRooms.length,
    rooms: newRooms.map((r) => ({ id: r.id, name: r.name })),
    settings,
  };
}
