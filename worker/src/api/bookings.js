// การจอง — กันเวลาชนด้วยตาราง booking_slots (PRIMARY KEY room_id + slot_start)
//
// หลักการ: แบ่งเวลาเป็นช่องละ SLOT_MINUTES นาที แต่ละช่องคือ 1 แถวใน booking_slots
// 1) ตรวจช่องที่ถูกจองแล้วก่อน เพื่อรายงานช่วงที่ชนเป็นภาษาไทย
// 2) บันทึกการจอง + ทุกช่องใน db.batch() ซึ่งเป็น transaction เดียว (สำเร็จทั้งหมดหรือไม่บันทึกเลย)
//    ถ้ามีคนจองตัดหน้าระหว่างขั้น 1→2 PRIMARY KEY ซ้ำจะทำให้ batch ล้มทั้งชุด → แจ้ง "ห้องนี้ถูกจองในช่วงเวลานี้แล้ว"
// ยกเลิก/แก้ไข/ไม่อนุมัติ ลบหรือย้ายช่องใน batch เดียวกับการแก้การจองเสมอ
import { fail, str, idList, email as emailField, parseDate, id as idField } from '../http.js';
import {
  newId, now, isAdminRole, getSettings, auditStmt, requireMember, requireAdmin, requireApprover, toBooking, chunk, placeholders,
} from '../db.js';
import { slotStarts, validateWindow, expandRecurrence, deriveTimes, bkkParts, bkkDate, dateKey } from '../time.js';
import { notifyBookingEvent } from '../notify.js';

const ACTIVE = ['approved', 'pending'];
const MAX_SLOT_ROWS = 600;
export const CONFLICT_MESSAGE = 'ห้องนี้ถูกจองในช่วงเวลานี้แล้ว';

const fmtTh = (d) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
}).format(d);
const fmtTimeTh = (d) => new Intl.DateTimeFormat('th-TH', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
const rangeTh = (s, e) => `${fmtTh(s)}–${fmtTimeTh(e)} น.`;

function parseAttendees(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || value.length > 100) fail('invalid-argument', 'รายชื่อผู้เข้าร่วมไม่ถูกต้อง (สูงสุด 100 คน)');
  const seen = new Set();
  return value.map((a) => {
    const name = str(typeof a === 'string' ? a : a?.name, 'ชื่อผู้เข้าร่วม', { max: 100 });
    const mail = emailField(typeof a === 'string' ? '' : a?.email, 'อีเมลผู้เข้าร่วม');
    const uid = typeof a === 'object' && typeof a?.uid === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(a.uid) ? a.uid : null;
    if (!name && !mail) return null;
    const key = mail || name;
    if (seen.has(key)) return null;
    seen.add(key);
    return { name: name || mail, email: mail, uid };
  }).filter(Boolean);
}

function parseInput(data, { partial = false } = {}) {
  const out = {};
  if (!partial || data.roomId !== undefined) out.roomId = idField(data.roomId, 'ห้อง');
  if (!partial || data.start !== undefined || data.end !== undefined) {
    out.start = parseDate(data.start);
    out.end = parseDate(data.end);
    if (!out.start || !out.end) fail('invalid-argument', 'กรุณาระบุวันและเวลาให้ถูกต้อง');
  }
  if (!partial || data.title !== undefined) out.title = str(data.title, 'หัวข้อการประชุม', { min: 1, max: 150, required: true });
  if (!partial || data.attendees !== undefined) out.attendees = parseAttendees(data.attendees);
  if (!partial || data.equipmentIds !== undefined) out.equipmentIds = idList(data.equipmentIds, 'อุปกรณ์');
  if (!partial || data.note !== undefined) out.note = str(data.note, 'หมายเหตุ', { max: 1000 });
  if (!partial || data.meetingUrl !== undefined) out.meetingUrl = meetingUrlField(data.meetingUrl);
  return out;
}

