// ==========================================================================
// Service Worker para PWA (OlivePrice) 
// ==========================================================================
// IMPORTANTE: Para obligar a los dispositivos a descargar los nuevos cambios,
// debes cambiar el valor de 'CACHE_NAME'. Por ejemplo: 'oliveprice-v1' -> 'oliveprice-v2'.
// El navegador detectará que este archivo ha cambiado y actualizará la caché.
// ==========================================================================

const CACHE_NAME = 'oliveprice-v1.2'; // <--- ¡CAMBIA ESTO PARA ACTUALIZAR! (v2, v3...)
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './styles/index.css',
    './scripts/app.js',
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
    // Estrategia: Cache First para recursos estáticos (CSS, JS, imágenes, fuentes)
    // Network First para APIs

    // Detectar si es una petición a la API
    if (event.request.url.includes('agrifood/api') || event.request.url.includes('corsproxy.io') || event.request.url.includes('api.allorigins.win')) {
        // Network First para la API: Intentar red, pero no cachear en SW (la app ya gestiona su caché en localStorage)
        // De hecho, la app ya maneja la persistencia de datos. Simplemente pasamos la petición.
        // Opcionalmente podríamos implementar una estrategia NetworkOnly o NetworkFirst aquí, 
        // pero dado que la app usa proxies y localStorage, es más seguro dejar que la app maneje los errores de red.
        return;
    }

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
    event.waitUntil(
        caches.keys().then((keyList) => {
            return Promise.all(keyList.map((key) => {
                if (key !== CACHE_NAME) {
                    // console.log('[Service Worker] Removing old cache', key);
                    return caches.delete(key);
                }
            }));
        })
    );
});
