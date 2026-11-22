// Point d'entrée : routeur, délégation d'événements, ticker, service worker.
import { state, save, requestPersistence, getEx } from './store.js';
import { closeSheet, fmtClock, $$, go, toast, sheet, icon, esc, haptic } from './ui.js';
import { suggestedNext, shortsUrl, shortsQuery, loadMode, LOAD_MODES } from './views/common.js';
import { autoBackup, backupPending } from './sync.js';
import * as Home from './views/home.js';
import * as Session from './views/session.js';
import * as Workout from './views/workout.js';
import * as Exercise from './views/exercise.js';
import * as History from './views/history.js';
import * as Program from './views/program.js';
import * as Library from './views/library.js';
import * as Settings from './views/settings.js';

const routes = [
  [/^\/?$/, Home.render],
  [/^\/session\/([^/]+)$/, (m) => Session.render({ id: m[1] })],
  [/^\/workout$/, Workout.render, 'workout'],
  [/^\/ex\/([^/]+)$/, (m, q) => Exercise.render({ id: m[1] }, q)],
  [/^\/history$/, History.render],
  [/^\/history\/([^/]+)$/, (m) => History.renderDetail({ id: m[1] })],
  [/^\/progress\/([^/]+)$/, (m) => History.renderProgress({ id: m[1] })],
  [/^\/program$/, Program.render],
  [/^\/edit\/([^/]+)$/, (m) => Program.renderEditor({ id: m[1] })],
  [/^\/library$/, Library.render],
  [/^\/settings$/, Settings.render],
  // Raccourci de l'icône Android : démarre (ou reprend) la séance suggérée.
  [/^\/next$/, () => { setTimeout(() => { if (state.active) go('#/workout'); else { history.replaceState(null, '', '#/'); Workout.startWorkout(suggestedNext()); } }, 0); return Home.render(); }]
];

// Menu de l'appui long sur un exercice (hors séance : détail de séance, bibliothèque).
function exMenu(id) {
  const ex = getEx(id);
  const hasHist = state.history.some(h => h.entries.some(e => e.ex === id && e.sets.length));
  sheet(`<h3>${esc(ex.name)}</h3><div class="opt-list">
    <button class="opt" data-a="go" data-href="#/ex/${encodeURIComponent(id)}">${icon('info')}<div>Fiche de l’exercice</div></button>
    <a class="opt" href="${shortsUrl(shortsQuery(ex))}" target="_blank" rel="noopener">${icon('video')}<div>Vidéo courte (Shorts)</div></a>
    ${hasHist ? `<button class="opt" data-a="go" data-href="#/progress/${encodeURIComponent(id)}">${icon('chart')}<div>Ma progression</div></button>` : ''}
    ${ex.load !== 'none' ? `<button class="opt" data-a="wk-loadmode" data-ex="${esc(id)}">${icon('dumbbell')}<div>Type de charge<small>${esc(LOAD_MODES[loadMode(ex)])}</small></div></button>` : ''}
  </div>`);
}

// Appui long (≈ 0,5 s) : options contextuelles.
const LONG = {
  'lp-session': el => Home.sessionMenu(el.dataset.id),
  'lp-wkitem': el => Workout.exerciseMenu(el.dataset.uid),
  'lp-ex': el => exMenu(el.dataset.ex)
};
let lp = null, lpFired = false;
document.addEventListener('pointerdown', e => {
  lpFired = false;
  const el = e.target.closest('[data-lp]');
  if (!el || !LONG[el.dataset.lp]) return;
  const x = e.clientX, y = e.clientY;
  lp = { el, x, y, t: setTimeout(() => { lpFired = true; lp = null; haptic(25); LONG[el.dataset.lp](el); }, 500) };
});
const lpCancel = () => { if (lp) { clearTimeout(lp.t); lp = null; } };
document.addEventListener('pointermove', e => { if (lp && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 10) lpCancel(); });
document.addEventListener('pointerup', lpCancel);
document.addEventListener('pointercancel', lpCancel);
document.addEventListener('scroll', lpCancel, { passive: true });
document.addEventListener('contextmenu', e => { if (e.target.closest('[data-lp]')) e.preventDefault(); });
// Le clic qui suit un appui long ne doit pas déclencher l'action normale.
document.addEventListener('click', e => { if (lpFired) { lpFired = false; e.preventDefault(); e.stopPropagation(); } }, true);

