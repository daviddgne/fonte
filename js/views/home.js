import { state, getSession, currentPhase, cycleWeek, cycleOver, setVacation } from '../store.js';
import { progress, doneSets, totalSets } from '../engine.js';
import { icon, esc, fmtClock, fmtMin, relDay, fmtDateLong, fmtDateShort, sheet, closeSheet, confirmSheet, rerender, toast, num } from '../ui.js';
import { tabbar, sessionStats, lastDone, suggestedNext, exerciseList } from './common.js';
import { APP_VERSION } from './settings.js';

// Séance mise en avant (suggérée) : grande carte avec le bouton Commencer.
function heroCard(s) {
  const st = sessionStats(s);
  const last = lastDone(s.id);
  return `<article class="card hero" data-lp="lp-session" data-id="${esc(s.id)}">
    <div class="row between"><span class="chip accent">${s.home ? 'Maison · suggérée' : 'Séance suggérée'}</span><a class="small muted" href="#/session/${encodeURIComponent(s.id)}">Détail ${icon('chevron', 's')}</a></div>
    <h2>${esc(s.name)}</h2>
    <div class="muted small">${esc(s.focus || '')}</div>
    <div class="meta mt-s"><span><b>${st.exercises}</b> exercices</span><span><b>${st.sets}</b> séries</span><span>≈ <b>${fmtMin(st.seconds)}</b></span><span>${last ? esc(relDay(last.start)) : 'jamais faite'}</span></div>
    <details class="mt-s"><summary class="link-btn">${icon('down', 's')} Voir les exercices</summary>${exerciseList(s)}</details>
    <button class="btn primary big" data-a="start" data-id="${esc(s.id)}">${icon('play')} Commencer</button>
  </article>`;
}

// Autres séances : lignes compactes (toucher = détail, bouton lecture = commencer, appui long = options).
function sessionRow(s, w) {
  const st = sessionStats(s);
  const last = lastDone(s.id);
  const running = w && w.sessionId === s.id;
  return `<div class="card srow tap" data-a="go" data-href="#/session/${encodeURIComponent(s.id)}" data-lp="lp-session" data-id="${esc(s.id)}">
    <div class="session-letter ${s.optional ? 'is-opt' : ''} ${s.home ? 'is-home' : ''}">${esc(s.id.slice(0, 2))}</div>
    <div class="grow"><b>${esc(s.name)}</b>${s.optional ? ' <span class="chip">Facultative</span>' : ''}
      <div class="small muted">${esc(s.focus || '')}</div>
      <div class="tiny faint">≈ ${fmtMin(st.seconds)} · ${last ? 'dernière ' + esc(relDay(last.start)) : 'jamais faite'}</div></div>
    <button class="play" data-a="${running ? 'go' : 'start'}" data-href="#/workout" data-id="${esc(s.id)}" aria-label="${running ? 'Reprendre' : 'Commencer'} ${esc(s.name)}">${icon('play', 's')}</button>
  </div>`;
}

function weekStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d.getTime(); }

// Trois compteurs : séances de la semaine, meilleur progrès récent, semaines d'affilée.
function homeStats() {
  const H = state.history, now = Date.now(), WEEK = 7 * 86400000;
  const w0 = weekStart(now);
  const thisWeek = H.filter(h => h.start >= w0).length;
  // Série de semaines avec au moins 2 séances (la semaine en cours compte si elle est déjà atteinte).
  let streak = 0;
  for (let k = 0; k < 104; k++) {
    const s = w0 - k * WEEK, n = H.filter(h => h.start >= s && h.start < s + WEEK).length;
    if (n >= 2) streak++; else if (k > 0) break;
  }
  // Meilleur progrès de charge sur 60 jours (charge max récente − première charge max de la période).
  let best = null;
  const since = now - 60 * 86400000, per = {};
  for (const h of H) if (h.start >= since) for (const e of h.entries) {
    if (!e.sets.length) continue;
    const top = Math.max(...e.sets.map(s => s.load || 0));
    if (!top) continue;
    (per[e.ex] = per[e.ex] || { name: e.name, first: top, max: top }).max = Math.max(per[e.ex].max, top);
  }
  for (const [, v] of Object.entries(per)) { const g = v.max - v.first; if (g > 0 && (!best || g > best.g)) best = { g, name: v.name }; }
  return { thisWeek, streak, best };
}

