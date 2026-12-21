// ค่าตั้งต้นของระบบ — แก้ได้ที่ไฟล์นี้ (ระดับระบบ) หรือหน้า "กฎการจอง" ของแต่ละบริษัท (ระดับบริษัท)

export const TIME_ZONE = 'Asia/Bangkok';

/**
 * ขนาดช่องเวลา (นาที) ใช้สร้าง booking_slots เพื่อกันการจองชน
 * ⚠️ ห้ามเปลี่ยนหลังมีการจองจริงแล้ว เพราะช่องเวลาเดิมจะไม่ตรงกับช่องใหม่ ทำให้ตรวจการชนไม่ได้
 */
export const SLOT_MINUTES = 30;

/** การเข้ารหัสรหัสผ่าน: PBKDF2-SHA256
 *  Workers แพ็กเกจฟรีจำกัด CPU 10 ms/request จึงใช้รอบน้อยกว่าคำแนะนำทั่วไป (ชดเชยด้วยการจำกัดการลองล็อกอิน)
 *  ค่ารอบถูกเก็บไว้ในแต่ละ hash — เพิ่มได้ภายหลัง ระบบจะ hash ใหม่ให้อัตโนมัติเมื่อผู้ใช้ล็อกอิน */
export const PASSWORD_ITERATIONS = 20_000;
export const PASSWORD_MIN_LENGTH = 8;
export const SESSION_DAYS = 14;
export const RESET_TOKEN_MINUTES = 60;
/** จำกัดการลองล็อกอิน ใน WINDOW นาที: ต่ออีเมล 8 ครั้ง, ต่อ IP 40 ครั้ง (สำนักงานมักใช้ IP เดียวกันทั้งตึก) */
export const LOGIN_MAX_ATTEMPTS = 8;
export const LOGIN_MAX_ATTEMPTS_PER_IP = 40;
export const LOGIN_WINDOW_MINUTES = 15;
/** อีเมลที่ส่งได้ต่อรอบงานตั้งเวลา (แพ็กเกจฟรีเรียกบริการภายนอกได้ 50 ครั้ง/รอบ) */
export const MAX_EMAILS_PER_RUN = 40;

/** กฎธุรกิจตั้งต้นของบริษัทใหม่ (Admin แก้ได้ในหน้า "กฎการจอง") */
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
  maxRecurringAdvanceDays: 90,   // จองซ้ำล่วงหน้าได้ไม่เกิน (วัน)
  allowUserEditAfterApproval: true,
  notifyAdminsOnPending: true,
});

/** ขอบเขตค่าที่ Admin ตั้งได้ */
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

/**
 * ระบบใช้ภายในบริษัท ไม่มีแพ็กเกจขาย — จำกัดไว้สูงพอสำหรับบริษัทเล็ก/กลาง เพื่อกันการกรอกผิดหรือถูกใช้ในทางที่ผิดเท่านั้น
 * (คงชื่อ PLANS ไว้เพื่อรองรับข้อมูลเดิมที่มีค่า plan ในฐานข้อมูล)
 */
export const LIMITS = Object.freeze({ label: 'ระบบ', maxRooms: 200, maxUsers: 1000 });
export const PLANS = Object.freeze({ free: LIMITS, pro: LIMITS, enterprise: LIMITS });
export const DEFAULT_PLAN = 'free';
export const ADMIN_ROLES = Object.freeze(['company', 'admin']);
/** อนุมัติ/ปฏิเสธการจองได้: ผู้ดูแลระบบ + ผู้อนุมัติ (ผู้อนุมัติจัดการห้อง/อุปกรณ์/ผู้ใช้/กฎไม่ได้) */
export const APPROVER_ROLES = Object.freeze(['company', 'admin', 'approver']);
