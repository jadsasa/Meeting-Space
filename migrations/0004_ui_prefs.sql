-- ค่าหน้าตา (ธีม/สไตล์/ขนาด) ที่ผู้ใช้เลือก เก็บไว้กับบัญชีเพื่อให้ตามไปทุกเครื่อง
ALTER TABLE accounts ADD COLUMN ui_prefs TEXT NOT NULL DEFAULT '';
-- หน้าตาเริ่มต้นของบริษัท (Admin ตั้ง) ใช้กับผู้ใช้ที่ยังไม่ได้เลือกเอง
ALTER TABLE companies ADD COLUMN theme_default TEXT NOT NULL DEFAULT '';
