// Theme Engine / Design System Switcher
// - ธีมแต่ละแบบเก็บแค่ "สีตั้งต้น" (โหมด สีหลัก สีรอง สีพื้นหลัง 3 โทน) แล้วคำนวณ CSS Variables ทั้งชุดด้วย JS
//   → สีที่ผู้ใช้เลือกเองใช้ระบบเดียวกับธีมสำเร็จรูป
// - บันทึกลง localStorage 2 ส่วน: mrb-design (ค่าที่เลือก) และ mrb-vars (ตัวแปรที่คำนวณแล้ว)
//   สคริปต์ใน <head> ของทุกหน้าอ่าน mrb-vars มาใส่ก่อนหน้าเว็บแสดง จึงไม่มีสีกระพริบ
// - ปรับขนาดไอคอน ขนาดตัวอักษร และความโค้งมุมได้ (ใช้ CSS Variables เช่นกัน)

export const STORAGE_KEY = 'mrb-theme';      // โหมด light/dark (สคริปต์ใน head ใช้ตั้ง data-theme)
export const DESIGN_KEY = 'mrb-design';
export const VARS_KEY = 'mrb-vars';
export const VARS_DARK_KEY = 'mrb-vars-dark'; // ใช้กับธีม "ตามระบบ"
export const AUTO_KEY = 'mrb-auto';
export const STYLE_KEY = 'mrb-style';   // สไตล์การ์ด (สคริปต์ใน head ใช้ตั้ง data-style)

/** ธีมสำเร็จรูป: [id, ชื่อ, โหมด, สีหลัก, สีรอง, พื้นหลังโทน 1, 2, 3] */
const RAW = [
  ['light', 'ฟ้าใส', 'light', '#2563eb', '#7c3aed', '#8ec5ff', '#c4b5fd', '#99f6e4'],
  ['sunset', 'อาทิตย์ตก', 'light', '#ea580c', '#db2777', '#fdba74', '#f9a8d4', '#fde68a'],
  ['forest', 'ป่าเขียว', 'light', '#16a34a', '#0d9488', '#86efac', '#d9f99d', '#a7f3d0'],
  ['sakura', 'ซากุระ', 'light', '#db2777', '#9333ea', '#f9a8d4', '#c4b5fd', '#fbcfe8'],
  ['corporate', 'องค์กร', 'light', '#1e3a8a', '#0891b2', '#bfdbfe', '#cbd5e1', '#bae6fd'],
  ['lavender', 'ลาเวนเดอร์', 'light', '#7c3aed', '#db2777', '#ddd6fe', '#f5d0fe', '#c7d2fe'],
  ['mint', 'มินต์', 'light', '#0d9488', '#2563eb', '#99f6e4', '#bae6fd', '#bbf7d0'],
  ['ocean', 'ท้องทะเล', 'light', '#0369a1', '#0d9488', '#7dd3fc', '#5eead4', '#a5b4fc'],
  ['gold', 'ทองคำ', 'light', '#b45309', '#c2410c', '#fde68a', '#fed7aa', '#fef08a'],
  ['coffee', 'กาแฟ', 'light', '#92400e', '#78716c', '#e7d3bf', '#d6c4b0', '#f5e6d3'],
  ['berry', 'เบอร์รี่', 'light', '#be123c', '#7c3aed', '#fecdd3', '#e9d5ff', '#fbcfe8'],
  ['mono', 'ขาวดำ', 'light', '#334155', '#64748b', '#e2e8f0', '#cbd5e1', '#f1f5f9'],
  ['dark', 'กลางคืน', 'dark', '#60a5fa', '#a78bfa', '#1e3a8a', '#4c1d95', '#134e4a'],
  ['midnight', 'ม่วงเที่ยงคืน', 'dark', '#c084fc', '#f472b6', '#3b0764', '#581c87', '#1e1b4b'],
  ['nightforest', 'ป่ายามค่ำ', 'dark', '#4ade80', '#2dd4bf', '#14532d', '#134e4a', '#1e3a8a'],
  ['charcoal', 'ถ่านหิน', 'dark', '#fbbf24', '#f87171', '#27272a', '#3f3f46', '#1c1917'],
];
export const THEMES = RAW.map(([id, name, mode, primary, accent, bg1, bg2, bg3]) => ({ id, name, mode, primary, accent, bg1, bg2, bg3 }));
const byId = (id) => THEMES.find((t) => t.id === id);

export const ICON_SIZES = [['s', 'เล็ก', 1], ['m', 'กลาง', 1.25], ['l', 'ใหญ่', 1.5], ['xl', 'ใหญ่มาก', 1.8]];
export const FONT_SIZES = [['s', 'เล็ก', '93.75%'], ['m', 'ปกติ', '100%'], ['l', 'ใหญ่', '112.5%'], ['xl', 'ใหญ่มาก', '125%']];
export const RADII = [['s', 'เหลี่ยม', 8, 6], ['m', 'มน', 18, 12], ['l', 'กลม', 26, 18]];

