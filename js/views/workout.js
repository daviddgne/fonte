// Écran « Séance en cours » + moteur d'exécution (chrono, repos, supersets, alertes).
import { state, save, getSession, getEx, allExercises, currentPhase, cycleWeek, setLoadMode } from '../store.js';
import { blocks, effectiveSets, nextStep, afterSet, progress, doneSets, totalSets, doneCount, suggestion, prefill, warmupSets, platesPerSide, summarize, roundTo, painStreak, stagnation } from '../engine.js';
import { icon, esc, fmtClock, fmtRest, fmtLb, fmtDateShort, toast, sheet, closeSheet, confirmSheet, haptic, go, rerender, $, $$, num, celebrate } from '../ui.js';
import { repsLabel, LOAD_MODES, loadMode, shortsUrl, shortsQuery, PAIN_ZONES, PAIN_LEVELS, SIDES, painText, MOODS } from './common.js';
import { warmupFor, PAIN_WARMUPS } from '../data/program.js';
import { autoBackup } from '../sync.js';

const PLATE_EX = new Set(['squat', 'bench', 'deadlift', 'rdl', 'inclinebench', 'frontsquat', 'hipthrust']);
const RING_C = 2 * Math.PI * 90;
const FEELS = { easy: 'Facile', ok: 'Correct', hard: 'À fond' };

let draft = { key: null, load: 0, reps: 0, pain: false, feel: null };

// ───── Démarrage ─────
export async function startWorkout(sessionId, { noWarmup = false } = {}) {
  const s = getSession(sessionId);
  if (!s || !s.items.length) { toast('Cette séance ne contient aucun exercice.'); return; }
  if (state.active) {
    if (state.active.sessionId === sessionId) { go('#/workout'); return; }
    const ok = await confirmSheet('Une séance est déjà en cours', `« ${esc(state.active.sessionName)} » n’est pas terminée. La remplacer ? Les séries déjà notées seront perdues si tu ne l’enregistres pas avant.`, 'Remplacer', true);
    if (!ok) return;
  }
  // Notification de fin de repos quand l'app est en arrière-plan : autorisation demandée une seule fois.
  if (state.settings.notify && 'Notification' in window && Notification.permission === 'default') {
    try { await Notification.requestPermission(); } catch (e) { /* ignoré */ }
  }
  const phase = currentPhase();
  state.active = {
    id: 'w' + Date.now().toString(36),
    sessionId: s.id, sessionName: s.name, startedAt: Date.now(),
    week: cycleWeek(), phaseName: phase.name, phaseRir: phase.rir,
    deload: phase.loadFactor && state.settings.deloadAuto ? phase.loadFactor : null,
    stage: state.settings.warmupGuide && !noWarmup ? 'warmup' : 'sets',
    warm: { done: [], timer: null }, warmExtra: recentPainZones(),
    checkinDone: false, checkin: {},
    items: s.items.map(it => {
      const ex = getEx(it.ex);
      return { uid: it.uid, ex: it.ex, name: ex.name, note: it.note || '', sets: effectiveSets(it.sets, phase, true), plannedSets: it.sets, reps: [...it.reps], rest: it.rest, ss: it.ss || null, warmup: !!it.warmup, load: it.load ?? null, increment: it.increment || ex.increment || state.settings.defaultIncrement };
    }),
    log: {}, focus: null, pick: null, rest: null, notes: ''
  };
  draft = { key: null };
  save();
  unlockAudio();
  go('#/workout');
}

// Zones douloureuses des 14 derniers jours → exercices de mobilité ajoutés à l'échauffement.
function recentPainZones() {
  const since = Date.now() - 14 * 86400000;
  const zones = new Set();
  for (const h of state.history) if (h.start >= since) for (const e of h.entries) for (const s of e.sets) if (s.pain && s.pain.zone && PAIN_WARMUPS[s.pain.zone]) zones.add(s.pain.zone);
  const names = new Set();
  return [...zones].filter(z => { const n = PAIN_WARMUPS[z].name; if (names.has(n)) return false; names.add(n); return true; });
}
function warmSteps(w) {
  return [...warmupFor(w.sessionId).steps, ...(w.warmExtra || []).filter(z => PAIN_WARMUPS[z]).map(z => ({ ...PAIN_WARMUPS[z], extra: PAIN_ZONES[z] }))];
}

// Étape affichée : exercice choisi (onglet de superset, plan) sinon l'étape normale.
function curStep(w) {
  if (w.pick) {
    const it = w.items.find(i => i.uid === w.pick);
    if (it && doneCount(w, it.uid) < it.sets) return { uid: it.uid, set: doneCount(w, it.uid) + 1 };
  }
  return nextStep(w);
}

// ───── Rendu ─────
export function render() {
  const w = state.active;
  if (!w) { setTimeout(() => go('#/'), 0); return ''; }
  const step = curStep(w);
  const pct = Math.round(progress(w) * 100);
  let html = `<div class="wk-head"><div class="wk-top">
      <a class="icon-btn" href="#/" aria-label="Accueil (la séance continue)">${icon('back')}</a>
      <div class="wk-title"><div class="name">${esc(w.sessionName)}</div><div class="phase">S${w.week} · ${esc(w.phaseName)} · ${esc(w.phaseRir)}</div></div>
      <div class="wk-clock" data-live="elapsed" aria-label="Temps écoulé">${fmtClock((Date.now() - w.startedAt) / 1000)}</div>
      <button class="icon-btn" data-a="wk-menu" aria-label="Menu de la séance">${icon('dots')}</button></div>
    <div class="progress" role="progressbar" aria-valuenow="${pct}" aria-valuemin="0" aria-valuemax="100"><i style="width:${pct}%"></i></div>
    <div class="progress-label"><span><b>${doneSets(w)}</b> / ${totalSets(w)} séries</span><span><b>${pct} %</b> de la séance</span></div></div>`;

  if (w.checkinDone === false) html += checkinCard(w);
  html += w.stage === 'warmup' ? warmupCard(w) : step ? currentCard(w, step) : finishedCard(w);
  html += planList(w, w.stage === 'warmup' ? null : step);
  html += restPanel(w);
  return html;
}

// Ressenti avant la séance : forme sur 10 + humeur (3 visages). Facultatif.
function checkinCard(w) {
  const c = w.checkin || {};
  return `<section class="card checkin">
    <div class="row between"><b>Comment tu te sens ?</b><button class="link-btn" data-a="ci-skip">Passer</button></div>
    <div class="small muted mt-s">Forme du jour (1 = épuisé · 10 = au top)</div>
    <div class="ci-scale">${Array.from({ length: 10 }, (_, i) => `<button class="${c.form === i + 1 ? 'on' : ''}" data-a="ci-form" data-v="${i + 1}">${i + 1}</button>`).join('')}</div>
    <div class="small muted mt-s">Humeur</div>
    <div class="ci-moods">${Object.entries(MOODS).map(([k, e]) => `<button class="${c.mood === +k ? 'on' : ''}" data-a="ci-mood" data-v="${k}" aria-label="Humeur ${k} sur 3">${e}</button>`).join('')}</div>
  </section>`;
}

