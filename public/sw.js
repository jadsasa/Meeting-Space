// Service Worker: ให้ติดตั้งเป็นแอปได้ และเปิดหน้าเว็บได้แม้เน็ตหลุดชั่วคราว
// ใช้ "network-first" ทุกไฟล์ → ผู้ใช้ได้เวอร์ชันล่าสุดทุกครั้งที่ออนไลน์ (ไม่มีปัญหาไฟล์ค้างหลัง deploy)
// ไม่แคช /api/* เด็ดขาด (ข้อมูลการจองต้องสดเสมอ และมีข้อมูลส่วนตัว)
const CACHE = 'meeting-space-v1';
const PRECACHE = ['/offline', '/css/app.css', '/favicon.svg', '/icons/icon-192.png', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || url.pathname.startsWith('/api/')) return;

  event.respondWith((async () => {
    try {
      const res = await fetch(req);
      if (res.ok && res.type === 'basic' && !res.redirected) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy)).catch(() => {});
      }
      return res;
    } catch {
      const cached = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (cached) return cached;
      if (req.mode === 'navigate') return (await caches.match('/offline')) || Response.error();
      return Response.error();
    }
  })());
});
