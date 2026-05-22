# TODO — Sara

> Périmètres : `[front]` sara-student · `[t2q]` text2quiz · `[tracking]` résultats/objectifs · `[coach]` bulle/règles coach Sara · `[video]` sara-video/H5P · `[infra]` mail/PWA/sécurité

## Tâches principales

- [ ] **[video]** Valider la création de vidéo et de vidéos interactives
- [ ] **[infra/sécurité]** Valider la sécurité de l'app (API + front)
  - [ ] Migrer le JWT de `localStorage` → cookie httpOnly (`src/lib/api.js:5`)
  - [ ] CSRF sur les endpoints POST (`src/lib/schedule.js`)
- [x] **[front]** Valider la création d'un compte
- [ ] **[front]** Connexion persistante via cookie (« rester connecté »)
  - réalité code : checkbox « remember me » présente mais sans logique (`src/views/AuthShell.jsx:256`) → à brancher
- [ ] **[infra]** Mettre en place une PWA : installation de l'app + gestion des notifications
  - réalité code : pas de manifest ni vite-plugin-pwa ; service workers actuels = killswitch
- [ ] **[infra]** Envoi d'e-mails de rappel (relances, etc.) — *dépend du service e-mail ci-dessous*
- [ ] **[tracking]** Valider la progression d'un chapitre
- [ ] **[tracking]** Valider la remontée de la progression d'un exercice fait par un user (capture postMessage iframe)

## Ajouts validés

- [ ] **[infra]** Construire le service e-mail (Resend/SES) + templates de rappel — socle des rappels mail
- [ ] **[t2q]** Finir les tokens text2quiz non rendus
  - [ ] `[video:avatar:key]` (`text2quiz/src/routes/saraTokens.js:138`, actuellement `return ''`)
  - [ ] Affichage HINT / OK / KO (`text2quiz/src/routes/checkQuestions.js:47`)
- [ ] **[front]** Implémenter le module **Interactive Book** (`comingSoon: true`, `src/views/FicheView.jsx:44`) ou le retirer proprement

## Coach Sara

- [ ] **[coach]** Planning lié à une activité : un créneau cible un exo précis (pas seulement le chapitre)
  - réalité code : créneau lie `workspaceSlug`+`threadSlug` → ouvre le chapitre (`PlanningSheet.jsx:459`) ; pas de champ `activityId`. Coach next-step renvoie au chapitre, pas à l'exo à faire
- [ ] **[coach]** Cron d'analyse de besoin : tâche backend qui évalue l'état de l'élève (progression, retards, objectifs `struggling`) et crée un slot affecté à une activité (cours ou exercice)
  - réalité code : aucune création auto ; slots créés à la main via `createSlot` / `createChapterTaskChain` (`src/lib/tasks.js`). Cron = côté serveur AnythingLLM. Recoupe D5 / E1–E3 « hors-session » de `docs/coach-triggers.md`
  - à arbitrer : le cron **génère** l'activité si absente (via Sara H5P API / text2quiz) ou **rattache** une activité existante au slot
- [ ] **[coach]** E4 — abandon d'exo : ajouter la règle dans `rules.js` + l'affichage
  - signal `coachState.openedActivities` déjà capté ; reste règle + bulle au prochain chargement
- [ ] **[coach]** E1–E3 in-session : absences au load via `lastActivity` (retour ≥3 j / inactif X j / chapitre jamais fini)
- [ ] **[coach]** B3 — réussite en baisse : nécessite un historique du `successRate` (source à brancher)
- [ ] **[coach]** D5 version complète hors-session (push/cron) — *seule la version au chargement est faite*

## À arbitrer (lot robustesse — non tranché)

- [ ] **[tracking]** Versionner le patch H5P xAPI (non versionné → perdu au redéploiement, casse la capture de scores)
- [ ] **[video]** Timeout global de rendu + cleanup de la Map `JOBS` (`saralearn-video/server.js`)
- [ ] **[video]** Robustesse de l'alignement Suno/timestamps (échec silencieux → désync overlays H5P)
- [ ] **[infra/légal]** Docs légales + bandeau consentement RGPD (CGU avant inscription, footer légal)
- [ ] **[front]** Forgot password réel (stub sans appel API, `src/views/AuthShell.jsx:606`)
- [ ] **[tracking]** Créer le composant `ObjectiveProgress` (cité en doc, absent du code)
