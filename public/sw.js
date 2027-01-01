/**
 * Service Worker para Atom PWA
 * Suporta cache estático e instalação como aplicativo autônomo.
 */

const CACHE_NAME = 'atom-v86';
const STATIC_ASSETS = [
  '/',
  '/index.html',
  '/manifest.json',
  '/css/style.css',
  '/css/themes.css',
  '/css/atom-char.css',
  '/css/atom-cubo.css',
  '/css/atom-ui.css',
  '/css/focus.css',
  '/css/minimal.css',
  '/css/tela.css',
  '/css/conversa.css',
  '/css/ajustes.css',
  '/js/app.js',
  '/js/tela.js',
  '/js/ajustes.js',
  '/js/campo-chave.js',
  '/js/modelos.js',
  '/js/preferencias.js',
  '/js/avisos.js',
  '/js/mensagens.js',
  '/js/arquivo-texto.js',
  '/js/api.js',
  '/js/audio.js',
  '/js/voz-atom.js',
  '/voz/trabalho.js',
  '/voz/ort.js',
  '/voz/sons.js',
  '/voz/leitura.js',
  '/js/live.js',
  '/js/live-gpt.js',
  '/js/ligacoes.js',
  '/js/live-muse.js',
  '/js/live-gpt-live.js',
  '/js/live-grok.js',
  '/js/live-duplex.js',
  '/js/gasto.js',
  '/js/atom-char.js',
  '/js/atom-cubo.js',
  '/js/atom-clock.js',
  '/css/atom-clock.css',
  '/img/atom/cubo.webp',
  '/js/themes.js',
  '/js/texto-seguro.js',
  '/js/conversas.js',
  '/css/vault.css',
  '/js/vault.js',
  '/js/vault-texto.js',
  '/css/modos.css',
  '/js/modos.js',
  '/js/gestos.js',
  '/js/gestos-logica.js',
  '/js/gestos-exemplo.js',
  '/js/esteira.js',
  '/js/esteira-logica.js',
  '/img/gestos/apontar.svg',
  '/img/gestos/segurar.svg',
  '/img/gestos/arrastar.svg',
  '/img/gestos/abrir.svg',
  '/js/focus-vision.js',
  '/js/focus-engine.js',
  '/js/focus-ui.js',
  '/js/foco-ajustes.js',
  '/icons/atom-face.svg'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(STATIC_ASSETS).catch((err) => {
        console.warn('Cache estático PWA parcial:', err);
      });
    })
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.filter((key) => key !== CACHE_NAME && !key.startsWith('atom-voz-')).map((key) => caches.delete(key))
      );
    })
  );
  self.clients.claim();
});

self.addEventListener('fetch', (event) => {
  // Ignorar requisições de API (backend dinâmico e streaming SSE)
  if (event.request.url.includes('/api/')) {
    return;
  }

  if (event.request.method !== 'GET') return;
  // A voz do Atom é grande e quem guarda é voz-atom.js
  if (/\/voz\/.+\.(onnx|wasm|bin)$/.test(event.request.url)) return;

  // Rede primeiro (sempre a versão mais nova do cockpit); cache só quando estiver offline
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok && new URL(event.request.url).origin === self.location.origin) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
        }
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
