import React, { useEffect, useRef, useState } from 'react';
import { Loader } from '../lib/components';
import { LIcon } from '../lib/components';
import { fetchExercises, fetchRender, triggerGenerate, recordExercise, getCurrentUser } from '../lib/api';
import { useTranslation } from '../lib/i18n';
import { markActivityOpened, clearActivityOpened, recordActiveDay, getStreak, wasMilestoneSeen, markMilestoneSeen } from '../lib/coachState';
import { buildCoachContext } from '../lib/coach/context';
import { pickCoachMessage } from '../lib/coach/engine';
import CoachBubble from './CoachBubble';
import OpenExerciseView from './OpenExerciseView';

const STREAK_MILESTONES = [3, 7, 30];

// Right-side sheet hosting one of the 4 Bloom activities.
// Pour chaque (objectif, bloom) → fetch /exercises → affiche le 1er exo en
// iframe via /activity/:id/render → permet de naviguer entre les exos.

const BLOOM_STYLES = {
  rose:   { bg: '#FFE0E8', bgDeep: '#FFD0DD', accent: '#EC4880', ink: '#6A0F33', verb: 'Mémorise', sheetBg: '#FFF5F8' },
  amber:  { bg: '#FCEBC2', bgDeep: '#F8DD9E', accent: '#E29412', ink: '#5C3A02', verb: 'Comprends', sheetBg: '#FFFAEB' },
  sky:    { bg: '#CFE7FB', bgDeep: '#B3D8F6', accent: '#1684D6', ink: '#03345C', verb: 'Applique',  sheetBg: '#F2F8FE' },
  violet: { bg: '#E1D5FB', bgDeep: '#CFBEF6', accent: '#7A4FCB', ink: '#2A1A5C', verb: 'Analyse',   sheetBg: '#F7F3FE' },
};

