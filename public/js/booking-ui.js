// ฟอร์มจอง / รายละเอียดการจอง (ใช้ร่วมกันในหน้าปฏิทิน การจองของฉัน และอนุมัติ)
import { call } from './api.js';
import { esc, toast, openModal, withBusy, confirmDialog, statusBadge } from './ui.js';
import { icon, renderIcons } from './icons.js';
import { fmtDateLong, fmtRange, fmtTime, toInputDate, toHHMM, fromInput, timeOptions, durationText, toDate, addDays, THAI_DAYS, bkkParts } from './thai-date.js';
import { SLOT_MINUTES } from './session.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** แสดงรายการช่วงที่จองไม่ได้ (จากรายละเอียด error ของ Cloud Function) */
export function showConflicts(err) {
  const conflicts = err?.details?.conflicts;
  if (!conflicts?.length) { toast(err.thai || 'บันทึกไม่สำเร็จ', 'error'); return; }
  const total = err.details.total;
  openModal({
    title: total ? `จองซ้ำไม่สำเร็จ (${conflicts.length}/${total} ครั้ง)` : 'ห้องนี้ถูกจองในช่วงเวลานี้แล้ว',
    body: `<p class="muted" style="margin-top:0">${total ? 'ไม่ได้บันทึกการจองใดเลยในชุดนี้ เพราะมีบางครั้งที่จองไม่ได้ กรุณาปรับเวลา/ห้อง แล้วลองใหม่' : 'กรุณาเลือกเวลาหรือห้องอื่น'}</p>
      <div class="table-wrap"><table class="table"><thead><tr><th>วันเวลา</th><th>สาเหตุ</th></tr></thead>
      <tbody>${conflicts.map((c) => `<tr><td>${esc(c.when)}</td><td>${esc(c.reason)}</td></tr>`).join('')}</tbody></table></div>`,
    footer: '<button class="btn btn-primary" data-close>ตกลง</button>',
  });
}

/**
 * เปิดฟอร์มจอง/แก้ไข
 * @param {object} ctx session
 * @param {{rooms:object[], equipment:object[], users:object[], booking?:object, preset?:{roomId?:string,start?:Date,end?:Date}}} opts
 */
