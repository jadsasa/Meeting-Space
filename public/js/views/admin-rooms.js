import { call, storage, SDK } from '../firebase.js';
import { watchRooms, watchEquipment } from '../data.js';
import { esc, toast, openModal, withBusy, confirmDialog, emptyState } from '../ui.js';
import { icon, renderIcons, roomArt } from '../icons.js';

const { ref: sRef, uploadBytes, getDownloadURL } = await import(`${SDK}/firebase-storage.js`);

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
      list.innerHTML = `<div style="grid-column:1/-1">${emptyState('ยังไม่มีห้องประชุม', 'กด "เพิ่มห้อง" เพื่อเริ่มต้น')}</div>`;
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
  el.querySelector('#add').addEventListener('click', () => openRoomForm());
  list.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    const toggle = e.target.closest('[data-toggle]');
    if (edit) openRoomForm(rooms.find((r) => r.id === edit.dataset.edit));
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
        <div class="field"><label for="r-img">รูปห้อง (JPG/PNG/WebP ไม่เกิน 5 MB)</label>
          <input id="r-img" type="file" accept="image/jpeg,image/png,image/webp" class="input">
          ${room.imageUrl ? `<label class="check hint"><input type="checkbox" name="removeImage"> ลบรูปเดิม</label>` : ''}</div>
        <label class="check"><input type="checkbox" name="requiresApproval" ${room.requiresApproval ? 'checked' : ''}> ต้องให้ผู้ดูแลอนุมัติก่อนใช้ห้อง</label>
      </form>`,
      footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit" form="room-form">${isNew ? 'เพิ่มห้อง' : 'บันทึก'}</button>`,
    });

    m.querySelector('#room-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const fd = new FormData(f);
      const file = m.querySelector('#r-img').files[0];
      if (file && file.size > 5 * 1024 * 1024) return toast('รูปต้องมีขนาดไม่เกิน 5 MB', 'warning');
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          let imagePath = fd.get('removeImage') ? '' : room.imagePath || '';
          let imageUrl = fd.get('removeImage') ? '' : room.imageUrl || '';
          if (file) {
            const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[file.type];
            if (!ext) throw Object.assign(new Error(), { thai: 'รองรับเฉพาะไฟล์ JPG, PNG หรือ WebP' });
            imagePath = `companies/${ctx.companyId}/rooms/${crypto.randomUUID()}.${ext}`;
            const r = sRef(storage, imagePath);
            await uploadBytes(r, file, { contentType: file.type, cacheControl: 'public, max-age=31536000' });
            imageUrl = await getDownloadURL(r);
          }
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
            imagePath,
            imageUrl,
          });
          close();
          toast(isNew ? 'เพิ่มห้องเรียบร้อย' : 'บันทึกแล้ว', 'success');
        } catch (err) {
          toast(err.thai || (err.code?.startsWith('storage/') ? 'อัปโหลดรูปไม่สำเร็จ (ตรวจสอบว่าเปิด Firebase Storage แล้ว)' : 'บันทึกไม่สำเร็จ'), 'error');
        }
      });
    });
  }

  return () => unsubs.forEach((u) => u());
}
