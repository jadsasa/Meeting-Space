// ไอคอน: Icons8 สไตล์ Plasticine (การ์ตูน) เป็นหลัก — สำรองด้วย Lucide (เส้น) ถ้าไม่มีในแผนที่หรือโหลดรูปไม่ได้
// + SVG การ์ตูนที่วาดเอง (มาสคอต/ภาพประกอบ ไม่ติดลิขสิทธิ์)
// เงื่อนไข Icons8 แบบฟรี: PNG ≤ 100px และต้องมีลิงก์ "Icons by Icons8" ที่คลิกได้ในหน้าที่ใช้ (ใส่ไว้ท้ายเมนู/ท้ายหน้าแล้ว)

export const ICONS8_STYLE = 'plasticine';
/** ชื่อไอคอนในระบบ (ชื่อ Lucide เดิม) → ชื่อไอคอน Icons8 */
export const I8 = {
  'calendar-days': 'calendar', 'calendar-check': 'today', 'calendar-plus': 'planner', 'user-cog': 'user-male-circle', user: 'user-male',
  inbox: 'approval', 'door-open': 'meeting-room', monitor: 'video-projector', users: 'conference-call', 'chart-column': 'bar-chart',
  settings: 'settings', history: 'time-machine', 'building-2': 'company', plus: 'plus-math', pencil: 'pencil', 'trash-2': 'trash',
  x: 'delete-sign', check: 'checkmark', ban: 'private', download: 'download', copy: 'copy', send: 'sent', search: 'search',
  repeat: 'repeat', link: 'link', 'file-text': 'pdf', 'file-spreadsheet': 'microsoft-excel-2019', printer: 'print',
  'qr-code': 'qr-code', smartphone: 'iphone', 'user-plus': 'add-user-male', 'rotate-ccw': 'undo', 'map-pin': 'marker',
  clock: 'clock', 'circle-check': 'checked', 'circle-x': 'cancel', 'triangle-alert': 'error', info: 'info',
  'log-out': 'export', menu: 'menu', mail: 'new-post', bell: 'alarm', 'video-call': 'video-call', tv: 'tv', tablet: 'ipad', palette: 'paint-palette',
};
export const i8url = (name) => `https://img.icons8.com/${ICONS8_STYLE}/100/${I8[name] || name}.png`;
export const ICONS8_CREDIT = '<a class="i8-credit" href="https://icons8.com" target="_blank" rel="noopener">Icons by Icons8</a>';

/** แท็กไอคอน — Icons8 ถ้ามีในแผนที่ ไม่งั้นเป็น Lucide (เรียก renderIcons() หลังใส่ลง DOM) */
export const icon = (name, attrs = '') => {
  const extra = (attrs.match(/class="([^"]*)"/) || [])[1] || '';
  const rest = attrs.replace(/class="[^"]*"/, '');
  return I8[name]
    ? `<img class="i8 ${extra.replace(/\bi8\b/, '')}" src="${i8url(name)}" alt="" aria-hidden="true" decoding="async" draggable="false" data-fallback="${name}" ${rest}>`
    : `<i data-lucide="${name}" class="${extra}" aria-hidden="true" ${rest}></i>`;
};

export function renderIcons(root = document) {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({ attrs: { 'stroke-width': 1.9 }, root: root instanceof Element ? root : undefined });
  }
}

// ถ้าโหลดรูป Icons8 ไม่ได้ (เน็ตบล็อก CDN) → สลับเป็นไอคอนเส้น Lucide อัตโนมัติ
function fallback(img) {
  if (!img.dataset.fallback || !img.isConnected) return;
  const i = document.createElement('i');
  i.setAttribute('data-lucide', img.dataset.fallback);
  i.setAttribute('aria-hidden', 'true');
  if (img.getAttribute('style')) i.setAttribute('style', img.getAttribute('style'));
  const parent = img.parentElement;
  img.replaceWith(i);
  if (window.lucide?.createIcons) window.lucide.createIcons({ attrs: { 'stroke-width': 1.9 }, root: parent || undefined });
}
if (typeof document !== 'undefined') {
  document.addEventListener('error', (e) => {
    if (e.target instanceof HTMLImageElement && e.target.classList.contains('i8')) fallback(e.target);
  }, true);
  // รูปในไฟล์ HTML ที่โหลดพลาดไปก่อนสคริปต์นี้ทำงาน
  const sweep = () => document.querySelectorAll('img.i8').forEach((img) => { if (img.complete && img.naturalWidth === 0) fallback(img); });
  sweep();
  window.addEventListener('load', sweep);
}

