import { call } from '../firebase.js';
import { esc, toast, withBusy } from '../ui.js';
import { timeOptions, THAI_DAYS } from '../thai-date.js';

const NUM_FIELDS = [
  ['maxAdvanceDays', 'จองล่วงหน้าได้ไม่เกิน', 'วัน', 1, 365],
  ['minDurationMinutes', 'จองขั้นต่ำครั้งละ', 'นาที', 30, 1440, 30],
  ['maxDurationMinutes', 'จองสูงสุดครั้งละ', 'นาที', 30, 1440, 30],
  ['reminderMinutes', 'แจ้งเตือนก่อนเริ่มประชุม', 'นาที', 5, 1440],
  ['checkInOpenMinutesBefore', 'Check-in ได้ก่อนเริ่ม', 'นาที', 0, 120],
  ['checkInGraceMinutes', 'ไม่ Check-in ภายในหลังเริ่ม → ปล่อยห้อง', 'นาที', 5, 120],
  ['maxRecurringOccurrences', 'จองซ้ำได้สูงสุดต่อชุด', 'ครั้ง', 2, 100],
  ['maxRecurringAdvanceDays', 'จองซ้ำล่วงหน้าได้ไม่เกิน', 'วัน', 7, 365],
];

export function render(el, ctx) {
  const s = ctx.settings;
  const times = timeOptions('00:00', '23:30', 30);
  el.innerHTML = `
  <form id="settings" class="stack">
    <section class="glass card fade-in-up">
      <div class="card-header"><div><h2 class="h2">เวลาทำการ</h2><p class="hint">จองได้เฉพาะในวันและเวลาทำการเท่านั้น</p></div></div>
      <div class="grid sm:grid-cols-2 gap-4">
        <div class="field"><label for="bs">เวลาเริ่ม</label><select id="bs" name="businessStart" class="input">${times.map((t) => `<option ${t === s.businessStart ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
        <div class="field"><label for="be">เวลาสิ้นสุด</label><select id="be" name="businessEnd" class="input">${times.map((t) => `<option ${t === s.businessEnd ? 'selected' : ''}>${t}</option>`).join('')}</select></div>
      </div>
      <div class="field mt-4"><span class="label">วันทำการ</span><div class="chips">
        ${THAI_DAYS.map((d, i) => `<label class="chip"><input type="checkbox" name="workingDays" value="${i}" ${s.workingDays.includes(i) ? 'checked' : ''}>${d}</label>`).join('')}
      </div></div>
    </section>

    <section class="glass card fade-in-up d1">
      <div class="card-header"><h2 class="h2">กฎการจอง</h2></div>
      <div class="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        ${NUM_FIELDS.map(([k, label, unit, min, max, step = 1]) => `
          <div class="field"><label for="f-${k}">${label} (${unit})</label>
          <input id="f-${k}" name="${k}" type="number" class="input" min="${min}" max="${max}" step="${step}" value="${esc(s[k])}" required></div>`).join('')}
      </div>
      <div class="stack mt-4" style="gap:.6rem">
        <label class="check"><input type="checkbox" name="checkInRequired" ${s.checkInRequired ? 'checked' : ''}> ต้อง Check-in เมื่อเข้าใช้ห้อง (ถ้าไม่ Check-in ระบบจะปล่อยห้องอัตโนมัติ)</label>
        <label class="check"><input type="checkbox" name="allowUserEditAfterApproval" ${s.allowUserEditAfterApproval ? 'checked' : ''}> ผู้จองแก้ไขการจองที่อนุมัติแล้วได้ (ห้องที่ต้องอนุมัติจะกลับไปรออนุมัติ)</label>
        <label class="check"><input type="checkbox" name="notifyAdminsOnPending" ${s.notifyAdminsOnPending ? 'checked' : ''}> ส่งอีเมลแจ้งผู้ดูแลเมื่อมีการจองรออนุมัติ</label>
      </div>
    </section>
    <div class="row no-print"><button class="btn btn-primary" type="submit">บันทึกกฎการจอง</button>
      <span class="hint">ระบบตรวจกฎทั้งหมดซ้ำที่ Cloud Functions ทุกครั้งที่จอง</span></div>
  </form>`;

  el.querySelector('#settings').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const payload = {
      businessStart: fd.get('businessStart'),
      businessEnd: fd.get('businessEnd'),
      workingDays: fd.getAll('workingDays').map(Number),
      checkInRequired: fd.get('checkInRequired') === 'on',
      allowUserEditAfterApproval: fd.get('allowUserEditAfterApproval') === 'on',
      notifyAdminsOnPending: fd.get('notifyAdminsOnPending') === 'on',
    };
    NUM_FIELDS.forEach(([k]) => { payload[k] = Number(fd.get(k)); });
    if (!payload.workingDays.length) return toast('ต้องเลือกวันทำการอย่างน้อย 1 วัน', 'warning');
    await withBusy(e.submitter, async () => {
      try {
        const res = await call('updateSettings', payload);
        Object.assign(ctx.settings, res.settings);
        toast('บันทึกกฎการจองแล้ว', 'success');
      } catch (err) { toast(err.thai, 'error'); }
    });
  });
}
