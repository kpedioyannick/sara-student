import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { Loader } from '../lib/components';
import {
  fetchCatalog,
  fetchSubjects,
  fetchThreads,
  fetchObjectives,
  fetchCourse,
  fetchActivityContext,
  fetchThreadAnnales,
  getToken,
  getCurrentUser,
  logout,
  consumeOAuthRedirect,
  guestRegister,
} from '../lib/api';
import { groupAnnaleSessions } from '../lib/annales';
import TopNav from './TopNav';
import CyclePicker from './CyclePicker';
import SubjectView from './SubjectView';
import FicheView from './FicheView';
import ChapterSheet from './ChapterSheet';
import ActivitySheet from './ActivitySheet';
import ContentSheet from './ContentSheet';
import AuthShell from './AuthShell';
import PlanningSheet from './PlanningSheet';
import NotificationsSheet from './NotificationsSheet';
import HistoryView from './HistoryView';
import { getSchedule } from '../lib/schedule';
import { getAvailability } from '../lib/availability';
import { createChapterTaskChain } from '../lib/tasks';
import { useTranslation } from '../lib/i18n';
import { buildStepMode } from '../lib/steps';

// Auto-création d'une chaîne SRS quand l'élève commence un objectif d'un chapitre.
// Fire-and-forget, silencieux. Anti-doublon géré par createChapterTaskChain.
async function autoCreateChainForThread(subject, thread) {
  if (!subject?.slug || !thread) return;
  const threadKey = thread.subchapterSlug || thread.slug;
  try {
    const [sched, avail] = await Promise.all([getSchedule(), getAvailability()]);
    await createChapterTaskChain({
      schedule: sched?.slots || [],
      availability: avail,
      workspaceSlug: subject.slug,
      threadSlug: threadKey,
      threadLabel: thread.name || '',
      subjectName: subject.name || '',
      origin: 'training',
    });
  } catch (_) { /* silencieux */ }
}

// Mapping cycle ← classSlug (depuis le catalogue chargé)
function findCycleForClass(catalog, classSlug) {
  for (const cyc of catalog?.cycles || []) {
    if (cyc.classes.find((c) => c.slug === classSlug)) return cyc;
  }
  return null;
}
function findClass(catalog, classSlug) {
  for (const cyc of catalog?.cycles || []) {
    const c = cyc.classes.find((cl) => cl.slug === classSlug);
    if (c) return { cycleId: cyc.id, classId: c.id, classSlug: c.slug, label: c.label };
  }
  return null;
}
function classFromWorkspaceSlug(workspaceSlug) {
  // "ce1-mathematiques" → "ce1"
  if (!workspaceSlug) return null;
  return workspaceSlug.split('-')[0];
}
// Résout la classe d'un workspace pour bootstrapper la nav depuis l'URL.
// Cas normal : le slug est préfixé par la classe ("3eme-mathematiques" → "3eme").
// Cas workspace PARTAGÉ (ex "brevet", sans préfixe classe — cf. shared_workspaces) :
// le prefix "brevet" n'est pas une classe → on retombe sur la classe enregistrée
// de l'élève (userSettings.classe). Sans ça, un reload sur /s/brevet/… ne résout
// aucune classe, syncFromUrl abandonne, et l'effet state→URL renvoie l'élève à `/`.
function resolveClassForWorkspace(catalog, workspaceSlug) {
  const cls = findClass(catalog, classFromWorkspaceSlug(workspaceSlug));
  if (cls) return cls;
  let userClasse = null;
  try { userClasse = JSON.parse(getCurrentUser()?.userSettings || '{}').classe || null; } catch {}
  return userClasse ? findClass(catalog, userClasse) : null;
}

// Lien profond /a/<id> : `ctx.bloom` est désormais directement un step ID
// (je-comprends / je-mentraine / je-reussis) — la colonne `bloomType` en BDD
// stocke ces valeurs depuis 2026-05-26. Plus de mapping bloom→step nécessaire.

// Main app shell — fetch /catalog au boot, gère la navigation entre 3 écrans.
//
// Mode "public" (pas d'auth) → on saute AuthShell. Le screen initial est
// 'cycle-picker' tant que pas de classe choisie.
//
// Architecture des fetchs :
//  - mount             → fetchCatalog (cycles + classes)
//  - selectClass(c)    → fetchSubjects(c.slug)
//  - openChapterSheet  → fetchObjectives(workspace, thread)
//  - openObjective     → fetchCourse(workspace, thread, objSlug)

