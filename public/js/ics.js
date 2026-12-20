// สร้างไฟล์ปฏิทิน .ics (RFC 5545) — ใช้ร่วมกันทั้งหน้าเว็บ (ปุ่ม "เพิ่มลงปฏิทิน") และ Worker (ไฟล์แนบในอีเมล)
// ไม่มีการใช้ DOM จึง import ได้ทั้งสองฝั่ง

const pad = (n) => String(n).padStart(2, '0');

/** เวลาแบบ UTC: 20261221T030000Z */
function utc(v) {
  const d = new Date(v);
  return `${d.getUTCFullYear()}${pad(d.getUTCMonth() + 1)}${pad(d.getUTCDate())}T${pad(d.getUTCHours())}${pad(d.getUTCMinutes())}${pad(d.getUTCSeconds())}Z`;
}

/** escape ตามสเปก: \ ; , และขึ้นบรรทัดใหม่ */
const text = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

const enc = new TextEncoder();

/** พับบรรทัดที่ยาวเกิน 75 ไบต์ (นับไบต์ UTF-8 — อักษรไทยใช้ 3 ไบต์ต่อตัว) */
function fold(line) {
  if (enc.encode(line).length <= 75) return line;
  const out = [];
  let cur = '';
  let bytes = 0;
  for (const ch of line) {
    const n = enc.encode(ch).length;
    const limit = out.length ? 74 : 75; // บรรทัดต่อ ๆ ไปขึ้นต้นด้วยช่องว่าง 1 ไบต์
    if (bytes + n > limit) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch;
    bytes += n;
  }
  out.push(cur);
  return out.join('\r\n ');
}

/**
 * @param {object[]} bookings รายการจอง (รูปแบบเดียวกับ toBooking: start/end เป็น ms หรือวันที่)
 * @param {{companyName?: string, appUrl?: string, cancelled?: boolean}} opts
 * @returns {string} เนื้อหาไฟล์ .ics
 */
export function buildIcs(bookings, opts = {}) {
  const now = utc(Date.now());
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Meeting Space//Room Booking//TH',
    'CALSCALE:GREGORIAN',
    `METHOD:${opts.cancelled ? 'CANCEL' : 'PUBLISH'}`,
    `X-WR-CALNAME:${text(opts.companyName ? `ห้องประชุม ${opts.companyName}` : 'ห้องประชุม')}`,
  ];
  for (const b of bookings) {
    const desc = [
      b.roomName && `ห้อง: ${b.roomName}`,
      b.userName && `ผู้จอง: ${b.userName}`,
      b.attendees?.length && `ผู้เข้าร่วม: ${b.attendees.map((a) => a.name).join(', ')}`,
      b.equipmentNames?.length && `อุปกรณ์: ${b.equipmentNames.join(', ')}`,
      b.meetingUrl && `ประชุมออนไลน์: ${b.meetingUrl}`,
      b.note && `หมายเหตุ: ${b.note}`,
      opts.appUrl && `จัดการการจอง: ${opts.appUrl}/app#/my-bookings`,
    ].filter(Boolean).join('\n');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${b.id}@meeting-space`,
      `DTSTAMP:${now}`,
      `SEQUENCE:${Math.max(0, Math.floor(Number(new Date(b.updatedAt || Date.now())) / 1000) - 1_700_000_000)}`,
      `DTSTART:${utc(b.start)}`,
      `DTEND:${utc(b.end)}`,
      `SUMMARY:${text(b.title)}`,
      `LOCATION:${text(b.meetingUrl ? `${b.roomName} / ${b.meetingUrl}` : b.roomName)}`,
      ...(b.meetingUrl ? [`URL:${b.meetingUrl}`] : []),
      `DESCRIPTION:${text(desc)}`,
      `STATUS:${opts.cancelled ? 'CANCELLED' : 'CONFIRMED'}`,
    );
    if (!opts.cancelled) lines.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:ใกล้ถึงเวลาประชุม', 'TRIGGER:-PT15M', 'END:VALARM');
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}
