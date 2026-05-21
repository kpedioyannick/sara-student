// Moteur du coach (pur, stable). On n'y touche presque jamais : toute
// l'évolutivité passe par rules.js (ajouter un déclencheur) et i18n (les textes).
//
// Sélection : filtre par `when(ctx)` → retire les "one-shot" déjà vus →
// trie par `priority` décroissante → renvoie le meilleur candidat construit.

import { RULES } from './rules';

export function pickCoachMessage(ctx, { wasSeen } = {}) {
  if (!ctx) return null;
  const match = RULES
    .filter((r) => { try { return r.when(ctx); } catch { return false; } })
    .filter((r) => !(r.oneShot && wasSeen && wasSeen(`${r.id}:${ctx.key || ''}`)))
    .sort((a, b) => b.priority - a.priority)[0];
  if (!match) return null;
  return {
    ruleId: match.id,
    oneShot: !!match.oneShot,
    seenKey: `${match.id}:${ctx.key || ''}`,
    ...match.build(ctx),
  };
}