function App({ onLogout, guest = false, onRequestAuth }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  // Mode invité (lien public /go/) : modal d'auth au clic sur un bouton connecté,
  // + mémoire de l'activité du lien pour le bouton « revenir à mon exercice ».
  const [authPromptOpen, setAuthPromptOpen] = useState(false);
  const guestActivityRef = useRef(null);
  // Intention de la prochaine écriture d'URL : 'push' (avance = nouvelle entrée
  // d'historique) ou 'replace' (retour/latéral = pas de nouvelle entrée). Évite
  // que les boutons "retour" et Préc/Suiv empilent des entrées au lieu de dépiler.
  const navIntentRef = useRef('push');

  // Vrai pendant que syncFromUrl reconstruit l'état depuis l'URL. L'effet
  // « state → URL » est alors gelé : sinon chaque setState intermédiaire (la
  // reconstruction en fait plusieurs après des await) déclenche un rendu où
  // state et URL sont temporairement incohérents, et l'effet empile une URL
  // bâtarde (ex. la fiche-chapitre) dans l'historique → casse le back.
  const syncingRef = useRef(false);

  // ─── Catalog (cycles+classes) ──────────────────────────────
  const [catalog, setCatalog] = useState(null);

  useEffect(() => {
    fetchCatalog().then((d) => setCatalog(d)).catch(() => setCatalog({ cycles: [] }));
  }, []);

  // ─── Navigation state ──────────────────────────────────────
  const [screen, setScreen] = useState('cycle-picker'); // cycle-picker | subject | fiche
  const [currentClass, setCurrentClass] = useState(null); // { cycleId, classSlug, label }
  const [subjects, setSubjects] = useState([]); // workspaces de la classe courante
  const [currentSubject, setCurrentSubject] = useState(null); // workspace choisi (= matière)
  const [threads, setThreads] = useState([]); // chapitres du subject
  const [currentThread, setCurrentThread] = useState(null); // thread sélectionné
  const [threadObjectives, setThreadObjectives] = useState([]); // objectifs du thread courant
  const [sheetOpen, setSheetOpen] = useState(false);
  const [objectiveIndex, setObjectiveIndex] = useState(0);
  const [course, setCourse] = useState(null); // { objective, fiche, extras }
  const [activeBloom, setActiveBloom] = useState(null);
  const [activeContent, setActiveContent] = useState(null);
  // Lien profond /a/<id> : exercice ciblé à ouvrir dans l'ActivitySheet, et
  // intention d'ouverture en attente le temps que la fiche s'amorce.
  const [targetActivityId, setTargetActivityId] = useState(null);
  const pendingActivityRef = useRef(null);
  // "Changer de classe" : force le cycle-picker même si l'élève a une classe
  // enregistrée (sinon syncFromUrl le renverrait direct dans sa classe au cas `/`).
  const forceCyclePickerRef = useRef(false);
  // Id de l'activité actuellement affichée dans un sheet (exercice courant de
  // l'ActivitySheet) → reflété dans l'URL en ?exercice=<id> (lien vivant, option A).
  const [currentExoId, setCurrentExoId] = useState(null);
  const [planningOpen, setPlanningOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifRefreshKey, setNotifRefreshKey] = useState(0);
  // Bump à la fermeture d'une activité/contenu → FicheView re-fetch la
  // progression (pastilles à jour + message coach + célébration éventuelle).
  const [coachRefresh, setCoachRefresh] = useState(0);

  // ─── URL → state (bootstrap depuis l'URL au chargement) ────
  // URLs supportées :
  //   #/                                         → cycle-picker
  //   #/cycle/<classSlug>                        → subject view (classe choisie, pas de matière)
  //   #/s/<workspaceSlug>                        → subject view (matière sélectionnée)
  //   #/s/<workspaceSlug>/<threadKey>            → subject view + sheet open
  //   #/s/<workspaceSlug>/<threadKey>/<objSlug>  → fiche
  const [urlBootstrapped, setUrlBootstrapped] = useState(false);

  // Amorce l'état jusqu'à un objectif (classe→matière→chapitre→objectif→course)
  // SANS toucher l'URL. Utilisé par le lien public /go/ (en mode invité on ne
  // peut pas rediriger vers /s/… qui n'est pas une route publique).
  async function bootstrapToObjective(workspaceSlug, threadKey, objSlug) {
    const cls = resolveClassForWorkspace(catalog, workspaceSlug);
    if (!cls) return false;
    setCurrentClass(cls);
    const subjList = (await fetchSubjects(cls.classSlug)).subjects || [];
    setSubjects(subjList);
    const subj = subjList.find((s) => s.slug === workspaceSlug);
    if (!subj) return false;
    setCurrentSubject(subj);
    const thList = (await fetchThreads(subj.slug)).threads || [];
    setThreads(thList);
    const t = thList.find((th) => th.slug === threadKey || th.subchapterSlug === threadKey);
    if (!t) return false;
    setCurrentThread(t);
    const key = t.subchapterSlug || t.slug;
    const objs = (await fetchObjectives(subj.slug, key)).objectives || [];
    setThreadObjectives(objs);
    const idx = objs.findIndex((o) => o.slug === objSlug);
    if (idx < 0) return false;
    setObjectiveIndex(idx);
    try { setCourse(await fetchCourse(subj.slug, key, objSlug)); } catch (_) { setCourse(null); }
    setScreen('fiche');
    return true;
  }

  // Sync state ←→ URL. Appelée au boot + à chaque popstate (back/forward
  // navigateur). On dérive le state complet depuis location.pathname.
  async function syncFromUrl() {
    if (!catalog) return;
    // Gèle l'effet « state → URL » le temps de la reconstruction (cf. syncingRef).
    syncingRef.current = true;
    try {
      await syncFromUrlInner();
    } finally {
      syncingRef.current = false;
    }
  }
  async function syncFromUrlInner() {
    const parts = location.pathname.split('/').filter(Boolean);
    // Cas PUBLIC /go/activity[?exercice=<id>] : mode invité, on amorce la fiche
    // + l'activité sans changer l'URL (qui doit rester /go/ pour le mode public).
    if (parts[0] === 'go' && parts[1] === 'activity') {
      const exo = new URLSearchParams(location.search).get('exercice');
      if (!exo) { setScreen('cycle-picker'); return; }
      try {
        const ctx = await fetchActivityContext(Number(exo));
        if (ctx?.workspaceSlug && ctx?.threadKey && ctx?.objSlug) {
          const ok = await bootstrapToObjective(ctx.workspaceSlug, ctx.threadKey, ctx.objSlug);
          if (ok) { guestActivityRef.current = ctx; pendingActivityRef.current = ctx; }
        }
      } catch (_) {}
      return;
    }
    // Cas / : home picker, SAUF si l'élève a déjà choisi sa classe (userSettings.classe)
    // → redirige direct vers /cycle/<classe> pour atterrir sur SubjectView.
    if (parts.length === 0) {
      // "Changer de classe" demandé : on reste sur le picker (bypass auto-redirect).
      if (forceCyclePickerRef.current) {
        forceCyclePickerRef.current = false;
        setScreen('cycle-picker');
        setSheetOpen(false);
        return;
      }
      const u = getCurrentUser();
      let userClasse = null;
      try { userClasse = JSON.parse(u?.userSettings || '{}').classe || null; } catch {}
      if (userClasse) {
        const cls = findClass(catalog, userClasse);
        if (cls) {
          // Bypass : on simule une nav vers /cycle/<classSlug> + on charge tout.
          setCurrentClass(cls);
          try {
            const d = await fetchSubjects(cls.classSlug);
            setSubjects(d.subjects || []);
          } catch (_) {}
          setScreen('subject');
          setSheetOpen(false);
          // Navigate pour cohérence URL↔state (browser back/forward marche)
          navigate(`/cycle/${cls.classSlug}`, { replace: true });
          return;
        }
      }
      setScreen('cycle-picker');
      setSheetOpen(false);
      return;
    }
    // Cas /a/<activityId>[?exercice=<id>] : lien profond vers une activité.
    // On résout son contexte (matière/chapitre/objectif) puis on redirige vers
    // la route fiche /s/<ws>/<thread>/<obj> (réutilise tout le bootstrap /s).
    // L'effet `openPendingActivity` ouvrira ensuite la bonne surface.
    if (parts[0] === 'a' && parts[1]) {
      const exoOverride = new URLSearchParams(location.search).get('exercice');
      const activityId = Number(exoOverride || parts[1]);
      if (!activityId) { setScreen('cycle-picker'); return; }
      try {
        const ctx = await fetchActivityContext(activityId);
        // Annale : rattachée au chapitre, pas à un objectif (objSlug null). On
        // redirige vers la fiche-chapitre avec ?activity=<id> ; la branche /s
        // reconstruira la session paginée via openAnnaleByActivity.
        if (ctx?.moduleType === 'annale' && ctx?.workspaceSlug && ctx?.threadKey) {
          navIntentRef.current = 'replace';
          navigate(`/s/${ctx.workspaceSlug}/${ctx.threadKey}?activity=${activityId}`, { replace: true });
          return;
        }
        if (!ctx?.workspaceSlug || !ctx?.threadKey || !ctx?.objSlug) return;
        pendingActivityRef.current = ctx;
        navIntentRef.current = 'replace';
        navigate(`/s/${ctx.workspaceSlug}/${ctx.threadKey}/${ctx.objSlug}`, { replace: true });
      } catch (_) { /* id invalide / non trouvé → on laisse l'écran courant */ }
      return;
    }
    // Cas /history : page dédiée « Mon historique ».
    if (parts[0] === 'history') {
      setScreen('history');
      setSheetOpen(false);
      return;
    }
    // Cas /cycle/<classSlug>
    if (parts[0] === 'cycle' && parts[1]) {
      const cls = findClass(catalog, parts[1]);
      if (cls) {
        const sameClass = currentClass?.classSlug === cls.classSlug;
        if (!sameClass) setCurrentClass(cls);
        // Réutilise les subjects déjà en mémoire pour cette classe (anti-flicker).
        if (!sameClass || !subjects.length) {
          try {
            const d = await fetchSubjects(cls.classSlug);
            setSubjects(d.subjects || []);
          } catch (_) {}
        }
        setScreen('subject');
        setSheetOpen(false);
      }
      return;
    }
    // Cas /s/<ws>[/<thread>[/<obj>]]
    // Anti-flicker : on ne re-fetch QUE ce qui n'est pas déjà en mémoire (on lit
    // l'état vivant, donc jamais périmé). Au retour navigateur, les niveaux
    // inchangés (subjects/threads/objectifs/course) sont réutilisés tels quels.
    if (parts[0] === 's' && parts[1]) {
      const wsSlug = parts[1];
      const cls = resolveClassForWorkspace(catalog, wsSlug);
      if (!cls) return;
      const sameClass = currentClass?.classSlug === cls.classSlug;
      if (!sameClass) setCurrentClass(cls);
      try {
        let subjList = subjects;
        if (!sameClass || !subjList.length) {
          subjList = (await fetchSubjects(cls.classSlug)).subjects || [];
          setSubjects(subjList);
        }
        const subj = subjList.find((s) => s.slug === wsSlug);
        if (!subj) return;
        const sameSubject = currentSubject?.slug === subj.slug;
        if (!sameSubject) setCurrentSubject(subj);
        let thList = threads;
        if (!sameSubject || !thList.length) {
          thList = (await fetchThreads(subj.slug)).threads || [];
          setThreads(thList);
        }
        if (!parts[2]) {
          setScreen('subject');
          setSheetOpen(false);
          return;
        }
        const threadKey = parts[2];
        const t = thList.find((th) => th.slug === threadKey || th.subchapterSlug === threadKey);
        if (!t) return;
        const sameThread = currentThread?.id === t.id;
        if (!sameThread) setCurrentThread(t);
        const key = t.subchapterSlug || t.slug;
        // Lien direct annale : ?activity=<id> → rouvre la session paginée complète.
        // Indépendant de l'objectif (annale rattachée au chapitre). Fire-and-forget :
        // ne bloque pas le reste de la résolution (objectifs/fiche).
        const annaleParam = new URLSearchParams(location.search).get('activity');
        if (annaleParam) openAnnaleByActivity(t.id, Number(annaleParam));
        try {
          let objs = threadObjectives;
          if (!sameThread || !objs.length) {
            objs = (await fetchObjectives(subj.slug, key)).objectives || [];
            setThreadObjectives(objs);
          }
          if (parts[3]) {
            const objSlug = parts[3];
            const idx = objs.findIndex((o) => o.slug === objSlug);
            if (idx >= 0) {
              if (objectiveIndex !== idx) setObjectiveIndex(idx);
              // Réutilise le course si on est déjà sur cet objectif (état vivant).
              const sameCourse = sameThread && course && objs[objectiveIndex]?.slug === objSlug;
              if (!sameCourse) {
                try {
                  const dc = await fetchCourse(subj.slug, key, objSlug);
                  setCourse(dc);
                } catch (_) {}
              }
              // Lien vivant : ?exercice=<id> dans l'URL → on rouvrira l'activité
              // une fois la fiche prête (cas reload / lien partagé). On stocke le
              // contexte ; l'effet openPendingActivity fera l'ouverture.
              const exoParam = new URLSearchParams(location.search).get('exercice');
              if (exoParam && !pendingActivityRef.current) {
                try { pendingActivityRef.current = await fetchActivityContext(Number(exoParam)); } catch (_) {}
              }
              setScreen('fiche');
              setSheetOpen(false);
              return;
            }
          }
          setSheetOpen(true);
          setScreen('subject');
        } catch (_) {}
      } catch (_) {}
    }
  }

  // Boot initial : 1 seul sync au mount quand catalog est prêt.
  useEffect(() => {
    if (!catalog || urlBootstrapped) return;
    syncFromUrl().finally(() => setUrlBootstrapped(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [catalog]);

  // Listener back/forward : à chaque popstate, re-sync depuis l'URL.
  // useLocation re-render à chaque pathname change ; on déclenche syncFromUrl
  // SAUF si c'est nous-même qui avons changé l'URL via setScreen/navigate
  // (alors le state est déjà à jour, syncFromUrl re-fetch mais idempotent).
  useEffect(() => {
    if (!catalog || !urlBootstrapped) return;
    syncFromUrl();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.pathname]);

  // ─── state → URL (écrit l'URL quand le state change) ──────
  useEffect(() => {
    if (!urlBootstrapped) return;
    if (guest) return; // mode invité : l'URL reste /go/… (route publique), on n'y touche pas
    if (syncingRef.current) return; // reconstruction URL→state en cours : ne pas réécrire l'URL
    let target = '/';
    if (screen === 'fiche' && currentSubject && currentThread && threadObjectives[objectiveIndex]) {
      const tKey = currentThread.subchapterSlug || currentThread.slug;
      target = `/s/${currentSubject.slug}/${tKey}/${threadObjectives[objectiveIndex].slug}`;
    } else if (sheetOpen && currentSubject && currentThread) {
      const tKey = currentThread.subchapterSlug || currentThread.slug;
      target = `/s/${currentSubject.slug}/${tKey}`;
    } else if (screen === 'history') {
      target = '/history';
    } else if (screen === 'subject' && currentSubject) {
      target = `/s/${currentSubject.slug}`;
    } else if (screen === 'subject' && currentClass) {
      target = `/cycle/${currentClass.classSlug}`;
    }
    // Option A — lien vivant : un sheet d'activité ouvert ajoute une query au-dessus
    // de l'URL. La query NE change PAS location.pathname → ne re-déclenche pas
    // syncFromUrl (pas de boucle). La barre d'adresse EST le lien partageable.
    //  - Annale (session paginée, ouverte depuis le chapitre/écran subject ou la
    //    fiche) → ?activity=<id> : l'annale étant une activity rattachée au chapitre.
    //  - Autres exos (écran fiche) → ?exercice=<id>.
    if (activeContent?.moduleType === 'annale' && activeContent.activityId && target.startsWith('/s/')) {
      target += `?activity=${activeContent.activityId}`;
    } else {
      const sheetActId = activeContent?.activityId || currentExoId;
      if (screen === 'fiche' && (activeBloom || activeContent) && sheetActId && target.startsWith('/s/')) {
        target += `?exercice=${sheetActId}`;
      }
    }
    const current = location.pathname + location.search;
    if (current !== target) {
      // 'replace' pour les retours/latéraux (pas de nouvelle entrée → le bouton
      // retour dépile vraiment) ; 'push' pour les vraies avancées.
      navigate(target, { replace: navIntentRef.current !== 'push' });
    }
    navIntentRef.current = 'push'; // reset systématique après chaque transition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, currentClass, currentSubject, currentThread, sheetOpen, objectiveIndex, threadObjectives, urlBootstrapped, activeBloom, activeContent, currentExoId]);

  // ─── Lien profond /a/<id> : ouvre la surface une fois la fiche amorcée ──────
  // Le bootstrap /s a chargé l'objectif + le course ; quand le course de l'objectif
  // ciblé est prêt, on ouvre l'ActivitySheet (exercice) ou la ContentSheet (contenu).
  // moduleType "fiche" → rien à ouvrir (on est déjà sur la fiche).
  useEffect(() => {
    const ctx = pendingActivityRef.current;
    if (!ctx || screen !== 'fiche') return;
    const onTarget = course?.objective?.slug === ctx.objSlug
      || threadObjectives[objectiveIndex]?.slug === ctx.objSlug;
    if (!onTarget) return;
    pendingActivityRef.current = null;
    if (ctx.activityType === 'exercise') {
      setTargetActivityId(ctx.activityId);
      setActiveBloom(buildStepMode(ctx.bloom, t));
    } else if (ctx.moduleType !== 'fiche') {
      setActiveContent({ moduleType: ctx.moduleType, activityId: ctx.activityId });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, course, objectiveIndex, threadObjectives]);

  // ─── Handlers ──────────────────────────────────────────────
  const selectClass = async (cls) => {
    setCurrentClass(cls);
    setCurrentSubject(null);
    setSubjects([]);
    setScreen('subject');
    try {
      const d = await fetchSubjects(cls.classSlug);
      setSubjects(d.subjects || []);
    } catch (_) {
      setSubjects([]);
    }
  };

  // Changement de matière depuis les onglets de SubjectView. On remonte le
  // currentSubject ici (source de vérité) → l'effet state→URL réécrit
  // /s/<slug>, et SubjectView re-synchronise son onglet actif dessus.
  const selectSubject = (subj) => {
    if (!subj || subj.slug === currentSubject?.slug) return;
    setCurrentSubject(subj);
    setCurrentThread(null);
    setThreads([]);
    setThreadObjectives([]);
    setSheetOpen(false);
    setScreen('subject');
  };

  // Ouvre le right-sheet "objectifs" pour un thread donné.
  // `threadKey` peut être un slug ou un subchapterSlug — on matche les deux.
  const openChapterSheet = async (subjectSlug, threadKey) => {
    let subj = subjects.find((s) => s.slug === subjectSlug);
    let localThreads = threads;
    // (Re)charge les threads si on change de matière, OU si le thread cherché
    // n'est pas dans la liste locale d'App. Ce 2ᵉ cas couvre le clic depuis la
    // recherche : la matière est déjà la courante (pas de refetch sinon), mais
    // App n'a pas forcément chargé ses threads (SubjectView gère les siens) →
    // sans ça, le thread reste introuvable et le sheet ne s'ouvre jamais.
    const threadAbsent = !!threadKey && !localThreads.some(
      (th) => th.slug === threadKey || th.subchapterSlug === threadKey
    );
    if (subj && (!currentSubject || subj.slug !== currentSubject.slug || threadAbsent)) {
      if (!currentSubject || subj.slug !== currentSubject.slug) setCurrentSubject(subj);
      try {
        const d = await fetchThreads(subj.slug);
        localThreads = d.threads || [];
        setThreads(localThreads);
      } catch (_) {
        setThreads([]);
        localThreads = [];
      }
    }
    if (!threadKey) return;
    const t = localThreads.find(
      (th) => th.slug === threadKey || th.subchapterSlug === threadKey
    );
    if (!t) return;
    setCurrentThread(t);
    // Fetch objectives via subchapterSlug si dispo (plus stable, sans hash)
    const key = t.subchapterSlug || t.slug;
    try {
      const d = await fetchObjectives(subj?.slug || currentSubject?.slug, key);
      setThreadObjectives(d.objectives || []);
    } catch (_) {
      setThreadObjectives([]);
    }
    setSheetOpen(true);
  };

  const closeSheet = () => { navIntentRef.current = 'replace'; setSheetOpen(false); };

  const openObjective = async (idx) => {
    setObjectiveIndex(idx);
    setSheetOpen(false);
    setScreen('fiche');
    const obj = threadObjectives[idx];
    if (!obj || !currentSubject || !currentThread) return;
    const threadKey = currentThread.subchapterSlug || currentThread.slug;
    // "Commencer un objectif" → auto-plan SRS (silencieux, anti-doublon).
    autoCreateChainForThread(currentSubject, currentThread);
    try {
      const d = await fetchCourse(currentSubject.slug, threadKey, obj.slug);
      setCourse(d);
    } catch (_) {
      setCourse(null);
    }
  };

  // Ouvre directement la FICHE d'un objectif depuis la recherche. L'API ne
  // renvoie que le TITRE de l'objectif (pas son slug) → on charge les objectifs
  // du chapitre et on résout par titre. Repli sur le right-sheet si introuvable.
  const openObjectiveFromSearch = async (subjectSlug, threadKey, objectiveTitle) => {
    const subj = subjects.find((s) => s.slug === subjectSlug);
    if (!subj || !threadKey) return;
    if (!currentSubject || subj.slug !== currentSubject.slug) setCurrentSubject(subj);
    // Threads de la matière (recharge si absent localement).
    let localThreads = threads;
    if (!localThreads.some((th) => th.slug === threadKey || th.subchapterSlug === threadKey)) {
      try { localThreads = (await fetchThreads(subj.slug)).threads || []; setThreads(localThreads); }
      catch (_) { return; }
    }
    const t = localThreads.find((th) => th.slug === threadKey || th.subchapterSlug === threadKey);
    if (!t) return;
    setCurrentThread(t);
    const key = t.subchapterSlug || t.slug;
    // Objectifs du chapitre.
    let objs = [];
    try { objs = (await fetchObjectives(subj.slug, key)).objectives || []; setThreadObjectives(objs); }
    catch (_) { setSheetOpen(true); return; }
    const norm = (s) => String(s || '').trim().toLowerCase();
    const idx = objs.findIndex((o) => norm(o.title) === norm(objectiveTitle));
    if (idx < 0) { setSheetOpen(true); return; } // titre non résolu → repli sheet
    setObjectiveIndex(idx);
    setSheetOpen(false);
    setScreen('fiche');
    autoCreateChainForThread(subj, t);
    try { const d = await fetchCourse(subj.slug, key, objs[idx].slug); setCourse(d); }
    catch (_) { setCourse(null); }
  };

  const navigateObjective = async (newIdx) => {
    navIntentRef.current = 'replace'; // Préc/Suiv = latéral → ne pas empiler l'historique
    setObjectiveIndex(newIdx);
    const obj = threadObjectives[newIdx];
    if (!obj || !currentSubject || !currentThread) return;
    const threadKey = currentThread.subchapterSlug || currentThread.slug;
    try {
      const d = await fetchCourse(currentSubject.slug, threadKey, obj.slug);
      setCourse(d);
    } catch (_) {}
  };

  // Navigation depuis le planning : ouvre la matière (et le chapitre si fourni)
  // peu importe l'écran courant. Bootstraps class + subjects + threads à la volée.
  const goToWorkspace = async (workspaceSlug, threadKey) => {
    setPlanningOpen(false);
    if (!workspaceSlug) return;
    const cls = resolveClassForWorkspace(catalog, workspaceSlug);
    if (!cls) return;
    setCurrentClass(cls);
    setScreen('subject');
    let subjList = subjects;
    if (!currentClass || currentClass.classSlug !== cls.classSlug) {
      try {
        const d = await fetchSubjects(cls.classSlug);
        subjList = d.subjects || [];
        setSubjects(subjList);
      } catch (_) { return; }
    }
    const subj = subjList.find((s) => s.slug === workspaceSlug);
    if (!subj) return;
    setCurrentSubject(subj);
    try {
      const d = await fetchThreads(subj.slug);
      const threadList = d.threads || [];
      setThreads(threadList);
      if (threadKey) {
        const t = threadList.find((th) => th.slug === threadKey || th.subchapterSlug === threadKey);
        if (t) {
          setCurrentThread(t);
          const key = t.subchapterSlug || t.slug;
          try {
            const dobj = await fetchObjectives(subj.slug, key);
            const objs = dobj.objectives || [];
            setThreadObjectives(objs);
            // Navigate directement vers la fiche du 1er objectif (au lieu d'ouvrir
            // juste le ChapterSheet) : le slot planning lie à un workspace+thread
            // précis, l'élève veut atterrir sur la fiche de révision (objectif #1).
            if (objs.length > 0) {
              const firstObj = objs[0];
              setObjectiveIndex(0);
              try {
                const dc = await fetchCourse(subj.slug, key, firstObj.slug);
                setCourse(dc);
              } catch (_) {}
              setScreen('fiche');
              navigate(`/s/${subj.slug}/${key}/${firstObj.slug}`);
              return;
            }
          } catch (_) {}
          // Fallback : pas d'objectifs → ouvre juste le ChapterSheet
          setSheetOpen(true);
        }
      }
    } catch (_) {}
  };

  const goBackToCycle = () => {
    forceCyclePickerRef.current = true; // empêche le rebond auto vers la classe enregistrée
    setSheetOpen(false);
    setScreen('cycle-picker');
  };
  const goBackToSubject = () => {
    navIntentRef.current = 'replace'; // retour fiche → liste d'objectifs : dépile, n'empile pas
    setSheetOpen(true);
    setScreen('subject');
  };

  // Retour depuis une fiche = back navigateur (dépile l'historique). Couvre tous
  // les parcours, y compris un saut « objectif lié » Brevet ↔ 3e : on revient
  // exactement à la fiche d'où l'on vient. Garde-fou : si on est arrivé par lien
  // direct (aucune entrée d'historique app, location.key === 'default'), on
  // retombe proprement sur la liste des chapitres au lieu de quitter le site.
  const handleFicheBack = () => {
    if (location.key && location.key !== 'default') navigate(-1);
    else goBackToSubject();
  };

  // Ouvre un objectif lié (deep-link cross-workspace). Push d'historique → le
  // bouton retour (back navigateur) ramène à la fiche d'origine.
  const openLinkedObjective = (url) => {
    navIntentRef.current = 'push';
    navigate(url);
  };

  // Page dédiée « Mon historique » (route /history). setScreen → l'effet
  // state→URL écrit /history (push) ; syncFromUrl restaure au reload/deep-link.
  const openHistory = () => {
    navIntentRef.current = 'push';
    setScreen('history');
  };

  // Clic sur une ligne d'historique → ouvre la fiche de l'objectif de l'exo
  // (réutilise le bootstrap /s de syncFromUrl).
  const openExerciseFromHistory = (ex) => {
    const tKey = ex.threadSubchapterSlug || ex.threadSlug;
    if (!ex.workspaceSlug || !tKey || !ex.objectiveSlug) return;
    navIntentRef.current = 'push';
    navigate(`/s/${ex.workspaceSlug}/${tKey}/${ex.objectiveSlug}`);
  };

  // Ouvre la ContentSheet en mode session annale paginée (items = exos triés,
  // activityId initial = 1er exo). Partagé entre ChapterSheet (session complète),
  // FicheView (step 📝 Examen → annales du chapitre) et le lien direct ?activity=.
  // Défini AVANT le gate de rendu pour rester accessible depuis syncFromUrl au boot.
  const launchAnnaleSession = (items, sessionLabel) => {
    if (!Array.isArray(items) || !items.length) return;
    setActiveContent({
      moduleType: 'annale',
      activityId: items[0].activityId,
      annaleItems: items,
      sessionLabel: sessionLabel || '',
    });
  };

  // Lien direct vers une annale : ?activity=<activityId>. Une annale n'est pas
  // rattachée à un objectif (threadObjectiveId null) et c'est une session paginée
  // (plusieurs exos) → on reconstruit la session complète depuis les annales du
  // chapitre, puis on rouvre la ContentSheet sur le 1er exo de cette session.
  const openAnnaleByActivity = async (threadId, activityId) => {
    if (!threadId || !activityId) return false;
    try {
      const d = await fetchThreadAnnales(threadId);
      const sessions = groupAnnaleSessions(d?.annales || []);
      const session = sessions.find((s) => s.items.some((it) => it.activityId === activityId));
      if (!session) return false;
      launchAnnaleSession(session.items, session.sessionLabel);
      return true;
    } catch (_) { return false; }
  };

  // ─── Render ────────────────────────────────────────────────
  // Gate : on n'affiche rien tant que (1) le catalog n'est pas chargé, OU
  // (2) le bootstrap URL n'est pas terminé. Sans cette gate, l'écran
  // CyclePicker apparaissait brièvement (~500ms-2s) sur les deep links
  // /s/<ws>/<thread>/<obj> avant que le state soit remonté vers 'fiche'.
  if (!catalog || !urlBootstrapped) {
    return (
      <div style={{ minHeight: '100vh', background: 'var(--paper)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <Loader variant="dots" size={36} label={t('common.loading')} />
      </div>
    );
  }

  return (
    <>
      {screen !== 'cycle-picker' && (
        <TopNav
          currentClass={currentClass}
          currentSubject={currentSubject}
          onLogo={guest ? () => setAuthPromptOpen(true) : goBackToCycle}
          onChangeClass={guest ? () => setAuthPromptOpen(true) : goBackToCycle}
          onLogout={guest ? () => setAuthPromptOpen(true) : onLogout}
          onOpenPlanning={guest ? () => setAuthPromptOpen(true) : () => setPlanningOpen(true)}
          onOpenNotifications={guest ? () => setAuthPromptOpen(true) : () => setNotificationsOpen(true)}
          onOpenHistory={guest ? () => setAuthPromptOpen(true) : openHistory}
          notificationsRefreshKey={notifRefreshKey}
        />
      )}

      {screen === 'cycle-picker' && (
        <CyclePicker cycles={catalog.cycles} onSelectClass={selectClass} />
      )}
      {screen === 'history' && (
        <HistoryView
          onBack={handleFicheBack}
          onOpenExercise={openExerciseFromHistory}
        />
      )}
      {screen === 'subject' && (
        <SubjectView
          currentClass={currentClass}
          subjects={subjects}
          currentSubject={currentSubject}
          onSelectSubject={selectSubject}
          onOpenChapter={openChapterSheet}
          onOpenObjective={openObjectiveFromSearch}
          onOpenPlanning={() => setPlanningOpen(true)}
        />
      )}
      {screen === 'fiche' && (
        <FicheView
          objectiveIndex={objectiveIndex}
          objectives={threadObjectives}
          currentClass={currentClass}
          currentSubject={currentSubject}
          currentThread={currentThread}
          chapterTitle={currentThread?.name || ''}
          course={course}
          refreshSignal={coachRefresh}
          guest={guest}
          onRequireAuth={() => setAuthPromptOpen(true)}
          onBack={handleFicheBack}
          onOpenLinkedObjective={openLinkedObjective}
          onPrev={() => navigateObjective(Math.max(0, objectiveIndex - 1))}
          onNext={() => navigateObjective(Math.min(threadObjectives.length - 1, objectiveIndex + 1))}
          onLaunchActivity={(bloom) => { setTargetActivityId(null); setActiveBloom(bloom); }}
          onLaunchAnnaleSession={launchAnnaleSession}
          onLaunchContent={async (moduleType, activityId) => {
            // Si on connaît déjà l'activityId (extras present dans course), open direct
            if (activityId) {
              setActiveContent({ moduleType, activityId });
              return;
            }
            // Sinon, lazy-create via backend puis open ContentSheet avec le nouvel id
            if (!currentSubject || !currentThread || !threadObjectives[objectiveIndex]) return;
            try {
              const tk = currentThread.subchapterSlug || currentThread.slug;
              const objSlug = threadObjectives[objectiveIndex].slug;
              const { ensureCourseExtra, triggerGenerate } = await import('../lib/api');
              const ensured = await ensureCourseExtra(currentSubject.slug, tk, objSlug, moduleType);
              if (!ensured?.activityId) return;
              // Pour mindmap/video : si pas de content, déclenche /generate en background
              // (ContentSheet poll ensuite via fetchRender). interactive_book : content
              // peut rester null — l'adapter le déduit.
              if (!ensured.hasContent && !['interactive_book'].includes(moduleType)) {
                triggerGenerate(ensured.activityId).catch(() => {});
              }
              setActiveContent({ moduleType, activityId: ensured.activityId });
            } catch (e) {
              console.error('[onLaunchContent] lazy-create failed', e);
            }
          }}
          onRefetchCourse={async () => {
            if (!currentSubject || !currentThread || !threadObjectives[objectiveIndex]) return;
            try {
              const tk = currentThread.subchapterSlug || currentThread.slug;
              const objSlug = threadObjectives[objectiveIndex].slug;
              const dc = await fetchCourse(currentSubject.slug, tk, objSlug);
              setCourse(dc);
            } catch (_) {}
          }}
        />
      )}

      {/* Right-sheet overlays the subject screen only */}
      {screen === 'subject' && (
        <ChapterSheet
          chapterId={currentThread?.id}
          thread={currentThread}
          objectives={threadObjectives}
          currentClass={currentClass}
          isOpen={sheetOpen}
          onClose={closeSheet}
          onOpenObjective={openObjective}
          onLaunchAnnaleSession={launchAnnaleSession}
        />
      )}

      <ActivitySheet
        mode={activeBloom}
        isOpen={!!activeBloom}
        targetActivityId={targetActivityId}
        onActivityChange={setCurrentExoId}
        onClose={() => { setActiveBloom(null); setTargetActivityId(null); setCurrentExoId(null); setCoachRefresh((k) => k + 1); }}
        currentSubject={currentSubject}
        currentThread={currentThread}
        currentObjective={course?.objective || threadObjectives[objectiveIndex]}
      />

      <ContentSheet
        moduleType={activeContent?.moduleType}
        activityId={activeContent?.activityId}
        annaleItems={activeContent?.annaleItems || null}
        sessionLabel={activeContent?.sessionLabel || ''}
        currentObjective={course?.objective || threadObjectives[objectiveIndex]}
        currentSubject={currentSubject}
        currentThread={currentThread}
        isOpen={!!activeContent}
        onClose={() => { setActiveContent(null); setCoachRefresh((k) => k + 1); }}
      />

      <PlanningSheet
        isOpen={planningOpen}
        onClose={() => setPlanningOpen(false)}
        onSlotClick={goToWorkspace}
      />

      <NotificationsSheet
        isOpen={notificationsOpen}
        onClose={() => setNotificationsOpen(false)}
        onOpenWorkspace={goToWorkspace}
        onChange={() => setNotifRefreshKey((k) => k + 1)}
      />

      {guest && authPromptOpen && (
        <AuthPromptModal
          onLogin={() => { setAuthPromptOpen(false); onRequestAuth?.('login'); }}
          onRegister={() => { setAuthPromptOpen(false); onRequestAuth?.('register'); }}
          onBackToExercise={() => {
            setAuthPromptOpen(false);
            const ctx = guestActivityRef.current;
            if (!ctx) return;
            if (ctx.activityType === 'exercise') {
              setTargetActivityId(ctx.activityId);
              setActiveBloom(buildStepMode(ctx.bloom, t));
            } else if (ctx.moduleType !== 'fiche') {
              setActiveContent({ moduleType: ctx.moduleType, activityId: ctx.activityId });
            }
          }}
          canReturn={!!guestActivityRef.current}
          onDismiss={() => setAuthPromptOpen(false)}
        />
      )}
    </>
  );
}

// Wrap App with auth gate: if no token in localStorage, render AuthShell.
// On successful auth, swap to <App />. Logout clears token and bounces back here.
function AuthGate() {
  const location = useLocation();
  // Au boot, consomme un éventuel ?google_token=… posé par le callback OAuth.
  const [oauthError, setOauthError] = useState(() => {
    const consumed = consumeOAuthRedirect();
    return consumed?.error || null;
  });
  const [authed, setAuthed] = useState(() => !!getToken());
  const [sessionExpired, setSessionExpired] = useState(false);
  // Mode public : un visiteur d'un lien /go/ qui clique « se connecter / s'inscrire »
  // → on bascule sur l'AuthShell à la bonne vue. null = pas de demande d'auth.
  const [authView, setAuthView] = useState(null);

  // Écoute 'sara:session-expired' émis par api.js/schedule.js sur 401 (token
  // expiré ou invalide). Affiche une modal sans casser la nav en cours :
  // l'utilisateur peut continuer à browser, OU se reconnecter.
  useEffect(() => {
    function onExpired() { setSessionExpired(true); }
    window.addEventListener('sara:session-expired', onExpired);
    return () => window.removeEventListener('sara:session-expired', onExpired);
  }, []);

  function reconnect() {
    logout();
    setSessionExpired(false);
    setAuthed(false);
  }

  // Route publique /go/… : on laisse entrer SANS login (mode invité, lecture).
  // L'app s'ouvre en `guest` ; les boutons connectés déclencheront la modal d'auth.
  const isPublicRoute = location.pathname.startsWith('/go/');
  if (!authed && isPublicRoute && !authView) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <App guest onRequestAuth={(v) => setAuthView(v || 'login')} />
        </div>
        <LegalFooter />
      </div>
    );
  }

  // Lien profond /s/<matière>/... ouvert SANS compte → on propose la création
  // automatique d'un accès (classe déduite du slug matière). Aucun identifiant
  // affiché ; compte lié à l'appareil. « J'ai déjà un compte » bascule en login.
  const deepParts = location.pathname.split('/').filter(Boolean);
  const deepSubjectSlug = deepParts[0] === 's' ? deepParts[1] : null;
  if (!authed && deepSubjectSlug && !authView) {
    return (
      <AutoAccountGate
        classe={classFromWorkspaceSlug(deepSubjectSlug)}
        onReady={() => setAuthed(true)}
        onLogin={() => setAuthView('login')}
      />
    );
  }

  if (!authed) {
    return (
      <>
        {oauthError && <OAuthErrorBanner err={oauthError} onClose={() => setOauthError(null)} />}
        <AuthShell initialView={authView || 'login'} onAuthenticated={() => { setAuthed(true); setAuthView(null); }} />
      </>
    );
  }
  return (
    <>
      {/* Layout flex column min-height 100vh : le wrapper-app prend la place
          disponible (flex:1) et pousse le footer en bas du viewport même
          quand l'écran courant est court (CyclePicker, état vide, etc.). */}
      <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column' }}>
        <div style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <App onLogout={() => { logout(); setAuthed(false); }} />
        </div>
        <LegalFooter />
      </div>
      {sessionExpired && (
        <SessionExpiredModal onReconnect={reconnect} onDismiss={() => setSessionExpired(false)} />
      )}
    </>
  );
}

// Bannière d'erreur OAuth (Google callback raté). Cliquable pour fermer.
function OAuthErrorBanner({ err, onClose }) {
  const { t } = useTranslation();
  return (
    <div style={{
      position: 'fixed', top: 16, left: '50%', transform: 'translateX(-50%)',
      background: '#FEF2F2', color: '#991B1B',
      padding: '10px 16px', borderRadius: 8,
      fontSize: 13.5, border: '1px solid #FECACA',
      zIndex: 1000, cursor: 'pointer',
    }} onClick={onClose}>
      {t('auth.google.oauthFailed', { err })}
    </div>
  );
}

// Modal d'auth pour le mode invité (lien public /go/) : tout bouton connecté
// l'ouvre. 3 issues : se connecter, s'inscrire, revenir à l'exercice (le right-
// sheet ayant pu être fermé).
// Écran d'auto-création de compte (Option 1) : un visiteur arrive sur un lien
// profond /s/... sans compte. Un clic « Commencer » crée un accès (classe déduite
// du slug matière), sans afficher d'identifiants. Compte lié à l'appareil.
function AutoAccountGate({ classe, onReady, onLogin }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  async function start() {
    if (busy) return;
    setBusy(true); setErr(null);
    try {
      await guestRegister(classe);
      onReady();
    } catch (e) {
      setErr(e.message || 'Création impossible');
      setBusy(false);
    }
  }
  return (
    <div style={{
      minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center',
      padding: 20, fontFamily: 'var(--font-ui)', background: 'var(--paper)',
    }}>
      <div style={{
        background: 'var(--surface)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-xl)',
        width: 'min(440px, 100%)', padding: 28, display: 'flex', flexDirection: 'column',
        gap: 16, textAlign: 'center',
      }}>
        <div style={{ fontSize: 40, lineHeight: 1 }}>🎓</div>
        <h2 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 24, fontWeight: 500, color: 'var(--ink-900)' }}>
          Bienvenue sur Sara
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: 'var(--ink-500)', lineHeight: 1.5 }}>
          On te prépare un accès personnel pour réviser — aucune inscription, aucun mot de passe à retenir.
        </p>
        {err && <p style={{ margin: 0, fontSize: 13, color: '#B00020' }}>{err}</p>}
        <button onClick={start} disabled={busy} style={{
          padding: '12px 16px', borderRadius: 'var(--r-sm)', background: 'var(--primary-600)',
          color: '#fff', border: 'none', fontSize: 15, fontWeight: 700,
          cursor: busy ? 'wait' : 'pointer', width: '100%',
        }}>
          {busy ? 'Création…' : 'Commencer'}
        </button>
        <button onClick={onLogin} style={{
          background: 'none', border: 'none', color: 'var(--ink-500)', fontSize: 13.5, cursor: 'pointer',
        }}>
          J'ai déjà un compte
        </button>
      </div>
    </div>
  );
}

function AuthPromptModal({ onLogin, onRegister, onBackToExercise, canReturn, onDismiss }) {
  const { t } = useTranslation();
  const btnBase = {
    padding: '11px 16px', borderRadius: 'var(--r-sm)',
    fontFamily: 'var(--font-ui)', fontSize: 14.5, fontWeight: 600, cursor: 'pointer',
    border: 'none', width: '100%',
  };
  return (
    <div
      onClick={onDismiss}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.45)', zIndex: 300,
        display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface)', borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-xl)',
          width: 'min(420px, 100%)', padding: 24, display: 'flex', flexDirection: 'column', gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 500, color: 'var(--ink-900)' }}>
          {t('guest.prompt.title')}
        </h3>
        <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-500)', lineHeight: 1.5 }}>
          {t('guest.prompt.subtitle')}
        </p>
        <button style={{ ...btnBase, background: 'var(--primary-600)', color: 'white' }} onClick={onRegister}>
          {t('guest.prompt.register')}
        </button>
        <button style={{ ...btnBase, background: 'var(--surface-sunk)', color: 'var(--ink-900)', border: '1px solid var(--line-strong)' }} onClick={onLogin}>
          {t('guest.prompt.login')}
        </button>
        {canReturn && (
          <button style={{ ...btnBase, background: 'none', color: 'var(--ink-500)', fontWeight: 500 }} onClick={onBackToExercise}>
            {t('guest.prompt.back')}
          </button>
        )}
      </div>
    </div>
  );
}

