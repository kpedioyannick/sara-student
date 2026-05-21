import React, { useEffect, useState, useRef } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { LIcon, Loader } from '../lib/components';
import {
  fetchCatalog,
  fetchSubjects,
  fetchThreads,
  fetchObjectives,
  fetchCourse,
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

function App({ onLogout }) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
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

  // Sync state ←→ URL. Appelée au boot + à chaque popstate (back/forward
  // navigateur). On dérive le state complet depuis location.pathname.
  async function syncFromUrl() {
    if (!catalog) return;
    const parts = location.pathname.split('/').filter(Boolean);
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
    if (location.pathname !== target) {
      // 'replace' pour les retours/latéraux (pas de nouvelle entrée → le bouton
      // retour dépile vraiment) ; 'push' pour les vraies avancées.
      navigate(target, { replace: navIntentRef.current !== 'push' });
    }
    navIntentRef.current = 'push'; // reset systématique après chaque transition
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [screen, currentClass, currentSubject, currentThread, sheetOpen, objectiveIndex, threadObjectives, urlBootstrapped]);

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

  // Ouvre le right-sheet "objectifs" pour un thread donné.
  // `threadKey` peut être un slug ou un subchapterSlug — on matche les deux.
  const openChapterSheet = async (subjectSlug, threadKey) => {
    let subj = subjects.find((s) => s.slug === subjectSlug);
    let localThreads = threads;
    if (subj && (!currentSubject || subj.slug !== currentSubject.slug)) {
      setCurrentSubject(subj);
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
          onLogo={goBackToCycle}
          onChangeClass={goBackToCycle}
          onLogout={onLogout}
          onOpenPlanning={() => setPlanningOpen(true)}
          onOpenNotifications={() => setNotificationsOpen(true)}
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
          onOpenChapter={openChapterSheet}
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
          onBack={goBackToSubject}
          onPrev={() => navigateObjective(Math.max(0, objectiveIndex - 1))}
          onNext={() => navigateObjective(Math.min(threadObjectives.length - 1, objectiveIndex + 1))}
          onLaunchActivity={(bloom) => setActiveBloom(bloom)}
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
              if (!ensured.hasContent && !['interactive_video', 'interactive_book'].includes(moduleType)) {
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
        />
      )}

      <ActivitySheet
        mode={activeBloom}
        isOpen={!!activeBloom}
        onClose={() => { setActiveBloom(null); setCoachRefresh((k) => k + 1); }}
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
  // Au boot, consomme un éventuel ?google_token=… posé par le callback OAuth.
  const [oauthError, setOauthError] = useState(() => {
    const consumed = consumeOAuthRedirect();
    return consumed?.error || null;
  });
  const [authed, setAuthed] = useState(() => !!getToken());
  const [sessionExpired, setSessionExpired] = useState(false);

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

  if (!authed) {
    return (
      <>
        {oauthError && <OAuthErrorBanner err={oauthError} onClose={() => setOauthError(null)} />}
        <AuthShell onAuthenticated={() => setAuthed(true)} />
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
