// Construit le snapshot `ctx` consommé par le moteur coach.
//
// IMPORTANT : la logique de validation d'un objectif vit ENTIÈREMENT côté
// backend (objectivesProgression.js, seuils VALIDATE_THRESHOLD_*). Le front ne
// recalcule rien : il LIT le champ `status` renvoyé par l'API. Source de vérité
// unique → pas de divergence entre écrans / coach chat.
//   status ∈ todo | in_progress | validated | struggling

import { getStreak } from '../coachState';

export function deriveObjStatus(p) {
  return p?.status || 'todo';
}

export function isValidated(p) {
  return p?.status === 'validated';
}

// Premier objectif non validé (= prochaine cible). -1 si tout est validé.
export function firstUnvalidatedIndex(objectives = [], progressByObj = {}) {
  for (let i = 0; i < objectives.length; i++) {
    if (!isValidated(progressByObj[objectives[i].id])) return i;
  }
  return -1;
}

export function buildCoachContext({
  surface,
  event = null,
  objective = null,
  objectives = [],
  progressByObj = {},
  today = null,
  key = null,
  // Contexte "immédiat" (feedback par exo / streak), fourni par ActivitySheet :
  correctRun = 0,
  streakMilestone = null,
  result = null,
}) {
  const idx = firstUnvalidatedIndex(objectives, progressByObj);
  const progress = objective ? progressByObj[objective.id] : null;
  return {
    surface,
    event,
    key: key || (objective ? `obj-${objective.id}` : surface),
    objective,
    objectives,
    progressByObj,
    progress: progress || null,
    status: deriveObjStatus(progress),
    nextObjectiveIndex: idx,
    allValidated: idx === -1 && objectives.length > 0,
    today,
    streak: getStreak(),
    correctRun,
    streakMilestone,
    result,
  };
}
