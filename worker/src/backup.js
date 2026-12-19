// สำรองข้อมูลของบริษัทเป็น JSON (ดาวน์โหลดเองจากหน้า "บริษัทและแพ็กเกจ" และส่งอีเมลให้เจ้าของบริษัททุกสัปดาห์)
// เก็บเป็นแถวดิบของตาราง (ชื่อคอลัมน์ตรงกับฐานข้อมูล) เพื่อใช้กู้คืน/ย้ายระบบได้ — ไม่มีรหัสผ่านหรือ session

export const BACKUP_LIMITS = { bookings: 20_000, auditLogs: 5_000 };

export async function buildCompanyBackup(db, companyId) {
  const [company, members, rooms, equipment, invites, bookings, audit] = await db.batch([
    db.prepare('SELECT * FROM companies WHERE id = ?').bind(companyId),
    db.prepare('SELECT * FROM members WHERE company_id = ? ORDER BY created_at').bind(companyId),
    db.prepare('SELECT * FROM rooms WHERE company_id = ? ORDER BY sort_order, name').bind(companyId),
    db.prepare('SELECT * FROM equipment WHERE company_id = ? ORDER BY name').bind(companyId),
    db.prepare('SELECT * FROM invites WHERE company_id = ? ORDER BY created_at').bind(companyId),
    db.prepare('SELECT * FROM bookings WHERE company_id = ? ORDER BY start DESC LIMIT ?').bind(companyId, BACKUP_LIMITS.bookings),
    db.prepare('SELECT * FROM audit_logs WHERE company_id = ? ORDER BY at DESC LIMIT ?').bind(companyId, BACKUP_LIMITS.auditLogs),
  ]);
  return {
    format: 'meeting-space-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    note: `การจองล่าสุดไม่เกิน ${BACKUP_LIMITS.bookings.toLocaleString()} รายการ และประวัติการใช้งานล่าสุดไม่เกิน ${BACKUP_LIMITS.auditLogs.toLocaleString()} รายการ`,
    company: company.results[0] || null,
    members: members.results,
    rooms: rooms.results,
    equipment: equipment.results,
    invites: invites.results,
    bookings: bookings.results,
    auditLogs: audit.results,
  };
}
