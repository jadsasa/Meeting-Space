-- ระบบจองห้องประชุม (Multi-tenant) — Cloudflare D1 (SQLite)
-- เวลาทุกช่องเก็บเป็น Unix milliseconds (UTC) แสดงผลเป็น พ.ศ. เขตเวลา Asia/Bangkok ที่หน้าเว็บ
-- JSON เก็บเป็น TEXT

PRAGMA foreign_keys = ON;

-- ===== บัญชีผู้ใช้และการล็อกอิน (ระบบล็อกอินของเราเอง) =====
CREATE TABLE accounts (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL,              -- pbkdf2-sha256$<iterations>$<salt b64>$<hash b64>
  display_name  TEXT NOT NULL DEFAULT '',
  disabled      INTEGER NOT NULL DEFAULT 0,
  created_at    INTEGER NOT NULL,
  updated_at    INTEGER NOT NULL
);

CREATE TABLE sessions (
  id          TEXT PRIMARY KEY,             -- SHA-256 ของ session token (ไม่เก็บ token จริง)
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  created_at  INTEGER NOT NULL,
  expires_at  INTEGER NOT NULL,
  user_agent  TEXT NOT NULL DEFAULT ''
);
CREATE INDEX idx_sessions_account ON sessions(account_id);
CREATE INDEX idx_sessions_expires ON sessions(expires_at);

CREATE TABLE password_resets (
  id          TEXT PRIMARY KEY,             -- SHA-256 ของ reset token
  account_id  TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  expires_at  INTEGER NOT NULL,
  used_at     INTEGER
);

CREATE TABLE login_attempts (
  key  TEXT NOT NULL,                       -- email หรือ ip
  at   INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts ON login_attempts(key, at);

-- ===== บริษัท (tenant) =====
CREATE TABLE companies (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  owner_id    TEXT NOT NULL REFERENCES accounts(id),
  owner_email TEXT NOT NULL,
  plan        TEXT NOT NULL DEFAULT 'free',
  status      TEXT NOT NULL DEFAULT 'active',
  settings    TEXT NOT NULL DEFAULT '{}',   -- กฎการจองของบริษัท (JSON)
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);

-- สมาชิก: หนึ่งบัญชีอยู่ได้หนึ่งบริษัท
CREATE TABLE members (
  account_id   TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('company', 'admin', 'user')),
  active       INTEGER NOT NULL DEFAULT 1,
  invited_by   TEXT,
  invite_code  TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
CREATE INDEX idx_members_company ON members(company_id, active);

CREATE TABLE invites (
  code         TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'user')),
  email        TEXT NOT NULL DEFAULT '',
  max_uses     INTEGER NOT NULL DEFAULT 1,
  uses         INTEGER NOT NULL DEFAULT 0,
  expires_at   INTEGER NOT NULL,
  revoked      INTEGER NOT NULL DEFAULT 0,
  created_by   TEXT NOT NULL,
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);
CREATE INDEX idx_invites_company ON invites(company_id, created_at);

