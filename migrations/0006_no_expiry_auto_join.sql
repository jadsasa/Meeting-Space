-- คำเชิญไม่มีวันหมดอายุ (ใช้ได้จนกว่าจะถูกใช้หรือ Admin ลบ)
UPDATE invites SET expires_at = 253402300799000 WHERE revoked = 0;
-- เปิดลิงก์เข้าร่วมให้ทุกบริษัทอัตโนมัติ
UPDATE companies SET join_code = 'J' || substr(hex(randomblob(8)), 1, 11) WHERE join_code = '';
UPDATE companies SET join_enabled = 1;