/** ลิงก์ประชุมออนไลน์: ไม่บังคับ ต้องเป็น https:// และยาวไม่เกิน 500 ตัวอักษร */
export function meetingUrlField(value) {
  const raw = String(value ?? '').trim();
  if (!raw) return '';
  if (raw.length > 500) fail('invalid-argument', 'ลิงก์ประชุมออนไลน์ยาวเกินไป (ไม่เกิน 500 ตัวอักษร)');
  let u;
  try { u = new URL(raw); } catch { fail('invalid-argument', 'ลิงก์ประชุมออนไลน์ไม่ถูกต้อง — คัดลอกลิงก์เต็มที่ขึ้นต้นด้วย https://'); }
  if (u.protocol !== 'https:') fail('invalid-argument', 'ลิงก์ประชุมออนไลน์ต้องขึ้นต้นด้วย https://');
  return u.toString();
}

async function loadRoom(db, companyId, roomId) {
  const r = await db.prepare('SELECT * FROM rooms WHERE id = ? AND company_id = ?').bind(roomId, companyId).first();
  if (!r) fail('not-found', 'ไม่พบห้องประชุมนี้');
  if (!r.active) fail('failed-precondition', 'ห้องนี้ปิดใช้งานแล้ว');
  return { id: r.id, name: r.name, color: r.color, requiresApproval: !!r.requires_approval, equipmentIds: JSON.parse(r.equipment_ids || '[]') };
}

/** อุปกรณ์ที่ขอได้ = อุปกรณ์ประจำห้อง หรืออุปกรณ์เคลื่อนย้ายได้ที่เปิดใช้งาน */
async function resolveEquipment(db, companyId, room, ids) {
  if (!ids.length) return [];
  const { results } = await db.prepare(`SELECT id, name, portable, active FROM equipment WHERE company_id = ? AND id IN (${placeholders(ids.length)})`)
    .bind(companyId, ...ids).all();
  return ids.map((eid) => {
    const e = results.find((x) => x.id === eid);
    if (!e || !e.active) fail('invalid-argument', 'มีอุปกรณ์ที่ไม่พร้อมใช้งาน กรุณาเลือกใหม่');
    if (!e.portable && !room.equipmentIds.includes(eid)) fail('invalid-argument', `อุปกรณ์ "${e.name}" ไม่ได้อยู่ในห้องนี้`);
    return { id: e.id, name: e.name };
  });
}

/** ช่องที่ถูกจองแล้ว: Map<slot_start, booking_id> */
async function takenSlots(db, roomId, starts) {
  const taken = new Map();
  for (const part of chunk(starts, 90)) {
    const { results } = await db.prepare(`SELECT slot_start, booking_id FROM booking_slots WHERE room_id = ? AND slot_start IN (${placeholders(part.length)})`)
      .bind(roomId, ...part).all();
    for (const r of results) taken.set(r.slot_start, r.booking_id);
  }
  return taken;
}

function insertSlotStmts(db, companyId, roomId, bookingId, starts) {
  return chunk(starts, 24).map((part) => db.prepare(
    `INSERT INTO booking_slots (room_id, slot_start, company_id, booking_id) VALUES ${part.map(() => '(?, ?, ?, ?)').join(', ')}`,
  ).bind(...part.flatMap((s) => [roomId, s, companyId, bookingId])));
}

function timeFields(room, start, end, settings) {
  const { remindAt, checkInDeadline } = deriveTimes(start, settings);
  const p = bkkParts(start);
  return {
    room_id: room.id, room_name: room.name, room_color: room.color || '#2563eb',
    start: start.getTime(), end: end.getTime(), duration_minutes: Math.round((end - start) / 60_000),
    date_key: dateKey(start), start_hour: p.hh, weekday: p.dow, requires_approval: room.requiresApproval ? 1 : 0,
    remind_at: remindAt.getTime(), reminder_sent: 0, checked_in: 0, checked_in_at: null,
    check_in_deadline: checkInDeadline ? checkInDeadline.getTime() : null,
  };
}

function insertBookingStmt(db, row) {
  const cols = Object.keys(row);
  return db.prepare(`INSERT INTO bookings (${cols.map((c) => (c === 'end' ? '"end"' : c)).join(', ')}) VALUES (${placeholders(cols.length)})`)
    .bind(...cols.map((c) => row[c]));
}

