// Module 4: การจอง — กันเวลาชนด้วยเอกสาร bookingSlots ใน Admin SDK transaction
//
// หลักการ: แบ่งเวลาเป็นช่องละ SLOT_MINUTES นาที แต่ละช่องคือเอกสาร bookingSlots/{roomId}_{slotStartISO}
// การจองสร้างเอกสารทุกช่องด้วย tx.create() — ถ้ามีช่องใดถูกจองไปแล้ว (ID ซ้ำ) transaction จะล้มเหลว
// ยกเลิก/แก้ไข ลบหรือย้ายช่องใน transaction เดียวกับการแก้เอกสาร booking เสมอ
import {
  db, FieldValue, Timestamp, callable, fail, requireMember, col, audit, getSettings,
  str, idList, email as emailField, isAdminRole, logger,
} from './common.js';
import { SLOT_MINUTES } from './config.js';
import { parseDate, slotStarts, slotId, validateWindow, expandRecurrence, deriveTimes, bkkParts, dateKey } from './time.js';
import { notifyBookingEvent, NOTIFY_SECRETS } from './notify/index.js';

/** callable ที่ส่งแจ้งเตือน ต้องประกาศ secrets ของช่องทางแจ้งเตือน */
const notifying = (handler) => callable(handler, { secrets: NOTIFY_SECRETS });

const ACTIVE = ['approved', 'pending'];
const MAX_TX_WRITES = 450; // เผื่อจากขีดจำกัด 500 ของ Firestore transaction
export const CONFLICT_MESSAGE = 'ห้องนี้ถูกจองในช่วงเวลานี้แล้ว';

const fmtTh = (d) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', {
  timeZone: 'Asia/Bangkok', weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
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
    const uid = typeof a === 'object' && typeof a?.uid === 'string' && /^[A-Za-z0-9]{1,128}$/.test(a.uid) ? a.uid : null;
    if (!name && !mail) return null;
    const key = mail || name;
    if (seen.has(key)) return null;
    seen.add(key);
    return { name: name || mail, email: mail, uid };
  }).filter(Boolean);
}

function parseInput(data, { partial = false } = {}) {
  const out = {};
  if (!partial || data.roomId !== undefined) {
    out.roomId = str(data.roomId, 'ห้อง', { max: 64, required: true });
    if (!/^[A-Za-z0-9_-]+$/.test(out.roomId)) fail('invalid-argument', 'ห้องไม่ถูกต้อง');
  }
  if (!partial || data.start !== undefined || data.end !== undefined) {
    out.start = parseDate(data.start);
    out.end = parseDate(data.end);
    if (!out.start || !out.end) fail('invalid-argument', 'กรุณาระบุวันและเวลาให้ถูกต้อง');
  }
  if (!partial || data.title !== undefined) out.title = str(data.title, 'หัวข้อการประชุม', { min: 1, max: 150, required: true });
  if (!partial || data.attendees !== undefined) out.attendees = parseAttendees(data.attendees);
  if (!partial || data.equipmentIds !== undefined) out.equipmentIds = idList(data.equipmentIds, 'อุปกรณ์');
  if (!partial || data.note !== undefined) out.note = str(data.note, 'หมายเหตุ', { max: 1000 });
  return out;
}

async function loadMember(tx, companyId, uid) {
  const snap = await tx.get(col(companyId, 'users').doc(uid));
  if (!snap.exists || snap.get('active') !== true) fail('permission-denied', 'บัญชีของคุณถูกระงับหรือไม่ได้เป็นสมาชิกบริษัทนี้');
  return snap.data();
}

async function loadRoom(tx, companyId, roomId) {
  const snap = await tx.get(col(companyId, 'rooms').doc(roomId));
  if (!snap.exists) fail('not-found', 'ไม่พบห้องประชุมนี้');
  if (snap.get('active') === false) fail('failed-precondition', 'ห้องนี้ปิดใช้งานแล้ว');
  return { id: snap.id, ...snap.data() };
}

/** อุปกรณ์ที่ขอได้ = อุปกรณ์ประจำห้อง หรืออุปกรณ์เคลื่อนย้ายได้ที่เปิดใช้งาน */
async function resolveEquipment(tx, companyId, room, ids) {
  if (!ids.length) return [];
  const snaps = await tx.getAll(...ids.map((id) => col(companyId, 'equipment').doc(id)));
  return snaps.map((s) => {
    if (!s.exists || s.get('active') === false) fail('invalid-argument', 'มีอุปกรณ์ที่ไม่พร้อมใช้งาน กรุณาเลือกใหม่');
    if (!s.get('portable') && !(room.equipmentIds || []).includes(s.id)) fail('invalid-argument', `อุปกรณ์ "${s.get('name')}" ไม่ได้อยู่ในห้องนี้`);
    return { id: s.id, name: s.get('name') };
  });
}

