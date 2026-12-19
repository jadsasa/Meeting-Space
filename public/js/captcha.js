// Cloudflare Turnstile บนหน้าสมัคร/ลืมรหัสผ่าน — แสดงเฉพาะเมื่อ server เปิดใช้ (มี secret แล้ว)
import { appConfig } from './api.js';

let scriptPromise = null;
function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => { scriptPromise = null; reject(new Error('turnstile')); };
    document.head.append(s);
  });
  return scriptPromise;
}

const timeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), ms))]);

/**
 * วางกล่องยืนยันลงใน container
 * @returns {Promise<{token: () => string, reset: () => void, enabled: boolean}>}
 */
export async function mountCaptcha(container) {
  const off = { enabled: false, token: () => '', reset() {} };
  if (!container) return off;
  const cfg = await appConfig().catch(() => ({}));
  if (!cfg.turnstileSiteKey) { container.hidden = true; return off; }
  container.hidden = false;
  container.innerHTML = '<span class="hint">กำลังโหลดระบบยืนยันว่าไม่ใช่บอท…</span>';
  let value = '';
  let widgetId = null;
  try {
    await timeout(loadTurnstile(), 12_000);
    container.innerHTML = '';
    widgetId = window.turnstile.render(container, {
      sitekey: cfg.turnstileSiteKey,
      language: 'th',
      theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
      size: 'flexible',
      callback: (t) => { value = t; },
      'expired-callback': () => { value = ''; },
      'error-callback': () => { value = ''; },
    });
  } catch {
    container.innerHTML = '<span class="hint" style="color:var(--danger)">โหลดระบบยืนยันไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ตหรือปิดตัวบล็อกโฆษณา แล้วรีเฟรชหน้า</span>';
  }
  return {
    enabled: true,
    token: () => value,
    reset() {
      value = '';
      if (widgetId !== null) { try { window.turnstile.reset(widgetId); } catch { /* ignore */ } }
    },
  };
}
