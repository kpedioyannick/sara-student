import React, { useEffect, useState } from 'react';
import { LIcon, Loader } from '../lib/components';
import { fetchRender, triggerGenerate, recordExercise, getCurrentUser } from '../lib/api';
import { useTranslation, intlLocale } from '../lib/i18n';
import { recordActiveDay } from '../lib/coachState';

// Right-side sheet pour les contenus "course" (mindmap, video, interactive_video).
// Reçoit le moduleType + l'activityId (extras.{mindmap,video,interactive_video}).
// Affiche selon le type :
//  - mindmap → markdown rendu via markmap-view (lib ajoutée si besoin)
//              + bouton ▶️ pour lire la description en TTS
//  - video → <video controls>
//  - interactive_video → iframe H5P

function getTypeMeta(t) {
  return {
    mindmap:           { emoji: '🧠', label: t('content.mindmap.label'),          accent: '#0E9F6E', bg: '#E6FAF1' },
    video:             { emoji: '🎬', label: t('content.video.label'),            accent: '#E07A36', bg: '#FFF1E7' },
    interactive_video: { emoji: '🎯', label: t('content.interactiveVideo.label'), accent: '#7A4FCB', bg: '#EFE9FB' },
    video_course:             { emoji: '🎞️', label: t('content.videoCourse.label'),            accent: '#E08A36', bg: '#FFF1E7' },
    interactive_video_course: { emoji: '✨', label: t('content.interactiveVideoCourse.label'), accent: '#8458D0', bg: '#EFE9FB' },
    exam:                     { emoji: '📝', label: t('exam.objective.label'), accent: '#C2410C', bg: '#FBEFE7' },
    chapter_exam:             { emoji: '📝', label: t('exam.chapter.label'),   accent: '#C2410C', bg: '#FBEFE7' },
  };
}

// Examens : génération LLM fraîche à chaque ouverture (cf. load()).
const EXAM_TYPES = ['exam', 'chapter_exam'];

const POLL_INTERVAL_MS = 5000;

