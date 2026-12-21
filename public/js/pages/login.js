import { auth, thaiError } from '../api.js';
import { currentUser, nonMemberRoute } from '../session.js';
import { toast, withBusy, openModal, esc } from '../ui.js';
import { mascot, meetingScene, renderIcons } from '../icons.js';
import { applyDesign, getDesign } from '../theme.js';
import { mountThemeFab } from '../theme-panel.js';
import { mountCaptcha } from '../captcha.js';

const next = new URLSearchParams(location.search).get('next');
const safeNext = next && next.startsWith('/') && !next.startsWith('//') ? next : '/app';

document.getElementById('mascot').innerHTML = mascot('happy', 'mascot');
document.getElementById('auth-art').innerHTML = `${meetingScene()}<div class="tagline">จองห้องง่าย ไม่ชนกัน</div><p class="muted" style="margin:.3rem 0 0">ดูตารางว่าง · จองล่วงหน้า · Check-in ด้วย QR</p>`;
applyDesign(getDesign(), { save: false }); // แค่แสดง ไม่นับเป็นการเลือกเอง (ให้ค่าของบริษัทมีผลหลังล็อกอิน)
mountThemeFab();
renderIcons();

if (new URLSearchParams(location.search).has('deleted')) {
  toast('ลบบัญชีเรียบร้อยแล้ว ขอบคุณที่ใช้งานครับ', 'success', 6000);
  history.replaceState(null, '', '/');
}

const existing = await currentUser().catch(() => null);
if (existing) location.replace(existing.member ? safeNext : await nonMemberRoute(safeNext));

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
      location.replace(me?.member ? safeNext : await nonMemberRoute(safeNext));
    } catch (err) {
      toast(err.thai || thaiError(err), 'error');
    }
  });
});

document.getElementById('forgot').addEventListener('click', () => {
  const { el, close } = openModal({
    title: 'ลืมรหัสผ่าน',
    body: `<form id="reset" class="stack"><p class="muted" style="margin:0">ระบบจะส่งลิงก์ตั้งรหัสผ่านใหม่ไปที่อีเมลของคุณ (ใช้ได้ 60 นาที)</p>
      <div class="field"><label for="reset-email">อีเมล</label><input id="reset-email" type="email" class="input" required value="${esc(form.email.value)}"></div>
      <div id="reset-captcha" hidden></div></form>`,
    footer: '<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" form="reset" type="submit">ส่งลิงก์</button>',
  });
  const captchaReady = mountCaptcha(el.querySelector('#reset-captcha'));
  el.querySelector('#reset').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy(el.querySelector('[type=submit]'), async () => {
      const captcha = await captchaReady;
      try {
        if (captcha.enabled && !captcha.token()) return toast('กรุณารอให้กล่องยืนยันว่าไม่ใช่บอทผ่านก่อน', 'warning');
        await auth.forgot(el.querySelector('#reset-email').value.trim(), captcha.token());
        close();
        toast('ถ้ามีบัญชีนี้ในระบบ เราได้ส่งลิงก์ตั้งรหัสผ่านใหม่แล้ว กรุณาตรวจสอบอีเมล (รวมถึงโฟลเดอร์ Spam)', 'success');
      } catch (err) {
        captcha.reset();
        toast(err.thai, 'error');
      }
    });
  });
});
