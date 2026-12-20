-- ลิงก์ประชุมออนไลน์ (Teams / Zoom / Google Meet) ในการจอง
ALTER TABLE bookings ADD COLUMN meeting_url TEXT NOT NULL DEFAULT '';

-- หน้าจอสถานะหน้าห้อง (แท็บเล็ต): เก็บเฉพาะ SHA-256 ของโทเคน — ยกเลิก/สร้างใหม่ได้
ALTER TABLE rooms ADD COLUMN display_token_hash TEXT;
ALTER TABLE rooms ADD COLUMN display_created_at INTEGER;
CREATE UNIQUE INDEX idx_rooms_display_token ON rooms(display_token_hash) WHERE display_token_hash IS NOT NULL;
