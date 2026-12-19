// สร้าง docDefinition ของ pdfmake สำหรับรายงาน (pure — ใช้ได้ทั้งในเบราว์เซอร์และ Node สำหรับทดสอบ)
// ภาษาไทยไม่มีช่องว่างระหว่างคำ จึงแทรก zero-width space ตามขอบเขตคำ (Intl.Segmenter)
// เพื่อให้ pdfmake ตัดบรรทัดได้ถูกต้อง และใช้ฟอนต์ Sarabun ที่มีข้อมูลจัดตำแหน่งสระ/วรรณยุกต์ (GPOS)

const ZWSP = '\u200B';
const segmenter = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('th', { granularity: 'word' }) : null;

/** แทรกจุดตัดคำภาษาไทย */
export function thaiBreak(text) {
  const s = String(text ?? '');
  if (!segmenter || !/[\u0E00-\u0E7F]/.test(s)) return s;
  let out = '';
  for (const { segment } of segmenter.segment(s)) out += segment + (/[\u0E00-\u0E7F]$/.test(segment) ? ZWSP : '');
  return out;
}

export const PDF_FONTS = {
  Sarabun: { normal: 'Sarabun-Regular.ttf', bold: 'Sarabun-Bold.ttf', italics: 'Sarabun-Italic.ttf', bolditalics: 'Sarabun-BoldItalic.ttf' },
  Prompt: { normal: 'Prompt-Regular.ttf', bold: 'Prompt-SemiBold.ttf', italics: 'Prompt-Regular.ttf', bolditalics: 'Prompt-SemiBold.ttf' },
};

const t = (v) => thaiBreak(v);
const cell = (v, opts = {}) => ({ text: t(v), ...opts });
const head = (labels, align = []) => labels.map((l, i) => ({ text: t(l), style: 'th', alignment: align[i] || 'left' }));

/**
 * @param {object} r ข้อมูลรายงาน
 * @param {string} r.companyName
 * @param {string} r.periodText
 * @param {string} r.generatedText
 * @param {{label:string,value:string}[]} r.summary
 * @param {{name:string, bookings:number, hours:string, utilization:string}[]} r.rooms
 * @param {{name:string, email:string, bookings:number, hours:string}[]} r.topBookers
 * @param {{label:string, count:number}[]} r.popularHours
 * @param {{date:string, time:string, room:string, title:string, user:string, status:string}[]} r.bookings
 */
export function buildReportPdf(r) {
  const tableLayout = {
    hLineWidth: (i, node) => (i === 0 || i === 1 || i === node.table.body.length ? 0.8 : 0.3),
    vLineWidth: () => 0,
    hLineColor: (i) => (i === 1 ? '#2563eb' : '#cbd5e1'),
    paddingTop: () => 4,
    paddingBottom: () => 4,
    fillColor: (row) => (row > 0 && row % 2 === 0 ? '#f8fafc' : null),
  };
  const section = (title) => ({ text: t(title), style: 'h2', margin: [0, 14, 0, 6] });

  const maxHour = Math.max(1, ...r.popularHours.map((h) => h.count));

  return {
    pageSize: 'A4',
    pageMargins: [36, 54, 36, 48],
    info: { title: `รายงานการใช้ห้องประชุม ${r.periodText}`, author: r.companyName, creator: 'ระบบจองห้องประชุม' },
    defaultStyle: { font: 'Sarabun', fontSize: 10.5, lineHeight: 1.15, color: '#0f172a' },
    styles: {
      h1: { font: 'Prompt', fontSize: 18, bold: true, color: '#1e3a8a' },
      h2: { font: 'Prompt', fontSize: 13, bold: true, color: '#1e3a8a' },
      th: { bold: true, color: '#1e3a8a', fontSize: 10 },
      muted: { color: '#64748b', fontSize: 9.5 },
      statValue: { font: 'Prompt', fontSize: 16, bold: true, color: '#0f172a' },
    },
    header: (page) => (page > 1 ? { text: t(`${r.companyName} · รายงานการใช้ห้องประชุม ${r.periodText}`), style: 'muted', margin: [36, 24, 36, 0] } : null),
    footer: (page, pages) => ({
      columns: [{ text: t(r.generatedText), style: 'muted' }, { text: t(`หน้า ${page}/${pages}`), alignment: 'right', style: 'muted' }],
      margin: [36, 12, 36, 0],
    }),
    content: [
      { text: t('รายงานการใช้ห้องประชุม'), style: 'h1' },
      { text: t(`${r.companyName} · ${r.periodText}`), style: 'muted', margin: [0, 2, 0, 12] },
      {
        columns: r.summary.map((s) => ({
          stack: [{ text: t(s.value), style: 'statValue' }, { text: t(s.label), style: 'muted' }],
          margin: [0, 0, 8, 0],
        })),
        columnGap: 8,
      },

      section('อัตราการใช้ห้อง'),
      {
        table: {
          headerRows: 1,
          widths: ['*', 60, 60, 70],
          body: [
            head(['ห้อง', 'จำนวนครั้ง', 'ชั่วโมง', 'อัตราการใช้'], [, 'right', 'right', 'right']),
            ...r.rooms.map((x) => [cell(x.name), cell(x.bookings, { alignment: 'right' }), cell(x.hours, { alignment: 'right' }), cell(x.utilization, { alignment: 'right' })]),
          ],
        },
        layout: tableLayout,
      },

      {
        columns: [
          {
            width: '*',
            stack: [
              section('ผู้จองสูงสุด 10 อันดับ'),
              {
                table: {
                  headerRows: 1,
                  widths: [16, '*', 40, 40],
                  body: [
                    head(['#', 'ผู้จอง', 'ครั้ง', 'ชม.'], [, , 'right', 'right']),
                    ...r.topBookers.map((x, i) => [cell(i + 1), { stack: [cell(x.name), { text: x.email, style: 'muted', fontSize: 8 }] }, cell(x.bookings, { alignment: 'right' }), cell(x.hours, { alignment: 'right' })]),
                  ],
                },
                layout: tableLayout,
              },
            ],
          },
          {
            width: 210,
            stack: [
              section('ช่วงเวลายอดนิยม'),
              {
                table: {
                  headerRows: 1,
                  widths: [52, '*', 28],
                  body: [
                    head(['เวลา', '', 'ครั้ง'], [, , 'right']),
                    ...r.popularHours.map((h) => [
                      cell(h.label),
                      { canvas: [{ type: 'rect', x: 0, y: 3, w: Math.max(1, (h.count / maxHour) * 110), h: 8, r: 3, color: '#3b82f6' }] },
                      cell(h.count, { alignment: 'right' }),
                    ]),
                  ],
                },
                layout: tableLayout,
              },
            ],
          },
        ],
        columnGap: 16,
      },

      section(`รายการจอง (${r.bookings.length} รายการ)`),
      r.bookings.length ? {
        table: {
          headerRows: 1,
          widths: [62, 54, 80, '*', 80, 50],
          body: [
            head(['วันที่', 'เวลา', 'ห้อง', 'หัวข้อ', 'ผู้จอง', 'สถานะ']),
            ...r.bookings.map((b) => [cell(b.date), cell(b.time), cell(b.room), cell(b.title), cell(b.user), cell(b.status)]),
          ],
        },
        layout: tableLayout,
        fontSize: 9.5,
      } : { text: t('ไม่มีการจองในช่วงนี้'), style: 'muted' },
    ],
  };
}
