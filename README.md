# ระบบจองห้องประชุม (Meeting Space) — Multi-tenant บน Cloudflare

เว็บแอปจองห้องประชุมออนไลน์สำหรับหลายบริษัทในระบบเดียว ข้อมูลแต่ละบริษัทแยกจากกันทุกคำสั่ง SQL

| ส่วน | เทคโนโลยี (ฟรีทั้งหมด ไม่ต้องผูกบัตร) |
|---|---|
| หน้าเว็บ | HTML + Vanilla JS (ES Modules) + Tailwind CSS CDN + ฟอนต์ Prompt — เสิร์ฟด้วย **Workers Static Assets** |
| API | **Cloudflare Worker** (`worker/src`) |
| ฐานข้อมูล | **Cloudflare D1** (SQLite) — `migrations/` |
| ล็อกอิน | ระบบของเราเอง: PBKDF2-SHA256 + session cookie (HttpOnly, SameSite) + รีเซ็ตรหัสผ่านทางอีเมล |
| งานตั้งเวลา | **Cron Trigger** ทุก 5 นาที (ในตัว Worker) |
| แจ้งเตือน | อีเมลผ่าน **Resend** REST API · โครงพร้อมเพิ่ม LINE Messaging API |
| Export | Excel (ExcelJS) และ PDF (pdfmake ฝังฟอนต์ Sarabun/Prompt ตัดคำไทยถูกต้อง) |
| Source | GitHub → Workers Builds deploy อัตโนมัติทุกครั้งที่ push |

