// ปฏิทินห้องประชุม (FullCalendar) — วัน/สัปดาห์/เดือน/รายการ อัปเดต realtime ด้วย onSnapshot
import { watchRooms, watchEquipment, watchUsers, poll } from '../data.js';
import { call } from '../api.js';
import { openBookingForm, openBookingDetail } from '../booking-ui.js';
import { approveFlow } from '../approve-ui.js';
import { esc, toast, loadScript, STATUS_TEXT } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtTime, toDate, addDays, TZ } from '../thai-date.js';
import { SLOT_MINUTES } from '../session.js';

const FC = 'https://cdn.jsdelivr.net/npm/fullcalendar@6.1.22/index.global.min.js';
const LUXON = 'https://cdn.jsdelivr.net/npm/luxon@3.7.2/build/global/luxon.min.js';
const FC_LUXON = 'https://cdn.jsdelivr.net/npm/@fullcalendar/luxon3@6.1.22/index.global.min.js';

const MONTHS = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];
const MONTHS_S = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const DAYS_S = ['อา.', 'จ.', 'อ.', 'พ.', 'พฤ.', 'ศ.', 'ส.'];
const be = (y) => y + 543;
// FullCalendar ส่ง {year, month(0-11), day, marker(UTC-coerced)} ตามเขตเวลาของปฏิทิน
const dow = (d) => d.marker.getUTCDay();

const titleMonth = (a) => `${MONTHS[a.date.month]} ${be(a.date.year)}`;
const titleDay = (a) => `วัน${DAYS[dow(a.date)]}ที่ ${a.date.day} ${MONTHS[a.date.month]} ${be(a.date.year)}`;
function titleRange(a) {
  const s = a.start;
  const e = a.end || a.start;
  if (s.year === e.year && s.month === e.month) return `${s.day}–${e.day} ${MONTHS_S[s.month]} ${be(s.year)}`;
  if (s.year === e.year) return `${s.day} ${MONTHS_S[s.month]} – ${e.day} ${MONTHS_S[e.month]} ${be(s.year)}`;
  return `${s.day} ${MONTHS_S[s.month]} ${be(s.year)} – ${e.day} ${MONTHS_S[e.month]} ${be(e.year)}`;
}

