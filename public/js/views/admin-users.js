import { call, appConfig } from '../api.js';
import { watchUsers, poll } from '../data.js';
import { esc, toast, openModal, withBusy, confirmDialog, copyText, ROLE_TEXT, initials, emptyState, loadScript } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDateTime } from '../thai-date.js';

export function render(el, ctx) {
  let users = [];
  let invites = [];
  let search = '';

  el.innerHTML = `
  <section class="glass card fade-in-up" id="req-card" hidden>
    <div class="card-header"><div><h2 class="h2">คำขอเข้าร่วม</h2><p class="hint">คนที่สมัครผ่านลิงก์เข้าร่วมด้วยอีเมลที่ไม่ใช่โดเมนบริษัท</p></div></div>
    <div id="requests"></div>
  </section>
  <section class="glass card fade-in-up">
    <div class="card-header"><div><h2 class="h2">ลิงก์เข้าร่วมบริษัท</h2><p class="hint">ส่งครั้งเดียว ใช้ได้ตลอด ไม่มีวันหมดอายุ</p></div></div>
    <div id="join-box" class="stack"><p class="hint">กำลังโหลด…</p></div>
  </section>
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div><h2 class="h2">ผู้ใช้งาน</h2><p class="hint" id="user-count"></p>
        <p class="hint" style="margin:0">ผู้อนุมัติ = อนุมัติการจองได้อย่างเดียว (แก้ห้อง/อุปกรณ์/ผู้ใช้ไม่ได้)</p></div>
      <div class="row">
        <input type="search" class="input" id="search" placeholder="ค้นหาชื่อหรืออีเมล" style="width:220px" aria-label="ค้นหาผู้ใช้">
        <button class="btn" id="import">${icon('file-spreadsheet')}นำเข้าจาก Excel</button>
        <button class="btn btn-primary" id="invite">${icon('user-plus')}เชิญผู้ใช้</button>
      </div>
    </div>
    <div id="users"></div>
  </section>
  <section class="glass card fade-in-up d1" id="invite-card">
    <div class="card-header"><div><h2 class="h2">คำเชิญ</h2><p class="hint" id="invite-sub"></p></div></div>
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
        const canManage = !self && u.role !== 'company' && (ctx.isOwner || u.role === 'user' || u.role === 'approver');
        return `<tr style="${u.active ? '' : 'opacity:.55'}">
          <td><div class="row" style="gap:.6rem;flex-wrap:nowrap"><span class="avatar" style="width:32px;height:32px;font-size:.8rem">${esc(initials(u.displayName).toUpperCase())}</span>
            <div><strong>${esc(u.displayName)}</strong>${self ? ' <span class="hint">(คุณ)</span>' : ''}<div class="hint">${esc(u.email)}</div></div></div></td>
          <td>${canManage ? `<select class="input" style="min-height:34px;width:auto" data-role="${u.id}" aria-label="บทบาทของ ${esc(u.displayName)}">
              <option value="user" ${u.role === 'user' ? 'selected' : ''}>${ROLE_TEXT.user}</option>
              <option value="approver" ${u.role === 'approver' ? 'selected' : ''}>${ROLE_TEXT.approver}</option>
              ${ctx.isOwner ? `<option value="admin" ${u.role === 'admin' ? 'selected' : ''}>${ROLE_TEXT.admin}</option>` : ''}</select>` : esc(ROLE_TEXT[u.role])}</td>
          <td>${u.active ? '<span class="badge free">ใช้งาน</span>' : '<span class="badge cancelled">ระงับ</span>'}</td>
          <td class="hint">${u.createdAt ? esc(fmtDateTime(u.createdAt)) : '-'}</td>
          <td class="text-right whitespace-nowrap">${canManage ? `<button class="btn btn-sm ${u.active ? 'btn-ghost' : ''}" data-active="${u.id}">${u.active ? `${icon('ban')}ระงับ` : `${icon('rotate-ccw')}เปิดใช้`}</button>
            <button class="btn btn-sm btn-ghost" data-remove="${u.id}" style="color:var(--danger)">${icon('user-x')}นำออก</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div>` : emptyState('ไม่พบผู้ใช้');
    renderIcons(el.querySelector('#users'));
  };

  const drawInvites = () => {
    const rows = invites.filter((i) => !i.revoked);
    const open = rows.filter((i) => i.uses < i.maxUses).length;
    el.querySelector('#invite-sub').textContent = rows.length ? `ยังไม่ได้ใช้ ${open} · ใช้แล้ว ${rows.length - open} รายการ — กด "ลบ" เมื่อไม่ต้องการให้ใช้แล้ว (คนที่เข้าร่วมไปแล้วไม่กระทบ)` : '';
    el.querySelector('#invites').innerHTML = rows.length ? `<ul class="inv-list">${rows.map((i) => {
      const used = i.uses >= i.maxUses;
      const status = used
        ? `<span class="badge free">ใช้แล้ว</span>`
        : `<span class="badge pending">ยังไม่ได้ใช้${i.maxUses > 1 ? ` ${i.uses}/${i.maxUses}` : ''}</span>`;
      const who = i.usedBy ? `<span class="hint">เข้าร่วมโดย ${esc(i.usedBy)}${i.usedAt ? ` · ${esc(fmtDateTime(i.usedAt))}` : ''}</span>` : '';
      return `<li class="inv-item${used ? ' used' : ''}">
        <div class="inv-main"><div class="row" style="gap:.5rem;flex-wrap:nowrap;min-width:0"><strong>${esc(i.email || 'ใครก็ได้ที่มีโค้ด')}</strong>${status}</div>
          <span class="hint">${esc(ROLE_TEXT[i.role])} · โค้ด <code>${esc(i.code)}</code>${i.createdAt ? ` · สร้าง ${esc(fmtDateTime(i.createdAt))}` : ''}</span>${who}</div>
        <div class="inv-actions">
          ${used ? '' : `<button class="btn btn-sm" data-copy="${esc(i.code)}">${icon('link')}คัดลอกลิงก์</button>`}
          <button class="btn btn-sm btn-ghost" data-revoke="${esc(i.code)}" data-email="${esc(i.email || i.code)}" data-used="${used ? 1 : 0}">${icon('trash-2')}ลบ</button>
        </div></li>`;
    }).join('')}</ul>` : '<p class="hint" style="margin:0">ยังไม่มีคำเชิญ กด "เชิญผู้ใช้" เพื่อเชิญรายคนด้วยอีเมล</p>';
    renderIcons(el.querySelector('#invites'));
  };

  // ---------- ลิงก์เข้าร่วมถาวร ----------
  let join = null;
  const joinBox = el.querySelector('#join-box');
  const drawJoin = () => {
    joinBox.innerHTML = `
      <div class="join-grid">
        <div id="join-qr" class="join-qr" aria-label="QR Code ลิงก์เข้าร่วม"></div>
        <div class="stack" style="gap:.5rem;min-width:0">
          <div class="label">ลิงก์เข้าร่วม</div>
          <div class="row join-row"><input class="input" readonly value="${esc(join.link)}" aria-label="ลิงก์เข้าร่วม">
            <button type="button" class="btn" data-join-copy>${icon('copy')}คัดลอก</button></div>
          <div class="row"><button type="button" class="btn btn-sm" data-join-print>${icon('printer')}พิมพ์ QR</button>
            <button type="button" class="btn btn-sm btn-ghost" data-join-regen>${icon('refresh-cw')}สร้างลิงก์ใหม่</button></div>
          <span class="hint">ถ้าลิงก์หลุดไปถึงคนนอก กด "สร้างลิงก์ใหม่" ลิงก์เดิมจะใช้ไม่ได้ทันที (คนที่เข้าร่วมแล้วไม่กระทบ)</span>
        </div>
      </div>
      <form id="join-dom" class="field" style="margin:0">
        <label for="join-domains">โดเมนอีเมลบริษัท (เข้าร่วมได้ทันทีหลังยืนยันอีเมล)</label>
        <div class="row join-row"><input id="join-domains" class="input" placeholder="เช่น jjandm.com" value="${esc(join.domains.join(', '))}">
          <button class="btn" type="submit">${icon('save')}บันทึก</button></div>
        <span class="hint">${join.domains.length ? `อีเมล ${join.domains.map((d) => `@${esc(d)}`).join(', ')} เข้าได้เอง · อีเมลอื่นต้องรออนุมัติ` : 'ยังไม่ได้ตั้ง: ทุกคนที่สมัครผ่านลิงก์ต้องรอผู้ดูแลระบบอนุมัติ'}${join.emailEnabled ? '' : ' · ⚠ ระบบอีเมลยังไม่พร้อม การยืนยันด้วยอีเมลจะใช้ไม่ได้'}</span>
      </form>`;
    renderIcons(joinBox);
    import('../vendor/qrcode.mjs').then(({ default: qrcode }) => {
      const q = qrcode(0, 'M'); q.addData(join.link); q.make();
      const box = joinBox.querySelector('#join-qr');
      if (box) box.innerHTML = q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    });
  };
  const saveJoin = async (data, msg) => {
    try { join = await call('updateJoinSettings', data); drawJoin(); if (msg) toast(msg, 'success'); } catch (err) { toast(err.thai, 'error'); drawJoin(); }
  };
  call('getJoinSettings').then((r) => { join = r; drawJoin(); }).catch((err) => { joinBox.innerHTML = `<p class="hint">${esc(err.thai)}</p>`; });
  joinBox.addEventListener('submit', (e) => { e.preventDefault(); saveJoin({ domains: joinBox.querySelector('#join-domains').value }, 'บันทึกโดเมนแล้ว'); });
  joinBox.addEventListener('click', async (e) => {
    if (e.target.closest('[data-join-copy]')) copyText(join.link);
    if (e.target.closest('[data-join-regen]') && await confirmDialog({ title: 'สร้างลิงก์ใหม่?', message: 'ลิงก์และ QR เดิมจะใช้ไม่ได้ทันที ต้องส่งลิงก์ใหม่ให้พนักงานที่ยังไม่ได้เข้าร่วม', confirmText: 'สร้างลิงก์ใหม่', danger: true })) {
      saveJoin({ regenerate: true }, 'สร้างลิงก์ใหม่แล้ว');
    }
    if (e.target.closest('[data-join-print]')) {
      const svg = joinBox.querySelector('#join-qr').innerHTML;
      const w = window.open('', '_blank');
      if (!w) { toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ กรุณาอนุญาต popup แล้วลองอีกครั้ง', 'warning'); return; }
      w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>QR เข้าร่วม ${esc(ctx.company.name)}</title>
        <style>body{font-family:Prompt,'Segoe UI',Tahoma,sans-serif;text-align:center;padding:40px}svg{width:320px;height:320px}h1{margin:.2em 0}p{color:#475569}</style></head>
        <body><h1>ระบบจองห้องประชุม</h1><p style="font-size:1.2rem">${esc(ctx.company.name)}</p>${svg}<p>สแกนเพื่อสมัครและเข้าร่วมบริษัท</p><p style="font-size:.85rem;word-break:break-all">${esc(join.link)}</p>
        <script>window.onload=()=>window.print()<\/script></body></html>`);
      w.document.close();
    }
  });

  // ---------- คำขอเข้าร่วม ----------
  let requests = [];
  const drawRequests = () => {
    el.querySelector('#req-card').hidden = !requests.length;
    el.querySelector('#requests').innerHTML = requests.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>ชื่อ</th><th>สถานะ</th><th>ส่งคำขอเมื่อ</th><th></th></tr></thead>
      <tbody>${requests.map((r) => `<tr>
        <td><strong>${esc(r.displayName)}</strong><div class="hint">${esc(r.email)}</div></td>
        <td>${r.status === 'pending' ? '<span class="badge pending">รออนุมัติ</span>' : '<span class="badge">รอยืนยันอีเมล</span>'}</td>
        <td class="hint">${esc(fmtDateTime(r.createdAt))}</td>
        <td class="text-right whitespace-nowrap">
          <button class="btn btn-sm btn-primary" data-approve="${esc(r.id)}">${icon('check')}อนุมัติ</button>
          <button class="btn btn-sm btn-ghost" data-reject="${esc(r.id)}">${icon('x')}ปฏิเสธ</button></td></tr>`).join('')}</tbody></table></div>` : '';
    renderIcons(el.querySelector('#requests'));
  };
  el.querySelector('#requests').addEventListener('click', async (e) => {
    const ap = e.target.closest('[data-approve]');
    const rj = e.target.closest('[data-reject]');
    const btn = ap || rj;
    if (!btn) return;
    const r = requests.find((x) => x.id === (ap?.dataset.approve || rj?.dataset.reject));
    if (rj && !(await confirmDialog({ title: 'ปฏิเสธคำขอ', message: `ปฏิเสธคำขอของ ${r.displayName} (${r.email})?`, confirmText: 'ปฏิเสธ', danger: true }))) return;
    await withBusy(btn, async () => {
      try {
        await call('decideJoinRequest', { id: r.id, approve: !!ap });
        requests = requests.filter((x) => x.id !== r.id);
        drawRequests();
        toast(ap ? `อนุมัติ ${r.displayName} แล้ว` : 'ปฏิเสธคำขอแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });

  const unsubs = [
    poll(() => call('listJoinRequests'), (rows) => { requests = rows; drawRequests(); }, { interval: 30_000 }),
    watchUsers(ctx.companyId, (rows) => { users = rows; drawUsers(); }, () => toast('โหลดผู้ใช้ไม่สำเร็จ', 'error')),
    poll(async () => (await call('listInvites')).invites, (rows) => { invites = rows; drawInvites(); }, { interval: 60_000 }),
  ];

  el.querySelector('#search').addEventListener('input', (e) => { search = e.target.value.trim(); drawUsers(); });

  el.querySelector('#users').addEventListener('change', async (e) => {
    const sel = e.target.closest('[data-role]');
    if (!sel) return;
    const u = users.find((x) => x.id === sel.dataset.role);
    const ROLE_HELP = {
      approver: 'อนุมัติ/ปฏิเสธการจองได้ และได้รับอีเมลเมื่อมีการจองรออนุมัติ แต่แก้ห้อง อุปกรณ์ ผู้ใช้ และกฎการจองไม่ได้',
      admin: 'จัดการได้ทุกอย่าง: ห้อง อุปกรณ์ ผู้ใช้ กฎการจอง และอนุมัติการจอง',
      user: 'จองห้องได้อย่างเดียว',
    };
    const ok = await confirmDialog({ message: `เปลี่ยนบทบาทของ ${u.displayName} เป็น "${ROLE_TEXT[sel.value]}"?\n${ROLE_HELP[sel.value]}`, confirmText: 'เปลี่ยนบทบาท' });
    if (!ok) { sel.value = u.role; return; }
    try {
      await call('updateMember', { uid: u.id, role: sel.value });
      toast('เปลี่ยนบทบาทแล้ว ผู้ใช้จะได้สิทธิ์ใหม่ทันทีที่เปิดหน้าเว็บ', 'success');
    } catch (err) { sel.value = u.role; toast(err.thai, 'error'); }
  });

  el.querySelector('#users').addEventListener('click', async (e) => {
    const rm = e.target.closest('[data-remove]');
    if (rm) {
      const u = users.find((x) => x.id === rm.dataset.remove);
      const ok = await confirmDialog({
        title: 'นำออกจากบริษัท',
        message: `นำ ${u.displayName} (${u.email}) ออกจากบริษัท?\n\n• ออกจากระบบทันที และเข้าใช้บริษัทนี้ไม่ได้อีก\n• การจองที่ยังไม่ถึงเวลาจะถูกยกเลิก (ผู้เข้าร่วมได้รับอีเมลแจ้ง)\n• ประวัติการจองเก่า รายงาน และประวัติการใช้งาน ยังเก็บไว้ครบ\n\nถ้าต้องการให้กลับมาอีก ต้องเชิญใหม่`,
        confirmText: 'นำออกจากบริษัท', danger: true,
      });
      if (!ok) return;
      await withBusy(rm, async () => {
        try {
          const r = await call('removeMember', { uid: u.id });
          users = users.filter((x) => x.id !== u.id);
          drawUsers();
          document.dispatchEvent(new Event('data-changed'));
          toast(`นำ ${r.name} ออกจากบริษัทแล้ว${r.cancelledBookings ? ` · ยกเลิกการจองล่วงหน้า ${r.cancelledBookings} รายการ` : ''}`, 'success');
        } catch (err) { toast(err.thai, 'error'); }
      });
      return;
    }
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
    if (rv && await confirmDialog({ title: 'ลบคำเชิญ', message: rv.dataset.used === '1'
      ? `ลบคำเชิญของ ${rv.dataset.email} ออกจากรายการ?\nผู้ใช้ที่เข้าร่วมด้วยคำเชิญนี้แล้วยังใช้งานได้ตามปกติ`
      : `ลบคำเชิญของ ${rv.dataset.email}?\nลิงก์และโค้ดนี้จะใช้ไม่ได้ทันที`, confirmText: 'ลบคำเชิญ', danger: true })) {
      try {
        await call('revokeInvite', { code: rv.dataset.revoke });
        invites = invites.filter((i) => i.code !== rv.dataset.revoke);
        drawInvites();
        toast('ลบคำเชิญแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    }
  });

  el.querySelector('#invite').addEventListener('click', () => {
    const { el: m } = openModal({
      title: 'เชิญผู้ใช้เข้าบริษัท',
      body: `<form id="inv-form" class="stack">
        <div class="field"><label for="i-email">อีเมลผู้ถูกเชิญ</label><input id="i-email" name="email" type="email" class="input" required placeholder="name@company.com">
          <span class="hint">คำเชิญใช้ได้เฉพาะอีเมลนี้ ไม่มีวันหมดอายุ และเข้าร่วมได้ทันทีโดยไม่ต้องรออนุมัติ</span></div>
        <div class="field"><label for="i-role">บทบาท</label><select id="i-role" name="role" class="input">
          <option value="user">${ROLE_TEXT.user}</option><option value="approver">${ROLE_TEXT.approver} (อนุมัติการจองได้อย่างเดียว)</option>${ctx.isOwner ? `<option value="admin">${ROLE_TEXT.admin}</option>` : ''}</select></div>
        <p class="hint" style="margin:0">เชิญพนักงานทั่วไปทั้งบริษัท? ส่ง "ลิงก์เข้าร่วมบริษัท" ด้านบนครั้งเดียวสะดวกกว่า</p>
        <div id="inv-result" hidden class="glass card stack" style="gap:.6rem"></div>
      </form>`,
      footer: `<button class="btn" data-close>ปิด</button><button class="btn btn-primary" type="submit" form="inv-form">สร้างคำเชิญ</button>`,
    });
    m.querySelector('#inv-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          const mail = String(fd.get('email') || '').trim();
          if (!mail) { toast('กรุณากรอกอีเมลผู้ถูกเชิญ', 'warning'); return; }
          const res = await call('createInvite', { email: mail, role: fd.get('role') });
          const link = `${location.origin}/join?code=${res.code}`;
          const box = m.querySelector('#inv-result');
          box.hidden = false;
          box.innerHTML = `${res.emailed ? `<div class="badge approved">ส่งอีเมลเชิญไปที่ ${esc(fd.get('email'))} แล้ว</div>` : ''}<div class="label">โค้ดเชิญ</div><div style="font-size:1.6rem;font-weight:600;letter-spacing:.15em">${esc(res.code)}</div>
            <div class="label">ลิงก์เชิญ</div><div class="row" style="flex-wrap:nowrap"><input class="input" readonly value="${esc(link)}"><button type="button" class="btn" data-copy-link>${icon('copy')}คัดลอก</button></div>
            <span class="hint">ส่งลิงก์นี้ให้ผู้ถูกเชิญทางอีเมล/LINE ได้เลย</span>`;
          renderIcons(box);
          box.querySelector('[data-copy-link]').addEventListener('click', () => copyText(link));
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
  });

  el.querySelector('#import').addEventListener('click', () => openImport(ctx));

  return () => unsubs.forEach((u) => u());
}

// ---------- นำเข้ารายชื่อจาก Excel / CSV ----------
const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const STATUS_LABEL = {
  created: ['approved', 'สร้างคำเชิญแล้ว'], exists: ['pending', 'มีคำเชิญอยู่แล้ว'], member: ['completed', 'เป็นสมาชิกแล้ว'],
  duplicate: ['cancelled', 'ซ้ำ'], invalid: ['cancelled', 'อีเมลผิด'], forbidden: ['cancelled', 'ไม่มีสิทธิ์'],
};

/** แปลงแถว (array ของข้อความ) → { email, role } — ข้ามแถวหัวตารางหรือแถวที่ไม่มีอีเมลอัตโนมัติ */
export function rowsToInvites(rows) {
  const out = [];
  for (const cells of rows) {
    const vals = cells.map((c) => String(c ?? '').trim()).filter(Boolean);
    const email = vals.find((v) => EMAIL_RE.test(v));
    if (!email) continue;
    const role = vals.some((v) => /^(admin|ผู้ดูแล(ระบบ)?)$/i.test(v)) ? 'admin'
      : vals.some((v) => /^(approver|ผู้อนุมัติ)$/i.test(v)) ? 'approver' : 'user';
    out.push({ email: email.toLowerCase(), role });
  }
  return out;
}

const parseText = (text) => text.split(/\r?\n/).map((line) => line.split(/[,;\t]/).map((c) => c.replace(/^"|"$/g, '')));

async function parseFile(file) {
  if (/\.xlsx$/i.test(file.name)) {
    await loadScript(EXCELJS);
    const wb = new window.ExcelJS.Workbook();
    await wb.xlsx.load(await file.arrayBuffer());
    const ws = wb.worksheets[0];
    if (!ws) return [];
    const rows = [];
    ws.eachRow((row) => {
      rows.push(row.values.slice(1).map((v) => (v && typeof v === 'object' ? (v.text ?? v.hyperlink?.replace(/^mailto:/, '') ?? v.result ?? '') : v)));
    });
    return rows;
  }
  if (/\.xls$/i.test(file.name)) throw Object.assign(new Error(), { thai: 'ไฟล์ .xls รุ่นเก่ายังไม่รองรับ กรุณาบันทึกเป็น .xlsx หรือ .csv ก่อน' });
  return parseText(await file.text());
}

function downloadText(name, text, type = 'text/csv;charset=utf-8') {
  const url = URL.createObjectURL(new Blob(['\ufeff' + text], { type }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;

async function openImport(ctx) {
  const cfg = await appConfig().catch(() => ({}));
  let parsed = [];
  const { el: m } = openModal({
    title: 'นำเข้ารายชื่อพนักงาน',
    wide: true,
    body: `<form id="imp-form" class="stack">
      <p class="hint" style="margin:0">ใช้ไฟล์ Excel (.xlsx) หรือ CSV ที่มีคอลัมน์อีเมล ถ้าต้องการให้เป็นผู้ดูแลระบบ ใส่คำว่า <code>admin</code> หรือ <code>approver</code> (ผู้อนุมัติ) ในคอลัมน์บทบาท
        — <button type="button" class="btn btn-sm btn-ghost" data-template>${icon('download')}ดาวน์โหลดไฟล์ตัวอย่าง</button></p>
      <div class="field"><label for="imp-file">เลือกไฟล์</label><input id="imp-file" type="file" class="input" accept=".xlsx,.csv,.txt"></div>
      <div class="field"><label for="imp-text">หรือวางรายชื่อ (บรรทัดละคน: อีเมล,บทบาท)</label>
        <textarea id="imp-text" class="input" rows="4" placeholder="somchai@company.co.th&#10;somsri@company.co.th,admin"></textarea></div>
      <div class="grid sm:grid-cols-2 gap-4">
        <div class="field"><span class="label">ส่งอีเมลเชิญ</span>
          <label class="check"><input type="checkbox" id="imp-mail" ${cfg.email ? 'checked' : 'disabled'}> ส่งอีเมลเชิญให้ทุกคนอัตโนมัติ</label>
          ${cfg.email ? '' : '<span class="hint">ระบบอีเมลยังไม่ได้ตั้งค่า — ดาวน์โหลดรายการลิงก์เชิญไปส่งเองได้หลังนำเข้า</span>'}</div>
      </div>
      <div id="imp-preview" class="hint"></div>
      <div id="imp-result"></div>
    </form>`,
    footer: `<button class="btn" data-close>ปิด</button><button class="btn btn-primary" type="submit" form="imp-form" disabled>${icon('send')}สร้างคำเชิญ</button>`,
  });
  renderIcons(m);
  const submit = m.querySelector('[type=submit]');
  const preview = m.querySelector('#imp-preview');
  const textArea = m.querySelector('#imp-text');

  const update = (rows) => {
    parsed = rowsToInvites(rows);
    const admins = parsed.filter((p) => p.role === 'admin').length;
    preview.innerHTML = parsed.length
      ? `พบ <strong>${parsed.length}</strong> รายชื่อ${admins ? ` (ผู้ดูแลระบบ ${admins} คน)` : ''}${parsed.length > 200 ? ' — <span style="color:var(--danger)">นำเข้าได้ครั้งละไม่เกิน 200 คน</span>' : ''}`
      : 'ยังไม่พบอีเมลในข้อมูล';
    submit.disabled = !parsed.length || parsed.length > 200;
  };

  m.querySelector('[data-template]').addEventListener('click', () => {
    downloadText('ตัวอย่างรายชื่อพนักงาน.csv', 'email,role,name\r\nsomchai@example.com,user,สมชาย ใจดี\r\nsomsri@example.com,admin,สมศรี ขยันงาน\r\n');
  });
  m.querySelector('#imp-file').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    try {
      textArea.value = '';
      update(await parseFile(file));
    } catch (err) {
      toast(err.thai || 'อ่านไฟล์ไม่สำเร็จ — ตรวจสอบว่าเป็นไฟล์ .xlsx หรือ .csv', 'error');
    }
  });
  textArea.addEventListener('input', () => update(parseText(textArea.value)));

  m.querySelector('#imp-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    await withBusy(submit, async () => {
      try {
        const res = await call('createInvites', {
          invites: parsed,
          sendEmail: m.querySelector('#imp-mail').checked,
        });
        showResult(m, res);
        submit.disabled = true;
      } catch (err) { toast(err.thai, 'error'); }
    });
  });
}

function showResult(m, res) {
  const box = m.querySelector('#imp-result');
  const ok = res.results.filter((r) => r.link);
  const count = (st) => res.results.filter((r) => r.status === st).length;
  box.innerHTML = `<div class="glass card stack" style="gap:.6rem">
    <div class="row" style="gap:.5rem">
      <span class="badge approved">สร้างใหม่ ${count('created')}</span>
      ${count('exists') ? `<span class="badge pending">มีคำเชิญอยู่แล้ว ${count('exists')}</span>` : ''}
      ${count('member') ? `<span class="badge completed">เป็นสมาชิกแล้ว ${count('member')}</span>` : ''}
      ${res.results.length - ok.length - count('member') ? `<span class="badge cancelled">ข้าม ${res.results.length - ok.length - count('member')}</span>` : ''}
    </div>
    ${res.emailed ? '<div class="hint">ระบบกำลังส่งอีเมลเชิญให้ทุกคนที่มีลิงก์ด้านล่าง</div>' : '<div class="hint">ยังไม่ได้ส่งอีเมล — ดาวน์โหลดรายการลิงก์เชิญไปส่งทางอีเมลหรือ LINE เอง</div>'}
    ${res.planWarning ? `<div class="hint" style="color:var(--warning)">${esc(res.planWarning)}</div>` : ''}
    <div class="row"><button type="button" class="btn btn-sm" data-dl>${icon('download')}ดาวน์โหลดลิงก์เชิญ (CSV)</button>
      <button type="button" class="btn btn-sm" data-copy-all>${icon('copy')}คัดลอกลิงก์ทั้งหมด</button></div>
    <div class="table-wrap" style="max-height:280px;overflow:auto"><table class="table">
      <thead><tr><th>อีเมล</th><th>บทบาท</th><th>ผล</th></tr></thead>
      <tbody>${res.results.map((r) => {
        const [cls, label] = STATUS_LABEL[r.status] || ['cancelled', r.status];
        return `<tr><td>${esc(r.email)}${r.warning ? `<div class="hint" style="color:var(--warning)">${esc(r.warning)}</div>` : ''}</td>
          <td>${esc(ROLE_TEXT[r.role] || '-')}</td><td><span class="badge ${cls}">${esc(label)}</span>${r.message && r.status !== 'created' ? `<div class="hint">${esc(r.message)}</div>` : ''}</td></tr>`;
      }).join('')}</tbody></table></div>
  </div>`;
  renderIcons(box);
  box.querySelector('[data-dl]').addEventListener('click', () => {
    const lines = ['อีเมล,บทบาท,โค้ดเชิญ,ลิงก์เชิญ', ...ok.map((r) => [r.email, ROLE_TEXT[r.role], r.code, r.link].map(csvCell).join(','))];
    downloadText('ลิงก์เชิญพนักงาน.csv', lines.join('\r\n'));
  });
  box.querySelector('[data-copy-all]').addEventListener('click', () => copyText(ok.map((r) => `${r.email}\t${r.link}`).join('\n')));
}
