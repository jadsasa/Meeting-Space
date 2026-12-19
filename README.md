# ระบบจองห้องประชุม (Meeting Space) — Multi-tenant

เว็บแอปจองห้องประชุมออนไลน์สำหรับหลายบริษัทในระบบเดียว ข้อมูลแต่ละบริษัทแยกจากกันด้วย Custom Claims และ Security Rules

| ส่วน | เทคโนโลยี |
|---|---|
| หน้าเว็บ | HTML + Vanilla JS (ES Modules) + Tailwind CSS CDN + ฟอนต์ Prompt — โฮสต์บน **Vercel** |
| Backend | **Firebase**: Authentication (Email/Password), Firestore, Cloud Functions v2 (Node.js 22), Storage |
| แจ้งเตือน | อีเมลผ่าน **Resend** (เรียกจาก Cloud Functions) + งานตั้งเวลา `onSchedule` ทุก 5 นาที · โครงพร้อมเพิ่ม LINE Messaging API |
| Export | Excel (ExcelJS) และ PDF (pdfmake ฝังฟอนต์ Sarabun/Prompt) |
| Source | GitHub → Vercel deploy อัตโนมัติทุกครั้งที่ push |

> Cloud Functions และ Cloud Scheduler ต้องใช้ **แพ็กเกจ Blaze** (จ่ายตามการใช้งาน — ระบบขนาดเล็กมักอยู่ในโควตาฟรี)

