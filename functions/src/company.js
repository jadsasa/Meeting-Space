// Module 7: แผงควบคุมของเจ้าของบริษัท — ข้อมูลบริษัทและแพ็กเกจ
import { FieldValue, callable, fail, requireCompanyOwner, companyRef, col, audit, str } from './common.js';
import { PLANS } from './config.js';

export const updateCompany = callable(async (request) => {
  const actor = requireCompanyOwner(request);
  const d = request.data || {};
  const ref = companyRef(actor.companyId);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'ไม่พบบริษัท');
  const patch = {};

  if (d.name !== undefined) patch.name = str(d.name, 'ชื่อบริษัท', { min: 2, max: 120, required: true });
  if (d.plan !== undefined) {
    const plan = PLANS[d.plan];
    if (!plan) fail('invalid-argument', 'แพ็กเกจไม่ถูกต้อง');
    const [rooms, users] = await Promise.all([
      col(actor.companyId, 'rooms').where('active', '==', true).count().get(),
      col(actor.companyId, 'users').where('active', '==', true).count().get(),
    ]);
    if (rooms.data().count > plan.maxRooms) fail('failed-precondition', `มีห้องที่ใช้งาน ${rooms.data().count} ห้อง เกินขีดจำกัดของแพ็กเกจ ${plan.label} (${plan.maxRooms} ห้อง) — ปิดใช้งานห้องก่อนเปลี่ยนแพ็กเกจ`);
    if (users.data().count > plan.maxUsers) fail('failed-precondition', `มีผู้ใช้ ${users.data().count} คน เกินขีดจำกัดของแพ็กเกจ ${plan.label} (${plan.maxUsers} คน) — ระงับผู้ใช้ก่อนเปลี่ยนแพ็กเกจ`);
    patch.plan = d.plan;
  }
  if (!Object.keys(patch).length) fail('invalid-argument', 'ไม่มีข้อมูลที่ต้องแก้ไข');

  await ref.update({ ...patch, updatedAt: FieldValue.serverTimestamp() });
  if (patch.name) await audit(actor.companyId, actor, 'company.update', `companies/${actor.companyId}`, { companyName: patch.name });
  if (patch.plan) await audit(actor.companyId, actor, 'company.plan', `companies/${actor.companyId}`, { from: snap.get('plan'), to: patch.plan });
  return { ok: true };
});

/** ส่งข้อมูลแพ็กเกจให้หน้าเว็บ (แหล่งข้อมูลเดียวกับที่ server ใช้บังคับ) */
export const getPlans = callable(async () => ({ plans: PLANS }));
