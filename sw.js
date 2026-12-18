// ==========================================================================
// Service Worker para PWA (OlivePrice) 
// ==========================================================================
// IMPORTANTE: Para obligar a los dispositivos a descargar los nuevos cambios,
// debes cambiar el valor de 'CACHE_NAME'. Por ejemplo: 'oliveprice-v1' -> 'oliveprice-v2'.
// El navegador detectará que este archivo ha cambiado y actualizará la caché.
// ==========================================================================

const CACHE_NAME = 'oliveprice-v1.3';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './styles/index.css',
    './scripts/app.js',
    './data/olive-oil.json',
    './assets/icon_pwa.svg',
    './assets/olive_branch_header.svg',
    'https://cdn.jsdelivr.net/npm/chart.js@4.4.1/dist/chart.umd.min.js',
    'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap'
];

self.addEventListener('install', (event) => {
    // Forzar al nuevo Service Worker a activarse inmediatamente (sin esperar a reiniciar)
    self.skipWaiting();

    event.waitUntil(
        caches.open(CACHE_NAME).then((cache) => {
            // console.log('[Service Worker] Caching all: app shell and content');
            return cache.addAll(ASSETS_TO_CACHE);
        })
    );
});

self.addEventListener('fetch', (event) => {
    if (event.request.url.endsWith('/data/olive-oil.json')) {
        event.respondWith(
            fetch(event.request)
                .then((response) => {
                    if (response.ok) {
                        return caches.open(CACHE_NAME)
                            .then(cache => cache.put(event.request, response.clone()))
                            .then(() => response);
                    }
                    return response;
                })
                .catch(() => caches.match(event.request))
        );
        return;
    }

    // Estrategia: Cache First para recursos estáticos (CSS, JS, imágenes, fuentes)
    // Network First para APIs

    event.respondWith(
        caches.match(event.request).then((response) => {
            // Si está en cache, devolverlo
            if (response) {
                return response;
            }
            // Si no, ir a la red
            return fetch(event.request);
        })
    );
});

self.addEventListener('activate', (event) => {
    event.waitUntil(Promise.all([
        caches.keys().then((keyList) => {
            return Promise.all(keyList.map((key) => {
                if (key !== CACHE_NAME) {
                    // console.log('[Service Worker] Removing old cache', key);
                    return caches.delete(key);
                }
            }));
        }),
        self.clients.claim()
    ]));
});
