// ปุ่มจานสีลอยมุมขวาล่าง + แผงตั้งค่าหน้าตา
// สไตล์การ์ด / ธีม (อัตโนมัติตามเครื่องหรือตามเวลา) / กำหนดสีเอง / พื้นหลัง / ขนาด / ความหนาแน่น / การเข้าถึง
// ค่าเริ่มต้นของบริษัท (Admin) และบันทึกในบัญชี (ผ่าน setPanelContext จาก app.js)
import {
  THEMES, STYLES, ICON_SIZES, FONT_SIZES, RADII, DENSITIES, MOTIONS, CONTRASTS, AUTO_DARK, BACKGROUNDS,
  DARK_FROM, DARK_UNTIL, getDesign, applyDesign, updateDesign, resetDesign, buildPalette, getBgImage, setBgImage,
  clearBgImage, getCompanyDefault,
} from './theme.js';
import { icon, renderIcons } from './icons.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
let panel = null;
let fab = null;
/** ctx จาก app.js: { onChange(design|null), isAdmin, saveCompany(design|null), toast(msg, type) } */
let pctx = null;
let syncMsg = '';

export function setPanelContext(c) { pctx = c; }

const card = (t, on) => `<button type="button" class="tp-theme" data-tid="${t.id}" aria-pressed="${on}" title="${esc(t.name)}">
  <span class="tp-dots" aria-hidden="true"><i style="background:${t.bg1}"></i><i style="background:${t.primary}"></i><i style="background:${t.accent}"></i></span>
  <span class="tp-name">${esc(t.name)}</span></button>`;

const styleCard = ([id, name, full], on) => `<button type="button" class="tp-style" data-style-id="${id}" aria-pressed="${on}" title="${esc(full)}">
  <span class="tp-prev" data-s="${id}" aria-hidden="true"><b class="tp-bar"></b><i></i><i class="short"></i></span>
  <span class="tp-name">${esc(name)}</span></button>`;

function bgCard([id, name], on) {
  const img = id === 'upload' ? getBgImage() : '';
  const prev = id === 'upload'
    ? (img ? `<span class="tp-bgprev" data-b="upload-img" style="background-image:url('${img}')"></span>` : `<span class="tp-bgprev" data-b="upload">${icon('image-plus')}</span>`)
    : `<span class="tp-bgprev" data-b="${id}"></span>`;
  return `<button type="button" class="tp-bgopt" data-bg="${id}" aria-pressed="${on}" title="${esc(name)}">${prev}<span class="tp-name">${esc(name)}</span></button>`;
}

const seg = (key, items, value) => `<div class="tp-seg" role="group" data-key="${key}" style="grid-template-columns:repeat(${items.length},minmax(0,1fr))">
  ${items.map(([v, label]) => `<button type="button" data-v="${v}" aria-pressed="${v === value}">${esc(label)}</button>`).join('')}</div>`;