function bookingFields({ room, start, end, settings }) {
  const { remindAt, checkInDeadline } = deriveTimes(start, settings);
  const p = bkkParts(start);
  return {
    roomId: room.id,
    roomName: room.name,
    roomColor: room.color || '#2563eb',
    start: Timestamp.fromDate(start),
    end: Timestamp.fromDate(end),
    durationMinutes: Math.round((end - start) / 60_000),
    dateKey: dateKey(start),
    startHour: p.hh,
    weekday: p.dow,
    slotIds: slotStarts(start, end).map((s) => slotId(room.id, s)),
    requiresApproval: Boolean(room.requiresApproval),
    remindAt: Timestamp.fromDate(remindAt),
    reminderSent: false,
    checkedIn: false,
    checkedInAt: null,
    checkInDeadline: checkInDeadline ? Timestamp.fromDate(checkInDeadline) : null,
  };
}

const slotRef = (companyId, id) => col(companyId, 'bookingSlots').doc(id);

/** สร้างการจอง (รองรับจองซ้ำ รายวัน/สัปดาห์/เดือน) */
export const createBooking = notifying(async (request) => {
  const actor = requireMember(request);
  const input = parseInput(request.data || {});
  const rec = request.data?.recurrence;
  const isRecurring = Boolean(rec && rec.freq);
  if (isRecurring && !['daily', 'weekly', 'monthly'].includes(rec.freq)) fail('invalid-argument', 'รูปแบบการจองซ้ำไม่ถูกต้อง');
  if (isRecurring && !rec.count && !rec.until) fail('invalid-argument', 'กรุณาระบุจำนวนครั้ง หรือวันสิ้นสุดของการจองซ้ำ');
  const isAdmin = isAdminRole(actor.role);
  const now = new Date();

  const result = await db.runTransaction(async (tx) => {
    // ---- อ่านทั้งหมดก่อนเขียน (กฎของ Firestore transaction) ----
    const [member, settings, room] = await Promise.all([
      loadMember(tx, actor.companyId, actor.uid),
      getSettings(actor.companyId, tx),
      loadRoom(tx, actor.companyId, input.roomId),
    ]);
    const equipment = await resolveEquipment(tx, actor.companyId, room, input.equipmentIds);

    const occurrences = isRecurring
      ? expandRecurrence(input.start, input.end, rec, { maxOccurrences: settings.maxRecurringOccurrences, workingDays: settings.workingDays })
      : [{ start: input.start, end: input.end }];
    if (!occurrences.length) fail('invalid-argument', 'ไม่มีวันที่ตรงกับเงื่อนไขการจองซ้ำ');

    const slotsPer = occurrences.map((o) => slotStarts(o.start, o.end).map((s) => slotId(room.id, s)));
    const totalWrites = slotsPer.reduce((n, s) => n + s.length + 1, 1);
    if (totalWrites > MAX_TX_WRITES) fail('invalid-argument', `การจองซ้ำชุดนี้ใหญ่เกินไป (${occurrences.length} ครั้ง) กรุณาลดจำนวนครั้งหรือระยะเวลา`);

    // ตรวจกฎธุรกิจทุกครั้ง
    const problems = [];
    occurrences.forEach((o, i) => {
      const err = validateWindow({ start: o.start, end: o.end, now, settings, recurring: isRecurring && i > 0 });
      if (err) problems.push({ index: i, start: o.start.toISOString(), end: o.end.toISOString(), when: rangeTh(o.start, o.end), reason: err });
    });
    if (problems.length && !isRecurring) fail('invalid-argument', problems[0].reason);

    // ตรวจเวลาชน: อ่านเอกสาร slot ทั้งหมดของทุกครั้ง
    const allIds = slotsPer.flat();
    const slotSnaps = await tx.getAll(...allIds.map((id) => slotRef(actor.companyId, id)));
    const taken = new Map(slotSnaps.filter((s) => s.exists).map((s) => [s.id, s.data()]));
    occurrences.forEach((o, i) => {
      const hit = slotsPer[i].find((id) => taken.has(id));
      if (hit && !problems.some((p) => p.index === i)) {
        problems.push({ index: i, start: o.start.toISOString(), end: o.end.toISOString(), when: rangeTh(o.start, o.end), reason: CONFLICT_MESSAGE, conflictBookingId: taken.get(hit).bookingId });
      }
    });
    if (problems.length) {
      problems.sort((a, b) => a.index - b.index);
      if (!isRecurring) fail('already-exists', CONFLICT_MESSAGE, { conflicts: problems });
      const summary = problems.map((p) => `• ${p.when}: ${p.reason}`).join('\n');
      fail('already-exists', `จองซ้ำไม่สำเร็จ มี ${problems.length} จาก ${occurrences.length} ครั้งที่จองไม่ได้:\n${summary}`, { conflicts: problems, total: occurrences.length });
    }

    // ---- เขียน ----
    const status = room.requiresApproval && !isAdmin ? 'pending' : 'approved';
    const recurrenceId = isRecurring ? col(actor.companyId, 'bookings').doc().id : null;
    const ts = FieldValue.serverTimestamp();
    const created = [];
    occurrences.forEach((o, i) => {
      const ref = col(actor.companyId, 'bookings').doc();
      const doc = {
        ...bookingFields({ room, start: o.start, end: o.end, settings }),
        title: input.title,
        attendees: input.attendees,
        attendeeCount: input.attendees.length,
        equipmentIds: equipment.map((e) => e.id),
        equipmentNames: equipment.map((e) => e.name),
        note: input.note,
        userId: actor.uid,
        userName: member.displayName || actor.name || actor.email,
        userEmail: member.email || actor.email,
        status,
        recurrenceId,
        recurrenceRule: isRecurring ? { freq: rec.freq, interval: Number(rec.interval) || 1, count: rec.count || null, until: rec.until || null } : null,
        occurrenceIndex: i,
        occurrenceTotal: occurrences.length,
        approvedBy: status === 'approved' ? (room.requiresApproval ? actor.uid : 'auto') : null,
        approvedAt: status === 'approved' ? ts : null,
        createdAt: ts,
        updatedAt: ts,
      };
      tx.set(ref, doc);
      for (const id of slotsPer[i]) {
        tx.create(slotRef(actor.companyId, id), { bookingId: ref.id, roomId: room.id, userId: actor.uid, start: Timestamp.fromDate(new Date(id.slice(room.id.length + 1))), createdAt: ts });
      }
      created.push({ id: ref.id, ...doc, start: doc.start, end: doc.end });
    });
    audit(actor.companyId, actor, isRecurring ? 'booking.createSeries' : 'booking.create', `bookings/${created[0].id}`, {
      roomName: room.name, title: input.title, status, count: created.length, recurrenceId,
      start: occurrences[0].start.toISOString(), end: occurrences[0].end.toISOString(),
    }, tx);
    return { created, status, recurrenceId, room };
  });

  await notifyBookingEvent(result.status === 'pending' ? 'pending' : 'created', actor.companyId, result.created, actor)
    .catch((err) => logger.error('notify failed', { err: String(err) }));
  return { ids: result.created.map((b) => b.id), status: result.status, recurrenceId: result.recurrenceId, count: result.created.length };
});

