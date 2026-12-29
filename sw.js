/**
 * IHM Shop POS — Offline-First PWA Service Worker
 * Caches the complete application shell so POS, Udhaar, and Attendance launch
 * and operate reliably even with zero internet connection.
 */
const CACHE_NAME = 'ihm-shop-pos-shell-v23';

const APP_SHELL = [
    './',
    './index.html',
    './manifest.json',
    './css/style.css?v=23',
    './assets/ihm_logo.jpg',
    './js/jsbarcode.min.js',
    './js/supabase-client.js?v=23',
    './js/local-db.js?v=23',
    './js/sync-engine.js?v=23',
    './js/store.js?v=23',
    './js/ui.js?v=23',
    './js/dashboard.js?v=23',
    './js/categories.js?v=23',
    './js/analytics.js?v=23',
    './js/ledger.js?v=23',
    './js/inventory.js?v=23',
    './js/accessories.js?v=23',
    './js/pos.js?v=23',
    './js/credit.js?v=23',
    './js/employees.js?v=23',
    './js/receipts.js?v=23',
    './js/backup.js?v=23',
    './js/attention.js?v=23',
    './js/app.js?v=23'
];

self.addEventListener('install', (event) => {
    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            return Promise.allSettled(APP_SHELL.map((url) => cache.add(url)));
        }).then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(
        caches.keys().then((keys) =>
            Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
        ).then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', (event) => {
    const req = event.request;
    if (req.method !== 'GET') return;

    const url = new URL(req.url);

    // Never cache Supabase API / Auth calls — always go direct to network
    if (url.hostname.includes('supabase.co') || url.pathname.startsWith('/api/')) {
        return;
    }

    // Navigation requests: network-first with offline fallback to cached index.html
    if (req.mode === 'navigate') {
        event.respondWith(
            fetch(req)
                .then((res) => {
                    const copy = res.clone();
                    caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
                    return res;
                })
                .catch(() => caches.match('./index.html') || caches.match('./'))
        );
        return;
    }

    // App shell & CDN scripts/fonts: stale-while-revalidate for instant offline startup
    event.respondWith(
        caches.match(req).then((cached) => {
            const networkFetch = fetch(req)
                .then((res) => {
                    if (res && (res.status === 200 || res.type === 'opaque')) {
                        const copy = res.clone();
                        caches.open(CACHE_NAME).then((cache) => cache.put(req, copy));
                    }
                    return res;
                })
                .catch(() => cached);

            return cached || networkFetch;
        })
    );
});
