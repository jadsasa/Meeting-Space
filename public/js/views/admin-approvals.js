import { watchRooms, watchEquipment, watchUsers, watch, companyCol, query, where, orderBy, limit } from '../data.js';
import { openBookingDetail } from '../booking-ui.js';
import { approveFlow } from '../approve-ui.js';
import { esc, toast } from '../ui.js';
import { icon, renderIcons, successArt } from '../icons.js';
import { fmtDayMonth, fmtTime, fmtDateTime, durationText } from '../thai-date.js';

export function render(el, ctx) {
  let rooms = [], equipment = [], users = [], pending = [];
  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header"><div><h2 class="h2">รออนุมัติ</h2><p class="hint">การจองห้องที่ตั้งค่า "ต้องอนุมัติ" — ถ้าไม่อนุมัติก่อนเวลาเริ่ม ระบบจะยกเลิกให้อัตโนมัติ</p></div></div>
    <div id="list"></div>
  </section>`;
  const list = el.querySelector('#list');

  const draw = () => {
    ctx.setBadge('pending', pending.length);
    if (!pending.length) {
      list.innerHTML = `<div class="empty">${successArt()}<strong>ไม่มีรายการรออนุมัติ</strong><span class="hint">เยี่ยมมาก! จัดการครบทุกรายการแล้ว</span></div>`;
      return;
    }
    list.innerHTML = `<div class="table-wrap"><table class="table">
      <thead><tr><th>วันเวลา</th><th>หัวข้อ / ห้อง</th><th>ผู้จอง</th><th>ขอเมื่อ</th><th></th></tr></thead>
      <tbody>${pending.map((b) => `<tr>
        <td class="whitespace-nowrap"><strong>${esc(fmtDayMonth(b.start))}</strong><div class="hint">${esc(fmtTime(b.start))}–${esc(fmtTime(b.end))} (${esc(durationText(b.durationMinutes))})</div></td>
        <td><button class="btn btn-ghost btn-sm" style="padding:0;min-height:0" data-view="${esc(b.id)}"><strong>${esc(b.title)}</strong></button>
          <div class="hint">${esc(b.roomName)}${b.recurrenceId ? ` · จองซ้ำ ${b.occurrenceIndex + 1}/${b.occurrenceTotal}` : ''}${b.attendeeCount ? ` · ${b.attendeeCount + 1} คน` : ''}</div></td>
        <td>${esc(b.userName)}<div class="hint">${esc(b.userEmail)}</div></td>
        <td class="hint">${b.createdAt ? esc(fmtDateTime(b.createdAt)) : '-'}</td>
        <td class="text-right whitespace-nowrap">
          <button class="btn btn-sm btn-success" data-approve="${esc(b.id)}">${icon('circle-check')}อนุมัติ</button>
          <button class="btn btn-sm btn-danger" data-reject="${esc(b.id)}">${icon('circle-x')}ไม่อนุมัติ</button>
        </td></tr>`).join('')}</tbody></table></div>`;
    renderIcons(list);
  };

  const unsubs = [
    watch(query(companyCol(ctx.companyId, 'bookings'), where('status', '==', 'pending'), orderBy('start'), limit(300)),
      (rows) => { pending = rows; draw(); }, () => toast('โหลดรายการรออนุมัติไม่สำเร็จ', 'error')),
    watchRooms(ctx.companyId, (r) => { rooms = r; }),
    watchEquipment(ctx.companyId, (r) => { equipment = r; }),
    watchUsers(ctx.companyId, (r) => { users = r; }),
  ];

  list.addEventListener('click', async (e) => {
    const find = (id) => pending.find((b) => b.id === id);
    const a = e.target.closest('[data-approve]');
    const r = e.target.closest('[data-reject]');
    const v = e.target.closest('[data-view]');
    if (a) await approveFlow(find(a.dataset.approve), true);
    if (r) await approveFlow(find(r.dataset.reject), false);
    if (v) openBookingDetail(ctx, find(v.dataset.view), { rooms, equipment, users, onApprove: approveFlow });
  });

  return () => unsubs.forEach((u) => u());
}
