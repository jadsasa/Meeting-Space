// สร้างไฟล์ public/js/firebase-config.js จาก Environment Variables ตอน build บน Vercel
// ค่า firebaseConfig ของ Web App ไม่ใช่ความลับ แต่ไม่ฝังใน repo เพื่อให้แยก project ต่อ environment ได้
// (Production ใช้ project หนึ่ง, Preview ใช้อีก project ได้ ผ่าน Vercel Environment Variables)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'public/js/firebase-config.js');

const env = process.env;
const required = {
  apiKey: env.FIREBASE_API_KEY,
  authDomain: env.FIREBASE_AUTH_DOMAIN,
  projectId: env.FIREBASE_PROJECT_ID,
  storageBucket: env.FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.FIREBASE_MESSAGING_SENDER_ID,
  appId: env.FIREBASE_APP_ID,
};
const missing = Object.entries(required).filter(([, v]) => !v).map(([k]) => k);

const config = missing.length ? null : required;
const appCheckSiteKey = env.FIREBASE_APPCHECK_SITE_KEY || null;
const functionsRegion = env.FIREBASE_FUNCTIONS_REGION || 'asia-southeast1';
// 'vercel' = เรียก logic ฝั่ง server ผ่าน /api/call (ฟรี, Firebase Spark) | 'functions' = Cloud Functions (ต้องใช้ Blaze)
const backendMode = env.BACKEND_MODE === 'functions' ? 'functions' : 'vercel';

const body = `// ไฟล์นี้สร้างอัตโนมัติโดย scripts/build-config.mjs — ห้ามแก้ด้วยมือ
export const firebaseConfig = ${JSON.stringify(config, null, 2)};
export const appCheckSiteKey = ${JSON.stringify(appCheckSiteKey)};
export const functionsRegion = ${JSON.stringify(functionsRegion)};
export const backendMode = ${JSON.stringify(backendMode)};
export const missingConfigKeys = ${JSON.stringify(missing)};
export const buildInfo = ${JSON.stringify({
  commit: (env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7),
  env: env.VERCEL_ENV || 'local',
  builtAt: new Date().toISOString(),
})};
`;

mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, body);

if (missing.length) {
  console.warn(`[build-config] ยังไม่ได้ตั้งค่า: ${missing.map((k) => 'FIREBASE_' + k.replace(/([A-Z])/g, '_$1').toUpperCase()).join(', ')}`);
  console.warn('[build-config] เว็บจะ deploy ได้ แต่หน้าเว็บจะแสดงข้อความให้ตั้งค่า Firebase ก่อนใช้งาน');
} else {
  console.log(`[build-config] firebaseConfig พร้อมใช้ (project: ${required.projectId})`);
}
