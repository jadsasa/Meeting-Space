// วันที่/เวลา: แสดงเป็น พ.ศ. ตามเวลา Asia/Bangkok (UTC+7 ไม่มี Daylight Saving)
export const TZ = 'Asia/Bangkok';
const OFFSET_MS = 7 * 60 * 60 * 1000;
const LOCALE = 'th-TH-u-ca-buddhist';

const fmt = (opts) => new Intl.DateTimeFormat(LOCALE, { timeZone: TZ, ...opts });
const F = {
  date: fmt({ day: 'numeric', month: 'short', year: 'numeric' }),
  dateLong: fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
  dayMonth: fmt({ weekday: 'short', day: 'numeric', month: 'short' }),
  monthYear: fmt({ month: 'long', year: 'numeric' }),
  time: new Intl.DateTimeFormat('th-TH', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }),
  weekday: fmt({ weekday: 'short' }),
};

export const toDate = (v) => (v?.toDate ? v.toDate() : v instanceof Date ? v : new Date(v));

export const fmtDate = (d) => F.date.format(toDate(d));            // 19 ธ.ค. 2569
export const fmtDateLong = (d) => F.dateLong.format(toDate(d));    // วันเสาร์ที่ 19 ธันวาคม 2569
export const fmtDayMonth = (d) => F.dayMonth.format(toDate(d));    // ส. 19 ธ.ค.
export const fmtMonthYear = (d) => F.monthYear.format(toDate(d));  // ธันวาคม 2569
export const fmtTime = (d) => F.time.format(toDate(d));            // 08:30
export const fmtWeekday = (d) => F.weekday.format(toDate(d));
export const fmtDateTime = (d) => `${fmtDate(d)} ${fmtTime(d)} น.`;
export const fmtRange = (s, e) => {
  const a = toDate(s), b = toDate(e);
  return `${fmtDate(a)} ${fmtTime(a)}–${fmtTime(b)} น.`;
};

/** ส่วนประกอบของวันเวลาในเขตเวลากรุงเทพ (ปี ค.ศ.) */
export function bkkParts(d) {
  const t = new Date(toDate(d).getTime() + OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes(), dow: t.getUTCDay() };
}

/** สร้าง Date จากวันเวลาแบบกรุงเทพ */
export const bkkDate = (y, m, d, hh = 0, mm = 0) => new Date(Date.UTC(y, m - 1, d, hh, mm) - OFFSET_MS);

const pad = (n) => String(n).padStart(2, '0');
/** "YYYY-MM-DD" (ค.ศ.) ตามเวลากรุงเทพ ใช้กับ <input type="date"> */
export function toInputDate(d) {
  const p = bkkParts(d);
  return `${p.y}-${pad(p.m)}-${pad(p.d)}`;
}
export const toHHMM = (d) => { const p = bkkParts(d); return `${pad(p.hh)}:${pad(p.mm)}`; };

/** รวม "YYYY-MM-DD" + "HH:MM" (เวลากรุงเทพ) เป็น Date */
export function fromInput(dateStr, timeStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = timeStr.split(':').map(Number);
  return bkkDate(y, m, d, hh, mm);
}

export const startOfBkkDay = (d) => { const p = bkkParts(d); return bkkDate(p.y, p.m, p.d); };
export const addDays = (d, n) => new Date(toDate(d).getTime() + n * 86_400_000);

/** ตัวเลือกเวลาเป็นช่วง ๆ เช่น 08:00, 08:30 … */
export function timeOptions(start = '08:00', end = '18:00', step = 30) {
  const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
  const out = [];
  for (let t = toMin(start); t <= toMin(end); t += step) out.push(`${pad(Math.floor(t / 60))}:${pad(t % 60)}`);
  return out;
}

export function durationText(minutes) {
  const h = Math.floor(minutes / 60), m = minutes % 60;
  return [h && `${h} ชม.`, m && `${m} นาที`].filter(Boolean).join(' ') || '0 นาที';
}

export const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
