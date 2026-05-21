// Notifications dérivées LOCALEMENT depuis les tasks du planning.
// Pas de backend dédié : tout est calculé à partir de getSchedule().
//
// 2 sortes :
//   - "À faire" (computeUpcoming) : tasks open|late sur la fenêtre J → J+3.
//   - "Événements" (computeEventNotifs) : transitions récentes (done, late).
//
// État "lu" + snapshot précédent persistés en localStorage.

import { deriveStatus } from './tasks';

const READ_KEY = 'sara.notif.read';
const SNAPSHOT_KEY = 'sara.notif.snapshot';

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

function isoDate(d) {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}
function addDays(d, n) {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

// Une task "tombe" un jour donné (dateStr / dayKey) ?
function taskOccursOn(task, dateStr, dayKey) {
  if (task.recurrence === 'once') return task.date === dateStr;
  if (task.recurrence === 'daily') return true;
  if (task.recurrence === 'weekly') return task.dayOfWeek === dayKey;
  return false;
}

// ─── À faire (fenêtre J → J+3) ────────────────────────────────────────────
// Retourne [{ dayBucket, dateStr, items: [{ task, status }] }]
// dayBucket ∈ 'today' | 'tomorrow' | 'dayAfter' | 'in3days'
const BUCKETS = ['today', 'tomorrow', 'dayAfter', 'in3days'];

export function computeUpcoming(tasks, now = new Date()) {
  const out = [];
  for (let offset = 0; offset < 4; offset++) {
    const d = addDays(now, offset);
    const dateStr = isoDate(d);
    const dayKey = DAY_KEYS[d.getDay()];
    const items = (tasks || [])
      .filter((task) => taskOccursOn(task, dateStr, dayKey))
      .map((task) => ({ task, status: deriveStatus(task, now) }))
      // On affiche ce qui reste à faire : open / late / pending. Pas done/fail.
      .filter((x) => x.status === 'open' || x.status === 'late' || x.status === 'pending')
      .sort((a, b) => String(a.task.start).localeCompare(String(b.task.start)));
    out.push({ dayBucket: BUCKETS[offset], dateStr, items });
  }
  return out;
}

// Total des tâches "à faire" dans la fenêtre (pour le badge cloche).
export function countUpcoming(tasks, now = new Date()) {
  return computeUpcoming(tasks, now).reduce((sum, g) => sum + g.items.length, 0);
}

// ─── Événements (transitions récentes) ────────────────────────────────────
// Compare l'état actuel au snapshot précédent pour détecter les bascules.
export function computeEventNotifs(tasks, now, prevSnapshot) {
  const events = [];
  const prev = prevSnapshot?.taskStatuses || {};
  const today = isoDate(now);
  for (const task of tasks || []) {
    const status = deriveStatus(task, now);
    const before = prev[task.id];
    // done qui vient de basculer
    if (status === 'done' && before && before !== 'done') {
      events.push({
        id: `evt:${task.id}:done:${today}`,
        type: 'task-done',
        title: task.title || task.threadLabel || 'Tâche',
        body: 'Bravo, séance terminée 🎉',
        ts: task.completedAt || now.toISOString(),
        link: task.workspaceSlug ? { workspaceSlug: task.workspaceSlug, threadSlug: task.threadSlug } : null,
      });
    }
    // open → late
    if (status === 'late' && before === 'open') {
      events.push({
        id: `evt:${task.id}:late:${today}`,
        type: 'task-late',
        title: task.title || task.threadLabel || 'Tâche',
        body: 'Séance en retard — tu peux encore la rattraper.',
        ts: now.toISOString(),
        link: task.workspaceSlug ? { workspaceSlug: task.workspaceSlug, threadSlug: task.threadSlug } : null,
      });
    }
  }
  return events;
}

// ─── localStorage : état lu ───────────────────────────────────────────────
export function getReadIds() {
  try {
    const raw = localStorage.getItem(READ_KEY);
    return new Set(raw ? JSON.parse(raw) : []);
  } catch { return new Set(); }
}
export function markRead(id) {
  try {
    const set = getReadIds();
    set.add(id);
    localStorage.setItem(READ_KEY, JSON.stringify([...set]));
  } catch {}
}
export function markAllRead(ids) {
  try {
    const set = getReadIds();
    for (const id of ids) set.add(id);
    localStorage.setItem(READ_KEY, JSON.stringify([...set]));
  } catch {}
}

// ─── localStorage : snapshot pour détecter les transitions ────────────────
export function getPrevSnapshot() {
  try {
    const raw = localStorage.getItem(SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : { taskStatuses: {} };
  } catch { return { taskStatuses: {} }; }
}
export function saveSnapshot(tasks, now = new Date()) {
  try {
    const taskStatuses = {};
    for (const task of tasks || []) taskStatuses[task.id] = deriveStatus(task, now);
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify({ taskStatuses, ts: now.toISOString() }));
  } catch {}
}
