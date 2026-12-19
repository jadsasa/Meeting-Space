// Module 5: อนุมัติ/ไม่อนุมัติการจอง
import { db, FieldValue, Timestamp, callable, fail, requireAdmin, col, audit, str, logger } from './common.js';
import { notifyBookingEvent, NOTIFY_SECRETS } from './notify/index.js';

export const approveBooking = callable(async (request) => {
  const actor = requireAdmin(request);
  const bookingId = str(request.data?.bookingId, 'การจอง', { max: 64, required: true });
  const approve = request.data?.approve === true;
  const scope = request.data?.scope === 'series' ? 'series' : 'single';
  const reason = str(request.data?.reason, 'เหตุผล', { max: 300 });
  if (!approve && !reason) fail('invalid-argument', 'กรุณาระบุเหตุผลที่ไม่อนุมัติ');
  const now = new Date();

  const done = await db.runTransaction(async (tx) => {
    const ref = col(actor.companyId, 'bookings').doc(bookingId);
    const snap = await tx.get(ref);
    if (!snap.exists) fail('not-found', 'ไม่พบการจองนี้');
    const first = snap.data();
    if (first.status !== 'pending') fail('failed-precondition', 'การจองนี้ไม่ได้อยู่ในสถานะรออนุมัติแล้ว');
    if (first.start.toDate() <= now) fail('failed-precondition', 'เลยเวลาเริ่มประชุมแล้ว ไม่สามารถอนุมัติได้');

    let targets = [{ ref, data: first }];
    if (scope === 'series' && first.recurrenceId) {
      const q = await tx.get(col(actor.companyId, 'bookings')
        .where('recurrenceId', '==', first.recurrenceId)
        .where('start', '>', Timestamp.fromDate(now))
        .orderBy('start').limit(100));
      targets = q.docs.filter((d) => d.get('status') === 'pending').map((d) => ({ ref: d.ref, data: d.data() }));
    }

    const ts = FieldValue.serverTimestamp();
    for (const t of targets) {
      if (approve) {
        tx.update(t.ref, { status: 'approved', approvedBy: actor.uid, approvedByName: actor.name || actor.email, approvedAt: ts, updatedAt: ts });
      } else {
        (t.data.slotIds || []).forEach((id) => tx.delete(col(actor.companyId, 'bookingSlots').doc(id)));
        tx.update(t.ref, { status: 'rejected', slotIds: [], rejectReason: reason, rejectedBy: actor.uid, rejectedByName: actor.name || actor.email, rejectedAt: ts, updatedAt: ts });
      }
    }
    audit(actor.companyId, actor, approve ? 'booking.approve' : 'booking.reject', `bookings/${bookingId}`, {
      title: first.title, roomName: first.roomName, count: targets.length, reason, ownerUid: first.userId,
    }, tx);
    return targets.map((t) => ({ id: t.ref.id, ...t.data, status: approve ? 'approved' : 'rejected', rejectReason: reason }));
  });

  await notifyBookingEvent(approve ? 'approved' : 'rejected', actor.companyId, done, actor, { reason })
    .catch((err) => logger.error('notify failed', { err: String(err) }));
  return { count: done.length };
}, { secrets: NOTIFY_SECRETS });
