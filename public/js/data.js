// อ่านข้อมูลแบบใกล้ realtime: โหลดซ้ำเป็นรอบ + โหลดทันทีเมื่อมีการแก้ไขข้อมูล / กลับมาที่แท็บ
import { call } from './api.js';

const DEFAULT_INTERVAL = 20_000;

/**
 * เรียก fetcher ซ้ำเป็นรอบ แล้วส่งผลให้ cb — คืนฟังก์ชันหยุด
 * โหลดใหม่ทันทีเมื่อ: มีการบันทึกข้อมูล (event data-changed), กลับมาที่แท็บ, ออนไลน์อีกครั้ง
 */
export function poll(fetcher, cb, { interval = DEFAULT_INTERVAL, onError } = {}) {
  let stopped = false;
  let timer = null;
  let running = false;
  let again = false;
  let last;

  const run = async () => {
    if (stopped) return;
    if (running) { again = true; return; }
    running = true;
    clearTimeout(timer);
    try {
      const value = await fetcher();
      // วาดใหม่เฉพาะเมื่อข้อมูลเปลี่ยน — กันหน้าจอกะพริบ/animation เล่นซ้ำทุกรอบ
      const sig = JSON.stringify(value);
      if (!stopped && sig !== last) { last = sig; cb(value); }
    } catch (err) {
      if (!stopped) { console.error(err); onError?.(err); }
    } finally {
      running = false;
      if (!stopped) {
        if (again) { again = false; run(); } else timer = setTimeout(run, document.hidden ? interval * 3 : interval);
      }
    }
  };
  const onVisible = () => { if (!document.hidden) run(); };
  document.addEventListener('data-changed', run);
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('online', run);
  run();
  return () => {
    stopped = true;
    clearTimeout(timer);
    document.removeEventListener('data-changed', run);
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('online', run);
  };
}

export const watchRooms = (_companyId, cb, onError) => poll(async () => (await call('listRooms')).rooms, cb, { interval: 60_000, onError });
export const watchEquipment = (_companyId, cb, onError) => poll(async () => (await call('listEquipment')).equipment, cb, { interval: 60_000, onError });
export const watchUsers = (_companyId, cb, onError) => poll(async () => (await call('listUsers')).users, cb, { interval: 60_000, onError });

/** การจองในช่วงเวลา (ใช้กับปฏิทิน) */
export const watchBookings = (params, cb, onError) => poll(async () => (await call('listBookings', params())).bookings, cb, { onError });
