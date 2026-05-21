# TODO — Sara

> Périmètres : `[front]` sara-student · `[t2q]` text2quiz · `[tracking]` résultats/objectifs · `[video]` sara-video/H5P · `[infra]` mail/PWA/sécurité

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

## À arbitrer (lot robustesse — non tranché)

- [ ] **[tracking]** Versionner le patch H5P xAPI (non versionné → perdu au redéploiement, casse la capture de scores)
- [ ] **[video]** Timeout global de rendu + cleanup de la Map `JOBS` (`saralearn-video/server.js`)
- [ ] **[video]** Robustesse de l'alignement Suno/timestamps (échec silencieux → désync overlays H5P)
- [ ] **[infra/légal]** Docs légales + bandeau consentement RGPD (CGU avant inscription, footer légal)
- [ ] **[front]** Forgot password réel (stub sans appel API, `src/views/AuthShell.jsx:606`)
- [ ] **[tracking]** Créer le composant `ObjectiveProgress` (cité en doc, absent du code)
