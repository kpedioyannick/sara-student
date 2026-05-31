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
- [ ] **[tooling]** Lancer `sara-qa/src/prompt-server.js` en service permanent (visualiseur prompts LLM existant déjà)
  - port défaut : 8770 ; lecture seule sur `anythingllm.db`
  - reconstruit le prompt EXACT par activity (template META + fiche injectée + MEDIA + JSON/DSL) et affiche le `content` stocké à côté
  - cmd : `cd /var/www/sara-qa && pm2 start src/prompt-server.js --name sara-prompt-server -- --port=8770 --host=127.0.0.1 && pm2 save`
  - exposition : SSH tunnel `-L 8770:127.0.0.1:8770` OU vhost Apache dédié (auth basic recommandée)
- [ ] **[prompts]** Revoir le prompt de génération des **exemples corrigés** (moduleType `example`)
  - Fichier : `saralearn-anythingllm/server/utils/sara/activity/jsonPrompts.js` (entrée `example`, vers la ligne 502)
  - Aujourd'hui le LLM rédige 1-N exemples markdown pas-à-pas à partir de la fiche
  - À vérifier : couverture des cas concrets typiques de l'objectif, profondeur du « pourquoi » à chaque étape, niveau de difficulté adapté au niveau scolaire (CP→2nde), absence de méta-discours
  - Critère succès : ouvrir 3-5 objectifs variés et juger si les exemples sont utiles à l'élève
- [ ] **[prompts]** Revoir les prompts de génération des exercices **je-comprends** et **je-reussis**
  - Fichiers : `saralearn-anythingllm/server/utils/sara/exercises/templates.js` (`STEP_MODULE_PROMPTS` + `BLOOM_INTENT`)
  - `je-comprends` actuellement : flashcards + summary (multichoice commenté). À tester sur des objectifs réels, vérifier que summary distingue bien les phrases proches/leurres, que les flashcards couvrent toutes les définitions du cours
  - `je-reussis` actuellement : `open_exercise` autonome niveau évaluation. À vérifier que le LLM produit vraiment du niveau examen (pas trop facile, pas méta), avec corrections modèles complètes
  - Critère succès : ouvrir 3-5 objectifs variés (math, français, histoire, anglais) et juger qualité pédagogique des exos générés
- [ ] **[video]** Enregistrer le retour de l'API sara-video dans `activities.content`
  - Aujourd'hui : moduleType `video` génère via LLM (slides JSON) + appelle sara-video pour produire la mp4 ; on perd le `videoId` / URL / `slideDurations` / `subtitlesSrt` retournés
  - À faire : stocker dans `activity.content` le payload sara-video complet (`videoId`, `url`, `slideDurations`, `subtitlesSrt`, `status`) pour permettre re-lecture sans re-générer + sync overlays interactifs
  - Endpoints concernés : `POST /api/sara/videos` (création) et `GET /api/videos/:id` (status + slideDurations exposées via patch sara-video, cf. mémoire `project_sara_video_slidedurations`)
  - Fichier probable : `saralearn-anythingllm/server/endpoints/student.js` (generate course `video`) — capter la réponse et merger dans `activity.content` avant le `prisma.update`
- [ ] **[front/design]** Revoir le design des boutons « Explore le cours » dans `FicheView`
  - Aujourd'hui : 4 boutons larges (minWidth 200, padding 18×16, emoji 28, label 18) en scroll horizontal
  - À faire : plus petits (compact, ~140-160px de large, emoji 22, label 14) ET visuellement plus proches de la fiche (rapprocher le marginTop, peut-être les coller en surplomb de la fiche)
  - Composant : `ContentButton` (FicheView.jsx vers ligne 644)
- [ ] **[front/design]** Fiche de révision : **scroll interne** au lieu du scroll global de la page
  - Aujourd'hui : la fiche occupe toute la hauteur et toute la page scroll
  - À faire : conteneur fiche avec `max-height` + `overflow-y: auto` → l'élève scrolle dans la fiche sans perdre les boutons (header, navigation Préc/Suiv, contenus, étapes Bloom) qui restent visibles
  - Fichier : `FicheView.jsx` (bloc `<FicheContent>` autour de ligne 380)
- [ ] **[front/coach]** **Pagination exemple par exemple** + bouton **« J'ai pas compris »** sur le module `example`
  - Aujourd'hui : ContentSheet `ExampleBody` rend TOUT le markdown des exemples en un seul bloc scrollable
  - À faire :
    - Split le markdown sur `---` (séparateur entre exemples imposé par le prompt) → tableau d'exemples
    - 1 exemple affiché à la fois + Précédent/Suivant + indicateur `i/N`
    - Bouton « J'ai pas compris » sur chaque exemple → POST `/api/sara/example/explain` avec `{activityId, exampleIdx}` → LLM reformule l'étape qui coince ou propose une variante plus simple
    - Affichage de la réponse coach dans la même sheet, repliable
  - Fichier : `sara-student/src/views/ContentSheet.jsx` (`ExampleBody`)
  - Bénéfice : focus sur 1 exemple, possibilité de demander de l'aide ciblée
