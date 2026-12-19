import { auth, call } from '../api.js';
import { currentUser } from '../session.js';
import { toast, withBusy, esc, ROLE_TEXT } from '../ui.js';
import { inviteArt, renderIcons } from '../icons.js';
import { fmtDateTime } from '../thai-date.js';
import { mountCaptcha } from '../captcha.js';

document.getElementById('mascot').innerHTML = inviteArt('mascot');
renderIcons();

const form = document.getElementById('join-form');
const info = document.getElementById('invite-info');
const account = document.getElementById('account');
const guest = form.querySelector('[data-guest]');
let mode = 'new';
let invite = null;

let me = await currentUser().catch(() => null);
if (me) {
  if (me.member) {
    toast('บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว', 'info');
    location.replace('/app');
  }
  guest.hidden = true;
  guest.querySelectorAll('input').forEach((i) => { i.required = false; });
  const p = form.querySelector('[data-signed-in]');
  p.hidden = false;
  p.textContent = `เข้าร่วมด้วยบัญชี ${me.account.email}`;
  form.displayName.value = me.account.name || '';
}

form.querySelectorAll('[data-mode]').forEach((btn) => btn.addEventListener('click', () => {
  mode = btn.dataset.mode;
  form.querySelectorAll('[data-mode]').forEach((b) => {
    const on = b === btn;
    b.classList.toggle('btn-primary', on);
    b.setAttribute('aria-selected', String(on));
  });
  form.password.autocomplete = mode === 'new' ? 'new-password' : 'current-password';
  form.querySelectorAll('[data-new-only]').forEach((n) => { n.hidden = mode !== 'new'; });
}));

async function checkCode() {
  const code = form.code.value.trim().toUpperCase();
  if (!code) return toast('กรุณากรอกโค้ดเชิญ', 'warning');
  await withBusy(document.getElementById('check-code'), async () => {
    try {
      invite = await call('getInviteInfo', { code });
      info.innerHTML = `คำเชิญเข้าร่วม <strong>${esc(invite.companyName)}</strong> ในฐานะ ${esc(ROLE_TEXT[invite.role])}<br><span class="hint">หมดอายุ ${esc(fmtDateTime(invite.expiresAt))}${invite.email ? ` · สำหรับ ${esc(invite.email)}` : ''}</span>`;
      if (invite.email && !me) form.email.value = invite.email;
      account.hidden = false;
      form.displayName.focus();
    } catch (err) {
      invite = null;
      account.hidden = true;
      toast(err.thai, 'error');
    }
  });
}

const captchaReady = me ? Promise.resolve({ enabled: false, token: () => '', reset() {} }) : mountCaptcha(document.getElementById('captcha'));

document.getElementById('check-code').addEventListener('click', checkCode);
const fromUrl = new URLSearchParams(location.search).get('code');
if (fromUrl) { form.code.value = fromUrl.toUpperCase(); checkCode(); }

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!invite) return checkCode();
  const displayName = form.displayName.value.trim();
  if (displayName.length < 2) return toast('กรุณากรอกชื่อ-นามสกุล', 'warning');
  await withBusy(form.querySelector('[type=submit]'), async () => {
    try {
      if (!me) {
        const email = form.email.value.trim();
        const password = form.password.value;
        if (mode === 'new') {
          if (password.length < 8) throw Object.assign(new Error(), { thai: 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' });
          const captcha = await captchaReady;
          if (captcha.enabled && !captcha.token()) throw Object.assign(new Error(), { thai: 'กรุณารอให้กล่องยืนยันว่าไม่ใช่บอทผ่านก่อน แล้วกดอีกครั้ง' });
          try { await auth.signup(email, password, displayName, captcha.token()); } finally { captcha.reset(); }
        } else {
          await auth.login(email, password);
        }
        me = { account: {} };
      }
      await call('acceptInvite', { code: form.code.value.trim().toUpperCase(), displayName });
      toast('เข้าร่วมบริษัทเรียบร้อย', 'success');
      location.replace('/app');
    } catch (err) {
      toast(err.thai, 'error');
    }
  });
});
