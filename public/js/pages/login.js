import { auth, configReady, SDK, thaiError } from '../firebase.js';
import { currentUser, showSetupRequired } from '../session.js';
import { toast, withBusy, openModal, esc } from '../ui.js';
import { mascot, renderIcons } from '../icons.js';
import { renderThemePicker } from '../theme.js';

const { signInWithEmailAndPassword, sendPasswordResetEmail } = await import(`${SDK}/firebase-auth.js`);

const next = new URLSearchParams(location.search).get('next');
const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';

if (!configReady) {
  showSetupRequired();
} else {
  document.getElementById('mascot').innerHTML = mascot('happy', 'mascot');
  renderThemePicker(document.getElementById('theme'));
  renderIcons();

  const existing = await currentUser();
  if (existing) location.replace(safeNext);

  const form = document.getElementById('login-form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = form.email.value.trim();
    const password = form.password.value;
    if (!email || !password) return toast('กรุณากรอกอีเมลและรหัสผ่าน', 'warning');
    await withBusy(form.querySelector('[type=submit]'), async () => {
      try {
        await signInWithEmailAndPassword(auth, email, password);
        location.replace(safeNext);
      } catch (err) {
        toast(thaiError(err), 'error');
      }
    });
  });

  document.getElementById('forgot').addEventListener('click', () => {
    const { el, close } = openModal({
      title: 'รีเซ็ตรหัสผ่าน',
      body: `<form id="reset" class="stack"><p class="muted" style="margin:0">ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของคุณ</p>
        <div class="field"><label for="reset-email">อีเมล</label><input id="reset-email" type="email" class="input" required value="${esc(form.email.value)}"></div></form>`,
      footer: '<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" form="reset" type="submit">ส่งลิงก์</button>',
    });
    el.querySelector('#reset').addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = el.querySelector('#reset-email').value.trim();
      await withBusy(el.querySelector('[type=submit]'), async () => {
        try {
          await sendPasswordResetEmail(auth, email);
          close();
          toast('ถ้ามีบัญชีนี้ในระบบ เราได้ส่งลิงก์รีเซ็ตรหัสผ่านไปแล้ว กรุณาตรวจสอบอีเมล', 'success');
        } catch (err) {
          toast(thaiError(err), 'error');
        }
      });
    });
  });
}
