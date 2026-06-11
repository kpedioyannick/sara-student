// Step groups : 3 étapes pédagogiques affichées à l'élève.
// Depuis 2026-05-26, `activities.bloomType` (backend) stocke directement ces step IDs.
// → plus de multi-bloom CSV, plus de mapping bloom→step nécessaire.

export const STEP_GROUPS = [
  { id: 'je-comprends', emoji: '🧠', color: 'rose'   },
  { id: 'je-mentraine', emoji: '✍️', color: 'sky'    },
  { id: 'je-reussis',   emoji: '🏆', color: 'violet' },
  { id: 'examen',       emoji: '📝', color: 'amber'  },
];

export function findStepGroupById(stepId) {
  if (!stepId) return null;
  return STEP_GROUPS.find((g) => g.id === stepId) || null;
}

// i18n keys par step (à passer à t() au site d'appel).
export const STEP_I18N = {
  'je-comprends': { label: 'step.jeComprends.label', sub: 'step.jeComprends.sub', verbAction: 'step.jeComprends.verbAction' },
  'je-mentraine': { label: 'step.jeMentraine.label', sub: 'step.jeMentraine.sub', verbAction: 'step.jeMentraine.verbAction' },
  'je-reussis':   { label: 'step.jeReussis.label',   sub: 'step.jeReussis.sub',   verbAction: 'step.jeReussis.verbAction' },
  'examen':       { label: 'step.examen.label',      sub: 'step.examen.sub',      verbAction: 'step.examen.verbAction' },
};

// Construit un "mode" (shape consommée par ActivitySheet et BloomButton) à partir
// d'un step ID. Le step ID est désormais la valeur de filtre directe côté API.
export function buildStepMode(stepId, t) {
  const g = findStepGroupById(stepId);
  if (!g) return null;
  const keys = STEP_I18N[g.id] || {};
  return {
    id: g.id,
    color: g.color,
    emoji: g.emoji,
    label: keys.label ? t(keys.label) : g.id,
    sub: keys.sub ? t(keys.sub) : '',
    verbAction: keys.verbAction ? t(keys.verbAction) : '',
  };
}
