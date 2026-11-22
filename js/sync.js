// Sauvegarde automatique vers un dépôt GitHub PRIVÉ (API « contents »).
// La clé d'accès est rangée à part (localStorage 'fonte.gh') : elle n'apparaît jamais dans les exports ni dans le fichier sauvegardé.
import { state, exportJSON, isoDate } from './store.js';

const KEY = 'fonte.gh';
export const BACKUP_FILE = 'fonte-sauvegarde.json';

export function ghConfig() {
  let c = {};
  try { c = JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { /* ignoré */ }
  if (!c.repo) {
    // Valeur proposée : <compte>/fonte-donnees, déduite de l'adresse <compte>.github.io.
    const m = location.hostname.match(/^([\w-]+)\.github\.io$/);
    c.repo = m ? `${m[1]}/fonte-donnees` : '';
  }
  return c;
}
export function setGhConfig(patch) {
  const c = { ...ghConfig(), ...patch };
  try { localStorage.setItem(KEY, JSON.stringify(c)); } catch (e) { /* ignoré */ }
  return c;
}
export const ghReady = () => { const c = ghConfig(); return !!(c.repo && c.token); };

function b64(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}

function errText(status) {
  if (status === 401) return 'Clé GitHub refusée (incorrecte ou expirée).';
  if (status === 403) return 'Accès refusé : la clé doit avoir le droit « Contents : Read and write » sur ce dépôt.';
  if (status === 404) return 'Dépôt introuvable : vérifie son nom et que la clé y a accès.';
  if (status === 409 || status === 422) return 'Conflit d’écriture : réessaie.';
  return `Erreur GitHub (${status}).`;
}

async function api(cfg, opt = {}) {
  const url = `https://api.github.com/repos/${cfg.repo}/contents/${BACKUP_FILE}`;
  try {
    return await fetch(url, {
      cache: 'no-store', ...opt,
      headers: { Authorization: `Bearer ${cfg.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opt.headers || {}) }
    });
  } catch (e) { throw new Error('Pas de connexion Internet.'); }
}

// Envoie la sauvegarde complète. Chaque envoi crée une version (historique Git du dépôt privé).
export async function pushBackup(message) {
  const cfg = ghConfig();
  if (!cfg.repo || !cfg.token) throw new Error('Sauvegarde GitHub non configurée.');
  try {
    const cur = await api(cfg);
    let sha;
    if (cur.status === 200) sha = (await cur.json()).sha;
    else if (cur.status !== 404) throw new Error(errText(cur.status));
    const body = { message: message || `Sauvegarde du ${isoDate(new Date())}`, content: b64(exportJSON()), ...(sha ? { sha } : {}) };
    const put = await api(cfg, { method: 'PUT', body: JSON.stringify(body) });
    if (!put.ok) throw new Error(errText(put.status));
    setGhConfig({ lastSync: Date.now(), lastError: null });
    return true;
  } catch (e) {
    setGhConfig({ lastError: e.message });
    throw e;
  }
}

// Récupère la dernière sauvegarde (pour restaurer sur un nouveau téléphone).
export async function pullBackup() {
  const cfg = ghConfig();
  if (!cfg.repo || !cfg.token) throw new Error('Sauvegarde GitHub non configurée.');
  const r = await api(cfg, { headers: { Accept: 'application/vnd.github.raw+json' } });
  if (!r.ok) throw new Error(r.status === 404 ? 'Aucune sauvegarde trouvée dans ce dépôt.' : errText(r.status));
  return JSON.parse(await r.text());
}

// Sauvegarde automatique (après une séance, ou au lancement si une séance n'a pas encore été envoyée).
export async function autoBackup(message) {
  const cfg = ghConfig();
  if (!cfg.repo || !cfg.token || cfg.auto === false) return null;
  try { await pushBackup(message); return true; } catch (e) { return false; }
}
export function backupPending() {
  const cfg = ghConfig();
  if (!cfg.repo || !cfg.token || cfg.auto === false) return false;
  const lastEnd = state.history.length ? state.history[state.history.length - 1].end : 0;
  return lastEnd > (cfg.lastSync || 0);
}