export function openBookingForm(ctx, { rooms, equipment, users, booking, preset = {} }) {
  const s = ctx.settings;
  const isEdit = Boolean(booking);
  const activeRooms = rooms.filter((r) => r.active !== false || r.id === booking?.roomId);
  if (!activeRooms.length) { toast(ctx.isAdmin ? 'ยังไม่มีห้องประชุม กรุณาเพิ่มห้องก่อน' : 'ยังไม่มีห้องประชุมให้จอง กรุณาติดต่อผู้ดูแล', 'warning'); return; }

  const start = booking ? toDate(booking.start) : preset.start || nextSlot(s);
  const end = booking ? toDate(booking.end) : preset.end || new Date(start.getTime() + 60 * 60_000);
  const roomId = booking?.roomId || preset.roomId || activeRooms[0].id;
  let attendees = [...(booking?.attendees || [])];
  const times = timeOptions(s.businessStart, s.businessEnd, SLOT_MINUTES);

  const { el: m, close } = openModal({
    title: isEdit ? 'แก้ไขการจอง' : 'จองห้องประชุม',
    wide: true,
    body: `<form id="bk" class="stack" novalidate>
      <div class="grid sm:grid-cols-2 gap-4">
        <div class="field"><label for="bk-room">ห้องประชุม *</label>
          <select id="bk-room" name="roomId" class="input">${activeRooms.map((r) => `<option value="${esc(r.id)}" ${r.id === roomId ? 'selected' : ''}>${esc(r.name)} · ${esc(r.capacity)} คน${r.requiresApproval ? ' · ต้องอนุมัติ' : ''}</option>`).join('')}</select>
          <span class="hint" id="bk-room-info"></span></div>
        <div class="field"><label for="bk-title">หัวข้อการประชุม *</label>
          <input id="bk-title" name="title" class="input" required maxlength="150" value="${esc(booking?.title || '')}" placeholder="เช่น ประชุมทีมประจำสัปดาห์"></div>
      </div>
      <div class="grid sm:grid-cols-3 gap-4">
        <div class="field"><label for="bk-date">วันที่ *</label>
          <input id="bk-date" name="date" type="date" class="input" required value="${toInputDate(start)}" min="${toInputDate(new Date())}">
          <span class="hint" id="bk-date-th"></span></div>
        <div class="field"><label for="bk-start">เวลาเริ่ม *</label>
          <select id="bk-start" name="start" class="input">${times.slice(0, -1).map((t) => `<option ${t === toHHMM(start) ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="bk-end">เวลาสิ้นสุด *</label>
          <select id="bk-end" name="end" class="input">${times.slice(1).map((t) => `<option ${t === toHHMM(end) ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <span class="hint" id="bk-dur"></span></div>
      </div>

      ${isEdit ? (booking.recurrenceId ? '<p class="hint">การแก้ไขมีผลเฉพาะครั้งนี้ (ไม่กระทบครั้งอื่นในชุดจองซ้ำ)</p>' : '') : `
      <details class="glass card" style="padding:.8rem 1rem" id="bk-rec-box">
        <summary style="cursor:pointer;font-weight:500">${icon('repeat', 'style="width:16px;display:inline;vertical-align:-3px"')} จองซ้ำ</summary>
        <div class="grid sm:grid-cols-3 gap-4 mt-3">
          <div class="field"><label for="bk-freq">รูปแบบ</label><select id="bk-freq" name="freq" class="input">
            <option value="">ไม่จองซ้ำ</option><option value="daily">ทุกวัน (เฉพาะวันทำการ)</option><option value="weekly">ทุกสัปดาห์</option><option value="monthly">ทุกเดือน (วันที่เดิม)</option></select></div>
          <div class="field"><label for="bk-count">จำนวนครั้ง</label><input id="bk-count" name="count" type="number" class="input" min="2" max="${s.maxRecurringOccurrences}" placeholder="สูงสุด ${s.maxRecurringOccurrences}"></div>
          <div class="field"><label for="bk-until">หรือ จนถึงวันที่</label><input id="bk-until" name="until" type="date" class="input" max="${toInputDate(addDays(new Date(), s.maxRecurringAdvanceDays))}"><span class="hint" id="bk-until-th"></span></div>
        </div>
        <p class="hint" style="margin:.5rem 0 0">ถ้ามีบางครั้งชนกับการจองอื่น ระบบจะแสดงรายการทั้งหมดและไม่บันทึกทั้งชุด</p>
      </details>`}

      <div class="field"><label for="bk-att">ผู้เข้าร่วม</label>
        <div class="row" style="flex-wrap:nowrap"><input id="bk-att" class="input" list="bk-members" placeholder="พิมพ์ชื่อสมาชิก หรืออีเมลภายนอก แล้วกด Enter" autocomplete="off">
        <button type="button" class="btn" id="bk-att-add">${icon('plus')}เพิ่ม</button></div>
        <datalist id="bk-members">${users.filter((u) => u.active).map((u) => `<option value="${esc(u.displayName)} <${esc(u.email)}>"></option>`).join('')}</datalist>
        <div class="chips mt-2" id="bk-att-list"></div>
        <span class="hint" id="bk-cap"></span></div>

      <div class="field"><span class="label">อุปกรณ์ที่ต้องการ</span><div class="chips" id="bk-eq"></div></div>
      <div class="field"><label for="bk-url">${icon('video-call', 'style="width:18px;display:inline;vertical-align:-4px"')} ลิงก์ประชุมออนไลน์ (ถ้ามี)</label>
        <input id="bk-url" name="meetingUrl" type="url" class="input" maxlength="500" inputmode="url" value="${esc(booking?.meetingUrl || '')}" placeholder="วางลิงก์ Microsoft Teams / Zoom / Google Meet">
        <span class="hint">ลิงก์จะแนบไปในอีเมลแจ้งเตือนและไฟล์ปฏิทินให้ผู้เข้าร่วมกดเข้าได้ทันที</span></div>
      <div class="field"><label for="bk-note">หมายเหตุ</label><textarea id="bk-note" name="note" class="input" maxlength="1000" placeholder="เช่น ต้องการจัดโต๊ะแบบ U-shape">${esc(booking?.note || '')}</textarea></div>
    </form>`,
    footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn btn-primary" type="submit" form="bk">${icon('calendar-check')}${isEdit ? 'บันทึกการแก้ไข' : 'ยืนยันการจอง'}</button>`,
  });

  const f = m.querySelector('#bk');
  const roomSel = f.roomId;
  const selectedEq = new Set(booking?.equipmentIds || []);

  const drawEquipment = () => {
    const room = rooms.find((r) => r.id === roomSel.value);
    const list = equipment.filter((e) => e.active !== false && (e.portable || room?.equipmentIds?.includes(e.id)));
    m.querySelector('#bk-eq').innerHTML = list.length
      ? list.map((e) => `<label class="chip"><input type="checkbox" name="equipmentIds" value="${esc(e.id)}" ${selectedEq.has(e.id) ? 'checked' : ''}>${esc(e.name)}${e.portable ? ' <span class="hint">(ยืม)</span>' : ''}</label>`).join('')
      : '<span class="hint">ห้องนี้ไม่มีอุปกรณ์ให้เลือก</span>';
    m.querySelector('#bk-room-info').textContent = room ? [room.location, room.requiresApproval ? 'ห้องนี้ต้องรอผู้ดูแลอนุมัติ' : ''].filter(Boolean).join(' · ') : '';
    drawCapacity();
  };
  const drawCapacity = () => {
    const room = rooms.find((r) => r.id === roomSel.value);
    const n = attendees.length + 1;
    const el = m.querySelector('#bk-cap');
    el.textContent = room ? `รวมผู้จอง ${n} คน / ความจุห้อง ${room.capacity} คน` : '';
    el.style.color = room && n > room.capacity ? 'var(--danger)' : '';
  };
  const drawAttendees = () => {
    m.querySelector('#bk-att-list').innerHTML = attendees.map((a, i) => `<span class="chip">${esc(a.name)}${a.email && a.email !== a.name ? ` <span class="hint">${esc(a.email)}</span>` : ''}<button type="button" data-rm="${i}" aria-label="ลบ ${esc(a.name)}">×</button></span>`).join('');
    drawCapacity();
  };
  const drawTime = () => {
    const date = f.date.value;
    m.querySelector('#bk-date-th').textContent = date ? fmtDateLong(fromInput(date, '12:00')) : '';
    const [sh, sm] = f.start.value.split(':').map(Number);
    const [eh, em] = f.end.value.split(':').map(Number);
    const mins = eh * 60 + em - (sh * 60 + sm);
    const dur = m.querySelector('#bk-dur');
    dur.textContent = mins > 0 ? `ระยะเวลา ${durationText(mins)}` : 'เวลาสิ้นสุดต้องหลังเวลาเริ่ม';
    dur.style.color = mins <= 0 || mins > s.maxDurationMinutes ? 'var(--danger)' : '';
    if (date) {
      const dow = bkkParts(fromInput(date, '12:00')).dow;
      if (!s.workingDays.includes(dow)) m.querySelector('#bk-date-th').textContent += ` — วัน${THAI_DAYS[dow]}ไม่ใช่วันทำการ`;
    }
    const until = f.until?.value;
    if (f.until) m.querySelector('#bk-until-th').textContent = until ? fmtDateLong(fromInput(until, '12:00')) : '';
  };
  const addAttendee = () => {
    const input = m.querySelector('#bk-att');
    const v = input.value.trim();
    if (!v) return;
    const match = v.match(/^(.*)<([^>]+)>$/);
    const member = users.find((u) => (match && u.email === match[2].trim()) || u.email === v.toLowerCase() || u.displayName === v);
    let entry;
    if (member) entry = { uid: member.id, name: member.displayName, email: member.email };
    else if (EMAIL_RE.test(v)) entry = { name: v, email: v.toLowerCase() };
    else entry = { name: v.slice(0, 100) };
    if (!attendees.some((a) => (a.email && a.email === entry.email) || a.name === entry.name)) attendees.push(entry);
    input.value = '';
    drawAttendees();
  };

  roomSel.addEventListener('change', () => { selectedEq.clear(); drawEquipment(); });
  m.querySelector('#bk-eq').addEventListener('change', (e) => {
    if (e.target.name === 'equipmentIds') e.target.checked ? selectedEq.add(e.target.value) : selectedEq.delete(e.target.value);
  });
  ['date', 'start', 'end'].forEach((n) => f[n].addEventListener('change', drawTime));
  f.until?.addEventListener('change', drawTime);
  f.start.addEventListener('change', () => {
    if (f.end.value <= f.start.value) {
      const idx = times.indexOf(f.start.value);
      f.end.value = times[Math.min(idx + 2, times.length - 1)];
      drawTime();
    }
  });
  m.querySelector('#bk-att-add').addEventListener('click', addAttendee);
  m.querySelector('#bk-att').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); addAttendee(); } });
  m.querySelector('#bk-att-list').addEventListener('click', (e) => {
    const rm = e.target.closest('[data-rm]');
    if (rm) { attendees.splice(Number(rm.dataset.rm), 1); drawAttendees(); }
  });

  drawEquipment(); drawAttendees(); drawTime();
  renderIcons(m);

  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = f.title.value.trim();
    if (!title) { f.title.focus(); return toast('กรุณากรอกหัวข้อการประชุม', 'warning'); }
    if (!f.date.value) return toast('กรุณาเลือกวันที่', 'warning');
    const startAt = fromInput(f.date.value, f.start.value);
    const endAt = fromInput(f.date.value, f.end.value);
    if (endAt <= startAt) return toast('เวลาสิ้นสุดต้องหลังเวลาเริ่ม', 'warning');
    if (m.querySelector('#bk-att').value.trim()) addAttendee();

    const payload = {
      roomId: roomSel.value,
      start: startAt.toISOString(),
      end: endAt.toISOString(),
      title,
      attendees,
      equipmentIds: [...selectedEq],
      note: f.note.value.trim(),
      meetingUrl: f.meetingUrl.value.trim(),
    };
    if (payload.meetingUrl && !/^https:\/\//i.test(payload.meetingUrl)) return toast('ลิงก์ประชุมออนไลน์ต้องขึ้นต้นด้วย https://', 'warning');
    if (!isEdit && f.freq?.value) {
      if (!f.count.value && !f.until.value) return toast('การจองซ้ำ: กรุณาระบุจำนวนครั้ง หรือวันสิ้นสุด', 'warning');
      payload.recurrence = { freq: f.freq.value, count: f.count.value ? Number(f.count.value) : null, until: f.until.value || null };
    }

    await withBusy(m.querySelector('[type=submit]'), async () => {
      try {
        if (isEdit) {
          const res = await call('updateBooking', { bookingId: booking.id, ...payload });
          toast(res.status === 'pending' ? 'บันทึกแล้ว — การจองกลับไปรออนุมัติ' : 'แก้ไขการจองเรียบร้อย', 'success');
        } else {
          const res = await call('createBooking', payload);
          const what = res.count > 1 ? `จองซ้ำ ${res.count} ครั้ง` : 'จองห้อง';
          toast(res.status === 'pending' ? `${what}เรียบร้อย — รอผู้ดูแลอนุมัติ` : `${what}เรียบร้อย`, 'success');
        }
        close();
      } catch (err) {
        if (err.code === 'functions/already-exists') showConflicts(err);
        else toast(err.thai, 'error');
      }
    });
  });
}

