// หน้า Check-in ผ่าน QR Code ที่ติดหน้าห้องประชุม: /checkin?room=<roomId>
import '../pwa.js';
import { call } from '../api.js';
import { currentUser } from '../session.js';
import { esc, toast, withBusy } from '../ui.js';
import { mascot, icon, renderIcons } from '../icons.js';
import { fmtTime, fmtDateLong } from '../thai-date.js';

const box = document.getElementById('checkin');
const roomId = new URLSearchParams(location.search).get('room') || '';

function showError(title, detail = '') {
  box.innerHTML = `<div class="stack text-center" style="align-items:center">${mascot('sad', 'mascot')}<h1 class="h2">${esc(title)}</h1>${detail ? `<p class="muted">${esc(detail)}</p>` : ''}</div>`;
}

const me = await currentUser().catch(() => null);
if (!roomId) {
  showError('QR Code ไม่ถูกต้อง', 'ไม่พบรหัสห้องในลิงก์ — ขอ QR Code ใหม่จากผู้ดูแลระบบ');
} else if (!me) {
  location.replace(`/?next=${encodeURIComponent(`/checkin?room=${roomId}`)}`);
} else if (!me.member) {
  showError('บัญชีนี้ยังไม่ได้อยู่ในบริษัทใด', 'เข้าร่วมบริษัทด้วยโค้ดเชิญก่อน แล้วสแกนอีกครั้ง');
} else {
  await load();
  setInterval(() => { if (!document.hidden) load(true); }, 30_000);
}

async function load(quiet = false) {
  let s;
  try {
    s = await call('getRoomStatus', { roomId });
  } catch (err) {
    if (!quiet) showError('เปิดข้อมูลห้องไม่สำเร็จ', err.thai);
    return;
  }
  const now = Date.now();
  const current = s.today.find((b) => b.start <= now && b.end > now && b.status === 'approved');
  const upcoming = s.today.filter((b) => b.start > now);
  const status = current
    ? `<span class="badge pending">กำลังใช้งาน</span><div class="mt-2"><strong>${esc(current.title)}</strong><div class="hint">${esc(fmtTime(current.start))}–${esc(fmtTime(current.end))} น. · ${esc(current.userName)}</div></div>`
    : `<span class="badge free">ว่างตอนนี้</span>`;

  box.innerHTML = `
    <div class="stack" style="gap:1rem">
      <div class="text-center">
        <div style="width:84px;margin:0 auto">${mascot(s.checkIn ? 'happy' : /ยังไม่ถึงเวลา|รอผู้ดูแล/.test(s.message) ? 'wait' : s.message.includes('แล้ว') ? 'party' : 'sleep')}</div>
        <div class="hint mt-2">${esc(fmtDateLong(now))}</div>
        <h1 class="h1" style="border-bottom:4px solid ${esc(s.room.color)};display:inline-block;padding-bottom:.2rem">${esc(s.room.name)}</h1>
        ${s.room.location ? `<div class="hint">${icon('map-pin', 'style="width:14px;display:inline;vertical-align:-2px"')} ${esc(s.room.location)}</div>` : ''}
      </div>
      <div class="glass card text-center" style="padding:1rem">${status}</div>
      ${s.checkIn ? `
        <button class="btn btn-success w-full" id="do-checkin" style="min-height:64px;font-size:1.15rem">${icon('check')}Check-in: ${esc(s.checkIn.title)}</button>
        <p class="hint text-center" style="margin:0">${esc(fmtTime(s.checkIn.start))}–${esc(fmtTime(s.checkIn.end))} น.${s.checkIn.mine ? '' : ` · ผู้จอง ${esc(s.checkIn.userName)}`} · Check-in ได้ถึง ${esc(fmtTime(s.checkIn.deadline))} น.</p>`
        : `<p class="text-center muted" style="margin:0">${esc(s.message)}</p>`}
      ${upcoming.length ? `<div><div class="label mb-2">ถัดไปวันนี้</div><div class="stack" style="gap:.4rem">${upcoming.slice(0, 5).map((b) => `
        <div class="row" style="justify-content:space-between;gap:.5rem"><span>${esc(fmtTime(b.start))}–${esc(fmtTime(b.end))} <strong>${esc(b.title)}</strong></span>
        <span class="hint">${b.status === 'pending' ? 'รออนุมัติ' : esc(b.userName)}</span></div>`).join('')}</div></div>` : ''}
    </div>`;
  renderIcons(box);

  box.querySelector('#do-checkin')?.addEventListener('click', async (e) => {
    await withBusy(e.currentTarget, async () => {
      try {
        await call('checkInBooking', { bookingId: s.checkIn.id });
        box.innerHTML = `<div class="stack text-center" style="align-items:center"><div style="width:120px">${mascot('party')}</div>
          <h1 class="h1">Check-in เรียบร้อย</h1><p class="muted">${esc(s.checkIn.title)} · ${esc(s.room.name)}<br>ขอให้ประชุมราบรื่นครับ</p></div>`;
        toast('Check-in เรียบร้อย', 'success');
      } catch (err) {
        toast(err.thai, 'error');
        load(true);
      }
    });
  });
}
