-- ลิงก์เข้าร่วมบริษัทแบบถาวร + โดเมนอีเมลที่เข้าร่วมได้เอง + คำขอเข้าร่วม
ALTER TABLE companies ADD COLUMN join_code TEXT NOT NULL DEFAULT '';
ALTER TABLE companies ADD COLUMN join_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE companies ADD COLUMN join_domains TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX idx_companies_join_code ON companies(join_code) WHERE join_code <> '';

CREATE TABLE join_requests (
  id             TEXT PRIMARY KEY,
  company_id     TEXT NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  account_id     TEXT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  email          TEXT NOT NULL,
  display_name   TEXT NOT NULL,
  -- verifying = รอผู้สมัครกดยืนยันอีเมล (โดเมนบริษัท) · pending = รอ Admin อนุมัติ
  status         TEXT NOT NULL CHECK (status IN ('verifying', 'pending', 'approved', 'rejected', 'cancelled')),
  verify_hash    TEXT,
  verify_expires INTEGER,
  verify_sent_at INTEGER,
  decided_by     TEXT,
  decided_at     INTEGER,
  created_at     INTEGER NOT NULL
);
CREATE INDEX idx_join_requests_company ON join_requests(company_id, status, created_at);
CREATE UNIQUE INDEX idx_join_requests_open ON join_requests(account_id) WHERE status IN ('verifying', 'pending');
CREATE INDEX idx_join_requests_verify ON join_requests(verify_hash) WHERE verify_hash IS NOT NULL;
