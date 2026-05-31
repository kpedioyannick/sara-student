// Registre déclaratif des déclencheurs du coach.
// 1 objet = 1 déclencheur. Pour en ajouter un : copier la forme ci-dessous
// (+ ajouter les clés i18n coach.* en FR/EN). Aucun autre fichier à toucher.
//
//   { id, priority, oneShot?, when(ctx)→bool, build(ctx)→message }
//   message = { tone, icon, textKey, vars?, cta?:{labelKey, action}, surface }
//   surface = 'inline' (carte dans le flux) | 'floating' (toast persona)
//
// Priorité (cf. docs/coach-triggers.md) :
//   célébration > difficulté > planning-retard > next-step > régularité > absence
// Tons : celebrate | encourage | reassure | nudge | remind | info

export const RULES = [
  // ── A1/A2/A3 + D4. Feedback immédiat (surface 'activity', toast floating) ──
  // Gating one-shot des paliers de streak géré côté ActivitySheet (clé par valeur),
  // donc D4 n'est pas oneShot ici.
  {
    id: 'day-streak-milestone', priority: 100,
    when: (c) => c.surface === 'activity' && !!c.streakMilestone,
    build: (c) => ({
      tone: 'celebrate', icon: 'trophy',
      textKey: 'coach.streak.milestone', vars: { days: c.streakMilestone }, surface: 'floating',
    }),
  },
  {
    id: 'exercise-streak', priority: 80,
    when: (c) => c.surface === 'activity' && c.event === 'exercise-correct' && c.correctRun === 3,
    build: () => ({
      tone: 'celebrate', icon: 'sparkles',
      textKey: 'coach.exo.streak', vars: { n: 3 }, surface: 'floating',
    }),
  },
  {
    id: 'exercise-correct', priority: 60,
    when: (c) => c.surface === 'activity' && c.event === 'exercise-correct',
    build: (c) => ({
      tone: 'celebrate', icon: 'check-circle',
      textKey: 'coach.exo.correct',
      vars: { correct: c.result?.correct ?? 0, total: c.result?.total ?? 0 },
      surface: 'floating',
    }),
  },
  {
    id: 'exercise-incorrect', priority: 60,
    when: (c) => c.surface === 'activity' && c.event === 'exercise-incorrect',
    build: () => ({
      tone: 'reassure', icon: 'heart',
      textKey: 'coach.exo.incorrect', surface: 'floating',
    }),
  },

  // ── A. Célébration (floating, après une activité) ──────────────────────────
  {
    id: 'celebrate-chapter', priority: 120, oneShot: true,
    when: (c) => c.event === 'chapter-complete',
    build: () => ({
      tone: 'celebrate', icon: 'trophy',
      textKey: 'coach.celebrate.chapter', surface: 'floating',
    }),
  },
  {
    id: 'celebrate-objective', priority: 110, oneShot: true,
    when: (c) => c.event === 'objective-validated',
    build: () => ({
      tone: 'celebrate', icon: 'award',
      textKey: 'coach.celebrate.objective', surface: 'floating',
      cta: { labelKey: 'coach.cta.next', action: 'next-objective' },
    }),
  },

  // ── B/C. Fiche (inline, next-step selon le statut de l'objectif) ───────────
  {
    id: 'fiche-validated', priority: 60,
    when: (c) => c.surface === 'fiche' && c.status === 'validated',
    build: () => ({
      tone: 'encourage', icon: 'check-circle',
      textKey: 'coach.fiche.validated', surface: 'inline',
      cta: { labelKey: 'coach.cta.next', action: 'next-objective' },
    }),
  },
  {
    id: 'fiche-struggling', priority: 55,
    when: (c) => c.surface === 'fiche' && c.status === 'struggling',
    build: () => ({
      tone: 'reassure', icon: 'heart',
      textKey: 'coach.fiche.struggling', surface: 'inline',
      cta: { labelKey: 'coach.cta.memorize', action: 'launch-bloom:je-comprends' },
    }),
  },
  {
    // B1 — coince tôt (quelques exos, réussite faible) → ouvrir la carte mentale.
    id: 'fiche-early-struggle', priority: 50,
    when: (c) => c.surface === 'fiche' && c.status === 'in_progress'
              && (c.progress?.attempted || 0) >= 2 && (c.progress?.successRate ?? 100) < 50,
    build: () => ({
      tone: 'reassure', icon: 'heart',
      textKey: 'coach.fiche.earlyStruggle', surface: 'inline',
      cta: { labelKey: 'coach.cta.mindmap', action: 'launch-content:mindmap' },
    }),
  },
  {
    id: 'fiche-todo', priority: 45,
    when: (c) => c.surface === 'fiche' && c.status === 'todo',
    build: () => ({
      tone: 'nudge', icon: 'sparkles',
      textKey: 'coach.fiche.todo', surface: 'inline',
      cta: { labelKey: 'coach.cta.memorize', action: 'launch-bloom:je-comprends' },
    }),
  },
  {
    id: 'fiche-inprogress', priority: 40,
    when: (c) => c.surface === 'fiche' && c.status === 'in_progress',
    build: () => ({
      tone: 'encourage', icon: 'sparkles',
      textKey: 'coach.fiche.inProgress', surface: 'inline',
      cta: { labelKey: 'coach.cta.continue', action: 'launch-bloom:je-comprends' },
    }),
  },

  // ── D. Home (bandeau "aujourd'hui") ────────────────────────────────────────
  {
    // D2 — séance(s) en retard (encore rattrapables) : prioritaire sur le reste.
    id: 'home-late', priority: 72,
    when: (c) => c.surface === 'home' && (c.today?.lateCount || 0) > 0,
    build: (c) => ({
      tone: 'nudge', icon: 'clock',
      textKey: 'coach.home.late', vars: { n: c.today.lateCount }, surface: 'inline',
      cta: { labelKey: 'coach.cta.openPlanning', action: 'open-planning' },
    }),
  },
  {
    // D3 — séance(s) manquée(s) (au-delà du délai) → proposer de replanifier.
    id: 'home-fail', priority: 70,
    when: (c) => c.surface === 'home' && (c.today?.failCount || 0) > 0,
    build: (c) => ({
      tone: 'reassure', icon: 'clock-x',
      textKey: 'coach.home.fail', vars: { n: c.today.failCount }, surface: 'inline',
      cta: { labelKey: 'coach.cta.openPlanning', action: 'open-planning' },
    }),
  },
  {
    id: 'home-today', priority: 50,
    when: (c) => c.surface === 'home' && (c.today?.dueCount || 0) > 0,
    build: (c) => ({
      tone: 'remind', icon: 'calendar',
      textKey: 'coach.home.today', vars: { n: c.today.dueCount }, surface: 'inline',
      cta: { labelKey: 'coach.cta.openPlanning', action: 'open-planning' },
    }),
  },
  {
    // D5 — série en cours mais rien fait aujourd'hui (le soir) → ne pas la casser.
    id: 'home-streak-risk', priority: 40,
    when: (c) => c.surface === 'home' && !!c.today?.streakAtRisk,
    build: (c) => ({
      tone: 'nudge', icon: 'sparkles',
      textKey: 'coach.home.streakRisk', vars: { days: c.today.streak || c.streak },
      surface: 'inline',
    }),
  },
  {
    // C4 — un chapitre bien avancé (≥50 %, pas fini) → encourager à le terminer.
    id: 'home-almost-done', priority: 30,
    when: (c) => c.surface === 'home' && c.today?.almostDone && c.today.almostDone.remaining > 0,
    build: (c) => ({
      tone: 'encourage', icon: 'sparkles',
      textKey: 'coach.home.almostDone',
      vars: { n: c.today.almostDone.remaining, chapter: c.today.almostDone.name },
      surface: 'inline',
      cta: { labelKey: 'coach.cta.continue', action: 'open-chapter' },
    }),
  },
  {
    // E4 — exo(s) ouvert(s) jamais terminé(s) (signal coachState.openedActivities).
    id: 'home-abandoned', priority: 25,
    when: (c) => c.surface === 'home' && (c.today?.abandonedCount || 0) > 0,
    build: (c) => ({
      tone: 'nudge', icon: 'sparkles',
      textKey: 'coach.home.abandoned', vars: { n: c.today.abandonedCount }, surface: 'inline',
    }),
  },
  {
    id: 'home-none', priority: 20,
    when: (c) => c.surface === 'home' && (c.today?.dueCount || 0) === 0,
    build: () => ({
      tone: 'nudge', icon: 'sparkles',
      textKey: 'coach.home.todayNone', surface: 'inline',
    }),
  },
];