/**
 * หน้าตาการ์ตูน — อารมณ์: happy (ยิ้ม), sleep (หลับ), wow (ตกใจ), wait (รอ/กังวล), sad (เสียใจ), party (ฉลอง), lost (งง)
 */
const face = (cx, cy, mood = 'happy') => {
  const dot = (x, y) => `<circle cx="${x}" cy="${y}" r="4" fill="#1f2937"/><circle cx="${x + 1.5}" cy="${y - 1.5}" r="1.3" fill="#fff"/>`;
  const S = 'stroke="#1f2937" stroke-width="3" fill="none" stroke-linecap="round"';
  let eyes;
  if (mood === 'sleep') eyes = `<path d="M${cx - 14} ${cy} q4 4 8 0 M${cx + 6} ${cy} q4 4 8 0" ${S}/>`;
  else if (mood === 'party') eyes = `<path d="M${cx - 14} ${cy + 2} q4 -6 8 0 M${cx + 6} ${cy + 2} q4 -6 8 0" ${S}/>`;
  else if (mood === 'wait') eyes = dot(cx - 10, cy - 2) + dot(cx + 10, cy - 2);
  else if (mood === 'lost') eyes = `<path d="M${cx - 13} ${cy - 3} l6 6 m0 -6 l-6 6 M${cx + 7} ${cy - 3} l6 6 m0 -6 l-6 6" ${S}/>`;
  else eyes = dot(cx - 10, cy) + dot(cx + 10, cy);
  const brows = mood === 'sad'
    ? `<path d="M${cx - 15} ${cy - 9} l8 -3 M${cx + 15} ${cy - 9} l-8 -3" ${S}/>`
    : mood === 'wait' ? `<path d="M${cx - 15} ${cy - 12} l8 2 M${cx + 15} ${cy - 12} l-8 2" ${S}/>` : '';
  const mouth = {
    sleep: `<ellipse cx="${cx}" cy="${cy + 13}" rx="4" ry="3" fill="#1f2937"/>`,
    wow: `<ellipse cx="${cx}" cy="${cy + 13}" rx="5" ry="6" fill="#1f2937"/>`,
    wait: `<path d="M${cx - 7} ${cy + 13} q3.5 -3 7 0 q3.5 3 7 0" ${S}/>`,
    sad: `<path d="M${cx - 8} ${cy + 16} q8 -8 16 0" ${S}/>`,
    lost: `<path d="M${cx - 8} ${cy + 13} q4 -4 8 0 q4 4 8 0" ${S}/>`,
    party: `<path d="M${cx - 10} ${cy + 8} q10 14 20 0 z" fill="#1f2937"/><path d="M${cx - 5} ${cy + 13} q5 4 10 0" fill="#fb7185"/>`,
  }[mood] || `<path d="M${cx - 9} ${cy + 10} q9 9 18 0" stroke="#1f2937" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
  const cheeks = `<circle cx="${cx - 20}" cy="${cy + 9}" r="5" fill="#fb7185" opacity=".45"/><circle cx="${cx + 20}" cy="${cy + 9}" r="5" fill="#fb7185" opacity=".45"/>`;
  const extra = mood === 'sad'
    ? `<path d="M${cx + 15} ${cy + 6} q-3 6 0 8 q3 -2 0 -8z" fill="#60a5fa" stroke="#1f2937" stroke-width="1.5"/>`
    : mood === 'wait' ? `<path d="M${cx + 26} ${cy - 16} q-4 7 0 9 q4 -2 0 -9z" fill="#93c5fd" stroke="#1f2937" stroke-width="1.5"/>` : '';
  return brows + eyes + mouth + cheeks + extra;
};

/** ตัวมาสคอต (ไม่มีแท็ก svg) — ใช้ประกอบในภาพอื่น */
function mascotBody(mood) {
  return `<ellipse cx="60" cy="112" rx="34" ry="5" fill="#000" opacity=".08"/>
  <rect x="16" y="22" width="88" height="84" rx="20" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  <path d="M16 42a20 20 0 0 1 20-20h48a20 20 0 0 1 20 20v6H16z" fill="var(--primary)" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
  <rect x="34" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  <rect x="77" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  ${face(60, 70, mood)}${MASCOT_EXTRAS[mood] || ''}`;
}

/** มาสคอต "น้องปฏิทิน" — mood: happy | sleep | wow | wait | sad | party | lost */
export function mascot(mood = 'happy', cls = 'cartoon') {
  const box = mood === 'party' ? '0 -16 120 136' : '0 0 120 120';
  return `<svg class="${cls}" viewBox="${box}" role="img" aria-label="น้องปฏิทิน">${mascotBody(mood)}</svg>`;
}

/** ของประกอบรอบตัวมาสคอตตามอารมณ์ */
const MASCOT_EXTRAS = {
  sleep: '<text x="92" y="20" font-size="14" font-weight="700" fill="var(--accent)">z</text><text x="102" y="10" font-size="10" font-weight="700" fill="var(--accent)">z</text>',
  party: `<path d="M44 14 L60 -10 L74 16" fill="#fbbf24" stroke="#1f2937" stroke-width="3" stroke-linejoin="round" transform="rotate(-12 60 10)"/>
    <circle cx="57" cy="-12" r="5" fill="#fb7185" stroke="#1f2937" stroke-width="2.5" transform="rotate(-12 60 10)"/>
    <rect x="4" y="30" width="7" height="7" rx="1.5" fill="#60a5fa" transform="rotate(20 7 33)"/><rect x="106" y="44" width="7" height="7" rx="1.5" fill="#34d399" transform="rotate(-25 109 47)"/>
    <circle cx="10" cy="70" r="3.5" fill="#f472b6"/><circle cx="112" cy="20" r="3.5" fill="#fbbf24"/><path d="M100 82 l8 4 M4 92 l7 -5" stroke="#a78bfa" stroke-width="3" stroke-linecap="round"/>`,
  wait: `<g transform="translate(92 4)"><path d="M2 0h20M2 30h20M5 0c0 10 14 10 14 15S5 20 5 30M19 0c0 10-14 10-14 15s14 5 14 15" fill="#fde68a" stroke="#1f2937" stroke-width="2.5" stroke-linejoin="round"/></g>`,
  lost: '<text x="94" y="26" font-size="22" font-weight="700" fill="var(--accent)">?</text><text x="10" y="22" font-size="16" font-weight="700" fill="var(--primary)">?</text>',
  sad: '',
};

/** โลโก้ (มาสคอตขนาดเล็ก) */
export const logo = () => mascot('happy', 'logo');

/** ห้องประชุม: ประตูยิ้ม */
export function roomArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 120 120" role="img" aria-label="ห้องประชุม">
  <ellipse cx="60" cy="112" rx="36" ry="5" fill="#000" opacity=".08"/>
  <rect x="28" y="14" width="64" height="94" rx="10" fill="var(--accent)" stroke="#1f2937" stroke-width="3.5"/>
  <rect x="36" y="22" width="48" height="80" rx="6" fill="#fff" stroke="#1f2937" stroke-width="3"/>
  <circle cx="76" cy="66" r="4" fill="#fbbf24" stroke="#1f2937" stroke-width="2.5"/>
  ${face(60, 50)}
</svg>`;
}

