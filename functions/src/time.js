// ฟังก์ชันเวลาและกฎการจอง (pure — ไม่แตะ Firestore, ทดสอบได้ด้วย node --test)
// เวลา Asia/Bangkok = UTC+7 ตลอดปี (ไม่มี Daylight Saving)
import { SLOT_MINUTES } from './config.js';

export const BKK_OFFSET_MS = 7 * 60 * 60 * 1000;
const MIN = 60_000;
const DAY = 86_400_000;

export function bkkParts(date) {
  const t = new Date(date.getTime() + BKK_OFFSET_MS);
  return { y: t.getUTCFullYear(), m: t.getUTCMonth() + 1, d: t.getUTCDate(), hh: t.getUTCHours(), mm: t.getUTCMinutes(), dow: t.getUTCDay() };
}
export const bkkDate = (y, m, d, hh = 0, mm = 0) => new Date(Date.UTC(y, m - 1, d, hh, mm) - BKK_OFFSET_MS);
export const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
export const minutesOfDay = (date) => { const p = bkkParts(date); return p.hh * 60 + p.mm; };
export const dateKey = (date) => { const p = bkkParts(date); return `${p.y}-${String(p.m).padStart(2, '0')}-${String(p.d).padStart(2, '0')}`; };

/** แปลงค่าจาก client (ISO string / millis) เป็น Date ที่ถูกต้อง */
export function parseDate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** เวลาเริ่มของทุกช่องในช่วง [start, end) */
export function slotStarts(start, end, slotMinutes = SLOT_MINUTES) {
  const out = [];
  for (let t = start.getTime(); t < end.getTime(); t += slotMinutes * MIN) out.push(new Date(t));
  return out;
}

/** ID เอกสาร bookingSlots = {roomId}_{slotStartISO} — ซ้ำ = ชน */
export const slotId = (roomId, slotStart) => `${roomId}_${slotStart.toISOString()}`;
export const slotIdsFor = (roomId, start, end, slotMinutes = SLOT_MINUTES) => slotStarts(start, end, slotMinutes).map((s) => slotId(roomId, s));

export const isAligned = (date, slotMinutes = SLOT_MINUTES) => date.getTime() % (slotMinutes * MIN) === 0;

const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];

/**
 * ตรวจกฎธุรกิจของการจอง 1 ช่วงเวลา
 * @returns {string|null} ข้อความ error ภาษาไทย หรือ null ถ้าผ่าน
 */
export function validateWindow({ start, end, now, settings, recurring = false, slotMinutes = SLOT_MINUTES }) {
  if (!(start instanceof Date) || !(end instanceof Date)) return 'วันเวลาไม่ถูกต้อง';
  if (end <= start) return 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม';
  if (!isAligned(start, slotMinutes) || !isAligned(end, slotMinutes)) return `เวลาเริ่มและสิ้นสุดต้องลงตัวทุก ${slotMinutes} นาที (เช่น 09:00, 09:30)`;
  if (start <= now) return 'ไม่สามารถจองเวลาที่ผ่านมาแล้วได้';

  const duration = (end - start) / MIN;
  if (duration < settings.minDurationMinutes) return `ต้องจองอย่างน้อย ${settings.minDurationMinutes} นาที`;
  if (duration > settings.maxDurationMinutes) return `จองได้ครั้งละไม่เกิน ${formatDuration(settings.maxDurationMinutes)}`;
  if (dateKey(start) !== dateKey(new Date(end.getTime() - 1))) return 'การจองต้องเริ่มและสิ้นสุดภายในวันเดียวกัน';

  const p = bkkParts(start);
  if (!settings.workingDays.includes(p.dow)) return `วัน${THAI_DAYS[p.dow]}ไม่ใช่วันทำการ`;
  const s = minutesOfDay(start);
  const e = s + duration;
  if (s < toMin(settings.businessStart) || e > toMin(settings.businessEnd)) {
    return `จองได้เฉพาะเวลาทำการ ${settings.businessStart}–${settings.businessEnd} น.`;
  }

  const maxDays = recurring ? settings.maxRecurringAdvanceDays : settings.maxAdvanceDays;
  if (start.getTime() > now.getTime() + maxDays * DAY) return `จองล่วงหน้าได้ไม่เกิน ${maxDays} วัน`;
  return null;
}

export function formatDuration(minutes) {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return [h && `${h} ชั่วโมง`, m && `${m} นาที`].filter(Boolean).join(' ');
}

/**
 * สร้างรายการวันเวลาของการจองซ้ำ (รวมครั้งแรก)
 * @param {{freq:'daily'|'weekly'|'monthly', interval?:number, until?:string(YYYY-MM-DD), count?:number}} rule
 * - daily: ข้ามวันที่ไม่ใช่วันทำการ (ไม่นับเป็นครั้ง)
 * - monthly: วันที่เดียวกันของทุกเดือน ข้ามเดือนที่ไม่มีวันที่นั้น (เช่น 31)
 */
export function expandRecurrence(start, end, rule, { maxOccurrences, workingDays } = {}) {
  const duration = end - start;
  const interval = Math.max(1, Math.min(12, Number(rule.interval) || 1));
  const count = rule.count ? Math.max(1, Math.floor(Number(rule.count))) : null;
  let untilMs = Infinity;
  if (rule.until) {
    const [y, m, d] = String(rule.until).split('-').map(Number);
    if (y && m && d) untilMs = bkkDate(y, m, d, 23, 59).getTime();
  }
  const limit = Math.min(count ?? Infinity, maxOccurrences ?? 100);
  const p = bkkParts(start);
  const out = [];

  for (let i = 0, guard = 0; out.length < limit && guard < 1000; i++, guard++) {
    let s;
    if (rule.freq === 'daily') s = new Date(start.getTime() + i * interval * DAY);
    else if (rule.freq === 'weekly') s = new Date(start.getTime() + i * interval * 7 * DAY);
    else if (rule.freq === 'monthly') {
      const mIndex = p.m - 1 + i * interval;
      const y = p.y + Math.floor(mIndex / 12);
      const m = (mIndex % 12) + 1;
      const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
      if (p.d > daysInMonth) continue;
      s = bkkDate(y, m, p.d, p.hh, p.mm);
    } else {
      throw new Error('invalid-freq');
    }
    if (s.getTime() > untilMs) break;
    if (rule.freq === 'daily' && workingDays && i > 0 && !workingDays.includes(bkkParts(s).dow)) continue;
    out.push({ start: s, end: new Date(s.getTime() + duration) });
  }
  return out;
}

/** เวลาที่ต้องส่งแจ้งเตือน และเส้นตาย Check-in */
export function deriveTimes(start, settings) {
  return {
    remindAt: new Date(start.getTime() - settings.reminderMinutes * MIN),
    checkInDeadline: settings.checkInRequired ? new Date(start.getTime() + settings.checkInGraceMinutes * MIN) : null,
  };
}