const fmtSet = (s, none) => none ? `${s.reps}` : `${num(s.load || 0)}×${s.reps}`;

function currentCard(w, step) {
  const it = w.items.find(i => i.uid === step.uid);
  const ex = getEx(it.ex);
  const mode = loadMode(ex);
  const none = mode === 'none';
  const sugg = { ...suggestion(state.history, it, it.increment) };
  if (w.deload && sugg.load > 0) { sugg.load = Math.max(0, roundTo(sugg.load * w.deload, it.increment || 5)); sugg.deload = true; }
  const key = `${it.uid}:${step.set}`;
  if (draft.key !== key) {
    const p = prefill(w, it, sugg);
    const load = none ? 0 : p.load || (PLATE_EX.has(it.ex) ? state.settings.barWeight : 0);
    draft = { key, load, reps: p.reps, pain: false, feel: null };
  }
  const bl = blocks(w.items).find(b => b.items.some(i => i.uid === it.uid));
  const first = doneCount(w, it.uid) === 0;

  // Superset : onglets pour voir (ou faire d'abord) l'autre exercice.
  let ssHtml = '';
  if (bl.superset) {
    const chained = w.lastChain === it.uid;
    ssHtml = `<div class="ss-banner ${chained ? 'chain-banner' : ''}">${icon('bolt', 's')} ${chained ? 'Enchaîne sans repos' : 'Superset'} · touche l’autre exercice pour le voir ou le faire en premier</div>
      <div class="ss-tabs">${bl.items.map((x, k) => {
        const d = doneCount(w, x.uid), full = d >= x.sets;
        return `<button class="ss-tab ${x.uid === it.uid ? 'on' : ''}" data-a="wk-pick" data-uid="${x.uid}" ${full ? 'disabled' : ''}><b>${k + 1}. ${esc(x.name)}</b><small>${full ? '✓ terminé' : `${d}/${x.sets} séries`}</small></button>`;
      }).join('')}</div>`;
  }

  // Alertes avant la première série : douleurs répétées, stagnation.
  let alerts = '';
  if (first && painStreak(state.history, it.ex) >= 2 && !w.painAck?.[it.uid]) {
    const alts = (ex.alts || []).map(getEx).filter(a => !a.missing).slice(0, 2);
    alerts += `<div class="card warn-card mt-s"><b>${icon('alert', 's')} Douleur aux 2 dernières séances</b>
      <p class="small muted">Sur cet exercice. Tu peux le remplacer aujourd’hui (ou dans le programme). C’est toi qui choisis.</p>
      <div class="opt-list">${alts.map(a => `<button class="opt" data-a="wk-swap-pick" data-uid="${it.uid}" data-ex="${esc(a.id)}">${icon('swap')}<div>${esc(a.name)}<small>${esc(a.equipment || '')}</small></div></button>`).join('')}
      <button class="opt" data-a="wk-swap" data-uid="${it.uid}">${icon('list')}<div>Voir toutes les alternatives</div></button>
      <button class="opt" data-a="wk-pain-keep" data-uid="${it.uid}">${icon('check')}<div>Garder l’exercice<small>Écoute tes sensations ; arrête si ça revient.</small></div></button></div></div>`;
  }
  const stag = first && !sugg.deload && !w.stagAck?.[it.uid] ? stagnation(state.history, it.ex) : null;
  if (stag) {
    alerts += `<div class="card mt-s stag"><b>${icon('chart', 's')} Pas de progrès depuis ${stag.sessions} séances</b>
      <p class="small muted">Repère pratique : baisse d’environ 10 % et remonte progressivement, ou change de variante.</p>
      <div class="row gap mt-s">${none ? '' : `<button class="btn small soft" data-a="wk-reset10" data-uid="${it.uid}">−10 % aujourd’hui</button>`}
      <button class="btn small soft" data-a="wk-swap" data-uid="${it.uid}">Variante</button>
      <button class="btn small ghost" data-a="wk-stag-ok" data-uid="${it.uid}">Ignorer</button></div></div>`;
  }

  const last = sugg.last;
  let lastHtml = '';
  if (last) {
    const sets = last.sets.map(s => `${fmtSet(s, none)}${s.pain ? '⚠' : ''}`).join(' · ');
    const target = none ? `${sugg.reps[Math.min(step.set - 1, sugg.reps.length - 1)]} reps` : `${fmtLb(sugg.load)} × ${sugg.reps[Math.min(step.set - 1, sugg.reps.length - 1)]} reps`;
    const sl = sugg.reason === 'increase' ? `<div class="sugg">↑ Objectif : ${fmtLb(sugg.load)} × ${it.reps[0]}+ (haut de fourchette atteint)</div>`
      : sugg.reason === 'easy' ? `<div class="sugg">↑ Objectif : ${fmtLb(sugg.load)} × ${it.reps[0]}+ (séries jugées faciles la dernière fois)</div>`
      : sugg.reason === 'harder' ? `<div class="sugg">↑ Haut de fourchette atteint partout : ${esc(ex.harder || 'passe à une variante plus difficile (voir la fiche).')}</div>`
      : sugg.reason === 'pain' ? `<div class="sugg pain">Douleur signalée la dernière fois : pas d’augmentation. Écoute tes sensations.</div>`
      : `<div class="sugg">→ Objectif : ${target}</div>`;
    const slFinal = sugg.deload ? `<div class="sugg pain">Semaine de décharge : objectif ${fmtLb(sugg.load)} (charge −${Math.round((1 - w.deload) * 100)} %), ${esc(w.phaseRir)}.</div>` : sl;
    lastHtml = `<div class="last-perf">Dernière fois (${esc(fmtDateShort(last.date))}) : <b class="num">${sets}</b>${none ? ' reps' : ' lb'}${slFinal}</div>`;
  } else {
    lastHtml = `<div class="last-perf">Première fois : ${none ? 'note simplement tes répétitions' : 'choisis une charge'} en gardant ${esc(w.phaseRir)}.</div>`;
  }
  const warm = !none && it.warmup && first ? `<div id="ramp">${rampHtml(it, draft.load)}</div>` : '';
  const plates = PLATE_EX.has(it.ex) ? platesHtml(draft.load) : '';
  const done = (w.log[it.uid] || []).map((s, i) => `<button class="done-set ${s.pain ? 'pain' : ''}" data-a="wk-editset" data-uid="${it.uid}" data-i="${i}">S${i + 1} · ${fmtSet(s, none)}${s.pain ? ' ⚠' : ''}</button>`).join('');
  const loadStepper = none ? '' : `<div class="stepper"><label for="in-load">${mode === 'perDb' ? 'Charge / haltère' : mode === 'body' ? 'Lest' : 'Charge'} (lb)</label>
        <input id="in-load" data-c="wk-input" data-input data-f="load" inputmode="decimal" type="text" value="${num(draft.load || 0)}" aria-label="Charge en livres">
        <button class="unit mode-btn" data-a="wk-loadmode" data-ex="${esc(ex.id)}">${esc(LOAD_MODES[mode])} ▾</button>
        <div class="ctrl"><button data-a="wk-step" data-f="load" data-d="-1" aria-label="Diminuer la charge">${icon('minus')}</button>
        <button data-a="wk-step" data-f="load" data-d="1" aria-label="Augmenter la charge">${icon('plus')}</button></div></div>`;
  return `<section class="cur card" aria-live="polite">
    ${ssHtml}
    <div class="setno">Série ${step.set} sur ${it.sets}</div>
    <div class="row gap" style="align-items:flex-start"><h2 class="cur-name grow" data-lp="lp-wkitem" data-uid="${it.uid}">${esc(it.name)}</h2></div>
    <div class="set-meta"><span>Objectif <b>${repsLabel(it)} reps</b></span><span>Repos <b>${fmtRest(bl.superset ? Math.max(...bl.items.map(i => i.rest)) : it.rest)}</b></span>${none ? '' : `<span>pas de ${num(it.increment)} lb</span>`}${it.note ? `<span class="accent">${esc(it.note)}</span>` : ''}</div>
    ${alerts}${lastHtml}${warm}
    <div class="steppers ${none ? 'one' : ''}">
      ${loadStepper}
      <div class="stepper"><label for="in-reps">Répétitions</label>
        <input id="in-reps" data-c="wk-input" data-input data-f="reps" inputmode="numeric" type="text" value="${draft.reps}" aria-label="Répétitions effectuées">
        <span class="unit">${ex.unilateral ? 'par côté' : 'effectuées'}</span>
        <div class="ctrl"><button data-a="wk-step" data-f="reps" data-d="-1" aria-label="Moins de répétitions">${icon('minus')}</button>
        <button data-a="wk-step" data-f="reps" data-d="1" aria-label="Plus de répétitions">${icon('plus')}</button></div></div>
    </div>
    <div class="plates" id="plates">${plates}</div>
    <div class="feel" role="group" aria-label="Ressenti de la série (facultatif)"><span class="small muted">Ressenti</span>${Object.entries(FEELS).map(([k, v]) => `<button class="chip ${draft.feel === k ? 'sel' : ''}" data-a="wk-feel" data-v="${k}">${v}</button>`).join('')}</div>
    <button class="btn primary big validate" data-a="wk-validate">${icon('check')} Valider la série ${step.set}</button>
    <div class="cur-actions">
      <button data-a="go" data-href="#/ex/${encodeURIComponent(it.ex)}?from=workout">${icon('info')}Fiche</button>
      <a href="${shortsUrl(shortsQuery(ex))}" target="_blank" rel="noopener">${icon('video')}Short</a>
      <button data-a="wk-swap" data-uid="${it.uid}">${icon('swap')}Remplacer</button>
      <button data-a="wk-pain" class="${draft.pain ? 'on' : ''}" aria-pressed="${!!draft.pain}">${icon('alert')}${draft.pain ? 'Noté' : 'Douleur'}</button>
      <button data-a="wk-more" data-uid="${it.uid}">${icon('dots')}Plus</button>
    </div>
    ${done ? `<div class="done-sets">${done}</div>` : ''}
  </section>`;
}

