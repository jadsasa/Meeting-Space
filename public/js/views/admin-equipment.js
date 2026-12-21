import { call } from '../api.js';
import { watchEquipment, watchRooms } from '../data.js';
import { esc, toast, openModal, withBusy, emptyState } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { openSetupWizard } from './setup-wizard.js';

export function render(el, ctx) {
  let items = [];
  let rooms = [];
  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div><h2 class="h2">อุปกรณ์</h2><p class="hint">อุปกรณ์ประจำห้องกำหนดในหน้า "ห้องประชุม" · อุปกรณ์เคลื่อนย้ายได้ ผู้จองขอแนบกับการจองห้องใดก็ได้</p></div>
      <div class="row"><button class="btn" id="add-preset">${icon('list-checks')}ชุดอุปกรณ์มาตรฐาน</button>
      <button class="btn btn-primary" id="add">${icon('plus')}เพิ่มอุปกรณ์</button></div>
    </div>
    <div id="list"></div>
  </section>`;
  const list = el.querySelector('#list');

  const draw = () => {
    if (!items.length) { list.innerHTML = emptyState('ยังไม่มีอุปกรณ์', 'เช่น โปรเจกเตอร์ ไมโครโฟน จอ TV ชุดประชุมออนไลน์'); return; }
    list.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>ชื่ออุปกรณ์</th><th>จำนวน</th><th>ประเภท</th><th>ใช้ในห้อง</th><th>สถานะ</th><th></th></tr></thead>
      <tbody>${items.map((e) => {
        const inRooms = rooms.filter((r) => r.equipmentIds?.includes(e.id)).map((r) => r.name);
        return `<tr style="${e.active === false ? 'opacity:.55' : ''}">
          <td><strong>${esc(e.name)}</strong>${e.description ? `<div class="hint">${esc(e.description)}</div>` : ''}</td>
          <td>${esc(e.quantity ?? 1)}</td>
          <td>${e.portable ? 'เคลื่อนย้ายได้' : 'ประจำห้อง'}</td>
          <td class="hint">${inRooms.length ? esc(inRooms.join(', ')) : '-'}</td>
          <td>${e.active === false ? '<span class="badge cancelled">ปิดใช้งาน</span>' : '<span class="badge free">ใช้งาน</span>'}</td>
          <td class="text-right whitespace-nowrap">
            <button class="btn btn-sm btn-ghost btn-icon" data-edit="${e.id}" aria-label="แก้ไข ${esc(e.name)}">${icon('pencil')}</button>
            <button class="btn btn-sm btn-ghost btn-icon" data-toggle="${e.id}" aria-label="${e.active === false ? 'เปิดใช้งาน' : 'ปิดใช้งาน'} ${esc(e.name)}">${icon(e.active === false ? 'rotate-ccw' : 'ban')}</button>
          </td></tr>`;
      }).join('')}</tbody></table></div>`;
    renderIcons(list);
  };

  const unsubs = [
    watchEquipment(ctx.companyId, (rows) => { items = rows; draw(); }, () => toast('โหลดอุปกรณ์ไม่สำเร็จ', 'error')),
    watchRooms(ctx.companyId, (rows) => { rooms = rows; draw(); }),
  ];

  el.querySelector('#add-preset').addEventListener('click', () => openSetupWizard(ctx, { steps: ['equipment'] }));
  el.querySelector('#add').addEventListener('click', () => openForm());
  list.addEventListener('click', async (e) => {
    const edit = e.target.closest('[data-edit]');
    const toggle = e.target.closest('[data-toggle]');
    if (edit) openForm(items.find((x) => x.id === edit.dataset.edit));
    if (toggle) {
      const item = items.find((x) => x.id === toggle.dataset.toggle);
      await withBusy(toggle, async () => {
        try {
          await call('setEquipmentActive', { id: item.id, active: item.active === false });
          toast('อัปเดตสถานะแล้ว', 'success');
        } catch (err) { toast(err.thai, 'error'); }
      });
    }
  });

  function openForm(item = {}) {
    const { el: m, close } = openModal({
      title: item.id ? `แก้ไข: ${item.name}` : 'เพิ่มอุปกรณ์',
      body: `<form id="eq-form" class="stack">
        <div class="field"><label for="e-name">ชื่ออุปกรณ์ *</label><input id="e-name" name="name" class="input" required maxlength="80" value="${esc(item.name || '')}"></div>
        <div class="field"><label for="e-desc">รายละเอียด</label><input id="e-desc" name="description" class="input" maxlength="300" value="${esc(item.description || '')}"></div>
        <div class="field"><label for="e-qty">จำนวน</label><input id="e-qty" name="quantity" type="number" class="input" min="0" max="10000" value="${esc(item.quantity ?? 1)}"></div>
        <label class="check"><input type="checkbox" name="portable" ${item.portable ? 'checked' : ''}> อุปกรณ์เคลื่อนย้ายได้ (ผู้จองขอแนบกับห้องใดก็ได้)</label>
      </form>`,
      footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit" form="eq-form">บันทึก</button>`,
    });
    m.querySelector('#eq-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      await withBusy(m.querySelector('[type=submit]'), async () => {
        try {
          await call('upsertEquipment', { id: item.id, name: fd.get('name'), description: fd.get('description'), quantity: Number(fd.get('quantity')), portable: fd.get('portable') === 'on' });
          close();
          toast('บันทึกแล้ว', 'success');
        } catch (err) { toast(err.thai, 'error'); }
      });
    });
  }

  return () => unsubs.forEach((u) => u());
}
