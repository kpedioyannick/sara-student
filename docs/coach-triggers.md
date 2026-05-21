# Coach Sara — déclencheurs, réactions & architecture

Référence pour implémenter le coach (`lib/coach/`). Deux parties :
1. **La grille** déclencheur → réaction (le quoi).
2. **L'architecture** pensée pour qu'ajouter un déclencheur/message reste trivial (le comment).

Prérequis : la **Phase 0** (capture des résultats d'exos dans `user_exercises` :
`isCorrect`, `correct`, `total`) doit être en place — sinon le coach n'a pas de signal de
qualité. Voir `~/.claude/plans/starry-percolating-garden.md`.

---

## 1. Grille déclencheur → réaction

Tons : 🎉 célébration · 💪 encouragement · 🤗 réconfort · 👉 incitation · ⏰ rappel · 👋 accueil · ℹ️ info

### A. Immédiat (pendant la session, après une action)
| # | Déclencheur | Source | Ton | Message (ex.) | CTA |
|---|---|---|---|---|---|
| A1 | Exo réussi (≥80 %) | `isCorrect` | 🎉 | « Bien joué, {n}/{total} ! » | Exo suivant |
| A2 | Exo raté (<80 %) | `correct/total` | 🤗 | « Pas grave, on apprend en se trompant. » | Voir la fiche |
| A3 | 3 exos réussis d'affilée | série en session | 🎉 | « 3 d'affilée 🔥 » | Continuer |
| A4 | Tout 1er exercice | 1ʳᵉ ligne | 👋 | « Ton premier exo, c'est parti ! » | — |
| A5 | Objectif validé (≥10 & ≥80 %) | `status:validated` | 🎉 | « Objectif maîtrisé ✅ » | Objectif suivant |
| A6 | Chapitre complété | progression thread | 🎉 | « Chapitre bouclé ! 🏆 » | Planifier révision |
| A7 | Passage de niveau Bloom | `bloomType` | 💪 | « Tu passes à Comprendre ! » | — |

### B. Difficulté (remédiation)
| # | Déclencheur | Source | Ton | Message | CTA |
|---|---|---|---|---|---|
| B1 | 2-3 échecs même objectif | suite `isCorrect=false` | 🤗 | « Cet objectif résiste, on reprend par la carte mentale ? » | Carte mentale |
| B2 | Objectif `struggling` (≥10, <80 %) | `status:struggling` | 💪 | « Refais Mémoriser pour ancrer les bases. » | Mémoriser |
| B3 | Réussite en baisse | `successRate` ↓ | ℹ️ | « Petite baisse, fais une pause. » | — |

### C. Proactif (next-step, à l'arrivée sur un écran)
| # | Déclencheur | Source | Ton | Message | CTA |
|---|---|---|---|---|---|
| C1 | Objectif en cours (fiche) | progression objectif | 👉 | « Tu en es à {n}/5, continue. » | Continuer |
| C2 | Fiche lue, aucune activité | pas d'exo sur l'objectif | 👉 | « Teste-toi : lance une activité 💡 » | Mémoriser |
| C3 | Objectif validé → suivant | `status` | 💪 | « Direction l'objectif suivant ! » | Objectif suivant |
| C4 | Chapitre ≥80 % | progression thread | 💪 | « Plus que {n} objectif(s) ! » | Reprendre |
| C5 | Footer ChapterSheet | 1ᵉʳ objectif non validé | 👉 | « Reprends à l'objectif {n} » | Reprendre |

### D. Régularité & planning
| # | Déclencheur | Source | Ton | Message | CTA |
|---|---|---|---|---|---|
| D1 | Séance prévue aujourd'hui | `getSchedule`+`deriveStatus=open` | ⏰ | « {n} révision(s) aujourd'hui. » | Ouvrir planning |
| D2 | Séance en retard | `deriveStatus=late` | 👉 | « Une révision t'attend depuis hier. » | Reprendre |
| D3 | Séance ratée | `deriveStatus=fail` | 🤗 | « Séance manquée, on replanifie ? » | Replanifier |
| D4 | Streak 3/7/30 j | `computeStreakDays` | 🎉 | « {days} jours d'affilée 🔥 » | — |
| D5 | Streak en danger (soir, rien fait) | streak + date | 👉 | « Ne casse pas ta série ! » | Reprendre |