-- ===== ห้องและอุปกรณ์ =====
CREATE TABLE rooms (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name              TEXT NOT NULL,
  capacity          INTEGER NOT NULL,
  location          TEXT NOT NULL DEFAULT '',
  description       TEXT NOT NULL DEFAULT '',
  equipment_ids     TEXT NOT NULL DEFAULT '[]',
  requires_approval INTEGER NOT NULL DEFAULT 0,
  color             TEXT NOT NULL DEFAULT '#2563eb',
  image_url         TEXT NOT NULL DEFAULT '',
  sort_order        INTEGER NOT NULL DEFAULT 0,
  active            INTEGER NOT NULL DEFAULT 1,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX idx_rooms_company ON rooms(company_id, active);

CREATE TABLE equipment (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  quantity    INTEGER NOT NULL DEFAULT 1,
  portable    INTEGER NOT NULL DEFAULT 0,
  active      INTEGER NOT NULL DEFAULT 1,
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL
);
CREATE INDEX idx_equipment_company ON equipment(company_id);

-- ===== การจอง =====
CREATE TABLE bookings (
  id                TEXT PRIMARY KEY,
  company_id        TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  room_id           TEXT NOT NULL,
  room_name         TEXT NOT NULL,          -- เก็บซ้ำเพื่อรายงาน
  room_color        TEXT NOT NULL DEFAULT '#2563eb',
  user_id           TEXT NOT NULL,
  user_name         TEXT NOT NULL,          -- เก็บซ้ำเพื่อรายงาน
  user_email        TEXT NOT NULL,
  title             TEXT NOT NULL,
  attendees         TEXT NOT NULL DEFAULT '[]',
  attendee_count    INTEGER NOT NULL DEFAULT 0,
  equipment_ids     TEXT NOT NULL DEFAULT '[]',
  equipment_names   TEXT NOT NULL DEFAULT '[]',
  note              TEXT NOT NULL DEFAULT '',
  start             INTEGER NOT NULL,
  "end"             INTEGER NOT NULL,
  duration_minutes  INTEGER NOT NULL,
  date_key          TEXT NOT NULL,
  start_hour        INTEGER NOT NULL,
  weekday           INTEGER NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('pending','approved','rejected','cancelled','released','expired','completed')),
  requires_approval INTEGER NOT NULL DEFAULT 0,
  recurrence_id     TEXT,
  recurrence_rule   TEXT,
  occurrence_index  INTEGER NOT NULL DEFAULT 0,
  occurrence_total  INTEGER NOT NULL DEFAULT 1,
  remind_at         INTEGER NOT NULL,
  reminder_sent     INTEGER NOT NULL DEFAULT 0,
  checked_in        INTEGER NOT NULL DEFAULT 0,
  checked_in_at     INTEGER,
  check_in_deadline INTEGER,
  approved_by       TEXT,
  approved_at       INTEGER,
  reject_reason     TEXT NOT NULL DEFAULT '',
  cancel_reason     TEXT NOT NULL DEFAULT '',
  cancelled_by      TEXT,
  created_at        INTEGER NOT NULL,
  updated_at        INTEGER NOT NULL
);
CREATE INDEX idx_bookings_company_start ON bookings(company_id, start);
CREATE INDEX idx_bookings_company_status ON bookings(company_id, status, start);
CREATE INDEX idx_bookings_room ON bookings(room_id, start);
CREATE INDEX idx_bookings_user ON bookings(company_id, user_id, start);
CREATE INDEX idx_bookings_recurrence ON bookings(recurrence_id, start);
CREATE INDEX idx_bookings_remind ON bookings(status, reminder_sent, remind_at);
CREATE INDEX idx_bookings_checkin ON bookings(status, checked_in, check_in_deadline);
CREATE INDEX idx_bookings_end ON bookings(status, "end");

-- ช่องเวลา 30 นาที: PRIMARY KEY (room_id, slot_start) ซ้ำ = ห้องถูกจองแล้ว
-- (เทียบเท่าเอกสาร bookingSlots/{roomId}_{slotStartISO} ในสเปกเดิม)
CREATE TABLE booking_slots (
  room_id     TEXT NOT NULL,
  slot_start  INTEGER NOT NULL,
  company_id  TEXT NOT NULL,
  booking_id  TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  PRIMARY KEY (room_id, slot_start)
) WITHOUT ROWID;
CREATE INDEX idx_slots_booking ON booking_slots(booking_id);

-- ===== Audit log =====
CREATE TABLE audit_logs (
  id          TEXT PRIMARY KEY,
  company_id  TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  action      TEXT NOT NULL,
  target      TEXT NOT NULL,
  detail      TEXT NOT NULL DEFAULT '{}',
  actor_id    TEXT NOT NULL,
  actor_email TEXT NOT NULL DEFAULT '',
  actor_name  TEXT NOT NULL DEFAULT '',
  at          INTEGER NOT NULL
);
CREATE INDEX idx_audit_company_at ON audit_logs(company_id, at);
