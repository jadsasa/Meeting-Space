// ไอคอน: Lucide (สำหรับ UI ทั่วไป) + SVG สไตล์การ์ตูนที่วาดเอง (โลโก้/ภาพประกอบ)

/** แท็กไอคอน Lucide — เรียก renderIcons() หลังใส่ลง DOM */
export const icon = (name, attrs = '') => `<i data-lucide="${name}" aria-hidden="true" ${attrs}></i>`;

export function renderIcons(root = document) {
  if (window.lucide?.createIcons) {
    window.lucide.createIcons({ attrs: { 'stroke-width': 1.9 }, root: root instanceof Element ? root : undefined });
  }
}

const face = (cx, cy, mood = 'happy') => {
  const eyes = mood === 'sleep'
    ? `<path d="M${cx - 14} ${cy} q4 4 8 0 M${cx + 6} ${cy} q4 4 8 0" stroke="#1f2937" stroke-width="3" fill="none" stroke-linecap="round"/>`
    : `<circle cx="${cx - 10}" cy="${cy}" r="4" fill="#1f2937"/><circle cx="${cx + 10}" cy="${cy}" r="4" fill="#1f2937"/><circle cx="${cx - 8.5}" cy="${cy - 1.5}" r="1.3" fill="#fff"/><circle cx="${cx + 11.5}" cy="${cy - 1.5}" r="1.3" fill="#fff"/>`;
  const mouth = mood === 'sleep'
    ? `<ellipse cx="${cx}" cy="${cy + 13}" rx="4" ry="3" fill="#1f2937"/>`
    : mood === 'wow'
      ? `<ellipse cx="${cx}" cy="${cy + 13}" rx="5" ry="6" fill="#1f2937"/>`
      : `<path d="M${cx - 9} ${cy + 10} q9 9 18 0" stroke="#1f2937" stroke-width="3.2" fill="none" stroke-linecap="round"/>`;
  const cheeks = `<circle cx="${cx - 20}" cy="${cy + 9}" r="5" fill="#fb7185" opacity=".45"/><circle cx="${cx + 20}" cy="${cy + 9}" r="5" fill="#fb7185" opacity=".45"/>`;
  return eyes + mouth + cheeks;
};

/** มาสคอต "น้องปฏิทิน" */
export function mascot(mood = 'happy', cls = 'cartoon') {
  return `<svg class="${cls}" viewBox="0 0 120 120" role="img" aria-label="น้องปฏิทิน">
  <ellipse cx="60" cy="112" rx="34" ry="5" fill="#000" opacity=".08"/>
  <rect x="16" y="22" width="88" height="84" rx="20" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  <path d="M16 42a20 20 0 0 1 20-20h48a20 20 0 0 1 20 20v6H16z" fill="var(--primary)" stroke="#1f2937" stroke-width="3.5" stroke-linejoin="round"/>
  <rect x="34" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  <rect x="77" y="12" width="9" height="20" rx="4.5" fill="#fff" stroke="#1f2937" stroke-width="3.5"/>
  ${face(60, 70, mood)}
  ${mood === 'sleep' ? '<text x="92" y="20" font-size="14" font-weight="700" fill="var(--accent)">z</text><text x="102" y="10" font-size="10" font-weight="700" fill="var(--accent)">z</text>' : ''}
</svg>`;
}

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
