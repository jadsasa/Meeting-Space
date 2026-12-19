// จุดเริ่มต้น Firebase Web SDK (modular) — ทุกหน้า import จากไฟล์นี้
import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js';
import { getAuth, connectAuthEmulator } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js';
import { initializeFirestore, connectFirestoreEmulator, persistentLocalCache, persistentMultipleTabManager } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js';
import { getFunctions, connectFunctionsEmulator, httpsCallable } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-functions.js';
import { getStorage, connectStorageEmulator } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-storage.js';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'https://www.gstatic.com/firebasejs/13.5.1/firebase-app-check.js';
import { firebaseConfig, appCheckSiteKey, functionsRegion, missingConfigKeys, backendMode } from './firebase-config.js';

export const SDK = 'https://www.gstatic.com/firebasejs/13.5.1';

const isLocal = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
// บน localhost ใช้ Emulator เสมอ (เว้นแต่ใส่ ?prod=1) — โปรเจกต์ demo-* ใช้ได้เฉพาะกับ Emulator
export const useEmulator = isLocal && !new URLSearchParams(location.search).has('prod');

const emulatorConfig = {
  apiKey: 'demo-api-key',
  authDomain: 'demo-meeting-space.firebaseapp.com',
  projectId: 'demo-meeting-space',
  storageBucket: 'demo-meeting-space.appspot.com',
  appId: 'demo-app',
};

export const configReady = Boolean(firebaseConfig) || useEmulator;
export const missingKeys = missingConfigKeys;

let app, auth, db, functions, storage;

if (configReady) {
  app = initializeApp(firebaseConfig || emulatorConfig);

  if (!useEmulator && appCheckSiteKey) {
    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
      isTokenAutoRefreshEnabled: true,
    });
  }

  auth = getAuth(app);
  auth.languageCode = 'th';
  db = initializeFirestore(app, {
    localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }),
  });
  functions = getFunctions(app, functionsRegion);
  storage = getStorage(app);

  if (useEmulator) {
    connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
    connectFirestoreEmulator(db, '127.0.0.1', 8080);
    connectFunctionsEmulator(functions, '127.0.0.1', 5001);
    connectStorageEmulator(storage, '127.0.0.1', 9199);
  }
}

export { app, auth, db, functions, storage };

// ข้อความ error ภาษาไทย
const AUTH_ERRORS = {
  'auth/invalid-credential': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/invalid-email': 'รูปแบบอีเมลไม่ถูกต้อง',
  'auth/user-disabled': 'บัญชีนี้ถูกระงับการใช้งาน กรุณาติดต่อผู้ดูแลระบบ',
  'auth/user-not-found': 'ไม่พบบัญชีผู้ใช้นี้',
  'auth/wrong-password': 'อีเมลหรือรหัสผ่านไม่ถูกต้อง',
  'auth/email-already-in-use': 'อีเมลนี้ถูกใช้สมัครแล้ว กรุณาเข้าสู่ระบบแทน',
  'auth/weak-password': 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร',
  'auth/too-many-requests': 'ลองหลายครั้งเกินไป กรุณารอสักครู่แล้วลองใหม่',
  'auth/network-request-failed': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบเครือข่าย',
  'auth/requires-recent-login': 'กรุณาออกจากระบบแล้วเข้าสู่ระบบใหม่ก่อนทำรายการนี้',
  'auth/unauthorized-domain': 'โดเมนนี้ยังไม่ได้รับอนุญาตใน Firebase Authentication',
  'auth/operation-not-allowed': 'ยังไม่ได้เปิดการเข้าสู่ระบบด้วยอีเมลใน Firebase',
};

const FN_ERRORS = {
  'functions/unauthenticated': 'กรุณาเข้าสู่ระบบก่อน',
  'functions/permission-denied': 'คุณไม่มีสิทธิ์ทำรายการนี้',
  'functions/unavailable': 'ระบบไม่พร้อมใช้งานชั่วคราว กรุณาลองใหม่',
  'functions/deadline-exceeded': 'ระบบใช้เวลานานเกินไป กรุณาลองใหม่',
  'functions/internal': 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่',
  'permission-denied': 'คุณไม่มีสิทธิ์เข้าถึงข้อมูลนี้',
  'unavailable': 'เชื่อมต่อฐานข้อมูลไม่ได้ กำลังลองใหม่…',
};

export function thaiError(err) {
  if (!err) return 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  const code = err.code || '';
  // Cloud Functions ส่งข้อความภาษาไทยมาใน message อยู่แล้ว (ยกเว้น internal)
  if (code.startsWith('functions/') && code !== 'functions/internal' && err.message && /[\u0E00-\u0E7F]/.test(err.message)) {
    return err.message;
  }
  return AUTH_ERRORS[code] || FN_ERRORS[code] || (/[\u0E00-\u0E7F]/.test(err.message || '') ? err.message : 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง');
}

/** เรียก logic ฝั่ง server แล้วคืนค่า data; error จะมี .thai เป็นข้อความภาษาไทย และ .details จากฝั่ง server
 *  - โหมด vercel (ค่าเริ่มต้น ฟรี): POST /api/call/<name> พร้อม Firebase ID token
 *  - โหมด functions หรือ Emulator: Firebase Callable Functions */
export async function call(name, data = {}) {
  if (!functions) throw Object.assign(new Error('ยังไม่ได้ตั้งค่า Firebase'), { thai: 'ยังไม่ได้ตั้งค่า Firebase' });
  if (backendMode !== 'functions' && !useEmulator) return callApi(name, data);
  try {
    const res = await httpsCallable(functions, name, { timeout: 60_000 })(data);
    return res.data;
  } catch (err) {
    err.thai = thaiError(err);
    throw err;
  }
}

async function callApi(name, data) {
  const token = auth.currentUser ? await auth.currentUser.getIdToken() : null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  let res, json = {};
  try {
    res = await fetch(`/api/call/${encodeURIComponent(name)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify({ data }),
      signal: ctrl.signal,
    });
    json = await res.json().catch(() => ({}));
  } catch (e) {
    const err = new Error(e.name === 'AbortError' ? 'timeout' : 'network');
    err.code = e.name === 'AbortError' ? 'functions/deadline-exceeded' : 'functions/unavailable';
    err.thai = thaiError(err);
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || json.error) {
    const err = new Error(json.error?.message || `HTTP ${res.status}`);
    err.code = `functions/${json.error?.status || 'internal'}`;
    err.details = json.error?.details;
    err.thai = thaiError(err);
    throw err;
  }
  return json.result;
}
