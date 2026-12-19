// Module 5: งานตั้งเวลา ทุก 5 นาที (Cloud Scheduler — ต้องใช้แพ็กเกจ Blaze)
// 1) ส่งแจ้งเตือนก่อนเริ่มประชุม  2) ปล่อยห้องเมื่อไม่ Check-in  3) ยกเลิกการจองที่หมดเวลาอนุมัติ  4) ปิดงานที่สิ้นสุดแล้ว
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { db, FieldValue, Timestamp, logger } from './common.js';
import { REGION, TIME_ZONE } from './config.js';
import { notifyBookingEvent, NOTIFY_SECRETS } from './notify/index.js';

const BATCH = 200;
const companyIdOf = (doc) => doc.ref.parent.parent.id;
const SYSTEM = { uid: 'system', name: 'ระบบอัตโนมัติ', email: '' };

async function sendReminders(now) {
  const snap = await db.collectionGroup('bookings')
    .where('status', '==', 'approved')
    .where('reminderSent', '==', false)
    .where('remindAt', '<=', now)
    .orderBy('remindAt')
    .limit(BATCH)
    .get();
  let sent = 0;
  for (const doc of snap.docs) {
    const b = doc.data();
    try {
      // ใช้ lastUpdateTime เป็นเงื่อนไข เพื่อไม่ให้ส่งซ้ำถ้ามีรอบทำงานซ้อนกัน
      await doc.ref.update({ reminderSent: true, reminderSentAt: FieldValue.serverTimestamp() }, { lastUpdateTime: doc.updateTime });
    } catch {
      continue;
    }
    if (b.start.toMillis() <= now.toMillis()) continue; // เริ่มไปแล้ว (เช่นระบบเพิ่งกลับมาทำงาน) ไม่ต้องเตือน
    await notifyBookingEvent('reminder', companyIdOf(doc), [{ id: doc.id, ...b }], SYSTEM, { version: 'reminder' })
      .catch((err) => logger.error('reminder failed', { id: doc.id, err: String(err) }));
    sent++;
  }
  return sent;
}

/** เปลี่ยนสถานะ + ลบ bookingSlots ใน transaction เดียวกัน (ตรวจสถานะซ้ำก่อนเขียน) */
async function closeBooking(doc, newStatus, guard, extra = {}) {
  const companyId = companyIdOf(doc);
  return db.runTransaction(async (tx) => {
    const fresh = await tx.get(doc.ref);
    if (!fresh.exists || !guard(fresh.data())) return null;
    const b = fresh.data();
    (b.slotIds || []).forEach((id) => tx.delete(db.collection('companies').doc(companyId).collection('bookingSlots').doc(id)));
    tx.update(doc.ref, { status: newStatus, slotIds: [], closedAt: FieldValue.serverTimestamp(), updatedAt: FieldValue.serverTimestamp(), ...extra });
    tx.set(db.collection('companies').doc(companyId).collection('auditLogs').doc(), {
      action: `booking.${newStatus}`, target: `bookings/${doc.id}`, detail: { title: b.title, roomName: b.roomName, ownerUid: b.userId },
      actorUid: 'system', actorEmail: '', actorName: SYSTEM.name, at: FieldValue.serverTimestamp(),
    });
    return { companyId, booking: { id: doc.id, ...b, status: newStatus } };
  });
}

async function releaseNoShows(now) {
  const snap = await db.collectionGroup('bookings')
    .where('status', '==', 'approved')
    .where('checkedIn', '==', false)
    .where('checkInDeadline', '<=', now)
    .orderBy('checkInDeadline')
    .limit(BATCH)
    .get();
  let count = 0;
  for (const doc of snap.docs) {
    const res = await closeBooking(doc, 'released', (b) => b.status === 'approved' && !b.checkedIn).catch((err) => logger.error('release failed', { id: doc.id, err: String(err) }));
    if (res) {
      count++;
      await notifyBookingEvent('released', res.companyId, [res.booking], SYSTEM, { version: 'released' }).catch(() => {});
    }
  }
  return count;
}

async function expirePending(now) {
  const snap = await db.collectionGroup('bookings').where('status', '==', 'pending').where('start', '<=', now).orderBy('start').limit(BATCH).get();
  let count = 0;
  for (const doc of snap.docs) {
    const res = await closeBooking(doc, 'expired', (b) => b.status === 'pending').catch((err) => logger.error('expire failed', { id: doc.id, err: String(err) }));
    if (res) {
      count++;
      await notifyBookingEvent('expired', res.companyId, [res.booking], SYSTEM, { version: 'expired' }).catch(() => {});
    }
  }
  return count;
}

async function completeFinished(now) {
  const snap = await db.collectionGroup('bookings').where('status', '==', 'approved').where('end', '<=', now).orderBy('end').limit(BATCH).get();
  let count = 0;
  for (const doc of snap.docs) {
    // ไม่เขียน audit log สำหรับการปิดงานปกติ เพื่อลดปริมาณข้อมูล
    const ok = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      if (!fresh.exists || fresh.get('status') !== 'approved') return false;
      const companyId = companyIdOf(doc);
      (fresh.get('slotIds') || []).forEach((id) => tx.delete(db.collection('companies').doc(companyId).collection('bookingSlots').doc(id)));
      tx.update(doc.ref, { status: 'completed', slotIds: [], updatedAt: FieldValue.serverTimestamp() });
      return true;
    }).catch((err) => { logger.error('complete failed', { id: doc.id, err: String(err) }); return false; });
    if (ok) count++;
  }
  return count;
}

export const every5Minutes = onSchedule({
  schedule: 'every 5 minutes',
  timeZone: TIME_ZONE,
  region: REGION,
  secrets: NOTIFY_SECRETS,
  timeoutSeconds: 300,
  memory: '256MiB',
  retryCount: 0,
}, async () => { await runHousekeeping(); });

/** งานทั้งหมดของรอบนี้ — เรียกได้ทั้งจาก Cloud Scheduler และ /api/cron บน Vercel (ทำซ้ำได้อย่างปลอดภัย) */
export async function runHousekeeping() {
  const now = Timestamp.now();
  const reminders = await sendReminders(now);
  const released = await releaseNoShows(now);
  const expired = await expirePending(now);
  const completed = await completeFinished(now);
  const result = { reminders, released, expired, completed };
  logger.info('housekeeping done', result);
  return result;
}
