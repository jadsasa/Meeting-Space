import { call } from '../firebase.js';
import { watchUsers, watch, companyCol, query, orderBy, limit } from '../data.js';
import { esc, toast, openModal, withBusy, confirmDialog, copyText, ROLE_TEXT, initials, emptyState } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDateTime } from '../thai-date.js';

export function render(el, ctx) {
  let users = [];
  let invites = [];
  let search = '';

  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div><h2 class="h2">ผู้ใช้งาน</h2><p class="hint" id="user-count"></p></div>
      <div class="row">
        <input type="search" class="input" id="search" placeholder="ค้นหาชื่อหรืออีเมล" style="width:220px" aria-label="ค้นหาผู้ใช้">
        <button class="btn btn-primary" id="invite">${icon('user-plus')}เชิญผู้ใช้</button>
      </div>
    </div>
    <div id="users"></div>
  </section>
  <section class="glass card fade-in-up d1">
    <div class="card-header"><h2 class="h2">คำเชิญ</h2></div>
    <div id="invites"></div>
  </section>`;

  const drawUsers = () => {
    const q = search.toLowerCase();
    const rows = users.filter((u) => !q || `${u.displayName} ${u.email}`.toLowerCase().includes(q));
    el.querySelector('#user-count').textContent = `ใช้งาน ${users.filter((u) => u.active).length} คน · ทั้งหมด ${users.length} คน`;
    el.querySelector('#users').innerHTML = rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>ชื่อ</th><th>บทบาท</th><th>สถานะ</th><th>เข้าร่วมเมื่อ</th><th></th></tr></thead>
      <tbody>${rows.map((u) => {
        const self = u.id === ctx.user.uid;
        const canManage = !self && u.role !== 'company' && (ctx.isOwner || u.role === 'user');
        return `<tr style="${u.active ? '' : 'opacity:.55'}">
          <td><div class="row" style="gap:.6rem;flex-wrap:nowrap"><span class="avatar" style="width:32px;height:32px;font-size:.8rem">${esc(initials(u.displayName).toUpperCase())}</span>
            <div><strong>${esc(u.displayName)}</strong>${self ? ' <span class="hint">(คุณ)</span>' : ''}<div class="hint">${esc(u.email)}</div></div></div></td>
          <td>${canManage && ctx.isOwner ? `<select class="input" style="min-height:34px;width:auto" data-role="${u.id}" aria-label="บทบาทของ ${esc(u.displayName)}">
              <option value="user" ${u.role === 'user' ? 'selected' : ''}>${ROLE_TEXT.user}</option>
              <option value="admin" ${u.role === 'admin' ? 'selected' : ''}>${ROLE_TEXT.admin}</option></select>` : esc(ROLE_TEXT[u.role])}</td>
          <td>${u.active ? '<span class="badge free">ใช้งาน</span>' : '<span class="badge cancelled">ระงับ</span>'}</td>
          <td class="hint">${u.createdAt ? esc(fmtDateTime(u.createdAt)) : '-'}</td>
          <td class="text-right">${canManage ? `<button class="btn btn-sm ${u.active ? 'btn-ghost' : ''}" data-active="${u.id}">${u.active ? `${icon('ban')}ระงับ` : `${icon('rotate-ccw')}เปิดใช้`}</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>` : emptyState('ไม่พบผู้ใช้');
    renderIcons(el.querySelector('#users'));
  };

  const drawInvites = () => {
    const now = Date.now();
    const rows = invites.filter((i) => !i.revoked && i.uses < i.maxUses && i.expiresAt?.toMillis() > now);
    el.querySelector('#invites').innerHTML = rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>โค้ด</th><th>สำหรับ</th><th>บทบาท</th><th>ใช้แล้ว</th><th>หมดอายุ</th><th></th></tr></thead>
      <tbody>${rows.map((i) => `<tr>
        <td><code style="font-size:1rem;letter-spacing:.1em">${esc(i.code)}</code></td>
        <td>${esc(i.email || 'ใครก็ได้ที่มีโค้ด')}</td>
        <td>${esc(ROLE_TEXT[i.role])}</td>
        <td>${esc(i.uses)}/${esc(i.maxUses)}</td>
        <td class="hint">${esc(fmtDateTime(i.expiresAt))}</td>
        <td class="text-right whitespace-nowrap">
          <button class="btn btn-sm btn-ghost btn-icon" data-copy="${esc(i.code)}" aria-label="คัดลอกลิงก์เชิญ" title="คัดลอกลิงก์">${icon('link')}</button>
          <button class="btn btn-sm btn-ghost btn-icon" data-revoke="${esc(i.code)}" aria-label="ยกเลิกคำเชิญ" title="ยกเลิก">${icon('trash-2')}</button>
        </td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">ไม่มีคำเชิญที่ยังใช้ได้</p>';
    renderIcons(el.querySelector('#invites'));
  };

  const unsubs = [
    watchUsers(ctx.companyId, (rows) => { users = rows; drawUsers(); }, () => toast('โหลดผู้ใช้ไม่สำเร็จ', 'error')),
    watch(query(companyCol(ctx.companyId, 'invites'), orderBy('createdAt', 'desc'), limit(100)), (rows) => { invites = rows; drawInvites(); }),
  ];

  el.querySelector('#search').addEventListener('input', (e) => { search = e.target.value.trim(); drawUsers(); });

  el.querySelector('#users').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-role]');
    if (!sel) return;
    const u = users.find((x) => x.id === sel.dataset.role);
    const ok = await confirmDialog({ message: `เปลี่ยนบทบาทของ ${u.displayName} เป็น "${ROLE_TEXT[sel.value]}"?`, confirmText: 'เปลี่ยนบทบาท' });
    if (!ok) { sel.value = u.role; return; }
    try {
      await call('updateMember', { uid: u.id, role: sel.value });
      toast('เปลี่ยนบทบาทแล้ว ผู้ใช้จะได้สิทธิ์ใหม่ทันทีที่เปิดหน้าเว็บ', 'success');
    } catch (err) { sel.value = u.role; toast(err.thai, 'error'); }
  });

  el.querySelector('#users').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-active]');
    if (!btn) return;
    const u = users.find((x) => x.id === btn.dataset.active);
    const activate = !u.active;
    if (!activate && !(await confirmDialog({ title: 'ระงับผู้ใช้', message: `ระงับบัญชี ${u.displayName}?\nผู้ใช้จะเข้าสู่ระบบไม่ได้จนกว่าจะเปิดใช้อีกครั้ง`, confirmText: 'ระงับ', danger: true }))) return;
    await withBusy(btn, async () => {
      try {
        await call('updateMember', { uid: u.id, active: activate });
        toast(activate ? 'เปิดใช้บัญชีแล้ว' : 'ระงับบัญชีแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });

  el.querySelector('#invites').addEventListener('click', async (e) => {
    const cp = e.target.closest('[data-copy]');
    const rv = e.target.closest('[data-revoke]');
    if (cp) copyText(`${location.origin}/join?code=${cp.dataset.copy}`);
    if (rv && await confirmDialog({ message: `ยกเลิกคำเชิญ ${rv.dataset.revoke}?`, confirmText: 'ยกเลิกคำเชิญ', danger: true })) {
      try { await call('revokeInvite', { code: rv.dataset.revoke }); toast('ยกเลิกคำเชิญแล้ว', 'success'); } catch (err) { toast(err.thai, 'error'); }
    }
  });

  el.querySelector('#invite').addEventListener('click', () => {
    const { el: m } = openModal({
      title: 'เชิญผู้ใช้เข้าบริษัท',
      body: `<form id="inv-form" class="stack">
        <div class="field"><label for="i-email">อีเมลผู้ถูกเชิญ (ไม่บังคับ)</label><input id="i-email" name="email" type="email" class="input" placeholder="เว้นว่าง = ใครมีโค้ดก็ใช้ได้">
          <span class="hint">ถ้าระบุอีเมล คำเชิญจะใช้ได้เฉพาะอีเมลนี้และใช้ได้ครั้งเดียว</span></div>
        <div class="grid sm:grid-cols-3 gap-4">
          <div class="field"><label for="i-role">บทบาท</label><select id="i-role" name="role" class="input">
            <option value="user">${ROLE_TEXT.user}</option>${ctx.isOwner ? `<option value="admin">${ROLE_TEXT.admin}</option>` : ''}</select></div>
          <div class="field"><label for="i-uses">ใช้ได้ (ครั้ง)</label><input id="i-uses" name="maxUses" type="number" class="input" min="1" max="500" value="1"></div>
          <div class="field"><label for="i-days">อายุ (วัน)</label><input id="i-days" name="expiresInDays" type="number" class="input" min="1" max="30" value="7"></div>
        </div>
        <div id="inv-result" hidden class="glass card stack" style="gap:.6rem"></div>
      </form>`,
      footer: `<button class="btn" data-close>ปิด</button><button class="btn btn-primary" type="submit" form="inv-form">สร้างคำเชิญ</button>`,
    });
    m.querySelector('#inv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          const res = await call('createInvite', { email: fd.get('email'), role: fd.get('role'), maxUses: Number(fd.get('maxUses')), expiresInDays: Number(fd.get('expiresInDays')) });
          const link = `${location.origin}/join?code=${res.code}`;
          const box = m.querySelector('#inv-result');
          box.hidden = false;
          box.innerHTML = `<div class="label">โค้ดเชิญ</div><div style="font-size:1.6rem;font-weight:600;letter-spacing:.15em">${esc(res.code)}</div>
            <div class="label">ลิงก์เชิญ</div><div class="row" style="flex-wrap:nowrap"><input class="input" readonly value="${esc(link)}"><button type="button" class="btn" data-copy-link>${icon('copy')}คัดลอก</button></div>
            <span class="hint">ส่งลิงก์นี้ให้ผู้ถูกเชิญทางอีเมล/LINE ได้เลย</span>`;
          renderIcons(box);
          box.querySelector('[data-copy-link]').addEventListener('click', () => copyText(link));
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
  });

  return () => unsubs.forEach((u) => u());
}
