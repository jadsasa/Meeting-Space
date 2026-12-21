// ช่องวันที่แบบไทย: แสดง/พิมพ์เป็น วว/ดด/ปปปป (พ.ศ.) ทุกเบราว์เซอร์ ไม่ขึ้นกับภาษาเครื่อง
// ใช้กับ <input type="date"> ทุกช่องอัตโนมัติ (รวมช่องที่สร้างทีหลังใน modal)
// ช่องเดิมยังอยู่ (ซ่อน) และเก็บค่า YYYY-MM-DD เหมือนเดิม โค้ดเดิมที่อ่าน .value / ฟัง change จึงใช้ได้ต่อ
// พิมพ์ปี ค.ศ. ก็ได้ (เช่น 22/12/2026) ระบบแปลงให้เอง · ปุ่มปฏิทินเปิดตัวเลือกวันที่ของเบราว์เซอร์

const BE = 543;
const nativeValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
const pad = (n) => String(n).padStart(2, '0');

/** "YYYY-MM-DD" → "วว/ดด/ปปปป" (พ.ศ.) */
export function isoToThai(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? `${m[3]}/${m[2]}/${Number(m[1]) + BE}` : '';
}

/** "วว/ดด/ปปปป" (พ.ศ. หรือ ค.ศ., ปี 2 หลัก = พ.ศ. 25xx) → "YYYY-MM-DD" หรือ '' ถ้าไม่ใช่วันที่จริง */
export function thaiToIso(text) {
  const m = /^\s*(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{2}|\d{4})\s*$/.exec(text || '');
  if (!m) return '';
  const d = Number(m[1]);
  const mo = Number(m[2]);
  let y = Number(m[3]);
  if (m[3].length === 2) y += 2500;           // 69 → 2569
  if (y > 2400) y -= BE;                      // พ.ศ. → ค.ศ.
  if (y < 1900 || y > 2200 || mo < 1 || mo > 12 || d < 1) return '';
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1) return ''; // เช่น 31/02
  return `${y}-${pad(mo)}-${pad(d)}`;
}

/** ใส่ / ให้อัตโนมัติขณะพิมพ์ตัวเลข (ถ้าผู้ใช้พิมพ์ / เองในตำแหน่งที่ถูกต้อง เช่น 1/2/2569 จะไม่แตะ) */
function autoSlash(v) {
  if (/^\d{0,2}(\/\d{0,2}(\/\d{0,4})?)?$/.test(v) && !/^\d{3,}/.test(v) && !/^\d{1,2}\/\d{3,}/.test(v)) return v;
  const digits = v.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

let seq = 0;
function enhance(date) {
  if (date.dataset.thaiDate) return;
  date.dataset.thaiDate = '1';
  const wrap = document.createElement('div');
  wrap.className = 'date-field';
  const text = document.createElement('input');
  text.type = 'text';
  text.className = date.className;
  text.inputMode = 'numeric';
  text.autocomplete = 'off';
  text.placeholder = 'วว/ดด/ปปปป';
  text.id = `${date.id || `thd${++seq}`}-text`;
  text.setAttribute('aria-label', `${date.getAttribute('aria-label') || document.querySelector(`label[for="${date.id}"]`)?.textContent?.trim() || 'วันที่'} (วว/ดด/ปปปป)`);
  if (date.style.cssText) text.style.cssText = date.style.cssText;
  text.required = date.required;
  text.disabled = date.disabled;
  date.required = false; // ช่องซ่อนห้ามบังคับกรอก (เบราว์เซอร์โฟกัสช่องซ่อนไม่ได้)
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'date-btn';
  btn.tabIndex = -1;
  btn.setAttribute('aria-label', 'เลือกจากปฏิทิน');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>';
  date.parentNode.insertBefore(wrap, date);
  wrap.append(text, btn, date);
  date.classList.add('date-native');
  date.tabIndex = -1;
  date.setAttribute('aria-hidden', 'true');
  document.querySelectorAll(`label[for="${date.id}"]`).forEach((l) => { l.htmlFor = text.id; });

  const show = () => { text.value = isoToThai(nativeValue.get.call(date)); text.removeAttribute('aria-invalid'); };
  // โค้ดเดิมตั้งค่า date.value ตรง ๆ ได้ → อัปเดตช่องที่แสดงตาม
  Object.defineProperty(date, 'value', {
    configurable: true,
    get() { return nativeValue.get.call(this); },
    set(v) { nativeValue.set.call(this, v); show(); },
  });
  const commit = (fromBlur) => {
    const raw = text.value.trim();
    const iso = raw ? thaiToIso(raw) : '';
    if (raw && !iso) { if (fromBlur) text.setAttribute('aria-invalid', 'true'); return; }
    const outOfRange = iso && ((date.min && iso < date.min) || (date.max && iso > date.max));
    text.toggleAttribute('aria-invalid', Boolean(outOfRange));
    text.setCustomValidity(outOfRange ? `กรุณาเลือกวันที่${date.min && iso < date.min ? `ตั้งแต่ ${isoToThai(date.min)}` : `ไม่เกิน ${isoToThai(date.max)}`}` : '');
    if (iso === nativeValue.get.call(date)) { if (fromBlur && iso) text.value = isoToThai(iso); return; }
    nativeValue.set.call(date, iso);
    if (fromBlur && iso) text.value = isoToThai(iso);
    date.dispatchEvent(new Event('input', { bubbles: true }));
    date.dispatchEvent(new Event('change', { bubbles: true }));
  };
  text.addEventListener('input', (e) => {
    if (e.inputType && e.inputType.startsWith('delete')) { commit(false); return; }
    const pos = text.selectionStart === text.value.length;
    const v = autoSlash(text.value);
    if (v !== text.value && pos) text.value = v;
    if (text.value.replace(/\D/g, '').length >= 8 || thaiToIso(text.value)) commit(false);
    else if (!text.value) commit(false);
  });
  text.addEventListener('blur', () => commit(true));
  text.addEventListener('keydown', (e) => { if (e.key === 'Enter') commit(true); });
  date.addEventListener('change', (e) => { if (e.isTrusted) show(); }); // เลือกจากปฏิทิน
  btn.addEventListener('click', () => {
    if (text.disabled) return;
    try { date.showPicker(); } catch { text.focus(); }
  });
  show();
}

export function enhanceDateInputs(root = document) {
  root.querySelectorAll('input[type="date"]:not([data-thai-date])').forEach(enhance);
}

if (typeof document !== 'undefined' && typeof MutationObserver === 'function') {
  const run = () => {
    enhanceDateInputs();
    new MutationObserver((muts) => {
      for (const m of muts) {
        for (const n of m.addedNodes) {
          if (n.nodeType !== 1) continue;
          if (n.matches?.('input[type="date"]')) enhance(n);
          else if (n.querySelector?.('input[type="date"]')) enhanceDateInputs(n);
        }
      }
    }).observe(document.body, { childList: true, subtree: true });
  };
  if (document.body) run(); else document.addEventListener('DOMContentLoaded', run);
}