function render() {
  const d = getDesign();
  const light = THEMES.filter((t) => t.mode === 'light');
  const dark = THEMES.filter((t) => t.mode === 'dark');
  const company = getCompanyDefault();
  const scroll = panel.querySelector('.tp-body')?.scrollTop || 0;
  panel.innerHTML = `
    <div class="tp-head"><h2 class="tp-title" id="tp-title">${icon('palette', 'style="width:26px;height:26px"')}ธีมและหน้าตา</h2>
      <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${icon('x')}</button></div>
    <div class="tp-body">
      <p class="tp-section">สไตล์การ์ด</p>
      <div class="tp-grid tp-styles">${STYLES.map((x) => styleCard(x, (d.style || 'glass') === x[0])).join('')}</div>

      <p class="tp-section">ธีมสี</p>
      <button type="button" class="tp-theme tp-auto" data-tid="auto" aria-pressed="${d.theme === 'auto'}">
        <span class="tp-dots" aria-hidden="true"><i style="background:#eef4ff"></i><i style="background:#0b1020"></i></span>
        <span class="tp-name">อัตโนมัติ (สลับสว่าง/มืด)</span></button>
      ${d.theme === 'auto' ? `${seg('autoDark', AUTO_DARK, d.autoDark)}
        <p class="tp-hint">${d.autoDark === 'time' ? `มืดตั้งแต่ ${pad(DARK_FROM)}:00 ถึง ${pad(DARK_UNTIL)}:00 น.` : 'ตามการตั้งค่าโหมดมืดของเครื่อง'}</p>` : ''}
      <p class="tp-label">โทนสว่าง</p><div class="tp-grid">${light.map((t) => card(t, d.theme === t.id)).join('')}</div>
      <p class="tp-label">โทนมืด</p><div class="tp-grid">${dark.map((t) => card(t, d.theme === t.id)).join('')}</div>

      <p class="tp-label">กำหนดสีเอง ${d.theme === 'custom' ? '<span class="tp-badge">กำลังใช้</span>' : ''}</p>
      <div class="tp-custom">
        <label class="tp-color"><input type="color" data-custom="primary" value="${esc(d.custom.primary)}"><span>สีหลัก</span></label>
        <label class="tp-color"><input type="color" data-custom="accent" value="${esc(d.custom.accent)}"><span>สีรอง</span></label>
        ${seg('mode', [['light', 'สว่าง'], ['dark', 'มืด']], d.custom.mode)}
      </div>
      <p class="tp-hint" id="tp-note" aria-live="polite"></p>

      <p class="tp-section">พื้นหลัง</p>
      <div class="tp-grid tp-bgs">${BACKGROUNDS.map((x) => bgCard(x, d.bg === x[0])).join('')}</div>
      ${d.bg === 'upload' && getBgImage() ? `<div class="tp-row"><button type="button" class="btn btn-sm" data-bg-change>${icon('image-plus')}<span>เปลี่ยนรูป</span></button>
        <button type="button" class="btn btn-sm" data-bg-remove>${icon('trash-2')}<span>ลบรูป</span></button></div>` : ''}
      <input type="file" accept="image/*" data-bg-file hidden>

      <p class="tp-section">การแสดงผล</p>
      <p class="tp-label">ขนาดไอคอน</p>${seg('icon', ICON_SIZES, d.icon)}
      <p class="tp-label">ขนาดตัวอักษร</p>${seg('font', FONT_SIZES, d.font)}
      <p class="tp-label">ความโค้งมุม</p>${seg('radius', RADII, d.radius)}
      <p class="tp-label">ความหนาแน่น</p>${seg('density', DENSITIES, d.density)}

      <p class="tp-section">การเข้าถึง</p>
      <p class="tp-label">การเคลื่อนไหว</p>${seg('motion', MOTIONS, d.motion)}
      <p class="tp-label">ความคมชัดของสี</p>${seg('contrast', CONTRASTS, d.contrast)}

      ${pctx?.isAdmin ? `<p class="tp-section">ค่าเริ่มต้นของบริษัท</p>
        <p class="tp-hint">${company ? 'บริษัทมีหน้าตาเริ่มต้นแล้ว ใช้กับผู้ใช้ที่ยังไม่ได้เลือกเอง' : 'ตั้งหน้าตาปัจจุบันเป็นค่าเริ่มต้นของทุกคนในบริษัท (แต่ละคนยังเปลี่ยนเองได้)'}</p>
        <div class="tp-row"><button type="button" class="btn btn-sm btn-primary" data-company-set>${icon('building-2')}<span>ใช้เป็นค่าเริ่มต้นบริษัท</span></button>
        ${company ? `<button type="button" class="btn btn-sm" data-company-clear>${icon('x')}<span>ล้างค่าบริษัท</span></button>` : ''}</div>` : ''}
    </div>
    <div class="tp-foot"><span class="tp-sync" id="tp-sync" aria-live="polite">${esc(syncMsg)}</span>
      <button type="button" class="btn btn-sm" data-reset title="${company ? 'กลับไปใช้หน้าตาเริ่มต้นของบริษัท' : 'กลับไปใช้ค่าเริ่มต้น'}">${icon('rotate-ccw')}คืนค่าเริ่มต้น</button></div>`;
  renderIcons(panel);
  noteContrast();
  const body = panel.querySelector('.tp-body');
  if (body) body.scrollTop = scroll;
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

function setSync(msg) {
  syncMsg = msg;
  const el = panel?.querySelector('#tp-sync');
  if (el) el.textContent = msg;
}

// บันทึกค่าในบัญชี (หน่วงเวลาเล็กน้อย ไม่ส่งทุกครั้งที่ลากเลือกสี)
let syncTimer = null;
function changed(design) {
  if (!pctx?.onChange) return;
  clearTimeout(syncTimer);
  setSync('กำลังบันทึก…');
  syncTimer = setTimeout(async () => {
    try { await pctx.onChange(design); setSync('บันทึกในบัญชีแล้ว'); } catch { setSync('บันทึกในเครื่องนี้แล้ว (ออนไลน์อีกครั้งจะบันทึกในบัญชี)'); }
  }, 700);
}
const commit = (patch) => { const vars = updateDesign(patch); changed(getDesign()); return vars; };

// ---------- ดูตัวอย่างตอนชี้เมาส์ (เฉพาะอุปกรณ์ที่มีเมาส์) ----------
let previewing = false;
const canHover = () => typeof matchMedia === 'function' && matchMedia('(hover: hover) and (pointer: fine)').matches;
function onOver(e) {
  if (!canHover()) return;
  const t = e.target.closest('.tp-theme[data-tid], .tp-style[data-style-id], .tp-bgopt[data-bg]');
  if (!t || t.getAttribute('aria-pressed') === 'true') return;
  const d = getDesign();
  let next = null;
  if (t.dataset.tid) next = { ...d, theme: t.dataset.tid };
  else if (t.dataset.styleId) next = { ...d, style: t.dataset.styleId };
  else if (t.dataset.bg && (t.dataset.bg !== 'upload' || getBgImage())) next = { ...d, bg: t.dataset.bg };
  if (!next) return;
  previewing = true;
  applyDesign(next, { save: false });
}
function onOut(e) {
  if (!previewing) return;
  const from = e.target.closest('.tp-theme, .tp-style, .tp-bgopt');
  if (from && from.contains(e.relatedTarget)) return;
  previewing = false;
  applyDesign(getDesign(), { save: false });
}

/** ย่อรูปที่อัปโหลดให้เล็กพอเก็บในเครื่อง (ยาวสุด 1600px, JPEG) */
function shrinkImage(file) {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith('image/')) { reject(new Error('type')); return; }
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      let q = 0.8; let out = c.toDataURL('image/jpeg', q);
      while (out.length > 900_000 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
      resolve(out);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('decode')); };
    img.src = url;
  });
}
const notify = (msg, type = 'success') => pctx?.toast?.(msg, type);

