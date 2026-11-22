import { state, getEx, currentPhase, cycleWeek } from '../store.js';
import { estimateSeconds, effectiveSets, blocks } from '../engine.js';
import { muscleGroup } from '../muscles.js';
import { icon, esc, fmtRest } from '../ui.js';

export function tabbar(active) {
  const t = (href, ic, label, key) => `<a class="tab ${active === key ? 'on' : ''}" href="${href}">${icon(ic)}<span>${label}</span></a>`;
  return `<nav class="tabbar"><div class="tabbar-inner">
    ${t('#/', 'home', 'Séances', 'home')}
    ${t('#/history', 'chart', 'Suivi', 'history')}
    ${t('#/library', 'book', 'Exercices', 'library')}
    ${t('#/program', 'list', 'Programme', 'program')}
    ${t('#/settings', 'gear', 'Réglages', 'settings')}
  </div></nav>`;
}

export function sessionStats(s) {
  const phase = currentPhase();
  const auto = state.settings.autoCycle;
  const sets = s.items.reduce((a, i) => a + effectiveSets(i.sets, phase, auto), 0);
  const seconds = estimateSeconds(s.items, getEx, { phase, auto });
  const groups = [];
  for (const it of s.items) for (const m of getEx(it.ex).muscles?.primary || []) {
    const g = muscleGroup(m);
    if (!groups.includes(g)) groups.push(g);
  }
  return { exercises: s.items.length, sets, seconds, groups };
}

export function lastDone(sessionId) {
  for (let i = state.history.length - 1; i >= 0; i--) if (state.history[i].sessionId === sessionId) return state.history[i];
  return null;
}

// ───── Type de charge (item 8) ─────
export const LOAD_MODES = {
  bar: 'Total, barre incluse',
  perDb: 'Par haltère',
  stack: 'Chiffre de la pile (machine ou poulie)',
  plates: 'Tous les disques des 2 côtés, sans le chariot',
  perSide: 'Par côté',
  body: 'Lest ajouté (0 si aucun)',
  none: 'Poids du corps, rien à noter'
};
const PLATE_LOADED = new Set(['legpress', 'hacksquat', 'tbarrow', 'seatedcalf']);
export function loadMode(ex) {
  const m = state.prefs.loadMode?.[ex.id];
  if (m && LOAD_MODES[m]) return m;
  if (ex.load === 'perDb') return 'perDb';
  if (ex.load === 'body') return 'body';
  if (ex.load === 'none') return 'none';
  if (ex.kind === 'barbell') return 'bar';
  return PLATE_LOADED.has(ex.id) ? 'plates' : 'stack';
}

// ───── Vidéos courtes (YouTube Shorts) ─────
export const shortsQuery = ex => `${ex.name} ${ex.home ? 'exercice' : 'technique'}`;
export const shortsUrl = q => `https://www.youtube.com/results?search_query=${encodeURIComponent(q + ' #shorts')}`;

// ───── Douleurs ─────
export const PAIN_ZONES = { epaule: 'Épaule', omoplate: 'Omoplate', coude: 'Coude / triceps', genou: 'Genou', dos: 'Bas du dos', poignet: 'Poignet', autre: 'Autre' };
export const PAIN_LEVELS = { 1: 'légère', 2: 'gênante', 3: 'forte' };
export const SIDES = { G: 'gauche', D: 'droit', GD: 'des deux côtés' };
export function painText(p) {
  if (!p) return '';
  if (p === true) return 'douleur';
  const z = PAIN_ZONES[p.zone] || 'douleur';
  return `${z}${p.side ? ' ' + (SIDES[p.side] || '') : ''}${p.level ? ' (' + PAIN_LEVELS[p.level] + ')' : ''}`.trim();
}
export const MOODS = { 1: '😞', 2: '😐', 3: '😄' };

export function suggestedNext() {
  if (state.settings.vacation) {
    const home = state.program.sessions.filter(s => s.home);
    if (home.length) {
      for (let i = state.history.length - 1; i >= 0; i--) {
        const idx = home.findIndex(s => s.id === state.history[i].sessionId);
        if (idx >= 0) return home[(idx + 1) % home.length].id;
      }
      return home[0].id;
    }
  }
  const main = state.program.sessions.filter(s => !s.optional && !s.home);
  if (!main.length) return state.program.sessions[0]?.id;
  for (let i = state.history.length - 1; i >= 0; i--) {
    const idx = main.findIndex(s => s.id === state.history[i].sessionId);
    if (idx >= 0) return main[(idx + 1) % main.length].id;
  }
  return main[0].id;
}

export const repsLabel = (it) => `${it.reps[0] === it.reps[1] ? it.reps[0] : `${it.reps[0]}–${it.reps[1]}`}${getEx(it.ex).unilateral ? '/jambe' : ''}`;

// Liste compacte des exercices d'une séance (avec supersets).
export function exerciseList(s, { links = true } = {}) {
  const phase = currentPhase();
  const auto = state.settings.autoCycle;
  let html = '<ul class="ex-mini">';
  for (const b of blocks(s.items)) {
    b.items.forEach((it, k) => {
      const ex = getEx(it.ex);
      const sets = effectiveSets(it.sets, phase, auto);
      const mark = b.superset ? `<span class="ss-mark">SS${k + 1}</span>` : '';
      const name = links ? `<a href="#/ex/${encodeURIComponent(it.ex)}" style="color:inherit">${esc(ex.name)}</a>` : esc(ex.name);
      html += `<li><span>${mark}${name}${it.note ? `<small class="muted"> · ${esc(it.note)}</small>` : ''}</span><span class="muted num">${sets} × ${repsLabel(it)} · ${fmtRest(it.rest)}</span></li>`;
    });
  }
  return html + '</ul>';
}

export function phaseChip() {
  const p = currentPhase();
  return `<span class="chip accent">S${cycleWeek()} · ${esc(p.name)}</span>`;
}
