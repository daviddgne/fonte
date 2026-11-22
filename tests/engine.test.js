// Tests du moteur de séance. Ouvrir tests/index.html (via un serveur local ou GitHub Pages).
import { blocks, effectiveSets, nextStep, afterSet, progress, doneSets, totalSets, suggestion, prefill, warmupSets, platesPerSide, estimateSeconds, summarize, e1rm, painStreak, stagnation } from '../js/engine.js';
import { CYCLE, phaseForWeek, defaultProgram, warmupFor, upgradeProgramV3 } from '../js/data/program.js';
import { EX, EXERCISES } from '../js/data/exercises.js';
import { MUSCLES } from '../js/muscles.js';
import { SHAPES } from '../js/data/muscle-shapes.js';

const results = [];
const test = (name, fn) => { try { fn(); results.push([name, true]); } catch (e) { results.push([name, false, e.message]); } };
const eq = (a, b, msg = '') => { const A = JSON.stringify(a), B = JSON.stringify(b); if (A !== B) throw new Error(`${msg} attendu ${B}, obtenu ${A}`); };
const ok = (c, msg) => { if (!c) throw new Error(msg || 'condition fausse'); };

const mk = (items) => ({ items, log: {}, focus: null });
const log = (w, uid, load = 100, reps = 10, pain = false) => { (w.log[uid] = w.log[uid] || []).push({ load, reps, pain, ts: Date.now() }); };

test('blocks : regroupe les supersets consécutifs', () => {
  const b = blocks([{ uid: 'a' }, { uid: 'b', ss: 'x' }, { uid: 'c', ss: 'x' }, { uid: 'd' }]);
  eq(b.map(x => x.items.map(i => i.uid)), [['a'], ['b', 'c'], ['d']]);
  eq(b.map(x => x.superset), [false, true, false]);
});

test('Cycle : aucune série retirée, quelle que soit la semaine (3 minimum)', () => {
  for (let w = 1; w <= 8; w++) { eq(effectiveSets(3, phaseForWeek(w)), 3, `semaine ${w}`); eq(effectiveSets(4, phaseForWeek(w)), 4, `semaine ${w}`); }
  eq(phaseForWeek(8).loadFactor, 0.9, 'décharge : charges −10 %');
  ok(!phaseForWeek(1).loadFactor, 'adaptation : pas de réduction automatique de charge');
});

test('Programme v3 : séances du 14/11, repos 1 min 30 partout, abduction à la place du hip thrust', () => {
  const p = defaultProgram();
  const sig = s => s.items.map(i => `${i.ex}:${i.sets}x${i.reps.join('-')}${i.ss ? '*' : ''}`).join(' ');
  eq(sig(p.sessions[0]), 'squat:3x6-10 bench:3x6-10 latpulldown:3x8-12 rdl:3x8-12 legext:3x10-15 latraise:4x12-20* cablecrunch:3x10-15*');
  eq(sig(p.sessions[1]), 'deadlift:3x4-6 inclinedb:3x8-12 seatedrow:3x8-12 bulgarian:3x8-12 legcurl:3x10-15 reardelt:3x12-20* dbcurl:3x10-15* standcalf:3x12-20');
  eq(sig(p.sessions[2]), 'legpress:3x10-15 machinepress:3x8-12 seatedrow:3x8-12 abduction:3x12-20 seatedlegcurl:3x10-15 dbshoulderpress:3x8-12 hammercurl:3x10-15* seatedcalf:3x12-20*');
  eq(sig(p.sessions[3]), 'latraise:4x12-20* cablecrunch:3x10-15* reardelt:3x12-20* preacher:4x10-15* standcalf:3x12-20');
  ok(p.sessions.every(s => s.items.every(i => i.rest === 90)), 'repos 1 min 30 partout');
  ok(!p.sessions.some(s => s.items.some(i => i.ex === 'hipthrust')), 'aucun hip thrust');
  ok(p.sessions.every(s => s.items.every(i => i.sets >= 3)), '3 séries minimum');
  eq(blocks(p.sessions[3].items).map(b => b.items.length), [2, 2, 1], 'séance D : deux supersets distincts');
});

test('Séances maison M1/M2 : aucun matériel, aucune charge à noter, échauffement sans machine ni élastique', () => {
  const p = defaultProgram();
  const home = p.sessions.filter(s => s.home);
  eq(home.map(s => s.id), ['M1', 'M2']);
  for (const s of home) {
    ok(s.items.every(i => EX[i.ex] && (EX[i.ex].load === 'none' || EX[i.ex].load === 'body')), `${s.id} : poids du corps uniquement`);
    const w = warmupFor(s.id);
    ok(w.steps.every(x => !x.band) && !w.steps.some(x => /lliptique/.test(x.name)), `${s.id} : échauffement sans matériel`);
  }
});

