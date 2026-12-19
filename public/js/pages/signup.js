import { auth, call } from '../api.js';
import { currentUser, logout } from '../session.js';
import { toast, withBusy } from '../ui.js';
import { mascot, renderIcons } from '../icons.js';
import { mountCaptcha } from '../captcha.js';

document.getElementById('mascot').innerHTML = mascot('happy', 'mascot');
renderIcons();
const form = document.getElementById('signup-form');
const accountBox = form.querySelector('[data-account]');

const hideAccount = () => {
  accountBox.hidden = true;
  accountBox.querySelectorAll('input').forEach((i) => { i.required = false; });
};

let me = await currentUser().catch(() => null);
if (me) {
  if (me.member) location.replace('/app');
  // ล็อกอินแล้วแต่ยังไม่มีบริษัท → กรอกเฉพาะข้อมูลบริษัท
  hideAccount();
  document.getElementById('subtitle').textContent = `บัญชี ${me.account.email} ยังไม่ได้อยู่ในบริษัทใด — สร้างบริษัทใหม่ หรือเข้าร่วมด้วยโค้ดเชิญ`;
  form.displayName.value = me.account.name || '';
  document.getElementById('captcha').remove();
  document.getElementById('login-link').hidden = true;
  const out = document.getElementById('logout');
  out.hidden = false;
  out.addEventListener('click', logout);
}

const captcha = me ? null : await mountCaptcha(document.getElementById('captcha'));

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const companyName = form.companyName.value.trim();
  const displayName = form.displayName.value.trim();
  if (companyName.length < 2) return toast('กรุณากรอกชื่อบริษัท (อย่างน้อย 2 ตัวอักษร)', 'warning');
  if (displayName.length < 2) return toast('กรุณากรอกชื่อ-นามสกุล', 'warning');
  if (!me) {
    if (form.password.value.length < 8) return toast('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'warning');
    if (form.password.value !== form.password2.value) return toast('รหัสผ่านทั้งสองช่องไม่ตรงกัน', 'warning');
  }
  await withBusy(form.querySelector('[type=submit]'), async () => {
    try {
      if (!me) {
        if (captcha?.enabled && !captcha.token()) throw Object.assign(new Error(), { thai: 'กรุณารอให้กล่องยืนยันว่าไม่ใช่บอทผ่านก่อน แล้วกดอีกครั้ง' });
        try {
          await auth.signup(form.email.value.trim(), form.password.value, displayName, captcha?.token() || '');
        } finally {
          captcha?.reset();
        }
        me = { account: {} };
        hideAccount(); // สมัครบัญชีสำเร็จแล้ว ถ้าสร้างบริษัทไม่สำเร็จ ลองใหม่ได้โดยไม่ต้องสมัครซ้ำ
      }
      await call('registerCompany', { companyName, displayName });
      toast('สร้างบริษัทเรียบร้อย ยินดีต้อนรับ!', 'success');
      location.replace('/app#/admin/rooms');
    } catch (err) {
      toast(err.thai, 'error');
    }
  });
});
