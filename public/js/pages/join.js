// เข้าร่วมบริษัท: โค้ดเชิญ (?code=) · ลิงก์เข้าร่วมถาวร (?company=) · ยืนยันอีเมล (?verify=) · สถานะคำขอ
import { auth, call, thaiError } from '../api.js';
import { currentUser, logout } from '../session.js';
import { toast, withBusy, esc, ROLE_TEXT } from '../ui.js';
import { inviteArt, mascot, icon, renderIcons } from '../icons.js';
import { fmtDateTime } from '../thai-date.js';
import { mountCaptcha } from '../captcha.js';

document.getElementById('mascot').innerHTML = inviteArt('mascot');
renderIcons();

const params = new URLSearchParams(location.search);
const form = document.getElementById('join-form');
const info = document.getElementById('invite-info');
const account = document.getElementById('account');
const statusBox = document.getElementById('join-status');
const guest = form.querySelector('[data-guest]');
const isJoinCode = (c) => /^J[A-Z0-9]{11}$/.test(c);
let mode = 'new';
let invite = null;   // คำเชิญ (โค้ดเชิญ)
let joinLink = null; // ลิงก์เข้าร่วมถาวร { code, companyName }
let pollTimer = null;

let me = await currentUser().catch(() => null);
if (me?.member) {
  toast('บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว', 'info');
  location.replace('/app');
}
function signedInUi() {
  guest.hidden = true;
  guest.querySelectorAll('input').forEach((i) => { i.required = false; });
  const p = form.querySelector('[data-signed-in]');
  p.hidden = false;
  p.textContent = `เข้าร่วมด้วยบัญชี ${me.account.email}`;
  form.displayName.value = me.account.name || '';
}
if (me) signedInUi();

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

// ---------- สถานะคำขอเข้าร่วม ----------
function showStatus(r) {
  clearInterval(pollTimer);
  const art = document.getElementById('mascot');
  form.hidden = true;
  info.hidden = true;
  statusBox.hidden = false;
  const company = esc(r.companyName || 'บริษัท');
  const out = `<button type="button" class="btn btn-sm btn-ghost" data-logout>${icon('log-out')}ออกจากระบบ</button>`;
  if (r.status === 'verifying') {
    art.innerHTML = mascot('wait', 'mascot');
    statusBox.innerHTML = `<p class="muted" style="margin:0">เราส่งลิงก์ยืนยันไปที่ <strong>${esc(r.email)}</strong><br>กดลิงก์ในอีเมลเพื่อเข้าร่วม <strong>${company}</strong> ได้ทันที</p>
      <p class="hint" style="margin:0">ไม่เห็นอีเมล? ดูในโฟลเดอร์ Junk / Spam ด้วย</p>
      <button type="button" class="btn btn-primary w-full" data-resend>${icon('mail')}ส่งอีเมลยืนยันอีกครั้ง</button>
      <div class="flex gap-2" style="justify-content:center"><button type="button" class="btn btn-sm" data-cancel>ยกเลิกคำขอ</button>${out}</div>`;
    document.querySelector('h1').textContent = 'ตรวจอีเมลของคุณ';
  } else if (r.status === 'pending') {
    art.innerHTML = mascot('wait', 'mascot');
    statusBox.innerHTML = `<p class="muted" style="margin:0">ส่งคำขอเข้าร่วม <strong>${company}</strong> แล้ว<br>ผู้ดูแลระบบได้รับอีเมลแจ้ง เมื่ออนุมัติแล้วหน้านี้จะพาเข้าระบบเอง และคุณจะได้รับอีเมลแจ้งด้วย</p>
      <div class="flex gap-2" style="justify-content:center"><button type="button" class="btn btn-sm" data-cancel>ยกเลิกคำขอ</button>${out}</div>`;
    document.querySelector('h1').textContent = 'รอผู้ดูแลระบบอนุมัติ';
    pollTimer = setInterval(async () => {
      const s = await call('myJoinRequest').catch(() => null);
      if (s?.status === 'member' || s?.status === 'approved') { clearInterval(pollTimer); toast('ได้รับอนุมัติแล้ว ยินดีต้อนรับ', 'success'); location.replace('/app'); }
      else if (s && s.status !== 'pending') showStatus(s);
    }, 15_000);
  } else if (r.status === 'rejected') {
    art.innerHTML = mascot('sad', 'mascot');
    statusBox.innerHTML = `<p class="muted" style="margin:0">ผู้ดูแลระบบของ <strong>${company}</strong> ไม่ได้อนุมัติคำขอ<br>หากคิดว่าเป็นความผิดพลาด กรุณาติดต่อผู้ดูแลระบบ</p>
      <div class="flex gap-2" style="justify-content:center"><button type="button" class="btn btn-sm" data-again>ใช้โค้ดอื่น</button>${out}</div>`;
    document.querySelector('h1').textContent = 'คำขอไม่ได้รับการอนุมัติ';
  } else {
    statusBox.hidden = true; form.hidden = false; info.hidden = false;
    document.querySelector('h1').textContent = 'เข้าร่วมบริษัท';
    art.innerHTML = inviteArt('mascot');
  }
  renderIcons(statusBox);
}

