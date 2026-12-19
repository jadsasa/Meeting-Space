import { auth, call, SDK, thaiError } from '../firebase.js';
import { esc, toast, withBusy, ROLE_TEXT } from '../ui.js';
import { mascot } from '../icons.js';
import { THEMES, currentTheme, setTheme } from '../theme.js';
import { fmtDateTime } from '../thai-date.js';
import { buildInfo } from '../firebase-config.js';

const { sendPasswordResetEmail } = await import(`${SDK}/firebase-auth.js`);

export function render(el, ctx) {
  const p = ctx.profile;
  el.innerHTML = `
  <div class="grid gap-5 lg:grid-cols-[2fr_1fr]">
    <section class="glass card fade-in-up">
      <div class="card-header"><h2 class="h2">ข้อมูลของฉัน</h2></div>
      <form id="profile" class="stack">
        <div class="field"><label for="displayName">ชื่อ-นามสกุล</label>
          <input id="displayName" class="input" required maxlength="80" value="${esc(p.displayName || '')}"></div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div class="field"><span class="label">อีเมล</span><div>${esc(ctx.user.email)}</div></div>
          <div class="field"><span class="label">บทบาท</span><div>${esc(ROLE_TEXT[ctx.role])}</div></div>
          <div class="field"><span class="label">บริษัท</span><div>${esc(ctx.company.name)}</div></div>
          <div class="field"><span class="label">เข้าร่วมเมื่อ</span><div>${p.createdAt ? esc(fmtDateTime(p.createdAt)) : '-'}</div></div>
        </div>
        <div class="row"><button class="btn btn-primary" type="submit">บันทึก</button>
          <button class="btn" type="button" id="reset-pw">ส่งลิงก์เปลี่ยนรหัสผ่าน</button></div>
      </form>
    </section>
    <section class="glass card fade-in-up d1">
      <div class="card-header"><h2 class="h2">ธีมการแสดงผล</h2></div>
      <div class="stack" id="themes">
        ${THEMES.map((t) => `<button type="button" class="btn justify-start" data-theme-id="${t.id}" aria-pressed="${t.id === currentTheme()}">
          <span class="swatch" style="--sw:${t.swatch};width:22px;height:22px"></span>${esc(t.name)}</button>`).join('')}
      </div>
      <div class="mt-4 text-center" style="width:110px;margin-inline:auto">${mascot('happy')}</div>
      <p class="hint text-center">เวอร์ชัน ${esc(buildInfo.commit)} · ${esc(buildInfo.env)}</p>
    </section>
  </div>`;

  const markThemes = () => el.querySelectorAll('[data-theme-id]').forEach((b) => {
    const on = b.dataset.themeId === currentTheme();
    b.setAttribute('aria-pressed', String(on));
    b.classList.toggle('btn-primary', on);
  });
  markThemes();
  el.querySelector('#themes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-theme-id]');
    if (b) { setTheme(b.dataset.themeId); markThemes(); }
  });

  el.querySelector('#profile').addEventListener('submit', async (e) => {
    e.preventDefault();
    const displayName = el.querySelector('#displayName').value.trim();
    await withBusy(e.submitter, async () => {
      try {
        await call('updateMember', { uid: ctx.user.uid, displayName });
        document.getElementById('user-name').textContent = displayName;
        toast('บันทึกข้อมูลแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });

  el.querySelector('#reset-pw').addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        await sendPasswordResetEmail(auth, ctx.user.email);
        toast(`ส่งลิงก์เปลี่ยนรหัสผ่านไปที่ ${ctx.user.email} แล้ว`, 'success');
      } catch (err) { toast(thaiError(err), 'error'); }
    });
  });
}