function nextSlot(s) {
  const step = SLOT_MINUTES * 60_000;
  let t = new Date(Math.ceil((Date.now() + 5 * 60_000) / step) * step);
  const p = bkkParts(t);
  const [bh, bm] = s.businessStart.split(':').map(Number);
  const [eh, em] = s.businessEnd.split(':').map(Number);
  const mins = p.hh * 60 + p.mm;
  if (mins < bh * 60 + bm) t = fromInput(toInputDate(t), s.businessStart);
  else if (mins + 60 > eh * 60 + em) t = fromInput(toInputDate(addDays(t, 1)), s.businessStart);
  for (let i = 0; i < 7 && !s.workingDays.includes(bkkParts(t).dow); i++) t = addDays(t, 1);
  return t;
}

/** รายละเอียดการจอง + ปุ่มดำเนินการตามสิทธิ์ */
export function openBookingDetail(ctx, booking, { rooms, equipment, users, onApprove } = {}) {
  const b = booking;
  const mine = b.userId === ctx.user.uid;
  const now = Date.now();
  const start = toDate(b.start).getTime();
  const end = toDate(b.end).getTime();
  const active = ['approved', 'pending'].includes(b.status);
  const canModify = active && (mine || ctx.isAdmin);
  const canEdit = canModify && start > now;
  const isAttendee = (b.attendees || []).some((a) => a.uid === ctx.user.uid);
  const checkInOpen = start - ctx.settings.checkInOpenMinutesBefore * 60_000;
  const checkInClose = b.checkInDeadline ? toDate(b.checkInDeadline).getTime() : end;
  const canCheckIn = b.status === 'approved' && !b.checkedIn && (mine || isAttendee || ctx.isAdmin) && now >= checkInOpen && now <= checkInClose;

  const rows = [
    ['ห้อง', esc(b.roomName)],
    ['วันเวลา', esc(fmtRange(b.start, b.end))],
    ['สถานะ', statusBadge(b.status) + (b.checkedIn ? ' <span class="badge completed">Check-in แล้ว</span>' : '')],
    ['ผู้จอง', `${esc(b.userName)} <span class="hint">${esc(b.userEmail)}</span>`],
    b.attendees?.length ? ['ผู้เข้าร่วม', `<div class="chips">${b.attendees.map((a) => `<span class="chip">${esc(a.name)}</span>`).join('')}</div>`] : null,
    b.equipmentNames?.length ? ['อุปกรณ์', esc(b.equipmentNames.join(', '))] : null,
    b.meetingUrl ? ['ประชุมออนไลน์', `<a class="btn btn-sm btn-success" href="${esc(b.meetingUrl)}" target="_blank" rel="noopener noreferrer">${icon('video-call')}${esc(meetingLabel(b.meetingUrl))}</a>`] : null,
    b.note ? ['หมายเหตุ', `<span style="white-space:pre-line">${esc(b.note)}</span>`] : null,
    b.recurrenceId ? ['จองซ้ำ', `ครั้งที่ ${b.occurrenceIndex + 1} จาก ${b.occurrenceTotal}`] : null,
    b.status === 'approved' && b.checkInDeadline && !b.checkedIn ? ['Check-in', `ภายใน ${esc(fmtTime(b.checkInDeadline))} น. มิฉะนั้นระบบจะปล่อยห้อง`] : null,
    b.rejectReason ? ['เหตุผลที่ไม่อนุมัติ', esc(b.rejectReason)] : null,
    b.cancelReason ? ['เหตุผลที่ยกเลิก', esc(b.cancelReason)] : null,
  ].filter(Boolean);

  const { el: m, close } = openModal({
    title: b.title,
    body: `<dl class="stack" style="gap:.7rem;margin:0">${rows.map(([k, v]) => `<div class="grid" style="grid-template-columns:120px 1fr;gap:.5rem"><dt class="muted">${k}</dt><dd style="margin:0">${v}</dd></div>`).join('')}</dl>`,
    footer: [
      ctx.isApprover && b.status === 'pending' && onApprove ? `<button class="btn btn-danger" data-act="reject">${icon('circle-x')}ไม่อนุมัติ</button><button class="btn btn-success" data-act="approve">${icon('circle-check')}อนุมัติ</button>` : '',
      canCheckIn ? `<button class="btn btn-success" data-act="checkin">${icon('check')}Check-in</button>` : '',
      canModify ? `<button class="btn btn-ghost" data-act="cancel">${icon('trash-2')}ยกเลิกการจอง</button>` : '',
      canEdit ? `<button class="btn" data-act="edit">${icon('pencil')}แก้ไข</button>` : '',
      b.status === 'approved' && end > now ? `<button class="btn" data-act="ics" title="ดาวน์โหลดไฟล์ .ics เพื่อเพิ่มลง Outlook / Google Calendar / ปฏิทินมือถือ">${icon('calendar-plus')}เพิ่มลงปฏิทิน</button>` : '',
      '<button class="btn btn-primary" data-close>ปิด</button>',
    ].join(''),
  });

  m.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'edit') { close(); openBookingForm(ctx, { rooms, equipment, users, booking: b }); }
    if (act === 'ics') downloadIcs(ctx, b);
    if (act === 'checkin') {
      await withBusy(btn, async () => {
        try { await call('checkInBooking', { bookingId: b.id }); toast('Check-in เรียบร้อย', 'success'); close(); } catch (err) { toast(err.thai, 'error'); }
      });
    }
    if (act === 'cancel') {
      let scope = 'single';
      if (b.recurrenceId) {
        const choice = await chooseScope();
        if (!choice) return;
        scope = choice;
      }
      const res = await confirmDialog({
        title: 'ยกเลิกการจอง',
        message: scope === 'series' ? `ยกเลิก "${b.title}" ทุกครั้งที่ยังไม่ถึงเวลาในชุดนี้?` : `ยกเลิก "${b.title}"\n${fmtRange(b.start, b.end)}?`,
        confirmText: 'ยกเลิกการจอง',
        danger: true,
        input: { label: 'เหตุผล (ไม่บังคับ)', placeholder: 'เช่น เลื่อนการประชุม' },
      });
      if (!res) return;
      await withBusy(btn, async () => {
        try {
          const r = await call('cancelBooking', { bookingId: b.id, scope, reason: res.value });
          toast(r.count > 1 ? `ยกเลิกแล้ว ${r.count} รายการ` : 'ยกเลิกการจองแล้ว', 'success');
          close();
        } catch (err) { toast(err.thai, 'error'); }
      });
    }
    if ((act === 'approve' || act === 'reject') && onApprove) {
      const ok = await onApprove(b, act === 'approve');
      if (ok) close();
    }
  });
}