function greeting() {
  const h = new Date().getHours();
  const name = (state.settings.firstName || '').trim();
  const g = h >= 5 && h < 12 ? 'Bonjour' : h >= 18 || h < 5 ? 'Bonsoir' : 'Salut';
  return `${g}${name ? ' ' + esc(name) : ''} 👋`;
}

export function render() {
  const w = state.active;
  const next = suggestedNext();
  const week = cycleWeek();
  const phase = currentPhase();
  const vac = state.settings.vacation;
  const st = homeStats();
  let html = `<header class="page-head home-head"><div class="grow"><div class="hello">${greeting()}</div>
    <div class="sub">${esc(fmtDateLong(Date.now()))}</div></div><a class="brand-mark" href="#/settings" aria-label="Réglages">${icon('dumbbell')}</a></header>
    <div class="stats3">
      <div><b>${st.thisWeek}<small class="muted" style="font-size:.8rem;font-weight:600">/3</small></b><span>cette semaine</span></div>
      <div>${st.best ? `<b class="hot">+${num(st.best.g)} lb</b><span>${esc(st.best.name.split(' ')[0].toLowerCase())} · 60 j</span>` : `<b>${state.history.length}</b><span>séance${state.history.length > 1 ? 's' : ''} au total</span>`}</div>
      <div><b>${st.streak}</b><span>sem. d’affilée</span></div>
    </div>`;

  if (state.prefs.programNotice) {
    html += `<div class="card accent-card mb"><b>Mise à jour ${APP_VERSION}</b>
      <p class="small muted">Repos de 1 min 30 partout, abduction à la place du hip thrust (C), séances maison sans matériel, mode vacances, supersets consultables, douleurs détaillées, ressenti, forme du jour, appui long pour les options, notification de fin de repos, sauvegarde GitHub (Réglages). Tes séances et ton historique sont conservés.</p>
      <button class="btn small soft" data-a="notice-ok">Compris</button></div>`;
  }

  if (w) {
    const pct = Math.round(progress(w) * 100);
    html += `<div class="card accent-card resume-card tap" data-a="go" data-href="#/workout">
      <div class="row between"><span class="chip accent">Séance en cours</span><span class="muted small">${esc(w.sessionName)}</span></div>
      <div class="row between mt-s"><div class="big-time num" data-live="elapsed">${fmtClock((Date.now() - w.startedAt) / 1000)}</div>
      <div class="num"><b>${pct} %</b> <span class="muted small">${doneSets(w)}/${totalSets(w)} séries</span></div></div>
      <div class="progress"><i style="width:${pct}%"></i></div>
      <button class="btn primary big mt" data-a="go" data-href="#/workout">${icon('play')} Reprendre la séance</button></div>`;
  }

  const nextS = !w ? getSession(next) : null;
  if (nextS) html += heroCard(nextS);

  if (vac) {
    html += `<div class="card mt vac-card"><div class="row between"><b>🏖️ Mode vacances</b><button class="btn small soft" data-a="vac-off">Terminer</button></div>
      <p class="small muted">Depuis le ${esc(fmtDateShort(vac.since + 'T00:00:00'))} : séances maison proposées, cycle en pause à la semaine ${week} (${esc(phase.name)}). Il reprendra là où il s’est arrêté.</p></div>`;
  } else {
    html += `<div class="card tap cycle-strip" data-a="go" data-href="#/program">
      <div><div class="small"><b>Semaine ${week}</b><span class="muted"> / 8 · ${esc(phase.name)}</span></div><div class="tiny muted">${esc(phase.rir)}</div></div>
      <div class="cycle-bar">${Array.from({ length: 8 }, (_, i) => `<span class="${i + 1 < week ? 'done' : i + 1 === week ? 'now' : ''}"></span>`).join('')}</div>${icon('chevron', 's')}</div>
      ${cycleOver() ? '<p class="small amber mt-s">Le cycle est terminé : fais le bilan et démarre un nouveau cycle dans Programme.</p>' : ''}`;
  }

  const others = arr => arr.filter(s => !nextS || s.id !== nextS.id).map(s => sessionRow(s, w)).join('');
  const gym = state.program.sessions.filter(s => !s.home);
  const home = state.program.sessions.filter(s => s.home);
  if (vac) {
    html += `<div class="section-title">Séances maison</div>${others(home)}`;
    html += `<details class="mt"><summary class="section-title link-btn">${icon('down', 's')} Séances salle</summary>${others(gym)}</details>`;
  } else {
    html += `<div class="section-title">Tes séances <span class="tiny faint">· appui long pour les options</span></div>${others(gym)}`;
    if (home.length) {
      html += `<details class="mt"><summary class="section-title link-btn">${icon('down', 's')} Séances maison (sans matériel)</summary>${others(home)}</details>`;
    }
    html += `<button class="btn ghost block mt" data-a="vac-on">🏖️ Mode vacances</button>`;
  }
  if (!state.history.length) {
    html += `<div class="card mt"><h3>Bienvenue</h3><p class="small muted">Tes données restent sur ce téléphone. Active la sauvegarde automatique sur GitHub (Réglages) pour ne rien perdre.</p>
      <p class="small muted">Le programme a été révisé : consulte l’onglet <a href="#/program">Programme</a> pour voir ce qui a changé et pourquoi.</p></div>`;
  }
  return html + tabbar('home');
}