const ACTIONS = Object.assign({}, Workout.actions, Exercise.actions, History.actions, Program.actions, Library.actions, Settings.actions, Home.actions, {
  'go': el => go(el.dataset.href),
  'notice-ok': () => { delete state.prefs.programNotice; save(); renderRoute(); },
  'back': () => { if (history.length > 1) history.back(); else go('#/'); },
  'sheet-close': () => closeSheet()
});
const CHANGES = Object.assign({}, Workout.changes, Program.changes, Library.changes, Settings.changes);

const app = document.getElementById('app');
let lastPath = null;

function parseHash() {
  const raw = location.hash.replace(/^#/, '') || '/';
  const [path, qs] = raw.split('?');
  return { path, query: new URLSearchParams(qs || '') };
}

function renderRoute() {
  const { path, query } = parseHash();
  let html = null, kind = null;
  for (const [re, fn, k] of routes) {
    const m = path.match(re);
    if (m) {
      const args = m.slice(1).map(decodeURIComponent);
      html = fn.length === 0 ? fn() : fn([m[0], ...args], query);
      kind = k || null;
      break;
    }
  }
  if (html === null) html = Home.render();
  const samePage = path === lastPath;
  const y = window.scrollY;
  app.innerHTML = html;
  document.body.classList.toggle('in-workout', kind === 'workout');
  Workout.keepAwake(kind === 'workout' && !!state.active);
  if (samePage) window.scrollTo(0, y); else window.scrollTo(0, 0);
  if (!samePage) closeSheet();
  lastPath = path;
}

window.addEventListener('hashchange', renderRoute);
window.addEventListener('fonte:render', renderRoute);

document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const fn = ACTIONS[el.dataset.a];
  if (!fn) return;
  e.preventDefault();
  fn(el, e);
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-c]');
  if (el && CHANGES[el.dataset.c]) CHANGES[el.dataset.c](el, e);
});
document.addEventListener('input', e => {
  const el = e.target.closest('[data-c]');
  if (el && el.hasAttribute('data-input') && CHANGES[el.dataset.c]) CHANGES[el.dataset.c](el, e);
});
// Sélection du contenu des champs numériques au toucher (saisie rapide à la salle)
document.addEventListener('focusin', e => {
  if (e.target.matches('.stepper input')) setTimeout(() => e.target.select(), 0);
});

// Ticker : chrono global + repos (calculés à partir des horodatages → précis même après mise en veille).
setInterval(() => {
  const w = state.active;
  if (!w) return;
  const t = fmtClock((Date.now() - w.startedAt) / 1000);
  $$('[data-live="elapsed"]').forEach(el => { if (el.textContent !== t) el.textContent = t; });
  Workout.tick();
}, 250);

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (location.hash.startsWith('#/workout')) Workout.keepAwake(true);
    Workout.tick();
  } else { save(); Workout.syncRestToSW(); }
});
window.addEventListener('pagehide', () => save());

// Service worker (hors ligne + installation)
if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js', { type: 'module' }).catch(err => console.warn('SW non enregistré', err));
  });
  // Le rechargement après mise à jour est piloté par le service worker (voir sw.js, « activate »).
  window.addEventListener('pagehide', () => save());
}
requestPersistence();
renderRoute();

// Sauvegarde GitHub en attente (séance terminée hors connexion, par exemple) : nouvel essai au lancement.
if (backupPending() && navigator.onLine) {
  setTimeout(() => autoBackup('Sauvegarde (rattrapage)').then(ok => { if (ok) toast('Dernière séance sauvegardée sur GitHub'); }), 2500);
}
