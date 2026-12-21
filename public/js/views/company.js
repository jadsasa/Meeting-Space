// Module 7: ข้อมูลบริษัท (เจ้าของบริษัท)
import { call } from '../api.js';
import { watchUsers } from '../data.js';
import { esc, toast, withBusy, confirmDialog, ROLE_TEXT } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDateTime } from '../thai-date.js';

export async function render(el, ctx) {
  const { usage } = await call('getCompanyOverview');

  el.innerHTML = `
  <div class="grid gap-5 lg:grid-cols-[1fr_1fr]">
    <section class="glass card fade-in-up">
      <div class="card-header"><h2 class="h2">ข้อมูลบริษัท</h2></div>
      <form id="company" class="stack">
        <div class="field"><label for="c-name">ชื่อบริษัท / องค์กร</label><input id="c-name" class="input" required maxlength="120" value="${esc(ctx.company.name)}"></div>
        <div class="grid sm:grid-cols-2 gap-4">
          <div class="field"><span class="label">รหัสบริษัท (Tenant ID)</span><code>${esc(ctx.companyId)}</code></div>
          <div class="field"><span class="label">สร้างเมื่อ</span><span>${ctx.company.createdAt ? esc(fmtDateTime(ctx.company.createdAt)) : '-'}</span></div>
          <div class="field"><span class="label">เจ้าของบริษัท</span><span>${esc(ctx.company.ownerEmail || ctx.user.email)}</span></div>
          <div class="field"><span class="label">การจอง 30 วันล่าสุด</span><span>${usage.bookings} รายการ</span></div>
        </div>
        <div><button class="btn btn-primary" type="submit">บันทึก</button></div>
      </form>
    </section>
    <section class="glass card fade-in-up d1">
      <div class="card-header"><h2 class="h2">ผู้ดูแลระบบ</h2><a class="btn btn-sm" href="#/admin/users">${icon('user-cog')}จัดการผู้ใช้</a></div>
      <div id="admins" class="stack" style="gap:.5rem"></div>
    </section>
  </div>
  <section class="glass card fade-in-up d2">
    <div class="card-header"><div><h2 class="h2">สำรองข้อมูล</h2>
      <p class="hint">ไฟล์มีข้อมูลบริษัท ผู้ใช้ ห้อง อุปกรณ์ คำเชิญ การจอง และประวัติการใช้งาน (ไม่มีรหัสผ่าน) — เก็บไว้ในที่ปลอดภัย</p></div>
      <button class="btn btn-primary" id="backup">${icon('download')}ดาวน์โหลดข้อมูลทั้งหมด</button></div>
    <ul class="hint" style="margin:0;padding-left:1.2rem;list-style:disc;line-height:1.9">
      <li>ระบบส่งไฟล์สำรองทางอีเมลให้เจ้าของบริษัททุกสัปดาห์โดยอัตโนมัติ (ช่วงตี 1–ตี 5) เมื่อเปิดระบบอีเมลแล้ว</li>
      <li>ฐานข้อมูล Cloudflare D1 เก็บจุดกู้คืนย้อนหลังประมาณ 7 วัน (Time Travel) สำหรับกู้ข้อมูลทั้งระบบกรณีฉุกเฉิน</li>
    </ul>
  </section>`;
  renderIcons(el);

  const unsub = watchUsers(ctx.companyId, (rows) => {
    const admins = rows.filter((u) => (u.role === 'admin' || u.role === 'company') && u.active);
    el.querySelector('#admins').innerHTML = admins.map((u) => `<div class="row" style="justify-content:space-between"><span>${esc(u.displayName)} <span class="hint">${esc(u.email)}</span></span><span class="chip">${esc(ROLE_TEXT[u.role])}</span></div>`).join('')
      + '<p class="hint" style="margin:0">แต่งตั้งผู้ดูแลระบบได้โดยเปลี่ยนบทบาทในหน้า "ผู้ใช้งาน" หรือสร้างคำเชิญแบบผู้ดูแลระบบ</p>';
  });

  el.querySelector('#company').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = el.querySelector('#c-name').value.trim();
    await withBusy(e.submitter, async () => {
      try {
        await call('updateCompany', { name });
        ctx.company.name = name;
        document.querySelector('#brand small').textContent = name;
        toast('บันทึกข้อมูลบริษัทแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });

  el.querySelector('#backup').addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        const data = await call('exportCompanyData');
        const d = new Date();
        const name = `สำรองข้อมูล-${ctx.company.name}-${d.getFullYear() + 543}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`.replace(/[\\/:*?"<>|]/g, '');
        const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
        const a = Object.assign(document.createElement('a'), { href: url, download: name });
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 5000);
        toast(`ดาวน์โหลดแล้ว (การจอง ${data.bookings.length.toLocaleString('th-TH')} รายการ)`, 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });


  return () => unsub();
}
