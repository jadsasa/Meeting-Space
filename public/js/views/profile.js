import { auth, call } from '../api.js';
import { esc, toast, withBusy, ROLE_TEXT } from '../ui.js';
import { mascot, icon } from '../icons.js';
import { openModal } from '../ui.js';
import { installState, promptInstall } from '../pwa.js';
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
      <section class="glass card fade-in-up d2">
        <div class="card-header"><div><h2 class="h2">ลบบัญชีของฉัน</h2>
          <p class="hint">${ctx.role === 'company'
            ? 'คุณเป็นเจ้าของบริษัท — การลบบัญชีจะ<strong>ลบบริษัทและข้อมูลทั้งหมด</strong> (ห้อง การจอง รายงาน ประวัติ) และสมาชิกทุกคนจะออกจากบริษัททันที ควรดาวน์โหลดสำรองข้อมูลก่อนที่เมนู "บริษัทและแพ็กเกจ"'
            : 'ระบบจะยกเลิกการจองที่ยังไม่ถึงเวลา และลบชื่อ-อีเมลของคุณออกจากประวัติการจองและประวัติการใช้งาน กู้คืนไม่ได้'}
            · <a href="/privacy" target="_blank" class="underline">นโยบายความเป็นส่วนตัว</a></p></div></div>
        <div><button class="btn btn-danger" type="button" id="delete-account">${icon('trash-2')}${ctx.role === 'company' ? 'ลบบริษัทและบัญชีของฉัน' : 'ลบบัญชีของฉัน'}</button></div>
      </section>
    </div>
    <section class="glass card fade-in-up d1">
      <div class="card-header"><h2 class="h2">ธีมการแสดงผล</h2></div>
      <div class="stack" id="themes">
        ${THEMES.map((t) => `<button type="button" class="btn justify-start" data-theme-id="${t.id}" aria-pressed="${t.id === currentTheme()}">
          <span class="swatch" style="--sw:${t.swatch};width:22px;height:22px"></span>${esc(t.name)}</button>`).join('')}
      </div>
      <div class="mt-4 text-center" style="width:110px;margin-inline:auto">${mascot('happy')}</div>
      <div id="install" class="stack mt-4" hidden>
        <div class="label">ติดตั้งเป็นแอป</div>
        <p class="hint" style="margin:0" id="install-hint"></p>
        <button class="btn" type="button" id="install-btn" hidden>${icon('smartphone')}ติดตั้งแอปลงเครื่องนี้</button>
      </div>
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

  // ---------- ติดตั้งแอป (PWA) ----------
  const inst = installState();
  if (!inst.installed) {
    el.querySelector('#install').hidden = false;
    el.querySelector('#install-hint').textContent = inst.canPrompt
      ? 'เปิดได้จากหน้าจอหลักเหมือนแอปทั่วไป ไม่ต้องโหลดจาก Store'
      : inst.ios
        ? 'บน iPhone/iPad: กดปุ่มแชร์ (สี่เหลี่ยมมีลูกศรขึ้น) ใน Safari แล้วเลือก "เพิ่มไปยังหน้าจอโฮม"'
        : 'บน Android: เปิดเมนู ⋮ ของ Chrome แล้วเลือก "ติดตั้งแอป" หรือ "เพิ่มลงในหน้าจอหลัก"';
    const btn = el.querySelector('#install-btn');
    btn.hidden = !inst.canPrompt;
    btn.addEventListener('click', async () => {
      const ok = await promptInstall();
      if (ok) { toast('ติดตั้งแอปเรียบร้อย', 'success'); el.querySelector('#install').hidden = true; }
    });
  }

  // ---------- ลบบัญชี ----------
  el.querySelector('#delete-account').addEventListener('click', () => {
    const owner = ctx.role === 'company';
    const { el: m } = openModal({
      title: owner ? 'ลบบริษัทและบัญชีของฉัน' : 'ลบบัญชีของฉัน',
      body: `<form id="del-form" class="stack">
        <p style="margin:0">${owner
          ? `การลบนี้จะลบบริษัท <strong>${esc(ctx.company.name)}</strong> พร้อมห้อง การจอง รายงาน และประวัติทั้งหมดอย่างถาวร สมาชิกทุกคนจะออกจากบริษัททันที`
          : 'บัญชีจะถูกลบถาวร การจองที่ยังไม่ถึงเวลาจะถูกยกเลิก และชื่อ-อีเมลของคุณจะถูกลบออกจากประวัติ'}</p>
        <p class="hint" style="margin:0;color:var(--danger)">กู้คืนไม่ได้</p>
        ${owner ? `<div class="field"><label for="del-company">พิมพ์ชื่อบริษัทเพื่อยืนยัน: <strong>${esc(ctx.company.name)}</strong></label><input id="del-company" class="input" autocomplete="off" required></div>` : ''}
        <input type="email" name="username" value="${esc(ctx.user.email)}" autocomplete="username" hidden>
        <div class="field"><label for="del-pass">รหัสผ่านของคุณ</label><input id="del-pass" type="password" class="input" required autocomplete="current-password"></div>
      </form>`,
      footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn btn-danger" type="submit" form="del-form">${icon('trash-2')}ลบถาวร</button>`,
    });
    m.querySelector('#del-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const confirmName = owner ? m.querySelector('#del-company').value.trim() : '';
      if (owner && confirmName !== ctx.company.name) return toast('ชื่อบริษัทที่พิมพ์ไม่ตรง', 'warning');
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          await auth.deleteAccount(m.querySelector('#del-pass').value, confirmName);
          location.replace('/?deleted=1');
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
  });
}