test('Mise à jour v2 → v3 : garde les modifications, remplace le hip thrust, repos 1 min 30, ajoute M1/M2', () => {
  const old = { sessions: [{ id: 'C', name: 'Ma séance C', items: [{ uid: 'u1', ex: 'legpress', sets: 4, reps: [10, 15], rest: 120 }, { uid: 'u2', ex: 'hipthrust', sets: 3, reps: [8, 12], rest: 120, load: 135 }] }] };
  const p = upgradeProgramV3(old);
  eq(p.sessions[0].name, 'Ma séance C', 'nom conservé');
  eq(p.sessions[0].items.map(i => `${i.ex}:${i.sets}/${i.rest}`), ['legpress:4/90', 'abduction:3/90']);
  ok(p.sessions[0].items[1].load === undefined, 'charge du hip thrust non reprise');
  eq(p.sessions.filter(s => s.home).length, 2);
  eq(upgradeProgramV3(p).sessions.length, 3, 'pas de doublon si relancé');
});

test('Superset : commencer par le 2e exercice enchaîne aussi sans repos', () => {
  const w = mk([{ uid: 'x', sets: 2, reps: [12, 20], rest: 90, ss: 's' }, { uid: 'y', sets: 2, reps: [10, 15], rest: 90, ss: 's' }]);
  log(w, 'y'); w.focus = 'y';
  let r = afterSet(w, 'y'); eq([r.chain, r.next], [true, { uid: 'x', set: 1 }]);
  log(w, 'x'); w.focus = 'x';
  r = afterSet(w, 'x'); eq([r.chain, r.rest], [false, 90], 'tour terminé : repos');
});

test('Douleurs : série de séances consécutives avec douleur sur un exercice', () => {
  const H = [
    { start: 1, entries: [{ ex: 'bench', sets: [{ load: 135, reps: 8, pain: { zone: 'epaule', level: 2 } }] }] },
    { start: 2, entries: [{ ex: 'squat', sets: [{ load: 135, reps: 8 }] }] },
    { start: 3, entries: [{ ex: 'bench', sets: [{ load: 135, reps: 8 }, { load: 135, reps: 6, pain: true }] }] }
  ];
  eq(painStreak(H, 'bench'), 2);
  eq(painStreak([...H, { start: 4, entries: [{ ex: 'bench', sets: [{ load: 135, reps: 8 }] }] }], 'bench'), 0, 'remis à zéro sans douleur');
});

test('Stagnation : 3 séances sans progrès du 1RM estimé (décharge ignorée)', () => {
  const s = (load, reps, phase = 'Progression') => ({ start: 0, phase, entries: [{ ex: 'bench', sets: [{ load, reps }] }] });
  ok(stagnation([s(135, 10), s(135, 9), s(135, 10), s(130, 10)], 'bench'), 'stagne');
  ok(!stagnation([s(135, 10), s(135, 9), s(135, 11), s(130, 10)], 'bench'), 'progrès sur la 3e');
  ok(!stagnation([s(135, 10), s(135, 9), s(120, 10, 'Décharge & bilan'), s(130, 10)], 'bench'), 'semaine de décharge exclue');
});

test('Poids du corps au haut de la fourchette → variante plus difficile ; séries « faciles » → +5 lb', () => {
  const bw = { uid: 'p', ex: 'pushup', sets: 3, reps: [8, 20] };
  const h = sets => [{ start: 1, entries: [{ ex: bw.ex, sets, planned: { sets: 3, reps: [8, 20] } }] }];
  eq(suggestion(h([{ load: 0, reps: 20 }, { load: 0, reps: 20 }, { load: 0, reps: 21 }]), bw).reason, 'harder');
  const sq = { uid: 'q', ex: 'squat', sets: 3, reps: [6, 10] };
  const hs = sets => [{ start: 1, entries: [{ ex: 'squat', sets, planned: { sets: 3, reps: [6, 10] } }] }];
  const easy = [{ load: 135, reps: 9, feel: 'easy' }, { load: 135, reps: 8, feel: 'easy' }, { load: 135, reps: 8, feel: 'easy' }];
  const s = suggestion(hs(easy), sq, 5);
  eq([s.reason, s.load], ['easy', 140]);
  eq(suggestion(hs(easy.map((x, i) => i ? x : { ...x, feel: 'ok' })), sq, 5).reason, 'reps', 'une seule série non facile : pas d’augmentation');
});