async function onFile(e) {
  const f = e.target.files?.[0];
  e.target.value = '';
  if (!f) return;
  if (f.size > 15 * 1024 * 1024) { notify('ไฟล์รูปใหญ่เกิน 15 MB กรุณาเลือกรูปที่เล็กลง', 'error'); return; }
  try {
    const data = await shrinkImage(f);
    if (!setBgImage(data)) { notify('พื้นที่เก็บข้อมูลในเบราว์เซอร์ไม่พอ กรุณาเลือกรูปที่เล็กลง', 'error'); return; }
    commit({ bg: 'upload' });
    render();
    notify('ตั้งรูปพื้นหลังแล้ว (รูปเก็บเฉพาะในเครื่องนี้)');
  } catch {
    notify('เปิดไฟล์รูปนี้ไม่ได้ กรุณาเลือกไฟล์ JPG หรือ PNG', 'error');
  }
}

async function onClick(e) {
  if (e.target.closest('[data-close]')) return close();
  previewing = false;
  if (e.target.closest('[data-reset]')) { resetDesign(); render(); changed(null); return; }
  if (e.target.closest('[data-company-set]')) {
    const b = e.target.closest('button'); b.setAttribute('aria-busy', 'true');
    try { await pctx.saveCompany(getDesign()); notify('ตั้งเป็นหน้าตาเริ่มต้นของบริษัทแล้ว'); } catch (err) { notify(err?.message || 'บันทึกไม่สำเร็จ กรุณาลองใหม่', 'error'); }
    render(); return;
  }
  if (e.target.closest('[data-company-clear]')) {
    try { await pctx.saveCompany(null); notify('ล้างหน้าตาเริ่มต้นของบริษัทแล้ว'); } catch (err) { notify(err?.message || 'บันทึกไม่สำเร็จ กรุณาลองใหม่', 'error'); }
    render(); return;
  }
  if (e.target.closest('[data-bg-change]')) { panel.querySelector('[data-bg-file]').click(); return; }
  if (e.target.closest('[data-bg-remove]')) { clearBgImage(); commit({ bg: 'gradient' }); render(); return; }
  const bg = e.target.closest('.tp-bgopt[data-bg]');
  if (bg) {
    if (bg.dataset.bg === 'upload' && !getBgImage()) { panel.querySelector('[data-bg-file]').click(); return; }
    commit({ bg: bg.dataset.bg }); render();
    panel.querySelector(`[data-bg="${CSS.escape(bg.dataset.bg)}"]`)?.focus();
    return;
  }
  const st = e.target.closest('.tp-style[data-style-id]');
  if (st) {
    commit({ style: st.dataset.styleId }); render();
    panel.querySelector(`[data-style-id="${CSS.escape(st.dataset.styleId)}"]`)?.focus();
    return;
  }
  const t = e.target.closest('.tp-theme[data-tid]');
  if (t) {
    commit({ theme: t.dataset.tid }); render();
    panel.querySelector(`[data-tid="${CSS.escape(t.dataset.tid)}"]`)?.focus();
    return;
  }
  const b = e.target.closest('.tp-seg [data-v]');
  if (b) {
    const key = b.parentElement.dataset.key;
    if (key === 'mode') commit({ theme: 'custom', custom: { mode: b.dataset.v } });
    else commit({ [key]: b.dataset.v });
    render();
    panel.querySelector(`.tp-seg[data-key="${key}"] [data-v="${b.dataset.v}"]`)?.focus();
  }
}

function onInput(e) {
  const c = e.target.closest('[data-custom]');
  if (!c) return;
  commit({ theme: 'custom', custom: { [c.dataset.custom]: c.value } });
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
    panel.addEventListener('change', (e) => { if (e.target.matches('[data-bg-file]')) onFile(e); });
    panel.addEventListener('pointerover', onOver);
    panel.addEventListener('pointerout', onOut);
    panel.addEventListener('pointerleave', () => { if (previewing) { previewing = false; applyDesign(getDesign(), { save: false }); } });
    document.body.appendChild(panel);
  }
  syncMsg = pctx?.onChange ? 'ค่าที่เลือกจะบันทึกในบัญชีของคุณ' : 'ค่าที่เลือกบันทึกในเครื่องนี้';
  render();
  panel.hidden = false;
  fab?.setAttribute('aria-expanded', 'true');
  document.addEventListener('keydown', onKey);
  setTimeout(() => document.addEventListener('pointerdown', onOutside), 0);
  (panel.querySelector('[aria-pressed="true"]') || panel.querySelector('button'))?.focus();
}

export function close() {
  if (!panel || panel.hidden) return;
  if (previewing) { previewing = false; applyDesign(getDesign(), { save: false }); }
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