// Séries d'approche, recalculées en direct quand la charge de travail change.
function rampHtml(it, load) {
  const ws = warmupSets(load, { barbell: PLATE_EX.has(it.ex), bar: state.settings.barWeight, step: 5 });
  if (!ws.length) return `<div class="warmup small muted">${icon('timer', 's')} Saisis ta charge de travail ci-dessous : les séries d’approche se calculent automatiquement.</div>`;
  return `<details class="warmup" open><summary>${icon('timer', 's')} Séries d’approche (non comptées)</summary>
    <ol>${ws.map(s => `<li>${fmtLb(s.load)} × ${s.reps}</li>`).join('')}</ol><p class="tiny muted">Repos court (60–90 s) entre ces séries.</p></details>`;
}

function refreshLoadExtras(it) {
  if (PLATE_EX.has(it.ex)) { const p = $('#plates'); if (p) p.innerHTML = platesHtml(draft.load); }
  const r = $('#ramp'); if (r) r.innerHTML = rampHtml(it, draft.load);
}

function platesHtml(load) {
  const bar = state.settings.barWeight;
  if (!load) return '';
  if (load < bar) return `Charge inférieure au poids de la barre (${bar} lb)`;
  if (load === bar) return `Barre seule (${bar} lb)`;
  const p = platesPerSide(load, bar, state.settings.plates);
  return `Par côté : <b>${p.plates.map(x => num(x)).join(' + ') || '—'}</b>${p.rest ? ` (+${p.rest} lb manquant)` : ''} · barre ${bar} lb`;
}

// ───── Échauffement guidé ─────
function warmupCard(w) {
  const wu = warmupFor(w.sessionId);
  const steps = warmSteps(w);
  const done = new Set(w.warm?.done || []);
  const t = w.warm?.timer;
  const rows = steps.map((s, i) => {
    const on = done.has(i);
    let timer = '';
    if (s.timer) {
      if (t && t.i === i) {
        const remain = Math.ceil((t.endsAt - Date.now()) / 1000);
        timer = `<div class="wu-timer"><span id="warm-timer" class="num">${remain > 0 ? fmtClock(remain) : 'Fini'}</span><button class="btn small" data-a="wu-timer-stop">Arrêter</button></div>`;
      } else timer = `<button class="btn small soft wu-timer-btn" data-a="wu-timer" data-i="${i}">${icon('play', 's')} ${fmtClock(s.timer)}</button>`;
    }
    const demo = s.q ? `<a class="wu-demo" href="${shortsUrl(s.q)}" target="_blank" rel="noopener">Short ${icon('chevron', 's')}</a>` : '';
    return `<div class="wu-step ${on ? 'done' : ''}">
      <button class="wu-check" data-a="wu-toggle" data-i="${i}" aria-pressed="${on}" aria-label="Fait : ${esc(s.name)}">${on ? icon('check', 's') : ''}</button>
      <div class="grow" data-a="wu-toggle" data-i="${i}"><b>${esc(s.name)}</b>${s.band ? ' <span class="chip">élastique</span>' : ''}${s.extra ? ` <span class="chip amber">douleur récente : ${esc(s.extra.toLowerCase())}</span>` : ''}
        <div class="small accent">${esc(s.dose)}</div><div class="small muted">${esc(s.how)}</div></div>
      <div class="wu-side">${timer}${demo}</div></div>`;
  }).join('');
  const n = done.size, total = steps.length;
  return `<section class="cur card">
    <div class="setno">Échauffement · ${n}/${total}</div>
    <h2 class="cur-name">${esc(wu.title)}</h2>
    <p class="small muted">Facultatif et non compté dans la progression. Tout doit rester sans douleur : si le genou ou l’épaule proteste, réduis l’amplitude ou passe l’exercice.</p>
    <div class="wu-list">${rows}</div>
    <p class="small muted">${esc(wu.then)}</p>
    <button class="btn primary big validate" data-a="wu-finish">${icon('play')} Commencer les séries</button>
    <div class="center"><button class="link-btn" data-a="wu-finish">Passer l’échauffement</button></div>
  </section>`;
}

