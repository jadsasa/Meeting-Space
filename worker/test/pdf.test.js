// ทดสอบสร้าง PDF รายงานภาษาไทยด้วยฟอนต์ที่ฝังในเว็บ (Sarabun/Prompt + U+200B สำหรับตัดคำ)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { buildReportPdf, PDF_FONTS, thaiBreak } from '../../public/js/report-pdf.js';

const require = createRequire(import.meta.url);
const PdfPrinter = require('pdfmake');
const FONT_DIR = fileURLToPath(new URL('../../public/fonts/', import.meta.url));
const fonts = Object.fromEntries(Object.entries(PDF_FONTS).map(([k, v]) => [k, Object.fromEntries(Object.entries(v).map(([s, f]) => [s, FONT_DIR + f]))]));

test('thaiBreak แทรกจุดตัดคำเฉพาะข้อความไทย', () => {
  assert.equal(thaiBreak('Meeting 09:00'), 'Meeting 09:00');
  const out = thaiBreak('ประชุมวางแผน');
  assert.ok(out.includes('\u200B'));
  assert.equal(out.replaceAll('\u200B', ''), 'ประชุมวางแผน');
});

test('สร้าง PDF ภาษาไทยได้ และฝังฟอนต์ Sarabun/Prompt', async () => {
  const doc = buildReportPdf({
    companyName: 'บริษัท ทดสอบ จำกัด', periodText: '1–31 ธันวาคม 2569', generatedText: 'สร้างเมื่อ 19 ธ.ค. 2569',
    summary: [{ label: 'การจอง', value: '3' }],
    rooms: [{ name: 'ห้องประชุมใหญ่', bookings: 3, hours: '4.5', utilization: '10.0%' }],
    topBookers: [{ name: 'นายณัฐพงษ์ ฤทธิ์ณรงค์', email: 'a@b.co', bookings: 3, hours: '4.5' }],
    popularHours: [{ label: '09:00 น.', count: 2 }],
    bookings: [{ date: 'จ. 21 ธ.ค. 69', time: '09:00–10:30', room: 'ห้องใหญ่', title: 'ปั๊มน้ำมัน ฎีกา ญาติ', user: 'กนกวรรณ', status: 'จองแล้ว' }],
  });
  const pdf = new PdfPrinter(fonts).createPdfKitDocument(doc);
  const chunks = [];
  pdf.on('data', (c) => chunks.push(c));
  const done = new Promise((r) => pdf.on('end', r));
  pdf.end();
  await done;
  const buf = Buffer.concat(chunks);
  assert.ok(buf.length > 10_000, 'PDF ควรมีขนาดพอสมควร');
  const raw = buf.toString('latin1');
  assert.match(raw, /Sarabun/);
  assert.match(raw, /Prompt/);
});