function ActivitySheet({ mode, isOpen, onClose, currentSubject, currentThread, currentObjective, targetActivityId, onActivityChange }) {
  const { t } = useTranslation();
  const [exercises, setExercises] = useState([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [rendered, setRendered] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [feedbackMsg, setFeedbackMsg] = useState(null); // toast coach (A1/A2/A3/D4)
  const correctRunRef = useRef(0); // bonnes réponses consécutives dans la session

  useEffect(() => {
    if (!isOpen) return;
    setExercises([]);
    setCurrentIdx(0);
    setRendered(null);
    setError(null);
    setFeedbackMsg(null);
    correctRunRef.current = 0;
  }, [isOpen, mode?.id]);

  // Remonte l'exercice courant à App → reflété dans l'URL (?exercice=<id>, option A).
  useEffect(() => {
    if (!isOpen) return;
    onActivityChange?.(exercises[currentIdx]?.id ?? null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, exercises, currentIdx]);

  // Auto-dismiss du toast de feedback coach.
  useEffect(() => {
    if (!feedbackMsg) return;
    const id = setTimeout(() => setFeedbackMsg(null), 5000);
    return () => clearTimeout(id);
  }, [feedbackMsg]);

  useEffect(() => {
    if (!isOpen || !mode || !currentSubject || !currentThread || !currentObjective) return;
    setLoading(true);
    // currentThread.slug a un hash suffix → toujours préférer subchapterSlug si dispo
    const threadKey = currentThread.subchapterSlug || currentThread.slug;
    // mode.id = step ID (je-comprends / je-mentraine / je-reussis), valeur de filtre directe.
    fetchExercises(currentSubject.slug, threadKey, currentObjective.slug, mode.id)
      .then((d) => {
        const list = d.exercises || [];
        setExercises(list);
        // Lien profond : démarre sur l'exercice ciblé s'il est dans la liste.
        if (targetActivityId) {
          const i = list.findIndex((e) => e.id === targetActivityId);
          if (i >= 0) setCurrentIdx(i);
        }
      })
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [isOpen, mode, currentSubject, currentThread, currentObjective, targetActivityId]);

  useEffect(() => {
    if (!exercises.length || currentIdx < 0 || currentIdx >= exercises.length) return;
    const cur = exercises[currentIdx];
    if (!cur) return;
    setRendered(null);
    setError(null);
    let cancel = false;
    async function load() {
      try {
        if (!cur.content) {
          await triggerGenerate(cur.id);
        }
        const r = await fetchRender(cur.id);
        // NB : on n'enregistre PLUS à l'ouverture. Le tracking se fait à la
        // COMPLÉTION, quand l'iframe (text2quiz / H5P) postMessage son score —
        // cf. le listener 'message' plus bas. Enregistrer à l'ouverture
        // capturerait une ligne sans score que l'idempotence backend
        // (1 ligne par userId+activityId) empêcherait ensuite de mettre à jour.
        if (!cancel) {
          setRendered(r);
          // Signal d'abandon (E4) : exo ouvert, effacé à la complétion ci-dessous.
          markActivityOpened(cur.id);
        }
      } catch (e) {
        if (!cancel) setError(e.message);
      }
    }
    load();
    return () => { cancel = true; };
  }, [exercises, currentIdx]);

  // Capture du résultat à la complétion : enregistre 1 ligne user_exercises avec
  // correct/total/isCorrect + nourrit le coach. Appelé par l'iframe (postMessage
  // text2quiz/H5P/GeoGebra) ET par le rendu natif (OpenExerciseView.onResult).
  // Réussi = ≥ 80 % de bonnes réponses (aligné sur VALIDATE_THRESHOLD_SUCCESS).
  function captureResult({ correct, total, isCorrect, rawData }) {
    const cur = exercises[currentIdx];
    const user = getCurrentUser();
    const userId = user?.id;
    const objId = currentObjective?.id;
    if (!userId || !currentSubject?.id || !currentThread?.id || !objId || !cur?.id) return;

    recordExercise({
      userId,
      deviceId: `u${userId}`,
      workspaceId: currentSubject.id,
      threadId: currentThread.id,
      threadObjectiveId: objId,
      activityId: cur.id,
      objectiveTitle: currentObjective?.title || '',
      statement: currentObjective?.title || '',
      subchapter: currentThread?.name || '',
      questionType: cur.moduleType || 'qcm',
      correct,
      total,
      isCorrect,
      response: JSON.stringify(rawData ?? { correct, total }),
    }).catch(() => {});
    // Exo terminé : on lève le signal d'abandon + on nourrit le streak du coach.
    clearActivityOpened(cur.id);
    recordActiveDay();

    // Feedback immédiat (A1/A2/A3) + palier de streak (D4).
    const streak = getStreak();
    let streakMilestone = null;
    if (STREAK_MILESTONES.includes(streak) && !wasMilestoneSeen(`day-streak:${streak}`)) {
      markMilestoneSeen(`day-streak:${streak}`);
      streakMilestone = streak;
    }
    const ok = isCorrect === true;
    correctRunRef.current = ok ? correctRunRef.current + 1 : 0;
    const fb = pickCoachMessage(buildCoachContext({
      surface: 'activity',
      event: ok ? 'exercise-correct' : 'exercise-incorrect',
      correctRun: correctRunRef.current,
      streakMilestone,
      result: { correct, total },
    }));
    if (fb) setFeedbackMsg(fb);
  }

  useEffect(() => {
    if (!isOpen) return;
    function onMessage(e) {
      const allowed =
        e.origin === window.location.origin ||            // text2quiz (servi sous /student/)
        e.origin === 'https://h5p.sara.education' ||       // H5P
        e.origin === 'https://geogebra.sara.education';    // GeoGebra (embed.html)
      if (!allowed) return;
      let d = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      if (!d) return;

      // GeoGebra émet { source:'sara-geogebra', type:'result', ok } UNIQUEMENT à
      // la réussite (les échecs sont type:'attempt'). On le normalise vers le
      // format quiz-result (1/1) traité ci-dessous, comme text2quiz / H5P.
      const isGeoGebraResult = d.source === 'sara-geogebra' && d.type === 'result';
      if (d.type !== 'quiz-result' && d.type !== 'xAPI' && !isGeoGebraResult) return;

      const correct = isGeoGebraResult
        ? (d.ok ? 1 : 0)
        : (Number(d.correct ?? d.raw ?? 0) || 0);
      const total = isGeoGebraResult ? 1 : (Number(d.total ?? d.max ?? 0) || 0);
      const isCorrect = total > 0
        ? (correct / total) >= 0.8
        : (typeof d.success === 'boolean' ? d.success : null);

      captureResult({ correct, total, isCorrect, rawData: d });
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, exercises, currentIdx, currentObjective, currentSubject, currentThread]);

  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handler);
      document.body.style.overflow = '';
    };
  }, [isOpen, onClose]);

  // P8 — Si l'activity courante a N sous-quizzes (1 par question), la nav
  // Précédent/Suivant itère sur ces sous-quizzes au lieu d'activities. Chaque
  // sous-quiz = 1 iframe avec 1 question = bouton Valider natif text2quiz.
  // ⚠️ Hooks AVANT tout return conditionnel (rules of hooks).
  const subQuizzes = rendered?.quizzes && rendered.quizzes.length > 1 ? rendered.quizzes : null;
  const [subIdx, setSubIdx] = useState(0);
  useEffect(() => { setSubIdx(0); }, [rendered?.dsl, currentIdx]);

  if (!mode) return null;
  const s = BLOOM_STYLES[mode.color];
  const total = exercises.length;
  const cur = exercises[currentIdx];

  // Pagination à DEUX niveaux : on navigue entre les `total` activités (exercices)
  // ET, à l'intérieur de chacune, entre ses `subTotal` sous-questions. Un seul
  // Précédent/Suivant enchaîne : question suivante dans l'exo courant, puis saut
  // à l'exo suivant (question 1) quand on atteint la dernière question.
  const subTotal = subQuizzes ? subQuizzes.length : 1;
  // Un sous-quiz ne porte que { dsl, label } : il hérite de l'iframeUrl du parent
  // (même URL text2quiz pour tous les sous-quiz, seul le DSL change). Sans ça,
  // src=undefined → text2quiz boot sans URL et crashe (.replace on undefined).
  // ⚠️ subIdx peut dépasser le tableau le temps d'un render quand on change
  // d'activité (l'effet de reset ligne 211 ne court qu'APRÈS) → on clampe sur
  // subQuizzes[0] pour ne pas lire `.iframeUrl` sur undefined.
  const activeSub = subQuizzes ? (subQuizzes[subIdx] ?? subQuizzes[0]) : null;
  const activeQuiz = activeSub
    ? { ...activeSub, iframeUrl: activeSub.iframeUrl || rendered?.iframeUrl }
    : rendered;
  const isFirst = currentIdx === 0 && subIdx === 0;
  const isLast = currentIdx >= total - 1 && subIdx >= subTotal - 1;
  const navPrev = () => {
    if (subQuizzes && subIdx > 0) setSubIdx((i) => i - 1);
    else if (currentIdx > 0) setCurrentIdx((i) => i - 1); // subIdx reset via effect
  };
  const navNext = () => {
    if (subQuizzes && subIdx < subTotal - 1) setSubIdx((i) => i + 1);
    else if (currentIdx < total - 1) setCurrentIdx((i) => i + 1);
  };

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0,
          background: 'rgba(26, 24, 20, 0.55)',
          backdropFilter: 'blur(2px)',
          WebkitBackdropFilter: 'blur(2px)',
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'opacity 240ms var(--ease-out)',
          zIndex: 150,
        }}
      />
      <aside
        role="dialog"
        aria-modal="true"
        style={{
          position: 'fixed', top: 0, right: 0, bottom: 0,
          width: isFullscreen ? '100vw' : 'min(95vw, 960px)',
          background: s.sheetBg,
          boxShadow: 'var(--shadow-xl)',
          transform: isOpen ? 'translateX(0)' : 'translateX(100%)',
          transition: 'transform 280ms var(--ease-out), width 220ms var(--ease-out)',
          zIndex: 160,
          display: 'flex', flexDirection: 'column',
        }}
      >
        {/* Header */}
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '16px 24px', borderBottom: `1px solid ${s.bgDeep}`, background: s.bg,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 28, lineHeight: 1 }}>{mode.emoji}</span>
            <div>
              <div style={{
                fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 500,
                letterSpacing: '-0.01em', color: s.ink, lineHeight: 1,
              }}>
                {mode.label}
              </div>
              <div style={{ fontSize: 12, color: s.ink, opacity: 0.75, marginTop: 4 }}>
                {currentObjective?.title || mode.sub}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 4 }}>
            <button
              onClick={() => setIsFullscreen((v) => !v)}
              aria-label={isFullscreen ? t('contentsheet.fullscreen.exit') : t('contentsheet.fullscreen.enter')}
              title={isFullscreen ? t('contentsheet.fullscreen.exit') : t('contentsheet.fullscreen.enter')}
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer',
                padding: 8, borderRadius: 999, color: s.ink,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <LIcon name={isFullscreen ? "minimize-2" : "maximize-2"} size={18} color="currentColor" />
            </button>
            <button
              onClick={onClose}
              aria-label={t('common.close')}
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer',
                padding: 8, borderRadius: 999, color: s.ink,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <LIcon name="x" size={20} color="currentColor" />
            </button>
          </div>
        </div>

        {/* Nav exos — affichée seulement s'il y a de quoi naviguer :
            plusieurs exercices OU plusieurs questions (sous-quiz). */}
        {(total > 1 || subQuizzes) && (
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            padding: '10px 24px', borderBottom: `1px solid ${s.bgDeep}`,
            fontFamily: 'var(--font-ui)', fontSize: 13, color: s.ink,
          }}>
            <button
              onClick={navPrev}
              disabled={isFirst}
              style={{
                border: 'none', background: 'transparent',
                cursor: isFirst ? 'not-allowed' : 'pointer',
                opacity: isFirst ? 0.4 : 1, color: s.ink, padding: '6px 10px', borderRadius: 6,
                display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600,
              }}
            >
              <LIcon name="arrow-left" size={14} color="currentColor" /> {t('common.previous')}
            </button>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {total > 1 && (
                <span style={{ fontFamily: 'var(--font-mono)', opacity: 0.8 }}>
                  {t('activity.counter', { current: currentIdx + 1, total })}
                </span>
              )}
              {subQuizzes && (
                <span style={{ fontSize: 11, opacity: 0.6 }}>{total > 1 ? '· ' : ''}{t('activity.question', { current: subIdx + 1, total: subTotal })}</span>
              )}
            </div>
            <button
              onClick={navNext}
              disabled={isLast}
              style={{
                border: 'none', background: 'transparent',
                cursor: isLast ? 'not-allowed' : 'pointer',
                opacity: isLast ? 0.4 : 1, color: s.ink, padding: '6px 10px', borderRadius: 6,
                display: 'inline-flex', alignItems: 'center', gap: 4, fontWeight: 600,
              }}
            >
              {t('common.next')} <LIcon name="arrow-right" size={14} color="currentColor" />
            </button>
          </div>
        )}

        {/* Body : iframe ou état */}
        <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
          {loading && (
            <Loader variant="dots" size={32} color={s.accent} label={t('activity.loading')} />
          )}
          {error && (
            <p style={{ textAlign: 'center', color: '#B00020', padding: 48 }}>❌ {error}</p>
          )}
          {!loading && !error && total === 0 && (
            <div style={{ textAlign: 'center', color: s.ink, padding: 48 }}>
              <p style={{ fontSize: 18, fontFamily: 'var(--font-display)', fontStyle: 'italic', opacity: 0.8 }}>
                {t('activity.empty', { verb: mode.verbAction || t(`bloom.${mode.id}.verbAction`) })}
              </p>
            </div>
          )}
          {!loading && !error && cur && !rendered && (
            <Loader variant="dots" size={32} color={s.accent} label={t('activity.generating')} />
          )}
          {!loading && activeQuiz?.native?.type === 'open_exercise' && (
            <OpenExerciseView
              questions={activeQuiz.native.questions}
              accent={s.accent}
              onResult={(d) => captureResult({
                correct: d.correct,
                total: d.total,
                isCorrect: typeof d.success === 'boolean'
                  ? d.success
                  : (d.total > 0 ? d.correct / d.total >= 0.8 : null),
                rawData: d,
              })}
            />
          )}
          {!loading && activeQuiz && activeQuiz.iframeUrl && (
            // `key` lié au DSL : à chaque exercice (nouveau DSL), React remonte
            // une iframe NEUVE → app text2quiz repartie de zéro, donc cases
            // cochées / inputs réinitialisés. Sans ça l'iframe est réutilisée
            // (même src + postMessage) et son état interne persiste.
            <QuizIframe
              key={activeQuiz.dsl || activeQuiz.iframeUrl || `${currentIdx}-${subIdx}`}
              rendered={activeQuiz}
              title={t('activity.exerciseAriaTitle', { n: currentIdx + 1 })}
            />
          )}
        </div>
      </aside>

      {/* Toast coach : feedback immédiat par exo (zIndex 240 > sheet) */}
      {feedbackMsg && (
        <CoachBubble msg={feedbackMsg} onDismiss={() => setFeedbackMsg(null)} />
      )}
    </>
  );
}

