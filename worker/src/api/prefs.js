// ค่าหน้าตาของผู้ใช้ (ตามบัญชี) และค่าเริ่มต้นของบริษัท
import { fail } from '../http.js';
import { now, auditStmt, requireAuth, requireAdmin } from '../db.js';

const ENUMS = {
  icon: ['s', 'm', 'l', 'xl'],
  font: ['s', 'm', 'l', 'xl'],
  radius: ['s', 'm', 'l'],
  style: ['glass', 'aurora', 'clay', 'classic', 'brutal'],
  density: ['compact', 'normal', 'comfy'],
  motion: ['auto', 'reduce', 'full'],
  contrast: ['normal', 'high'],
  bg: ['gradient', 'plain', 'dots', 'grid', 'lines', 'upload'],
  autoDark: ['system', 'time'],
};
const HEX = /^#[0-9a-f]{6}$/i;

/** รับเฉพาะคีย์/ค่าที่รู้จัก ป้องกันการเก็บข้อมูลแปลกปลอมลงฐานข้อมูล */
export function cleanDesign(input) {
  if (input === null || input === undefined) return null;
  if (typeof input !== 'object' || Array.isArray(input)) fail('invalid-argument', 'รูปแบบค่าหน้าตาไม่ถูกต้อง');
  const out = {};
  if (typeof input.theme === 'string' && /^[a-z]{2,20}$/.test(input.theme)) out.theme = input.theme;
  for (const [k, vals] of Object.entries(ENUMS)) if (vals.includes(input[k])) out[k] = input[k];
  const c = input.custom;
  if (c && typeof c === 'object') {
    const custom = {};
    if (c.mode === 'light' || c.mode === 'dark') custom.mode = c.mode;
    if (HEX.test(c.primary || '')) custom.primary = c.primary.toLowerCase();
    if (HEX.test(c.accent || '')) custom.accent = c.accent.toLowerCase();
    if (Object.keys(custom).length) out.custom = custom;
  }
  return Object.keys(out).length ? out : null;
}

/** บันทึกค่าหน้าตาของตัวเอง (prefs = null คือล้างค่า กลับไปใช้ค่าของบริษัท) */
export async function saveMyPrefs(ctx, data) {
  const acc = requireAuth(ctx);
  const prefs = cleanDesign(data.prefs);
  await ctx.db.prepare('UPDATE accounts SET ui_prefs = ?, updated_at = ? WHERE id = ?')
    .bind(prefs ? JSON.stringify(prefs) : '', now(), acc.uid).run();
  return { prefs };
}

/** ตั้ง/ล้างหน้าตาเริ่มต้นของบริษัท (Admin/เจ้าของ) */
export async function setCompanyTheme(ctx, data) {
  const actor = requireAdmin(ctx);
  const theme = cleanDesign(data.theme);
  await ctx.db.batch([
    ctx.db.prepare('UPDATE companies SET theme_default = ?, updated_at = ? WHERE id = ?')
      .bind(theme ? JSON.stringify(theme) : '', now(), actor.companyId),
    auditStmt(ctx.db, actor.companyId, actor, theme ? 'company.themeDefault' : 'company.themeDefaultClear', `companies/${actor.companyId}`, theme || {}),
  ]);
  return { theme };
}