export async function render(el, ctx) {
  const s = ctx.settings;
  let rooms = [];
  let equipment = [];
  let users = [];
  let bookings = [];
  let roomFilter = ctx.params.get('room') || '';
  let unsubBookings = null;
  let range = null;

  el.innerHTML = `
  <section class="glass card fade-in-up" style="padding:1rem">
    <div class="row" style="margin-bottom:.8rem">
      <select id="room-filter" class="input" style="width:auto;min-width:200px" aria-label="กรองตามห้อง"><option value="">ทุกห้อง</option></select>
      <div class="legend">
        <span><i style="--c:var(--status-free)"></i>ว่าง (ลากเลือกช่วงเวลาเพื่อจอง)</span>
        <span><i style="--c:var(--status-booked)"></i>${STATUS_TEXT.approved}</span>
        <span><i style="--c:var(--status-pending)"></i>${STATUS_TEXT.pending}</span>
        <span><i style="--c:transparent;box-shadow:inset 0 0 0 2px var(--accent)"></i>การจองของฉัน</span>
      </div>
      <span class="spacer"></span>
      <button class="btn btn-primary" id="new-booking">${icon('calendar-plus')}จองห้อง</button>
    </div>
    <div id="calendar"></div>
  </section>
  <section class="glass card fade-in-up d1">
    <div class="card-header"><h2 class="h3">สถานะห้องตอนนี้</h2><span class="hint" id="now-label"></span></div>
    <div id="now-status" class="grid-auto"></div>
  </section>`;
  renderIcons(el);

  await loadScript(FC);
  await loadScript(LUXON);
  await loadScript(FC_LUXON);
  const { Calendar } = window.FullCalendar;

  const filterSel = el.querySelector('#room-filter');
  const mobile = window.matchMedia('(max-width: 640px)').matches;
  const [bh, bm] = s.businessStart.split(':').map(Number);
  const padStart = `${String(Math.max(0, bh - 1)).padStart(2, '0')}:00:00`;
  const [eh] = s.businessEnd.split(':').map(Number);
  const padEnd = `${String(Math.min(24, eh + 1)).padStart(2, '0')}:00:00`;

  const calendar = new Calendar(el.querySelector('#calendar'), {
    timeZone: TZ,
    locale: 'th',
    firstDay: 1,
    height: 'auto',
    initialView: mobile ? 'listWeek' : 'timeGridWeek',
    headerToolbar: mobile
      ? { left: 'prev,next', center: 'title', right: 'today' }
      : { left: 'prev,next today', center: 'title', right: 'timeGridDay,timeGridWeek,dayGridMonth,listWeek' },
    footerToolbar: mobile ? { center: 'timeGridDay,listWeek,dayGridMonth' } : undefined,
    buttonText: { today: 'วันนี้', day: 'วัน', week: 'สัปดาห์', month: 'เดือน', list: 'รายการ' },
    allDayText: 'ทั้งวัน',
    noEventsText: 'ไม่มีการจองในช่วงนี้',
    moreLinkText: (n) => `+${n} รายการ`,
    views: {
      dayGridMonth: { titleFormat: titleMonth, dayHeaderFormat: (a) => DAYS_S[dow(a.date)] },
      timeGridWeek: { titleFormat: titleRange, dayHeaderFormat: (a) => `${DAYS_S[dow(a.date)]} ${a.date.day}/${a.date.month + 1}` },
      timeGridDay: { titleFormat: titleDay, dayHeaderFormat: (a) => `วัน${DAYS[dow(a.date)]}` },
      listWeek: { titleFormat: titleRange, listDayFormat: (a) => `วัน${DAYS[dow(a.date)]}ที่ ${a.date.day} ${MONTHS[a.date.month]} ${be(a.date.year)}`, listDaySideFormat: false },
    },
    slotLabelFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
    eventTimeFormat: { hour: '2-digit', minute: '2-digit', hour12: false },
    slotDuration: `00:${String(SLOT_MINUTES).padStart(2, '0')}:00`,
    slotMinTime: padStart,
    slotMaxTime: padEnd,
    scrollTime: `${String(bh).padStart(2, '0')}:${String(bm).padStart(2, '0')}:00`,
    allDaySlot: false,
    nowIndicator: true,
    businessHours: { daysOfWeek: s.workingDays, startTime: s.businessStart, endTime: s.businessEnd },
    selectable: true,
    selectMirror: true,
    selectConstraint: 'businessHours',
    selectOverlap: (ev) => roomFilter === '' ? true : ev.extendedProps.roomId !== roomFilter,
    selectAllow: (info) => {
      const start = new Date(info.startStr);
      return start.getTime() > Date.now() && start.getTime() <= Date.now() + s.maxRecurringAdvanceDays * 86_400_000;
    },
    select: (info) => {
      calendar.unselect();
      let start = new Date(info.startStr);
      let end = new Date(info.endStr);
      if (info.allDay) { // เลือกจากมุมมองเดือน → ใช้เวลาเริ่มทำการ 1 ชม.
        start = new Date(start.getTime() + (bh * 60 + bm) * 60_000);
        end = new Date(start.getTime() + 60 * 60_000);
      }
      openBookingForm(ctx, { rooms, equipment, users, preset: { roomId: roomFilter || undefined, start, end } });
    },
    eventClick: (info) => {
      const b = bookings.find((x) => x.id === info.event.id);
      if (b) openBookingDetail(ctx, b, { rooms, equipment, users, onApprove: ctx.isApprover ? approveFlow : undefined });
    },
    eventDidMount: (info) => {
      const b = info.event.extendedProps;
      info.el.title = `${info.event.title}\n${b.roomName} · ${STATUS_TEXT[b.status]}\nผู้จอง: ${b.userName}`;
      info.el.style.borderLeft = `4px solid ${b.roomColor || 'var(--primary)'}`;
    },
    datesSet: (info) => {
      range = { start: new Date(info.startStr), end: new Date(info.endStr) };
      subscribe();
    },
  });
  calendar.render();

  function toEvents() {
    return bookings
      .filter((b) => !roomFilter || b.roomId === roomFilter)
      .map((b) => ({
        id: b.id,
        title: roomFilter ? b.title : `${b.title} · ${b.roomName}`,
        start: toDate(b.start).toISOString(),
        end: toDate(b.end).toISOString(),
        classNames: [b.status === 'pending' ? 'ev-pending' : 'ev-approved', b.userId === ctx.user.uid ? 'ev-mine' : ''],
        extendedProps: b,
      }));
  }

  function subscribe() {
    if (!range) return;
    unsubBookings?.();
    const params = { from: addDays(range.start, -1).getTime(), to: range.end.getTime(), roomId: roomFilter || undefined, statuses: ['approved', 'pending'] };
    unsubBookings = poll(async () => (await call('listBookings', params)).bookings, (rows) => {
      bookings = rows;
      calendar.removeAllEvents();
      calendar.addEventSource(toEvents());
    }, { onError: (err) => toast(err.thai || 'โหลดการจองไม่สำเร็จ', 'error') });
  }

  // สถานะห้อง ณ ตอนนี้ (การจองของวันนี้แยกต่างหาก)
  let todayBookings = [];
  const unsubToday = poll(async () => (await call('listBookings', {
    from: addDays(new Date(), -1).getTime(), to: addDays(new Date(), 1).getTime(), statuses: ['approved', 'pending'],
  })).bookings, (rows) => { todayBookings = rows; drawNow(); });

  function drawNow() {
    const now = Date.now();
    el.querySelector('#now-label').textContent = `อัปเดต ${fmtTime(new Date())} น.`;
    const active = rooms.filter((r) => r.active !== false);
    el.querySelector('#now-status').innerHTML = active.length ? active.map((r) => {
      const list = todayBookings.filter((b) => b.roomId === r.id);
      const current = list.find((b) => toDate(b.start).getTime() <= now && toDate(b.end).getTime() > now);
      const next = list.filter((b) => toDate(b.start).getTime() > now).sort((a, b) => toDate(a.start) - toDate(b.start))[0];
      const state = current
        ? `<span class="badge ${current.status}">${current.status === 'pending' ? 'รออนุมัติ' : 'ไม่ว่าง'} ถึง ${fmtTime(current.end)}</span>`
        : `<span class="badge free">ว่าง${next ? ` ถึง ${fmtTime(next.start)}` : 'ตลอดวัน'}</span>`;
      return `<button type="button" class="glass card text-left" data-room="${esc(r.id)}" style="padding:.8rem 1rem;cursor:pointer">
        <div class="row" style="justify-content:space-between"><strong>${esc(r.name)}</strong>${state}</div>
        <div class="hint">${esc(r.capacity)} คน${r.location ? ` · ${esc(r.location)}` : ''}${current ? ` · ${esc(current.title)}` : ''}</div></button>`;
    }).join('') : '<p class="hint">ยังไม่มีห้องประชุม</p>';
  }

  const drawFilter = () => {
    filterSel.innerHTML = `<option value="">ทุกห้อง</option>${rooms.filter((r) => r.active !== false).map((r) => `<option value="${esc(r.id)}" ${r.id === roomFilter ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}`;
  };

  // ลิงก์ "จองห้องนี้" จาก QR บนหน้าจอหน้าห้อง: #/calendar?room=<id>&quick=1 → เปิดฟอร์มจองห้องนั้นทันที
  let quickPending = ctx.params.get('quick') === '1';
  let roomsReady = false;
  const openQuick = () => {
    if (!quickPending || !rooms.length) return;
    quickPending = false;
    history.replaceState(null, '', roomFilter ? `#/calendar?room=${roomFilter}` : '#/calendar');
    setTimeout(() => openBookingForm(ctx, { rooms, equipment, users, preset: { roomId: roomFilter || undefined } }), 500);
  };

  const unsubs = [
    watchRooms(ctx.companyId, (rows) => { rooms = rows; roomsReady = true; drawFilter(); drawNow(); openQuick(); }),
    watchEquipment(ctx.companyId, (rows) => { equipment = rows; }),
    watchUsers(ctx.companyId, (rows) => { users = rows; }),
  ];

  filterSel.addEventListener('change', () => {
    roomFilter = filterSel.value;
    history.replaceState(null, '', roomFilter ? `#/calendar?room=${roomFilter}` : '#/calendar');
    subscribe();
  });
  el.querySelector('#now-status').addEventListener('click', (e) => {
    const card = e.target.closest('[data-room]');
    if (!card) return;
    roomFilter = card.dataset.room;
    filterSel.value = roomFilter;
    subscribe();
    el.querySelector('#calendar').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  el.querySelector('#new-booking').addEventListener('click', () => {
    if (!roomsReady) return toast('กำลังโหลดข้อมูลห้อง กรุณารอสักครู่แล้วกดอีกครั้ง', 'info', 2500);
    openBookingForm(ctx, { rooms, equipment, users, preset: { roomId: roomFilter || undefined } });
  });

  const tick = setInterval(drawNow, 60_000);
  return () => {
    clearInterval(tick);
    unsubBookings?.();
    unsubToday();
    unsubs.forEach((u) => u());
    calendar.destroy();
  };
}
