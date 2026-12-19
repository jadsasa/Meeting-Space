// Module 1: บริษัท สมาชิก Custom Claims และคำเชิญ
import {
  db, adminAuth, FieldValue, Timestamp, callable, fail, requireAuth, requireAdmin, requireMember,
  companyRef, col, audit, str, int, email, randomCode, isAdminRole, logger,
} from './common.js';
import { DEFAULT_SETTINGS, DEFAULT_PLAN, PLANS, REGION, APP_URL } from './config.js';

/** ตรวจว่า Functions เข้าถึง Firestore ได้ (ใช้ในหน้า health check ไม่ต้องล็อกอิน) */
export const healthCheck = callable(async () => {
  let firestore = 'ok';
  try {
    await db.collection('companies').limit(1).get();
  } catch (err) {
    firestore = `error: ${err.code || err.message}`;
  }
  return { ok: firestore === 'ok', region: REGION, firestore, time: new Date().toISOString() };
});

async function setClaims(uid, companyId, role) {
  await adminAuth.setCustomUserClaims(uid, { companyId, role });
}

/** สมัครบริษัทใหม่: ผู้ใช้สมัคร Email/Password ฝั่ง client ก่อน แล้วเรียกฟังก์ชันนี้เพื่อสร้างบริษัท */
export const registerCompany = callable(async (request) => {
  const auth = requireAuth(request);
  if (auth.token.companyId) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const companyName = str(request.data?.companyName, 'ชื่อบริษัท', { min: 2, max: 120, required: true });
  const displayName = str(request.data?.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });

  const user = await adminAuth.getUser(auth.uid);
  if (!user.email) fail('failed-precondition', 'บัญชีนี้ไม่มีอีเมล');

  const cRef = db.collection('companies').doc();
  const now = FieldValue.serverTimestamp();
  const batch = db.batch();
  batch.set(cRef, {
    name: companyName,
    ownerUid: auth.uid,
    ownerEmail: user.email,
    plan: DEFAULT_PLAN,
    status: 'active',
    createdAt: now,
    updatedAt: now,
  });
  batch.set(cRef.collection('settings').doc('general'), { ...DEFAULT_SETTINGS, updatedAt: now });
  batch.set(cRef.collection('users').doc(auth.uid), {
    uid: auth.uid,
    email: user.email,
    displayName,
    role: 'company',
    active: true,
    createdAt: now,
    claimsUpdatedAt: now,
  });
  await batch.commit();

  try {
    await setClaims(auth.uid, cRef.id, 'company');
    await adminAuth.updateUser(auth.uid, { displayName });
  } catch (err) {
    logger.error('registerCompany: set claims failed, rolling back', { err: String(err) });
    await db.recursiveDelete(cRef);
    fail('internal', 'สร้างบริษัทไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
  }

  await audit(cRef.id, { uid: auth.uid, email: user.email, name: displayName }, 'company.create', `companies/${cRef.id}`, { companyName });
  return { companyId: cRef.id };
});

