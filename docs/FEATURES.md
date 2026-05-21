# Sara — Feature reference complète

Document de référence regroupant **toutes les features** de la plateforme Sara, avec liens directs vers le code source, les docs, les services externes et les URLs live. Mis à jour 2026-05-18.

**Stack** : `sara-student` (frontend élève — Vite/React) + `saralearn-anythingllm` (backend Express + frontend admin) + écosystème services (`sara-video`, `sara-h5p`, `sara-geogebra`, `text2quiz`, `text2quiz-ocr`).

---

## 1. Auth & comptes

| Feature | Code / Doc |
|---|---|
| Connexion email/mdp | [`sara-student/src/views/AuthShell.jsx` → LoginView](../../sara-student/src/views/AuthShell.jsx) ・ backend [`server/endpoints/system.js` /request-token](../../saralearn-anythingllm/server/endpoints/system.js) |
| Connexion Google OAuth | [`sara-student` SocialButton](../../sara-student/src/views/AuthShell.jsx) ・ backend [`server/endpoints/authGoogle.js`](../../saralearn-anythingllm/server/endpoints/authGoogle.js) |
| Inscription 3 étapes (identité → programme/classe → langue) | [RegisterView](../../sara-student/src/views/AuthShell.jsx) ・ data [`lib/auth-data.js`](../src/lib/auth-data.js) |
| Mot de passe oublié | [ForgotView](../../sara-student/src/views/AuthShell.jsx) (envoi mail simulé pour l'instant) |
| Logout avec confirmation native | [TopNav.jsx ligne 81-95](../src/views/TopNav.jsx) (`window.confirm`) |
| Token JWT persistant | [`lib/api.js` localStorage AUTH_TOKEN](../src/lib/api.js) ・ TTL configurable via `JWT_EXPIRY` env |
| Modal "Session expirée" (401 handler) | [`AuthGate` + `SessionExpiredModal`](../src/views/App.jsx) ・ event `sara:session-expired` émis par [`api.js handleAuth401`](../src/lib/api.js) |
| Recovery codes (reset sans email) | [`server/models/user.js` recovery_codes](../../saralearn-anythingllm/server/models/recoveryCodes.js) ・ table `recovery_codes` |
| Suspension de compte | Flag `users.suspended` (refus silencieux côté backend) |
| Profil utilisateur (`userSettings` JSON) | Shape `{classe, lang, program}` — cf. [memory `project_user_settings_shape`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_user_settings_shape.md) |
| Photo de profil + bio + dailyMessageLimit | Champs DB users (UI admin uniquement) |

## 2. Navigation pédagogique

| Feature | Code / URL |
|---|---|
| CyclePicker (Primaire/Collège/Lycée + grades US) | [`views/CyclePicker.jsx`](../src/views/CyclePicker.jsx) |
| Classes désactivées si pas de contenu | API [`GET /api/v1/student/catalog`](../../saralearn-anythingllm/server/endpoints/student.js) → flag `hasContent` par classe |
| SubjectView (onglets matières) | [`views/SubjectView.jsx`](../src/views/SubjectView.jsx) |
| ChapterSheet drawer (objectifs + progression + Reprendre) | [`views/ChapterSheet.jsx`](../src/views/ChapterSheet.jsx) |
| Deep links shareable | BrowserRouter — patterns `/`, `/cycle/<classSlug>`, `/s/<ws>`, `/s/<ws>/<thread>`, `/s/<ws>/<thread>/<obj>` |
| Back/forward navigateur | React Router `useLocation` synchro `App.jsx` |
| TopNav (logo, sélecteur classe, planning, logout) | [`views/TopNav.jsx`](../src/views/TopNav.jsx) |
| Recherche globale | TopNav placeholder (UI seulement, non implémentée backend) |

## 3. Création de contenu par l'élève

| Feature | Code |
|---|---|
| Création chapitre (modal titre) | [`createChapterLLM`](../src/lib/api.js) → backend `POST /api/workspace/:slug/thread/new-llm` |
| Reformulation titre LLM | [`server/endpoints/workspaceThreads.js` new-llm endpoint](../../saralearn-anythingllm/server/endpoints/workspaceThreads.js) |
| Génération auto objectifs background | LLM appelé asynchrone, `status` polled |
| Polling status pending/seeded/ready 5s | Frontend `ChapterSheet` boucle |
| Slugification auto kebab-case sans accents | Backend helpers |
| Insertion idempotente | Skip si workspace_thread + slug existe |

## 4. Fiche de cours (par objectif)

| Feature | Code |
|---|---|
| Génération à la demande LLM | [`POST /api/v1/student/exercises/:id/generate`](../../saralearn-anythingllm/server/endpoints/student.js) ・ template [`FICHE_TEMPLATE`](../../saralearn-anythingllm/server/utils/sara/exercises/templates.js) |
| Adaptation profil dys (phrases courtes, vocabulaire concret) | Prompt explicite "élève dyslexique" + consignes typographie |
| Rendu markdown (titres/listes/tableaux/code/LaTeX) | [`views/FicheView.jsx`](../src/views/FicheView.jsx) via `marked` |
| Prev/Next objectif | FicheView, désactivés aux bornes |
| Dots progression visuelle | FicheView component |
| Boutons extras conditionnels | Affichés si `extras: {mindmap, video, interactive_video}` dans course response |
| 4 boutons Bloom (Mémoriser/Comprendre/Appliquer/Analyser) | [FicheView BloomButton](../src/views/FicheView.jsx) |

## 5. Activités d'apprentissage (4 niveaux Bloom)

| Bloom | Modules ciblés | Définition |
|---|---|---|
| **Mémoriser** | `flashcards` uniquement | mémorisation directe contenu fiche |
| **Comprendre** | `summary` (H5P.Summary) **prioritaire**, + multichoice/dragtext/pairmatching/etc. | Reconstitution résumé + identification/sélection |
| **Appliquer** | `fillblanks`/`writeanswercards`/`textinputquiz`/`problem`/`grillecorrespondance`… | Saisie clavier/voix/OCR |
| **Analyser** | `problem`, `fillblanks` | Problèmes contextuels longs |

- Whitelist : [`registry.js` ALLOWED_MODULE_TYPES](../../saralearn-anythingllm/server/utils/sara/exercises/registry.js)
- Intent par bloom : [`templates.js` BLOOM_INTENT](../../saralearn-anythingllm/server/utils/sara/exercises/templates.js)
- Génération paresseuse lazy : `GET /exercises` déclenche `ensureExercisesForBloom`
- Warmup background : ouverture fiche pré-génère les 4 blooms en parallèle ([`server/endpoints/student.js`](../../saralearn-anythingllm/server/endpoints/student.js))
- Verrous in-process anti-double-clic : lock map dans `seed.js`
- Injection fiche dans prompt Mémoriser/Comprendre : [endpoint `/generate` lignes ~414-428](../../saralearn-anythingllm/server/endpoints/student.js)

## 6. Bibliothèque d'activités interactives (~20 types)

| Famille | Modules |
|---|---|
| Mémo / restitution | flashcards, dialogcards, timeline |
| QCM | multichoice, singleChoiceSet, markthewords |
| Vrai/Faux | truefalse |
| Compréhension globale | **summary (H5P.Summary, 8-15 groupes alternatifs)** |
| Saisie texte | guesstheanswer, textinputquiz, writeanswercards |
| Drag / Trous | dragtext, fillblanks, filltable, ordering, sortparagraphs |
| Associations | pairmatching, grouping, grillecorrespondance |
| Vocal | speakthewordsset |
| Problèmes contextuels | problem |
| Manuscrit (OCR) | service [`text2quiz-ocr` FastAPI PaddleOCR :8890](/var/www/text2quiz-ocr/) |
| GeoGebra | 67 templates statiques — service [`sara-geogebra`](https://geogebra.sara.education) |

Registry : [`registry.js` MODULE_TYPES](../../saralearn-anythingllm/server/utils/sara/exercises/registry.js)
Modalités media : [`modalities.js`](../../saralearn-anythingllm/server/utils/sara/exercises/modalities.js)

## 7. Multi-providers de rendu (router activity)

**Architecture cœur** : [`server/utils/sara/activity/`](../../saralearn-anythingllm/server/utils/sara/activity/)

- `router.js` — `renderActivity(activity, requested, ctx)` choisit adapter + fallback
- `providers.js` — registry `{moduleType: [provider1, provider2…]}`
- `dslToJson.js` — convertit legacy DSL → JSON pivot v1
- `jsonPrompts.js` — prompt par moduleType, LLM emit JSON directement

**Adapters** : [`adapters/`](../../saralearn-anythingllm/server/utils/sara/activity/adapters/)
- `text2quiz.js` → URL hash `/text2quiz/#…`
- `h5p.js` → params H5P MultiChoice/TrueFalse/Blanks/Flashcard via `generateH5P()`
- `learningapps.js` → URL curatée (bibliothèque vide pour l'instant)
- `markmap.js` → `{markdown, description}`
- `video.js` → état 3 (NOT_STARTED → POST sara-video → PENDING → DONE)
- `h5p-interactive-video.js` → InteractiveVideo overlays QCM aux timestamps
- `geogebra.js` → `https://geogebra.sara.education/embed.html?template=<slug>&activityId=<id>`

Fallback cascade + toggle élève si plusieurs providers disponibles.

## 8. Contenus "cours" (au-delà de la fiche)

| Contenu | Service | Code |
|---|---|---|
| **Mindmap (Markmap SVG)** + TTS lecture description | rendu front markmap-view | [`views/ContentSheet.jsx` MarkmapView](../src/views/ContentSheet.jsx) |
| **Vidéo pédagogique** voix-off Suno + Remotion + 3-5 slides | service [`sara-video`](http://127.0.0.1:3457) :3457 | adapter `video.js` ・ [memory `project_sara_video_suno_default`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_video_suno_default.md) |
| **Vidéo interactive H5P** overlays QCM aux timestamps | [memory `project_sara_video_slidedurations`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_video_slidedurations.md) | adapter `h5p-interactive-video.js` |
| Polling 5s status pending | Frontend ContentSheet boucle |
| Auto-retry après 409 (POST /generate puis re-GET /render) | Frontend logic |

## 9. Modalités média (par activité)

`text` · `text_image` (mulberry+emoji) · `text_audio` (TTS Piper préfixe 🔊) · `text_image_audio` · `audio` · `image_audio`

Matrice autorisation moduleType × media : [`modalities.js`](../../saralearn-anythingllm/server/utils/sara/exercises/modalities.js)
TTS Piper service : `/var/python/piper/venv/bin/python3 server.py` :8888

## 10. Suivi de progression

| Feature | Code |
|---|---|
| Validation par embedding sémantique exo→objectif | [memory `project_progression_tracking`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_progression_tracking.md) |
| Endpoints : `/api/v1/user/exercises/objectives*` + `/progress` | [`server/endpoints/userExercises.js`](../../saralearn-anythingllm/server/endpoints/userExercises.js) |
| Compteur objectifs validés / total par chapitre | `ChapterSheet` consomme `/by-workspace` |
| Bouton "Reprendre" l'objectif courant | `ChapterSheet` first non-validated |
| Badges current/validated dots | Front UI |
| Composant `<ObjectiveProgress>` réutilisable | [src/components/ObjectiveProgress](../src/views/...) |

## 11. Planning

| Feature | Code |
|---|---|
| Vue semaine Lun→Dim | [`views/PlanningSheet.jsx`](../src/views/PlanningSheet.jsx) |
| Créneaux : type school/revision, horaire HH:MM, titre, prof, salle | Validation [`server/utils/users/schedule.js`](../../saralearn-anythingllm/server/utils/users/schedule.js) |
| CRUD slots | `lib/schedule.js` ・ endpoints `/api/user/schedule*` |
| Récurrence weekly/daily/once | Validation backend |
| Liaison créneau → workspace/thread → navigation | `slotTargetUrl()` ScheduleSection |
| Couleur visuelle par type | Front |

## 12. Catalogue pédagogique

- **Programme français** : CP → Terminale (toutes matières) — slugs `cp-*`, `ce1-*`, `cm2-*`, `6eme-*`, `2nde-*`, etc.
- **Programme anglophone US** : Grade 6 → 10 (Math, Science, English, US History, Biology, Chemistry, Physics) — slugs `grade-N-*`
- **~2100 chapitres** en base (table `workspace_threads`)
- **1561 objectifs grade-* traduits en EN** via batch DeepSeek (cf. [`server/scripts/translate_grade_objectives_to_en.js`](../../saralearn-anythingllm/server/scripts/translate_grade_objectives_to_en.js))
- Extension : ajout d'une matière = 1 workspace (insert SQL ou via admin AnythingLLM)

Détection langue auto par slug : [`niveauFromSlug`](../../saralearn-anythingllm/server/utils/sara/exercises/seed.js) + directive EN dans prompt [`buildLangDirective`](../../saralearn-anythingllm/server/utils/sara/activity/jsonPrompts.js)

## 13. Personnalisation profil dys

- Vocabulaire concret, phrases courtes — consigne LLM dans tous les prompts
- Pictogrammes systématiques en primaire — [`mulberrySlugs.js`](../../saralearn-anythingllm/server/utils/sara/exercises/mulberrySlugs.js)
- TTS sur énoncés sensibles — modalités `text_audio` + Piper
- Pas de markdown lourd dans vidéos
- Design system accessible — [`sara-design.css`](../src/styles/sara-design.css)

## 14. Backend / infra

| Aspect | Détail |
|---|---|
| **Multi-LLM** | OpenAI, Anthropic, DeepSeek, Mistral, Ollama, LMStudio, KoboldCPP, LocalAI, Together, HuggingFace, Perplexity, OpenRouter, Groq, NVIDIA NIM, AWS Bedrock, Cohere, LiteLLM, xAI, Apipie, Novita, PPIO, Moonshot, GeminiPro, Fireworks. Cf. [`server/utils/AiProviders/`](../../saralearn-anythingllm/server/utils/AiProviders/) |
| **Multi-vector-DB** | LanceDB (défaut), Pinecone, Chroma, Milvus, Weaviate, Qdrant, Astra DB, PGVector |
| **Multi-embedding** | OpenAI, AnythingLLM native, LocalAI, Ollama, LMStudio, Cohere, VoyageAI, LiteLLM |
| Détection langue auto par workspace slug | grade-* → EN, autres → FR |
| Cache génération (`activities.content`) | Stocké en DB après 1er appel LLM |
| Force regenerate (`?force=true`) | Reroll explicite |
| Auth Bearer JWT | `validatedRequest` middleware sur endpoints sensibles |
| EventLogs audit trail | Login, signup, generation, OAuth — table `event_logs` |

## 15. Service Workers / PWA

- Kill-switch SW legacy AnythingLLM (`sw.js`, `service-worker.js`, `workbox-sw.js`, `firebase-messaging-sw.js`, `service-workers/push-notifications.js`) — [`/var/www/sara-student/public/`](../public/)
- Cache assets versionnés `Cache-Control: public, max-age=31536000, immutable`
- `index.html` no-cache (mises à jour instantanées)
- Cache-bust auto : `version.txt` lu au boot → compare localStorage → reload si nouveau
- Auto-reload sur chunk-load-error (resiliency post-deploy)
- Lazy/dynamic imports code-splitting par route Vite

---

## 16. Écosystème services voisins (déployés sur le même VPS)

| Service | URL / Port | Rôle | Repo |
|---|---|---|---|
| `sara-server` (AnythingLLM backend) | :3010 | API REST + chat IA legacy | [`/var/www/saralearn-anythingllm/server/`](../../saralearn-anythingllm/server/) |
| `sara-student` (nouveau front élève) | sara.education / | SPA Vite/React | [`/var/www/sara-student/`](..) |
| AnythingLLM frontend (chat legacy) | chat.sara.education / | Front chat IA + admin | [`/var/www/saralearn-anythingllm/frontend/`](../../saralearn-anythingllm/frontend/) |
| `sara-video` | :3457 / sara.education/sara-video/ | Remotion + Suno génération vidéos | [`/var/www/saralearn-video/`](../../saralearn-video/) (port 3457) |
| `sara-geogebra` | geogebra.sara.education | 67 templates GeoGebra paramétriques | [`/var/www/sara-geogebra/`](../../sara-geogebra/) |
| `sara-h5p` | h5p.sara.education | Génération + déploiement H5P | [`/var/www/h5p/`](/var/www/h5p/) |
| `text2quiz` (fork) | /text2quiz/* | Player exos custom Svelte + media extension + Manuscrit | [`/var/www/text2quiz/`](/var/www/text2quiz/) |
| `text2quiz-ocr` | :8890 | FastAPI PaddleOCR validation écriture manuscrite | [`/var/www/text2quiz-ocr/`](/var/www/text2quiz-ocr/) |
| `sara-qa` (toolkit QA interne) | (CLI seul) | Playwright + DeepSeek LLM-as-judge sur activités | [`/var/www/sara-qa/`](/var/www/sara-qa/) |
| `sara-collector` | (worker) | Parsing documents → vectors | (AnythingLLM submodule) |
| `sara-embeddings` | (worker) | Embeddings local | (AnythingLLM submodule) |

---

## 17. Admin / Backoffice (hérité AnythingLLM, accessible chat.sara.education)

| Feature | Page admin |
|---|---|
| Création/édition workspaces (chatProvider, chatModel, system prompt, temperature, similarity, document context) | `/workspace/:slug/settings` |
| RAG / Documents : upload + parsing collector + vectorisation + recherche sémantique | `/workspace/:slug/documents` ・ `embed_configs` |
| Multi-user mode toggle + invitations + rôles admin/manager/default | `/settings/security` ・ table `invite` |
| Onboarding wizard | `/onboarding/llm-preference`, `/embedding-preference`, `/vector-database` |
| Browser extension API keys | `browser_extension_api_keys` |
| Slash commands custom | `slash_command_presets` |
| System prompt variables (templates dynamiques) | `system_prompt_variables` |
| Agent skills + Agent flows + MCP servers | `/settings/agents/*` |
| Embed widgets (chatbot embeddable externe) | `embed_configs` ・ `embed_chats` |
| EventLogs audit trail | `/settings/event-logs` |
| Prompt history | `prompt_history` |
| API keys publiques développeurs | `developer_api` |
| Community Hub (partage templates) | `/community-hub` |

---

## 18. Documents légaux

Structure complète avec nav + style commun, servie sur `chat.sara.education/legal/*` (dernière mise à jour : 29 avril 2026). Source : [`frontend/public/legal/`](../../saralearn-anythingllm/frontend/public/legal/)

| Document | URL live | Source |
|---|---|---|
| **Synthèse / hub** | https://chat.sara.education/legal/index.html | [`index.html`](../../saralearn-anythingllm/frontend/public/legal/index.html) |
| **Mentions légales** (éditeur, hébergeur, contact) | https://chat.sara.education/legal/mentions-legales.html | [`mentions-legales.html`](../../saralearn-anythingllm/frontend/public/legal/mentions-legales.html) |
| **CGU** (règles d'usage) | https://chat.sara.education/legal/cgu.html | [`cgu.html`](../../saralearn-anythingllm/frontend/public/legal/cgu.html) |
| **Politique de confidentialité** (RGPD) | https://chat.sara.education/legal/privacy.html | [`privacy.html`](../../saralearn-anythingllm/frontend/public/legal/privacy.html) |
| **Politique de cookies** (cookies et traceurs) | https://chat.sara.education/legal/cookies.html | [`cookies.html`](../../saralearn-anythingllm/frontend/public/legal/cookies.html) |
| **Charte protection des mineurs** (RGPD-K, COPPA, consentement parental) | https://chat.sara.education/legal/children.html | [`children.html`](../../saralearn-anythingllm/frontend/public/legal/children.html) |
| Style commun nav + layout | — | [`_layout.css`](../../saralearn-anythingllm/frontend/public/legal/_layout.css) |
| Terms self-hosted (interne dev) | — | [`TERMS_SELF_HOSTED.md`](../../saralearn-anythingllm/TERMS_SELF_HOSTED.md) |

**Contact légal** : contact@sara.education
**Identité juridique éditeur** : Yannick KPEDIO, micro-entrepreneur, SIRET 80291283200028, APE 62.01Z, franchise TVA (cf. [memory `project_yannick_legal_identity`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_yannick_legal_identity.md))

### 🚨 TODO docs légaux

- [ ] **Servir les docs depuis sara.education** : actuellement 404 sur ce domaine, seulement servis sur chat. 2 options :
  - A. Copier `/var/www/saralearn-anythingllm/frontend/public/legal/` vers `/var/www/sara-student/public/legal/` (à chaque update du legal côté chat, recopier — ou symlink)
  - B. Apache `Alias /legal/ /var/www/saralearn-anythingllm/frontend/public/legal/` dans le vhost sara.education-le-ssl.conf (single source of truth)
- [ ] **Ajouter footer dans `sara-student`** avec liens vers les 6 docs légaux + version (current : aucun footer)
- [ ] **Cookie consent banner** : doc `cookies.html` existe, mais aucune bannière de consentement visible côté front
- [ ] **Page CGU lue avant inscription** : étape ajoutée au flow Register (3 steps actuellement, manque accept CGU + accept charte mineurs si < 16 ans)
- [ ] **Lien legal depuis AuthShell sara-student** : actuellement Step 1 affiche "Conditions générales / Politique de confidentialité" en lien mort (`href="#"`) — pointer vers `/legal/cgu.html` et `/legal/privacy.html`

---

## 19. Docs internes / mémoires Claude Code

Mémoires persistantes (à `/home/ubuntu/.claude/projects/-var-www-sara-student/memory/`) :

- [`project_sara_ai_deployment`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_ai_deployment.md) — topologie ports/PM2/vhosts
- [`project_sara_student_new_front`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_student_new_front.md) — front Vite/React R_viz design
- [`project_apache_student_fallback`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_apache_student_fallback.md) — Location fallback BrowserRouter
- [`project_activity_router`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_activity_router.md) — architecture JSON pivot
- [`project_text2quiz_fork`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_text2quiz_fork.md) — fork Svelte player
- [`project_text2quiz_extension`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_text2quiz_extension.md) — tokens médias `[img/tts/audio/video]` + HINT/OK/KO
- [`project_text2quiz_ocr`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_text2quiz_ocr.md) — FastAPI PaddleOCR :8890
- [`project_sara_video_suno_default`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_video_suno_default.md) — voix-off Suno par défaut
- [`project_sara_video_slidedurations`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_video_slidedurations.md) — patch durations par slide
- [`project_progression_tracking`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_progression_tracking.md) — auto-link exo→objectif via embedding
- [`project_user_settings_shape`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_user_settings_shape.md) — `{classe, lang, program}`
- [`project_sara_h5p_generation_api`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_sara_h5p_generation_api.md) — POST `/api/generate-content.php`
- [`project_yannick_legal_identity`](file:///home/ubuntu/.claude/projects/-var-www-sara-student/memory/project_yannick_legal_identity.md) — identité juridique éditeur

Docs projet :

- [`saralearn-anythingllm/docs/dys_canevas_mazade.md`](../../saralearn-anythingllm/docs/dys_canevas_mazade.md) — canevas pédagogique dys
- `sara-qa/CHECKLIST.md` — [checklist tests manuels 10 catégories](/var/www/sara-qa/CHECKLIST.md)
- `sara-qa/README.md` — [usage suite QA](/var/www/sara-qa/README.md)
- `sara-qa/qa.config.js` — [rubrics par moduleType](/var/www/sara-qa/qa.config.js)

---

## 20. Tests / QA

| Suite | Type | Couverture |
|---|---|---|
| `sara-qa run` (LLM judge) | Auto | Évalue qualité contenu activities cached (factuality/format/pedagogy/language/difficulty) |
| `sara-qa seed-en` | Auto | Peuple grade-* via `/exercises` + `/generate` |
| `sara-qa smoke` (Playwright) | Auto | **23 scénarios** : home, register FR/US, Google redirect, login OK/KO/persist, CyclePicker, deep links, ActivitySheet, Logout, token expiré modal, catalogue, planning sheet/CRUD, ChapterSheet, ContentSheet mindmap/video/interactive, progression API, fiche markdown, locks anti-double-clic, invariants memoriser/comprendre |
| `CHECKLIST.md` | Manuel | 10 catégories (~80 items) restants à valider à la main |

Bugs réels révélés par sara-qa cette session :
1. `BrowserRouter basename="/student"` → app blanche sur sara.education (**FIXÉ**)
2. `niveauFromSlug` ignore grade-* → lazy-seed jamais déclenché US (**FIXÉ**)
3. `auth-data.js` jamais bundled → Register Step 2 crash silencieux (**FIXÉ**)
4. Pas de handler 401 → écrans fantômes (**FIXÉ** — modal "Session expirée")
5. `comprendre` n'utilise jamais `summary` malgré whitelist (**FIXÉ via update BLOOM_INTENT** — confirmé 15% des nouveaux seeds = summary)
