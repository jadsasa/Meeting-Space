// จัดการ session: ตรวจล็อกอินกับ Worker, โหลดบริษัท/ผู้ใช้/ตั้งค่า, ตรวจการเปลี่ยนบทบาท/ถูกระงับเป็นรอบ
import { auth, call } from './api.js';

export const SLOT_MINUTES = 30;

/** ข้อมูลผู้ใช้ปัจจุบัน หรือ null ถ้ายังไม่ล็อกอิน */
export async function currentUser() {
  try {
    return await auth.me();
  } catch (err) {
    if (err.http === 401) return null;
    throw err;
  }
}

/** ผู้ที่ล็อกอินแล้วแต่ยังไม่อยู่บริษัทไหน: ไปหน้าเข้าร่วม (ถ้ามีคำขอค้าง/มาจากลิงก์) หรือหน้าสร้างบริษัท */
export async function nonMemberRoute(next = '') {
  if (next.startsWith('/join')) return next;
  try {
    const r = await call('myJoinRequest');
    if (r.status === 'pending' || r.status === 'verifying') return '/join';
  } catch { /* ไปหน้าสร้างบริษัท */ }
  return '/signup?step=company';
}

export async function logout() {
  try { await auth.logout(); } finally { location.href = '/'; }
}

const goLogin = () => location.replace(`/?next=${encodeURIComponent(location.pathname + location.hash)}`);

/**
 * ใช้ในหน้าที่ต้องล็อกอินและเป็นสมาชิกบริษัท
 * @returns {Promise<{user, companyId, role, isAdmin, isApprover, isOwner, company, profile, settings}>}
 */
export async function requireSession() {
  const me = await currentUser();
  if (!me) { goLogin(); throw new Error('redirect'); }
  if (!me.member) { location.replace(await nonMemberRoute()); throw new Error('redirect'); }
  if (!me.member.active) { await auth.logout().catch(() => {}); goLogin(); throw new Error('redirect'); }

  const { company, member, account } = me;
  const session = {
    user: { uid: account.uid, email: account.email, displayName: account.name, uiPrefs: account.uiPrefs || null },
    companyId: member.companyId,
    role: member.role,
    isAdmin: member.role === 'admin' || member.role === 'company',
    isApprover: ['admin', 'company', 'approver'].includes(member.role), // อนุมัติการจองได้
    isOwner: member.role === 'company',
    company,
    profile: member,
    settings: company.settings,
  };

  // ตรวจทุก 60 วินาที: ถ้าบทบาทเปลี่ยน หรือถูกระงับ → โหลดหน้าใหม่ / ออกจากระบบ
  const check = async () => {
    try {
      const fresh = await currentUser();
      if (!fresh || !fresh.member?.active) { goLogin(); return; }
      if (fresh.member.role !== session.role) { location.reload(); return; }
      Object.assign(session.settings, fresh.company.settings);
      Object.assign(session.company, { ...fresh.company, settings: session.settings });
      Object.assign(session.profile, fresh.member);
      document.dispatchEvent(new CustomEvent('settingschange', { detail: session.settings }));
    } catch { /* ออฟไลน์ชั่วคราว */ }
  };
  setInterval(check, 60_000);
  document.addEventListener('session-expired', goLogin);
  return session;
}
