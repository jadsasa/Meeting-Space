// ศูนย์กลางการแจ้งเตือน: เลือกผู้รับตามประเภทเหตุการณ์ แล้วส่งผ่านทุกช่องทางที่เปิดใช้
// เพิ่มช่องทางใหม่ได้โดยเพิ่ม provider ใน PROVIDERS (ต้องมี name, isEnabled(), send())
import { db, col, logger, getSettings } from '../common.js';
import { APP_URL, RESEND_API_KEY } from '../config.js';
import { emailProvider } from './providers/email.js';
import { lineProvider, LINE_TOKEN } from './providers/line.js';
import { render } from './templates.js';

const PROVIDERS = [emailProvider, lineProvider];

/** secrets ที่ฟังก์ชันซึ่งส่งแจ้งเตือนต้องประกาศ */
export const NOTIFY_SECRETS = [RESEND_API_KEY, ...(LINE_TOKEN ? [LINE_TOKEN] : [])];

async function companyName(companyId) {
  const snap = await db.collection('companies').doc(companyId).get();
  return snap.get('name') || 'บริษัท';
}

async function adminRecipients(companyId) {
  const snap = await col(companyId, 'users').where('role', 'in', ['admin', 'company']).get();
  return snap.docs.filter((d) => d.get('active') === true).map((d) => ({ email: d.get('email'), lineUserId: d.get('lineUserId') || null, uid: d.id }));
}

async function lineIdsFor(companyId, uids) {
  if (!lineProvider.isEnabled() || !uids.length) return [];
  const snaps = await db.getAll(...[...new Set(uids)].map((uid) => col(companyId, 'users').doc(uid)));
  return snaps.map((s) => s.get('lineUserId')).filter(Boolean);
}

async function dispatch(companyId, type, bookings, recipients, meta) {
  const msg = render(type, bookings, meta);
  const emails = recipients.map((r) => r.email).filter(Boolean);
  const lineIds = await lineIdsFor(companyId, recipients.map((r) => r.uid).filter(Boolean));
  const idempotencyKey = `${companyId}-${type}-${bookings[0].id}-${meta.version || ''}`.slice(0, 250);

  await Promise.all(PROVIDERS.filter((p) => p.isEnabled()).map(async (p) => {
    try {
      if (p.name === 'email') await p.send({ to: emails, subject: msg.subject, html: msg.html, text: msg.text, idempotencyKey });
      if (p.name === 'line') await p.send({ lineUserIds: lineIds, text: msg.text });
    } catch (err) {
      logger.error(`notify via ${p.name} failed`, { type, companyId, bookingId: bookings[0].id, err: String(err) });
    }
  }));
}

/**
 * แจ้งเหตุการณ์ของการจอง
 * @param {'created'|'pending'|'approved'|'rejected'|'updated'|'cancelled'|'reminder'|'released'|'expired'} type
 * @param {string} companyId
 * @param {object[]} bookings รายการในชุดเดียวกัน (มีฟิลด์ id, title, roomName, start, end, userId, userEmail ...)
 * @param {{uid?:string, name?:string, email?:string}} [actor]
 */
export async function notifyBookingEvent(type, companyId, bookings, actor = {}, extra = {}) {
  if (!bookings?.length) return;
  if (!PROVIDERS.some((p) => p.isEnabled())) {
    logger.info('ยังไม่ได้ตั้งค่าช่องทางแจ้งเตือน — ข้ามการส่ง', { type });
    return;
  }
  const [name, settings] = await Promise.all([companyName(companyId), getSettings(companyId)]);
  const meta = {
    appUrl: APP_URL.value().replace(/\/$/, ''),
    companyName: name,
    actorName: actor.name || actor.email || '',
    reminderMinutes: settings.reminderMinutes,
    version: extra.version || Date.now(),
    ...extra,
  };
  const b = bookings[0];
  const booker = { email: b.userEmail, uid: b.userId };

  switch (type) {
    case 'pending': {
      await dispatch(companyId, 'pending', bookings, [booker], meta);
      if (settings.notifyAdminsOnPending) {
        const admins = (await adminRecipients(companyId)).filter((a) => a.uid !== b.userId);
        if (admins.length) await dispatch(companyId, 'pendingAdmin', bookings, admins, meta);
      }
      break;
    }
    case 'reminder': {
      const attendees = (b.attendees || []).map((a) => ({ email: a.email, uid: a.uid }));
      await dispatch(companyId, 'reminder', bookings, [booker, ...attendees], meta);
      break;
    }
    case 'cancelled': {
      // แจ้งผู้จอง และผู้เข้าร่วมที่มีอีเมล ให้รู้ว่าไม่ต้องมาประชุม
      const attendees = (b.attendees || []).map((a) => ({ email: a.email, uid: a.uid }));
      await dispatch(companyId, 'cancelled', bookings, [booker, ...attendees], meta);
      break;
    }
    default:
      await dispatch(companyId, type, bookings, [booker], meta);
  }
}
