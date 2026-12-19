import { auth, configReady, SDK, call, thaiError } from '../firebase.js';
import { currentUser, showSetupRequired, logout } from '../session.js';
import { toast, withBusy } from '../ui.js';
import { mascot, renderIcons } from '../icons.js';

const { createUserWithEmailAndPassword } = await import(`${SDK}/firebase-auth.js`);

if (!configReady) {
  showSetupRequired();
} else {
  document.getElementById('mascot').innerHTML = mascot('happy', 'mascot');
  renderIcons();
  const form = document.getElementById('signup-form');
  const accountBox = form.querySelector('[data-account]');

  let user = await currentUser();
  if (user) {
    const token = await user.getIdTokenResult(true);
    if (token.claims.companyId) location.replace('/app');
    // ล็อกอินแล้วแต่ยังไม่มีบริษัท → กรอกเฉพาะข้อมูลบริษัท
    accountBox.hidden = true;
    accountBox.querySelectorAll('input').forEach((i) => { i.required = false; });
    document.getElementById('subtitle').textContent = `บัญชี ${user.email} ยังไม่ได้อยู่ในบริษัทใด — สร้างบริษัทใหม่ หรือเข้าร่วมด้วยโค้ดเชิญ`;
    form.displayName.value = user.displayName || '';
    document.getElementById('login-link').hidden = true;
    const out = document.getElementById('logout');
    out.hidden = false;
    out.addEventListener('click', logout);
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const companyName = form.companyName.value.trim();
    const displayName = form.displayName.value.trim();
    if (companyName.length < 2) return toast('กรุณากรอกชื่อบริษัท (อย่างน้อย 2 ตัวอักษร)', 'warning');
    if (displayName.length < 2) return toast('กรุณากรอกชื่อ-นามสกุล', 'warning');
    if (!user) {
      if (form.password.value.length < 8) return toast('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร', 'warning');
      if (form.password.value !== form.password2.value) return toast('รหัสผ่านทั้งสองช่องไม่ตรงกัน', 'warning');
    }

    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        if (!user) {
          const cred = await createUserWithEmailAndPassword(auth, form.email.value.trim(), form.password.value);
          user = cred.user;
        }
        await call('registerCompany', { companyName, displayName });
        await user.getIdToken(true); // รับ Custom Claims ใหม่
        toast('สร้างบริษัทเรียบร้อย ยินดีต้อนรับ!', 'success');
        location.replace('/app#/admin/rooms');
      } catch (err) {
        toast(err.thai || thaiError(err), 'error');
        if (user && !accountBox.hidden) {
          // สมัครบัญชีสำเร็จแล้วแต่สร้างบริษัทไม่สำเร็จ — ลองใหม่ได้โดยไม่ต้องสมัครซ้ำ
          accountBox.hidden = true;
          accountBox.querySelectorAll('input').forEach((i) => { i.required = false; });
        }
      }
    });
  });
}
