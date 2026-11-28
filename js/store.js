// Stockage local (localStorage) + sauvegarde / restauration.
import { defaultProgram, upgradeProgramV3, phaseForWeek, PROGRAM_VERSION } from './data/program.js';
import { EX } from './data/exercises.js';

const KEY = 'fonte.v1';
const VERSION = 1;

function mondayOf(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = (x.getDay() + 6) % 7; // lundi = 0
  x.setDate(x.getDate() - day);
  return x;
}
export const isoDate = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export function defaultSettings() {
  return {
    cycleStart: isoDate(mondayOf()),
    deloadAuto: true,
    warmupGuide: true,
    sound: true,
    vibrate: true,
    keepAwake: true,
    notify: true,
    vacation: null,
    firstName: '',
    defaultIncrement: 5,
    barWeight: 45,
    plates: [45, 35, 25, 10, 5, 2.5],
    lastBackup: null
  };
}

function fresh() {
  return { version: VERSION, programVersion: PROGRAM_VERSION, createdAt: Date.now(), settings: defaultSettings(), program: defaultProgram(), custom: [], history: [], active: null, prefs: {} };
}

export let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return fresh();
    return migrate(JSON.parse(raw));
  } catch (e) {
    console.error('Lecture des données impossible', e);
    return fresh();
  }
}

function migrate(s) {
  const base = fresh();
  const out = {
    ...base, ...s,
    settings: { ...base.settings, ...(s.settings || {}) },
    program: s.program && Array.isArray(s.program.sessions) ? s.program : base.program,
    custom: Array.isArray(s.custom) ? s.custom : [],
    history: Array.isArray(s.history) ? s.history : [],
    prefs: s.prefs || {},
    version: VERSION
  };
  // Mise à jour du programme, une seule fois (l'historique est conservé) :
  // v1 → programme par défaut ; v2 → v3 en place (les modifications de l'éditeur sont gardées).
  const pv = s.programVersion || 1;
  if (pv < PROGRAM_VERSION) {
    if (pv < 2) out.program = defaultProgram(); else upgradeProgramV3(out.program);
    if (pv < 3) out.settings.notify = true; // notification de fin de repos activée par défaut (v1.3)
    out.programVersion = PROGRAM_VERSION;
    out.prefs = { ...out.prefs, programNotice: PROGRAM_VERSION };
  }
  return out;
}

let saveErr = null;
export function save() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveErr = null;
    return true;
  } catch (e) {
    saveErr = e;
    console.error('Sauvegarde impossible', e);
    return false;
  }
}
export const lastSaveError = () => saveErr;
save(); // enregistre immédiatement une éventuelle migration (nouveau programme)

export function replaceState(next) { state = migrate(next); save(); }
export function resetAll() { state = fresh(); save(); }

// Demande au navigateur de ne pas effacer les données en cas de manque d'espace.
export async function requestPersistence() {
  try {
    if (navigator.storage && navigator.storage.persist) {
      if (await navigator.storage.persisted()) return true;
      return await navigator.storage.persist();
    }
  } catch (e) { /* ignoré */ }
  return false;
}

// ───── Exercices (bibliothèque + personnalisés) ─────
export function getEx(id) {
  return EX[id] || state.custom.find(c => c.id === id) || { id, name: id, group: 'Autre', kind: 'machine', load: 'total', increment: 5, muscles: { primary: [], secondary: [], stabilizers: [] }, steps: [], errors: [], videos: [], alts: [], custom: true, missing: true };
}
export const allExercises = () => [...Object.values(EX), ...state.custom];

export function addCustomExercise(data) {
  const id = 'c_' + Date.now().toString(36);
  const ex = {
    id, custom: true, name: data.name.trim(), group: data.group || 'Autre', equipment: data.equipment || '', kind: data.kind || 'machine',
    load: data.load || 'total', increment: Number(data.increment) || 5, unilateral: !!data.unilateral,
    muscles: { primary: data.primary || [], secondary: [], stabilizers: [] },
    steps: (data.notes || '').split('\n').map(s => s.trim()).filter(Boolean), errors: [], videos: [], alts: [],
    search: data.name.trim() + ' technique'
  };
  state.custom.push(ex);
  save();
  return ex;
}

// ───── Cycle ─────
// Mode vacances : le cycle est figé à la date de début des vacances.
function cycleDate(date) {
  const v = state.settings.vacation;
  if (v && v.since) { const s = new Date(v.since + 'T00:00:00'); if (date > s) return s; }
  return date;
}
const weeksBetween = (a, b) => Math.round((mondayOf(b) - mondayOf(a)) / 86400000 / 7);
export function cycleWeek(date = new Date()) {
  const start = new Date(state.settings.cycleStart + 'T00:00:00');
  const w = weeksBetween(start, cycleDate(date)) + 1;
  return Math.min(8, Math.max(1, w));
}
export const cycleOver = (date = new Date()) => weeksBetween(new Date(state.settings.cycleStart + 'T00:00:00'), cycleDate(date)) >= 8;

// Active / termine le mode vacances. À la fin, le cycle reprend à la semaine où il s'était arrêté.
export function setVacation(on) {
  const s = state.settings;
  if (on && !s.vacation) s.vacation = { since: isoDate(new Date()) };
  else if (!on && s.vacation) {
    const weeks = weeksBetween(new Date(s.vacation.since + 'T00:00:00'), new Date());
    if (weeks > 0) { const c = new Date(s.cycleStart + 'T00:00:00'); c.setDate(c.getDate() + weeks * 7); s.cycleStart = isoDate(c); }
    s.vacation = null;
  }
  save();
}

// Type de charge choisi pour un exercice (réglable en appui long).
export function setLoadMode(exId, mode) {
  state.prefs.loadMode = { ...(state.prefs.loadMode || {}), [exId]: mode };
  save();
}
export function setCycleWeek(week) {
  const m = mondayOf();
  m.setDate(m.getDate() - (week - 1) * 7);
  state.settings.cycleStart = isoDate(m);
  save();
}
export const currentPhase = () => phaseForWeek(cycleWeek());

// ───── Programme ─────
export const getSession = id => state.program.sessions.find(s => s.id === id);
export const newUid = () => 'i' + Math.random().toString(36).slice(2, 9);

// ───── Export / import ─────
export function exportJSON() {
  return JSON.stringify({ app: 'fonte', exportedAt: new Date().toISOString(), ...state }, null, 2);
}

export function validateImport(obj) {
  if (!obj || typeof obj !== 'object') return 'Fichier illisible.';
  if (!obj.program || !Array.isArray(obj.program.sessions)) return 'Programme absent du fichier.';
  if (!Array.isArray(obj.history)) return 'Historique absent du fichier.';
  return null;
}