- คู่มือผู้ใช้งาน: [docs/USER_GUIDE.md](docs/USER_GUIDE.md)
- ค่าตั้งต้นที่สมมติไว้: [หัวข้อด้านล่าง](#ค่าตั้งต้นที่สมมติไว้-แก้ได้)

---

## ⭐ โหมดฟรี (ค่าเริ่มต้นตอนนี้) — Firebase Spark ไม่ต้องผูกบัตร

Cloud Functions / Cloud Scheduler / Storage ต้องใช้แพ็กเกจ Blaze จึงมีโหมดฟรีสำหรับทดลอง:

| ส่วน | โหมดฟรี (`BACKEND_MODE` ไม่ตั้ง/`vercel`) | โหมด Blaze (`BACKEND_MODE=functions`) |
|---|---|---|
| Logic ฝั่ง server (จอง/กันชน/claims ฯลฯ) | **Vercel Functions** `api/call/[name].js` เรียกโค้ดชุดเดียวกับ `functions/src` | Cloud Functions v2 |
| งานตั้งเวลา 5 นาที | **GitHub Actions** `.github/workflows/cron.yml` → `/api/cron` | Cloud Scheduler (`every5Minutes`) |
| รูปห้อง | ใส่เป็นลิงก์ URL | ลิงก์ URL (เพิ่มอัปโหลดได้เมื่อเปิด Storage) |
| Auth / Firestore / Rules | Firebase Spark (ฟรี) | เหมือนกัน |

โค้ดทุกฟังก์ชันอยู่ที่เดียว (`functions/src`) — `callable()` คืน Cloud Function และแนบ `.run` ให้ Vercel เรียก logic เดียวกัน
เมื่อพร้อมใช้งานจริงย้ายไป Blaze ได้โดย `firebase deploy --only functions` แล้วตั้ง `BACKEND_MODE=functions` บน Vercel

**Environment Variables บน Vercel ที่ต้องมีในโหมดฟรี** (นอกจาก `FIREBASE_*` 6 ตัว)
| ตัวแปร | ค่า | ใครตั้ง |
|---|---|---|
| `FIREBASE_SERVICE_ACCOUNT` | JSON ทั้งก้อนของ service account (Firebase Console → Project settings → Service accounts → Generate new private key) — เลือกชนิด **Sensitive** | ผู้ดูแล (ความลับ) |
| `RESEND_API_KEY` | API key จาก resend.com — เลือกชนิด **Sensitive** | ผู้ดูแล (ความลับ) |
| `EMAIL_FROM` | ทดลอง: `ระบบจองห้องประชุม <onboarding@resend.dev>` (ส่งได้เฉพาะอีเมลเจ้าของบัญชี Resend) | ตั้งแล้ว |
| `APP_URL` | `https://meeting-space.vercel.app` | ตั้งแล้ว |
| `CRON_SECRET` | (ไม่บังคับ) ถ้าตั้ง ต้องตั้ง secret ชื่อเดียวกันใน GitHub → Settings → Secrets → Actions | ผู้ดูแล |

ห้ามใส่ service account / API key ใน repo หรือ frontend — เก็บใน Vercel Environment Variables (ฝั่ง server) เท่านั้น
ข้อจำกัดโหมดฟรี: Firestore 50,000 reads/วัน, Vercel Hobby ใช้ได้เฉพาะงานไม่เชิงพาณิชย์, GitHub Actions schedule อาจเลื่อน 1–15 นาที

---

## โครงสร้างโปรเจกต์

```
├── public/                    หน้าเว็บ (Vercel outputDirectory)
│   ├── index.html             เข้าสู่ระบบ
│   ├── signup.html            สมัครบริษัทใหม่
│   ├── join.html              เข้าร่วมบริษัทด้วยโค้ด/ลิงก์เชิญ
│   ├── app.html               แอปหลัก (hash router)
│   ├── health.html            Health check: Vercel → Auth / Firestore / Functions
│   ├── css/app.css            Design system (Glassmorphism + 5 ธีม)
│   ├── fonts/                 Sarabun / Prompt TTF สำหรับ PDF
│   └── js/
│       ├── firebase.js        เริ่ม Firebase SDK, App Check, Emulator, เรียก Callable
│       ├── session.js         ตรวจล็อกอิน + Custom Claims + โหลดบริษัท/ตั้งค่า
│       ├── app.js             เมนูตามบทบาท + router
│       ├── booking-ui.js      ฟอร์มจอง / รายละเอียด / ยกเลิก / Check-in
│       ├── report-pdf.js      โครงรายงาน PDF (ตัดคำไทย)
│       └── views/             หน้าต่าง ๆ (ปฏิทิน, การจองของฉัน, Admin, บริษัท)
├── functions/                 Cloud Functions v2
│   ├── index.js               รายการฟังก์ชันทั้งหมด
│   ├── src/config.js          ★ ค่าตั้งต้น/กฎธุรกิจ/แพ็กเกจ/Secrets
│   ├── src/auth.js            สมัครบริษัท, คำเชิญ, Custom Claims, สมาชิก
│   ├── src/admin.js           ห้อง, อุปกรณ์, กฎการจอง
│   ├── src/bookings.js        จอง/แก้ไข/ยกเลิก/Check-in (transaction + bookingSlots)
│   ├── src/time.js            กฎเวลา + จองซ้ำ (pure, มี unit test)
│   ├── src/approvals.js       อนุมัติ/ไม่อนุมัติ
│   ├── src/scheduled.js       งานทุก 5 นาที (เตือน, ปล่อยห้อง, หมดเวลาอนุมัติ, ปิดงาน)
│   ├── src/company.js         ข้อมูลบริษัท + แพ็กเกจ
│   ├── src/notify/            ศูนย์แจ้งเตือน + providers (email=Resend, line=LINE Messaging API)
│   └── test/                  unit test, rules test, PDF test
├── firestore.rules            Security Rules (อ่านตาม companyId/role, client เขียนตรงไม่ได้)
├── firestore.indexes.json     Composite indexes
├── storage.rules              รูปห้อง (Admin อัปโหลด, ≤ 5 MB)
├── firebase.json              ตั้งค่า deploy + Emulator
├── vercel.json                build: สร้าง js/firebase-config.js จาก Environment Variables
└── scripts/
    ├── build-config.mjs       สร้าง firebaseConfig ตอน build บน Vercel
    ├── check-syntax.sh        ตรวจ syntax JS ทั้งหมด
    └── patch-fonts.py         เพิ่ม glyph U+200B ให้ฟอนต์ PDF (ตัดคำไทย)
```

### โครงสร้าง Firestore

```
companies/{companyId}                       name, plan, ownerUid, status
  ├── settings/general                      กฎการจองของบริษัท
  ├── rooms/{roomId}                        name, capacity, equipmentIds, requiresApproval, active
  ├── equipment/{equipmentId}               name, quantity, portable, active
  ├── users/{uid}                           displayName, email, role, active
  ├── bookings/{bookingId}                  roomId, roomName*, userId, userName*, start, end, status,
  │                                         slotIds, recurrenceId, checkedIn, remindAt, checkInDeadline …
  ├── bookingSlots/{roomId}_{slotStartISO}  bookingId — กันเวลาชน (ID ซ้ำ = ชน)
  ├── auditLogs/{logId}                     action, actor, detail, at
  └── invites/{code}                        role, email, maxUses, uses, expiresAt
inviteCodes/{code}                          companyId (ใช้โดย Functions เท่านั้น)
```
`*` เก็บชื่อห้อง/ผู้จองซ้ำไว้ในการจองเพื่อใช้ทำรายงานโดยไม่ต้อง join

### กลไกกันเวลาชน
1. การจองทุกครั้งผ่าน Callable Function `createBooking` เท่านั้น (Rules ห้าม client เขียน `bookings`/`bookingSlots`)
2. แบ่งเวลาเป็นช่อง 30 นาที แต่ละช่องคือเอกสาร `bookingSlots/{roomId}_{slotStartISO}`
3. ใน Admin SDK transaction: อ่านทุกช่อง → ถ้ามีช่องใดอยู่แล้วตอบ **"ห้องนี้ถูกจองในช่วงเวลานี้แล้ว"** → ถ้าว่างสร้างด้วย `tx.create()` (ถ้ามีคนจองตัดหน้าระหว่างนั้น transaction ล้มและ retry อัตโนมัติ)
4. แก้ไข/ยกเลิก/ไม่อนุมัติ/ปล่อยห้อง ลบหรือย้ายช่องใน transaction เดียวกับการแก้เอกสารการจอง
5. จองซ้ำ: ตรวจทุกครั้งก่อน ถ้าชนแม้ครั้งเดียว ไม่บันทึกทั้งชุดและรายงานทุกช่วงที่ชน

### บทบาท
| บทบาท | ทำอะไรได้ |
|---|---|
| `company` เจ้าของบริษัท | ทุกอย่างของ Admin + แก้ข้อมูลบริษัท/แพ็กเกจ + แต่งตั้ง/ถอดผู้ดูแลระบบ |
| `admin` ผู้ดูแลระบบ | จัดการห้อง อุปกรณ์ ผู้ใช้ (บทบาท user) คำเชิญ อนุมัติ รายงาน กฎการจอง ดู audit log |
| `user` ผู้ใช้งาน | ดูปฏิทิน จอง แก้ไข/ยกเลิก/Check-in การจองของตัวเอง |

`companyId` และ `role` เก็บใน **Custom Claims** ตั้งด้วย Admin SDK ใน Cloud Functions เท่านั้น
ทุก Callable ตรวจสถานะสมาชิกและบทบาทล่าสุดจาก Firestore ซ้ำ (กันกรณี token เก่ายังไม่หมดอายุหลังถูกระงับ/เปลี่ยนบทบาท)

---

## ติดตั้งและ Deploy

### สิ่งที่ต้องมี
- Node.js 22, Firebase CLI (`npm i -g firebase-tools`), Vercel CLI (`npm i -g vercel`, ไม่บังคับ)
- **JDK 25 ขึ้นไป** สำหรับ Firebase Emulator (firebase-tools 16 ไม่รองรับ Java เวอร์ชันเก่ากว่า)
- บัญชี Resend และโดเมนที่ยืนยันแล้วใน Resend (สำหรับส่งอีเมล)

### 1) Firebase project
1. สร้างโปรเจกต์ที่ [console.firebase.google.com](https://console.firebase.google.com) แล้ว **อัปเกรดเป็น Blaze**
2. **Authentication** → Sign-in method → เปิด **Email/Password**
3. **Firestore** → สร้างฐานข้อมูล (Production mode) region `asia-southeast1`
4. **Storage** → เปิดใช้งาน (สำหรับรูปห้อง)
5. Project settings → Your apps → เพิ่ม **Web app** แล้วคัดลอกค่า `firebaseConfig`

```bash
firebase login
firebase use --add                # เลือก project แล้วตั้งชื่อ alias เช่น prod
firebase functions:secrets:set RESEND_API_KEY      # วาง API key ของ Resend (ไม่เก็บใน repo)
cd functions && npm ci && npm test && cd ..
firebase deploy --only firestore,functions,storage
```
ครั้งแรกที่ deploy CLI จะถามค่า params แล้วบันทึกใน `functions/.env.<projectId>` (ไฟล์นี้ถูก .gitignore):
| Param | ตัวอย่าง |
|---|---|
| `EMAIL_FROM` | `ระบบจองห้องประชุม <booking@yourdomain.com>` (โดเมนต้องยืนยันใน Resend) |
| `APP_URL` | `https://meeting-space.vercel.app` |
| `ENFORCE_APP_CHECK` | `false` (เปลี่ยนเป็น `true` หลังตั้ง App Check ครบ — ดูข้อ 4) |

> Index ของ Firestore ใช้เวลาสร้างหลายนาทีหลัง deploy — ระหว่างนั้นบางหน้าอาจขึ้นว่า "กำลังสร้างดัชนี"

### 2) Vercel
โปรเจกต์ Vercel `meeting-space` ผูกกับ repo นี้แล้ว (push ขึ้น `main` = Production, branch อื่น = Preview)
ตั้ง **Environment Variables** (Settings → Environment Variables, เลือก Production + Preview) แล้ว Redeploy:

| ตัวแปร | ค่าจาก firebaseConfig |
|---|---|
| `FIREBASE_API_KEY` | `apiKey` |
| `FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `FIREBASE_PROJECT_ID` | `projectId` |
| `FIREBASE_STORAGE_BUCKET` | `storageBucket` |
| `FIREBASE_MESSAGING_SENDER_ID` | `messagingSenderId` |
| `FIREBASE_APP_ID` | `appId` |
| `FIREBASE_APPCHECK_SITE_KEY` | reCAPTCHA Enterprise site key (ข้อ 4) |
| `FIREBASE_FUNCTIONS_REGION` | ไม่ต้องตั้ง (ค่าเริ่มต้น `asia-southeast1`) |

ค่าเหล่านี้ไม่ใช่ความลับ (ถูกส่งไปที่เบราว์เซอร์อยู่แล้ว) แต่ไม่ฝังใน repo เพื่อให้แยก project ต่อ environment ได้
**ห้าม** ใส่ service account key หรือ Resend key ใน Vercel/frontend

### 3) เชื่อม Vercel ↔ Firebase Auth
Firebase Console → Authentication → Settings → **Authorized domains** เพิ่ม:
- `meeting-space.vercel.app` (Production)
- `meeting-space-jjm17.vercel.app` และ `meeting-space-git-main-jjm17.vercel.app`
- โดเมน Preview ที่ต้องทดสอบ (เช่น `meeting-space-<hash>-jjm17.vercel.app`) — Firebase ไม่รองรับ wildcard จึงต้องเพิ่มทีละโดเมน หรือใช้ custom domain คงที่สำหรับ preview

จากนั้นเปิด `https://meeting-space.vercel.app/health` ต้องผ่านครบทุกแถว

### 4) App Check (แนะนำให้เปิด)
1. Firebase Console → App Check → Web app → **reCAPTCHA Enterprise** → สร้าง site key โดยใส่โดเมน Vercel
2. ตั้ง `FIREBASE_APPCHECK_SITE_KEY` บน Vercel → Redeploy
3. ดูหน้า App Check ว่ามี request ที่ verified แล้ว จึง Enforce สำหรับ Firestore/Storage ใน Console
4. ตั้ง `ENFORCE_APP_CHECK=true` ใน `functions/.env.<projectId>` แล้ว `firebase deploy --only functions`

### 5) ทดสอบด้วย Emulator ก่อน deploy
```bash
# Security Rules + unit test (ต้องมี JDK 25+)
firebase emulators:exec --only firestore "npm --prefix functions test"

# รันทั้งระบบในเครื่อง: หน้าเว็บบน localhost จะต่อ Emulator อัตโนมัติ (โปรเจกต์ demo-meeting-space)
node scripts/build-config.mjs   # สร้าง public/js/firebase-config.js (ว่างได้ — localhost ใช้ Emulator)
firebase emulators:start --project demo-meeting-space
npx serve public        # อีกหน้าต่าง แล้วเปิด http://localhost:3000
```
`npm --prefix functions test` (ไม่มี Emulator) จะรัน unit test ของกฎเวลา/slot/จองซ้ำ และการสร้าง PDF ไทย ส่วน rules test จะถูกข้าม

### 6) งานตั้งเวลา
`every5Minutes` (Cloud Scheduler, เขตเวลา Asia/Bangkok) ถูกสร้างอัตโนมัติเมื่อ deploy functions:
เตือนก่อนเริ่มประชุม · ปล่อยห้องเมื่อไม่ Check-in · ยกเลิกการจองที่ไม่ได้อนุมัติก่อนเวลาเริ่ม · ปิดงานที่สิ้นสุดแล้ว

### 7) เพิ่ม LINE ภายหลัง
ไม่ใช้ LINE Notify (ปิดบริการแล้ว) — ใช้ **LINE Messaging API** ดูขั้นตอนใน `functions/src/notify/providers/line.js`
(สร้าง Messaging API channel → `firebase functions:secrets:set LINE_CHANNEL_ACCESS_TOKEN` → เปิด `LINE_ENABLED` → เก็บ `lineUserId` ของผู้ใช้)

### ไฟล์ที่ห้าม commit
`.env*`, `functions/.env.*`, `service-account*.json`, `.vercel/`, `public/js/firebase-config.js` (สร้างตอน build) — อยู่ใน `.gitignore` แล้ว

---

## ค่าตั้งต้นที่สมมติไว้ (แก้ได้)

ค่าระดับระบบอยู่ใน `functions/src/config.js` ค่าระดับบริษัท Admin แก้ได้ที่เมนู **กฎการจอง**

| ค่า | ค่าตั้งต้น | แก้ที่ |
|---|---|---|
| ขนาดช่องเวลา | 30 นาที (ห้ามเปลี่ยนหลังมีการจองจริง) | `SLOT_MINUTES` |
| จองล่วงหน้าไม่เกิน | 30 วัน | หน้ากฎการจอง |
| จองครั้งละ | ขั้นต่ำ 30 นาที, สูงสุด 4 ชม. | หน้ากฎการจอง |
| เวลาทำการ / วันทำการ | 08:00–18:00, จันทร์–ศุกร์ | หน้ากฎการจอง |
| Check-in | บังคับ, เปิดก่อนเริ่ม 15 นาที, ไม่ Check-in ภายใน 15 นาทีหลังเริ่ม → ปล่อยห้อง | หน้ากฎการจอง |
| เตือนก่อนเริ่ม | 15 นาที (ส่งถึงผู้จอง + ผู้เข้าร่วมที่มีอีเมล) | หน้ากฎการจอง |
| จองซ้ำ | สูงสุด 20 ครั้ง/ชุด, ล่วงหน้าได้ 90 วัน (ไกลกว่าการจองปกติ), รายวันข้ามวันหยุด, รายเดือนข้ามเดือนที่ไม่มีวันที่นั้น | หน้ากฎการจอง |
| แก้ไขการจองที่อนุมัติแล้ว | ได้ แต่ถ้าห้องต้องอนุมัติจะกลับไปรออนุมัติ | หน้ากฎการจอง |
| รออนุมัติจนเลยเวลาเริ่ม | ยกเลิกอัตโนมัติ (สถานะ "หมดเวลาอนุมัติ") | `scheduled.js` |
| Admin จองห้องที่ต้องอนุมัติ | อนุมัติอัตโนมัติ | `bookings.js` |
| แพ็กเกจ | Free 3 ห้อง/20 คน · Pro 20/200 · Enterprise 500/10,000 (ยังไม่มีระบบชำระเงิน) | `PLANS` |
| คำเชิญ | อายุ 7 วัน, ใช้ 1 ครั้ง (ระบุอีเมล = ใช้ได้เฉพาะอีเมลนั้น) | ตอนสร้างคำเชิญ |
| ปิดใช้งานห้อง | ไม่ลบจริง การจองเดิมยังอยู่ (เพื่อรายงาน) | — |
| รายงาน | คำนวณอัตราการใช้จากเวลาทำการ; ช่วงสูงสุด 400 วัน; รายการละเอียดสูงสุด 5,000 รายการ | `admin-reports.js` |
| Region | `asia-southeast1` (สิงคโปร์) | `REGION` |

## ข้อจำกัดที่ทราบ
- ผู้ใช้ที่ถูกระงับยังอ่านข้อมูลผ่าน Firestore ได้จนกว่า ID token จะหมดอายุ (≤ 1 ชม.) แต่ทำรายการผ่าน Cloud Functions ไม่ได้ทันที
- `<input type="date">` แสดงปี ค.ศ. ตามเบราว์เซอร์ จึงแสดงวันที่ พ.ศ. แบบเต็มกำกับใต้ช่องเสมอ
- Authorized domains ของ Firebase ไม่รองรับ wildcard สำหรับ Preview URL ของ Vercel