### E. Inactions / absences (déclencheur passif : check au load ou cron/push)
| # | Déclencheur | Source | Ton | Message | CTA |
|---|---|---|---|---|---|
| E1 | Retour après ≥3 j | `lastActivity` | 👋 | « Content de te revoir ! » | Reprendre |
| E2 | Inactif depuis X j | `lastActivity` | 👉 | « 10 min suffisent aujourd'hui. » | Reprendre |
| E3 | Chapitre commencé jamais fini | progression+`lastActivity` | 👉 | « On termine {chapitre} ? » | Reprendre |
| E4 | Exo ouvert jamais complété | `coachState.openedActivities` (localStorage) | 👉 | « Tu as laissé un exo en chemin. » | Reprendre |

**Priorité** si plusieurs déclencheurs simultanés :
`celebrate (A) > difficulté (B) > planning-retard (D2/D3) > next-step (C) > régularité (D) > absence (E)`.

### Décisions arbitrées
- **E4 (abandon) — RETENU.** Phase 0 n'écrit en base qu'à la complétion. On réintroduit le
  signal « ouvert » **côté front uniquement**, dans `coachState.openedActivities` (localStorage) :
  `markActivityOpened(activityId)` au render de l'exo (là où `recordExercise` à l'ouverture a été
  retiré), `clearActivityOpened(activityId)` à la complétion. E4 se déclenche s'il reste des
  entrées non complétées au chargement suivant. Zéro modif backend, pas de conflit d'idempotence.
- **E1–E3 hors-session (push) — PHASE ULTÉRIEURE.** Le check au chargement de l'app couvre le
  in-app (E1–E3 in-session). Relancer un élève **absent** via push notification + cron backend
  est reporté à une phase ultérieure.

---

## 2. Architecture — ajouter un déclencheur en 2 minutes

**Décision : pas de lib externe.** Un registre déclaratif maison (~50 lignes), cohérent avec
le reste du codebase (i18n maison, deps minimales). Une lib type `json-rules-engine` est
surdimensionnée pour des prédicats JS simples et alourdirait le bundle.

### Principe
Un déclencheur = **un objet** dans un tableau. Un message = **une clé i18n**. Le moteur est une
fonction pure qui filtre par `when`, retire les « one-shot » déjà vus, trie par `priority` et
renvoie le meilleur candidat. Les écrans ne contiennent aucune logique de décision.

```
lib/coach/
  rules.js      ← LE SEUL fichier à éditer pour ajouter/modifier un déclencheur
  engine.js     ← moteur pur (filter → dedup one-shot → sort priority → pick) — stable
  context.js    ← construit le snapshot ctx (progression + planning + streak + event)
lib/coachState.js  ← localStorage : streak + milestones déjà vus (anti-répétition)
                     + openedActivities (signal d'abandon E4 : ouvert au render, effacé à la complétion)
views/CoachBubble.jsx  ← rend {tone, icon, text, cta}, remonte le clic CTA via onAction
i18n.js (domaine coach.*)  ← les textes (FR + EN)
```

### `rules.js` — forme d'un déclencheur
```js
export const RULES = [
  {
    id: 'objective-validated',     // identifiant unique (sert au dedup one-shot)
    priority: 100,                 // cf. ordre de priorité de la grille
    oneShot: true,                 // ne se rejoue pas (mémorisé via coachState)
    when: (ctx) => ctx.event === 'objective-validated',
    build: (ctx) => ({
      tone: 'celebrate',
      icon: 'award',
      textKey: 'coach.celebrate.objective',
      vars: { title: ctx.objective?.title },
      cta: { labelKey: 'coach.cta.next', action: 'next-objective' },
      surface: 'toast',
    }),
  },
  {
    id: 'fiche-no-activity',
    priority: 40,
    when: (ctx) => ctx.surface === 'fiche'
                && (ctx.progress?.attempted ?? 0) === 0,
    build: (ctx) => ({
      tone: 'nudge', icon: 'sparkles',
      textKey: 'coach.fiche.tryActivity',
      cta: { labelKey: 'coach.cta.memorize', action: 'launch-bloom:memoriser' },
      surface: 'inline',
    }),
  },
  // … 1 objet par ligne de la grille ci-dessus.
];
```