// Menu de l'appui long sur une séance.
export function sessionMenu(id) {
  const s = getSession(id); if (!s) return;
  const w = state.active;
  const last = lastDone(id);
  sheet(`<h3>${esc(s.name)}</h3><div class="opt-list">
    ${w && w.sessionId === id ? `<button class="opt" data-a="go" data-href="#/workout">${icon('play')}<div>Reprendre la séance</div></button>`
      : `<button class="opt" data-a="start" data-id="${esc(id)}">${icon('play')}<div>Commencer</div></button>
         <button class="opt" data-a="start-nowarm" data-id="${esc(id)}">${icon('skip')}<div>Commencer sans échauffement<small>Déjà chaud (course, tennis…)</small></div></button>`}
    <button class="opt" data-a="go" data-href="#/session/${encodeURIComponent(id)}">${icon('info')}<div>Voir le détail et les muscles</div></button>
    <button class="opt" data-a="go" data-href="#/edit/${encodeURIComponent(id)}">${icon('edit')}<div>Modifier la séance</div></button>
    ${last ? `<button class="opt" data-a="go" data-href="#/history/${encodeURIComponent(last.id)}">${icon('history')}<div>Dernière fois<small>${esc(relDay(last.start))}</small></div></button>` : ''}
  </div>`);
}

export const actions = {
  'vac-on': async () => {
    const ok = await confirmSheet('Activer le mode vacances ?', 'Les séances maison (sans matériel) seront proposées en premier et le cycle de 8 semaines sera mis en pause. Tu le termines quand tu veux depuis l’accueil.', 'Activer');
    if (!ok) return;
    setVacation(true); rerender(); toast('Mode vacances activé');
  },
  'vac-off': async () => {
    const ok = await confirmSheet('Terminer le mode vacances ?', 'Le cycle de 8 semaines reprend à la semaine où il s’était arrêté.', 'Terminer');
    if (!ok) return;
    setVacation(false); rerender(); toast(`Retour à la salle : semaine ${cycleWeek()}`);
  }
};
