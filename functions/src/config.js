// ค่าตั้งต้นของระบบ — แก้ได้ที่ไฟล์นี้ (ระดับระบบ) หรือหน้า "ตั้งค่า" ของแต่ละบริษัท (ระดับบริษัท)
import { defineSecret, defineString, defineBoolean } from 'firebase-functions/params';

export const REGION = 'asia-southeast1';
export const TIME_ZONE = 'Asia/Bangkok';

/**
 * ขนาดช่องเวลา (นาที) ใช้สร้าง bookingSlots เพื่อกันการจองชน
 * ⚠️ ห้ามเปลี่ยนหลังมีการจองจริงแล้ว เพราะ ID ของช่องเวลาเดิมจะไม่ตรงกับช่องใหม่ ทำให้ตรวจการชนไม่ได้
 */
export const SLOT_MINUTES = 30;

// Secrets (เก็บใน Google Secret Manager — ตั้งด้วย firebase functions:secrets:set RESEND_API_KEY)
export const RESEND_API_KEY = defineSecret('RESEND_API_KEY');

// Params (firebase deploy จะถามค่าครั้งแรก แล้วเก็บใน functions/.env.<projectId> ซึ่งไม่ถูก commit)
export const EMAIL_FROM = defineString('EMAIL_FROM', {
  description: 'อีเมลผู้ส่ง เช่น "ระบบจองห้องประชุม <booking@yourdomain.com>" (โดเมนต้องยืนยันใน Resend แล้ว)',
});
export const APP_URL = defineString('APP_URL', {
  description: 'URL หน้าเว็บบน Vercel เช่น https://meeting-space-jjm17.vercel.app (ใช้สร้างลิงก์ในอีเมลและลิงก์เชิญ)',
});
export const ENFORCE_APP_CHECK = defineBoolean('ENFORCE_APP_CHECK', {
  default: false,
  description: 'บังคับ App Check กับ Callable Functions (ตั้ง true หลังตั้ง reCAPTCHA Enterprise site key บน Vercel แล้ว)',
});

/** กฎธุรกิจตั้งต้นของบริษัทใหม่ (บันทึกที่ companies/{id}/settings/general — Admin แก้ได้ในหน้า "ตั้งค่า") */
export const DEFAULT_SETTINGS = Object.freeze({
  maxAdvanceDays: 30,            // จองล่วงหน้าได้ไม่เกิน (วัน)
  maxDurationMinutes: 240,       // จองครั้งละไม่เกิน (นาที) = 4 ชม.
  minDurationMinutes: 30,        // จองขั้นต่ำ (นาที)
  businessStart: '08:00',        // เวลาเริ่มทำการ
  businessEnd: '18:00',          // เวลาปิดทำการ
  workingDays: [1, 2, 3, 4, 5],  // วันทำการ 0=อาทิตย์ … 6=เสาร์
  checkInRequired: true,         // ต้อง Check-in หรือไม่
  checkInOpenMinutesBefore: 15,  // Check-in ได้ก่อนเริ่ม (นาที)
  checkInGraceMinutes: 15,       // ไม่ Check-in ภายในกี่นาทีหลังเริ่ม → ปล่อยห้องอัตโนมัติ
  reminderMinutes: 15,           // เตือนก่อนเริ่ม (นาที)
  maxRecurringOccurrences: 20,   // จองซ้ำได้สูงสุดกี่ครั้งต่อชุด
  maxRecurringAdvanceDays: 90,   // จองซ้ำล่วงหน้าได้ไม่เกิน (วัน) — อนุญาตไกลกว่าการจองปกติ
  allowUserEditAfterApproval: true, // ผู้จองแก้ไขการจองที่อนุมัติแล้วได้ (ถ้าห้องต้องอนุมัติ จะกลับไปรออนุมัติ)
  notifyAdminsOnPending: true,   // แจ้ง Admin ทางอีเมลเมื่อมีการจองรออนุมัติ
});

/** ขอบเขตค่าที่ Admin ตั้งได้ (ตรวจใน updateSettings) */
export const SETTINGS_LIMITS = Object.freeze({
  maxAdvanceDays: [1, 365],
  maxDurationMinutes: [SLOT_MINUTES, 24 * 60],
  minDurationMinutes: [SLOT_MINUTES, 24 * 60],
  checkInOpenMinutesBefore: [0, 120],
  checkInGraceMinutes: [5, 120],
  reminderMinutes: [5, 24 * 60],
  maxRecurringOccurrences: [2, 100],
  maxRecurringAdvanceDays: [7, 365],
});

/** แพ็กเกจของบริษัท (ยังไม่มีระบบชำระเงิน — เจ้าของบริษัทเลือกได้เอง) */
export const PLANS = Object.freeze({
  free: { label: 'Free', maxRooms: 3, maxUsers: 20 },
  pro: { label: 'Pro', maxRooms: 20, maxUsers: 200 },
  enterprise: { label: 'Enterprise', maxRooms: 500, maxUsers: 10000 },
});
export const DEFAULT_PLAN = 'free';

export const ROLES = Object.freeze(['company', 'admin', 'user']);
export const ADMIN_ROLES = Object.freeze(['company', 'admin']);