function assertCanModify(actor, booking, settings) {
  const isOwner = booking.userId === actor.uid;
  const isAdmin = isAdminRole(actor.role);
  if (!isOwner && !isAdmin) fail('permission-denied', 'แก้ไขหรือยกเลิกได้เฉพาะการจองของตัวเอง');
  if (!ACTIVE.includes(booking.status)) fail('failed-precondition', 'การจองนี้ถูกยกเลิกหรือสิ้นสุดแล้ว');
  return { isOwner, isAdmin };
}

/** แก้ไขการจอง (ครั้งเดียว) — ย้ายห้อง/เวลาโดยย้าย bookingSlots ใน transaction เดียวกัน */
export const updateBooking = notifying(async (request) => {
  const actor = requireMember(request);
  const bookingId = str(request.data?.bookingId, 'การจอง', { max: 64, required: true });
  const input = parseInput(request.data || {}, { partial: true });
  const now = new Date();

  const result = await db.runTransaction(async (tx) => {
    const ref = col(actor.companyId, 'bookings').doc(bookingId);
    const snap = await tx.get(ref);
    if (!snap.exists) fail('not-found', 'ไม่พบการจองนี้');
    const old = snap.data();
    const [settings] = await Promise.all([getSettings(actor.companyId, tx), loadMember(tx, actor.companyId, actor.uid)]);
    const { isAdmin } = assertCanModify(actor, old, settings);
    if (old.start.toDate() <= now) fail('failed-precondition', 'การประชุมเริ่มไปแล้ว ไม่สามารถแก้ไขได้');
    if (!isAdmin && old.status === 'approved' && old.requiresApproval && !settings.allowUserEditAfterApproval) {
      fail('permission-denied', 'การจองที่อนุมัติแล้วแก้ไขไม่ได้ กรุณายกเลิกแล้วจองใหม่ หรือติดต่อผู้ดูแล');
    }

    const roomId = input.roomId ?? old.roomId;
    const start = input.start ?? old.start.toDate();
    const end = input.end ?? old.end.toDate();
    const room = await loadRoom(tx, actor.companyId, roomId);
    // ถ้าไม่ส่งรายการอุปกรณ์มา: ห้องเดิมใช้ของเดิม, ย้ายห้องให้ล้าง (อุปกรณ์ประจำห้องเดิมใช้กับห้องใหม่ไม่ได้)
    const equipmentIds = input.equipmentIds ?? (roomId === old.roomId ? old.equipmentIds || [] : []);
    const equipment = await resolveEquipment(tx, actor.companyId, room, equipmentIds);

    const timeOrRoomChanged = roomId !== old.roomId || start.getTime() !== old.start.toMillis() || end.getTime() !== old.end.toMillis();
    const patch = {};
    if (timeOrRoomChanged) {
      const err = validateWindow({ start, end, now, settings, recurring: Boolean(old.recurrenceId) });
      if (err) fail('invalid-argument', err);
      const newIds = slotStarts(start, end).map((s) => slotId(roomId, s));
      const oldIds = new Set(old.slotIds || []);
      const toCreate = newIds.filter((id) => !oldIds.has(id));
      const toDelete = [...oldIds].filter((id) => !newIds.includes(id));
      if (toCreate.length) {
        const snaps = await tx.getAll(...toCreate.map((id) => slotRef(actor.companyId, id)));
        const clash = snaps.find((s) => s.exists && s.get('bookingId') !== bookingId);
        if (clash) fail('already-exists', CONFLICT_MESSAGE, { conflicts: [{ start: start.toISOString(), end: end.toISOString(), when: rangeTh(start, end), reason: CONFLICT_MESSAGE, conflictBookingId: clash.get('bookingId') }] });
      }
      const ts = FieldValue.serverTimestamp();
      toDelete.forEach((id) => tx.delete(slotRef(actor.companyId, id)));
      toCreate.forEach((id) => tx.create(slotRef(actor.companyId, id), { bookingId, roomId, userId: old.userId, start: Timestamp.fromDate(new Date(id.slice(roomId.length + 1))), createdAt: ts }));
      Object.assign(patch, bookingFields({ room, start, end, settings }));
    }
    if (input.title !== undefined) patch.title = input.title;
    if (input.attendees !== undefined) { patch.attendees = input.attendees; patch.attendeeCount = input.attendees.length; }
    if (input.note !== undefined) patch.note = input.note;
    patch.equipmentIds = equipment.map((e) => e.id);
    patch.equipmentNames = equipment.map((e) => e.name);

    // สถานะหลังแก้ไข
    let status = old.status;
    if (timeOrRoomChanged) {
      if (room.requiresApproval && !isAdmin) status = 'pending';
      else if (!room.requiresApproval) status = 'approved';
    }
    if (status !== old.status) {
      patch.status = status;
      patch.approvedBy = status === 'approved' ? (isAdmin && room.requiresApproval ? actor.uid : 'auto') : null;
      patch.approvedAt = status === 'approved' ? FieldValue.serverTimestamp() : null;
    }
    patch.updatedAt = FieldValue.serverTimestamp();
    patch.updatedBy = actor.uid;
    tx.update(ref, patch);
    audit(actor.companyId, actor, 'booking.update', `bookings/${bookingId}`, {
      title: patch.title ?? old.title, roomName: room.name, status,
      from: { roomId: old.roomId, start: old.start.toDate().toISOString(), end: old.end.toDate().toISOString() },
      to: { roomId, start: start.toISOString(), end: end.toISOString() },
    }, tx);
    return { booking: { id: bookingId, ...old, ...patch, status, start: Timestamp.fromDate(start), end: Timestamp.fromDate(end), roomName: room.name }, status, changed: timeOrRoomChanged, oldStatus: old.status };
  });

  if (result.changed || result.status !== result.oldStatus) {
    await notifyBookingEvent(result.status === 'pending' ? 'pending' : 'updated', actor.companyId, [result.booking], actor)
      .catch((err) => logger.error('notify failed', { err: String(err) }));
  }
  return { id: bookingId, status: result.status };
});