statusBox.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.matches('[data-logout]')) return logout();
  if (b.matches('[data-again]')) return showStatus({ status: 'none' });
  await withBusy(b, async () => {
    try {
      if (b.matches('[data-resend]')) { const r = await call('resendJoinVerify'); toast(`ส่งอีเมลยืนยันไปที่ ${r.email} แล้ว`, 'success'); }
      if (b.matches('[data-cancel]')) { await call('cancelJoinRequest'); toast('ยกเลิกคำขอแล้ว', 'info'); showStatus({ status: 'none' }); }
    } catch (err) { toast(err.thai || thaiError(err), 'error'); }
  });
});

// ---------- ตรวจโค้ด ----------
async function checkCode() {
  const code = form.code.value.trim().toUpperCase();
  if (!code) return toast('กรุณากรอกโค้ด', 'warning');
  await withBusy(document.getElementById('check-code'), async () => {
    try {
      invite = null; joinLink = null;
      if (isJoinCode(code)) {
        const r = await call('getJoinInfo', { code });
        joinLink = { code, companyName: r.companyName };
        info.innerHTML = `เข้าร่วม <strong>${esc(r.companyName)}</strong> ในฐานะผู้ใช้งาน<br><span class="hint">${r.hasDomains ? 'ใช้อีเมลบริษัท จะเข้าร่วมได้ทันทีหลังยืนยันอีเมล · อีเมลอื่นต้องรอผู้ดูแลระบบอนุมัติ' : 'ผู้ดูแลระบบจะได้รับคำขอและอนุมัติให้คุณ'}</span>`;
      } else {
        invite = await call('getInviteInfo', { code });
        info.innerHTML = `คำเชิญเข้าร่วม <strong>${esc(invite.companyName)}</strong> ในฐานะ ${esc(ROLE_TEXT[invite.role])}<br><span class="hint">${invite.expiresAt < 253402300799000 ? `หมดอายุ ${esc(fmtDateTime(invite.expiresAt))}` : 'คำเชิญไม่มีวันหมดอายุ'}${invite.email ? ` · สำหรับ ${esc(invite.email)}` : ''}</span>`;
        if (invite.email && !me) form.email.value = invite.email;
      }
      account.hidden = false;
      form.displayName.focus();
    } catch (err) {
      account.hidden = true;
      toast(err.thai || thaiError(err), 'error');
    }
  });
}

const captchaReady = me ? Promise.resolve({ enabled: false, token: () => '', reset() {} }) : mountCaptcha(document.getElementById('captcha'));
document.getElementById('check-code').addEventListener('click', checkCode);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!invite && !joinLink) return checkCode();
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
        me = await currentUser();
        if (me?.member) { location.replace('/app'); return; }
        signedInUi();
      }
      if (joinLink) {
        const r = await call('requestJoin', { code: joinLink.code, displayName });
        showStatus(r);
        return;
      }
      await call('acceptInvite', { code: form.code.value.trim().toUpperCase(), displayName });
      toast('เข้าร่วมบริษัทเรียบร้อย', 'success');
      location.replace('/app');
    } catch (err) {
      toast(err.thai || thaiError(err), 'error');
    }
  });
});

// ---------- เริ่มต้นตามลิงก์ ----------
const verify = params.get('verify');
const codeParam = params.get('company') || params.get('code');
if (verify) {
  if (!me) {
    location.replace(`/?next=${encodeURIComponent(`/join?verify=${verify}`)}`);
  } else {
    history.replaceState(null, '', '/join');
    try {
      const r = await call('verifyJoin', { token: verify });
      if (r.status === 'approved') { toast(`ยืนยันอีเมลแล้ว ยินดีต้อนรับสู่ ${r.companyName}`, 'success'); location.replace('/app'); }
      else showStatus(r);
    } catch (err) {
      toast(err.thai || thaiError(err), 'error', 7000);
      const s = await call('myJoinRequest').catch(() => null);
      if (s) showStatus(s);
    }
  }
} else if (codeParam) {
  form.code.value = codeParam.toUpperCase();
  checkCode();
} else if (me) {
  const s = await call('myJoinRequest').catch(() => null);
  if (s && ['verifying', 'pending', 'rejected'].includes(s.status)) showStatus(s);
}