function ContentSheet({ moduleType, activityId, currentObjective, currentSubject, currentThread, isOpen, onClose }) {
  const { t, lang } = useTranslation();
  const TYPE_META = getTypeMeta(t);
  const [rendered, setRendered] = useState(null);
  const [error, setError] = useState(null);
  const [pollTick, setPollTick] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);

  // Reset à l'ouverture
  useEffect(() => {
    if (!isOpen) return;
    setRendered(null);
    setError(null);
    setPollTick(0);
  }, [isOpen, moduleType, activityId]);

  // Charge le contenu via /render (avec /generate si pas encore de content
  // sauf pour interactive_video qui n'a pas de content LLM)
  useEffect(() => {
    if (!isOpen || !activityId) return;
    let cancel = false;
    async function load() {
      try {
        // Examen : on régénère le contenu (LLM → H5P book) à CHAQUE ouverture
        // (force=true) → questions fraîches, URL H5P réécrite dans content.
        if (EXAM_TYPES.includes(moduleType)) {
          await triggerGenerate(activityId, true);
        }
        // 1ʳᵉ visite : si moduleType nécessite un /generate (mindmap, video) et pas encore de content
        // On tente direct /render. Si 409 → /generate puis re-render.
        let r;
        try {
          r = await fetchRender(activityId);
        } catch (e) {
          if (/409/.test(e.message)) {
            await triggerGenerate(activityId);
            r = await fetchRender(activityId);
          } else throw e;
        }
        if (cancel) return;
        setRendered(r);
        // Si video pending → poll
        if (r?.status === 'pending') {
          setTimeout(() => setPollTick((t) => t + 1), POLL_INTERVAL_MS);
        }
      } catch (e) {
        if (!cancel) setError(e.message);
      }
    }
    load();
    return () => { cancel = true; };
  }, [isOpen, activityId, pollTick]);

  // Escape + scroll lock
  useEffect(() => {
    if (!isOpen) return;
    const handler = (e) => { if (e.key === 'Escape') stopAndClose(); };
    window.addEventListener('keydown', handler);
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', handler);
      document.body.style.overflow = '';
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // Capture du résultat pour la vidéo interactive (H5P). Le player émet des
  // statements xAPI 'answered' par interaction interne + un 'completed' global :
  // on ne garde que le 'completed' (score agrégé de la vidéo). Réussi = ≥ 80 %.
  useEffect(() => {
    if (!isOpen || !['interactive_video', 'interactive_video_course', 'exam', 'chapter_exam'].includes(moduleType) || !activityId) return;
    function onMessage(e) {
      if (e.origin !== 'https://h5p.sara.education') return;
      let d = e.data;
      if (typeof d === 'string') { try { d = JSON.parse(d); } catch { return; } }
      if (!d || d.type !== 'xAPI' || !/completed/.test(d.verbId || '')) return;

      const correct = Number(d.raw ?? 0) || 0;
      const total = Number(d.max ?? 0) || 0;
      const isCorrect = total > 0
        ? (correct / total) >= 0.8
        : (typeof d.success === 'boolean' ? d.success : null);

      const user = getCurrentUser();
      const userId = user?.id;
      const objId = currentObjective?.id;
      if (!userId || !currentThread?.id || !objId) return;

      recordExercise({
        userId,
        deviceId: `u${userId}`,
        workspaceId: currentSubject?.id || 0,
        threadId: currentThread.id,
        threadObjectiveId: objId,
        activityId,
        objectiveTitle: currentObjective?.title || '',
        statement: currentObjective?.title || '',
        subchapter: currentThread?.name || '',
        questionType: moduleType,
        correct,
        total,
        isCorrect,
        response: JSON.stringify(d),
      }).catch(() => {});
      recordActiveDay();
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [isOpen, moduleType, activityId, currentObjective, currentSubject, currentThread]);

  function stopAndClose() {
    try { window.speechSynthesis?.cancel(); } catch (_) {}
    onClose?.();
  }

  function speakDescription() {
    if (!rendered?.description) return;
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(rendered.description);
      u.lang = intlLocale(lang);
      u.rate = 0.95;
      window.speechSynthesis.speak(u);
    } catch (_) {}
  }

  if (!moduleType) return null;
  const meta = TYPE_META[moduleType] || { emoji: '📚', label: moduleType, accent: '#1B3A6E', bg: '#EEF1F8' };

  return (
    <>
      <div
        onClick={stopAndClose}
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
          background: 'var(--paper)',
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
          padding: '16px 24px', borderBottom: '1px solid var(--line)', background: meta.bg,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <span style={{ fontSize: 28, lineHeight: 1 }}>{meta.emoji}</span>
            <div>
              <div style={{
                fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 500,
                letterSpacing: '-0.01em', color: 'var(--ink-900)', lineHeight: 1,
              }}>
                {meta.label}
              </div>
              <div style={{ fontSize: 12, color: 'var(--ink-500)', marginTop: 4 }}>
                {currentObjective?.title || ''}
              </div>
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {/* TTS pour mindmap uniquement */}
            {moduleType === 'mindmap' && rendered?.description && (
              <button
                onClick={speakDescription}
                title={t('contentsheet.mindmap.listenTitle')}
                style={{
                  border: 'none', background: meta.accent, color: 'white',
                  borderRadius: 999, padding: '6px 14px', cursor: 'pointer',
                  fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                {t('contentsheet.mindmap.listen')}
              </button>
            )}
            <button
              onClick={() => setIsFullscreen((v) => !v)}
              aria-label={isFullscreen ? t('contentsheet.fullscreen.exit') : t('contentsheet.fullscreen.enter')}
              title={isFullscreen ? t('contentsheet.fullscreen.exit') : t('contentsheet.fullscreen.enter')}
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer',
                padding: 8, borderRadius: 999, color: 'var(--ink-700)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <LIcon name={isFullscreen ? "minimize-2" : "maximize-2"} size={18} color="currentColor" />
            </button>
            <button
              onClick={stopAndClose}
              aria-label={t('common.close')}
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer',
                padding: 8, borderRadius: 999, color: 'var(--ink-700)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              }}
            >
              <LIcon name="x" size={20} color="currentColor" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: 'auto', padding: 24 }}>
          {error && (
            <p style={{ textAlign: 'center', color: '#B00020', padding: 24 }}>❌ {error}</p>
          )}
          {!error && !rendered && (
            <Loader variant="dots" size={32} label={t('common.loading')} />
          )}
          {!error && rendered && (
            <ContentBody moduleType={moduleType} rendered={rendered} />
          )}
        </div>
      </aside>
    </>
  );
}

// ── Affichage par type ─────────────────────────────────────────────────
function ContentBody({ moduleType, rendered }) {
  const { t } = useTranslation();
  if (moduleType === 'mindmap') {
    return <MindmapBody markdown={rendered.markdown} description={rendered.description} />;
  }
  if (moduleType === 'video' || moduleType === 'video_course') {
    if (rendered.status === 'pending') {
      return (
        <div style={{ textAlign: 'center', padding: '48px 32px' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>🎬</div>
          <p style={{ fontFamily: 'var(--font-display)', fontSize: 22, color: 'var(--ink-900)', margin: '0 0 8px' }}>
            {t('contentsheet.video.pending.title')}
          </p>
          <Loader variant="bar" size={32} center={false} />
          <p style={{ color: 'var(--ink-500)', fontSize: 14, marginTop: 16 }}>
            {t('contentsheet.video.pending.subtitle')}
          </p>
        </div>
      );
    }
    if (rendered.status === 'error') {
      return <p style={{ color: '#B00020', textAlign: 'center' }}>❌ {rendered.error}</p>;
    }
    if (rendered.videoUrl) {
      return (
        <video
          controls
          src={rendered.videoUrl}
          style={{ width: '100%', maxHeight: '70vh', borderRadius: 'var(--r-md)', background: 'black' }}
          playsInline
        />
      );
    }
    return null;
  }
  if (['interactive_video', 'interactive_video_course', 'exam', 'chapter_exam'].includes(moduleType)) {
    if (!rendered.iframeUrl) return <p>{t('contentsheet.noIframe')}</p>;
    return (
      <iframe
        src={rendered.iframeUrl}
        title={t('contentsheet.iframeTitle')}
        style={{ width: '100%', height: '70vh', border: 'none', background: 'white', borderRadius: 'var(--r-md)' }}
        allowFullScreen
      />
    );
  }
  return <p>{t('contentsheet.notSupported', { type: moduleType })}</p>;
}

// ── Mindmap : render markmap-view + description ────────────────────────
function MindmapBody({ markdown, description }) {
  const ref = React.useRef(null);
  useEffect(() => {
    if (!ref.current || !markdown) return;
    let cancelled = false;
    async function render() {
      const [{ Transformer }, { Markmap }] = await Promise.all([
        import('markmap-lib'),
        import('markmap-view'),
      ]);
      if (cancelled) return;
      ref.current.innerHTML = '';
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.setAttribute('width', String(ref.current.clientWidth || 800));
      svg.setAttribute('height', '440');
      svg.style.width = '100%';
      svg.style.height = '100%';
      ref.current.appendChild(svg);
      const { root } = new Transformer().transform(markdown);
      Markmap.create(svg, null, root);
    }
    render();
    return () => { cancelled = true; };
  }, [markdown]);

  return (
    <div>
      <div ref={ref} style={{ width: '100%', height: 440, borderRadius: 'var(--r-md)', background: 'var(--surface)', border: '1px solid var(--line)' }} />
      {description && (
        <div style={{
          marginTop: 18, padding: '16px 20px', background: 'var(--surface)',
          border: '1px solid var(--line)', borderRadius: 'var(--r-md)',
          fontFamily: 'var(--font-ui)', fontSize: 14, lineHeight: 1.6, color: 'var(--ink-700)',
        }}>
          {description}
        </div>
      )}
    </div>
  );
}

export default ContentSheet;
