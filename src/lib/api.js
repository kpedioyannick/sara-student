// Wrappers fetch pour les endpoints publics /api/v1/student/*
// et les endpoints authentifiés /api/* (auth + planning).

const API_BASE = '/api/v1/student';
const AUTH_TOKEN_KEY = 'anythingllm_authToken';
const AUTH_USER_KEY = 'anythingllm_authUser';

export function getToken() {
  try { return localStorage.getItem(AUTH_TOKEN_KEY); } catch { return null; }
}

function setToken(token) {
  try { localStorage.setItem(AUTH_TOKEN_KEY, token); } catch {}
}

// Récupère les infos user persistées au login (username, role, userSettings).
// Renvoie null si pas loggé OU si user pré-V2 (token présent mais user pas stocké).
export function getCurrentUser() {
  try {
    const raw = localStorage.getItem(AUTH_USER_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}

function setCurrentUser(user) {
  try {
    if (user) localStorage.setItem(AUTH_USER_KEY, JSON.stringify(user));
    else localStorage.removeItem(AUTH_USER_KEY);
  } catch {}
}

export function logout() {
  try {
    localStorage.removeItem(AUTH_TOKEN_KEY);
    localStorage.removeItem(AUTH_USER_KEY);
  } catch {}
}

// Lit ?google_token=… (ou ?google_error=…) dans l'URL au boot, stocke le
// token si présent, nettoie l'URL. Renvoie { token, error } ; null si rien.
export function consumeOAuthRedirect() {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(window.location.search);
  const token = params.get('google_token');
  const error = params.get('google_error');
  if (!token && !error) return null;
  if (token) setToken(token);
  // Nettoie l'URL pour ne pas reconsommer + ne pas exposer le JWT dans l'historique.
  params.delete('google_token');
  params.delete('google_error');
  const qs = params.toString();
  const clean = window.location.pathname + (qs ? `?${qs}` : '') + window.location.hash;
  window.history.replaceState({}, '', clean);
  return { token, error };
}

function authHeaders() {
  const t = getToken();
  return t ? { Authorization: `Bearer ${t}` } : {};
}

// Si on a un token en localStorage mais que le backend répond 401, le token
// est expiré/invalide. On émet un event que AuthGate écoute pour afficher
// la modal "Session expirée" sans casser la nav en cours.
export function handleAuth401(response) {
  if (response.status === 401 && getToken()) {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('sara:session-expired'));
    }
  }
}

async function getJson(path) {
  const r = await fetch(`${API_BASE}${path}`, { headers: authHeaders() });
  if (!r.ok) {
    handleAuth401(r);
    const txt = await r.text().catch(() => '');
    throw new Error(`GET ${path} → ${r.status}: ${txt.slice(0, 120)}`);
  }
  return r.json();
}