- [ ] **[t2q/coach]** Boutons **« J'ai besoin d'aide »** / **« J'ai pas compris »** dans chaque exercice
  - Pendant un exercice : 2 boutons (ou 1 menu) à côté de la question pour appeler le LLM en contexte
  - Comportement : POST `/api/sara/exercise/help` avec `{activityId, questionIdx, currentAnswer?, helpType: 'hint'|'explain'}`
  - Backend construit le prompt à partir de la fiche + énoncé + correction attendue + (si fourni) tentative élève
  - LLM répond en bulle markdown : indice court ("hint"), explication ré-écrite simplement ("explain"), ou exemple corrigé pas-à-pas
  - Front : affiche la réponse dans la `ActivitySheet` au-dessus du quiz (pas dans l'iframe — bulle React stylée coach)
  - Tracking : enregistrer le type d'aide demandé dans `user_exercises` pour analyser les difficultés
  - Bénéfice : élève non bloqué, garde l'autonomie + signal pour le coach Sara
- [ ] **[t2q/front]** Pagination exercice par exercice dans la `ActivitySheet`
  - Aujourd'hui : text2quiz affiche TOUTES les questions d'une activity en scroll vertical (5-8 flashcards d'affilée, etc.)
  - À faire : 1 question à la fois + bouton Précédent / Suivant en bas, indicateur `i/N`
  - Implémenté côté text2quiz (déjà 1 iframe par activity côté sara-student) : passer en mode "wizard step" interne au quiz
  - Fichiers concernés : `text2quiz/src/routes/Questions.svelte` (logique pagination) + `text2quiz/src/routes/Results.svelte` (déclenché en fin de séquence)
  - Bénéfice élève dys : focus sur 1 question, pas de surcharge visuelle
- [ ] **[audio]** Feature **podcast** sur les cartes mentales — version audio narrée
  - Idée : générer un podcast (mp3) à partir de la `description` de la mindmap (texte voix-off déjà produit par le LLM, cf. mindmap parseRawOutput)
  - Réutilise le pipeline Suno (`saralearn-video` voix-off) — voix off seule, pas de slides
  - Bouton dédié 🎧 « Écouter la carte mentale » dans le FicheView (à côté de 🧠 Carte mentale)
  - Stockage : nouveau moduleType `mindmap_podcast` OU champ `audioUrl` sur l'activity mindmap
  - Permet à l'élève dys d'écouter en boucle (voiture, transports) sans lire — gros gain accessibilité
- [ ] **[audio]** Feature **podcast** sur les fiches de révision — version audio narrée de la fiche
  - Idée : générer un podcast (mp3) qui lit toute la fiche section par section (titre, summary, body)
  - Le LLM produit d'abord un script voix-off à partir de `fiche.content` (JSON sections), puis Suno génère l'audio
  - Bouton dédié 🎧 « Écouter la fiche » dans le FicheView (en tête de page, à côté du titre objectif)
  - Stockage : nouveau moduleType `fiche_podcast` ou champ `audioUrl` sur l'activity fiche
  - Lecture en boucle pour révision auditive (dys, transports, sport) — complément naturel de la fiche écrite
  - Synergie : si la fiche évolue (regen), invalider le podcast existant et signaler à l'élève « nouveau podcast dispo »
- [ ] **[video]** Étendre `sara-video` pour gérer plusieurs types de contenu (mindmap, example, fiche…) avec timing par slide
  - Repo : `/var/www/saralearn-video/`
  - Aujourd'hui : sara-video ne sait fabriquer qu'une vidéo classique à partir de slides `{title, narration, exercises}`
  - À faire :
    - Ajouter un champ `type` au payload `POST /api/sara/videos` : `slides` (actuel) / `mindmap` / `example` / `fiche`. Pour chaque type, un renderer adapté côté `sara-video` (mindmap → rendu SVG markmap-view ; example → markdown ; fiche → sections JSON)
    - Pendant la génération **Suno** (voice-off) : exploiter le retour `get-timestamped-lyrics` pour produire un tableau précis `slideDurations[]` (déjà partiellement fait via `project_sara_video_slidedurations`, à étendre aux nouveaux types)
    - Exposer le `slideDurations` final dans `GET /api/videos/:id` afin que sara-student puisse positionner les overlays H5P/quiz au bon moment
  - Cible : 1 vidéo par moduleType (mindmap → vidéo expliquant la carte ; example → vidéo guidée des exemples), avec synchronisation parfaite voix-off / image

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