/** ภาพประกอบหน้าเข้าสู่ระบบ: ห้องประชุมการ์ตูน (โต๊ะ จอ เก้าอี้ ต้นไม้ และน้องปฏิทิน) */
export function meetingScene(cls = 'scene') {
  const chair = (x, c) => `<g transform="translate(${x} 0)"><rect x="0" y="196" width="44" height="40" rx="12" fill="${c}" stroke="#1f2937" stroke-width="3.5"/><rect x="6" y="232" width="32" height="10" rx="4" fill="${c}" stroke="#1f2937" stroke-width="3"/><path d="M22 242v22M10 268h24" stroke="#1f2937" stroke-width="3.5" stroke-linecap="round"/></g>`;
  return `<svg class="${cls}" viewBox="0 0 420 320" role="img" aria-label="ห้องประชุมการ์ตูน">
  <ellipse cx="210" cy="300" rx="190" ry="12" fill="#000" opacity=".07"/>
  <rect x="96" y="22" width="228" height="128" rx="16" fill="#fff" stroke="#1f2937" stroke-width="4"/>
  <rect x="110" y="36" width="200" height="100" rx="10" fill="var(--primary-soft, #dbeafe)"/>
  <rect x="128" y="96" width="22" height="30" rx="4" fill="var(--primary)"/><rect x="158" y="76" width="22" height="50" rx="4" fill="var(--accent)"/>
  <rect x="188" y="58" width="22" height="68" rx="4" fill="#34d399"/><rect x="218" y="86" width="22" height="40" rx="4" fill="#fbbf24"/>
  <path d="M252 62h44M252 78h36M252 94h40" stroke="#1f2937" stroke-width="4" stroke-linecap="round" opacity=".55"/>
  <path d="M210 150v18" stroke="#1f2937" stroke-width="4"/>
  ${chair(70, 'var(--accent)')}${chair(306, '#34d399')}
  <path d="M60 206h300a14 14 0 0 1 0 28H60a14 14 0 0 1 0-28z" fill="#fcd9b6" stroke="#1f2937" stroke-width="4"/>
  <path d="M96 234v52M324 234v52" stroke="#1f2937" stroke-width="5" stroke-linecap="round"/>
  <rect x="120" y="190" width="40" height="18" rx="4" fill="#fff" stroke="#1f2937" stroke-width="3"/>
  <path d="M262 190h26v14a6 6 0 0 1-6 6h-14a6 6 0 0 1-6-6z" fill="#fff" stroke="#1f2937" stroke-width="3"/><path d="M288 194h6a5 5 0 0 1 0 10h-4" fill="none" stroke="#1f2937" stroke-width="3"/>
  <path d="M268 182q3-6 0-12M280 182q3-6 0-12" stroke="#94a3b8" stroke-width="2.5" fill="none" stroke-linecap="round"/>
  <g transform="translate(372 196)"><path d="M0 0h28l-4 34H4z" fill="#f97316" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
    <path d="M14 0c-14-14-16-34-2-44M14 0c10-12 22-22 12-40M14 0c-4-14 8-24 2-36" fill="none" stroke="#16a34a" stroke-width="5" stroke-linecap="round"/></g>
  <g transform="translate(164 152) scale(.78)">
    <rect x="16" y="22" width="88" height="84" rx="20" fill="#fff" stroke="#1f2937" stroke-width="4.5"/>
    <path d="M16 42a20 20 0 0 1 20-20h48a20 20 0 0 1 20 20v6H16z" fill="var(--primary)" stroke="#1f2937" stroke-width="4.5" stroke-linejoin="round"/>
    <rect x="34" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="4"/><rect x="77" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="4"/>
    ${face(60, 70, 'happy')}
    <path d="M104 70 q18 -6 14 -26" stroke="#1f2937" stroke-width="4.5" fill="none" stroke-linecap="round"/><circle cx="118" cy="40" r="6" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  </g>
</svg>`;
}

