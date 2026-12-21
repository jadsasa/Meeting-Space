// App shell: router (hash), เมนูตามบทบาท, ข้อมูลผู้ใช้
import './date-input.js'; // ช่องวันที่ วว/ดด/ปปปป (พ.ศ.) ทุกช่อง
import './pwa.js';
import { requireSession, logout } from './session.js';
import { thaiError, call } from './api.js';
import { poll } from './data.js';
import { esc, initials, ROLE_TEXT, loader, toast } from './ui.js';
import { icon, renderIcons, logo, lockArt, mascot } from './icons.js';
import { applyDesign, getDesign, baseDesign, setCompanyDefault, isUserChosen, getBgImage } from './theme.js';
import { mountThemeFab, setPanelContext } from './theme-panel.js';
import { maybeAutoSetup } from './views/setup-wizard.js';

/**
 * เส้นทางทั้งหมดของแอป
 * roles: บทบาทที่เข้าได้ (ไม่ระบุ = ทุกคน), group: หัวข้อในเมนู
 * แต่ละ view export render(container, ctx) และคืนฟังก์ชัน cleanup ได้
 */
const ROUTES = [
  { path: '/calendar', title: 'ปฏิทินห้องประชุม', icon: 'calendar-days', group: 'ทั่วไป', load: () => import('./views/calendar.js') },
  { path: '/my-bookings', title: 'การจองของฉัน', icon: 'calendar-check', group: 'ทั่วไป', load: () => import('./views/my-bookings.js') },
  { path: '/profile', title: 'โปรไฟล์ของฉัน', icon: 'user-cog', group: 'ทั่วไป', load: () => import('./views/profile.js') },
  { path: '/admin/approvals', title: 'อนุมัติการจอง', icon: 'inbox', group: 'งานอนุมัติ', roles: ['admin', 'company', 'approver'], badge: 'pending', load: () => import('./views/admin-approvals.js') },
  { path: '/admin/rooms', title: 'ห้องประชุม', icon: 'door-open', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-rooms.js') },
  { path: '/admin/equipment', title: 'อุปกรณ์', icon: 'monitor', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-equipment.js') },
  { path: '/admin/users', title: 'ผู้ใช้งาน', icon: 'users', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-users.js') },
  { path: '/admin/reports', title: 'รายงาน', icon: 'chart-column', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-reports.js') },
  { path: '/admin/settings', title: 'กฎการจอง', icon: 'settings', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-settings.js') },
  { path: '/admin/audit', title: 'ประวัติการใช้งาน', icon: 'history', group: 'ผู้ดูแลระบบ', roles: ['admin', 'company'], load: () => import('./views/admin-audit.js') },
  { path: '/company', title: 'ข้อมูลบริษัท', icon: 'building-2', group: 'เจ้าของบริษัท', roles: ['company'], load: () => import('./views/company.js') },
];
const DEFAULT_PATH = '/calendar';

const view = document.getElementById('view');
const shell = document.getElementById('shell');
const titleEl = document.getElementById('page-title');
let cleanup = null;
let renderToken = 0;

const ctx = await requireSession();
const allowed = ROUTES.filter((r) => !r.roles || r.roles.includes(ctx.role));

// ---------- ส่วนหัว / เมนู ----------
document.getElementById('brand').innerHTML = `${logo()}<span>จองห้องประชุม<small>${esc(ctx.company.name || '')}</small></span>`;
const displayName = ctx.profile.displayName || ctx.user.displayName || ctx.user.email;
document.getElementById('user-name').textContent = displayName;
document.getElementById('user-role').textContent = ROLE_TEXT[ctx.role] || '';
document.getElementById('avatar').textContent = initials(displayName).toUpperCase();
document.getElementById('logout').addEventListener('click', logout);
setupDesign();
mountThemeFab();

/**
 * หน้าตา: ค่าในบัญชี > ค่าที่เลือกไว้ในเครื่องนี้ (ของผู้ใช้คนเดียวกัน) > ค่าเริ่มต้นของบริษัท > ค่าของระบบ
 * เปลี่ยนในแผงธีมแล้วบันทึกในบัญชี จึงตามไปทุกเครื่อง
 */
function setupDesign() {
  const OWNER_KEY = 'mrb-design-uid';
  let owner = null;
  try { owner = localStorage.getItem(OWNER_KEY); } catch { /* ignore */ }
  const remember = () => { try { localStorage.setItem(OWNER_KEY, ctx.user.uid); } catch { /* ignore */ } };
  const savePrefs = (d) => call('saveMyPrefs', { prefs: d });
  setCompanyDefault(ctx.company.themeDefault || null);
  const server = ctx.user.uiPrefs;
  const sameUser = !owner || owner === ctx.user.uid;
  if (server) {
    const base = baseDesign();
    const d = { ...base, ...server, custom: { ...base.custom, ...(server.custom || {}) } };
    if (d.bg === 'upload' && !getBgImage()) d.bg = 'gradient'; // รูปพื้นหลังเก็บเฉพาะเครื่องที่อัปโหลด
    applyDesign(d, { source: 'user' });
  } else if (sameUser && isUserChosen()) {
    applyDesign(getDesign());
    savePrefs(getDesign()).catch(() => {}); // ค่าที่เคยเลือกในเครื่องนี้ ย้ายขึ้นบัญชี
  } else {
    applyDesign(baseDesign(), { source: 'default' });
  }
  remember();
  setPanelContext({
    isAdmin: ctx.isAdmin,
    toast,
    onChange: (d) => savePrefs(d),
    saveCompany: async (d) => {
      try { await call('setCompanyTheme', { theme: d }); } catch (err) { throw new Error(thaiError(err)); }
      ctx.company.themeDefault = d;
      setCompanyDefault(d);
      if (!isUserChosen()) applyDesign(baseDesign(), { source: 'default' });
    },
  });
  // Admin เปลี่ยนค่าเริ่มต้นของบริษัท: ผู้ใช้ที่ยังไม่ได้เลือกเองเห็นผลในรอบตรวจถัดไป
  document.addEventListener('settingschange', () => {
    setCompanyDefault(ctx.company.themeDefault || null);
    if (!isUserChosen()) applyDesign(baseDesign(), { save: false });
  });
}

const nav = document.getElementById('nav');
let lastGroup = '';
nav.innerHTML = allowed.map((r) => {
  const head = r.group !== lastGroup ? `<div class="nav-title">${esc(r.group)}</div>` : '';
  lastGroup = r.group;
  return `${head}<a href="#${r.path}" data-path="${r.path}">${icon(r.icon)}<span>${esc(r.title)}</span>${r.badge ? `<span class="count" data-badge="${r.badge}" hidden></span>` : ''}</a>`;
}).join('');
renderIcons(document.getElementById('shell'));

const toggle = document.getElementById('menu-toggle');
const setNav = (open) => {
  shell.dataset.navOpen = String(open);
  toggle.setAttribute('aria-expanded', String(open));
};
toggle.addEventListener('click', () => setNav(shell.dataset.navOpen !== 'true'));
document.getElementById('scrim').addEventListener('click', () => setNav(false));

/** ให้ view อื่นอัปเดตตัวเลขบนเมนูได้ (เช่น จำนวนรออนุมัติ) */
ctx.setBadge = (key, n) => {
  const el = nav.querySelector(`[data-badge="${key}"]`);
  if (!el) return;
  el.hidden = !n;
  el.textContent = n > 99 ? '99+' : String(n);
};
ctx.navigate = (path) => { location.hash = `#${path}`; };

// จำนวนรายการรออนุมัติบนเมนู (Admin)
if (ctx.isApprover) {
  poll(async () => (await call('countPending')).count, (n) => ctx.setBadge('pending', n), { interval: 45_000 });
}

// ---------- Router ----------
function parseHash() {
  const raw = location.hash.replace(/^#/, '') || DEFAULT_PATH;
  const [path, query = ''] = raw.split('?');
  return { path: path === '/' ? DEFAULT_PATH : path, params: new URLSearchParams(query) };
}

async function render() {
  const { path, params } = parseHash();
  const route = allowed.find((r) => r.path === path);
  setNav(false);
  if (typeof cleanup === 'function') { try { cleanup(); } catch { /* ignore */ } }
  cleanup = null;
  const token = ++renderToken;

  nav.querySelectorAll('a[data-path]').forEach((a) => {
    if (a.dataset.path === path) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });

  if (!route) {
    const exists = ROUTES.some((r) => r.path === path);
    titleEl.textContent = exists ? 'ไม่มีสิทธิ์เข้าถึง' : 'ไม่พบหน้านี้';
    view.innerHTML = `<section class="glass card fade-in-up"><div class="empty">${exists ? lockArt() : mascot('lost')}<strong>${exists ? 'หน้านี้สำหรับผู้ดูแลระบบเท่านั้น' : 'ไม่พบหน้าที่คุณต้องการ'}</strong><a class="btn btn-primary" href="#${DEFAULT_PATH}">กลับหน้าปฏิทิน</a></div></section>`;
    return;
  }

  titleEl.textContent = route.title;
  document.title = `${route.title} — ระบบจองห้องประชุม`;
  view.innerHTML = loader();
  try {
    const mod = await route.load();
    if (token !== renderToken) return; // ผู้ใช้เปลี่ยนหน้าระหว่างโหลด
    view.innerHTML = '';
    cleanup = await mod.render(view, { ...ctx, params });
    renderIcons(view);
    view.focus({ preventScroll: true });
  } catch (err) {
    console.error(err);
    if (token !== renderToken) return;
    view.innerHTML = `<section class="glass card"><div class="empty">${mascot('sad')}<strong>โหลดหน้านี้ไม่สำเร็จ</strong><span class="hint">${esc(err.thai || thaiError(err))}</span><button class="btn" onclick="location.reload()">ลองใหม่</button></div></section>`;
  }
}

window.addEventListener('hashchange', render);
window.addEventListener('unhandledrejection', (e) => {
  if (e.reason?.code === 'permission-denied') toast(e.reason.thai || 'คุณไม่มีสิทธิ์เข้าถึงข้อมูลนี้', 'error');
});
render();
maybeAutoSetup(ctx); // บริษัทที่ยังไม่มีห้อง: เปิดตัวช่วยตั้งค่าครั้งแรกให้ Admin
