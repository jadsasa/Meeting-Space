import { auth, thaiError } from '../api.js';
import { currentUser } from '../session.js';
import { toast, withBusy, openModal, esc } from '../ui.js';
import { mascot, renderIcons } from '../icons.js';
import { renderThemePicker } from '../theme.js';

const next = new URLSearchParams(location.search).get('next');
const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';

document.getElementById('mascot').innerHTML = mascot('happy', 'mascot');
renderThemePicker(document.getElementById('theme'));
renderIcons();

const existing = await currentUser().catch(() => null);
if (existing) location.replace(existing.member ? safeNext : '/signup?step=company');

const form = document.getElementById('login-form');
form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = form.email.value.trim();
  const password = form.password.value;
  if (!email || !password) return toast('กรุณากรอกอีเมลและรหัสผ่าน', 'warning');
  await withBusy(form.querySelector('[type=submit]'), async () => {
    try {
      await auth.login(email, password);
      const me = await currentUser();
      location.replace(me?.member ? safeNext : '/signup?step=company');
    } catch (err) {
      toast(err.thai || thaiError(err), 'error');
    }
  });
});

document.getElementById('forgot').addEventListener('click', () => {
  const { el, close } = openModal({
    title: 'ลืมรหัสผ่าน',
    body: `<form id="reset" class="stack"><p class="muted" style="margin:0">ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของคุณ (ใช้ได้ 60 นาที)</p>
      <div class="field"><label for="reset-email">อีเมล</label><input id="reset-email" type="email" class="input" required value="${esc(form.email.value)}"></div></form>`,
    footer: '<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" form="reset" type="submit">ส่งลิงก์</button>',
  });
  el.querySelector('#reset').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy(el.querySelector('[type=submit]'), async () => {
      try {
        await auth.forgot(el.querySelector('#reset-email').value.trim());
        close();
        toast('ถ้ามีบัญชีนี้ในระบบ เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่แล้ว กรุณาตรวจสอบอีเมล (รวมถึงโฟลเดอร์ Spam)', 'success');
      } catch (err) {
        toast(err.thai, 'error');
      }
    });
  });
});