### `engine.js` — moteur (stable, on n'y touche presque jamais)
```js
import { RULES } from './rules';
export function pickCoachMessage(ctx, { wasSeen } = {}) {
  const match = RULES
    .filter((r) => { try { return r.when(ctx); } catch { return false; } })
    .filter((r) => !(r.oneShot && wasSeen?.(`${r.id}:${ctx.key || ''}`)))
    .sort((a, b) => b.priority - a.priority)[0];
  if (!match) return null;
  return { ruleId: match.id, oneShot: !!match.oneShot, ...match.build(ctx) };
}
```

### Côté écran (ex. FicheView)
```js
const ctx = buildCoachContext({ surface: 'fiche', objective, progress, schedule, streak });
const msg = pickCoachMessage(ctx, { wasSeen: wasMilestoneSeen });
return msg && <CoachBubble msg={msg} onAction={handleCoachAction} />;
```
`CoachBubble` rend `t(msg.textKey, msg.vars)` + le CTA ; `handleCoachAction(msg.cta.action)`
dispatche (`next-objective`, `launch-bloom:memoriser`, `open-planning`, …) via un petit map.
Si le message est `oneShot`, on appelle `markMilestoneSeen(ruleId+key)` à l'affichage.

### Récapitulatif « comment étendre »
| Je veux… | Je touche | Effort |
|---|---|---|
| Un nouveau déclencheur | +1 objet dans `rules.js` (+ clés i18n) | ~5 lignes |
| Changer un message | la clé dans `i18n.js` (FR+EN) | 1 ligne |
| Une nouvelle action CTA | +1 entrée dans le map `handleCoachAction` | 1 ligne |
| Changer une priorité | le champ `priority` de la règle | 1 caractère |
| Un nouveau ton/visuel | +1 variante dans `CoachBubble` | localisé |

Le moteur (`engine.js`) et la persona (`CoachBubble`) restent stables : toute l'évolutivité
passe par `rules.js` + `i18n.js`.

### Source de vérité unique (validation des objectifs)
La logique de validation vit **uniquement dans le backend** (`server/utils/sara/objectivesProgression.js`,
`VALIDATE_THRESHOLD_COUNT=10` & `VALIDATE_THRESHOLD_SUCCESS=0.8`). Le front **ne recalcule rien** :
- `lib/coach/context.js` lit le champ `status` renvoyé par l'API (`deriveObjStatus` = passe-plat).
- `ChapterSheet` / `FicheView` consomment `status` (pastilles, footer, next-step).
- `SubjectView` (cartes + en-tête) utilise l'endpoint `GET /objectives/by-workspace`
  (`{ [threadId]: { total, validated, inProgress } }`), même seuil backend → cohérent partout.
Pour changer le seuil de validation : **un seul endroit**, la constante backend.

---

## 3. État d'implémentation

**Câblés** (dans `lib/coach/rules.js` + écrans) :
- A1 exo réussi, A2 exo raté, A3 série de 3 (toast dans ActivitySheet)
- A5 objectif validé, A6 chapitre complété (célébration flottante FicheView)
- B1 échec précoce → carte mentale, B2 struggling, C1/C2/C3 next-step fiche (bulle inline FicheView)
- C5 footer next-step réel (ChapterSheet)
- C4 chapitre presque fini → terminer (bandeau SubjectView)
- D1 séances aujourd'hui, D2 séances en retard, D3 séances ratées (bandeau SubjectView)
- D4 paliers streak 3/7/30 (toast)
- D5 série en danger — version au chargement (le soir, série ≥2 j, rien fait aujourd'hui)

**Bandeau coach « pull »** : en tête du **PlanningSheet** (et du SubjectView/home), un `CoachBubble`
réutilise les règles surface `home` (retard/ratée/aujourd'hui/série/presque-fini). Dans le
planning il est **sans CTA** (la grille en dessous porte déjà les actions « Commencer ») →
c'est le « bouton coach » : bilan + quoi faire, à la demande, sans nouvel écran.

**Pas encore câblés** (à ajouter dans `rules.js` + brancher la source) :
- B3 réussite en baisse (besoin d'historique du successRate)
- D5 version complète hors-session (push/cron) — seule la version au chargement est faite
- E1–E3 absences (check au load via lastActivity), E4 abandon (signal
  `coachState.openedActivities` déjà capté, reste la règle + l'affichage),
  push hors-session = phase ultérieure.
