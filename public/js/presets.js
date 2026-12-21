// เทมเพลตสำเร็จรูป: ชุดอุปกรณ์มาตรฐาน · แบบห้องประชุม · ชุดกฎการจอง

/** อุปกรณ์ห้องประชุมทั่วไป (key ใช้จับคู่กับเทมเพลตห้อง) */
export const EQUIPMENT_PRESETS = [
  { key: 'tv', name: 'จอทีวี / จอแสดงผล', description: 'ต่อโน้ตบุ๊กผ่าน HDMI', quantity: 1, portable: false, on: true },
  { key: 'projector', name: 'โปรเจกเตอร์', description: 'พร้อมจอรับภาพ', quantity: 1, portable: false, on: true },
  { key: 'hdmi', name: 'สาย HDMI / ตัวแปลง USB-C', description: 'สำหรับต่อโน้ตบุ๊ก', quantity: 2, portable: false, on: true },
  { key: 'conf', name: 'ชุดประชุมออนไลน์', description: 'กล้อง + ไมค์ + ลำโพง (Zoom / Teams / Meet)', quantity: 1, portable: false, on: true },
  { key: 'whiteboard', name: 'ไวท์บอร์ด', description: 'พร้อมปากกาและแปรงลบ', quantity: 1, portable: false, on: true },
  { key: 'power', name: 'ปลั๊กพ่วง', description: '', quantity: 2, portable: false, on: true },
  { key: 'wifi', name: 'Wi-Fi', description: 'ติดรหัส Wi-Fi ไว้ในห้อง', quantity: 1, portable: false, on: true },
  { key: 'aircon', name: 'เครื่องปรับอากาศ', description: '', quantity: 1, portable: false, on: true },
  { key: 'mic', name: 'ไมค์ลอย', description: 'ยืมไปใช้ห้องอื่นได้', quantity: 2, portable: true, on: false },
  { key: 'speaker', name: 'ลำโพงพกพา', description: 'ยืมไปใช้ห้องอื่นได้', quantity: 1, portable: true, on: false },
  { key: 'clicker', name: 'รีโมตเปลี่ยนสไลด์ (Clicker)', description: 'ยืมไปใช้ห้องอื่นได้', quantity: 1, portable: true, on: false },
  { key: 'flipchart', name: 'ฟลิปชาร์ต', description: 'ขาตั้ง + กระดาษ', quantity: 1, portable: true, on: false },
  { key: 'drinks', name: 'ชุดน้ำดื่ม / กาแฟ', description: 'แจ้งล่วงหน้าในหมายเหตุการจอง', quantity: 1, portable: true, on: false },
];

/** แบบห้อง (equipment = key ของอุปกรณ์ที่ห้องแบบนี้มักมี) */
export const ROOM_TEMPLATES = [
  { key: 'huddle', name: 'ห้องคุยงาน', capacity: 4, equipment: ['tv', 'hdmi', 'power', 'wifi', 'aircon'], requiresApproval: false, color: '#0891b2', hint: '2–4 คน คุยงานด่วน' },
  { key: 'small', name: 'ห้องประชุมเล็ก', capacity: 8, equipment: ['tv', 'hdmi', 'conf', 'whiteboard', 'power', 'wifi', 'aircon'], requiresApproval: false, color: '#2563eb', hint: '6–8 คน ประชุมทีม' },
  { key: 'large', name: 'ห้องประชุมใหญ่', capacity: 16, equipment: ['projector', 'hdmi', 'conf', 'whiteboard', 'power', 'wifi', 'aircon'], requiresApproval: false, color: '#16a34a', hint: '12–20 คน ประชุมแผนก' },
  { key: 'board', name: 'ห้องผู้บริหาร', capacity: 12, equipment: ['tv', 'hdmi', 'conf', 'whiteboard', 'power', 'wifi', 'aircon'], requiresApproval: true, color: '#7c3aed', hint: 'Boardroom ต้องอนุมัติ' },
  { key: 'training', name: 'ห้องอบรม / สัมมนา', capacity: 30, equipment: ['projector', 'hdmi', 'power', 'wifi', 'aircon'], requiresApproval: true, color: '#ea580c', hint: '30+ คน ต้องอนุมัติ' },
];

/** ชุดกฎการจอง (ค่าที่ส่งไป updateSettings) */
export const RULE_PRESETS = [
  {
    key: 'standard', name: 'ทั่วไป', hint: 'เหมาะกับบริษัทส่วนใหญ่',
    values: { businessStart: '08:00', businessEnd: '18:00', workingDays: [1, 2, 3, 4, 5], maxAdvanceDays: 30, maxDurationMinutes: 240, minDurationMinutes: 30, checkInRequired: true, checkInGraceMinutes: 15 },
  },
  {
    key: 'strict', name: 'เข้มงวด', hint: 'ห้องน้อย คนจองเยอะ',
    values: { businessStart: '08:00', businessEnd: '18:00', workingDays: [1, 2, 3, 4, 5], maxAdvanceDays: 14, maxDurationMinutes: 120, minDurationMinutes: 30, checkInRequired: true, checkInGraceMinutes: 10 },
  },
  {
    key: 'flexible', name: 'ยืดหยุ่น', hint: 'ทำงานถึงค่ำหรือวันเสาร์',
    values: { businessStart: '07:00', businessEnd: '20:00', workingDays: [1, 2, 3, 4, 5, 6], maxAdvanceDays: 60, maxDurationMinutes: 480, minDurationMinutes: 30, checkInRequired: false, checkInGraceMinutes: 15 },
  },
];

const DAY = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
/** สรุปกฎเป็นข้อความสั้น */
export function ruleSummary(v) {
  const days = v.workingDays.length === 5 && v.workingDays.every((d, i) => d === i + 1) ? 'จ.–ศ.'
    : v.workingDays.length === 6 && v.workingDays[5] === 6 ? 'จ.–ส.' : v.workingDays.map((d) => DAY[d]).join(' ');
  const h = v.maxDurationMinutes / 60;
  return [
    `${days} ${v.businessStart}–${v.businessEnd} น.`,
    `จองครั้งละไม่เกิน ${Number.isInteger(h) ? h : h.toFixed(1)} ชม.`,
    `ล่วงหน้าได้ ${v.maxAdvanceDays} วัน`,
    v.checkInRequired ? `ไม่ Check-in ภายใน ${v.checkInGraceMinutes} นาที ปล่อยห้องอัตโนมัติ` : 'ไม่บังคับ Check-in',
  ];
}