/** หน้า 404: น้องปฏิทินหลงทาง ถือแผนที่ */
export function lostArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 160 140" role="img" aria-label="หลงทาง">
  <g transform="translate(10 10)">${mascotBody('lost')}</g>
  <g transform="translate(96 70) rotate(10)"><path d="M0 6l16-6 16 6 16-6v40l-16 6-16-6-16 6z" fill="#fef3c7" stroke="#1f2937" stroke-width="3" stroke-linejoin="round"/>
    <path d="M16 0v40M32 6v40" stroke="#1f2937" stroke-width="2"/><path d="M6 30q10-14 20-6t16-12" fill="none" stroke="#ef4444" stroke-width="2.5" stroke-dasharray="4 3"/>
    <path d="M38 12l4 4m0-4l-4 4" stroke="#ef4444" stroke-width="2.5" stroke-linecap="round"/></g>
</svg>`;
}

/** หน้าออฟไลน์: เมฆกับปลั๊กหลุด */
export function offlineArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 160 140" role="img" aria-label="ออฟไลน์">
  <ellipse cx="80" cy="132" rx="50" ry="5" fill="#000" opacity=".08"/>
  <path d="M40 92a26 26 0 0 1 4-51 34 34 0 0 1 64-6 24 24 0 0 1 14 47z" fill="#e0f2fe" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
  ${face(80, 58, 'sad')}
  <path d="M60 92v14q0 10-10 10h-8" fill="none" stroke="#1f2937" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="26" y="108" width="16" height="16" rx="3" fill="#cbd5e1" stroke="#1f2937" stroke-width="3"/>
  <path d="M100 116h10q10 0 10-10V92" fill="none" stroke="#1f2937" stroke-width="3.5" stroke-linecap="round"/>
  <rect x="86" y="108" width="16" height="16" rx="3" fill="var(--primary)" stroke="#1f2937" stroke-width="3"/><path d="M80 112h6M80 120h6" stroke="#1f2937" stroke-width="3" stroke-linecap="round"/>
  <path d="M62 112l4-3M62 120l4 3M70 104v-4" stroke="#f59e0b" stroke-width="3" stroke-linecap="round"/>
</svg>`;
}