test('Échauffement guidé : une routine par séance, elliptique 5 min, exercices à l’élastique', () => {
  for (const id of ['A', 'B', 'C', 'D']) {
    const w = warmupFor(id);
    ok(w.steps[0].timer === 300, `${id} : elliptique 5 min`);
    ok(w.steps.some(s => s.band), `${id} : au moins un exercice à l’élastique`);
    ok(w.steps.every(s => s.name && s.dose && s.how), `${id} : consignes complètes`);
  }
});

test('Vidéo Nassim : identifiant valide ou recherche « Nassim Sahili … » pour chaque exercice', () => {
  for (const e of EXERCISES) {
    if (e.nassim) ok(/^[\w-]{11}$/.test(e.nassim.id), `${e.id} : id ${e.nassim.id}`);
    ok(/^Nassim Sahili /.test(e.nassimQuery), `${e.id} : recherche`);
  }
});

test('% de séance = séries faites / séries prévues de TOUTE la séance (exemple 9/18 = 50 %)', () => {
  const items = Array.from({ length: 6 }, (_, i) => ({ uid: 'e' + i, sets: 3, reps: [8, 12], rest: 90 }));
  const w = mk(items);
  for (let i = 0; i < 3; i++) for (let s = 0; s < 3; s++) log(w, 'e' + i);
  eq(totalSets(w), 18); eq(doneSets(w), 9); eq(progress(w), 0.5);
});

test('Exercice simple : repos après chaque série, pas de repos après la dernière série de la séance', () => {
  const w = mk([{ uid: 'a', sets: 2, reps: [8, 12], rest: 120 }, { uid: 'b', sets: 1, reps: [8, 12], rest: 90 }]);
  eq(nextStep(w), { uid: 'a', set: 1 });
  log(w, 'a'); let r = afterSet(w, 'a'); eq([r.rest, r.chain, r.next], [120, false, { uid: 'a', set: 2 }]);
  log(w, 'a'); r = afterSet(w, 'a'); eq([r.rest, r.next], [120, { uid: 'b', set: 1 }]);
  log(w, 'b'); r = afterSet(w, 'b'); eq([r.finished, r.rest], [true, 0]);
});

test('Superset : A1 → A2 sans repos, puis repos, puis A1…', () => {
  const w = mk([{ uid: 'x', sets: 3, reps: [12, 20], rest: 90, ss: 's' }, { uid: 'y', sets: 2, reps: [10, 15], rest: 60, ss: 's' }, { uid: 'z', sets: 1, reps: [8, 12], rest: 120 }]);
  const seq = [];
  for (let i = 0; i < 6; i++) {
    const s = nextStep(w); if (!s) break;
    log(w, s.uid); const r = afterSet(w, s.uid);
    seq.push(`${s.uid}${s.set}:${r.chain ? 'enchaîne' : r.rest}`);
  }
  eq(seq, ['x1:enchaîne', 'y1:90', 'x2:enchaîne', 'y2:90', 'x3:90', 'z1:0']);
});

test('Focus : choisir un autre exercice (machine occupée) puis revenir', () => {
  const w = mk([{ uid: 'a', sets: 2, reps: [8, 12], rest: 60 }, { uid: 'b', sets: 2, reps: [8, 12], rest: 60 }]);
  w.focus = 'b';
  eq(nextStep(w), { uid: 'b', set: 1 });
  log(w, 'b'); log(w, 'b');
  eq(nextStep(w), { uid: 'a', set: 1 }, 'retour au premier exercice incomplet');
});

const hist = (sets, planned = 3) => [{ start: 1, entries: [{ ex: 'squat', sets, planned: { sets: planned, reps: [6, 10] } }] }];
const item = { uid: 'q', ex: 'squat', sets: 3, reps: [6, 10], rest: 180, load: null };

