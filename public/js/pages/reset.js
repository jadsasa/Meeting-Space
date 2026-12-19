import { auth } from '../api.js';
import { toast, withBusy } from '../ui.js';
import { lockArt, renderIcons } from '../icons.js';

document.getElementById('mascot').innerHTML = lockArt('mascot');
renderIcons();
const token = new URLSearchParams(location.search).get('token') || '';
const form = document.getElementById('reset-form');
if (!token) toast('ลิงก์ไม่ถูกต้อง กรุณาขอลิงก์รีเซ็ตรหัสผ่านใหม่จากหน้าเข้าสู่ระบบ', 'error');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (form.password.value.length < 8) return toast('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'warning');
  if (form.password.value !== form.password2.value) return toast('รหัสผ่านทั้งสองช่องไม่ตรงกัน', 'warning');
  await withBusy(form.querySelector('[type=submit]'), async () => {
    try {
      await auth.reset(token, form.password.value);
      toast('ตั้งรหัสผ่านใหม่เรียบร้อย กรุณาเข้าสู่ระบบ', 'success');
      setTimeout(() => location.replace('/'), 1200);
    } catch (err) {
      toast(err.thai, 'error');
    }
  });
});
