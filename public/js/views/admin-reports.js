// Module 6: รายงาน — อัตราการใช้ห้อง ผู้จองสูงสุด ช่วงเวลายอดนิยม + Export Excel/PDF
import { companyCol, query, where, orderBy, limit, getDocs, Timestamp, getAggregateFromServer, getCountFromServer, sum, count, listOnce } from '../data.js';
import { esc, toast, withBusy, loadScript, STATUS_TEXT, emptyState } from '../ui.js';
import { icon, renderIcons } from '../icons.js';
import { fmtDate, fmtDateTime, fmtDayMonth, fmtTime, toInputDate, fromInput, addDays, bkkParts, bkkDate, toDate, THAI_DAYS } from '../thai-date.js';
import { buildReportPdf, PDF_FONTS } from '../report-pdf.js';

const USED = ['approved', 'completed'];
const LOST = ['cancelled', 'released', 'rejected', 'expired'];
const MAX_ROWS = 5000;
const EXCELJS = 'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js';
const PDFMAKE = 'https://cdn.jsdelivr.net/npm/pdfmake@0.2.23/build/pdfmake.min.js';

const toMin = (s) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };
const hours = (min) => (min / 60).toFixed(1);
const pct = (x) => `${(x * 100).toFixed(1)}%`;

function workingDaysBetween(from, to, workingDays) {
  let n = 0;
  for (let d = from; d < to; d = addDays(d, 1)) if (workingDays.includes(bkkParts(d).dow)) n++;
  return n;
}

