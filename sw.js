// Service worker (module) : fonctionnement hors ligne.
// Stratégie « stale-while-revalidate » : réponse immédiate depuis le cache, mise à jour en arrière-plan
// (la nouvelle version est utilisée au lancement suivant).
import { EXERCISES } from './js/data/exercises.js';

const CACHE = 'fonte-v6';
const CORE = [
  './', './index.html', './manifest.webmanifest', './css/app.css',
  './js/app.js', './js/store.js', './js/engine.js', './js/ui.js', './js/chart.js', './js/muscles.js', './js/sync.js',
  './js/data/exercises.js', './js/data/program.js', './js/data/muscle-shapes.js',
  './js/views/common.js', './js/views/home.js', './js/views/session.js', './js/views/workout.js', './js/views/exercise.js',
  './js/views/history.js', './js/views/program.js', './js/views/library.js', './js/views/settings.js',
  './assets/muscles/front.svg', './assets/muscles/back.svg',
  './assets/icons/icon-192.png', './assets/icons/icon-512.png', './assets/icons/maskable-512.png', './assets/icons/apple-touch-icon.png'
];
const IMAGES = [...new Set(EXERCISES.flatMap(e => e.img ? e.img.seq.map(s => `./assets/ex/${e.img.src}-${s}.${e.img.ext}`) : []))];

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache: 'reload' : ignore le cache HTTP pour récupérer la version publiée la plus récente.
    await cache.addAll(CORE.map(u => new Request(u, { cache: 'reload' })));
    await Promise.allSettled(IMAGES.map(u => cache.add(new Request(u, { cache: 'reload' }))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(k => k !== CACHE);
    for (const k of old) await caches.delete(k);
    await self.clients.claim();
    // Mise à jour (une ancienne version existait) : recharge les pages ouvertes pour qu'elles utilisent
    // immédiatement le nouveau code, même si l'ancienne page ne sait pas se recharger elle-même.
    if (old.length) {
      const wins = await self.clients.matchAll({ type: 'window' });
      for (const c of wins) { try { await c.navigate(c.url); } catch (e) { /* ignoré */ } }
    }
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) {
    // Miniatures YouTube : cache opportuniste ; le reste (lecteur vidéo) passe directement par le réseau.
    if (url.hostname === 'i.ytimg.com') {
      event.respondWith(caches.open(CACHE).then(async c => {
        const hit = await c.match(req);
        if (hit) return hit;
        try { const res = await fetch(req); c.put(req, res.clone()); return res; } catch (e) { return Response.error(); }
      }));
    }
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    // Seule la page de l'app (racine ou index.html) est servie depuis index.html ; les autres pages (tests/) passent normalement.
    const root = new URL('./', self.location).pathname;
    const isShell = req.mode === 'navigate' && (url.pathname === root || url.pathname === root + 'index.html');
    const key = isShell ? './index.html' : req;
    const cached = await cache.match(key, { ignoreSearch: isShell });
    const network = fetch(req).then(res => {
      if (res && res.ok) cache.put(key, res.clone());
      return res;
    }).catch(() => null);
    if (cached) { event.waitUntil(network); return cached; }
    const res = await network;
    return res || new Response('Hors connexion', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  })());
});

// ───── Fin de repos quand l'app est en arrière-plan ─────
// La page envoie l'heure de fin du repos ; le service worker reste actif jusque-là (event.waitUntil,
// limité à quelques minutes par le navigateur) et affiche la notification si l'app n'est pas à l'écran.
// La notification utilise le son et la vibration du téléphone : aucune lecture audio, donc la musique
// ou le podcast en cours ne sont pas interrompus.
let restTimer = null, restDone = null;
self.addEventListener('message', event => {
  const d = event.data || {};
  if (d.type !== 'rest') return;
  if (restTimer) { clearTimeout(restTimer); restTimer = null; }
  if (restDone) { restDone(); restDone = null; }
  const delay = (d.endsAt || 0) - Date.now();
  if (!d.endsAt || delay <= 0 || delay > 4.5 * 60 * 1000) return;
  event.waitUntil(new Promise(resolve => {
    restDone = resolve;
    restTimer = setTimeout(async () => {
      restTimer = null; restDone = null;
      try {
        const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
        const onScreen = wins.some(c => c.visibilityState === 'visible');
        if (!onScreen) {
          await self.registration.showNotification('Repos terminé', {
            body: d.label ? `À toi : ${d.label}` : 'Série suivante', tag: 'fonte-rest', renotify: true,
            icon: 'assets/icons/icon-192.png', badge: 'assets/icons/icon-192.png', vibrate: [300, 150, 300, 150, 300]
          });
        }
      } catch (e) { /* autorisation absente : rien à faire */ }
      resolve();
    }, delay);
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil((async () => {
    const all = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (all.length) return all[0].focus();
    return self.clients.openWindow('./#/workout');
  })());
});
