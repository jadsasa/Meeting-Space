// Cloudflare Worker — ระบบจองห้องประชุม (Multi-tenant)
// - ไฟล์หน้าเว็บ (public/) เสิร์ฟจาก Workers Static Assets โดยตรง (ฟรี ไม่นับ request)
// - /api/* ทำงานใน Worker: ระบบล็อกอิน, logic การจอง, D1
// - scheduled(): Cron Trigger ทุก 5 นาที
import { json, errorResponse, fail } from './http.js';
import { getCompany } from './db.js';
import * as auth from './auth.js';
import * as company from './api/company.js';
import * as admin from './api/admin.js';
import * as bookings from './api/bookings.js';
import * as reports from './api/reports.js';
import { runHousekeeping } from './cron.js';
import { emailEnabled } from './notify.js';
import { turnstileEnabled } from './turnstile.js';
import { recordError } from './ops.js';
import * as display from './api/display.js';
import * as prefs from './api/prefs.js';
import * as join from './api/join.js';
import * as setup from './api/setup.js';

/** ฟังก์ชันที่เรียกผ่าน POST /api/call/<ชื่อ> (ชื่อเดียวกับเวอร์ชัน Cloud Functions เดิม) */
const CALLS = {
  // บริษัท / สมาชิก / คำเชิญ
  registerCompany: company.registerCompany,
  createInvite: company.createInvite,
  createInvites: company.createInvites,
  exportCompanyData: company.exportCompanyData,
  revokeInvite: company.revokeInvite,
  getInviteInfo: company.getInviteInfo,
  acceptInvite: company.acceptInvite,
  updateMember: company.updateMember,
  removeMember: company.removeMember,
  updateCompany: company.updateCompany,
  getPlans: company.getPlans,
  getCompanyOverview: company.getCompanyOverview,
  listInvites: company.listInvites,
  // ห้อง / อุปกรณ์ / กฎ / สมาชิก
  listRooms: admin.listRooms,
  listEquipment: admin.listEquipment,
  listUsers: admin.listUsers,
  getSettings: admin.getSettingsFor,
  upsertRoom: admin.upsertRoom,
  setRoomActive: admin.setRoomActive,
  upsertEquipment: admin.upsertEquipment,
  setEquipmentActive: admin.setEquipmentActive,
  updateSettings: admin.updateSettings,
  // การจอง
  createBooking: bookings.createBooking,
  updateBooking: bookings.updateBooking,
  cancelBooking: bookings.cancelBooking,
  checkInBooking: bookings.checkInBooking,
  getRoomStatus: bookings.getRoomStatus,
  createRoomDisplay: display.createRoomDisplay,
  revokeRoomDisplay: display.revokeRoomDisplay,
  approveBooking: bookings.approveBooking,
  listBookings: bookings.listBookings,
  listMyBookings: bookings.listMyBookings,
  listPending: bookings.listPending,
  countPending: bookings.countPending,
  // ตัวช่วยตั้งค่าครั้งแรก (เทมเพลต)
  setupStatus: setup.setupStatus,
  applySetup: setup.applySetup,
  // ลิงก์เข้าร่วมถาวร / คำขอเข้าร่วม
  getJoinSettings: join.getJoinSettings,
  updateJoinSettings: join.updateJoinSettings,
  listJoinRequests: join.listJoinRequests,
  decideJoinRequest: join.decideJoinRequest,
  getJoinInfo: join.getJoinInfo,
  requestJoin: join.requestJoin,
  verifyJoin: join.verifyJoin,
  resendJoinVerify: join.resendJoinVerify,
  myJoinRequest: join.myJoinRequest,
  cancelJoinRequest: join.cancelJoinRequest,
  // หน้าตา (ธีม)
  saveMyPrefs: prefs.saveMyPrefs,
  setCompanyTheme: prefs.setCompanyTheme,
  // รายงาน / audit
  getReport: reports.getReport,
  listAudit: reports.listAudit,
};

