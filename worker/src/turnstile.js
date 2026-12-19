// Cloudflare Turnstile — กันบอทสมัครสมาชิก / ขอรีเซ็ตรหัสผ่านรัว ๆ
// เปิดใช้เมื่อมีทั้ง var TURNSTILE_SITE_KEY (หน้าเว็บ) และ secret TURNSTILE_SECRET_KEY (ฝั่ง server)
// ถ้ายังไม่ได้ตั้ง secret ระบบข้ามการตรวจ (ใช้งานได้ตามปกติ) เพื่อไม่ให้ระบบล็อกตัวเอง
import { fail } from './http.js';

export const turnstileEnabled = (env) => Boolean(env.TURNSTILE_SECRET_KEY);

export async function verifyTurnstile(env, token, ip) {
  if (!turnstileEnabled(env)) return;
  if (typeof token !== 'string' || !token || token.length > 2048) fail('permission-denied', 'กรุณายืนยันว่าคุณไม่ใช่บอท (กล่องตรวจสอบด้านบนปุ่ม) แล้วลองใหม่');
  const form = new FormData();
  form.append('secret', env.TURNSTILE_SECRET_KEY);
  form.append('response', token);
  if (ip && ip !== 'local') form.append('remoteip', ip);
  let out;
  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    out = await res.json();
  } catch (err) {
    console.error('turnstile', String(err));
    fail('unavailable', 'ตรวจสอบความปลอดภัยไม่สำเร็จชั่วคราว กรุณาลองใหม่อีกครั้ง');
  }
  if (!out?.success) fail('permission-denied', 'การยืนยันว่าไม่ใช่บอทหมดอายุหรือไม่ผ่าน กรุณาลองใหม่');
}