// Footer minimaliste avec liens vers les 6 docs légaux (servi via Apache Alias
// /legal/ pointant vers /var/www/saralearn-anythingllm/frontend/public/legal/).
function LegalFooter() {
  const { t } = useTranslation();
  const linkStyle = {
    color: 'var(--ink-500)', textDecoration: 'none', fontSize: 11,
  };
  return (
    <footer style={{
      padding: '14px 24px', borderTop: '1px solid var(--line)',
      display: 'flex', flexWrap: 'wrap', gap: 16, alignItems: 'center',
      fontFamily: 'var(--font-ui)', color: 'var(--ink-500)', fontSize: 11,
      background: 'var(--surface)',
    }}>
      <a href="/legal/mentions-legales.html" style={linkStyle}>{t('legal.mentions')}</a>
      <a href="/legal/cgu.html" style={linkStyle}>{t('legal.cgu')}</a>
      <a href="/legal/privacy.html" style={linkStyle}>{t('legal.privacy')}</a>
      <a href="/legal/cookies.html" style={linkStyle}>{t('legal.cookies')}</a>
      <a href="/legal/children.html" style={linkStyle}>{t('legal.children')}</a>
      <a href="mailto:contact@sara.education" style={linkStyle}>{t('legal.contact')}</a>
      <span style={{ marginLeft: 'auto' }}>{t('legal.copyright')}</span>
    </footer>
  );
}

