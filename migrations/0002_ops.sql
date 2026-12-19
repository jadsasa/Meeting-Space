-- งานดูแลระบบ: สถานะงานตั้งเวลา (สำรองข้อมูลรายสัปดาห์ / แจ้งเตือน) และบันทึกข้อผิดพลาดของระบบ

CREATE TABLE system_state (
  key         TEXT PRIMARY KEY,             -- เช่น backup:<companyId>, alert:last
  value       TEXT NOT NULL DEFAULT '',
  updated_at  INTEGER NOT NULL
);

CREATE TABLE error_events (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  at      INTEGER NOT NULL,
  source  TEXT NOT NULL,                    -- api:<path> หรือ cron
  message TEXT NOT NULL
);
CREATE INDEX idx_error_events_at ON error_events(at);
