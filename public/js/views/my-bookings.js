import { watchRooms, watchEquipment, watchUsers, watch, companyCol, query, where, orderBy, limit } from '../data.js';
import { openBookingForm, openBookingDetail } from '../booking-ui.js';
import { esc, toast, emptyState, statusBadge } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDayMonth, fmtTime, toDate, durationText } from '../thai-date.js';

export function render(el, ctx) {
  let rooms = [], equipment = [], users = [], bookings = [];
  let tab = 'upcoming';

  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div class="row" role="tablist" aria-label="ช่วงเวลา">
        <button class="btn btn-sm btn-primary" data-tab="upcoming" role="tab" aria-selected="true">กำลังจะถึง</button>
        <button class="btn btn-sm" data-tab="past" role="tab" aria-selected="false">ที่ผ่านมา / ยกเลิก</button>
      </div>
      <button class="btn btn-primary" id="new">${icon('calendar-plus')}จองห้อง</button>
    </div>
    <div id="list"></div>
  </section>`;
  renderIcons(el);
  const list = el.querySelector('#list');

  const draw = () => {
    const now = Date.now();
    const rows = bookings.filter((b) => {
      const upcoming = toDate(b.end).getTime() > now && ['approved', 'pending'].includes(b.status);
      return tab === 'upcoming' ? upcoming : !upcoming;
    });
    if (tab === 'upcoming') rows.sort((a, b) => toDate(a.start) - toDate(b.start));
    if (!rows.length) {
      list.innerHTML = emptyState(tab === 'upcoming' ? 'ยังไม่มีการจองที่กำลังจะถึง' : 'ยังไม่มีประวัติการจอง', tab === 'upcoming' ? 'กด "จองห้อง" เพื่อเริ่มจอง' : '');
      return;
    }
    list.innerHTML = `<div class="stack" style="gap:.6rem">${rows.map((b, i) => {
      const live = toDate(b.start).getTime() <= now && toDate(b.end).getTime() > now;
      return `<button type="button" class="glass card text-left fade-in-up d${Math.min(i, 4)}" data-id="${esc(b.id)}" style="padding:.9rem 1rem;cursor:pointer;display:grid;grid-template-columns:auto 1fr auto;gap:1rem;align-items:center;border-left:5px solid ${esc(b.roomColor || 'var(--primary)')}">
        <div class="text-center" style="min-width:64px"><div style="font-weight:600">${esc(fmtDayMonth(b.start))}</div><div class="hint">${esc(fmtTime(b.start))}–${esc(fmtTime(b.end))}</div></div>
        <div style="min-width:0"><div style="font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.title)}</div>
          <div class="hint">${esc(b.roomName)} · ${esc(durationText(b.durationMinutes))}${b.recurrenceId ? ` · จองซ้ำ ${b.occurrenceIndex + 1}/${b.occurrenceTotal}` : ''}${b.userId !== ctx.user.uid ? ` · ผู้จอง ${esc(b.userName)}` : ''}</div></div>
        <div class="text-right">${statusBadge(b.status)}${live && b.status === 'approved' && !b.checkedIn ? '<div class="hint" style="color:var(--warning)">อย่าลืม Check-in</div>' : ''}${b.checkedIn ? '<div class="hint">Check-in แล้ว</div>' : ''}</div>
      </button>`;
    }).join('')}</div>`;
  };

  const unsubs = [
    watch(query(companyCol(ctx.companyId, 'bookings'), where('userId', '==', ctx.user.uid), orderBy('start', 'desc'), limit(200)),
      (rows) => { bookings = rows; draw(); }, () => toast('โหลดการจองไม่สำเร็จ', 'error')),
    watchRooms(ctx.companyId, (r) => { rooms = r; }),
    watchEquipment(ctx.companyId, (r) => { equipment = r; }),
    watchUsers(ctx.companyId, (r) => { users = r; }),
  ];

  el.querySelector('[role=tablist]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    tab = b.dataset.tab;
    el.querySelectorAll('[data-tab]').forEach((x) => { const on = x === b; x.classList.toggle('btn-primary', on); x.setAttribute('aria-selected', String(on)); });
    draw();
  });
  list.addEventListener('click', (e) => {
    const card = e.target.closest('[data-id]');
    if (card) openBookingDetail(ctx, bookings.find((b) => b.id === card.dataset.id), { rooms, equipment, users });
  });
  el.querySelector('#new').addEventListener('click', () => openBookingForm(ctx, { rooms, equipment, users }));
  const tick = setInterval(draw, 60_000);
  return () => { clearInterval(tick); unsubs.forEach((u) => u()); };
}