function finishedCard(w) {
  return `<section class="cur card accent-card center">
    <div style="font-size:2.4rem">🏁</div><h2>Toutes les séries sont faites</h2>
    <p class="muted">Durée : <b class="num" data-live="elapsed">${fmtClock((Date.now() - w.startedAt) / 1000)}</b></p>
    <button class="btn primary big mt" data-a="wk-finish">${icon('check')} Terminer et enregistrer</button></section>`;
}

function planList(w, step) {
  let html = `<div class="section-title">Plan de la séance <span class="tiny faint">· appui long sur un exercice pour les options</span></div><div class="plan">`;
  for (const b of blocks(w.items)) {
    if (b.superset) html += `<div class="ss-group"><div class="ss-label">${icon('bolt', 's')} Superset</div>`;
    for (const it of b.items) {
      const d = doneCount(w, it.uid);
      const none = loadMode(getEx(it.ex)) === 'none';
      const cls = step && step.uid === it.uid ? 'cur-item' : d >= it.sets ? 'complete' : '';
      const dots = Array.from({ length: it.sets }, (_, k) => `<i class="${k < d ? 'on' : ''}"></i>`).join('');
      html += `<div class="plan-item ${cls}" data-a="wk-focus" data-lp="lp-wkitem" data-uid="${it.uid}">
        <div class="pname">${esc(it.name)}<small class="num">${it.sets} × ${repsLabel(it)}${d ? ' · ' + (w.log[it.uid] || []).map(s => fmtSet(s, none)).join(', ') : ''}</small></div>
        <div class="dots">${dots}</div></div>`;
    }
    if (b.superset) html += `</div>`;
  }
  return html + `</div><button class="btn ghost block mt" data-a="wk-finish">${icon('flag')} Terminer la séance</button>`;
}

function restPanel(w) {
  if (!w.rest) return '';
  const r = w.rest;
  const remain = Math.ceil((r.endsAt - Date.now()) / 1000);
  const over = remain <= 0;
  const off = RING_C * (1 - Math.max(0, remain) / r.total);
  return `<div class="rest ${w.restMin ? 'min' : ''} ${over ? 'over' : ''}" id="rest">
    <div class="rest-panel" role="timer" aria-label="Temps de repos">
      <div class="rest-top"><span class="chip accent">${icon('timer', 's')} Récupération</span><button class="link-btn" data-a="rest-min">Réduire</button></div>
      <div class="rest-ring"><svg viewBox="0 0 200 200"><circle class="track" cx="100" cy="100" r="90" fill="none" stroke-width="10"/>
        <circle class="bar" id="rest-bar" cx="100" cy="100" r="90" fill="none" stroke-width="10" stroke-linecap="round" stroke-dasharray="${RING_C}" stroke-dashoffset="${off}"/></svg>
        <div class="label"><div class="rest-time" id="rest-time">${over ? 'Go !' : fmtClock(remain)}</div><div class="small muted">sur ${fmtClock(r.total)}</div></div></div>
      <div class="rest-next">Ensuite : <b>${esc(r.label || '')}</b></div>
      <div class="rest-btns"><button class="btn" data-a="rest-add" data-d="-15">−15 s</button><button class="btn" data-a="rest-add" data-d="15">+15 s</button>
        <button class="btn primary" data-a="rest-skip">${icon('skip', 's')} Passer</button></div>
    </div>
    <button class="rest-pill" data-a="rest-max">${icon('timer', 's')} <span id="rest-pill">${over ? 'Go !' : fmtClock(remain)}</span></button>
  </div>`;
}

// ───── Mise à jour en direct (appelée par le ticker global) ─────
function tickWarm(w) {
  const t = w.warm && w.warm.timer;
  if (!t) return;
  const remain = Math.ceil((t.endsAt - Date.now()) / 1000);
  const el = $('#warm-timer');
  if (el) el.textContent = remain > 0 ? fmtClock(remain) : 'Fini';
  if (remain <= 0 && !t.alerted) {
    t.alerted = true;
    if (!w.warm.done.includes(t.i)) w.warm.done.push(t.i);
    save();
    alertRestEnd('suite de l’échauffement');
  }
  if (remain <= -3) { w.warm.timer = null; save(); if (location.hash.startsWith('#/workout')) rerender(); }
}

export function tick() {
  const w = state.active;
  if (w) tickWarm(w);
  if (!w || !w.rest) return;
  const remain = Math.ceil((w.rest.endsAt - Date.now()) / 1000);
  const t = $('#rest-time'), bar = $('#rest-bar'), pill = $('#rest-pill'), box = $('#rest');
  const txt = remain <= 0 ? 'Go !' : fmtClock(remain);
  if (t) t.textContent = txt;
  if (pill) pill.textContent = txt;
  if (bar) bar.setAttribute('stroke-dashoffset', RING_C * (1 - Math.max(0, remain) / w.rest.total));
  if (box) box.classList.toggle('over', remain <= 0);
  if (remain <= 0 && !w.rest.alerted) {
    w.rest.alerted = true;
    save();
    alertRestEnd(w.rest.label);
  }
  if (remain <= -4) { w.rest = null; w.restMin = false; save(); if (location.hash.startsWith('#/workout')) rerender(); }
}

// ───── Alertes : son, vibration, notification ─────
let audioCtx = null;
export function unlockAudio() {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  } catch (e) { /* pas d'audio */ }
}
function beep() {
  if (!audioCtx) return;
  const t0 = audioCtx.currentTime;
  [0, 0.22, 0.44].forEach((d, i) => {
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.type = 'sine'; o.frequency.value = i === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.35, t0 + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.18);
    o.connect(g).connect(audioCtx.destination);
    o.start(t0 + d); o.stop(t0 + d + 0.2);
  });
}
function alertRestEnd(label) {
  const s = state.settings;
  if (document.hidden) {
    // App en arrière-plan : c'est le service worker qui envoie la notification (voir sw.js).
    // Secours si le service worker ne contrôle pas encore la page.
    if (s.notify && !navigator.serviceWorker?.controller && 'Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
      navigator.serviceWorker.ready.then(reg => reg.showNotification('Repos terminé', { body: label ? `À toi : ${label}` : 'Série suivante', tag: 'fonte-rest', renotify: true, icon: 'assets/icons/icon-192.png', vibrate: [300, 150, 300, 150, 300] })).catch(() => {});
    }
    return;
  }
  if (s.sound) beep();
  if (s.vibrate) haptic([250, 120, 250]);
}