/** ยกเลิกการจอง (ครั้งนี้ หรือทั้งชุดที่ยังไม่ถึงเวลา) — ลบ bookingSlots ใน transaction เดียวกัน */
export const cancelBooking = notifying(async (request) => {
  const actor = requireMember(request);
  const bookingId = str(request.data?.bookingId, 'การจอง', { max: 64, required: true });
  const scope = request.data?.scope === 'series' ? 'series' : 'single';
  const reason = str(request.data?.reason, 'เหตุผล', { max: 300 });
  const now = new Date();

  const cancelled = await db.runTransaction(async (tx) => {
    const ref = col(actor.companyId, 'bookings').doc(bookingId);
    const snap = await tx.get(ref);
    if (!snap.exists) fail('not-found', 'ไม่พบการจองนี้');
    const first = snap.data();
    const settings = await getSettings(actor.companyId, tx);
    assertCanModify(actor, first, settings);
    if (first.end.toDate() <= now) fail('failed-precondition', 'การประชุมนี้สิ้นสุดแล้ว');

    let targets = [{ ref, data: first }];
    if (scope === 'series' && first.recurrenceId) {
      const q = await tx.get(col(actor.companyId, 'bookings')
        .where('recurrenceId', '==', first.recurrenceId)
        .where('start', '>=', Timestamp.fromDate(first.start.toDate() < now ? now : first.start.toDate()))
        .orderBy('start').limit(100));
      targets = q.docs.filter((d) => ACTIVE.includes(d.get('status'))).map((d) => ({ ref: d.ref, data: d.data() }));
      if (!targets.some((t) => t.ref.id === bookingId)) targets.unshift({ ref, data: first });
    }

    const ts = FieldValue.serverTimestamp();
    for (const t of targets) {
      (t.data.slotIds || []).forEach((id) => tx.delete(slotRef(actor.companyId, id)));
      tx.update(t.ref, { status: 'cancelled', slotIds: [], cancelledBy: actor.uid, cancelledByName: actor.name || actor.email, cancelReason: reason, cancelledAt: ts, updatedAt: ts });
    }
    audit(actor.companyId, actor, scope === 'series' ? 'booking.cancelSeries' : 'booking.cancel', `bookings/${bookingId}`, {
      title: first.title, roomName: first.roomName, count: targets.length, reason, ownerUid: first.userId,
    }, tx);
    return targets.map((t) => ({ id: t.ref.id, ...t.data, status: 'cancelled', cancelReason: reason }));
  });

  await notifyBookingEvent('cancelled', actor.companyId, cancelled, actor).catch((err) => logger.error('notify failed', { err: String(err) }));
  return { count: cancelled.length };
});

