// Modèle Task + helpers (logique pure + transitions via /api/user/schedule*).
//
// Une Task = un slot du planning, enrichi de champs (`status`, `subtype`,
// `parentTaskId`, `reviewIndex`, `origin`, `startedAt`, `completedAt`).
//
// `late` / `fail` sont DÉRIVÉS à la lecture, jamais persistés côté backend.
//
// Réutilise : createSlot / updateSlot de ./schedule.js.

import { createSlot, updateSlot } from './schedule';

export const DEFAULT_DURATION_MIN = 25;
export const SRS_INTERVALS_DAYS = [0, 1, 3, 7, 21];
export const FAIL_GRACE_HOURS = 24;
const MS_PER_HOUR = 3600 * 1000;
const MS_PER_DAY = 24 * MS_PER_HOUR;

const DAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']; // getDay() → key

// ─── Helpers dates (purs) ─────────────────────────────────────────────────

export function dayKeyFromDate(d) {
  return DAY_KEYS[d.getDay()];
}

export function isoDate(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function parseIsoDate(s) {
  if (!s) return null;
  const [y, m, d] = s.split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d);
}

export function addDays(d, n) {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

function timeToMin(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return 0;
  const [h, m] = hhmm.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minToTime(min) {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ─── Lecture du statut dérivé ─────────────────────────────────────────────

// Retourne la Date "fin réelle" de la task pour comparaison avec now.
// - recurrence='once' + date : utilise task.date + task.end (heure)
// - recurrence='weekly' / 'daily' : pas de Date absolue → null (le caller
//   doit utiliser une heuristique propre s'il veut savoir si "en retard").
function taskEndDate(task) {
  if (task.recurrence === 'once' && task.date) {
    const d = parseIsoDate(task.date);
    if (!d) return null;
    const endMin = timeToMin(task.end || '23:59');
    d.setHours(Math.floor(endMin / 60), endMin % 60, 0, 0);
    return d;
  }
  return null;
}

// Retourne 'open' | 'pending' | 'late' | 'done' | 'fail'.
export function deriveStatus(task, now = new Date()) {
  if (!task) return 'open';
  const persisted = task.status || 'open';
  if (persisted === 'done') return 'done';
  if (persisted === 'pending') {
    // pending qui dépasse 24h sans complétion → fail
    const startedAt = task.startedAt ? new Date(task.startedAt) : null;
    if (startedAt && (now - startedAt) > FAIL_GRACE_HOURS * MS_PER_HOUR) return 'fail';
    return 'pending';
  }
  // status persisté = 'open' → calcul late/fail selon temps
  const end = taskEndDate(task);
  if (!end) return 'open'; // tasks weekly/daily : pas de late dérivé
  if (now < end) return 'open';
  if ((now - end) > FAIL_GRACE_HOURS * MS_PER_HOUR) return 'fail';
  return 'late';
}

// ─── Anti-doublon ────────────────────────────────────────────────────────

export function hasActiveTaskForThread(tasks, workspaceSlug, threadSlug, now = new Date()) {
  if (!workspaceSlug || !threadSlug) return false;
  return (tasks || []).some((t) => {
    if (t.workspaceSlug !== workspaceSlug || t.threadSlug !== threadSlug) return false;
    const s = deriveStatus(t, now);
    return s === 'open' || s === 'pending' || s === 'late';
  });
}

export function hasSrsChainForThread(tasks, workspaceSlug, threadSlug) {
  if (!workspaceSlug || !threadSlug) return false;
  return (tasks || []).some(
    (t) =>
      t.workspaceSlug === workspaceSlug &&
      t.threadSlug === threadSlug &&
      t.origin === 'srs' &&
      t.reviewIndex === 0
  );
}

// ─── Placement availability + anti-collision ─────────────────────────────

// Tasks qui "occupent" une date donnée — utilisé pour calculer les intervalles libres.
function tasksOccupyingDay(tasks, dateStr, dayKey) {
  return (tasks || []).filter((t) => {
    if (!t.start || !t.end) return false;
    if (t.recurrence === 'once') return t.date === dateStr;
    if (t.recurrence === 'daily') return true;
    if (t.recurrence === 'weekly') return t.dayOfWeek === dayKey;
    return false;
  });
}

// Intervalles libres [{startMin, endMin}] d'un jour, après soustraction des occupants.
function freeIntervalsForDay(tasks, availability, dateStr, dayKey) {
  const ranges = availability?.weekly?.[dayKey] || [];
  const occupied = tasksOccupyingDay(tasks, dateStr, dayKey)
    .map((t) => ({ start: timeToMin(t.start), end: timeToMin(t.end) }))
    .sort((a, b) => a.start - b.start);

  const free = [];
  for (const r of ranges) {
    let cursor = timeToMin(r.start);
    const end = timeToMin(r.end);
    for (const occ of occupied) {
      if (occ.end <= cursor) continue;
      if (occ.start >= end) break;
      if (occ.start > cursor) free.push({ start: cursor, end: occ.start });
      cursor = Math.max(cursor, occ.end);
    }
    if (cursor < end) free.push({ start: cursor, end });
  }
  return free;
}

// Cherche le 1er créneau libre de `durationMin` min, à partir de `fromDate`
// (Date), en respectant `availability`. Borne 30 jours en avant.
// Retourne { date, dayOfWeek, start, end } ou null.
export function findFreeSlot(
  tasks,
  availability,
  durationMin = DEFAULT_DURATION_MIN,
  fromDate = new Date()
) {
  const now = new Date();
  for (let offset = 0; offset < 30; offset++) {
    const d = addDays(fromDate, offset);
    const dateStr = isoDate(d);
    const dayKey = dayKeyFromDate(d);
    const free = freeIntervalsForDay(tasks, availability, dateStr, dayKey);
    for (const f of free) {
      // Si c'est aujourd'hui (now), on ne peut pas placer dans le passé.
      const isToday = isoDate(d) === isoDate(now);
      const earliest = isToday
        ? Math.max(f.start, now.getHours() * 60 + now.getMinutes())
        : f.start;
      if (earliest + durationMin <= f.end) {
        return {
          date: dateStr,
          dayOfWeek: dayKey,
          start: minToTime(earliest),
          end: minToTime(earliest + durationMin),
        };
      }
    }
  }
  return null;
}

// True si la candidate { date, dayOfWeek, start, end, recurrence } chevauche
// une task existante (utilisée par SlotForm pour validation manuelle).
export function hasCollision(tasks, candidate) {
  if (!candidate || !candidate.start || !candidate.end) return false;
  const cStart = timeToMin(candidate.start);
  const cEnd = timeToMin(candidate.end);
  for (const t of tasks || []) {
    if (candidate.id && t.id === candidate.id) continue; // ignore self lors d'edit
    // Match temporel jour
    let dayMatch = false;
    if (candidate.recurrence === 'once' && t.recurrence === 'once') {
      dayMatch = t.date === candidate.date;
    } else if (candidate.recurrence === 'weekly' || t.recurrence === 'weekly') {
      dayMatch = t.dayOfWeek === candidate.dayOfWeek;
    } else if (candidate.recurrence === 'daily' || t.recurrence === 'daily') {
      dayMatch = true;
    }
    if (!dayMatch) continue;
    const tStart = timeToMin(t.start);
    const tEnd = timeToMin(t.end);
    if (cStart < tEnd && tStart < cEnd) return true;
  }
  return false;
}

// ─── Création SRS (chaîne J+0 → J+21) ─────────────────────────────────────

// Crée 5 tasks reliées par parentTaskId (T0 = ancre, T1..T4 = révisions).
// Anti-doublon : si une chaîne ou une task active existe pour ce chapitre,
// on ne crée rien et on retourne `{ skipped: true, reason }`.
export async function createChapterTaskChain({
  schedule,
  availability,
  workspaceSlug,
  threadSlug,
  threadLabel,
  subjectName,
  origin,
  firstDate,
  durationMin = DEFAULT_DURATION_MIN,
}) {
  if (!workspaceSlug || !threadSlug) {
    return { created: [], skipped: true, reason: 'missing-thread' };
  }
  if (hasSrsChainForThread(schedule, workspaceSlug, threadSlug)) {
    return { created: [], skipped: true, reason: 'srs-chain-exists' };
  }
  if (hasActiveTaskForThread(schedule, workspaceSlug, threadSlug)) {
    return { created: [], skipped: true, reason: 'active-task-exists' };
  }

  const base = firstDate || new Date();
  const t0Slot = findFreeSlot(schedule, availability, durationMin, base);
  if (!t0Slot) return { created: [], skipped: true, reason: 'no-slot-available' };

  const t0Date = parseIsoDate(t0Slot.date);
  const found = [t0Slot];
  const runningSchedule = [...(schedule || [])];
  runningSchedule.push({
    recurrence: 'once',
    date: t0Slot.date,
    dayOfWeek: t0Slot.dayOfWeek,
    start: t0Slot.start,
    end: t0Slot.end,
  });

  for (let i = 1; i < SRS_INTERVALS_DAYS.length; i++) {
    const targetDate = addDays(t0Date, SRS_INTERVALS_DAYS[i]);
    const slot = findFreeSlot(runningSchedule, availability, durationMin, targetDate);
    if (!slot) {
      return { created: [], skipped: true, reason: `no-slot-for-J+${SRS_INTERVALS_DAYS[i]}` };
    }
    found.push(slot);
    runningSchedule.push({
      recurrence: 'once',
      date: slot.date,
      dayOfWeek: slot.dayOfWeek,
      start: slot.start,
      end: slot.end,
    });
  }

  const buildPayload = (i, parentId) => ({
    type: 'revision',
    subtype: 'revision',
    dayOfWeek: found[i].dayOfWeek,
    start: found[i].start,
    end: found[i].end,
    recurrence: 'once',
    date: found[i].date,
    title:
      i === 0
        ? `📚 ${threadLabel || 'Chapitre'}`
        : `🔁 Révision J+${SRS_INTERVALS_DAYS[i]} — ${threadLabel || 'Chapitre'}`,
    subject: subjectName || '',
    workspaceSlug,
    threadSlug,
    threadLabel: threadLabel || '',
    status: 'open',
    reviewIndex: i,
    origin,
    ...(parentId ? { parentTaskId: parentId } : {}),
  });

  const created = [];
  let t0Id = null;
  for (let i = 0; i < found.length; i++) {
    const payload = buildPayload(i, i === 0 ? null : t0Id);
    try {
      const r = await createSlot(payload);
      if (r?.slot) {
        created.push(r.slot);
        if (i === 0) t0Id = r.slot.id;
      }
    } catch (e) {
      console.error('[createChapterTaskChain] failed at i=' + i, e?.message || e);
      return { created, skipped: false, error: e?.message || String(e) };
    }
  }

  return { created, skipped: false };
}

// ─── Transitions explicites (boutons UI) ──────────────────────────────────

export function startTask(taskId) {
  return updateSlot(taskId, { status: 'pending', startedAt: new Date().toISOString() });
}

export function completeTask(taskId) {
  return updateSlot(taskId, { status: 'done', completedAt: new Date().toISOString() });
}

export function reopenTask(taskId) {
  return updateSlot(taskId, { status: 'open', startedAt: null, completedAt: null });
}
