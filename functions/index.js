// Cloud Functions v2 — ระบบจองห้องประชุม (Multi-tenant)
import { setGlobalOptions } from 'firebase-functions/v2';
import { REGION } from './src/config.js';

setGlobalOptions({ region: REGION, maxInstances: 10 });

// Module 1: บริษัท / สมาชิก / คำเชิญ
export { healthCheck, registerCompany, createInvite, revokeInvite, getInviteInfo, acceptInvite, updateMember } from './src/auth.js';
