// หน้าจอสถานะหน้าห้อง (แท็บเล็ตติดผนัง) — /display#<token>
// อ่านอย่างเดียว ไม่ต้องล็อกอิน: โทเคนอยู่หลังเครื่องหมาย # จึงไม่ถูกส่งไปกับ URL/ไม่ติดใน log ของเซิร์ฟเวอร์
import { esc } from '../ui.js';
import { mascot, icon, renderIcons, ICONS8_CREDIT } from '../icons.js';
import { fmtTime, fmtDateLong, bkkParts } from '../thai-date.js';

const root = document.getElementById('display');
const token = location.hash.replace(/^#/, '').trim();
const POLL_MS = 30_000;
let data = null;
let offline = false;
let qrSvgs = null;
let wakeLock = null;

const minutesBetween = (a, b) => Math.max(0, Math.round((b - a) / 60_000));
const hm = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

function fatal(title, detail) {
  root.innerHTML = `<div class="dsp-error"><div class="glass card stack" style="align-items:center;max-width:520px">
    <div style="width:140px">${mascot('sad')}</div><h1 class="h1">${esc(title)}</h1><p class="muted">${esc(detail)}</p></div></div>`;
}

async function load() {
  try {
    const res = await fetch('/api/display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'fetch' },
      body: JSON.stringify({ token }),
      cache: 'no-store',
    });
    const body = await res.json().catch(() => ({}));
    if (res.status === 404 || body.error?.status === 'not-found') {
      data = null;
      return fatal('หน้าจอนี้ใช้งานไม่ได้', body.error?.message || 'ลิงก์ไม่ถูกต้อง — ขอลิงก์ใหม่จากผู้ดูแลระบบ');
    }
    if (!res.ok) throw new Error(body.error?.message || `HTTP ${res.status}`);
    data = body.result;
    data.clientOffset = data.now - Date.now(); // ใช้เวลาของเซิร์ฟเวอร์ ไม่พึ่งนาฬิกาแท็บเล็ต
    offline = false;
  } catch {
    offline = true;
  }
  draw();
}

async function buildQrs() {
  if (qrSvgs || !data) return;
  const { default: qrcode } = await import('../vendor/qrcode.mjs');
  const make = (url) => { const q = qrcode(0, 'M'); q.addData(url); q.make(); return q.createSvgTag({ cellSize: 5, margin: 1, scalable: true }); };
  qrSvgs = { checkIn: make(data.links.checkIn), book: make(data.links.book) };
}

function state(nowMs) {
  const list = data.bookings;
  const p = bkkParts(new Date(nowMs));
  const minute = p.hh * 60 + p.mm;
  const working = data.hours.workingDays.includes(p.dow) && minute >= hm(data.hours.start) && minute < hm(data.hours.end);
  const current = list.find((b) => b.status === 'approved' && b.start <= nowMs && b.end > nowMs);
  const next = list.find((b) => b.start > nowMs);
  if (current) {
    const waiting = data.checkInRequired && !current.checkedIn && current.checkInDeadline && nowMs <= current.checkInDeadline;
    return { kind: waiting ? 'checkin' : 'busy', current, next };
  }
  if (next && next.start - nowMs <= 15 * 60_000) return { kind: 'soon', next };
  if (!working) return { kind: 'closed', next };
  return { kind: 'free', next };
}

function statusHtml(st, nowMs) {
  const { current, next } = st;
  const until = next ? `ว่างถึง ${fmtTime(next.start)} น.` : 'ว่างตลอดวันนี้';
  switch (st.kind) {
    case 'busy': return { label: 'กำลังประชุม', mood: 'wow', body: `<div class="title">${esc(current.title)}</div>
      <div class="sub">${fmtTime(current.start)}–${fmtTime(current.end)} น. · ${esc(current.userName)}</div>
      <div class="sub">เหลืออีก ${minutesBetween(nowMs, current.end)} นาที</div>` };
    case 'checkin': return { label: 'รอ Check-in', mood: 'wait', body: `<div class="title">${esc(current.title)}</div>
      <div class="sub">${fmtTime(current.start)}–${fmtTime(current.end)} น. · ${esc(current.userName)}</div>
      <div class="sub">สแกน QR ด้านล่างเพื่อ Check-in ภายใน ${fmtTime(current.checkInDeadline)} น. ไม่งั้นระบบจะปล่อยห้อง</div>` };
    case 'soon': return { label: 'ใกล้เริ่มประชุม', mood: 'wait', body: `<div class="title">${esc(next.title)}</div>
      <div class="sub">เริ่ม ${fmtTime(next.start)} น. (อีก ${minutesBetween(nowMs, next.start)} นาที)${next.status === 'pending' ? ' · รออนุมัติ' : ''}</div>` };
    case 'closed': return { label: 'นอกเวลาทำการ', mood: 'sleep', body: `<div class="sub">เวลาทำการ ${esc(data.hours.start)}–${esc(data.hours.end)} น.</div>${next ? `<div class="sub">ประชุมถัดไป ${fmtTime(next.start)} น. ${esc(next.title)}</div>` : ''}` };
    default: return { label: 'ว่าง', mood: 'happy', body: `<div class="title">${until}</div>${next ? `<div class="sub">ถัดไป: ${esc(next.title)}</div>` : '<div class="sub">สแกน QR ด้านล่างเพื่อจองห้องนี้ได้เลย</div>'}` };
  }
}

