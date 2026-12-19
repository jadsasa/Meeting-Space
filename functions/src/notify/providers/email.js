// ช่องทางอีเมลผ่าน Resend (API key เก็บใน Secret Manager: RESEND_API_KEY)
import { Resend } from 'resend';
import { RESEND_API_KEY, EMAIL_FROM } from '../../config.js';
import { logger } from '../../common.js';

let client;
function getClient() {
  const key = RESEND_API_KEY.value();
  if (!key) return null;
  if (!client) client = new Resend(key);
  return client;
}

export const emailProvider = {
  name: 'email',
  isEnabled() {
    try { return Boolean(RESEND_API_KEY.value() && EMAIL_FROM.value()); } catch { return false; }
  },
  /**
   * @param {{to: string[], subject: string, html: string, text: string, tags?: object}} msg
   */
  async send({ to, subject, html, text, idempotencyKey }) {
    const resend = getClient();
    const recipients = [...new Set(to.filter(Boolean).map((e) => e.toLowerCase()))];
    if (!resend || !recipients.length) return { skipped: true };
    // ส่งแยกทีละคนเพื่อไม่เปิดเผยอีเมลผู้รับคนอื่น (สูงสุด 100 ต่อ batch)
    const payload = recipients.map((email) => ({ from: EMAIL_FROM.value(), to: [email], subject, html, text }));
    const results = [];
    for (let i = 0; i < payload.length; i += 100) {
      const chunk = payload.slice(i, i + 100);
      const { data, error } = await resend.batch.send(chunk, idempotencyKey ? { idempotencyKey: `${idempotencyKey}-${i}` } : undefined);
      if (error) {
        logger.error('Resend error', { error, subject });
        throw new Error(`Resend: ${error.message || error.name}`);
      }
      results.push(data);
    }
    return { sent: recipients.length, results };
  },
};
