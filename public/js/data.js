// ตัวช่วยอ่านข้อมูล Firestore (อ่านอย่างเดียว — การเขียนทำผ่าน Cloud Functions)
import { db, SDK } from './firebase.js';

const fs = await import(`${SDK}/firebase-firestore.js`);
export const { collection, doc, query, where, orderBy, limit, onSnapshot, getDocs, getDoc, Timestamp,
  getCountFromServer, getAggregateFromServer, sum, count } = fs;

export const companyCol = (companyId, name) => collection(db, 'companies', companyId, name);

const byName = (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0) || String(a.name).localeCompare(String(b.name), 'th');

/** ติดตามรายการแบบ realtime — คืนฟังก์ชันยกเลิก */
export function watch(q, cb, onError) {
  return onSnapshot(q, (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (err) => {
    console.error(err);
    onError?.(err);
  });
}

export const watchRooms = (companyId, cb, onError) =>
  watch(companyCol(companyId, 'rooms'), (rows) => cb(rows.sort(byName)), onError);

export const watchEquipment = (companyId, cb, onError) =>
  watch(companyCol(companyId, 'equipment'), (rows) => cb(rows.sort(byName)), onError);

export const watchUsers = (companyId, cb, onError) =>
  watch(companyCol(companyId, 'users'), (rows) => cb(rows.sort((a, b) => String(a.displayName).localeCompare(String(b.displayName), 'th'))), onError);

export async function listOnce(companyId, name) {
  const snap = await getDocs(companyCol(companyId, name));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}
