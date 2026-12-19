// จัดการ session: รอสถานะล็อกอิน, อ่าน Custom Claims, โหลดข้อมูลบริษัท/ผู้ใช้/ตั้งค่า
import { auth, db, configReady, missingKeys, SDK } from './firebase.js';
import { esc } from './ui.js';
import { lockArt } from './icons.js';

const { onAuthStateChanged, signOut } = await import(`${SDK}/firebase-auth.js`);
const { doc, getDoc, onSnapshot } = await import(`${SDK}/firebase-firestore.js`);

export const DEFAULT_SETTINGS = {
  maxAdvanceDays: 30, maxDurationMinutes: 240, minDurationMinutes: 30,
  businessStart: '08:00', businessEnd: '18:00', workingDays: [1, 2, 3, 4, 5],
  checkInRequired: true, checkInOpenMinutesBefore: 15, checkInGraceMinutes: 15,
  reminderMinutes: 15, maxRecurringOccurrences: 20, maxRecurringAdvanceDays: 90,
  allowUserEditAfterApproval: true, notifyAdminsOnPending: true,
};
export const SLOT_MINUTES = 30;

export function showSetupRequired() {
  document.body.innerHTML = `
  <div class="app-bg" aria-hidden="true"></div>
  <main class="auth-wrap"><div class="auth-card glass fade-in-up" style="text-align:center">
    ${lockArt('mascot')}
    <h1 class="h2">ยังไม่ได้ตั้งค่า Firebase</h1>
    <p class="muted">ผู้ดูแลระบบต้องตั้ง Environment Variables บน Vercel แล้ว Redeploy</p>
    <p class="hint">ที่ยังขาด: ${esc(missingKeys.map((k) => 'FIREBASE_' + k.replace(/([A-Z])/g, '_$1').toUpperCase()).join(', '))}</p>
    <a class="btn" href="/health">ไปหน้า Health Check</a>
  </div></main>`;
}

/** สถานะผู้ใช้ปัจจุบัน (ครั้งแรก) */
export function currentUser() {
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, (u) => { unsub(); resolve(u); });
  });
}

export async function logout() {
  await signOut(auth);
  location.href = '/';
}

/**
 * ใช้ในหน้าที่ต้องล็อกอินและเป็นสมาชิกบริษัท
 * @returns {Promise<{user, claims, companyId, role, isAdmin, isOwner, company, profile, settings}>}
 */
export async function requireSession() {
  if (!configReady) { showSetupRequired(); throw new Error('config-missing'); }
  const user = await currentUser();
  if (!user) {
    location.replace(`/?next=${encodeURIComponent(location.pathname + location.hash)}`);
    throw new Error('redirect');
  }
  let token = await user.getIdTokenResult();
  if (!token.claims.companyId) {
    // claims อาจเพิ่งถูกตั้ง — ลองรีเฟรช token หนึ่งครั้ง
    token = await user.getIdTokenResult(true);
  }
  if (!token.claims.companyId) {
    location.replace('/signup?step=company');
    throw new Error('redirect');
  }
  const { companyId, role } = token.claims;
  const [companySnap, profileSnap, settingsSnap] = await Promise.all([
    getDoc(doc(db, 'companies', companyId)),
    getDoc(doc(db, 'companies', companyId, 'users', user.uid)),
    getDoc(doc(db, 'companies', companyId, 'settings', 'general')),
  ]);

  const session = {
    user,
    claims: token.claims,
    companyId,
    role,
    isAdmin: role === 'admin' || role === 'company',
    isOwner: role === 'company',
    company: { id: companyId, ...companySnap.data() },
    profile: { uid: user.uid, ...(profileSnap.data() || {}) },
    settings: { ...DEFAULT_SETTINGS, ...(settingsSnap.data() || {}) },
  };

  // ถ้าผู้ดูแลเปลี่ยนบทบาท/ระงับบัญชี → รีเฟรช token แล้วโหลดหน้าใหม่
  const issuedAt = new Date(token.issuedAtTime).getTime();
  onSnapshot(doc(db, 'companies', companyId, 'users', user.uid), async (snap) => {
    const changed = snap.get('claimsUpdatedAt')?.toMillis?.();
    if (changed && changed > issuedAt + 1000) {
      try { await user.getIdToken(true); } catch { /* บัญชีถูกระงับ */ }
      location.reload();
    }
    if (snap.exists()) Object.assign(session.profile, snap.data());
  }, () => { /* ไม่มีสิทธิ์อ่านแล้ว (ถูกระงับ) */ location.reload(); });

  onSnapshot(doc(db, 'companies', companyId, 'settings', 'general'), (snap) => {
    Object.assign(session.settings, DEFAULT_SETTINGS, snap.data() || {});
    document.dispatchEvent(new CustomEvent('settingschange', { detail: session.settings }));
  }, () => {});

  return session;
}
