// เนื้อหาข้อความแจ้งเตือน (อีเมล HTML + ข้อความล้วนสำหรับ LINE)
const TZ = 'Asia/Bangkok';
const toDate = (v) => (v?.toDate ? v.toDate() : new Date(v));
const fmtDate = (d) => new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(toDate(d));
const fmtTime = (d) => new Intl.DateTimeFormat('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(toDate(d));
export const whenText = (b) => `${fmtDate(b.start)} เวลา ${fmtTime(b.start)}–${fmtTime(b.end)} น.`;

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ไอคอน Icons8 (Plasticine, PNG 100px — ใช้ฟรีโดยมีลิงก์ icons8.com ท้ายอีเมล)
export const ICON_URL = (name) => `https://img.icons8.com/plasticine/100/${name}.png`;
export const ICONS8_FOOTER = 'ไอคอนโดย <a href="https://icons8.com" style="color:#94a3b8">Icons8</a>';
const ICON = {
  created: 'checked', pending: 'clock', pendingAdmin: 'approval', approved: 'checked', rejected: 'cancel', updated: 'edit',
  cancelled: 'cancel', reminder: 'alarm', released: 'meeting-room', expired: 'clock',
};

const HEAD = {
  created: { color: '#2563eb', title: 'ยืนยันการจองห้องประชุม', intro: 'การจองของคุณได้รับการยืนยันแล้ว' },
  pending: { color: '#d97706', title: 'การจองรออนุมัติ', intro: 'การจองของคุณถูกส่งให้ผู้ดูแลอนุมัติแล้ว จะแจ้งผลให้ทราบอีกครั้ง' },
  pendingAdmin: { color: '#d97706', title: 'มีการจองห้องรออนุมัติ', intro: 'มีคำขอจองห้องประชุมที่รอการอนุมัติจากคุณ' },
  approved: { color: '#16a34a', title: 'การจองได้รับอนุมัติ', intro: 'ผู้ดูแลอนุมัติการจองของคุณแล้ว' },
  rejected: { color: '#dc2626', title: 'การจองไม่ได้รับอนุมัติ', intro: 'ขออภัย ผู้ดูแลไม่อนุมัติการจองนี้' },
  updated: { color: '#2563eb', title: 'การจองถูกแก้ไข', intro: 'รายละเอียดการจองของคุณมีการเปลี่ยนแปลง' },
  cancelled: { color: '#dc2626', title: 'การจองถูกยกเลิก', intro: 'การจองต่อไปนี้ถูกยกเลิกแล้ว' },
  reminder: { color: '#7c3aed', title: 'ใกล้ถึงเวลาประชุม', intro: 'การประชุมของคุณกำลังจะเริ่ม' },
  released: { color: '#dc2626', title: 'ระบบปล่อยห้องอัตโนมัติ', intro: 'ไม่มีการ Check-in ภายในเวลาที่กำหนด ระบบจึงปล่อยห้องให้ผู้อื่นจองได้' },
  expired: { color: '#dc2626', title: 'การจองหมดเวลาอนุมัติ', intro: 'การจองนี้ไม่ได้รับการอนุมัติก่อนเวลาเริ่ม ระบบจึงยกเลิกให้อัตโนมัติ' },
};

/**
 * @param {string} type
 * @param {object[]} bookings (ชุดเดียวกัน — จองซ้ำจะมีหลายรายการ)
 * @param {{appUrl: string, companyName: string, actorName?: string, reason?: string, reminderMinutes?: number}} meta
 */
export function render(type, bookings, meta) {
  const h = HEAD[type];
  const b = bookings[0];
  const many = bookings.length > 1;
  const reason = meta.reason || b.cancelReason || b.rejectReason || '';
  const intro = type === 'reminder' ? `การประชุมจะเริ่มในอีก ${meta.reminderMinutes} นาที${b.checkInDeadline ? ' อย่าลืม Check-in เมื่อเข้าห้อง' : ''}` : h.intro;
  const link = type === 'pendingAdmin' ? `${meta.appUrl}/app#/admin/approvals` : `${meta.appUrl}/app#/my-bookings`;

  const subject = `[${meta.companyName}] ${h.title}: ${b.title} (${b.roomName})`;
  const dates = bookings.slice(0, 30).map(whenText);
  const rows = [
    ['หัวข้อ', b.title],
    ['ห้อง', b.roomName],
    [many ? `วันเวลา (${bookings.length} ครั้ง)` : 'วันเวลา', dates.join('\n') + (bookings.length > 30 ? `\nและอีก ${bookings.length - 30} ครั้ง` : '')],
    ['ผู้จอง', `${b.userName} (${b.userEmail})`],
    b.attendees?.length ? ['ผู้เข้าร่วม', b.attendees.map((a) => a.name).join(', ')] : null,
    b.equipmentNames?.length ? ['อุปกรณ์', b.equipmentNames.join(', ')] : null,
    b.meetingUrl ? ['ประชุมออนไลน์', b.meetingUrl] : null,
    b.note ? ['หมายเหตุ', b.note] : null,
    reason ? ['เหตุผล', reason] : null,
    meta.actorName && ['cancelled', 'approved', 'rejected', 'updated'].includes(type) ? ['ดำเนินการโดย', meta.actorName] : null,
  ].filter(Boolean);

  const text = [`${h.title}`, intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', `ดูรายละเอียด: ${link}`].join('\n');

  const html = `<!doctype html><html lang="th"><body style="margin:0;background:#f1f5f9;font-family:Prompt,'Segoe UI',Tahoma,sans-serif;color:#0f172a">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px"><tr><td align="center">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 4px 18px rgba(15,23,42,.08)">
    <tr><td style="background:${h.color};padding:20px 24px;color:#fff">
      <table role="presentation" cellspacing="0" cellpadding="0"><tr>
        <td style="padding-right:14px;vertical-align:middle"><img src="${ICON_URL(ICON[type] || 'calendar')}" width="52" height="52" alt="" style="display:block;background:#ffffff;border-radius:14px;padding:4px"></td>
        <td style="vertical-align:middle;color:#fff"><div style="font-size:13px;opacity:.9">${esc(meta.companyName)} · ระบบจองห้องประชุม</div>
        <div style="font-size:20px;font-weight:600;margin-top:4px">${esc(h.title)}</div></td></tr></table></td></tr>
    <tr><td style="padding:20px 24px">
      <p style="margin:0 0 16px;font-size:15px">${esc(intro)}</p>
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font-size:14px;border-collapse:collapse">
        ${rows.map(([k, v]) => `<tr><td style="padding:8px 0;color:#64748b;width:120px;vertical-align:top;border-bottom:1px solid #f1f5f9">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #f1f5f9;white-space:pre-line">${esc(v)}</td></tr>`).join('')}
      </table>
      <p style="margin:24px 0 4px">${b.meetingUrl && !['cancelled', 'rejected', 'released', 'expired'].includes(type) ? `<a href="${esc(b.meetingUrl)}" style="display:inline-block;background:#16a34a;color:#fff;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:500;margin:0 8px 8px 0">เข้าร่วมประชุมออนไลน์</a>` : ''}<a href="${esc(link)}" style="display:inline-block;background:${h.color};color:#fff;text-decoration:none;padding:10px 20px;border-radius:999px;font-weight:500">เปิดระบบจองห้องประชุม</a></p>
    </td></tr>
    <tr><td style="padding:14px 24px;background:#f8fafc;color:#94a3b8;font-size:12px">อีเมลนี้ส่งอัตโนมัติ กรุณาอย่าตอบกลับ · ${ICONS8_FOOTER}</td></tr>
  </table></td></tr></table></body></html>`;

  return { subject, text, html };
}