test('Double progression : toutes les séries au haut de la fourchette → +5 lb, retour au bas', () => {
  const s = suggestion(hist([{ load: 135, reps: 10 }, { load: 135, reps: 10 }, { load: 135, reps: 10 }]), item, 5);
  eq([s.reason, s.load, s.reps], ['increase', 140, [6, 6, 6]]);
});
test('Double progression : sinon même charge, +1 rep visée par série (plafonnée)', () => {
  const s = suggestion(hist([{ load: 135, reps: 10 }, { load: 135, reps: 8 }, { load: 135, reps: 7 }]), item, 5);
  eq([s.reason, s.load, s.reps], ['reps', 135, [10, 9, 8]]);
});
test('Douleur la dernière fois → pas d’augmentation proposée', () => {
  const s = suggestion(hist([{ load: 135, reps: 10, pain: true }, { load: 135, reps: 10 }, { load: 135, reps: 10 }]), item, 5);
  eq([s.reason, s.load], ['pain', 135]);
});
test('Première fois : charge de départ du programme', () => {
  const s = suggestion([], { ...item, load: 95 }, 5);
  eq([s.reason, s.load], ['first', 95]);
});
test('Pré-remplissage : reprend la charge de la série précédente de la séance', () => {
  const w = mk([item]); log(w, 'q', 145, 9);
  const p = prefill(w, item, { load: 135, reps: [10, 9, 8] });
  eq(p, { load: 145, reps: 9 });
});

test('Échauffement barre : paliers croissants arrondis à 5 lb, sous la charge de travail', () => {
  eq(warmupSets(185, { barbell: true }), [{ load: 45, reps: 10 }, { load: 95, reps: 8 }, { load: 130, reps: 5 }, { load: 155, reps: 3 }]);
  ok(warmupSets(60, { barbell: true }).every(s => s.load < 60), 'charge légère : paliers sous la charge de travail');
  eq(warmupSets(50, { barbell: false }), [{ load: 25, reps: 10 }, { load: 40, reps: 5 }], 'haltères/machine : 2 paliers');
});
test('Disques par côté (barre 45 lb)', () => {
  eq(platesPerSide(225).plates, [45, 45]);
  eq(platesPerSide(140).plates, [45, 2.5]);
  eq(platesPerSide(185).plates, [45, 25]);
  eq(platesPerSide(45).plates, []);
});

test('Durées estimées du programme par défaut : ≤ 75 min (semaine 3, volume complet)', () => {
  const p = defaultProgram();
  const get = id => EX[id];
  for (const s of p.sessions) {
    const sec = estimateSeconds(s.items, get, { phase: phaseForWeek(3), auto: true });
    ok(sec <= 75 * 60, `${s.name} : ${Math.round(sec / 60)} min`);
  }
});

test('Programme : aucune extension directe des triceps', () => {
  const p = defaultProgram();
  const ids = p.sessions.flatMap(s => s.items.map(i => i.ex));
  ok(!ids.some(id => /triceps|extension-triceps|pushdown|skull/i.test(id)), ids.join(','));
  ok(ids.every(id => EX[id]), 'tous les exercices existent dans la bibliothèque');
});

test('Bibliothèque : muscles connus, alternatives existantes, vidéos au bon format', () => {
  for (const e of EXERCISES) {
    for (const m of [...e.muscles.primary, ...e.muscles.secondary, ...e.muscles.stabilizers]) ok(MUSCLES[m], `${e.id} : muscle inconnu ${m}`);
    for (const a of e.alts || []) ok(EX[a], `${e.id} : alternative inconnue ${a}`);
    for (const v of e.videos || []) ok(/^[\w-]{11}$/.test(v.id), `${e.id} : id vidéo ${v.id}`);
    ok(e.steps.length >= 3, `${e.id} : instructions`);
    ok(e.errors.length >= 1, `${e.id} : erreurs`);
  }
  for (const [k, m] of Object.entries(MUSCLES)) for (const s of m.shapes) ok(SHAPES[s], `${k} : forme ${s} absente`);
});

test('Résumé de séance : volume et record (1RM estimé, Epley)', () => {
  const w = mk([{ uid: 'q', ex: 'squat', name: 'Squat', sets: 2, reps: [6, 10] }]);
  log(w, 'q', 140, 8); log(w, 'q', 140, 7);
  const prev = [{ entries: [{ ex: 'squat', sets: [{ load: 135, reps: 8 }] }] }];
  const s = summarize(w, prev);
  eq(s.volume, 140 * 8 + 140 * 7);
  eq(s.records.length, 1);
  ok(Math.abs(s.records[0].e1rm - e1rm(140, 8)) < 1e-9);
});

// Affichage
const pass = results.filter(r => r[1]).length;
document.getElementById('out').innerHTML = `<h1>${pass}/${results.length} tests réussis</h1>` +
  results.map(([n, p, m]) => `<div class="${p ? 'ok' : 'ko'}">${p ? '✔' : '✘'} ${n}${m ? `<br><small>${m}</small>` : ''}</div>`).join('');
window.__testResults = { pass, total: results.length, failed: results.filter(r => !r[1]) };