// QuizIframe : iframe text2quiz avec handshake postMessage.
// Le parent écoute `sara-quiz-ready` envoyé par text2quiz au boot, puis envoie
// le DSL via postMessage. Fallback : push direct sur onLoad si le ready a déjà
// été émis avant le mount du listener parent (rare mais possible).
function QuizIframe({ rendered, title }) {
  const iframeRef = useRef(null);
  const sentRef = useRef(false);

  function sendDsl() {
    const win = iframeRef.current?.contentWindow;
    if (!win || !rendered?.dsl) return;
    try {
      win.postMessage({ type: 'sara-quiz-dsl', dsl: rendered.dsl }, '*');
      sentRef.current = true;
    } catch (_) { /* ignore */ }
  }

  // À chaque nouveau DSL (changement de sous-quiz dans P8), on re-pousse via
  // postMessage. L'iframe garde la même `src`, donc onLoad ne se redéclenche
  // pas — sans ce push, text2quiz resterait bloqué sur le 1er sous-quiz.
  useEffect(() => {
    sentRef.current = false;
    // Push direct si contentWindow est déjà disponible (cas pagination).
    if (iframeRef.current?.contentWindow && rendered?.dsl) {
      sendDsl();
    }
    const onMsg = (ev) => {
      if (ev?.data?.type === 'sara-quiz-ready' && ev.source === iframeRef.current?.contentWindow) {
        sendDsl();
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [rendered?.dsl]);

  return (
    <iframe
      ref={iframeRef}
      src={rendered.iframeUrl}
      title={title}
      style={{ flex: 1, width: '100%', border: 'none', background: 'white' }}
      onLoad={() => { sentRef.current = false; sendDsl(); }}
    />
  );
}

export default ActivitySheet;