function chooseScope() {
  return new Promise((resolve) => {
    let done = false;
    const { el, close } = openModal({
      title: 'การจองนี้เป็นการจองซ้ำ',
      body: '<p style="margin:0">ต้องการยกเลิกเฉพาะครั้งนี้ หรือทุกครั้งที่ยังไม่ถึงเวลาในชุดนี้?</p>',
      footer: '<button class="btn" data-scope="single">เฉพาะครั้งนี้</button><button class="btn btn-danger" data-scope="series">ทั้งชุด</button>',
      onClose: () => { if (!done) resolve(null); },
    });
    el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-scope]');
      if (b) { done = true; close(); resolve(b.dataset.scope); }
    });
  });
}

/** ดาวน์โหลดไฟล์ .ics ของการจอง (เปิดแล้วเพิ่มลงปฏิทินในเครื่องได้ทันที) */
export async function downloadIcs(ctx, booking) {
  const { buildIcs } = await import('./ics.js');
  const ics = buildIcs([booking], { companyName: ctx.company?.name, appUrl: location.origin });
  const url = URL.createObjectURL(new Blob([ics], { type: 'text/calendar;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `meeting-${toDate(booking.start).toISOString().slice(0, 10)}.ics` });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/** ชื่อบริการประชุมออนไลน์จากลิงก์ (แสดงบนปุ่ม) */
export function meetingLabel(url) {
  let host = '';
  try { host = new URL(url).hostname; } catch { return 'เข้าร่วมประชุมออนไลน์'; }
  if (/teams\.(microsoft|live)\.com$/.test(host)) return 'เข้าร่วมด้วย Microsoft Teams';
  if (/(^|\.)zoom\.(us|com)$/.test(host)) return 'เข้าร่วมด้วย Zoom';
  if (host === 'meet.google.com') return 'เข้าร่วมด้วย Google Meet';
  if (/webex\.com$/.test(host)) return 'เข้าร่วมด้วย Webex';
  return 'เข้าร่วมประชุมออนไลน์';
}
