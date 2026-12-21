import { poll } from '../data.js';
import { call } from '../api.js';
import { esc, toast, emptyState } from '../ui.js';
import { fmtDateTime, fromInput, toInputDate, addDays } from '../thai-date.js';

const ACTIONS = {
  'company.create': 'สร้างบริษัท', 'company.update': 'แก้ไขข้อมูลบริษัท', 'company.plan': 'เปลี่ยนแพ็กเกจ',
  'member.join': 'เข้าร่วมบริษัท', 'member.update': 'แก้ไขสมาชิก', 'member.remove': 'นำผู้ใช้ออกจากบริษัท',
  'invite.create': 'สร้างคำเชิญ', 'invite.revoke': 'ยกเลิกคำเชิญ',
  'room.create': 'เพิ่มห้อง', 'room.update': 'แก้ไขห้อง', 'room.activate': 'เปิดใช้ห้อง', 'room.deactivate': 'ปิดใช้ห้อง',
  'equipment.create': 'เพิ่มอุปกรณ์', 'equipment.update': 'แก้ไขอุปกรณ์', 'equipment.activate': 'เปิดใช้อุปกรณ์', 'equipment.deactivate': 'ปิดใช้อุปกรณ์',
  'settings.update': 'แก้กฎการจอง',
  'booking.create': 'จองห้อง', 'booking.createSeries': 'จองซ้ำ', 'booking.update': 'แก้ไขการจอง',
  'booking.cancel': 'ยกเลิกการจอง', 'booking.cancelSeries': 'ยกเลิกการจองทั้งชุด',
  'booking.approve': 'อนุมัติ', 'booking.reject': 'ไม่อนุมัติ', 'booking.checkIn': 'Check-in',
  'booking.released': 'ปล่อยห้อง (ไม่ Check-in)', 'booking.expired': 'หมดเวลาอนุมัติ',
};

function summary(log) {
  const d = log.detail || {};
  const parts = [d.title, d.roomName, d.name, d.companyName, d.email, d.role && `บทบาท: ${d.role}`, d.count > 1 && `${d.count} รายการ`, d.reason && `เหตุผล: ${d.reason}`];
  if (log.action === 'settings.update') parts.push(Object.keys(d).join(', '));
  return parts.filter(Boolean).join(' · ');
}

export function render(el, ctx) {
  let logs = [];
  let unsub = null;
  el.innerHTML = `
  <section class="glass card fade-in-up">
    <div class="card-header">
      <div><h2 class="h2">ประวัติการใช้งาน (Audit Log)</h2><p class="hint">บันทึกทุกการเปลี่ยนแปลงในบริษัท แสดงล่าสุด 300 รายการต่อช่วงวันที่</p></div>
      <div class="row">
        <label class="field" style="gap:.1rem"><span class="hint">ถึงวันที่</span><input type="date" id="to" class="input" value="${toInputDate(new Date())}"></label>
        <label class="field" style="gap:.1rem"><span class="hint">ประเภท</span><select id="type" class="input"><option value="">ทั้งหมด</option>
          <option value="booking">การจอง</option><option value="room">ห้อง/อุปกรณ์</option><option value="member">สมาชิก/คำเชิญ</option><option value="settings">ตั้งค่า/บริษัท</option></select></label>
      </div>
    </div>
    <div id="list"></div>
  </section>`;
  const list = el.querySelector('#list');
  const typeSel = el.querySelector('#type');

  const groups = { booking: ['booking.'], room: ['room.', 'equipment.'], member: ['member.', 'invite.'], settings: ['settings.', 'company.'] };
  const draw = () => {
    const g = groups[typeSel.value];
    const rows = g ? logs.filter((l) => g.some((p) => l.action.startsWith(p))) : logs;
    list.innerHTML = rows.length ? `<div class="table-wrap"><table class="table">
      <thead><tr><th>เวลา</th><th>ผู้ทำรายการ</th><th>การกระทำ</th><th>รายละเอียด</th></tr></thead>
      <tbody>${rows.map((l) => `<tr>
        <td class="whitespace-nowrap hint">${l.at ? esc(fmtDateTime(l.at)) : '-'}</td>
        <td>${esc(l.actorName || l.actorEmail || l.actorUid)}</td>
        <td><span class="chip">${esc(ACTIONS[l.action] || l.action)}</span></td>
        <td class="hint">${esc(summary(l))}</td></tr>`).join('')}</tbody></table></div>` : emptyState('ไม่มีรายการในช่วงนี้');
  };

  const subscribe = () => {
    unsub?.();
    const to = el.querySelector('#to').value;
    const end = to ? addDays(fromInput(to, '00:00'), 1) : addDays(new Date(), 1);
    unsub = poll(async () => (await call('listAudit', { before: end.getTime(), group: typeSel.value })).logs,
      (rows) => { logs = rows; draw(); }, { interval: 60_000, onError: () => toast('โหลดประวัติไม่สำเร็จ', 'error') });
  };
  el.querySelector('#to').addEventListener('change', subscribe);
  typeSel.addEventListener('change', subscribe);
  subscribe();
  return () => unsub?.();
}
