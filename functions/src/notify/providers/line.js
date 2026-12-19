// ช่องทาง LINE Messaging API (เตรียมไว้ — ปิดอยู่จนกว่าจะตั้งค่า)
// หมายเหตุ: ไม่ใช้ LINE Notify เพราะปิดบริการแล้ว (31 มี.ค. 2025)
//
// วิธีเปิดใช้:
// 1) สร้าง Messaging API channel ที่ LINE Developers Console แล้วออก Channel access token (long-lived)
// 2) firebase functions:secrets:set LINE_CHANNEL_ACCESS_TOKEN
// 3) ในไฟล์นี้ เปลี่ยน LINE_ENABLED เป็น true และ uncomment บรรทัด defineSecret
// 4) เพิ่ม LINE_TOKEN ใน secrets ของฟังก์ชันที่ส่งแจ้งเตือน (ดู NOTIFY_SECRETS ใน notify/index.js)
// 5) เก็บ LINE userId ของผู้ใช้ใน companies/{companyId}/users/{uid}.lineUserId
//    (ได้จาก webhook event เมื่อผู้ใช้แอดบัญชี LINE OA หรือจาก LINE Login)
// import { defineSecret } from 'firebase-functions/params';
// export const LINE_TOKEN = defineSecret('LINE_CHANNEL_ACCESS_TOKEN');
import { logger } from '../../common.js';

export const LINE_ENABLED = false;
export const LINE_TOKEN = null;

const PUSH_URL = 'https://api.line.me/v2/bot/message/push';

export const lineProvider = {
  name: 'line',
  isEnabled() {
    return LINE_ENABLED && Boolean(LINE_TOKEN?.value?.());
  },
  /** @param {{lineUserIds: string[], text: string}} msg */
  async send({ lineUserIds, text }) {
    if (!this.isEnabled()) return { skipped: true };
    const ids = [...new Set((lineUserIds || []).filter(Boolean))];
    const results = await Promise.allSettled(ids.map(async (to) => {
      const res = await fetch(PUSH_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${LINE_TOKEN.value()}` },
        body: JSON.stringify({ to, messages: [{ type: 'text', text: text.slice(0, 5000) }] }),
      });
      if (!res.ok) throw new Error(`LINE ${res.status}: ${await res.text()}`);
    }));
    const failed = results.filter((r) => r.status === 'rejected');
    if (failed.length) logger.warn('LINE push failed', { count: failed.length, reason: String(failed[0].reason) });
    return { sent: ids.length - failed.length, failed: failed.length };
  },
};