- คู่มือผู้ใช้งาน: [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- ค่าตั้งต้นที่สมมติไว้: [หัวข้อด้านล่าง](#ค่าตั้งต้นที่สมมติไว้-แก้ได้)

## โครงสร้างโปรเจกต์

```
├── wrangler.jsonc             ตั้งค่า Worker: assets, D1, cron, vars
├── migrations/0001_init.sql   โครงสร้างฐานข้อมูล D1
├── worker/
│   ├── src/index.js           router: /api/auth/*, /api/call/<ชื่อฟังก์ชัน>, /api/health + scheduled()
│   ├── src/auth.js            สมัคร/ล็อกอิน/ออก/ลืมรหัสผ่าน/เปลี่ยนรหัสผ่าน, session, จำกัดการลองล็อกอิน
│   ├── src/config.js          ★ ค่าตั้งต้น/กฎธุรกิจ/แพ็กเกจ
│   ├── src/time.js            กฎเวลา + จองซ้ำ (pure)
│   ├── src/api/bookings.js    จอง/แก้ไข/ยกเลิก/Check-in/อนุมัติ (กันจองชนด้วย booking_slots)
│   ├── src/api/company.js     บริษัท คำเชิญ สมาชิก แพ็กเกจ
│   ├── src/api/admin.js       ห้อง อุปกรณ์ กฎการจอง
│   ├── src/api/reports.js     รายงาน (SQL aggregation) + audit log
│   ├── src/cron.js            เตือน, ปล่อยห้อง, หมดเวลาอนุมัติ, ปิดงาน, ล้างข้อมูลหมดอายุ
│   ├── src/notify.js          Resend + LINE (เตรียมไว้)
│   └── test/                  ทดสอบ flow ครบด้วย D1 จำลอง (node:sqlite) + กฎเวลา + PDF ไทย
├── public/                    หน้าเว็บ (index/signup/join/reset/app/health)
└── scripts/                   ตรวจ syntax, เพิ่ม glyph U+200B ให้ฟอนต์ PDF
```

### กลไกกันเวลาชน
1. การจองทุกครั้งผ่าน `POST /api/call/createBooking` (Worker) เท่านั้น
2. แบ่งเวลาเป็นช่อง 30 นาที แต่ละช่องคือ 1 แถวใน `booking_slots` ที่มี **PRIMARY KEY (room_id, slot_start)** (เทียบเท่า ID `{roomId}_{slotStartISO}`)
3. ตรวจช่องที่ถูกจองก่อนเพื่อรายงานเป็นภาษาไทย แล้วบันทึกการจอง + ทุกช่องใน `db.batch()` ซึ่งเป็น transaction เดียว — ถ้ามีคนจองตัดหน้า PRIMARY KEY ซ้ำทำให้ล้มทั้งชุด → **"ห้องนี้ถูกจองในช่วงเวลานี้แล้ว"**
4. แก้ไข/ยกเลิก/ไม่อนุมัติ/ปล่อยห้อง ลบหรือย้ายช่องใน batch เดียวกับการแก้การจอง
5. จองซ้ำ: ตรวจทุกครั้ง ถ้าชนแม้ครั้งเดียว ไม่บันทึกทั้งชุดและรายงานทุกช่วงที่ชน

### สิทธิ์และการแยกข้อมูล
- ทุก request โหลด session → บัญชี → สมาชิก (บริษัท + บทบาท) จากฐานข้อมูล ระงับบัญชี/เปลี่ยนบทบาทมีผลทันที (ระงับ = ลบทุก session)
- ทุกคำสั่ง SQL กรองด้วย `company_id` ของผู้เรียก (มี test ยืนยันว่าบริษัทอื่นอ่าน/แก้ไม่ได้)
- ป้องกัน CSRF: cookie `SameSite=Lax` + ทุก POST ต้องมี header `X-Requested-With: fetch` (ไม่เปิด CORS)

| บทบาท | ทำอะไรได้ |
|---|---|
| `company` เจ้าของบริษัท | ทุกอย่างของ Admin + แก้ข้อมูลบริษัท/แพ็กเกจ + แต่งตั้งผู้ดูแลระบบ |
| `admin` ผู้ดูแลระบบ | ห้อง อุปกรณ์ ผู้ใช้ คำเชิญ อนุมัติ รายงาน กฎการจอง audit log |
| `user` ผู้ใช้งาน | ดูปฏิทิน จอง แก้ไข/ยกเลิก/Check-in การจองของตัวเอง |

---

## ติดตั้งและ Deploy

### ครั้งแรก
```bash
npm install
npx wrangler login
npx wrangler d1 create meeting-space          # คัดลอก database_id ไปใส่ใน wrangler.jsonc
npx wrangler d1 migrations apply DB --remote  # สร้างตาราง
npx wrangler secret put RESEND_API_KEY        # วาง API key ของ Resend (ไม่เก็บใน repo)
npx wrangler deploy
```
แก้ `vars.APP_URL` ใน `wrangler.jsonc` ให้ตรงกับ URL จริง (ใช้สร้างลิงก์ในอีเมลและลิงก์เชิญ)
`EMAIL_FROM` ช่วงทดลองใช้ `onboarding@resend.dev` (ส่งได้เฉพาะอีเมลเจ้าของบัญชี Resend) — ยืนยันโดเมนใน Resend แล้วเปลี่ยนเป็นอีเมลบริษัท

### ตั้งค่าที่ต้องทำใน Cloudflare Dashboard
Workers & Pages → `meeting-space` → Settings → Variables and Secrets → Add
| ชื่อ | ชนิด | ใช้ทำอะไร |
|---|---|---|
| `RESEND_API_KEY` | **Secret** | ส่งอีเมล (แจ้งเตือนการจอง, คำเชิญ, ลืมรหัสผ่าน, สำรองข้อมูลรายสัปดาห์, แจ้งเตือนระบบ) |
| `TURNSTILE_SECRET_KEY` | **Secret** | กันบอทหน้าสมัคร/ลืมรหัสผ่าน — คัดลอกจาก Cloudflare → Turnstile → widget `meeting-space` |
| `ALERT_EMAIL` | Text | อีเมลที่รับแจ้งเตือนเมื่อระบบผิดพลาด (ไม่ใส่ใน repo เพราะ repo เป็นสาธารณะ) |

`wrangler.jsonc` ตั้ง `keep_vars: true` ไว้ ค่าที่ตั้งใน Dashboard จึงไม่หายเมื่อ deploy ใหม่

### ฟีเจอร์ดูแลระบบ
- **Check-in ด้วย QR Code** — หน้า "ห้องประชุม" → ปุ่ม QR → พิมพ์ป้ายติดหน้าห้อง (`/checkin?room=<id>`)
- **ไฟล์ปฏิทิน .ics** — ปุ่ม "เพิ่มลงปฏิทิน" ในรายละเอียดการจอง และแนบในอีเมลยืนยัน/แก้ไข/ยกเลิก
- **นำเข้าพนักงานจาก Excel/CSV** — หน้า "ผู้ใช้งาน" → "นำเข้าจาก Excel" (ครั้งละไม่เกิน 200 คน)
- **ติดตั้งเป็นแอป (PWA)** — `manifest.webmanifest` + `sw.js` (network-first, ไม่แคช `/api/*`)
- **สำรองข้อมูล** — เจ้าของบริษัทดาวน์โหลด JSON ได้ทุกเมื่อ, ระบบส่งไฟล์สำรองทางอีเมลทุกสัปดาห์ (ตี 1–ตี 5), และ D1 Time Travel กู้ย้อนหลังได้ประมาณ 7 วัน:
  `npx wrangler d1 time-travel restore meeting-space --timestamp=<ISO เวลา>`
- **แจ้งเตือนเมื่อระบบผิดพลาด** — error 5xx ถูกบันทึกใน `error_events` และส่งสรุปไปที่ `ALERT_EMAIL` ไม่เกินชั่วโมงละครั้ง; `/api/health` ตอบ 503 เมื่อฐานข้อมูลใช้ไม่ได้ (ใช้กับ UptimeRobot ได้)
- **ลิงก์ประชุมออนไลน์** — คอลัมน์ `bookings.meeting_url` (https เท่านั้น) แสดงในรายละเอียด อีเมล และ .ics
- **หน้าจอสถานะหน้าห้อง** — `/display#<token>` อ่านอย่างเดียว ไม่ต้องล็อกอิน; เก็บเฉพาะ SHA-256 ของโทเคนใน `rooms.display_token_hash`; API `POST /api/display`
- **PDPA** — หน้า `/privacy`, ผู้ใช้ลบบัญชีตัวเองได้ในหน้าโปรไฟล์ (เจ้าของบริษัท = ลบบริษัททั้งหมด)

### Deploy อัตโนมัติจาก GitHub (Workers Builds)
Cloudflare Dashboard → Workers & Pages → Create → Import a repository → เลือก repo นี้
- Build command: `npm install`
- Deploy command: `npm run deploy` (apply migrations ใหม่ → deploy)
จากนั้นทุกครั้งที่ push ขึ้น branch production จะ deploy ให้อัตโนมัติ

### พัฒนาในเครื่อง
```bash
npm run db:migrate:local
npm run dev          # http://127.0.0.1:8787 (D1 จำลองในเครื่อง, Cron ทดสอบได้ที่ /__scheduled)
npm test             # ทดสอบ flow ทั้งหมด (สมัคร→จอง→ชน→จองซ้ำ→อนุมัติ→แยกบริษัท→cron)
npm run check        # ตรวจ syntax
```
ตรวจระบบหลัง deploy: เปิด `/health`

### เพิ่ม LINE ภายหลัง
ไม่ใช้ LINE Notify (ปิดบริการแล้ว) — ใช้ LINE Messaging API ดูขั้นตอนใน `worker/src/notify.js` (`sendLine`)

---

## ค่าตั้งต้นที่สมมติไว้ (แก้ได้)

ค่าระดับระบบอยู่ใน `worker/src/config.js` ค่าระดับบริษัท Admin แก้ได้ที่เมนู **กฎการจอง**

| ค่า | ค่าตั้งต้น | แก้ที่ |
|---|---|---|
| ขนาดช่องเวลา | 30 นาที (ห้ามเปลี่ยนหลังมีการจองจริง) | `SLOT_MINUTES` |
| จองล่วงหน้าไม่เกิน | 30 วัน | หน้ากฎการจอง |
| จองครั้งละ | ขั้นต่ำ 30 นาที, สูงสุด 4 ชม. | หน้ากฎการจอง |
| เวลาทำการ / วันทำการ | 08:00–18:00, จันทร์–ศุกร์ | หน้ากฎการจอง |
| Check-in | บังคับ, เปิดก่อนเริ่ม 15 นาที, ไม่ Check-in ภายใน 15 นาทีหลังเริ่ม → ปล่อยห้อง | หน้ากฎการจอง |
| เตือนก่อนเริ่ม | 15 นาที (ผู้จอง + ผู้เข้าร่วมที่มีอีเมล) | หน้ากฎการจอง |
| จองซ้ำ | สูงสุด 20 ครั้ง/ชุด, ล่วงหน้า 90 วัน, รายวันข้ามวันหยุด, รายเดือนข้ามเดือนที่ไม่มีวันที่นั้น | หน้ากฎการจอง |
| แก้ไขการจองที่อนุมัติแล้ว | ได้ แต่ถ้าห้องต้องอนุมัติจะกลับไปรออนุมัติ | หน้ากฎการจอง |
| รออนุมัติจนเลยเวลาเริ่ม | ยกเลิกอัตโนมัติ (หมดเวลาอนุมัติ) | `cron.js` |
| Admin จองห้องที่ต้องอนุมัติ | อนุมัติอัตโนมัติ | `bookings.js` |
| รหัสผ่าน | อย่างน้อย 8 ตัว, PBKDF2-SHA256 20,000 รอบ (จำกัดด้วย CPU 10 ms ของแพ็กเกจฟรี — เพิ่มได้ ระบบ hash ใหม่ให้เมื่อผู้ใช้ล็อกอิน) | `PASSWORD_ITERATIONS` |
| Session | 14 วัน · ลิงก์รีเซ็ตรหัสผ่านใช้ได้ 60 นาที ครั้งเดียว | `config.js` |
| ลองล็อกอินผิด | 8 ครั้ง/อีเมล, 40 ครั้ง/IP ใน 15 นาที | `config.js` |
| อัปเดตหน้าจอ | โหลดข้อมูลใหม่ทุก 20 วินาที และทันทีที่ผู้ใช้บันทึก/กลับมาที่แท็บ | `public/js/data.js` |
| รูปห้อง | ลิงก์ URL (https) | — |
| แพ็กเกจ | Free 3 ห้อง/20 คน · Pro 20/200 · Enterprise 500/10,000 (ยังไม่มีระบบชำระเงิน) | `PLANS` |
| คำเชิญ | อายุ 7 วัน, ใช้ 1 ครั้ง (ระบุอีเมล = ใช้ได้เฉพาะอีเมลนั้น) | ตอนสร้างคำเชิญ |
| อีเมลต่อรอบงานตั้งเวลา | สูงสุด 40 ฉบับ (แพ็กเกจฟรีเรียกบริการภายนอกได้ 50 ครั้ง/รอบ) | `MAX_EMAILS_PER_RUN` |

## ข้อจำกัดที่ทราบ (แพ็กเกจฟรี)
- Workers ฟรี: 100,000 request/วัน, CPU 10 ms/request · D1 ฟรี: 5 GB, อ่าน 5 ล้านแถว/วัน, เขียน 100,000 แถว/วัน — เพียงพอสำหรับองค์กรขนาดเล็ก–กลาง
- หน้าจอไม่ใช่ realtime แท้ (โหลดใหม่ทุก 20 วินาที) แต่การกันจองชนเกิดที่ฐานข้อมูลเสมอ
- ยังไม่มีการยืนยันอีเมลตอนสมัคร
- `<input type="date">` แสดงปีตามภาษาของเบราว์เซอร์ จึงแสดงวันที่ พ.ศ. แบบเต็มกำกับใต้ช่องเสมอ
