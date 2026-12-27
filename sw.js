/**
 * Permite abrir la aplicación sin internet. Guarda solo los archivos de la aplicación:
 * los registros, las fotos y la sesión nunca pasan por aquí.
 */
const CACHE = 'viajes-ugr-4.0.0';
const ARCHIVOS = [
  './',
  'assets/icon-180.png',
  'assets/icon-192.png',
  'assets/icon-512.png',
  'assets/icon.svg',
  'css/components.css',
  'css/layout.css',
  'css/table.css',
  'css/tokens.css',
  'css/v4.css',
  'js/app.js',
  'js/components/charts.js',
  'js/components/contextMenu.js',
  'js/components/dataTable.js',
  'js/components/drawer.js',
  'js/components/filterPanel.js',
  'js/components/kpis.js',
  'js/components/modal.js',
  'js/components/recordDetail.js',
  'js/components/recordForm.js',
  'js/components/scopeBar.js',
  'js/components/sidebar.js',
  'js/components/tabs.js',
  'js/components/toast.js',
  'js/components/topbar.js',
  'js/config.js',
  'js/core/actions.js',
  'js/core/pendientesOffline.js',
  'js/core/recordFlows.js',
  'js/core/router.js',
  'js/core/sesion.js',
  'js/core/store.js',
  'js/services/actividadesService.js',
  'js/services/dataSource.js',
  'js/services/mockService.js',
  'js/services/queryModel.js',
  'js/tema.js',
  'js/utils/dom.js',
  'js/utils/exporters.js',
  'js/utils/format.js',
  'js/utils/imagenes.js',
  'js/utils/loadScript.js',
  'js/utils/palette.js',
  'js/utils/pdf.js',
  'js/utils/seguimiento.js',
  'js/utils/stats.js',
  'js/utils/status.js',
  'js/utils/validation.js',
  'js/views/configView.js',
  'js/views/dashboardView.js',
  'js/views/papeleraView.js',
  'js/views/registrosView.js',
  'js/views/seguimientoView.js',
  'manifest.json',
  'vendor/chart-4.4.1.js',
  'vendor/fontawesome/css/all.min.css',
  'vendor/fontawesome/webfonts/fa-regular-400.woff2',
  'vendor/fontawesome/webfonts/fa-solid-900.woff2',
  'vendor/fuentes/fuentes.css',
  'vendor/fuentes/inter-latin-wght-normal.woff2',
  'vendor/fuentes/jetbrains-mono-latin-wght-normal.woff2',
  'vendor/jspdf-4.2.1.js',
  'vendor/jspdf-autotable-5.0.9.js',
  'vendor/supabase-2.121.0.js',
  'vendor/xlsx-0.18.5.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARCHIVOS.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith('viajes-ugr-') && k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

async function responder(req) {
  const c = await caches.open(CACHE);
  const url = new URL(req.url);
  const guardado = await c.match(req, { ignoreSearch: true }) || (req.mode === 'navigate' ? await c.match('./') : undefined);
  if (guardado && url.pathname.includes('/vendor/')) return guardado; // versión fija en el nombre
  const red = fetch(req).then((r) => { if (r.ok && guardado) c.put(url.pathname, r.clone()); return r; });
  if (!guardado) return red;
  red.catch(() => {});
  // Con señal débil no se espera más de 4 segundos
  return Promise.race([red, new Promise((_, mal) => { setTimeout(() => mal(new Error('lento')), 4000); })]).catch(() => guardado);
}
self.addEventListener('fetch', (e) => {
  if (e.request.method === 'GET' && new URL(e.request.url).origin === self.location.origin) e.respondWith(responder(e.request));
});
