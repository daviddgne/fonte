import { state, getSession, currentPhase, cycleWeek, cycleOver, setVacation } from '../store.js';
import { progress, doneSets, totalSets } from '../engine.js';
import { icon, esc, fmtClock, fmtMin, relDay, fmtDateLong, fmtDateShort, sheet, closeSheet, confirmSheet, rerender, toast } from '../ui.js';
import { tabbar, sessionStats, lastDone, suggestedNext, exerciseList } from './common.js';
import { APP_VERSION } from './settings.js';

function sessionCard(s, next, w) {
  const st = sessionStats(s);
  const last = lastDone(s.id);
  const isNext = s.id === next && !w;
  return `<article class="card session-card" data-lp="lp-session" data-id="${esc(s.id)}">
      <div class="session-top tap" data-a="go" data-href="#/session/${encodeURIComponent(s.id)}">
        <div class="session-letter ${s.optional ? 'is-opt' : ''} ${s.home ? 'is-home' : ''}">${esc(s.id.slice(0, 2))}</div>
        <div class="grow"><h3>${esc(s.name)}${isNext ? ' <span class="chip accent">Suggérée</span>' : ''}${s.optional ? ' <span class="chip">Facultative</span>' : ''}</h3>
        <div class="muted small">${esc(s.focus || '')}</div></div>${icon('chevron')}</div>
      <div class="meta"><span><b>${st.exercises}</b> exercices</span><span><b>${st.sets}</b> séries</span><span>≈ <b>${fmtMin(st.seconds)}</b></span>
        <span>${last ? 'Dernière : ' + esc(relDay(last.start)) : 'Jamais faite'}</span></div>
      <div class="chips">${st.groups.map(g => `<span class="chip">${esc(g)}</span>`).join('')}</div>
      <details><summary class="link-btn">${icon('down', 's')} Voir les exercices</summary>${exerciseList(s)}</details>
      ${w && w.sessionId === s.id ? `<button class="btn soft block" data-a="go" data-href="#/workout">${icon('play')} Reprendre</button>`
        : `<button class="btn ${isNext ? 'primary' : ''} block" data-a="start" data-id="${esc(s.id)}">${icon('play')} Commencer</button>`}
    </article>`;
}

export function render() {
  const w = state.active;
  const next = suggestedNext();
  const week = cycleWeek();
  const phase = currentPhase();
  const vac = state.settings.vacation;
  let html = `<header class="page-head"><div class="brand grow"><div class="brand-mark">${icon('dumbbell')}</div>
    <div><h1>Fonte</h1><div class="sub">${esc(fmtDateLong(Date.now()))} · v${APP_VERSION}</div></div></div></header>`;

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

  if (vac) {
    html += `<div class="card mt vac-card"><div class="row between"><b>🏖️ Mode vacances</b><button class="btn small soft" data-a="vac-off">Terminer</button></div>
      <p class="small muted">Depuis le ${esc(fmtDateShort(vac.since + 'T00:00:00'))} : séances maison proposées, cycle en pause à la semaine ${week} (${esc(phase.name)}). Il reprendra là où il s’est arrêté.</p></div>`;
  } else {
    html += `<div class="card mt tap" data-a="go" data-href="#/program">
    <div class="row between"><div><div class="small muted">Cycle de 8 semaines</div><h3 class="mt-s">Semaine ${week} · ${esc(phase.name)}</h3></div>${icon('chevron')}</div>
    <p class="small muted">${esc(phase.rir)} — ${esc(phase.text)}</p>
    <div class="cycle-bar">${Array.from({ length: 8 }, (_, i) => `<span class="${i + 1 < week ? 'done' : i + 1 === week ? 'now' : ''}"></span>`).join('')}</div>
    ${cycleOver() ? '<p class="small amber mt-s">Le cycle est terminé : fais le bilan et démarre un nouveau cycle dans Programme.</p>' : ''}
  </div>`;
  }

  const gym = state.program.sessions.filter(s => !s.home);
  const home = state.program.sessions.filter(s => s.home);
  const list = arr => arr.map(s => sessionCard(s, next, w)).join('');
  if (vac) {
    html += `<div class="section-title">Séances maison</div><div class="list">${list(home)}</div>`;
    html += `<details class="mt"><summary class="section-title link-btn">${icon('down', 's')} Séances salle</summary><div class="list">${list(gym)}</div></details>`;
  } else {
    html += `<div class="section-title">Mes séances <span class="tiny faint">· appui long pour les options</span></div><div class="list">${list(gym)}</div>`;
    if (home.length) {
      html += `<details class="mt"><summary class="section-title link-btn">${icon('down', 's')} Séances maison (sans matériel)</summary><div class="list">${list(home)}</div></details>`;
    }
    html += `<button class="btn ghost block mt" data-a="vac-on">🏖️ Mode vacances (séances maison, cycle en pause)</button>`;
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
