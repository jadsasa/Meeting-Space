import { auth, call } from '../api.js';
import { esc, toast, withBusy, ROLE_TEXT } from '../ui.js';
import { mascot } from '../icons.js';
import { THEMES, currentTheme, setTheme } from '../theme.js';
import { fmtDateTime } from '../thai-date.js';

export function render(el, ctx) {
  const p = ctx.profile;
  el.innerHTML = `
  <div class="grid gap-5 lg:grid-cols-[2fr_1fr]">
    <div class="stack">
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
          <div><button class="btn btn-primary" type="submit">บันทึก</button></div>
        </form>
      </section>
      <section class="glass card fade-in-up d1">
        <div class="card-header"><div><h2 class="h2">เปลี่ยนรหัสผ่าน</h2><p class="hint">หลังเปลี่ยน อุปกรณ์อื่นที่ล็อกอินไว้จะถูกออกจากระบบ</p></div></div>
        <form id="password" class="stack" autocomplete="on">
          <input type="email" name="username" value="${esc(ctx.user.email)}" autocomplete="username" hidden>
          <div class="grid sm:grid-cols-3 gap-4">
            <div class="field"><label for="cur">รหัสผ่านปัจจุบัน</label><input id="cur" type="password" class="input" required autocomplete="current-password"></div>
            <div class="field"><label for="np">รหัสผ่านใหม่</label><input id="np" type="password" class="input" required minlength="8" autocomplete="new-password"></div>
            <div class="field"><label for="np2">ยืนยันรหัสผ่านใหม่</label><input id="np2" type="password" class="input" required minlength="8" autocomplete="new-password"></div>
          </div>
          <div><button class="btn" type="submit">เปลี่ยนรหัสผ่าน</button></div>
        </form>
      </section>
    </div>
    <section class="glass card fade-in-up d1">
      <div class="card-header"><h2 class="h2">ธีมการแสดงผล</h2></div>
      <div class="stack" id="themes">
        ${THEMES.map((t) => `<button type="button" class="btn justify-start" data-theme-id="${t.id}" aria-pressed="${t.id === currentTheme()}">
          <span class="swatch" style="--sw:${t.swatch};width:22px;height:22px"></span>${esc(t.name)}</button>`).join('')}
      </div>
      <div class="mt-4 text-center" style="width:110px;margin-inline:auto">${mascot('happy')}</div>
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

  el.querySelector('#password').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const np = f.querySelector('#np').value;
    if (np.length < 8) return toast('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร', 'warning');
    if (np !== f.querySelector('#np2').value) return toast('รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน', 'warning');
    await withBusy(e.submitter, async () => {
      try {
        await auth.changePassword(f.querySelector('#cur').value, np);
        f.reset();
        toast('เปลี่ยนรหัสผ่านเรียบร้อย', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });
}
