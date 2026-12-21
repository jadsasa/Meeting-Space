// UI helpers: toast, modal, ยืนยัน, สถานะว่าง, ป้องกัน XSS
import { icon, renderIcons, mascot } from './icons.js';

/** escape HTML — ใช้กับข้อมูลจากผู้ใช้ทุกครั้งก่อนใส่ innerHTML */
export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

let toastHost;
export function toast(message, type = 'info', timeout = 4500) {
  if (!toastHost) {
    toastHost = document.createElement('div');
    toastHost.className = 'toasts';
    toastHost.setAttribute('role', 'status');
    toastHost.setAttribute('aria-live', 'polite');
    document.body.appendChild(toastHost);
  }
  const ic = { success: 'circle-check', error: 'circle-x', warning: 'triangle-alert', info: 'info' }[type] || 'info';
  const el = document.createElement('div');
  el.className = `toast glass glass-strong ${type}`;
  el.innerHTML = `${icon(ic)}<div class="msg">${esc(message)}</div>`;
  toastHost.appendChild(el);
  renderIcons(el);
  const remove = () => el.remove();
  el.addEventListener('click', remove);
  setTimeout(remove, type === 'error' ? Math.max(timeout, 7000) : timeout);
}

/** เปิด modal — คืน { el, close } ; ปิดด้วย Esc / คลิกพื้นหลัง / ปุ่ม [data-close] */
export function openModal({ title, body, footer = '', wide = false, onClose } = {}) {
  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  const titleId = `m-${Math.random().toString(36).slice(2)}`;
  backdrop.innerHTML = `
    <div class="modal glass glass-strong ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-labelledby="${titleId}">
      <div class="modal-header">
        <h2 class="h2" id="${titleId}">${esc(title)}</h2>
        <button type="button" class="btn btn-ghost btn-icon btn-sm" data-close aria-label="ปิด">${icon('x')}</button>
      </div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-footer">${footer}</div>` : ''}
    </div>`;
  const prevFocus = document.activeElement;
  document.body.appendChild(backdrop);
  document.body.style.overflow = 'hidden';
  renderIcons(backdrop);

  const close = () => {
    backdrop.remove();
    if (!document.querySelector('.modal-backdrop')) document.body.style.overflow = '';
    document.removeEventListener('keydown', onKey);
    prevFocus?.focus?.();
    onClose?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', onKey);
  backdrop.addEventListener('mousedown', (e) => { if (e.target === backdrop) close(); });
  backdrop.addEventListener('click', (e) => { if (e.target.closest('[data-close]')) close(); });
  // โฟกัสช่องแรกเฉพาะเมื่อผู้ใช้ยังไม่ได้คลิก/พิมพ์ในหน้าต่างนี้ (กันการแย่งโฟกัสขณะกำลังพิมพ์)
  setTimeout(() => {
    if (!backdrop.contains(document.activeElement)) backdrop.querySelector('input:not([type=hidden]),select,textarea,button:not([data-close])')?.focus();
  }, 50);
  return { el: backdrop.querySelector('.modal'), close };
}

export function confirmDialog({ title = 'ยืนยัน', message, confirmText = 'ยืนยัน', danger = false, input } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const { el, close } = openModal({
      title,
      body: `<p style="margin:0;white-space:pre-line">${esc(message)}</p>${input ? `<div class="field" style="margin-top:1rem"><label for="cd-input">${esc(input.label)}</label><textarea id="cd-input" class="input" maxlength="300" placeholder="${esc(input.placeholder || '')}"></textarea></div>` : ''}`,
      footer: `<button class="btn" data-close>ยกเลิก</button><button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmText)}</button>`,
      onClose: () => { if (!done) resolve(false); },
    });
    el.querySelector('[data-ok]').addEventListener('click', () => {
      done = true;
      const value = input ? el.querySelector('#cd-input').value.trim() : true;
      close();
      resolve(input ? { value } : true);
    });
  });
}

/** ทำงานพร้อมสถานะกำลังโหลดบนปุ่ม */
export async function withBusy(button, fn) {
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
  try { return await fn(); } finally {
    if (button) { button.disabled = false; button.removeAttribute('aria-busy'); }
  }
}

export function emptyState(message, sub = '', mood = 'sleep') {
  return `<div class="empty">${mascot(mood)}<div><strong>${esc(message)}</strong>${sub ? `<div class="hint">${esc(sub)}</div>` : ''}</div></div>`;
}

export const loader = () => '<div class="page-loader"><div class="stack" style="width:min(100%,520px)"><div class="skeleton" style="height:28px;width:40%"></div><div class="skeleton" style="height:120px"></div><div class="skeleton" style="height:120px"></div></div></div>';

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('คัดลอกแล้ว', 'success', 2000); }
  catch { toast('คัดลอกไม่สำเร็จ กรุณาคัดลอกด้วยตนเอง', 'warning'); }
}

const scriptCache = new Map();
/** โหลดสคริปต์ CDN (UMD) ครั้งเดียว */
export function loadScript(src) {
  if (!scriptCache.has(src)) {
    scriptCache.set(src, new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = resolve;
      s.onerror = () => { scriptCache.delete(src); reject(new Error(`โหลดไลบรารีไม่สำเร็จ: ${src}`)); };
      document.head.appendChild(s);
    }));
  }
  return scriptCache.get(src);
}

export function formData(form) {
  return Object.fromEntries(new FormData(form).entries());
}

export function debounce(fn, ms = 250) {
  let t;
  return (...args) => { clearTimeout(t); t = setTimeout(() => fn(...args), ms); };
}

export function initials(name = '') {
  const parts = name.trim().split(/\s+/);
  return (parts[0]?.[0] || '?') + (parts[1]?.[0] || '');
}

export const STATUS_TEXT = {
  approved: 'จองแล้ว',
  pending: 'รออนุมัติ',
  rejected: 'ไม่อนุมัติ',
  cancelled: 'ยกเลิกแล้ว',
  released: 'ปล่อยห้อง (ไม่ Check-in)',
  expired: 'หมดเวลาอนุมัติ',
  completed: 'เสร็จสิ้น',
};
export const statusBadge = (s) => `<span class="badge ${esc(s)}">${esc(STATUS_TEXT[s] || s)}</span>`;
export const ROLE_TEXT = { company: 'เจ้าของบริษัท', admin: 'ผู้ดูแลระบบ', approver: 'ผู้อนุมัติ', user: 'ผู้ใช้งาน' };