function timeline(nowMs) {
  const p = bkkParts(new Date(nowMs));
  const startMin = hm(data.hours.start);
  const endMin = hm(data.hours.end);
  const span = endMin - startMin;
  const pos = (ms) => { const q = bkkParts(new Date(ms)); return Math.min(100, Math.max(0, ((q.hh * 60 + q.mm - startMin) / span) * 100)); };
  const blocks = data.bookings.map((b) => `<div class="blk ${b.status === 'pending' ? 'pending' : ''}" style="left:${pos(b.start)}%;width:${Math.max(0.8, pos(b.end) - pos(b.start))}%"></div>`).join('');
  const nowMin = p.hh * 60 + p.mm;
  const mark = nowMin >= startMin && nowMin <= endMin ? `<div class="nowmark" style="left:${pos(nowMs)}%"></div>` : '';
  const hours = [];
  for (let h = Math.ceil(startMin / 60); h * 60 <= endMin; h += 2) hours.push(`<span>${String(h).padStart(2, '0')}:00</span>`);
  return `<div><div class="dsp-line" aria-hidden="true">${blocks}${mark}</div><div class="dsp-hours">${hours.join('')}</div></div>`;
}

async function draw() {
  if (!data) return;
  await buildQrs();
  const nowMs = Date.now() + (data.clientOffset || 0);
  const st = state(nowMs);
  const s = statusHtml(st, nowMs);
  const upcoming = data.bookings.filter((b) => b.end > nowMs).slice(0, 6);
  root.innerHTML = `<div class="dsp">
    <header class="dsp-top">
      <div style="width:6px;align-self:stretch;border-radius:6px;background:${esc(data.room.color || '#2563eb')}"></div>
      <div><div class="room">${esc(data.room.name)}</div>
        <div class="meta">${data.room.location ? `${esc(data.room.location)} · ` : ''}${esc(data.room.capacity)} ที่นั่ง · ${esc(data.company.name)}</div></div>
      <div class="dsp-clock"><div class="t" id="clk">${fmtTime(nowMs)}</div><div class="meta">${esc(fmtDateLong(nowMs))}</div></div>
    </header>
    <section class="dsp-main">
      <div class="dsp-status ${st.kind}">
        <div class="label">${s.label}</div>${s.body}
        <div class="mascot">${mascot(s.mood)}</div>
      </div>
      <div class="dsp-side glass card" style="padding:1rem">
        <div><div class="label" style="margin-bottom:.4rem">ตารางวันนี้</div>${timeline(nowMs)}</div>
        <div class="dsp-list">${upcoming.length ? upcoming.map((b) => `<div class="dsp-item ${st.current?.id === b.id ? 'now' : ''}">
          <span class="tm">${fmtTime(b.start)}–${fmtTime(b.end)}</span><span class="tt">${esc(b.title)}</span>
          <span class="who">${esc(b.userName)}${b.status === 'pending' ? ' · รออนุมัติ' : ''}${b.checkedIn ? ' · Check-in แล้ว' : ''}</span></div>`).join('')
          : '<p class="muted" style="margin:.5rem 0">ไม่มีการจองที่เหลือวันนี้</p>'}</div>
      </div>
    </section>
    <footer class="dsp-bottom">
      <div class="dsp-qr">${qrSvgs.checkIn}<div><strong>สแกนเพื่อ Check-in</strong><span class="hint">ใช้กล้องมือถือ</span></div></div>
      <div class="dsp-qr">${qrSvgs.book}<div><strong>สแกนเพื่อจองห้องนี้</strong><span class="hint">จองด้วยบัญชีของคุณ</span></div></div>
      <div class="dsp-tools">
        ${offline ? '<span class="dsp-offline">⚠ เชื่อมต่อไม่ได้ — แสดงข้อมูลล่าสุด</span>' : ''}
        ${ICONS8_CREDIT}
        <button class="btn btn-sm" id="fs" title="เต็มจอ">${icon('maximize')}เต็มจอ</button>
      </div>
    </footer>
  </div>`;
  renderIcons(root);
  root.querySelector('#fs').addEventListener('click', toggleFullscreen);
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch { /* บางเบราว์เซอร์ไม่รองรับ */ }
  keepAwake();
}

/** กันจอดับ (Screen Wake Lock) — ต้องเปิดผ่าน HTTPS และบางเครื่องต้องแตะจอก่อน */
async function keepAwake() {
  try {
    if ('wakeLock' in navigator && !wakeLock) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => { wakeLock = null; });
    }
  } catch { /* ignore */ }
}

if (!token) {
  fatal('ลิงก์หน้าจอไม่ครบ', 'เปิดลิงก์เต็มที่ได้จากเมนู ห้องประชุม → หน้าจอ');
} else {
  await load();
  keepAwake();
  setInterval(() => { if (!document.hidden) load(); }, POLL_MS);
  setInterval(() => { if (data && !document.hidden) draw(); }, 15_000);
  setInterval(() => { const c = document.getElementById('clk'); if (c && data) c.textContent = fmtTime(Date.now() + (data.clientOffset || 0)); }, 1000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { load(); keepAwake(); } });
  document.addEventListener('click', keepAwake, { once: true });
  // โหลดหน้าใหม่ตอนตี 3 ทุกวัน เพื่อรับเวอร์ชันล่าสุดของระบบ
  setInterval(() => { const p = bkkParts(new Date()); if (p.hh === 3 && p.mm === 0) location.reload(); }, 60_000);
}