// Modal non-bloquante affichée quand un 401 a été détecté.
// L'utilisateur garde la nav en cours mais est invité à se reconnecter
// pour les actions personnelles (planning, création chapitre IA).
function SessionExpiredModal({ onReconnect, onDismiss }) {
  const { t } = useTranslation();
  return (
    <div role="dialog" aria-modal="true" style={{
      position: 'fixed', inset: 0,
      background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 2000,
    }} onClick={onDismiss}>
      <div onClick={(e) => e.stopPropagation()} style={{
        background: 'var(--surface)', borderRadius: 12,
        padding: '24px 28px', width: 'min(420px, 92vw)',
        boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
        fontFamily: 'var(--font-ui)',
      }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 18, color: 'var(--ink-900)' }}>
          {t('session.expired.title')}
        </h3>
        <p style={{ margin: '0 0 18px', fontSize: 14, color: 'var(--ink-700)', lineHeight: 1.5 }}>
          {t('session.expired.message')}
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onDismiss} style={{
            flex: 1, padding: '10px 14px',
            background: 'var(--surface-sunk)', color: 'var(--ink-900)',
            border: '1px solid var(--line-strong)', borderRadius: 8,
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 500,
          }}>
            {t('session.expired.later')}
          </button>
          <button onClick={onReconnect} style={{
            flex: 1, padding: '10px 14px',
            background: 'var(--primary-600)', color: 'white',
            border: 'none', borderRadius: 8,
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600,
          }}>
            {t('session.expired.reconnect')}
          </button>
        </div>
      </div>
    </div>
  );
}

export default AuthGate;