// สไตล์การ์ด: [id, ชื่อสั้นบนการ์ด, ชื่อเต็ม]
export const STYLES = [
  ['glass', 'Glass', 'Glassmorphism — โปร่งใส เบลอพื้นหลัง'],
  ['aurora', 'Aurora', 'Aurora — พื้นไล่สีเรืองแสง ขอบเรือง'],
  ['clay', 'Clay', 'Claymorphism — นูนนุ่ม เงาด้านใน'],
  ['classic', 'Classic', 'Classic — พื้นทึบ เงาบาง เรียบร้อย'],
  ['brutal', 'Brutal', 'Brutal — ขอบหนา เงาแข็ง ไม่เบลอ'],
];

export const DEFAULT_DESIGN = {
  theme: 'auto',                       // id ธีม | 'auto' (ตามระบบ) | 'custom'
  custom: { mode: 'light', primary: '#2563eb', accent: '#db2777' },
  icon: 'm', font: 'm', radius: 'm', style: 'glass',
};

// ---------- เครื่องมือสี ----------
const clamp01 = (n) => Math.min(1, Math.max(0, n));
function rgb(hex) {
  const h = String(hex).replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.padEnd(6, '0').slice(0, 6);
  return [0, 2, 4].map((i) => parseInt(v.slice(i, i + 2), 16) || 0);
}
const toHex = ([r, g, b]) => `#${[r, g, b].map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`;
/** ผสมสี a กับ b (t = สัดส่วนของ b) */
export const mix = (a, b, t) => { const x = rgb(a); const y = rgb(b); return toHex(x.map((v, i) => v + (y[i] - v) * clamp01(t))); };
const rgba = (hex, a) => `rgba(${rgb(hex).join(', ')}, ${a})`;
export function luminance(hex) {
  const [r, g, b] = rgb(hex).map((v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
export const contrast = (a, b) => { const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
/** ปรับสีให้ตัดกับพื้นหลังได้อย่างน้อย min (เลื่อนเข้าหาดำหรือขาว) — กันสีที่ผู้ใช้เลือกอ่านไม่ออก */
function ensureContrast(color, bg, min, towards) {
  let c = color;
  for (let i = 0; i < 20 && contrast(c, bg) < min; i++) c = mix(c, towards, 0.1);
  return c;
}
const isHex = (s) => /^#[0-9a-f]{6}$/i.test(String(s || ''));

/** สร้าง CSS Variables ทั้งชุดจากสีตั้งต้น */
export function buildPalette({ mode, primary, accent, bg1, bg2, bg3 }) {
  const dark = mode === 'dark';
  const p0 = isHex(primary) ? primary : '#2563eb';
  const a0 = isHex(accent) ? accent : '#7c3aed';
  if (dark) {
    const base = mix(p0, '#05070f', 0.9);
    const p = ensureContrast(p0, base, 4.5, '#ffffff');
    return {
      'color-scheme': 'dark',
      '--bg-base': base,
      '--bg-1': isHex(bg1) ? bg1 : mix(p0, '#000000', 0.6),
      '--bg-2': isHex(bg2) ? bg2 : mix(a0, '#000000', 0.6),
      '--bg-3': isHex(bg3) ? bg3 : mix(p0, a0, 0.5),
      '--glass-bg': rgba(mix(base, '#1e293b', 0.6), 0.6),
      '--glass-bg-strong': rgba(mix(base, '#1e293b', 0.6), 0.86),
      '--glass-border': 'rgba(255, 255, 255, 0.1)',
      '--glass-shadow': '0 8px 32px rgba(0, 0, 0, 0.45)',
      '--surface-solid': mix(base, '#1e293b', 0.7),
      '--text': '#e9edf7',
      '--text-muted': '#a3aecb',
      '--primary': p,
      '--primary-soft': rgba(p, 0.18),
      '--primary-contrast': contrast('#0b1020', p) >= contrast('#ffffff', p) ? '#0b1020' : '#ffffff',
      '--accent': ensureContrast(a0, base, 3, '#ffffff'),
      '--success': '#4ade80', '--warning': '#fbbf24', '--danger': '#f87171', '--info': '#22d3ee',
      '--ring': rgba(p, 0.45),
      '--divider': 'rgba(255, 255, 255, 0.08)',
    };
  }
  const base = mix(p0, '#ffffff', 0.93);
  const text = mix(p0, '#0b1020', 0.86);
  const p = ensureContrast(p0, '#ffffff', 3.6, '#000000');   // ใช้เป็นสีลิงก์/ปุ่ม ต้องอ่านออกบนพื้นขาว
  return {
    'color-scheme': 'light',
    '--bg-base': base,
    '--bg-1': isHex(bg1) ? bg1 : mix(p0, '#ffffff', 0.55),
    '--bg-2': isHex(bg2) ? bg2 : mix(a0, '#ffffff', 0.55),
    '--bg-3': isHex(bg3) ? bg3 : mix(mix(p0, a0, 0.5), '#ffffff', 0.7),
    '--glass-bg': 'rgba(255, 255, 255, 0.55)',
    '--glass-bg-strong': 'rgba(255, 255, 255, 0.8)',
    '--glass-border': 'rgba(255, 255, 255, 0.7)',
    '--glass-shadow': `0 8px 32px ${rgba(mix(p0, '#000000', 0.5), 0.14)}`,
    '--surface-solid': '#ffffff',
    '--text': text,
    '--text-muted': ensureContrast(mix(text, '#94a3b8', 0.55), base, 4.5, '#000000'),
    '--primary': p,
    '--primary-soft': rgba(p, 0.12),
    '--primary-contrast': contrast('#ffffff', p) >= 3 ? '#ffffff' : '#0b1020',
    '--accent': ensureContrast(a0, '#ffffff', 3, '#000000'),
    '--success': '#16a34a', '--warning': '#d97706', '--danger': '#dc2626', '--info': '#0891b2',
    '--ring': rgba(p, 0.35),
    '--divider': rgba(text, 0.08),
  };
}

// ---------- อ่าน/บันทึก ----------
function store(key, value) {
  try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { /* โหมดส่วนตัวบางเบราว์เซอร์ */ }
}
export function getDesign() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(DESIGN_KEY) || '{}') || {}; } catch { /* ignore */ }
  // ย้ายค่าจากระบบเดิม (เก็บแค่ชื่อธีม)
  if (!saved.theme) { try { const old = localStorage.getItem(STORAGE_KEY); if (old && byId(old)) saved.theme = old; } catch { /* ignore */ } }
  return { ...DEFAULT_DESIGN, ...saved, custom: { ...DEFAULT_DESIGN.custom, ...(saved.custom || {}) } };
}

const prefersDark = () => typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
/** สีตั้งต้นของธีมที่เลือก (ธีม auto เลือกตามโหมดของเครื่อง) */
function seedFor(design, mode = null) {
  if (design.theme === 'custom') return { ...design.custom };
  if (design.theme === 'auto') return byId((mode || (prefersDark() ? 'dark' : 'light')) === 'dark' ? 'dark' : 'light');
  return byId(design.theme) || byId('light');
}

function sizeVars(design) {
  const icon = ICON_SIZES.find((x) => x[0] === design.icon) || ICON_SIZES[1];
  const font = FONT_SIZES.find((x) => x[0] === design.font) || FONT_SIZES[1];
  const rad = RADII.find((x) => x[0] === design.radius) || RADII[1];
  return { '--icon-scale': String(icon[2]), '--root-fs': font[2], '--radius': `${rad[2]}px`, '--radius-sm': `${rad[3]}px` };
}
const cssText = (vars) => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');

/** ใช้ค่าที่เลือกกับหน้าเว็บ แล้วบันทึก */
export function applyDesign(design = getDesign(), { save = true } = {}) {
  const seed = seedFor(design);
  const vars = { ...buildPalette(seed), ...sizeVars(design) };
  const root = document.documentElement;
  root.setAttribute('style', cssText(vars));
  root.dataset.theme = seed.mode;          // light | dark (Turnstile/ส่วนอื่นอ่านค่านี้)
  root.dataset.palette = design.theme;
  const style = STYLES.some((x) => x[0] === design.style) ? design.style : 'glass';
  root.dataset.style = style;
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = vars['--bg-base'];
  if (save) {
    store(DESIGN_KEY, JSON.stringify(design));
    store(STORAGE_KEY, seed.mode);
    store(VARS_KEY, cssText(design.theme === 'auto' ? { ...buildPalette(byId('light')), ...sizeVars(design) } : vars));
    store(VARS_DARK_KEY, design.theme === 'auto' ? cssText({ ...buildPalette(byId('dark')), ...sizeVars(design) }) : null);
    store(AUTO_KEY, design.theme === 'auto' ? '1' : null);
    store(STYLE_KEY, style);
  }
  document.dispatchEvent(new CustomEvent('themechange', { detail: design }));
  return vars;
}

export const currentTheme = () => getDesign().theme;
export function setTheme(id) {
  const d = getDesign();
  if (id !== 'auto' && id !== 'custom' && !byId(id)) return;
  applyDesign({ ...d, theme: id });
}
export function updateDesign(patch) {
  const d = getDesign();
  return applyDesign({ ...d, ...patch, custom: { ...d.custom, ...(patch.custom || {}) } });
}
export const resetDesign = () => applyDesign({ ...DEFAULT_DESIGN, custom: { ...DEFAULT_DESIGN.custom } });

// ธีม "ตามระบบ": สลับเองเมื่อเครื่องเปลี่ยนโหมดสว่าง/มืด
if (typeof matchMedia === 'function') {
  matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => {
    if (getDesign().theme === 'auto') applyDesign(getDesign(), { save: false });
  });
}
// ซิงก์ข้ามแท็บ
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => { if (e.key === DESIGN_KEY) applyDesign(getDesign(), { save: false }); });
}