/** ไม่มีข้อมูล: น้องปฏิทินหลับ */
export const emptyArt = () => mascot('sleep');

/** สำเร็จ: ดาวยิ้ม */
export function successArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 120 120" role="img" aria-label="สำเร็จ">
  <ellipse cx="60" cy="112" rx="30" ry="5" fill="#000" opacity=".08"/>
  <path d="M60 10l14 30 33 4-24 23 6 33-29-16-29 16 6-33L13 44l33-4z" fill="#fbbf24" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
  ${face(60, 58)}
</svg>`;
}

/** ซองจดหมาย (คำเชิญ) */
export function inviteArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 120 120" role="img" aria-label="คำเชิญ">
  <ellipse cx="60" cy="110" rx="36" ry="5" fill="#000" opacity=".08"/>
  <rect x="14" y="34" width="92" height="66" rx="12" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  <path d="M16 40l44 30 44-30" fill="none" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M60 14c-6-8-20-4-16 8 2 6 16 14 16 14s14-8 16-14c4-12-10-16-16-8z" fill="var(--primary)" stroke="#1f2937" stroke-width="3"/>
  ${face(60, 82)}
</svg>`;
}

/** กุญแจ (ไม่มีสิทธิ์) */
export function lockArt(cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 120 120" role="img" aria-label="ไม่มีสิทธิ์">
  <ellipse cx="60" cy="112" rx="30" ry="5" fill="#000" opacity=".08"/>
  <path d="M38 50V38a22 22 0 0 1 44 0v12" fill="none" stroke="#1f2937" stroke-width="7" stroke-linecap="round"/>
  <path d="M38 50V38a22 22 0 0 1 44 0v12" fill="none" stroke="#cbd5e1" stroke-width="3" stroke-linecap="round"/>
  <rect x="24" y="48" width="72" height="58" rx="14" fill="var(--warning)" stroke="#1f2937" stroke-width="3.5"/>
  ${face(60, 72, 'wow')}
</svg>`;
}
