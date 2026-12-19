// Module 7: บริษัทและแพ็กเกจ (เจ้าของบริษัท)
import { call } from '../firebase.js';
import { companyCol, query, where, getCountFromServer, getAggregateFromServer, count, Timestamp, watchUsers } from '../data.js';
import { esc, toast, withBusy, confirmDialog, ROLE_TEXT } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDateTime, addDays } from '../thai-date.js';

export async function render(el, ctx) {
  const [{ plans }, rooms, users, last30] = await Promise.all([
    call('getPlans'),
    getCountFromServer(query(companyCol(ctx.companyId, 'rooms'), where('active', '==', true))),
    getCountFromServer(query(companyCol(ctx.companyId, 'users'), where('active', '==', true))),
    getAggregateFromServer(query(companyCol(ctx.companyId, 'bookings'), where('start', '>=', Timestamp.fromDate(addDays(new Date(), -30)))), { n: count() }),
  ]);
  const usage = { rooms: rooms.data().count, users: users.data().count, bookings: last30.data().n };
  const current = ctx.company.plan || 'free';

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
    <div class="card-header"><div><h2 class="h2">แพ็กเกจ</h2><p class="hint">ยังไม่มีการเรียกเก็บเงินในระบบ — เปลี่ยนแพ็กเกจได้ทันที ระบบบังคับใช้จำนวนห้องและผู้ใช้ตามแพ็กเกจ</p></div></div>
    <div class="grid-auto">
      ${Object.entries(plans).map(([id, p]) => `
        <div class="glass card stack" style="gap:.6rem;${id === current ? 'outline:2px solid var(--primary)' : ''}">
          <div class="row"><h3 class="h3">${esc(p.label)}</h3><span class="spacer"></span>${id === current ? '<span class="badge approved">ใช้งานอยู่</span>' : ''}</div>
          <div>${icon('door-open', 'style="width:16px;display:inline;vertical-align:-3px"')} ห้องสูงสุด <strong>${p.maxRooms.toLocaleString('th-TH')}</strong> ห้อง</div>
          <div>${icon('users', 'style="width:16px;display:inline;vertical-align:-3px"')} ผู้ใช้สูงสุด <strong>${p.maxUsers.toLocaleString('th-TH')}</strong> คน</div>
          ${id === current
            ? `<div class="hint">ใช้ไป: ${usage.rooms}/${p.maxRooms} ห้อง · ${usage.users}/${p.maxUsers} คน</div>`
            : `<button class="btn" data-plan="${esc(id)}">เปลี่ยนเป็น ${esc(p.label)}</button>`}
        </div>`).join('')}
    </div>
  </section>`;
  renderIcons(el);

  const unsub = watchUsers(ctx.companyId, (rows) => {
    const admins = rows.filter((u) => u.role !== 'user' && u.active);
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

  el.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-plan]');
    if (!btn) return;
    const p = plans[btn.dataset.plan];
    if (!(await confirmDialog({ title: 'เปลี่ยนแพ็กเกจ', message: `เปลี่ยนเป็นแพ็กเกจ ${p.label}?\nห้องสูงสุด ${p.maxRooms} ห้อง · ผู้ใช้สูงสุด ${p.maxUsers} คน`, confirmText: 'เปลี่ยนแพ็กเกจ' }))) return;
    await withBusy(btn, async () => {
      try {
        await call('updateCompany', { plan: btn.dataset.plan });
        ctx.company.plan = btn.dataset.plan;
        toast(`เปลี่ยนเป็นแพ็กเกจ ${p.label} แล้ว`, 'success');
        el.innerHTML = '';
        unsub();
        await render(el, ctx);
      } catch (err) { toast(err.thai, 'error'); }
    });
  });

  return () => unsub();
}