const isUniqueViolation = (err) => /UNIQUE|PRIMARY KEY|constraint/i.test(String(err?.message || err));
const later = (ctx, promise) => ctx.waitUntil(promise.catch((err) => console.error('notify failed', String(err))));

async function loadBooking(db, companyId, bookingId) {
  const row = await db.prepare('SELECT * FROM bookings WHERE id = ? AND company_id = ?').bind(bookingId, companyId).first();
  if (!row) fail('not-found', 'ไม่พบการจองนี้');
  return row;
}

/** สร้างการจอง (รองรับจองซ้ำ รายวัน/สัปดาห์/เดือน) */
export async function createBooking(ctx, data) {
  const actor = requireMember(ctx);
  const db = ctx.db;
  const input = parseInput(data);
  const rec = data.recurrence;
  const isRecurring = Boolean(rec && rec.freq);
  if (isRecurring && !['daily', 'weekly', 'monthly'].includes(rec.freq)) fail('invalid-argument', 'รูปแบบการจองซ้ำไม่ถูกต้อง');
  if (isRecurring && !rec.count && !rec.until) fail('invalid-argument', 'กรุณาระบุจำนวนครั้ง หรือวันสิ้นสุดของการจองซ้ำ');
  const isAdmin = isAdminRole(actor.role);
  const nowDate = new Date();

  const [settings, room] = await Promise.all([getSettings(db, actor.companyId), loadRoom(db, actor.companyId, input.roomId)]);
  const equipment = await resolveEquipment(db, actor.companyId, room, input.equipmentIds);
  const occurrences = isRecurring
    ? expandRecurrence(input.start, input.end, rec, { maxOccurrences: settings.maxRecurringOccurrences, workingDays: settings.workingDays })
    : [{ start: input.start, end: input.end }];
  if (!occurrences.length) fail('invalid-argument', 'ไม่มีวันที่ตรงกับเงื่อนไขการจองซ้ำ');
  const slotsPer = occurrences.map((o) => slotStarts(o.start, o.end).map((d) => d.getTime()));
  if (slotsPer.flat().length > MAX_SLOT_ROWS) fail('invalid-argument', `การจองซ้ำชุดนี้ใหญ่เกินไป (${occurrences.length} ครั้ง) กรุณาลดจำนวนครั้งหรือระยะเวลา`);

  // ตรวจกฎธุรกิจทุกครั้ง (ไม่พึ่ง client)
  const problems = [];
  occurrences.forEach((o, i) => {
    const err = validateWindow({ start: o.start, end: o.end, now: nowDate, settings, recurring: isRecurring && i > 0 });
    if (err) problems.push({ index: i, start: o.start.toISOString(), end: o.end.toISOString(), when: rangeTh(o.start, o.end), reason: err });
  });
  if (problems.length && !isRecurring) fail('invalid-argument', problems[0].reason);

  // ตรวจเวลาชน
  const taken = await takenSlots(db, room.id, slotsPer.flat());
  occurrences.forEach((o, i) => {
    const hit = slotsPer[i].find((s) => taken.has(s));
    if (hit && !problems.some((p) => p.index === i)) {
      problems.push({ index: i, start: o.start.toISOString(), end: o.end.toISOString(), when: rangeTh(o.start, o.end), reason: CONFLICT_MESSAGE, conflictBookingId: taken.get(hit) });
    }
  });
  if (problems.length) {
    problems.sort((a, b) => a.index - b.index);
    if (!isRecurring) fail('already-exists', CONFLICT_MESSAGE, { conflicts: problems });
    const summary = problems.map((p) => `• ${p.when}: ${p.reason}`).join('\n');
    fail('already-exists', `จองซ้ำไม่สำเร็จ มี ${problems.length} จาก ${occurrences.length} ครั้งที่จองไม่ได้:\n${summary}`, { conflicts: problems, total: occurrences.length });
  }

  const status = room.requiresApproval && !isAdmin ? 'pending' : 'approved';
  const recurrenceId = isRecurring ? newId() : null;
  const t = now();
  const stmts = [];
  const created = [];
  occurrences.forEach((o, i) => {
    const bookingId = newId();
    const row = {
      id: bookingId, company_id: actor.companyId, ...timeFields(room, o.start, o.end, settings),
      user_id: actor.uid, user_name: actor.name || actor.email, user_email: actor.email,
      title: input.title, attendees: JSON.stringify(input.attendees), attendee_count: input.attendees.length,
      equipment_ids: JSON.stringify(equipment.map((e) => e.id)), equipment_names: JSON.stringify(equipment.map((e) => e.name)),
      note: input.note, meeting_url: input.meetingUrl, status,
      recurrence_id: recurrenceId,
      recurrence_rule: isRecurring ? JSON.stringify({ freq: rec.freq, interval: Number(rec.interval) || 1, count: rec.count || null, until: rec.until || null }) : null,
      occurrence_index: i, occurrence_total: occurrences.length,
      approved_by: status === 'approved' ? (room.requiresApproval ? actor.uid : 'auto') : null,
      approved_at: status === 'approved' ? t : null,
      created_at: t, updated_at: t,
    };
    stmts.push(insertBookingStmt(db, row), ...insertSlotStmts(db, actor.companyId, room.id, bookingId, slotsPer[i]));
    created.push(toBooking(row));
  });
  stmts.push(auditStmt(db, actor.companyId, actor, isRecurring ? 'booking.createSeries' : 'booking.create', `bookings/${created[0].id}`, {
    roomName: room.name, title: input.title, status, count: created.length, recurrenceId,
    start: occurrences[0].start.toISOString(), end: occurrences[0].end.toISOString(),
  }));

  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) fail('already-exists', CONFLICT_MESSAGE, { conflicts: [{ when: rangeTh(occurrences[0].start, occurrences[0].end), reason: `${CONFLICT_MESSAGE} (มีผู้จองตัดหน้าเมื่อสักครู่)` }] });
    throw err;
  }
  later(ctx, notifyBookingEvent(ctx.env, status === 'pending' ? 'pending' : 'created', actor.companyId, created, actor));
  return { ids: created.map((b) => b.id), status, recurrenceId, count: created.length };
}

