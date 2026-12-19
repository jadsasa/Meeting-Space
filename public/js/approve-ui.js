// ขั้นตอนอนุมัติ/ไม่อนุมัติ (ใช้จากหน้าอนุมัติ และจากปฏิทินสำหรับ Admin)
import { call } from './firebase.js';
import { toast, confirmDialog, openModal } from './ui.js';
import { fmtRange } from './thai-date.js';

function askScope(b, approve) {
  if (!b.recurrenceId) return Promise.resolve('single');
  return new Promise((resolve) => {
    let done = false;
    const { el, close } = openModal({
      title: approve ? 'อนุมัติการจองซ้ำ' : 'ไม่อนุมัติการจองซ้ำ',
      body: '<p style="margin:0">ต้องการดำเนินการเฉพาะครั้งนี้ หรือทุกครั้งที่รออนุมัติในชุดนี้?</p>',
      footer: '<button class="btn" data-scope="single">เฉพาะครั้งนี้</button><button class="btn btn-primary" data-scope="series">ทั้งชุด</button>',
      onClose: () => { if (!done) resolve(null); },
    });
    el.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-scope]');
      if (btn) { done = true; close(); resolve(btn.dataset.scope); }
    });
  });
}

/** @returns {Promise<boolean>} true ถ้าดำเนินการสำเร็จ */
export async function approveFlow(b, approve) {
  const scope = await askScope(b, approve);
  if (!scope) return false;
  let reason = '';
  if (approve) {
    const ok = await confirmDialog({ title: 'อนุมัติการจอง', message: `อนุมัติ "${b.title}"\n${b.roomName} · ${fmtRange(b.start, b.end)}\nผู้จอง: ${b.userName}`, confirmText: 'อนุมัติ' });
    if (!ok) return false;
  } else {
    const res = await confirmDialog({ title: 'ไม่อนุมัติการจอง', message: `ไม่อนุมัติ "${b.title}" ของ ${b.userName}?`, confirmText: 'ไม่อนุมัติ', danger: true, input: { label: 'เหตุผล (จำเป็น — ผู้จองจะได้รับแจ้ง)', placeholder: 'เช่น ห้องถูกใช้จัดกิจกรรมของบริษัท' } });
    if (!res) return false;
    if (!res.value) { toast('กรุณาระบุเหตุผลที่ไม่อนุมัติ', 'warning'); return false; }
    reason = res.value;
  }
  try {
    const r = await call('approveBooking', { bookingId: b.id, approve, scope, reason });
    toast(`${approve ? 'อนุมัติ' : 'ไม่อนุมัติ'}แล้ว${r.count > 1 ? ` ${r.count} รายการ` : ''}`, 'success');
    return true;
  } catch (err) {
    toast(err.thai, 'error');
    return false;
  }
}