export function render(el, ctx) {
  const now = new Date();
  const p = bkkParts(now);
  const monthStart = bkkDate(p.y, p.m, 1);
  const monthEnd = addDays(bkkDate(p.m === 12 ? p.y + 1 : p.y, p.m === 12 ? 1 : p.m + 1, 1), -1);
  let report = null;

  el.innerHTML = `
  <section class="glass card fade-in-up no-print">
    <form id="filters" class="row" style="align-items:flex-end">
      <div class="field"><label for="from">ตั้งแต่วันที่</label><input id="from" type="date" class="input" value="${toInputDate(monthStart)}" required></div>
      <div class="field"><label for="to">ถึงวันที่</label><input id="to" type="date" class="input" value="${toInputDate(monthEnd)}" required></div>
      <div class="field"><label for="preset">ช่วงด่วน</label><select id="preset" class="input">
        <option value="">— เลือก —</option><option value="7">7 วันล่าสุด</option><option value="30">30 วันล่าสุด</option><option value="month">เดือนนี้</option><option value="last-month">เดือนที่แล้ว</option><option value="year">ปีนี้</option></select></div>
      <button class="btn btn-primary" type="submit">${icon('search')}ดูรายงาน</button>
      <span class="spacer"></span>
      <button class="btn" type="button" id="xlsx" disabled>${icon('file-spreadsheet')}Excel</button>
      <button class="btn" type="button" id="pdf" disabled>${icon('file-text')}PDF</button>
    </form>
  </section>
  <div id="out" class="stack"></div>`;
  renderIcons(el);
  const out = el.querySelector('#out');
  const form = el.querySelector('#filters');

  el.querySelector('#preset').addEventListener('change', (e) => {
    const v = e.target.value;
    let from, to;
    if (v === '7' || v === '30') { to = now; from = addDays(now, -Number(v) + 1); }
    if (v === 'month') { from = monthStart; to = monthEnd; }
    if (v === 'last-month') {
      const lm = p.m === 1 ? { y: p.y - 1, m: 12 } : { y: p.y, m: p.m - 1 };
      from = bkkDate(lm.y, lm.m, 1); to = addDays(monthStart, -1);
    }
    if (v === 'year') { from = bkkDate(p.y, 1, 1); to = bkkDate(p.y, 12, 31); }
    if (from) { form.from.value = toInputDate(from); form.to.value = toInputDate(to); run(); }
  });

  async function run() {
    const fromD = fromInput(form.from.value, '00:00');
    const toD = addDays(fromInput(form.to.value, '00:00'), 1);
    if (!(toD > fromD)) return toast('ช่วงวันที่ไม่ถูกต้อง', 'warning');
    if (toD - fromD > 400 * 86_400_000) return toast('เลือกช่วงได้ไม่เกิน 400 วัน', 'warning');
    out.innerHTML = '<div class="glass card"><div class="skeleton" style="height:240px"></div></div>';
    el.querySelector('#xlsx').disabled = true;
    el.querySelector('#pdf').disabled = true;

    try {
      const bookingsCol = companyCol(ctx.companyId, 'bookings');
      const inRange = [where('start', '>=', Timestamp.fromDate(fromD)), where('start', '<', Timestamp.fromDate(toD))];
      const rooms = (await listOnce(ctx.companyId, 'rooms')).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || a.name.localeCompare(b.name, 'th'));

      // Aggregation queries (นับ/รวมที่ฝั่ง server ไม่ต้องดึงเอกสาร)
      const [totalAgg, lostCount, pendingCount, perRoom, listSnap] = await Promise.all([
        getAggregateFromServer(query(bookingsCol, where('status', 'in', USED), ...inRange), { n: count(), minutes: sum('durationMinutes') }),
        getCountFromServer(query(bookingsCol, where('status', 'in', LOST), ...inRange)),
        getCountFromServer(query(bookingsCol, where('status', '==', 'pending'), ...inRange)),
        Promise.all(rooms.map((r) => getAggregateFromServer(query(bookingsCol, where('roomId', '==', r.id), where('status', 'in', USED), ...inRange), { n: count(), minutes: sum('durationMinutes') }))),
        getDocs(query(bookingsCol, ...inRange, orderBy('start'), limit(MAX_ROWS))),
      ]);

      const all = listSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
      const used = all.filter((b) => USED.includes(b.status));
      const s = ctx.settings;
      const dayMinutes = toMin(s.businessEnd) - toMin(s.businessStart);
      const days = workingDaysBetween(fromD, toD, s.workingDays);
      const capacityMinutes = days * dayMinutes;

      const roomRows = rooms.map((r, i) => {
        const a = perRoom[i].data();
        const minutes = a.minutes || 0;
        return { id: r.id, name: r.name + (r.active === false ? ' (ปิดใช้งาน)' : ''), bookings: a.n, minutes, utilization: capacityMinutes ? minutes / capacityMinutes : 0, color: r.color };
      }).filter((r) => r.bookings || !r.name.includes('(ปิดใช้งาน)'));

      const byUser = new Map();
      for (const b of used) {
        const u = byUser.get(b.userId) || { name: b.userName, email: b.userEmail, bookings: 0, minutes: 0 };
        u.bookings++; u.minutes += b.durationMinutes || 0;
        byUser.set(b.userId, u);
      }
      const topBookers = [...byUser.values()].sort((a, b) => b.bookings - a.bookings || b.minutes - a.minutes).slice(0, 10);

      // ความนิยมรายชั่วโมง (นับทุกชั่วโมงที่ห้องถูกใช้) และ ตาราง วัน × ชั่วโมง
      const startH = Math.floor(toMin(s.businessStart) / 60);
      const endH = Math.ceil(toMin(s.businessEnd) / 60);
      const hourCounts = Array.from({ length: endH - startH }, () => 0);
      const heat = Array.from({ length: 7 }, () => Array.from({ length: endH - startH }, () => 0));
      for (const b of used) {
        const st = toDate(b.start).getTime();
        for (let t = st; t < toDate(b.end).getTime(); t += 30 * 60_000) {
          const bp = bkkParts(new Date(t));
          const idx = bp.hh - startH;
          if (idx >= 0 && idx < hourCounts.length) { hourCounts[idx] += 0.5; heat[bp.dow][idx] += 0.5; }
        }
      }
      const popularHours = hourCounts.map((c, i) => ({ label: `${String(startH + i).padStart(2, '0')}:00 น.`, count: Math.round(c * 10) / 10 }));

      const t = totalAgg.data();
      report = {
        from: fromD, to: addDays(toD, -1), truncated: listSnap.size >= MAX_ROWS,
        totals: { used: t.n, minutes: t.minutes || 0, lost: lostCount.data().count, pending: pendingCount.data().count, avgUtil: capacityMinutes && rooms.length ? (t.minutes || 0) / (capacityMinutes * Math.max(1, roomRows.filter((r) => !r.name.includes('(ปิดใช้งาน)')).length)) : 0, days },
        rooms: roomRows, topBookers, popularHours, heat, startH, all,
      };
      draw();
      el.querySelector('#xlsx').disabled = false;
      el.querySelector('#pdf').disabled = false;
    } catch (err) {
      console.error(err);
      out.innerHTML = `<div class="glass card">${emptyState('สร้างรายงานไม่สำเร็จ', err.code === 'failed-precondition' ? 'กำลังสร้างดัชนีฐานข้อมูล กรุณารอสักครู่แล้วลองใหม่' : 'กรุณาลองใหม่อีกครั้ง')}</div>`;
    }
  }

  function draw() {
    const r = report;
    const maxRoom = Math.max(1, ...r.rooms.map((x) => x.utilization));
    const maxHour = Math.max(1, ...r.popularHours.map((h) => h.count));
    const maxHeat = Math.max(1, ...r.heat.flat());
    const workDays = ctx.settings.workingDays;
    out.innerHTML = `
    <div class="grid-auto">
      ${[['การจองที่ใช้งาน', r.totals.used, 'calendar-check'], ['ชั่วโมงรวม', hours(r.totals.minutes), 'clock'], ['อัตราการใช้เฉลี่ย', pct(r.totals.avgUtil), 'chart-column'], ['ยกเลิก / ไม่มา / ไม่อนุมัติ', r.totals.lost, 'ban']]
        .map(([label, value, ic], i) => `<div class="glass stat fade-in-up d${i}"><span class="row hint" style="gap:.4rem">${icon(ic, 'style="width:16px"')}${label}</span><span class="value">${esc(value)}</span></div>`).join('')}
    </div>
    ${r.truncated ? `<p class="hint" style="color:var(--warning)">ข้อมูลรายการจองมากกว่า ${MAX_ROWS} รายการ — ผู้จองสูงสุดและช่วงเวลายอดนิยมคำนวณจาก ${MAX_ROWS} รายการแรก (ยอดรวมและอัตราการใช้ห้องยังถูกต้อง)</p>` : ''}
    <section class="glass card fade-in-up">
      <div class="card-header"><h2 class="h3">อัตราการใช้ห้อง</h2><span class="hint">เทียบกับเวลาทำการ ${r.totals.days} วัน × ${ctx.settings.businessStart}–${ctx.settings.businessEnd} น.</span></div>
      ${r.rooms.length ? `<div class="bars">${r.rooms.map((x) => `<div class="bar-row"><span>${esc(x.name)}</span><div class="bar-track"><div class="bar-fill" style="width:${(x.utilization / maxRoom) * 100}%"></div></div><span class="text-right">${pct(x.utilization)}</span></div>
        <div class="hint" style="margin:-.35rem 0 .2rem">${x.bookings} ครั้ง · ${hours(x.minutes)} ชม.</div>`).join('')}</div>` : '<p class="hint">ยังไม่มีห้อง</p>'}
    </section>
    <div class="grid gap-5 lg:grid-cols-2">
      <section class="glass card fade-in-up">
        <div class="card-header"><h2 class="h3">ผู้จองสูงสุด</h2></div>
        ${r.topBookers.length ? `<div class="table-wrap"><table class="table"><thead><tr><th>#</th><th>ผู้จอง</th><th class="text-right">ครั้ง</th><th class="text-right">ชม.</th></tr></thead>
          <tbody>${r.topBookers.map((u, i) => `<tr><td>${i + 1}</td><td>${esc(u.name)}<div class="hint">${esc(u.email)}</div></td><td class="text-right">${u.bookings}</td><td class="text-right">${hours(u.minutes)}</td></tr>`).join('')}</tbody></table></div>` : '<p class="hint">ไม่มีข้อมูล</p>'}
      </section>
      <section class="glass card fade-in-up d1">
        <div class="card-header"><h2 class="h3">ช่วงเวลายอดนิยม</h2><span class="hint">ชั่วโมงที่ห้องถูกใช้รวม</span></div>
        <div class="bars">${r.popularHours.map((h) => `<div class="bar-row"><span>${h.label}</span><div class="bar-track"><div class="bar-fill" style="width:${(h.count / maxHour) * 100}%"></div></div><span class="text-right">${h.count}</span></div>`).join('')}</div>
      </section>
    </div>
    <section class="glass card fade-in-up">
      <div class="card-header"><h2 class="h3">ความหนาแน่น วัน × ชั่วโมง</h2></div>
      <div class="table-wrap"><div class="heat" style="--cols:${r.popularHours.length};min-width:560px">
        <div></div>${r.popularHours.map((h) => `<div class="hint">${h.label.slice(0, 2)}</div>`).join('')}
        ${workDays.map((d) => `<div class="hint">${THAI_DAYS[d].slice(0, 3)}</div>${r.heat[d].map((v) => `<div class="cell" style="--v:${(v / maxHeat).toFixed(2)}" title="${v} ชม.">${v ? v : ''}</div>`).join('')}`).join('')}
      </div></div>
    </section>
    <section class="glass card fade-in-up">
      <div class="card-header"><h2 class="h3">รายการจอง (${r.all.length})</h2><span class="hint">${esc(fmtDate(r.from))} – ${esc(fmtDate(r.to))}</span></div>
      ${r.all.length ? `<div class="table-wrap" style="max-height:480px"><table class="table"><thead><tr><th>วันที่</th><th>เวลา</th><th>ห้อง</th><th>หัวข้อ</th><th>ผู้จอง</th><th>สถานะ</th></tr></thead>
        <tbody>${r.all.map((b) => `<tr><td class="whitespace-nowrap">${esc(fmtDayMonth(b.start))}</td><td class="whitespace-nowrap">${esc(fmtTime(b.start))}–${esc(fmtTime(b.end))}</td><td>${esc(b.roomName)}</td><td>${esc(b.title)}</td><td>${esc(b.userName)}</td><td><span class="badge ${esc(b.status)}">${esc(STATUS_TEXT[b.status] || b.status)}</span></td></tr>`).join('')}</tbody></table></div>` : emptyState('ไม่มีการจองในช่วงนี้')}
    </section>`;
    renderIcons(out);
  }

  const periodText = () => `${fmtDate(report.from)} – ${fmtDate(report.to)}`;
  const fileBase = () => `รายงานห้องประชุม_${toInputDate(report.from)}_${toInputDate(report.to)}`;
  const download = (blob, name) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  };

  el.querySelector('#xlsx').addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
    try {
      await loadScript(EXCELJS);
      const r = report;
      const wb = new window.ExcelJS.Workbook();
      wb.creator = ctx.company.name;
      wb.created = new Date();
      const font = { name: 'Sarabun', size: 12 };
      const headerFill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E3A8A' } };
      const addSheet = (name, columns, rows) => {
        const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
        ws.columns = columns;
        rows.forEach((row) => ws.addRow(row));
        ws.eachRow((row, i) => row.eachCell((c) => {
          c.font = i === 1 ? { ...font, bold: true, color: { argb: 'FFFFFFFF' } } : font;
          if (i === 1) c.fill = headerFill;
          c.alignment = { vertical: 'top', wrapText: true };
        }));
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: columns.length } };
        return ws;
      };

      const summarySheet = wb.addWorksheet('สรุป');
      summarySheet.columns = [{ width: 34 }, { width: 40 }];
      [['รายงานการใช้ห้องประชุม', ctx.company.name], ['ช่วงเวลา', periodText()], ['วันทำการในช่วง', `${r.totals.days} วัน (${ctx.settings.businessStart}–${ctx.settings.businessEnd} น.)`],
        ['การจองที่ใช้งาน (ครั้ง)', r.totals.used], ['ชั่วโมงรวม', Number(hours(r.totals.minutes))], ['อัตราการใช้เฉลี่ย', r.totals.avgUtil],
        ['ยกเลิก / ไม่มา / ไม่อนุมัติ (ครั้ง)', r.totals.lost], ['รออนุมัติ (ครั้ง)', r.totals.pending], ['สร้างเมื่อ', fmtDateTime(new Date())]]
        .forEach((row) => summarySheet.addRow(row));
      summarySheet.eachRow((row, i) => row.eachCell((c) => { c.font = { ...font, bold: i === 1 || c.col === 1, size: i === 1 ? 14 : 12 }; }));
      summarySheet.getCell('B6').numFmt = '0.0%';

      addSheet('การใช้ห้อง', [{ header: 'ห้อง', width: 34 }, { header: 'จำนวนครั้ง', width: 14 }, { header: 'ชั่วโมง', width: 12 }, { header: 'อัตราการใช้', width: 14 }],
        r.rooms.map((x) => [x.name, x.bookings, Number(hours(x.minutes)), x.utilization])).getColumn(4).numFmt = '0.0%';
      addSheet('ผู้จองสูงสุด', [{ header: 'อันดับ', width: 8 }, { header: 'ชื่อ', width: 30 }, { header: 'อีเมล', width: 32 }, { header: 'จำนวนครั้ง', width: 12 }, { header: 'ชั่วโมง', width: 10 }],
        r.topBookers.map((u, i) => [i + 1, u.name, u.email, u.bookings, Number(hours(u.minutes))]));
      addSheet('ช่วงเวลายอดนิยม', [{ header: 'ชั่วโมง', width: 12 }, ...ctx.settings.workingDays.map((d) => ({ header: THAI_DAYS[d], width: 12 })), { header: 'รวม (ชม.)', width: 12 }],
        r.popularHours.map((h, i) => [h.label, ...ctx.settings.workingDays.map((d) => r.heat[d][i]), h.count]));
      addSheet('รายการจอง', [
        { header: 'วันที่ (พ.ศ.)', width: 16 }, { header: 'เริ่ม', width: 8 }, { header: 'สิ้นสุด', width: 8 }, { header: 'นาที', width: 8 }, { header: 'ห้อง', width: 24 },
        { header: 'หัวข้อ', width: 40 }, { header: 'ผู้จอง', width: 24 }, { header: 'อีเมลผู้จอง', width: 28 }, { header: 'ผู้เข้าร่วม (คน)', width: 14 },
        { header: 'อุปกรณ์', width: 24 }, { header: 'สถานะ', width: 16 }, { header: 'Check-in', width: 10 }, { header: 'หมายเหตุ', width: 30 },
      ], r.all.map((b) => [fmtDate(b.start), fmtTime(b.start), fmtTime(b.end), b.durationMinutes, b.roomName, b.title, b.userName, b.userEmail,
        b.attendeeCount || 0, (b.equipmentNames || []).join(', '), STATUS_TEXT[b.status] || b.status, b.checkedIn ? 'ใช่' : '', b.note || '']));

      const buf = await wb.xlsx.writeBuffer();
      download(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileBase()}.xlsx`);
    } catch (err) {
      console.error(err);
      toast('สร้างไฟล์ Excel ไม่สำเร็จ', 'error');
    }
  }));

  el.querySelector('#pdf').addEventListener('click', (e) => withBusy(e.currentTarget, async () => {
    try {
      await loadScript(PDFMAKE);
      const files = [...new Set(Object.values(PDF_FONTS).flatMap((f) => Object.values(f)))];
      const vfs = Object.fromEntries(await Promise.all(files.map(async (f) => {
        const res = await fetch(`/fonts/${f}`);
        if (!res.ok) throw new Error(`font ${f}`);
        const bytes = new Uint8Array(await res.arrayBuffer());
        let bin = '';
        for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
        return [f, btoa(bin)];
      })));
      const r = report;
      const doc = buildReportPdf({
        companyName: ctx.company.name,
        periodText: periodText(),
        generatedText: `สร้างเมื่อ ${fmtDateTime(new Date())} โดย ${ctx.profile.displayName || ctx.user.email}`,
        summary: [
          { label: 'การจองที่ใช้งาน', value: String(r.totals.used) },
          { label: 'ชั่วโมงรวม', value: hours(r.totals.minutes) },
          { label: 'อัตราการใช้เฉลี่ย', value: pct(r.totals.avgUtil) },
          { label: 'ยกเลิก/ไม่มา/ไม่อนุมัติ', value: String(r.totals.lost) },
        ],
        rooms: r.rooms.map((x) => ({ name: x.name, bookings: x.bookings, hours: hours(x.minutes), utilization: pct(x.utilization) })),
        topBookers: r.topBookers.map((u) => ({ name: u.name, email: u.email, bookings: u.bookings, hours: hours(u.minutes) })),
        popularHours: r.popularHours,
        bookings: r.all.slice(0, 1500).map((b) => ({ date: fmtDayMonth(b.start), time: `${fmtTime(b.start)}–${fmtTime(b.end)}`, room: b.roomName, title: b.title, user: b.userName, status: STATUS_TEXT[b.status] || b.status })),
      });
      window.pdfMake.createPdf(doc, undefined, PDF_FONTS, vfs).download(`${fileBase()}.pdf`);
      if (r.all.length > 1500) toast('PDF แสดงรายการจอง 1,500 รายการแรก — ดูทั้งหมดได้ในไฟล์ Excel', 'warning');
    } catch (err) {
      console.error(err);
      toast('สร้างไฟล์ PDF ไม่สำเร็จ', 'error');
    }
  }));

  form.addEventListener('submit', (e) => { e.preventDefault(); run(); });
  run();
}