const AUTH_ROUTES = {
  signup: auth.signup,
  login: auth.login,
  logout: auth.logout,
  forgot: auth.forgotPassword,
  reset: auth.resetPassword,
  'change-password': auth.changePassword,
  'delete-account': auth.deleteAccount,
};

async function readJson(req) {
  const text = await req.text();
  if (text.length > 200_000) fail('invalid-argument', 'ข้อมูลใหญ่เกินไป');
  try { return text ? JSON.parse(text) : {}; } catch { fail('invalid-argument', 'รูปแบบข้อมูลไม่ถูกต้อง'); }
}

async function handleApi(req, env, execCtx, url) {
  const path = url.pathname.replace(/^\/api\//, '');

  if (path === 'health' && req.method === 'GET') {
    let database = 'ok';
    try { await env.DB.prepare('SELECT COUNT(*) AS n FROM companies').first(); } catch (err) { database = `error: ${err.message}`; }
    const ok = database === 'ok';
    return json({ ok, database, email: emailEnabled(env), captcha: turnstileEnabled(env), alerts: Boolean(env.ALERT_EMAIL), time: new Date().toISOString() }, ok ? 200 : 503);
  }

  // ค่าที่หน้าเว็บต้องรู้ก่อนล็อกอิน (ไม่มีข้อมูลลับ)
  if (path === 'config' && req.method === 'GET') {
    return json({ turnstileSiteKey: turnstileEnabled(env) && env.TURNSTILE_SITE_KEY ? env.TURNSTILE_SITE_KEY : '', email: emailEnabled(env) });
  }

  const ctx = { env, db: env.DB, origin: url.origin, req, waitUntil: (p) => execCtx.waitUntil(p), ...(await auth.loadContext(req, env.DB)) };

  if (path === 'auth/me' && req.method === 'GET') {
    if (!ctx.account) return json({ error: { status: 'unauthenticated', message: 'กรุณาเข้าสู่ระบบก่อน' } }, 401);
    const comp = ctx.member ? await getCompany(env.DB, ctx.member.companyId) : null;
    return json({ account: ctx.account, member: ctx.member, company: comp });
  }

  if (req.method !== 'POST') fail('invalid-argument', 'รองรับเฉพาะ POST');
  // ป้องกัน CSRF: ต้องมี header ที่ตั้งได้เฉพาะจาก JavaScript ของเว็บเราเอง (ไม่เปิด CORS)
  if (req.headers.get('X-Requested-With') !== 'fetch') fail('permission-denied', 'คำขอไม่ถูกต้อง');
  const body = await readJson(req);

  // หน้าจอสถานะหน้าห้อง: ใช้โทเคนของห้อง ไม่ใช้ session
  if (path === 'display') return json({ result: await display.displayStatus(env, body, url.origin) });

  if (path.startsWith('auth/')) {
    const fn = AUTH_ROUTES[path.slice(5)];
    if (!fn) fail('not-found', 'ไม่พบหน้านี้');
    const out = await fn(req, env, body, ctx);
    return json(out.body, 200, out.cookie ? { 'Set-Cookie': out.cookie } : {});
  }

  if (path.startsWith('call/')) {
    const name = path.slice(5);
    const fn = Object.hasOwn(CALLS, name) ? CALLS[name] : null;
    if (!fn) fail('not-found', 'ไม่พบฟังก์ชันนี้');
    const result = await fn(ctx, body.data ?? {});
    return json({ result: result ?? null });
  }
  fail('not-found', 'ไม่พบหน้านี้');
}

export default {
  async fetch(req, env, execCtx) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      try {
        return await handleApi(req, env, execCtx, url);
      } catch (err) {
        const res = errorResponse(err);
        if (res.status >= 500) execCtx.waitUntil(recordError(env, `api:${url.pathname}`, err));
        return res;
      }
    }
    return env.ASSETS.fetch(req);
  },

  async scheduled(_event, env, execCtx) {
    execCtx.waitUntil(runHousekeeping(env).catch(async (err) => {
      console.error('housekeeping failed', err?.stack || String(err));
      await recordError(env, 'cron', err);
    }));
  },
};

export { CALLS };