async function postJson(path, body) {
  const r = await fetch(`${API_BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(body || {}),
  });
  if (!r.ok) {
    handleAuth401(r);
    const txt = await r.text().catch(() => '');
    throw new Error(`POST ${path} → ${r.status}: ${txt.slice(0, 120)}`);
  }
  return r.json();
}

// ----- Mutations authentifiées (hors /api/v1/student) -----

export async function createChapterLLM(workspaceSlug, title) {
  const r = await fetch(`/api/workspace/${encodeURIComponent(workspaceSlug)}/thread/new-llm`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ title }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    handleAuth401(r);
    throw new Error(data?.error || `HTTP ${r.status}`);
  }
  return data; // { thread, originalTitle, cleanedTitle }
}

// Recherche chapitres + objectifs (endpoint AnythingLLM customisé Sara).
// Sert à éviter les doublons : avant de créer un chapitre, on montre à l'élève
// les chapitres/objectifs proches déjà existants.
// → { workspaces:[{slug,name}],
//     threads:[{slug,name,workspace:{slug,name},matchedObjectives?:[string]}] }
export async function searchChapters(searchTerm) {
  const r = await fetch('/api/workspace/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify({ searchTerm }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    handleAuth401(r);
    throw new Error(data?.error || `HTTP ${r.status}`);
  }
  return data;
}

// ----- Auth -----

// Le backend AnythingLLM impose un username minuscule (regex /^[a-z][a-z0-9._@-]*$/).
// On normalise (trim + minuscules) au MÊME endroit pour register ET login, sinon
// « Plateforme@X.fr » serait rejeté à l'inscription, ou ne matcherait pas au login
// (lookup sensible à la casse). Un email étant insensible à la casse, c'est sûr.
function normalizeUsername(u) {
  return String(u || '').trim().toLowerCase();
}

// Inscription via /api/sara/register (backend Sara). Crée user + auto-link
// aux workspaces de la classe + émet JWT. Stocke token + user en localStorage.
// Body : { username, password, classe, lang, program, isParent?, parentEmail? }
// Retour : user (objet) si OK, throw Error si KO.
export async function register({ username, password, classe, lang, program, isParent = false, parentEmail = '' }) {
  const r = await fetch('/api/sara/register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: normalizeUsername(username), password, classe, lang, program, isParent, parentEmail }),
  });
  const data = await r.json().catch(() => ({}));
  if (!data?.token || !data?.user) {
    throw new Error(data?.error || `Inscription impossible (HTTP ${r.status})`);
  }
  setToken(data.token);
  setCurrentUser(data.user);
  return data.user;
}

// Auto-création d'un compte depuis un deep-link partagé (/s/...). La classe est
// déduite du slug matière de l'URL côté appelant. Aucun identifiant n'est affiché :
// on stocke directement token + user. Compte lié à l'appareil.
export async function guestRegister(classe) {
  const r = await fetch('/api/sara/guest-register', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ classe }),
  });
  const data = await r.json().catch(() => ({}));
  if (!data?.token || !data?.user) {
    throw new Error(data?.error || `Création impossible (HTTP ${r.status})`);
  }
  setToken(data.token);
  setCurrentUser(data.user);
  return data.user;
}

export async function login(username, password) {
  const r = await fetch('/api/request-token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: normalizeUsername(username), password }),
  });
  const data = await r.json().catch(() => ({}));
  if (!data?.valid || !data?.token) {
    throw new Error(data?.message || 'Identifiants invalides');
  }
  setToken(data.token);
  setCurrentUser(data.user || null);
  return data.user;
}

// ----- Catalog / navigation -----

export function fetchCatalog() {
  return getJson('/catalog'); // → { cycles: [{id, label, classes:[{slug, label, hasContent}]}] }
}

// Détection du workspace partagé "Brevet" (slug ou nom). Source unique réutilisée
// par fetchSubjects (tri) et le front (masquage du step je-mentraine sur Brevet).
export function isBrevetWorkspace(subject) {
  return /brevet/i.test(subject?.slug || '') || /brevet/i.test(subject?.name || '');
}

export async function fetchSubjects(classSlug) {
  const data = await getJson(`/subjects?class=${encodeURIComponent(classSlug)}`);
  // → { class, subjects: [{id, slug, name, shortName}] }
  // En 3ᵉ, le workspace partagé "Brevet" passe en tête (priorité révisions),
  // avant les matières (Mathématiques, etc.). Tri stable → reste inchangé ailleurs.
  if (data && Array.isArray(data.subjects) && /3eme|troisieme/i.test(classSlug || '')) {
    data.subjects = [...data.subjects].sort((a, b) => (isBrevetWorkspace(b) ? 1 : 0) - (isBrevetWorkspace(a) ? 1 : 0));
  }
  return data;
}

export function fetchThreads(workspaceSlug) {
  return getJson(`/threads?workspace=${encodeURIComponent(workspaceSlug)}`);
  // → { workspace, threads: [{id, slug, subchapterSlug, name, objectivesTotal}] }
}

export function fetchObjectives(workspaceSlug, threadSlug) {
  return getJson(
    `/objectives?workspace=${encodeURIComponent(workspaceSlug)}&thread=${encodeURIComponent(threadSlug)}`
  );
  // → { workspace, thread, objectives: [{id, slug, title, description, orderIndex}] }
}

export function fetchCourse(workspaceSlug, threadSlug, objSlug) {
  return getJson(
    `/course?workspace=${encodeURIComponent(workspaceSlug)}&thread=${encodeURIComponent(threadSlug)}&obj=${encodeURIComponent(objSlug)}`
  );
  // → { workspace, thread, objective, fiche: {id, content}, extras: {mindmap, video_course, example} }
}

// Objectifs liés (mapping Brevet ↔ 3e, calculé hors-ligne par
// scripts/objectives/computeLinks.js). Tous les liens portent kind="brevet" :
// `brevet` contient donc l'autre côté du lien (objectifs 3e si on est sur un
// objectif Brevet, objectif(s) Brevet si on est sur un objectif 3e). `related`
// reste vide en pratique. Chaque entrée porte workspace/thread/obj slugs.
export function fetchRelatedObjectives(objectiveId) {
  return getJson(`/objectives/${encodeURIComponent(objectiveId)}/related`);
  // → { related: [], brevet: [{id, slug, title, score, workspace:{slug,name}, thread:{slug,name,subchapterSlug}}] }
}

// ----- Activities & render -----

// `bloom` = step ID ("je-comprends" / "je-mentraine" / "je-reussis").
// La colonne backend s'appelle toujours `bloomType` mais stocke des step IDs.
export function fetchExercises(workspaceSlug, threadSlug, objSlug, bloom) {
  return getJson(
    `/exercises?workspace=${encodeURIComponent(workspaceSlug)}&thread=${encodeURIComponent(threadSlug)}&obj=${encodeURIComponent(objSlug)}&bloom=${encodeURIComponent(bloom)}`
  );
  // → { objective, bloom, exercises: [{id, moduleType, bloomType, ...}] }
}

// Contexte d'une activité par son seul id (matière/chapitre/objectif/bloom/type).
// Sert au lien profond /a/<id> pour amorcer la nav puis ouvrir la bonne surface.
// → { activityId, activityType, moduleType, bloom, workspaceSlug, threadKey, threadSlug, objSlug, objectiveTitle }
export function fetchActivityContext(activityId) {
  return getJson(`/activity/${encodeURIComponent(activityId)}/context`);
}

export function fetchRender(activityId, provider) {
  const qs = provider ? `?provider=${encodeURIComponent(provider)}` : '';
  return getJson(`/activity/${activityId}/render${qs}`);
  // → { provider, iframeUrl, label, openUrl, available, markdown?, description?, videoUrl?, slides?, status? }
}

export function triggerGenerate(activityId, force = false) {
  return postJson(`/exercises/${activityId}/generate`, { force });
}

// POST /api/v1/student/annale/correct — corrige la réponse libre d'un élève à un
// exercice d'annale via le LLM (référence = corrigé sur disque côté serveur).
// → { isCorrect, score, feedback }
export function correctAnnale(activityId, answer) {
  return postJson('/annale/correct', { activityId, answer });
}

// GET /api/v1/student/thread/:threadId/annales[?objectiveId=] — annales de la fiche.
// objectiveId : filtre par compétence (workspace Brevet = 1 thread/matière).
// → { annales: [{ activityId, label, theme, exo, session, sessionLabel, objectiveId }] }
export function fetchThreadAnnales(threadId, objectiveId) {
  const qs = objectiveId ? `?objectiveId=${encodeURIComponent(objectiveId)}` : '';
  return getJson(`/thread/${threadId}/annales${qs}`);
}

// ----- Tracking exercices (user_exercises) -----
// POST /api/v1/user/exercises — enregistre qu'un élève a fait un exercice.
// Idempotent côté backend par (userId, activityId).
export async function recordExercise(payload) {
  const r = await fetch('/api/v1/user/exercises', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders() },
    body: JSON.stringify(payload),
  });
  if (!r.ok) {
    handleAuth401(r);
    const txt = await r.text().catch(() => '');
    throw new Error(`POST /user/exercises → ${r.status}: ${txt.slice(0, 120)}`);
  }
  return r.json();
}

// GET /api/v1/user/exercises/objectives?threadId=&userId= — progression par objectif.
// → { objectives: [{ id, slug, title, attempted, correct, successRate, status }] }
export async function fetchObjectiveProgress(threadId, userId) {
  const qs = new URLSearchParams();
  qs.set('threadId', String(threadId));
  if (userId != null) qs.set('userId', String(userId));
  const r = await fetch(`/api/v1/user/exercises/objectives?${qs.toString()}`, {
    headers: authHeaders(),
  });
  if (!r.ok) {
    handleAuth401(r);
    return { objectives: [] };
  }
  return r.json();
}

// GET /api/v1/user/exercises/objectives/by-workspace?workspaceId=&userId=
// Progression agrégée par thread pour tout le workspace (1 requête).
// → { progress: { [threadId]: { total, validated, inProgress } } }
export async function fetchObjectiveProgressByWorkspace(workspaceId, userId) {
  const qs = new URLSearchParams();
  qs.set('workspaceId', String(workspaceId));
  if (userId != null) qs.set('userId', String(userId));
  const r = await fetch(`/api/v1/user/exercises/objectives/by-workspace?${qs.toString()}`, {
    headers: authHeaders(),
  });
  if (!r.ok) {
    handleAuth401(r);
    return { progress: {} };
  }
  return r.json();
}

// GET /api/v1/user/exercises/list?userId=&deviceId= — historique brut des exos.
// → { exercises: [{ id, createdAt(ms), questionType, isCorrect, correct, total,
//     statement, response, objectiveTitle, threadObjectiveId, activityId,
//     subchapter, competence, workspaceId, threadId, workspaceName,
//     workspaceSlug, threadName, threadSlug }], total }
export async function fetchExerciseHistory(userId, deviceId) {
  const qs = new URLSearchParams();
  if (userId != null) qs.set('userId', String(userId));
  else if (deviceId) qs.set('deviceId', deviceId);
  const r = await fetch(`/api/v1/user/exercises/list?${qs.toString()}`, {
    headers: authHeaders(),
  });
  if (!r.ok) {
    handleAuth401(r);
    return { exercises: [], total: 0 };
  }
  return r.json();
}

// Lazy-create (ou récupère) une activity course extra (mindmap/video_course/...)
// pour un objectif donné. Retour : { activityId, moduleType, hasContent }.
// Si hasContent=false ET moduleType requiert un appel LLM (mindmap, video_course),
// appelle ensuite triggerGenerate(activityId).
export function ensureCourseExtra(workspaceSlug, threadKey, objSlug, moduleType) {
  return postJson('/course/extra/ensure', {
    workspace: workspaceSlug,
    thread: threadKey,
    obj: objSlug,
    moduleType,
  });
}

// Lazy-create (ou récupère) l'examen de CHAPITRE (moduleType chapter_exam) au
// niveau du thread (sans objectif). Retour : { activityId, moduleType, hasContent }.
export function ensureChapterExam(workspaceSlug, threadKey) {
  return postJson('/course/chapter-exam/ensure', {
    workspace: workspaceSlug,
    thread: threadKey,
  });
}
