-- บทบาทใหม่ "ผู้อนุมัติ" (approver): อนุมัติ/ปฏิเสธการจองได้ แต่จัดการห้อง อุปกรณ์ ผู้ใช้ และกฎไม่ได้
-- SQLite แก้ CHECK constraint ไม่ได้ จึงสร้างตารางใหม่แล้วคัดลอกข้อมูล
PRAGMA defer_foreign_keys = true;

CREATE TABLE members_new (
  account_id   TEXT PRIMARY KEY REFERENCES accounts(id) ON DELETE CASCADE,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email        TEXT NOT NULL,
  display_name TEXT NOT NULL,
  role         TEXT NOT NULL CHECK (role IN ('company', 'admin', 'approver', 'user')),
  active       INTEGER NOT NULL DEFAULT 1,
  invited_by   TEXT,
  invite_code  TEXT,
  created_at   INTEGER NOT NULL,
  updated_at   INTEGER NOT NULL
);
INSERT INTO members_new SELECT account_id, company_id, email, display_name, role, active, invited_by, invite_code, created_at, updated_at FROM members;
DROP TABLE members;
ALTER TABLE members_new RENAME TO members;
CREATE INDEX idx_members_company ON members(company_id, active);

CREATE TABLE invites_new (
  code         TEXT PRIMARY KEY,
  company_id   TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  role         TEXT NOT NULL CHECK (role IN ('admin', 'approver', 'user')),
  email        TEXT NOT NULL DEFAULT '',
  max_uses     INTEGER NOT NULL DEFAULT 1,
  uses         INTEGER NOT NULL DEFAULT 0,
  expires_at   INTEGER NOT NULL,
  revoked      INTEGER NOT NULL DEFAULT 0,
  created_by   TEXT NOT NULL,
  created_by_email TEXT NOT NULL DEFAULT '',
  created_at   INTEGER NOT NULL
);
INSERT INTO invites_new SELECT code, company_id, role, email, max_uses, uses, expires_at, revoked, created_by, created_by_email, created_at FROM invites;
DROP TABLE invites;
ALTER TABLE invites_new RENAME TO invites;
CREATE INDEX idx_invites_company ON invites(company_id, created_at);