/** Check-in เข้าใช้ห้อง */
export const checkInBooking = callable(async (request) => {
  const actor = requireMember(request);
  const bookingId = str(request.data?.bookingId, 'การจอง', { max: 64, required: true });
  const now = Date.now();
  await db.runTransaction(async (tx) => {
    const ref = col(actor.companyId, 'bookings').doc(bookingId);
    const snap = await tx.get(ref);
    if (!snap.exists) fail('not-found', 'ไม่พบการจองนี้');
    const b = snap.data();
    const settings = await getSettings(actor.companyId, tx);
    const attendee = (b.attendees || []).some((a) => a.uid === actor.uid);
    if (b.userId !== actor.uid && !attendee && !isAdminRole(actor.role)) fail('permission-denied', 'Check-in ได้เฉพาะผู้จอง ผู้เข้าร่วม หรือผู้ดูแล');
    if (b.status !== 'approved') fail('failed-precondition', b.status === 'pending' ? 'การจองยังรออนุมัติ' : 'การจองนี้ไม่อยู่ในสถานะที่ Check-in ได้');
    if (b.checkedIn) fail('already-exists', 'Check-in ไปแล้ว');
    const opensAt = b.start.toMillis() - settings.checkInOpenMinutesBefore * 60_000;
    const closesAt = b.checkInDeadline ? b.checkInDeadline.toMillis() : b.end.toMillis();
    if (now < opensAt) fail('failed-precondition', `Check-in ได้ตั้งแต่ ${settings.checkInOpenMinutesBefore} นาทีก่อนเริ่มประชุม`);
    if (now > closesAt) fail('failed-precondition', 'เลยเวลา Check-in แล้ว');
    tx.update(ref, { checkedIn: true, checkedInAt: FieldValue.serverTimestamp(), checkedInBy: actor.uid, updatedAt: FieldValue.serverTimestamp() });
    audit(actor.companyId, actor, 'booking.checkIn', `bookings/${bookingId}`, { title: b.title, roomName: b.roomName }, tx);
  });
  return { ok: true };
});
