// ปุ่มจานสีลอยมุมขวาล่าง + แผงตั้งค่าธีม (ธีมสำเร็จรูป / กำหนดสีเอง / ขนาดไอคอน / ตัวอักษร / มุม)
import {
  THEMES, STYLES, ICON_SIZES, FONT_SIZES, RADII, getDesign, applyDesign, updateDesign, resetDesign, buildPalette,
} from './theme.js';
import { icon, renderIcons } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let panel = null;
let fab = null;

const card = (t, on) => `<button type="button" class="tp-theme" data-tid="${t.id}" aria-pressed="${on}" title="${esc(t.name)}">
  <span class="tp-dots" aria-hidden="true"><i style="background:${t.bg1}"></i><i style="background:${t.primary}"></i><i style="background:${t.accent}"></i></span>
  <span class="tp-name">${esc(t.name)}</span></button>`;

const styleCard = ([id, name, full], on) => `<button type="button" class="tp-style" data-style-id="${id}" aria-pressed="${on}" title="${esc(full)}">
  <span class="tp-prev" data-s="${id}" aria-hidden="true"><b class="tp-bar"></b><i></i><i class="short"></i></span>
  <span class="tp-name">${esc(name)}</span></button>`;

const seg = (key, items, value) => `<div class="tp-seg" role="group" data-key="${key}" style="grid-template-columns:repeat(${items.length},minmax(0,1fr))">
  ${items.map(([v, label]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${esc(label)}</button>`).join('')}</div>`;

function render() {
  const d = getDesign();
  const light = THEMES.filter((t) => t.mode === 'light');
  const dark = THEMES.filter((t) => t.mode === 'dark');
  panel.innerHTML = `
    <div class="tp-head"><h2 class="tp-title" id="tp-title">${icon('palette', 'style="width:26px;height:26px"')}ธีมและหน้าตา</h2>
      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="tp-body">
      <button type="button" class="tp-theme tp-auto" data-tid="auto" aria-pressed="${d.theme === 'auto'}">
        <span class="tp-dots" aria-hidden="true"><i style="background:#eef4ff"></i><i style="background:#0b1020"></i></span>
        <span class="tp-name">ตามระบบ (สว่าง/มืดตามเครื่อง)</span></button>
      <p class="tp-label">สไตล์การ์ด</p><div class="tp-grid tp-styles">${STYLES.map((x) => styleCard(x, (d.style || 'glass') === x[0])).join('')}</div>
      <p class="tp-label">โทนสว่าง</p><div class="tp-grid">${light.map((t) => card(t, d.theme === t.id)).join('')}</div>
      <p class="tp-label">โทนมืด</p><div class="tp-grid">${dark.map((t) => card(t, d.theme === t.id)).join('')}</div>

      <p class="tp-label">กำหนดสีเอง ${d.theme === 'custom' ? '<span class="tp-badge">กำลังใช้</span>' : ''}</p>
      <div class="tp-custom">
        <label class="tp-color"><input type="color" data-custom="primary" value="${esc(d.custom.primary)}"><span>สีหลัก</span></label>
        <label class="tp-color"><input type="color" data-custom="accent" value="${esc(d.custom.accent)}"><span>สีรอง</span></label>
        ${seg('mode', [['light', 'สว่าง'], ['dark', 'มืด']], d.custom.mode)}
      </div>
      <p class="tp-hint" id="tp-note" aria-live="polite"></p>

      <p class="tp-label">ขนาดไอคอน</p>${seg('icon', ICON_SIZES, d.icon)}
      <p class="tp-label">ขนาดตัวอักษร</p>${seg('font', FONT_SIZES, d.font)}
      <p class="tp-label">ความโค้งมุม</p>${seg('radius', RADII, d.radius)}
    </div>
    <div class="tp-foot"><button type="button" class="btn btn-sm" data-reset>${icon('rotate-ccw')}คืนค่าเริ่มต้น</button></div>`;
  renderIcons(panel);
  noteContrast();
}

/** แจ้งเมื่อระบบปรับสีที่เลือกให้เข้มขึ้น/อ่อนลงเพื่อให้อ่านออก */
function noteContrast() {
  const d = getDesign();
  const note = panel.querySelector('#tp-note');
  if (!note) return;
  if (d.theme !== 'custom') { note.textContent = 'เลือกสีแล้วระบบจะสร้างธีมให้ทันที'; return; }
  const p = buildPalette(d.custom)['--primary'];
  note.textContent = p.toLowerCase() !== d.custom.primary.toLowerCase()
    ? 'ระบบปรับความเข้มของสีหลักเล็กน้อย เพื่อให้ตัวอักษรบนปุ่มและลิงก์อ่านง่าย'
    : 'เลือกสีแล้วระบบจะสร้างธีมให้ทันที';
}

function onClick(e) {
  if (e.target.closest('[data-close]')) return close();
  if (e.target.closest('[data-reset]')) { resetDesign(); render(); return; }
  const st = e.target.closest('.tp-style[data-style-id]');
  if (st) {
    updateDesign({ style: st.dataset.styleId });
    render();
    panel.querySelector(`[data-style-id="${CSS.escape(st.dataset.styleId)}"]`)?.focus();
    return;
  }
  const t = e.target.closest('.tp-theme[data-tid]');
  if (t) {
    applyDesign({ ...getDesign(), theme: t.dataset.tid });
    render();
    panel.querySelector(`[data-tid="${CSS.escape(t.dataset.tid)}"]`)?.focus();
    return;
  }
  const b = e.target.closest('.tp-seg [data-v]');
  if (b) {
    const key = b.parentElement.dataset.key;
    if (key === 'mode') updateDesign({ theme: 'custom', custom: { mode: b.dataset.v } });
    else updateDesign({ [key]: b.dataset.v });
    render();
    panel.querySelector(`.tp-seg[data-key="${key}"] [data-v="${b.dataset.v}"]`)?.focus();
  }
}

function onInput(e) {
  const c = e.target.closest('[data-custom]');
  if (!c) return;
  updateDesign({ theme: 'custom', custom: { [c.dataset.custom]: c.value } });
  panel.querySelectorAll('.tp-theme[data-tid]').forEach((x) => x.setAttribute('aria-pressed', 'false'));
  noteContrast();
}

function onKey(e) { if (e.key === 'Escape') { close(); fab?.focus(); } }
function onOutside(e) { if (panel && !panel.contains(e.target) && !fab.contains(e.target)) close(); }

export function open() {
  if (!panel) {
    panel = document.createElement('section');
    panel.className = 'theme-panel glass glass-strong';
    panel.id = 'theme-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-labelledby', 'tp-title');
    panel.addEventListener('click', onClick);
    panel.addEventListener('input', onInput);
    document.body.appendChild(panel);
  }
  render();
  panel.hidden = false;
  fab?.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onKey);
  setTimeout(() => document.addEventListener('pointerdown', onOutside), 0);
  (panel.querySelector('[aria-pressed="true"]') || panel.querySelector('button'))?.focus();
}

export function close() {
  if (!panel || panel.hidden) return;
  panel.hidden = true;
  fab?.setAttribute('aria-expanded', 'false');
  document.removeEventListener('keydown', onKey);
  document.removeEventListener('pointerdown', onOutside);
}

/** วางปุ่มจานสีลอยไว้มุมขวาล่างของหน้า */
export function mountThemeFab() {
  if (fab) return fab;
  fab = document.createElement('button');
  fab.type = 'button';
  fab.className = 'theme-fab glass glass-strong no-print';
  fab.setAttribute('aria-label', 'ปรับธีมและหน้าตา');
  fab.setAttribute('aria-controls', 'theme-panel');
  fab.setAttribute('aria-expanded', 'false');
  fab.title = 'ปรับธีมและหน้าตา';
  fab.innerHTML = icon('palette');
  fab.addEventListener('click', () => (panel && !panel.hidden ? close() : open()));
  document.body.appendChild(fab);
  renderIcons(fab);
  return fab;
}