/** สร้างคำเชิญ (ลิงก์ + โค้ด) — Admin เชิญ user ได้, เจ้าของบริษัทเชิญ admin ได้ */
export const createInvite = callable(async (request) => {
  const actor = requireAdmin(request);
  const role = request.data?.role === 'admin' ? 'admin' : 'user';
  if (role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่เชิญผู้ดูแลระบบได้');
  const targetEmail = email(request.data?.email, 'อีเมลผู้ถูกเชิญ', false);
  const expiresInDays = int(request.data?.expiresInDays, 'อายุคำเชิญ', { min: 1, max: 30, fallback: 7 });
  const maxUses = targetEmail ? 1 : int(request.data?.maxUses, 'จำนวนครั้งที่ใช้ได้', { min: 1, max: 500, fallback: 1 });

  const code = randomCode(10);
  const expiresAt = Timestamp.fromMillis(Date.now() + expiresInDays * 86_400_000);
  const company = await companyRef(actor.companyId).get();

  const batch = db.batch();
  batch.set(db.collection('inviteCodes').doc(code), { companyId: actor.companyId });
  batch.set(col(actor.companyId, 'invites').doc(code), {
    code,
    role,
    email: targetEmail,
    maxUses,
    uses: 0,
    expiresAt,
    revoked: false,
    companyName: company.get('name') || '',
    createdBy: actor.uid,
    createdByEmail: actor.email,
    createdAt: FieldValue.serverTimestamp(),
  });
  await batch.commit();
  await audit(actor.companyId, actor, 'invite.create', `invites/${code}`, { role, email: targetEmail, maxUses, expiresInDays });

  const base = APP_URL.value().replace(/\/$/, '');
  return { code, link: `${base}/join?code=${code}`, expiresAt: expiresAt.toMillis() };
});

export const revokeInvite = callable(async (request) => {
  const actor = requireAdmin(request);
  const code = str(request.data?.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const ref = col(actor.companyId, 'invites').doc(code);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'ไม่พบคำเชิญนี้');
  await db.batch().update(ref, { revoked: true, revokedAt: FieldValue.serverTimestamp() })
    .delete(db.collection('inviteCodes').doc(code)).commit();
  await audit(actor.companyId, actor, 'invite.revoke', `invites/${code}`);
  return { ok: true };
});

/** ดูข้อมูลคำเชิญก่อนตอบรับ (แสดงชื่อบริษัท) — ไม่ต้องล็อกอิน */
export const getInviteInfo = callable(async (request) => {
  const code = str(request.data?.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const invite = await loadInvite(code);
  return { companyName: invite.companyName, role: invite.role, email: invite.email || '', expiresAt: invite.expiresAt.toMillis() };
});

async function loadInvite(code, tx) {
  const pointerRef = db.collection('inviteCodes').doc(code);
  const pointer = tx ? await tx.get(pointerRef) : await pointerRef.get();
  if (!pointer.exists) fail('not-found', 'โค้ดคำเชิญไม่ถูกต้องหรือถูกยกเลิกแล้ว');
  const ref = col(pointer.get('companyId'), 'invites').doc(code);
  const snap = tx ? await tx.get(ref) : await ref.get();
  if (!snap.exists) fail('not-found', 'โค้ดคำเชิญไม่ถูกต้องหรือถูกยกเลิกแล้ว');
  const inv = snap.data();
  if (inv.revoked) fail('failed-precondition', 'คำเชิญนี้ถูกยกเลิกแล้ว');
  if (inv.expiresAt.toMillis() < Date.now()) fail('deadline-exceeded', 'คำเชิญนี้หมดอายุแล้ว กรุณาขอคำเชิญใหม่จากผู้ดูแล');
  if (inv.uses >= inv.maxUses) fail('resource-exhausted', 'คำเชิญนี้ถูกใช้ครบจำนวนแล้ว');
  return { ...inv, companyId: pointer.get('companyId'), ref };
}

/** ตอบรับคำเชิญ: เพิ่มเป็นสมาชิกบริษัทและตั้ง Custom Claims */
export const acceptInvite = callable(async (request) => {
  const auth = requireAuth(request);
  if (auth.token.companyId) fail('failed-precondition', 'บัญชีนี้เป็นสมาชิกบริษัทอยู่แล้ว');
  const code = str(request.data?.code, 'โค้ดคำเชิญ', { max: 20, required: true }).toUpperCase();
  const displayName = str(request.data?.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  const user = await adminAuth.getUser(auth.uid);
  const userEmail = (user.email || '').toLowerCase();

  const result = await db.runTransaction(async (tx) => {
    const inv = await loadInvite(code, tx);
    if (inv.email && inv.email !== userEmail) fail('permission-denied', `คำเชิญนี้สำหรับอีเมล ${inv.email} เท่านั้น`);
    const company = await tx.get(companyRef(inv.companyId));
    if (!company.exists || company.get('status') !== 'active') fail('failed-precondition', 'บริษัทนี้ไม่ได้เปิดใช้งาน');
    const plan = PLANS[company.get('plan')] || PLANS[DEFAULT_PLAN];
    const activeUsers = (await tx.get(col(inv.companyId, 'users').where('active', '==', true).count())).data().count;
    if (activeUsers >= plan.maxUsers) fail('resource-exhausted', `บริษัทมีผู้ใช้ครบตามแพ็กเกจ ${plan.label} (${plan.maxUsers} คน) แล้ว`);

    const now = FieldValue.serverTimestamp();
    tx.set(col(inv.companyId, 'users').doc(auth.uid), {
      uid: auth.uid,
      email: userEmail,
      displayName,
      role: inv.role,
      active: true,
      invitedBy: inv.createdBy,
      inviteCode: code,
      createdAt: now,
      claimsUpdatedAt: now,
    });
    tx.update(inv.ref, { uses: FieldValue.increment(1), lastUsedAt: now });
    if (inv.uses + 1 >= inv.maxUses) tx.delete(db.collection('inviteCodes').doc(code));
    audit(inv.companyId, { uid: auth.uid, email: userEmail, name: displayName }, 'member.join', `users/${auth.uid}`, { code, role: inv.role }, tx);
    return { companyId: inv.companyId, role: inv.role };
  });

  await setClaims(auth.uid, result.companyId, result.role);
  await adminAuth.updateUser(auth.uid, { displayName });
  return result;
});

/** แก้ไขสมาชิก: เปลี่ยนบทบาท / ระงับ / เปิดใช้ / แก้ชื่อ */
export const updateMember = callable(async (request) => {
  const actor = requireMember(request);
  const uid = str(request.data?.uid, 'ผู้ใช้', { max: 128, required: true });
  const ref = col(actor.companyId, 'users').doc(uid);
  const snap = await ref.get();
  if (!snap.exists) fail('not-found', 'ไม่พบผู้ใช้นี้ในบริษัท');
  const target = snap.data();
  const isSelf = uid === actor.uid;
  const patch = {};

  if (request.data?.displayName !== undefined) {
    if (!isSelf && !isAdminRole(actor.role)) fail('permission-denied', 'แก้ไขได้เฉพาะชื่อของตัวเอง');
    patch.displayName = str(request.data.displayName, 'ชื่อ-นามสกุล', { min: 2, max: 80, required: true });
  }

  const wantsRole = request.data?.role !== undefined;
  const wantsActive = request.data?.active !== undefined;
  if (wantsRole || wantsActive) {
    if (!isAdminRole(actor.role)) fail('permission-denied', 'เฉพาะผู้ดูแลระบบเท่านั้น');
    if (isSelf) fail('failed-precondition', 'ไม่สามารถเปลี่ยนบทบาทหรือระงับบัญชีของตัวเองได้');
    if (target.role === 'company') fail('permission-denied', 'ไม่สามารถแก้ไขบัญชีเจ้าของบริษัทได้');
    if (target.role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่แก้ไขผู้ดูแลระบบได้');
  }
  if (wantsRole) {
    const role = request.data.role;
    if (!['admin', 'user'].includes(role)) fail('invalid-argument', 'บทบาทไม่ถูกต้อง');
    if (role === 'admin' && actor.role !== 'company') fail('permission-denied', 'เฉพาะเจ้าของบริษัทที่แต่งตั้งผู้ดูแลระบบได้');
    patch.role = role;
  }
  if (wantsActive) patch.active = request.data.active === true;

  if (!Object.keys(patch).length) fail('invalid-argument', 'ไม่มีข้อมูลที่ต้องแก้ไข');

  if (patch.role || patch.active !== undefined) {
    const role = patch.role || target.role;
    const active = patch.active ?? target.active;
    // ระงับ = ปิดบัญชี Auth + ลบ claims, เปิดใช้ = คืน claims
    if (active) await setClaims(uid, actor.companyId, role);
    else await adminAuth.setCustomUserClaims(uid, {});
    await adminAuth.updateUser(uid, { disabled: !active });
    await adminAuth.revokeRefreshTokens(uid);
    patch.claimsUpdatedAt = FieldValue.serverTimestamp();
  }
  if (patch.displayName) await adminAuth.updateUser(uid, { displayName: patch.displayName });

  patch.updatedAt = FieldValue.serverTimestamp();
  await ref.update(patch);
  await audit(actor.companyId, actor, 'member.update', `users/${uid}`, { ...patch, updatedAt: undefined, claimsUpdatedAt: undefined, email: target.email });
  return { ok: true };
});
