// Theme Engine: CSS Variables + localStorage (สคริปต์ใน <head> ตั้งธีมก่อน render แล้ว — ไฟล์นี้จัดการการเปลี่ยนธีม)
export const STORAGE_KEY = 'mrb-theme';

export const THEMES = [
  { id: 'light', name: 'ฟ้าใส', swatch: 'linear-gradient(135deg,#8ec5ff,#c4b5fd)' },
  { id: 'dark', name: 'กลางคืน', swatch: 'linear-gradient(135deg,#1e3a8a,#4c1d95)' },
  { id: 'sunset', name: 'พระอาทิตย์ตก', swatch: 'linear-gradient(135deg,#fdba74,#f9a8d4)' },
  { id: 'forest', name: 'ป่าเขียว', swatch: 'linear-gradient(135deg,#86efac,#d9f99d)' },
  { id: 'sakura', name: 'ซากุระ', swatch: 'linear-gradient(135deg,#f9a8d4,#c4b5fd)' },
];

export function currentTheme() {
  return document.documentElement.dataset.theme || 'light';
}

export function setTheme(id) {
  if (!THEMES.some((t) => t.id === id)) return;
  document.documentElement.dataset.theme = id;
  try { localStorage.setItem(STORAGE_KEY, id); } catch { /* โหมดส่วนตัวบางเบราว์เซอร์ใช้ localStorage ไม่ได้ */ }
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg-base').trim();
  document.dispatchEvent(new CustomEvent('themechange', { detail: id }));
}

/** วาดปุ่มเลือกธีมลงใน container */
export function renderThemePicker(container) {
  container.classList.add('theme-swatches');
  container.setAttribute('role', 'group');
  container.setAttribute('aria-label', 'เลือกธีม');
  container.innerHTML = THEMES.map((t) =>
    `<button type="button" class="swatch" style="--sw:${t.swatch}" data-theme-id="${t.id}" title="${t.name}" aria-label="ธีม${t.name}" aria-pressed="${t.id === currentTheme()}"></button>`,
  ).join('');
  container.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-theme-id]');
    if (!btn) return;
    setTheme(btn.dataset.themeId);
    container.querySelectorAll('[data-theme-id]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  });
}

// ซิงก์ธีมข้ามแท็บ
window.addEventListener('storage', (e) => {
  if (e.key === STORAGE_KEY && e.newValue) document.documentElement.dataset.theme = e.newValue;
});
