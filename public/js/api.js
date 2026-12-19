// เรียก API ของ Cloudflare Worker (session อยู่ใน cookie HttpOnly — JavaScript อ่าน token ไม่ได้)

const AUTH_ERRORS = {
  'network': 'เชื่อมต่ออินเทอร์เน็ตไม่ได้ กรุณาตรวจสอบเครือข่าย',
  'timeout': 'ระบบใช้เวลานานเกินไป กรุณาลองใหม่',
  'internal': 'เกิดข้อผิดพลาดในระบบ กรุณาลองใหม่',
};

const hasThai = (s) => /[\u0E00-\u0E7F]/.test(s || '');

export function thaiError(err) {
  if (!err) return 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ';
  if (hasThai(err.message)) return err.message;
  return AUTH_ERRORS[err.code] || 'เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง';
}

async function request(method, path, body) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30_000);
  let res;
  let json = {};
  try {
    res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
    });
    json = await res.json().catch(() => ({}));
  } catch (e) {
    const err = new Error(e.name === 'AbortError' ? 'timeout' : 'network');
    err.code = e.name === 'AbortError' ? 'timeout' : 'network';
    err.thai = thaiError(err);
    throw err;
  } finally {
    clearTimeout(timer);
  }
  if (!res.ok || json.error) {
    const err = new Error(json.error?.message || `HTTP ${res.status}`);
    err.code = json.error?.status || 'internal';
    err.details = json.error?.details;
    err.http = res.status;
    err.thai = thaiError(err);
    if (res.status === 401 && !path.startsWith('/api/auth/')) document.dispatchEvent(new CustomEvent('session-expired'));
    throw err;
  }
  return json;
}

/** เรียกฟังก์ชันฝั่ง server (ชื่อเดียวกับเวอร์ชันเดิม) — การเขียนข้อมูลจะกระตุ้นให้ทุกหน้าโหลดข้อมูลใหม่ */
export async function call(name, data = {}) {
  const { result } = await request('POST', `/api/call/${encodeURIComponent(name)}`, { data });
  if (!/^(list|get|count)/.test(name)) document.dispatchEvent(new CustomEvent('data-changed', { detail: name }));
  return result;
}

export const auth = {
  me: () => request('GET', '/api/auth/me'),
  signup: (email, password, displayName) => request('POST', '/api/auth/signup', { email, password, displayName }),
  login: (email, password) => request('POST', '/api/auth/login', { email, password }),
  logout: () => request('POST', '/api/auth/logout', {}),
  forgot: (email) => request('POST', '/api/auth/forgot', { email }),
  reset: (token, password) => request('POST', '/api/auth/reset', { token, password }),
  changePassword: (currentPassword, newPassword) => request('POST', '/api/auth/change-password', { currentPassword, newPassword }),
};

export const health = () => fetch('/api/health').then((r) => r.json());