// Le service worker programme la notification de fin de repos : elle arrive même si l'app est
// en arrière-plan ou l'écran éteint (pas de son joué par l'app → ta musique ou ton podcast ne sont pas coupés).
export function syncRestToSW() {
  try {
    const c = navigator.serviceWorker?.controller;
    if (!c) return;
    const w = state.active, r = w && w.rest;
    const on = !!(r && !r.alerted && state.settings.notify && 'Notification' in window && Notification.permission === 'granted');
    c.postMessage({ type: 'rest', endsAt: on ? r.endsAt : 0, label: r ? r.label : '' });
  } catch (e) { /* ignoré */ }
}

// ───── Verrouillage de l'écran (Wake Lock) ─────
let wakeLock = null;
export async function keepAwake(on) {
  try {
    if (on && state.settings.keepAwake && 'wakeLock' in navigator) {
      if (!wakeLock || wakeLock.released) wakeLock = await navigator.wakeLock.request('screen');
    } else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch (e) { /* refusé (batterie faible, etc.) */ }
}

// ───── Actions ─────
const cur = () => { const w = state.active; const s = w && curStep(w); return s ? { w, step: s, it: w.items.find(i => i.uid === s.uid) } : null; };

function readInputs() {
  const l = $('#in-load'), r = $('#in-reps');
  if (l) { const v = parseFloat(String(l.value).replace(',', '.')); if (!isNaN(v)) draft.load = Math.max(0, v); }
  if (r) { const v = parseInt(r.value, 10); if (!isNaN(v)) draft.reps = Math.max(0, v); }
}

function startRest(w, seconds, nextStepObj) {
  const nIt = nextStepObj && w.items.find(i => i.uid === nextStepObj.uid);
  w.rest = { endsAt: Date.now() + seconds * 1000, total: seconds, label: nIt ? `${nIt.name} — série ${nextStepObj.set}` : '', alerted: false };
  w.restMin = false;
}

// Choix de la douleur : zone (obligatoire), côté (facultatif), intensité (gênante par défaut).
let pp = { zone: null, side: null, level: 2 };
function painPickSheet() {
  pp = { zone: null, side: null, level: 2 };
  const chips = (a, obj, sel) => Object.entries(obj).map(([k, v]) => `<button class="chip ${String(sel) === k ? 'sel' : ''}" data-a="${a}" data-v="${k}">${esc(v[0].toUpperCase() + v.slice(1))}</button>`).join('');
  sheet(`<h3>${icon('alert', 's')} Où as-tu mal ?</h3>
    <div class="chips pp" data-g="zone">${chips('pp-zone', PAIN_ZONES, null)}</div>
    <div class="small muted mt">Côté (facultatif)</div><div class="chips pp" data-g="side">${chips('pp-side', SIDES, null)}</div>
    <div class="small muted mt">Intensité</div><div class="chips pp" data-g="level">${chips('pp-level', PAIN_LEVELS, 2)}</div>
    <button class="btn primary block mt" data-a="pp-ok" id="pp-ok" disabled>Noter la douleur</button>
    <p class="tiny muted mt-s">Enregistrée avec la série à la validation. Consultable dans Suivi → Douleurs.</p>`);
}
function ppSelect(el, key) {
  const v = el.dataset.v;
  pp[key] = pp[key] === v && key === 'side' ? null : (key === 'level' ? +v : v);
  $$(`.chips[data-g="${key}"] .chip`).forEach(c => c.classList.toggle('sel', String(pp[key]) === c.dataset.v));
  const ok = $('#pp-ok'); if (ok) ok.disabled = !pp.zone;
}

function loadModeSheet(exId) {
  const ex = getEx(exId), m = loadMode(ex);
  sheet(`<h3>Comment noter la charge ?</h3><p class="small muted">${esc(ex.name)} · ce choix est mémorisé pour cet exercice.</p>
    <div class="opt-list">${Object.entries(LOAD_MODES).filter(([k]) => k !== 'none' || ex.load === 'none').map(([k, v]) => `<button class="opt" data-a="wk-setmode" data-ex="${esc(exId)}" data-m="${k}">${k === m ? icon('check') : icon('dumbbell')}<div>${esc(v)}${k === 'plates' ? '<small>Ex. presse : additionne tous les disques posés, sans compter le chariot.</small>' : k === 'stack' ? '<small>Le chiffre affiché sur la machine, même si les deux jambes ou bras travaillent ensemble.</small>' : ''}</div></button>`).join('')}</div>`);
}

export function exerciseMenu(uid) {
  const w = state.active; const it = w.items.find(i => i.uid === uid); if (!it) return;
  const ex = getEx(it.ex);
  const d = doneCount(w, uid), full = d >= it.sets;
  const step = curStep(w);
  const hasHist = state.history.some(h => h.entries.some(e => e.ex === it.ex && e.sets.length));
  sheet(`<h3>${esc(it.name)}</h3><div class="opt-list">
    ${!full && step?.uid !== uid ? `<button class="opt" data-a="wk-focus" data-uid="${uid}">${icon('play')}<div>Faire maintenant</div></button>` : ''}
    ${!full ? `<button class="opt" data-a="wk-later" data-uid="${uid}">${icon('timer')}<div>Plus tard (machine occupée)<small>Déplace l’exercice en fin de séance.</small></div></button>` : ''}
    <button class="opt" data-a="wk-swap" data-uid="${uid}">${icon('swap')}<div>Remplacer</div></button>
    <a class="opt" href="${shortsUrl(shortsQuery(ex))}" target="_blank" rel="noopener">${icon('video')}<div>Vidéo courte (Shorts)</div></a>
    <button class="opt" data-a="go" data-href="#/ex/${encodeURIComponent(it.ex)}?from=workout">${icon('info')}<div>Fiche de l’exercice</div></button>
    ${hasHist ? `<button class="opt" data-a="go" data-href="#/progress/${encodeURIComponent(it.ex)}">${icon('chart')}<div>Ma progression</div></button>` : ''}
    ${ex.load !== 'none' ? `<button class="opt" data-a="wk-loadmode" data-ex="${esc(it.ex)}">${icon('dumbbell')}<div>Type de charge<small>${esc(LOAD_MODES[loadMode(ex)])}</small></div></button>` : ''}
    <button class="opt" data-a="wk-addset" data-uid="${uid}">${icon('plus')}<div>Ajouter une série<small>${it.sets} prévue${it.sets > 1 ? 's' : ''} actuellement</small></div></button>
    ${it.sets > Math.max(1, d) ? `<button class="opt" data-a="wk-remset" data-uid="${uid}">${icon('minus')}<div>Retirer une série</div></button>` : ''}
    ${!full ? `<button class="opt" data-a="wk-skipex" data-uid="${uid}">${icon('skip')}<div>Passer cet exercice<small>Fatigue, douleur…</small></div></button>` : ''}
    <button class="opt" data-a="wk-notes">${icon('edit')}<div>Notes de séance</div></button></div>`);
}

export const actions = {
  'start': el => startWorkout(el.dataset.id),
  'start-nowarm': el => { closeSheet(); startWorkout(el.dataset.id, { noWarmup: true }); },
  'ci-form': el => { const w = state.active; w.checkin = { ...(w.checkin || {}), form: +el.dataset.v }; checkinMaybeDone(w); },
  'ci-mood': el => { const w = state.active; w.checkin = { ...(w.checkin || {}), mood: +el.dataset.v }; checkinMaybeDone(w); },
  'ci-skip': () => { const w = state.active; w.checkinDone = true; save(); rerender(); },
  'wu-toggle': el => {
    const w = state.active; if (!w) return;
    w.warm = w.warm || { done: [], timer: null };
    const i = +el.dataset.i; const k = w.warm.done.indexOf(i);
    if (k >= 0) w.warm.done.splice(k, 1); else w.warm.done.push(i);
    haptic(10); save(); rerender();
  },
  'wu-timer': el => {
    const w = state.active; const steps = warmSteps(w); const i = +el.dataset.i;
    unlockAudio();
    w.warm.timer = { i, endsAt: Date.now() + steps[i].timer * 1000, total: steps[i].timer, alerted: false };
    save(); rerender();
  },
  'wu-timer-stop': () => { const w = state.active; w.warm.timer = null; save(); rerender(); },
  'wu-finish': () => {
    const w = state.active; if (!w) return;
    w.stage = 'sets'; if (w.warm) w.warm.timer = null;
    unlockAudio(); save(); rerender(); window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'wk-step': el => {
    const c = cur(); if (!c) return;
    readInputs();
    const d = +el.dataset.d;
    if (el.dataset.f === 'load') draft.load = Math.max(0, roundTo((draft.load || 0) + d * c.it.increment, 0.5));
    else draft.reps = Math.max(0, (draft.reps || 0) + d);
    const inp = $(el.dataset.f === 'load' ? '#in-load' : '#in-reps');
    if (inp) inp.value = el.dataset.f === 'load' ? num(draft.load) : draft.reps;
    if (el.dataset.f === 'load') refreshLoadExtras(c.it);
    haptic(8);
  },
  'wk-feel': el => {
    readInputs();
    draft.feel = draft.feel === el.dataset.v ? null : el.dataset.v;
    $$('.feel .chip').forEach(c => c.classList.toggle('sel', c.dataset.v === draft.feel));
    haptic(8);
  },
  'wk-pain': el => {
    readInputs();
    if (draft.pain) { draft.pain = false; el.classList.remove('on'); el.setAttribute('aria-pressed', 'false'); el.lastChild.textContent = 'Douleur'; return; }
    painPickSheet();
  },
  'pp-zone': el => ppSelect(el, 'zone'),
  'pp-side': el => ppSelect(el, 'side'),
  'pp-level': el => ppSelect(el, 'level'),
  'pp-ok': () => {
    if (!pp.zone) return;
    draft.pain = { zone: pp.zone, ...(pp.side ? { side: pp.side } : {}), level: pp.level || 2 };
    closeSheet();
    const b = $('[data-a="wk-pain"]'); if (b) { b.classList.add('on'); b.setAttribute('aria-pressed', 'true'); b.lastChild.textContent = 'Noté'; }
    toast(`Douleur notée (${esc(painText(draft.pain))}). Enregistrée à la validation de la série.`);
  },
  'wk-validate': () => {
    const c = cur(); if (!c) return;
    unlockAudio();
    readInputs();
    const { w, it } = c;
    if (!draft.reps) { toast('Indique le nombre de répétitions effectuées.'); return; }
    (w.log[it.uid] = w.log[it.uid] || []).push({ load: draft.load || 0, reps: draft.reps, ts: Date.now(), pain: draft.pain || false, ...(draft.feel ? { feel: draft.feel } : {}) });
    const pained = draft.pain;
    draft = { key: null };
    w.pick = null;
    w.focus = it.uid;
    const r = afterSet(w, it.uid);
    w.lastChain = r.chain ? r.next.uid : null;
    w.focus = r.next ? r.next.uid : null;
    if (r.rest > 0) startRest(w, r.rest, r.next); else w.rest = null;
    save();
    syncRestToSW();
    haptic(30);
    if (r.chain) toast(`${icon('bolt', 's')} Enchaîne : ${esc(w.items.find(i => i.uid === r.next.uid).name)}`);
    rerender();
    if (pained) painSheet(it.uid);
    else if (r.finished) toast('Dernière série validée. Bravo !');
  },
  'wk-focus': el => {
    const w = state.active; const it = w.items.find(i => i.uid === el.dataset.uid);
    w.focus = el.dataset.uid; w.pick = it && doneCount(w, it.uid) < it.sets ? it.uid : null; w.stage = 'sets'; draft = { key: null };
    save(); closeSheet(); rerender(); window.scrollTo({ top: 0, behavior: 'smooth' });
  },
  'wk-pick': el => { const w = state.active; w.pick = el.dataset.uid; w.focus = el.dataset.uid; draft = { key: null }; save(); rerender(); haptic(8); },
  'wk-later': el => {
    const w = state.active;
    const b = blocks(w.items).find(x => x.items.some(i => i.uid === el.dataset.uid));
    if (!b) return;
    const uids = new Set(b.items.map(i => i.uid));
    w.items = [...w.items.filter(i => !uids.has(i.uid)), ...b.items];
    if (uids.has(w.focus)) w.focus = null;
    if (uids.has(w.pick)) w.pick = null;
    draft = { key: null }; save(); closeSheet(); rerender();
    toast('Déplacé en fin de séance');
  },
  'wk-loadmode': el => loadModeSheet(el.dataset.ex),
  'wk-setmode': el => { setLoadMode(el.dataset.ex, el.dataset.m); closeSheet(); rerender(); toast(`Charge : ${esc(LOAD_MODES[el.dataset.m].toLowerCase())}`); },
  'wk-pain-keep': el => { const w = state.active; w.painAck = { ...(w.painAck || {}), [el.dataset.uid]: true }; save(); rerender(); },
  'wk-stag-ok': el => { const w = state.active; w.stagAck = { ...(w.stagAck || {}), [el.dataset.uid]: true }; save(); rerender(); },
  'wk-reset10': el => {
    readInputs();
    const w = state.active; const it = w.items.find(i => i.uid === el.dataset.uid);
    draft.load = Math.max(0, roundTo((draft.load || 0) * 0.9, it?.increment || 5));
    w.stagAck = { ...(w.stagAck || {}), [el.dataset.uid]: true }; save(); rerender();
    toast('Charge baissée d’environ 10 % : remonte de séance en séance.');
  },
  'rest-add': el => { const w = state.active; if (!w?.rest) return; w.rest.endsAt += (+el.dataset.d) * 1000; w.rest.total = Math.max(5, w.rest.total + (+el.dataset.d)); if (w.rest.endsAt > Date.now()) w.rest.alerted = false; save(); syncRestToSW(); tick(); },
  'rest-skip': () => { const w = state.active; if (!w) return; w.rest = null; save(); syncRestToSW(); rerender(); },
  'rest-min': () => { const w = state.active; w.restMin = true; save(); $('#rest')?.classList.add('min'); },
  'rest-max': () => { const w = state.active; w.restMin = false; save(); $('#rest')?.classList.remove('min'); },
  'wk-swap': el => swapSheet(el.dataset.uid),
  'wk-swap-pick': el => {
    const w = state.active; const it = w.items.find(i => i.uid === el.dataset.uid); const ex = getEx(el.dataset.ex);
    const alsoProgram = $('#swap-prog')?.checked;
    const origUid = it.uid.split('~')[0];
    const done = doneCount(w, it.uid);
    if (done > 0) {
      // Les séries déjà faites restent attribuées à l'exercice d'origine ; le reste passe au nouvel exercice.
      const remaining = it.sets - done;
      it.sets = done;
      if (remaining > 0) {
        const nu = { ...it, uid: `${origUid}~${ex.id}~${Date.now().toString(36)}`, ex: ex.id, name: ex.name, sets: remaining, increment: ex.increment || it.increment, warmup: false };
        w.items.splice(w.items.indexOf(it) + 1, 0, nu);
        w.focus = nu.uid; w.pick = nu.uid;
      }
    } else {
      it.ex = ex.id; it.name = ex.name; it.increment = ex.increment || it.increment;
    }
    if (alsoProgram) { const s = getSession(w.sessionId); const p = s?.items.find(i => i.uid === origUid); if (p) p.ex = ex.id; }
    draft = { key: null }; save(); closeSheet(); rerender();
    toast(`Remplacé par ${esc(ex.name)}${alsoProgram ? ' (aussi dans le programme)' : ' pour cette séance'}`);
  },
  'wk-more': el => exerciseMenu(el.dataset.uid),
  'wk-addset': el => { const it = state.active.items.find(i => i.uid === el.dataset.uid); it.sets++; save(); closeSheet(); rerender(); toast('Série ajoutée'); },
  'wk-remset': el => { const w = state.active; const it = w.items.find(i => i.uid === el.dataset.uid); if (it.sets > Math.max(1, doneCount(w, it.uid))) { it.sets--; save(); } closeSheet(); rerender(); },
  'wk-skipex': el => { const w = state.active; const it = w.items.find(i => i.uid === el.dataset.uid); it.sets = doneCount(w, it.uid); it.skipped = true; w.focus = null; w.pick = null; draft = { key: null }; save(); closeSheet(); rerender(); toast('Exercice passé'); },
  'wk-lighter': () => { draft.load = Math.max(0, roundTo((draft.load || 0) * 0.9, 2.5)); closeSheet(); const l = $('#in-load'); if (l) l.value = num(draft.load); toast('Charge réduite d’environ 10 %. Arrête si la douleur revient.'); },
  'wk-unpain': el => { const w = state.active; const s = (w.log[el.dataset.uid] || []).slice(-1)[0]; if (s) s.pain = false; save(); closeSheet(); rerender(); },
  'wk-editset': el => editSetSheet(el.dataset.uid, +el.dataset.i),
  'wk-saveset': el => {
    const w = state.active; const s = w.log[el.dataset.uid][+el.dataset.i];
    const l = parseFloat(String($('#es-load')?.value ?? s.load).replace(',', '.')), r = parseInt($('#es-reps').value, 10);
    if (!isNaN(l)) s.load = Math.max(0, l); if (!isNaN(r)) s.reps = Math.max(0, r);
    const p = $('#es-pain').checked; s.pain = p ? (s.pain || true) : false;
    save(); closeSheet(); rerender();
  },
  'wk-delset': el => { const w = state.active; w.log[el.dataset.uid].splice(+el.dataset.i, 1); draft = { key: null }; save(); closeSheet(); rerender(); },
  'wk-menu': () => sheet(`<h3>Séance en cours</h3><div class="opt-list">
      <button class="opt" data-a="wk-finish">${icon('flag')}<div>Terminer et enregistrer<small>Les séries non faites seront ignorées.</small></div></button>
      <button class="opt" data-a="wk-notes">${icon('edit')}<div>Notes de séance<small>Sensations, réglages de machine…</small></div></button>
      <button class="opt" data-a="wk-abort">${icon('trash')}<div>Abandonner sans enregistrer<small>Supprime cette séance en cours.</small></div></button></div>`),
  'wk-notes': () => sheet(`<h3>Notes de séance</h3><textarea id="wk-notes-in" placeholder="Ex. : siège de la presse cran 4, bonne énergie…">${esc(state.active.notes || '')}</textarea>
      <button class="btn primary block mt" data-a="wk-notes-save">Enregistrer</button>`),
  'wk-notes-save': () => { state.active.notes = $('#wk-notes-in').value; save(); closeSheet(); toast('Notes enregistrées'); },
  'wk-abort': async () => {
    closeSheet();
    const ok = await confirmSheet('Abandonner la séance ?', 'Les séries notées dans cette séance seront supprimées.', 'Abandonner', true);
    if (!ok) return;
    state.active = null; save(); syncRestToSW(); keepAwake(false); go('#/');
  },
  'wk-finish': () => finishSheet(),
  'wk-save': () => {
    const w = state.active; if (!w) return;
    const notes = $('#fin-notes') ? $('#fin-notes').value : w.notes;
    const sum = summarize(w, state.history);
    const end = Date.now();
    const checkin = w.checkin && (w.checkin.form || w.checkin.mood) ? w.checkin : null;
    const rec = { id: w.id, sessionId: w.sessionId, sessionName: w.sessionName, start: w.startedAt, end, duration: Math.round((end - w.startedAt) / 1000), week: w.week, phase: w.phaseName, notes, ...(checkin ? { checkin } : {}), ...sum };
    state.history.push(rec);
    state.active = null;
    save(); syncRestToSW(); closeSheet(); keepAwake(false);
    toast(rec.records?.length ? `🏆 ${rec.records.length} nouveau${rec.records.length > 1 ? 'x' : ''} record${rec.records.length > 1 ? 's' : ''} ! Séance enregistrée` : 'Bien joué ! Séance enregistrée');
    go('#/history/' + rec.id);
    celebrate(rec.records?.length ? 60 : 36);
    autoBackup(`Séance ${rec.sessionName} du ${new Date(rec.start).toLocaleDateString('fr-FR')}`)
      .then(ok => { if (ok === true) toast('Séance enregistrée · sauvegardée sur GitHub'); else if (ok === false) toast('Sauvegarde GitHub impossible : nouvel essai au prochain lancement.'); });
  }
};

function checkinMaybeDone(w) {
  if (w.checkin.form && w.checkin.mood) { w.checkinDone = true; toast(`Noté : forme ${w.checkin.form}/10 ${MOODS[w.checkin.mood]}`); }
  save(); rerender(); haptic(8);
}

export const changes = {
  'wk-input': el => {
    const c = cur(); if (!c) return;
    readInputs();
    if (el.dataset.f === 'load') refreshLoadExtras(c.it);
  }
};

function painSheet(uid) {
  const w = state.active; const it = w.items.find(i => i.uid === uid);
  const remaining = it.sets - doneCount(w, uid);
  const none = loadMode(getEx(it.ex)) === 'none';
  sheet(`<h3>${icon('alert', 's')} Douleur signalée</h3>
    <p class="muted small">Une douleur n’est pas un signal à ignorer : inutile de forcer. Choisis comment continuer.</p>
    <div class="opt-list">
      ${remaining > 0 ? `<button class="opt" data-a="wk-skipex" data-uid="${uid}">${icon('skip')}<div>Arrêter cet exercice<small>Passer à l’exercice suivant (${remaining} série${remaining > 1 ? 's' : ''} ignorée${remaining > 1 ? 's' : ''}).</small></div></button>` : ''}
      <button class="opt" data-a="wk-swap" data-uid="${uid}">${icon('swap')}<div>Remplacer par une alternative<small>Même groupe musculaire, à tester avec prudence.</small></div></button>
      ${remaining > 0 && !none ? `<button class="opt" data-a="wk-lighter">${icon('minus')}<div>Continuer plus léger<small>−10 % sur la série suivante, uniquement si la douleur a disparu.</small></div></button>` : ''}
      <button class="opt" data-a="wk-unpain" data-uid="${uid}">${icon('x')}<div>Erreur, pas de douleur<small>Retire le signalement.</small></div></button>
    </div>
    <p class="tiny muted mt">Si une douleur revient régulièrement, parles-en à un professionnel de santé (médecin, kiné). Résumé à lui montrer : Suivi → Douleurs.</p>`);
}

function swapSheet(uid) {
  const w = state.active; const it = w.items.find(i => i.uid === uid); const ex = getEx(it.ex);
  const alts = (ex.alts || []).map(getEx);
  const same = allExercises().filter(e => e.group === ex.group && e.id !== ex.id && !alts.some(a => a.id === e.id) && !!e.home === !!ex.home);
  const opt = e => `<button class="opt" data-a="wk-swap-pick" data-uid="${uid}" data-ex="${esc(e.id)}">${icon('swap')}<div>${esc(e.name)}<small>${esc(e.equipment || '')}</small></div></button>`;
  sheet(`<h3>Remplacer « ${esc(ex.name)} »</h3>
    <label class="switch"><span class="small">Modifier aussi le programme</span><input type="checkbox" id="swap-prog"></label>
    ${alts.length ? `<div class="section-title">Alternatives conseillées</div><div class="opt-list">${alts.map(opt).join('')}</div>` : ''}
    ${same.length ? `<div class="section-title">Même groupe (${esc(ex.group)})</div><div class="opt-list">${same.map(opt).join('')}</div>` : ''}`);
}

function editSetSheet(uid, i) {
  const s = state.active.log[uid][i];
  const none = loadMode(getEx(state.active.items.find(x => x.uid === uid)?.ex || '')) === 'none';
  sheet(`<h3>Modifier la série ${i + 1}</h3>
    <div class="ed-grid">${none ? '' : `<label>Charge (lb)<input id="es-load" type="text" inputmode="decimal" value="${num(s.load || 0)}"></label>`}
    <label>Répétitions<input id="es-reps" type="number" inputmode="numeric" value="${s.reps}"></label></div>
    <label class="switch mt"><span>Douleur sur cette série${s.pain && s.pain !== true ? `<br><span class="small muted">${esc(painText(s.pain))}</span>` : ''}</span><input type="checkbox" id="es-pain" ${s.pain ? 'checked' : ''}></label>
    <div class="row gap mt"><button class="btn danger" data-a="wk-delset" data-uid="${uid}" data-i="${i}">${icon('trash', 's')} Supprimer</button>
    <button class="btn primary grow" data-a="wk-saveset" data-uid="${uid}" data-i="${i}">Enregistrer</button></div>`);
}

function finishSheet() {
  const w = state.active; if (!w) return;
  closeSheet();
  const done = doneSets(w), total = totalSets(w);
  if (!done) {
    sheet(`<h3>Aucune série notée</h3><p class="muted">Il n’y a rien à enregistrer pour l’instant.</p>
      <div class="row gap mt"><button class="btn ghost grow" data-a="sheet-close">Continuer</button><button class="btn danger grow" data-a="wk-abort">Abandonner</button></div>`);
    return;
  }
  const sum = summarize(w, state.history);
  const dur = (Date.now() - w.startedAt) / 1000;
  sheet(`<h3>Terminer la séance</h3>
    <div class="stat-row mt"><div class="stat"><b class="num">${fmtClock(dur)}</b><span>durée</span></div>
    <div class="stat"><b class="num">${done}/${total}</b><span>séries</span></div>
    <div class="stat"><b class="num">${Math.round(sum.volume).toLocaleString('fr-FR')}</b><span>lb soulevées</span></div></div>
    ${sum.records.length ? `<div class="card accent-card mt"><b>🏆 Nouveaux records (1RM estimé)</b>${sum.records.map(r => `<div class="small">${esc(r.name)} : ${Math.round(r.e1rm)} lb (avant ${Math.round(r.prev)})</div>`).join('')}</div>` : ''}
    ${done < total ? `<p class="small amber mt">${total - done} série${total - done > 1 ? 's' : ''} non faite${total - done > 1 ? 's' : ''} : elles ne seront pas comptées.</p>` : ''}
    <label class="field"><span>Notes (facultatif)</span><textarea id="fin-notes" placeholder="Sensations, énergie, douleurs…">${esc(w.notes || '')}</textarea></label>
    <div class="row gap mt"><button class="btn ghost grow" data-a="sheet-close">Continuer</button><button class="btn primary grow" data-a="wk-save">${icon('check', 's')} Enregistrer</button></div>`);
}
