// État local du coach (localStorage). Front-only, aucune dépendance backend.
//  - streak    : jours actifs consécutifs (recordActiveDay au moment d'un exo terminé)
//  - milestones: ids déjà célébrés (anti-répétition des messages "one-shot")
//  - opened    : activités ouvertes mais non terminées → signal d'abandon (E4)
//
// Voir docs/coach-triggers.md.

const STREAK_KEY = 'saraCoachStreak'; // { days: [isoDate, ...] }
const SEEN_KEY = 'saraCoachSeen';     // [milestoneId, ...]
const OPENED_KEY = 'saraCoachOpened'; // { [activityId]: isoTimestamp }

function read(key, fallback) {
  try { const r = localStorage.getItem(key); return r ? JSON.parse(r) : fallback; }
  catch { return fallback; }
}
function write(key, val) {
  try { localStorage.setItem(key, JSON.stringify(val)); } catch {}
}

function isoDay(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

// ─── Streak ────────────────────────────────────────────────────────────────
export function recordActiveDay() {
  const data = read(STREAK_KEY, { days: [] });
  const today = isoDay();
  if (!data.days.includes(today)) {
    data.days.push(today);
    data.days = data.days.slice(-60); // borne mémoire
    write(STREAK_KEY, data);
  }
}

// Jours consécutifs en remontant depuis aujourd'hui. Tolère "pas encore actif
// aujourd'hui" : on démarre alors le décompte à partir d'hier.
export function getStreak() {
  const set = new Set(read(STREAK_KEY, { days: [] }).days);
  if (set.size === 0) return 0;
  const today = new Date();
  let streak = 0;
  for (let i = 0; i < 366; i++) {
    const d = isoDay(new Date(today.getTime() - i * 86400000));
    if (set.has(d)) streak++;
    else if (i === 0) continue; // pas encore actif aujourd'hui → on regarde dès hier
    else break;
  }
  return streak;
}

// Vrai si un jour actif a déjà été enregistré aujourd'hui.
export function wasActiveToday() {
  return new Set(read(STREAK_KEY, { days: [] }).days).has(isoDay());
}

// ─── Milestones vus (anti-répétition) ───────────────────────────────────────
export function markMilestoneSeen(id) {
  if (!id) return;
  const s = read(SEEN_KEY, []);
  if (!s.includes(id)) { s.push(id); write(SEEN_KEY, s.slice(-200)); }
}
export function wasMilestoneSeen(id) {
  if (!id) return false;
  return read(SEEN_KEY, []).includes(id);
}

// ─── Activités ouvertes / abandon (E4) ──────────────────────────────────────
export function markActivityOpened(activityId) {
  if (activityId == null) return;
  const o = read(OPENED_KEY, {});
  o[String(activityId)] = new Date().toISOString();
  write(OPENED_KEY, o);
}
export function clearActivityOpened(activityId) {
  if (activityId == null) return;
  const o = read(OPENED_KEY, {});
  if (o[String(activityId)]) { delete o[String(activityId)]; write(OPENED_KEY, o); }
}
export function getOpenedActivities() {
  return Object.keys(read(OPENED_KEY, {}));
}