function assertCanModify(actor, row) {
  const isAdmin = isAdminRole(actor.role);
  if (row.user_id !== actor.uid && !isAdmin) fail('permission-denied', 'แก้ไขหรือยกเลิกได้เฉพาะการจองของตัวเอง');
  if (!ACTIVE.includes(row.status)) fail('failed-precondition', 'การจองนี้ถูกยกเลิกหรือสิ้นสุดแล้ว');
  return { isAdmin };
}

/** แก้ไขการจอง (ครั้งเดียว) — ย้ายช่องเวลาใน batch เดียวกัน */
export async function updateBooking(ctx, data) {
  const actor = requireMember(ctx);
  const db = ctx.db;
  const bookingId = idField(data.bookingId, 'การจอง');
  const input = parseInput(data, { partial: true });
  const old = await loadBooking(db, actor.companyId, bookingId);
  const settings = await getSettings(db, actor.companyId);
  const { isAdmin } = assertCanModify(actor, old);
  if (old.start <= now()) fail('failed-precondition', 'การประชุมเริ่มไปแล้ว ไม่สามารถแก้ไขได้');
  if (!isAdmin && old.status === 'approved' && old.requires_approval && !settings.allowUserEditAfterApproval) {
    fail('permission-denied', 'การจองที่อนุมัติแล้วแก้ไขไม่ได้ กรุณายกเลิกแล้วจองใหม่ หรือติดต่อผู้ดูแล');
  }
  const roomId = input.roomId ?? old.room_id;
  const start = input.start ?? new Date(old.start);
  const end = input.end ?? new Date(old.end);
  const room = await loadRoom(db, actor.companyId, roomId);
  // ไม่ส่งรายการอุปกรณ์มา: ห้องเดิมใช้ของเดิม, ย้ายห้องให้ล้าง (อุปกรณ์ประจำห้องเดิมใช้กับห้องใหม่ไม่ได้)
  const equipment = await resolveEquipment(db, actor.companyId, room, input.equipmentIds ?? (roomId === old.room_id ? JSON.parse(old.equipment_ids) : []));

  const changed = roomId !== old.room_id || start.getTime() !== old.start || end.getTime() !== old.end;
  const sets = {};
  const stmts = [];
  if (changed) {
    const err = validateWindow({ start, end, now: new Date(), settings, recurring: Boolean(old.recurrence_id) });
    if (err) fail('invalid-argument', err);
    const newStarts = slotStarts(start, end).map((d) => d.getTime());
    const taken = await takenSlots(db, roomId, newStarts);
    const clash = [...taken.entries()].find(([, bid]) => bid !== bookingId);
    if (clash) fail('already-exists', CONFLICT_MESSAGE, { conflicts: [{ start: start.toISOString(), end: end.toISOString(), when: rangeTh(start, end), reason: CONFLICT_MESSAGE, conflictBookingId: clash[1] }] });
    stmts.push(db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').bind(bookingId));
    stmts.push(...insertSlotStmts(db, actor.companyId, roomId, bookingId, newStarts));
    Object.assign(sets, timeFields(room, start, end, settings));
  }
  if (input.title !== undefined) sets.title = input.title;
  if (input.attendees !== undefined) { sets.attendees = JSON.stringify(input.attendees); sets.attendee_count = input.attendees.length; }
  if (input.note !== undefined) sets.note = input.note;
  if (input.meetingUrl !== undefined) sets.meeting_url = input.meetingUrl;
  sets.equipment_ids = JSON.stringify(equipment.map((e) => e.id));
  sets.equipment_names = JSON.stringify(equipment.map((e) => e.name));

  let status = old.status;
  if (changed) {
    if (room.requiresApproval && !isAdmin) status = 'pending';
    else if (!room.requiresApproval) status = 'approved';
  }
  if (status !== old.status) {
    sets.status = status;
    sets.approved_by = status === 'approved' ? (isAdmin && room.requiresApproval ? actor.uid : 'auto') : null;
    sets.approved_at = status === 'approved' ? now() : null;
  }
  sets.updated_at = now();
  const cols = Object.keys(sets);
  stmts.push(db.prepare(`UPDATE bookings SET ${cols.map((c) => `${c === 'end' ? '"end"' : c} = ?`).join(', ')} WHERE id = ?`).bind(...cols.map((c) => sets[c]), bookingId));
  stmts.push(auditStmt(db, actor.companyId, actor, 'booking.update', `bookings/${bookingId}`, {
    title: sets.title ?? old.title, roomName: room.name, status,
    from: { roomId: old.room_id, start: new Date(old.start).toISOString(), end: new Date(old.end).toISOString() },
    to: { roomId, start: start.toISOString(), end: end.toISOString() },
  }));
  try {
    await db.batch(stmts);
  } catch (err) {
    if (isUniqueViolation(err)) fail('already-exists', CONFLICT_MESSAGE, { conflicts: [{ when: rangeTh(start, end), reason: `${CONFLICT_MESSAGE} (มีผู้จองตัดหน้าเมื่อสักครู่)` }] });
    throw err;
  }
  if (changed || status !== old.status) {
    const fresh = toBooking(await db.prepare('SELECT * FROM bookings WHERE id = ?').bind(bookingId).first());
    later(ctx, notifyBookingEvent(ctx.env, status === 'pending' ? 'pending' : 'updated', actor.companyId, [fresh], actor));
  }
  return { id: bookingId, status };
}

/** ยกเลิกการจอง (ครั้งนี้ หรือทั้งชุดที่ยังไม่ถึงเวลา) */
export async function cancelBooking(ctx, data) {
  const actor = requireMember(ctx);
  const db = ctx.db;
  const bookingId = idField(data.bookingId, 'การจอง');
  const scope = data.scope === 'series' ? 'series' : 'single';
  const reason = str(data.reason, 'เหตุผล', { max: 300 });
  const first = await loadBooking(db, actor.companyId, bookingId);
  assertCanModify(actor, first);
  if (first.end <= now()) fail('failed-precondition', 'การประชุมนี้สิ้นสุดแล้ว');

  let targets = [first];
  if (scope === 'series' && first.recurrence_id) {
    const { results } = await db.prepare(`SELECT * FROM bookings WHERE recurrence_id = ? AND company_id = ? AND status IN ('approved','pending')
      AND start >= ? ORDER BY start LIMIT 100`).bind(first.recurrence_id, actor.companyId, Math.min(first.start, now())).all();
    targets = results.filter((r) => r.end > now());
    if (!targets.some((r) => r.id === bookingId)) targets.unshift(first);
  }
  const t = now();
  const stmts = [];
  for (const r of targets) {
    stmts.push(db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').bind(r.id));
    stmts.push(db.prepare(`UPDATE bookings SET status = 'cancelled', cancelled_by = ?, cancel_reason = ?, updated_at = ? WHERE id = ?`).bind(actor.uid, reason, t, r.id));
  }
  stmts.push(auditStmt(db, actor.companyId, actor, scope === 'series' ? 'booking.cancelSeries' : 'booking.cancel', `bookings/${bookingId}`, {
    title: first.title, roomName: first.room_name, count: targets.length, reason, ownerUid: first.user_id,
  }));
  await db.batch(stmts);
  const cancelled = targets.map((r) => ({ ...toBooking(r), status: 'cancelled', cancelReason: reason }));
  later(ctx, notifyBookingEvent(ctx.env, 'cancelled', actor.companyId, cancelled, actor));
  return { count: targets.length };
}

export async function checkInBooking(ctx, data) {
  const actor = requireMember(ctx);
  const db = ctx.db;
  const bookingId = idField(data.bookingId, 'การจอง');
  const b = await loadBooking(db, actor.companyId, bookingId);
  const settings = await getSettings(db, actor.companyId);
  const attendee = JSON.parse(b.attendees || '[]').some((a) => a.uid === actor.uid);
  if (b.user_id !== actor.uid && !attendee && !isAdminRole(actor.role)) fail('permission-denied', 'Check-in ได้เฉพาะผู้จอง ผู้เข้าร่วม หรือผู้ดูแล');
  if (b.status !== 'approved') fail('failed-precondition', b.status === 'pending' ? 'การจองยังรออนุมัติ' : 'การจองนี้ไม่อยู่ในสถานะที่ Check-in ได้');
  if (b.checked_in) fail('already-exists', 'Check-in ไปแล้ว');
  const t = now();
  if (t < b.start - settings.checkInOpenMinutesBefore * 60_000) fail('failed-precondition', `Check-in ได้ตั้งแต่ ${settings.checkInOpenMinutesBefore} นาทีก่อนเริ่มประชุม`);
  if (t > (b.check_in_deadline ?? b.end)) fail('failed-precondition', 'เลยเวลา Check-in แล้ว');
  const res = await db.batch([
    db.prepare('UPDATE bookings SET checked_in = 1, checked_in_at = ?, updated_at = ? WHERE id = ? AND checked_in = 0 AND status = ?').bind(t, t, bookingId, 'approved'),
    auditStmt(db, actor.companyId, actor, 'booking.checkIn', `bookings/${bookingId}`, { title: b.title, roomName: b.room_name }),
  ]);
  if (!res[0].meta.changes) fail('failed-precondition', 'การจองนี้ถูกปล่อยหรือเปลี่ยนสถานะไปแล้ว');
  return { ok: true };
}

/** อนุมัติ / ไม่อนุมัติ (ไม่อนุมัติ = คืนช่องเวลา) */
export async function approveBooking(ctx, data) {
  const actor = requireApprover(ctx);
  const db = ctx.db;
  const bookingId = idField(data.bookingId, 'การจอง');
  const approve = data.approve === true;
  const scope = data.scope === 'series' ? 'series' : 'single';
  const reason = str(data.reason, 'เหตุผล', { max: 300 });
  if (!approve && !reason) fail('invalid-argument', 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
  const first = await loadBooking(db, actor.companyId, bookingId);
  if (first.status !== 'pending') fail('failed-precondition', 'การจองนี้ไม่ได้อยู่ในสถานะรออนุมัติแล้ว');
  if (first.start <= now()) fail('failed-precondition', 'เลยเวลาเริ่มประชุมแล้ว ไม่สามารถอนุมัติได้');

  let targets = [first];
  if (scope === 'series' && first.recurrence_id) {
    const { results } = await db.prepare(`SELECT * FROM bookings WHERE recurrence_id = ? AND company_id = ? AND status = 'pending' AND start > ? ORDER BY start LIMIT 100`)
      .bind(first.recurrence_id, actor.companyId, now()).all();
    targets = results;
  }
  const t = now();
  const stmts = [];
  for (const r of targets) {
    if (approve) {
      stmts.push(db.prepare(`UPDATE bookings SET status = 'approved', approved_by = ?, approved_at = ?, updated_at = ? WHERE id = ? AND status = 'pending'`).bind(actor.uid, t, t, r.id));
    } else {
      stmts.push(db.prepare('DELETE FROM booking_slots WHERE booking_id = ?').bind(r.id));
      stmts.push(db.prepare(`UPDATE bookings SET status = 'rejected', reject_reason = ?, updated_at = ? WHERE id = ? AND status = 'pending'`).bind(reason, t, r.id));
    }
  }
  stmts.push(auditStmt(db, actor.companyId, actor, approve ? 'booking.approve' : 'booking.reject', `bookings/${bookingId}`, {
    title: first.title, roomName: first.room_name, count: targets.length, reason, ownerUid: first.user_id,
  }));
  await db.batch(stmts);
  const done = targets.map((r) => ({ ...toBooking(r), status: approve ? 'approved' : 'rejected', rejectReason: reason }));
  later(ctx, notifyBookingEvent(ctx.env, approve ? 'approved' : 'rejected', actor.companyId, done, actor, { reason }));
  return { count: targets.length };
}

// ---------- อ่าน ----------
const MAX_RANGE_MS = 400 * 86_400_000;

/** การจองในช่วงเวลา (ปฏิทิน) */
export async function listBookings(ctx, data) {
  const m = requireMember(ctx);
  const from = Number(data.from);
  const to = Number(data.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from || to - from > MAX_RANGE_MS) fail('invalid-argument', 'ช่วงวันที่ไม่ถูกต้อง');
  const statuses = Array.isArray(data.statuses) && data.statuses.length ? data.statuses.filter((s) => typeof s === 'string').slice(0, 7) : ACTIVE;
  const roomId = data.roomId ? idField(data.roomId, 'ห้อง') : null;
  const sql = `SELECT * FROM bookings WHERE company_id = ? AND start >= ? AND start < ? AND status IN (${placeholders(statuses.length)})
    ${roomId ? 'AND room_id = ?' : ''} ORDER BY start LIMIT ?`;
  const { results } = await ctx.db.prepare(sql).bind(m.companyId, from, to, ...statuses, ...(roomId ? [roomId] : []), Math.min(Number(data.limit) || 2000, 5000)).all();
  return { bookings: results.map(toBooking), truncated: results.length >= (Math.min(Number(data.limit) || 2000, 5000)) };
}

export async function listMyBookings(ctx) {
  const m = requireMember(ctx);
  const { results } = await ctx.db.prepare(`SELECT * FROM bookings WHERE company_id = ? AND (user_id = ? OR attendees LIKE ?)
    ORDER BY start DESC LIMIT 200`).bind(m.companyId, m.uid, `%"uid":"${m.uid}"%`).all();
  return { bookings: results.map(toBooking) };
}

export async function listPending(ctx) {
  const m = requireApprover(ctx);
  const { results } = await ctx.db.prepare(`SELECT * FROM bookings WHERE company_id = ? AND status = 'pending' ORDER BY start LIMIT 300`).bind(m.companyId).all();
  return { bookings: results.map(toBooking) };
}

export async function countPending(ctx) {
  const m = requireApprover(ctx);
  const r = await ctx.db.prepare(`SELECT COUNT(*) AS n FROM bookings WHERE company_id = ? AND status = 'pending'`).bind(m.companyId).first();
  return { count: r.n };
}

/**
 * สถานะห้องสำหรับหน้า Check-in ด้วย QR Code ที่ติดหน้าห้อง (/checkin?room=<id>)
 * คืนรายการจองของห้องวันนี้ และการจองที่ผู้ใช้คนนี้ Check-in ได้ตอนนี้ (ถ้ามี)
 */
export async function getRoomStatus(ctx, data) {
  const m = requireMember(ctx);
  const db = ctx.db;
  const roomId = idField(data.roomId, 'ห้อง');
  const room = await db.prepare('SELECT id, name, location, color, capacity, active FROM rooms WHERE id = ? AND company_id = ?').bind(roomId, m.companyId).first();
  if (!room) fail('not-found', 'ไม่พบห้องนี้ในบริษัทของคุณ — QR Code อาจเป็นของบริษัทอื่นหรือห้องถูกลบไปแล้ว');
  const settings = await getSettings(db, m.companyId);
  const t = now();
  const p = bkkParts(new Date(t));
  const dayStart = bkkDate(p.y, p.m, p.d).getTime();
  const { results } = await db.prepare(`SELECT * FROM bookings WHERE room_id = ? AND company_id = ? AND start < ? AND "end" > ?
    AND status IN ('approved','pending') ORDER BY start LIMIT 30`).bind(roomId, m.companyId, dayStart + 86_400_000, dayStart).all();
  const today = results.map(toBooking);

  const canAct = (b) => b.userId === m.uid || (b.attendees || []).some((a) => a.uid === m.uid) || isAdminRole(m.role);
  const openAt = (b) => b.start - settings.checkInOpenMinutesBefore * 60_000;
  const closeAt = (b) => b.checkInDeadline ?? b.end;
  const inWindow = (b) => b.status === 'approved' && !b.checkedIn && t >= openAt(b) && t <= closeAt(b);
  // เลือกการจองของตัวเองก่อน ถ้าเป็นผู้ดูแลค่อยเลือกของคนอื่น
  const candidates = today.filter((b) => inWindow(b) && canAct(b))
    .sort((a, b) => Number(b.userId === m.uid) - Number(a.userId === m.uid) || a.start - b.start);
  const mine = today.filter((b) => b.userId === m.uid || (b.attendees || []).some((a) => a.uid === m.uid));

  let message = '';
  if (!candidates.length) {
    const next = mine.find((b) => b.status === 'approved' && !b.checkedIn && t < openAt(b));
    const pending = mine.find((b) => b.status === 'pending' && b.end > t);
    const done = mine.find((b) => b.checkedIn && b.end > t);
    if (done) message = 'คุณ Check-in การประชุมนี้แล้ว';
    else if (next) message = `ยังไม่ถึงเวลา Check-in — เริ่ม Check-in ได้ ${settings.checkInOpenMinutesBefore} นาทีก่อนประชุม`;
    else if (pending) message = 'การจองของคุณยังรอผู้ดูแลอนุมัติ';
    else message = 'ตอนนี้คุณไม่มีการจองห้องนี้ที่ Check-in ได้';
  }
  const view = (b) => ({ id: b.id, title: b.title, start: b.start, end: b.end, userName: b.userName, status: b.status, checkedIn: b.checkedIn, mine: b.userId === m.uid });
  return {
    room: { id: room.id, name: room.name, location: room.location, color: room.color, capacity: room.capacity, active: !!room.active },
    today: today.map(view),
    checkIn: candidates[0] ? { ...view(candidates[0]), deadline: closeAt(candidates[0]) } : null,
    message,
    checkInRequired: !!settings.checkInRequired,
  };
}
