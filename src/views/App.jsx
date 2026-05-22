import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { LIcon, Loader } from '../lib/components';
import {
  fetchCatalog,
  fetchSubjects,
  fetchThreads,
  fetchObjectives,
  fetchCourse,
  fetchActivityContext,
  getToken,
  getCurrentUser,
  logout,
  consumeOAuthRedirect,
} from '../lib/api';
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
import { getSchedule } from '../lib/schedule';
import { getAvailability } from '../lib/availability';
import { createChapterTaskChain } from '../lib/tasks';
import { useTranslation } from '../lib/i18n';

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

// Reconstruit un "mode" Bloom (id+couleur+emoji+libellés) attendu par
// ActivitySheet, à partir du seul id de niveau — utilisé par le lien profond
// /a/<id> qui n'a que le bloomType de l'activité.
const BLOOM_COLOR = { memoriser: 'rose', comprendre: 'amber', appliquer: 'sky', analyser: 'violet' };
const BLOOM_EMOJI = { memoriser: '🧠', comprendre: '💡', appliquer: '✍️', analyser: '🔍' };
function buildBloomMode(id, t) {
  if (!id) return null;
  return {
    id,
    color: BLOOM_COLOR[id] || 'sky',
    emoji: BLOOM_EMOJI[id] || '✍️',
    label: t(`bloom.${id}.label`),
    sub: t(`bloom.${id}.sub`),
  };
}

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
    const cls = findClass(catalog, classFromWorkspaceSlug(workspaceSlug));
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
        if (!ctx?.workspaceSlug || !ctx?.threadKey || !ctx?.objSlug) return;
        pendingActivityRef.current = ctx;
        navIntentRef.current = 'replace';
        navigate(`/s/${ctx.workspaceSlug}/${ctx.threadKey}/${ctx.objSlug}`, { replace: true });
      } catch (_) { /* id invalide / non trouvé → on laisse l'écran courant */ }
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
      const classSlug = classFromWorkspaceSlug(wsSlug);
      const cls = findClass(catalog, classSlug);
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
    let target = '/';
    if (screen === 'fiche' && currentSubject && currentThread && threadObjectives[objectiveIndex]) {
      const tKey = currentThread.subchapterSlug || currentThread.slug;
      target = `/s/${currentSubject.slug}/${tKey}/${threadObjectives[objectiveIndex].slug}`;
    } else if (sheetOpen && currentSubject && currentThread) {
      const tKey = currentThread.subchapterSlug || currentThread.slug;
      target = `/s/${currentSubject.slug}/${tKey}`;
    } else if (screen === 'subject' && currentSubject) {
      target = `/s/${currentSubject.slug}`;
    } else if (screen === 'subject' && currentClass) {
      target = `/cycle/${currentClass.classSlug}`;
    }
    // Option A — lien vivant : un sheet d'activité ouvert ajoute ?exercice=<id>
    // au-dessus de l'URL fiche. La query NE change PAS location.pathname → ne
    // re-déclenche pas syncFromUrl (pas de boucle). La barre d'adresse EST le lien.
    const sheetActId = activeContent?.activityId || currentExoId;
    if (screen === 'fiche' && (activeBloom || activeContent) && sheetActId && target.startsWith('/s/')) {
      target += `?exercice=${sheetActId}`;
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
      setActiveBloom(buildBloomMode(ctx.bloom, t));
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
    const classSlug = classFromWorkspaceSlug(workspaceSlug);
    const cls = findClass(catalog, classSlug);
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

  // Examen d'objectif : ensure l'activity exam (niveau objectif) puis ouvre
  // ContentSheet (qui force /generate → questions LLM fraîches → H5P book).
  const launchObjectiveExam = async () => {
    const obj = threadObjectives[objectiveIndex];
    if (!currentSubject || !currentThread || !obj) return;
    try {
      const tk = currentThread.subchapterSlug || currentThread.slug;
      const { ensureCourseExtra } = await import('../lib/api');
      const ensured = await ensureCourseExtra(currentSubject.slug, tk, obj.slug, 'exam');
      if (!ensured?.activityId) return;
      setActiveContent({ moduleType: 'exam', activityId: ensured.activityId });
    } catch (e) {
      console.error('[launchObjectiveExam] failed', e);
    }
  };

  // Examen de chapitre : ensure l'activity chapter_exam (niveau thread) puis
  // ouvre ContentSheet (force /generate → questions de tous les objectifs).
  const launchChapterExam = async () => {
    if (!currentSubject || !currentThread) return;
    try {
      const tk = currentThread.subchapterSlug || currentThread.slug;
      const { ensureChapterExam } = await import('../lib/api');
      const ensured = await ensureChapterExam(currentSubject.slug, tk);
      if (!ensured?.activityId) return;
      setActiveContent({ moduleType: 'chapter_exam', activityId: ensured.activityId });
    } catch (e) {
      console.error('[launchChapterExam] failed', e);
    }
  };

  const goBackToCycle = () => {
    setSheetOpen(false);
    setScreen('cycle-picker');
  };
  const goBackToSubject = () => {
    navIntentRef.current = 'replace'; // retour fiche → liste d'objectifs : dépile, n'empile pas
    setSheetOpen(true);
    setScreen('subject');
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
          onLogo={guest ? () => setAuthPromptOpen(true) : goBackToCycle}
          onChangeClass={guest ? () => setAuthPromptOpen(true) : goBackToCycle}
          onLogout={guest ? () => setAuthPromptOpen(true) : onLogout}
          onOpenPlanning={guest ? () => setAuthPromptOpen(true) : () => setPlanningOpen(true)}
          onOpenNotifications={guest ? () => setAuthPromptOpen(true) : () => setNotificationsOpen(true)}
          notificationsRefreshKey={notifRefreshKey}
        />
      )}

      {screen === 'cycle-picker' && (
        <CyclePicker cycles={catalog.cycles} onSelectClass={selectClass} />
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
          onBack={goBackToSubject}
          onPrev={() => navigateObjective(Math.max(0, objectiveIndex - 1))}
          onNext={() => navigateObjective(Math.min(threadObjectives.length - 1, objectiveIndex + 1))}
          onLaunchActivity={(bloom) => { setTargetActivityId(null); setActiveBloom(bloom); }}
          onLaunchObjectiveExam={launchObjectiveExam}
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
              // (ContentSheet poll ensuite via fetchRender). Pour interactive_video, content
              // peut rester null — l'adapter le déduit. interactive_book idem.
              if (!ensured.hasContent && !['interactive_video', 'interactive_book', 'interactive_video_course'].includes(moduleType)) {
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
          onLaunchChapterExam={launchChapterExam}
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

      <DemoNav
        screen={screen}
        setScreen={setScreen}
        sheetOpen={sheetOpen}
        setSheetOpen={setSheetOpen}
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
              setActiveBloom(buildBloomMode(ctx.bloom, t));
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

// Floating demo nav (sans Auth → on a retiré le bouton "Auth")
function DemoNav({ screen, setScreen, sheetOpen, setSheetOpen }) {
  const screens = [
    { id: 'cycle-picker', label: '1 · Classe',     icon: 'menu' },
    { id: 'subject',      label: '2 · Chapitres',  icon: 'book-open' },
    { id: 'fiche',        label: '3 · Fiche',      icon: 'file-text' },
  ];
  const goTo = (id) => {
    setScreen(id);
    if (id !== 'subject') setSheetOpen(false);
  };
  return (
    <div style={{
      position: 'fixed', bottom: 20, left: 20, transform: 'none',
      background: 'var(--ink-900)', color: 'white',
      borderRadius: 999, padding: 5,
      display: 'flex', gap: 2,
      boxShadow: 'var(--shadow-lg)', zIndex: 70,
      fontFamily: 'var(--font-ui)',
    }}>
      {screens.map((s) => (
        <button
          key={s.id}
          onClick={() => goTo(s.id)}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '7px 14px',
            borderRadius: 999,
            background: screen === s.id ? 'var(--gold-500)' : 'transparent',
            color: screen === s.id ? 'var(--ink-900)' : 'rgba(255,255,255,0.7)',
            border: 'none',
            fontFamily: 'var(--font-ui)', fontSize: 12, fontWeight: 600,
            cursor: 'pointer',
            transition: 'all 140ms var(--ease-out)',
          }}
        >
          <LIcon name={s.icon} size={13} color="currentColor" />
          {s.label}
        </button>
      ))}
    </div>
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
