// Vercel Function: งานตั้งเวลา (เตือนก่อนประชุม, ปล่อยห้องเมื่อไม่ Check-in, หมดเวลาอนุมัติ, ปิดงาน)
// เรียกทุก 5 นาทีจาก GitHub Actions (.github/workflows/cron.yml)
// งานนี้ทำซ้ำได้อย่างปลอดภัย (ทำเฉพาะรายการที่ถึงเวลา) ถ้าตั้ง CRON_SECRET จะบังคับให้ส่ง header มาด้วย
import { runHousekeeping } from '../functions/src/scheduled.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.authorization !== `Bearer ${secret}`) {
    return res.status(401).json({ error: 'unauthorized' });
  }
  try {
    const result = await runHousekeeping();
    return res.status(200).json({ ok: true, ...result, at: new Date().toISOString() });
  } catch (err) {
    console.error(err);
    return res.status(500).json({ ok: false, error: String(err?.message || err) });
  }
}
