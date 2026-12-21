import { call } from '../api.js';
import { fmtDateTime } from '../thai-date.js';
import { watchRooms, watchEquipment } from '../data.js';
import { esc, toast, openModal, withBusy, confirmDialog, emptyState, copyText } from '../ui.js';
import { icon, renderIcons, roomArt } from '../icons.js';
import { openSetupWizard } from './setup-wizard.js';

const COLORS = ['#2563eb', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0891b2', '#ca8a04', '#475569'];

export function render(el, ctx) {
  let rooms = [];
  let equipment = [];
  let showInactive = false;

  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div><h2 class="h2">ห้องประชุม</h2><p class="hint" id="room-count"></p></div>
      <div class="row">
        <label class="check"><input type="checkbox" id="show-inactive"> แสดงห้องที่ปิดใช้งาน</label>
        <button class="btn" id="add-tpl">${icon('layout-template')}เพิ่มจากเทมเพลต</button>
        <button class="btn btn-primary" id="add">${icon('plus')}เพิ่มห้อง</button>
      </div>
    </div>
    <div id="list" class="grid-auto"></div>
  </section>`;
  const list = el.querySelector('#list');

  const draw = () => {
    const visible = rooms.filter((r) => showInactive || r.active !== false);
    el.querySelector('#room-count').textContent = `ใช้งาน ${rooms.filter((r) => r.active !== false).length} ห้อง`;
    if (!visible.length) {
      list.innerHTML = `<div style="grid-column:1/-1" class="stack">${emptyState('ยังไม่มีห้องประชุม', 'ใช้ตัวช่วยตั้งค่า เลือกแบบห้องและอุปกรณ์สำเร็จรูป เสร็จในไม่กี่นาที')}
        <div class="row" style="justify-content:center"><button class="btn btn-primary" data-wizard>${icon('wand-2')}เปิดตัวช่วยตั้งค่า</button></div></div>`;
      renderIcons(list);
      return;
    }
    const eqName = (id) => equipment.find((e) => e.id === id)?.name;
    list.innerHTML = visible.map((r, i) => `
      <article class="glass card fade-in-up d${Math.min(i, 4)}" style="padding:0;overflow:hidden;${r.active === false ? 'opacity:.6' : ''}">
        <div style="height:130px;background:linear-gradient(135deg, ${esc(r.color)}, color-mix(in srgb, ${esc(r.color)} 50%, #fff));display:grid;place-items:center">
          ${r.imageUrl ? `<img src="${esc(r.imageUrl)}" alt="" loading="lazy" style="width:100%;height:100%;object-fit:cover">` : `<div style="width:90px">${roomArt()}</div>`}
        </div>
        <div class="stack" style="padding:1rem;gap:.5rem">
          <div class="row"><h3 class="h3">${esc(r.name)}</h3><span class="spacer"></span>
            ${r.active === false ? '<span class="badge cancelled">ปิดใช้งาน</span>' : r.requiresApproval ? '<span class="badge pending">ต้องอนุมัติ</span>' : '<span class="badge free">จองได้ทันที</span>'}</div>
          <div class="hint row" style="gap:.9rem">
            <span class="row" style="gap:.3rem">${icon('users', 'style="width:15px"')} ${esc(r.capacity)} คน</span>
            ${r.location ? `<span class="row" style="gap:.3rem">${icon('map-pin', 'style="width:15px"')} ${esc(r.location)}</span>` : ''}
          </div>
          ${r.equipmentIds?.length ? `<div class="chips">${r.equipmentIds.map(eqName).filter(Boolean).map((n) => `<span class="chip">${esc(n)}</span>`).join('')}</div>` : ''}
          <div class="row" style="margin-top:.3rem">
            <button class="btn btn-sm" data-edit="${r.id}">${icon('pencil')}แก้ไข</button>
            <button class="btn btn-sm" data-qr="${r.id}" title="QR Code สำหรับ Check-in หน้าห้อง">${icon('qr-code')}QR</button>
            <button class="btn btn-sm" data-display="${r.id}" title="หน้าจอสถานะสำหรับแท็บเล็ตหน้าห้อง">${icon('tablet')}หน้าจอ${r.hasDisplay ? ' ●' : ''}</button>
            <button class="btn btn-sm btn-ghost" data-toggle="${r.id}">${r.active === false ? `${icon('rotate-ccw')}เปิดใช้งาน` : `${icon('ban')}ปิดใช้งาน`}</button>
          </div>
        </div>
      </article>`).join('');
    renderIcons(list);
  };

  const unsubs = [
    watchRooms(ctx.companyId, (rows) => { rooms = rows; draw(); }, () => toast('โหลดรายการห้องไม่สำเร็จ', 'error')),
    watchEquipment(ctx.companyId, (rows) => { equipment = rows; draw(); }),
  ];

  el.querySelector('#show-inactive').addEventListener('change', (e) => { showInactive = e.target.checked; draw(); });
  el.querySelector('#add-tpl').addEventListener('click', () => openSetupWizard(ctx, { steps: rooms.length ? ['rooms', 'equipment'] : ['rooms', 'equipment', 'rules'] }));
  list.addEventListener('click', (e) => { if (e.target.closest('[data-wizard]')) openSetupWizard(ctx); });
  el.querySelector('#add').addEventListener('click', () => openRoomForm());
  list.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    const toggle = e.target.closest('[data-toggle]');
    const qr = e.target.closest('[data-qr]');
    const disp = e.target.closest('[data-display]');
    if (disp) openDisplay(rooms.find((r) => r.id === disp.dataset.display));
    if (edit) openRoomForm(rooms.find((r) => r.id === edit.dataset.edit));
    if (qr) openQr(rooms.find((r) => r.id === qr.dataset.qr));
    if (toggle) {
      const room = rooms.find((r) => r.id === toggle.dataset.toggle);
      const activate = room.active === false;
      if (!activate && !(await confirmDialog({ title: 'ปิดใช้งานห้อง', message: `ปิดใช้งาน "${room.name}"?\nจะจองห้องนี้เพิ่มไม่ได้ แต่การจองเดิมยังอยู่`, confirmText: 'ปิดใช้งาน', danger: true }))) return;
      await withBusy(toggle, async () => {
        try {
          const res = await call('setRoomActive', { id: room.id, active: activate });
          toast(activate ? 'เปิดใช้งานห้องแล้ว' : `ปิดใช้งานห้องแล้ว${res.futureBookings ? ` (มีการจองที่ยังไม่ถึงเวลา ${res.futureBookings} รายการ — ตรวจสอบและแจ้งผู้จองหากจำเป็น)` : ''}`, res.futureBookings ? 'warning' : 'success');
        } catch (err) { toast(err.thai, 'error'); }
      });
    }
  });

  function openRoomForm(room = {}) {
    const isNew = !room.id;
    const activeEq = equipment.filter((e) => e.active !== false || room.equipmentIds?.includes(e.id));
    const { el: m, close } = openModal({
      title: isNew ? 'เพิ่มห้องประชุม' : `แก้ไข: ${room.name}`,
      wide: true,
      body: `<form id="room-form" class="stack">
        <div class="grid sm:grid-cols-2 gap-4">
          <div class="field"><label for="r-name">ชื่อห้อง *</label><input id="r-name" name="name" class="input" required maxlength="80" value="${esc(room.name || '')}"></div>
          <div class="field"><label for="r-cap">ความจุ (คน) *</label><input id="r-cap" name="capacity" type="number" class="input" required min="1" max="1000" value="${esc(room.capacity || 8)}"></div>
          <div class="field"><label for="r-loc">สถานที่ / ชั้น</label><input id="r-loc" name="location" class="input" maxlength="120" value="${esc(room.location || '')}"></div>
          <div class="field"><label for="r-sort">ลำดับการแสดง</label><input id="r-sort" name="sortOrder" type="number" class="input" min="0" max="9999" value="${esc(room.sortOrder ?? 0)}"></div>
        </div>
        <div class="field"><label for="r-desc">รายละเอียด</label><textarea id="r-desc" name="description" class="input" maxlength="500">${esc(room.description || '')}</textarea></div>
        <div class="field"><span class="label">อุปกรณ์ประจำห้อง</span>
          <div class="chips">${activeEq.length ? activeEq.map((e) => `<label class="chip"><input type="checkbox" name="equipmentIds" value="${esc(e.id)}" ${room.equipmentIds?.includes(e.id) ? 'checked' : ''}>${esc(e.name)}</label>`).join('') : '<span class="hint">ยังไม่มีอุปกรณ์ — เพิ่มได้ที่เมนู "อุปกรณ์"</span>'}</div></div>
        <div class="field"><span class="label">สีในปฏิทิน</span>
          <div class="chips">${COLORS.map((c) => `<label class="chip" style="padding:.3rem"><input type="radio" name="color" value="${c}" ${(room.color || COLORS[0]) === c ? 'checked' : ''}><span style="width:20px;height:20px;border-radius:50%;background:${c};display:block"></span></label>`).join('')}</div></div>
        <div class="field"><label for="r-img">ลิงก์รูปห้อง (https://… ไม่บังคับ)</label>
          <input id="r-img" name="imageUrl" type="url" class="input" maxlength="1000" placeholder="https://example.com/room.jpg" value="${esc(room.imageUrl || '')}">
          <span class="hint">วางลิงก์รูปที่เปิดดูได้สาธารณะ (เช่นจาก Google Photos แบบแชร์ลิงก์ หรือเว็บบริษัท)</span></div>
        <label class="check"><input type="checkbox" name="requiresApproval" ${room.requiresApproval ? 'checked' : ''}> ต้องให้ผู้ดูแลอนุมัติก่อนใช้ห้อง</label>
      </form>`,
      footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit" form="room-form">${isNew ? 'เพิ่มห้อง' : 'บันทึก'}</button>`,
    });

    m.querySelector('#room-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      const imageUrl = String(fd.get('imageUrl') || '').trim();
      if (imageUrl && !/^https:\/\//.test(imageUrl)) return toast('ลิงก์รูปต้องขึ้นต้นด้วย https://', 'warning');
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          await call('upsertRoom', {
            id: room.id,
            name: fd.get('name'),
            capacity: Number(fd.get('capacity')),
            location: fd.get('location'),
            description: fd.get('description'),
            sortOrder: Number(fd.get('sortOrder') || 0),
            equipmentIds: fd.getAll('equipmentIds'),
            color: fd.get('color'),
            requiresApproval: fd.get('requiresApproval') === 'on',
            imagePath: '',
            imageUrl,
          });
          close();
          toast(isNew ? 'เพิ่มห้องเรียบร้อย' : 'บันทึกแล้ว', 'success');
        } catch (err) {
          toast(err.thai || 'บันทึกไม่สำเร็จ', 'error');
        }
      });
    });
  }

  /** หน้าจอสถานะหน้าห้อง: สร้าง/ยกเลิกลิงก์สำหรับแท็บเล็ต (ลิงก์แสดงครั้งเดียวตอนสร้าง) */
  function openDisplay(room) {
    const { el: m } = openModal({
      title: `หน้าจอหน้าห้อง: ${room.name}`,
      body: `<div class="stack">
        <p style="margin:0">เปิดลิงก์นี้บนแท็บเล็ตที่ติดหน้าห้อง จะแสดงสถานะว่าง/ไม่ว่าง การประชุมวันนี้ และ QR สำหรับ Check-in และจองห้อง
          <strong>ไม่ต้องล็อกอิน</strong> และเห็นได้เฉพาะตารางของห้องนี้</p>
        <ul class="hint" style="margin:0;padding-left:1.2rem;list-style:disc;line-height:1.8">
          <li>ระบบแสดงลิงก์ให้ <strong>ครั้งเดียว</strong> ตอนสร้าง — ถ้าทำหาย ให้สร้างใหม่ (ลิงก์เก่าจะใช้ไม่ได้ทันที)</li>
          <li>หน้าจอแสดงหัวข้อการประชุมและชื่อผู้จอง แต่ไม่แสดงอีเมล รายชื่อผู้เข้าร่วม หมายเหตุ หรือลิงก์ประชุมออนไลน์</li>
          <li>แนะนำ: เปิดเต็มจอ ปิดล็อกหน้าจออัตโนมัติ และเสียบชาร์จไว้</li>
        </ul>
        <p class="hint" style="margin:0">${room.hasDisplay ? `● มีลิงก์หน้าจอใช้งานอยู่ (สร้างเมื่อ ${esc(fmtDateTime(room.displayCreatedAt))})` : 'ยังไม่มีลิงก์หน้าจอ'}</p>
        <div id="disp-out"></div>
      </div>`,
      footer: `<button class="btn" data-close>ปิด</button>
        ${room.hasDisplay ? `<button class="btn btn-danger" data-revoke>${icon('ban')}ยกเลิกลิงก์</button>` : ''}
        <button class="btn btn-primary" data-create>${icon('tablet')}${room.hasDisplay ? 'สร้างลิงก์ใหม่' : 'สร้างลิงก์หน้าจอ'}</button>`,
    });
    renderIcons(m);
    m.querySelector('[data-create]').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (room.hasDisplay && !(await confirmDialog({ title: 'สร้างลิงก์ใหม่?', message: 'แท็บเล็ตที่ใช้ลิงก์เดิมจะเปิดไม่ได้ ต้องเปิดลิงก์ใหม่แทน', confirmText: 'สร้างใหม่' }))) return;
      await withBusy(btn, async () => {
        try {
          const res = await call('createRoomDisplay', { roomId: room.id });
          room.hasDisplay = true;
          const { default: qrcode } = await import('../vendor/qrcode.mjs');
          const q = qrcode(0, 'M');
          q.addData(res.url);
          q.make();
          const out = m.querySelector('#disp-out');
          out.innerHTML = `<div class="glass card stack" style="align-items:center;text-align:center">
            <strong>ลิงก์หน้าจอพร้อมใช้งาน</strong>
            <div style="width:200px;background:#fff;padding:.4rem;border-radius:12px">${q.createSvgTag({ cellSize: 6, margin: 2, scalable: true })}</div>
            <span class="hint">สแกน QR นี้ด้วยกล้องของแท็บเล็ต หรือคัดลอกลิงก์ไปเปิด</span>
            <div class="row" style="flex-wrap:nowrap;width:100%"><input class="input" readonly value="${esc(res.url)}" aria-label="ลิงก์หน้าจอ">
              <button type="button" class="btn" data-copy-disp>${icon('copy')}คัดลอก</button></div>
            <a class="btn btn-sm" href="${esc(res.url)}" target="_blank" rel="noopener">${icon('link')}เปิดดูตัวอย่าง</a>
          </div>`;
          renderIcons(out);
          out.querySelector('[data-copy-disp]').addEventListener('click', () => copyText(res.url));
          btn.hidden = true;
          m.querySelector('[data-revoke]')?.remove();
          toast('สร้างลิงก์หน้าจอแล้ว', 'success');
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
    m.querySelector('[data-revoke]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (!(await confirmDialog({ title: 'ยกเลิกลิงก์หน้าจอ?', message: 'แท็บเล็ตที่เปิดลิงก์นี้อยู่จะขึ้นว่าลิงก์ใช้ไม่ได้', confirmText: 'ยกเลิกลิงก์', danger: true }))) return;
      await withBusy(btn, async () => {
        try {
          await call('revokeRoomDisplay', { roomId: room.id });
          toast('ยกเลิกลิงก์หน้าจอแล้ว', 'success');
          m.querySelector('[data-close]').click();
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
  }

  /** QR Code หน้าห้อง: สแกนแล้วเปิดหน้า Check-in ของห้องนั้น */
  async function openQr(room) {
    const { default: qrcode } = await import('../vendor/qrcode.mjs');
    const url = `${location.origin}/checkin?room=${encodeURIComponent(room.id)}`;
    const q = qrcode(0, 'M');
    q.addData(url);
    q.make();
    const svg = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
    const { el: m } = openModal({
      title: `QR Code: ${room.name}`,
      body: `<div class="stack text-center" style="align-items:center">
        <div style="width:min(280px,100%);background:#fff;padding:.5rem;border-radius:12px">${svg}</div>
        <p class="hint" style="margin:0">พิมพ์ติดหน้าห้อง ผู้จองสแกนด้วยกล้องมือถือเพื่อ Check-in ได้ทันที<br>(ต้องล็อกอินในมือถือครั้งแรกครั้งเดียว)</p>
        <div class="row" style="flex-wrap:nowrap;width:100%"><input class="input" readonly value="${esc(url)}" aria-label="ลิงก์ Check-in"><button type="button" class="btn" data-copy-url>${icon('copy')}คัดลอก</button></div>
      </div>`,
      footer: `<button class="btn" data-close>ปิด</button><button class="btn btn-primary" data-print>${icon('printer')}พิมพ์ป้าย</button>`,
    });
    renderIcons(m);
    m.querySelector('[data-copy-url]').addEventListener('click', () => copyText(url));
    m.querySelector('[data-print]').addEventListener('click', () => {
      const w = window.open('', '_blank');
      if (!w) return toast('เบราว์เซอร์บล็อกหน้าต่างใหม่ — อนุญาต pop-up แล้วลองอีกครั้ง', 'warning');
      w.document.write(`<!doctype html><html lang="th"><head><meta charset="utf-8"><title>QR ${esc(room.name)}</title>
        <link href="https://fonts.googleapis.com/css2?family=Prompt:wght@400;600&display=swap" rel="stylesheet">
        <style>@page{size:A5;margin:12mm}body{font-family:Prompt,sans-serif;text-align:center;color:#0f172a}
        h1{font-size:30pt;margin:0 0 4mm;border-bottom:4px solid ${esc(room.color)};display:inline-block}
        .qr{width:95mm;margin:6mm auto}.qr svg{width:100%;height:auto}p{font-size:14pt;margin:2mm 0}.s{font-size:10pt;color:#64748b}</style></head>
        <body><h1>${esc(room.name)}</h1>${room.location ? `<p>${esc(room.location)}</p>` : ''}
        <div class="qr">${svg}</div><p><strong>สแกนเพื่อ Check-in</strong></p>
        <p class="s">ถ้าไม่ Check-in ภายในเวลาที่กำหนด ระบบจะปล่อยห้องให้ผู้อื่นจองอัตโนมัติ</p>
        <script>document.fonts.ready.then(()=>setTimeout(()=>print(),300))<\/script></body></html>`);
      w.document.close();
    });
  }

  return () => unsubs.forEach((u) => u());
}
