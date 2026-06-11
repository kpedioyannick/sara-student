import React, { useEffect, useState } from 'react';
import { LIcon, Loader } from '../lib/components';
import { fetchRender, triggerGenerate, recordExercise, getCurrentUser } from '../lib/api';
import { useTranslation, intlLocale } from '../lib/i18n';
import { recordActiveDay } from '../lib/coachState';
import { MindMapCards } from '@shared/MindMapCards';
import AnnaleView from './AnnaleView';

// Right-side sheet pour les contenus "course" (mindmap, video_course, example).
// Reçoit le moduleType + l'activityId (extras.{mindmap,video_course,example}).
// Affiche selon le type :
//  - mindmap → markdown converti en source Mermaid puis rendu via mermaid 11
//              + bouton ▶️ pour lire la description en TTS
//  - video_course → <video controls>
//  - example → carousel d'exemples

function getTypeMeta(t) {
  return {
    mindmap:           { emoji: '🧠', label: t('content.mindmap.label'),          accent: '#0E9F6E', bg: '#E6FAF1' },
    video_course:      { emoji: '🎬', label: t('content.videoCourse.label'),      accent: '#E07A36', bg: '#FFF1E7' },
    exam:                     { emoji: '📝', label: t('exam.objective.label'), accent: '#C2410C', bg: '#FBEFE7' },
    chapter_exam:             { emoji: '📝', label: t('exam.chapter.label'),   accent: '#C2410C', bg: '#FBEFE7' },
    example:                  { emoji: '📚', label: t('content.example.label'), accent: '#D49B00', bg: '#FFF8E1' },
    annale:                   { emoji: '📄', label: t('content.annale.label'),  accent: '#C2410C', bg: '#FBEFE7' },
  };
}

// Examens : génération LLM fraîche à chaque ouverture (cf. load()).
const EXAM_TYPES = ['exam', 'chapter_exam'];

const POLL_INTERVAL_MS = 5000;

function ContentSheet({ moduleType, activityId, annaleItems = null, sessionLabel = '', currentObjective, currentSubject, currentThread, isOpen, onClose }) {
  const fallbackRoot = currentObjective?.title || currentThread?.name || '';
  const { t, lang } = useTranslation();
  const TYPE_META = getTypeMeta(t);
  const [rendered, setRendered] = useState(null);
  const [error, setError] = useState(null);
  const [pollTick, setPollTick] = useState(0);
  const [isFullscreen, setIsFullscreen] = useState(false);
  // Mode "annale complète" : une session = N exos parcourus en pagination.
  // annaleItems = [{ activityId, exo, theme }] triés. L'activityId effectif suit l'index.
  const [annaleIdx, setAnnaleIdx] = useState(0);
  // Annale lancée depuis le chapitre (ChapterSheet) → annaleItems fourni, quel que
  // soit le nombre d'exos. Le score est alors rattaché au CHAPITRE, pas à un objectif.
  const isThreadAnnale = moduleType === 'annale' && Array.isArray(annaleItems) && annaleItems.length > 0;
  const annaleSession = isThreadAnnale && annaleItems.length > 1 ? annaleItems : null;
  const effectiveActivityId = annaleSession ? (annaleSession[annaleIdx]?.activityId ?? activityId) : activityId;

  // Nouvelle session/contenu ouvert → on repart au 1ᵉʳ exo.
  useEffect(() => { setAnnaleIdx(0); }, [isOpen, activityId, annaleItems]);

  // Reset à l'ouverture / au changement d'exo dans la session
  useEffect(() => {
    if (!isOpen) return;
    setRendered(null);
    setError(null);
    setPollTick(0);
  }, [isOpen, moduleType, effectiveActivityId]);

  // Charge le contenu via /render (avec /generate si pas encore de content)
  useEffect(() => {
    if (!isOpen || !effectiveActivityId) return;
    let cancel = false;
    async function load() {
      try {
        // Examen : on régénère le contenu (LLM → H5P book) à CHAQUE ouverture
        // (force=true) → questions fraîches, URL H5P réécrite dans content.
        if (EXAM_TYPES.includes(moduleType)) {
          await triggerGenerate(effectiveActivityId, true);
        }
        // 1ʳᵉ visite : si moduleType nécessite un /generate (mindmap, video_course) et pas encore de content
        // On tente direct /render. Si 409 → /generate puis re-render.
        let r;
        try {
          r = await fetchRender(effectiveActivityId);
        } catch (e) {
          if (/409/.test(e.message)) {
            await triggerGenerate(effectiveActivityId);
            r = await fetchRender(effectiveActivityId);
          } else throw e;
        }
        if (cancel) return;
        setRendered(r);
        // Si video_course pending → poll
        if (r?.status === 'pending') {
          setTimeout(() => setPollTick((t) => t + 1), POLL_INTERVAL_MS);
        }
      } catch (e) {
        if (!cancel) setError(e.message);
      }
    }
    load();
    return () => { cancel = true; };
  }, [isOpen, effectiveActivityId, pollTick]);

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
    if (!isOpen || !['exam', 'chapter_exam'].includes(moduleType) || !activityId) return;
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

  const [speaking, setSpeaking] = useState(false);

  function stopAndClose() {
    try { window.speechSynthesis?.cancel(); } catch (_) {}
    setSpeaking(false);
    onClose?.();
  }

  // Toggle TTS : 1er clic = lit, 2e clic = stop. `onend`/`onerror` réalignent
  // l'état si la lecture finit toute seule.
  function speakDescription() {
    if (!rendered?.description) return;
    try {
      if (speaking) {
        window.speechSynthesis.cancel();
        setSpeaking(false);
        return;
      }
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(rendered.description);
      u.lang = intlLocale(lang);
      u.rate = 0.95;
      u.onend = () => setSpeaking(false);
      u.onerror = () => setSpeaking(false);
      window.speechSynthesis.speak(u);
      setSpeaking(true);
    } catch (_) {
      setSpeaking(false);
    }
  }

  if (!moduleType) return null;
  const meta = TYPE_META[moduleType] || { emoji: '📚', label: moduleType, accent: '#1B3A6E', bg: '#EEF1F8' };

  // Annale → l'en-tête porte la PROVENANCE (titre), le sous-titre porte l'exo
  // courant + les flèches de navigation (fusionnées depuis l'ancienne barre nav).
  const annaleCur = moduleType === 'annale'
    ? (annaleSession ? annaleSession[annaleIdx] : (rendered?.annale || null))
    : null;
  const annaleProvenance = sessionLabel
    || (rendered?.annale?.label ? rendered.annale.label.split('—')[0].trim() : '')
    || meta.label;
  const annaleExoDesc = (rendered?.annale?.label && rendered.annale.label.includes('—'))
    ? rendered.annale.label.split('—').slice(1).join('—').trim()
    : (annaleCur?.theme || '');

  // Capture du score d'une annale (même pipeline user_exercises que les exercices).
  // threadObjectiveId = l'objectif de la fiche d'où l'annale est ouverte (peut être null).
  function recordAnnaleResult({ correct, total, isCorrect, rawData }) {
    const user = getCurrentUser();
    const userId = user?.id;
    if (!userId || !currentSubject?.id || !currentThread?.id || !effectiveActivityId) return;
    recordExercise({
      userId,
      deviceId: `u${userId}`,
      workspaceId: currentSubject.id,
      threadId: currentThread.id,
      // Annale chapitre → pas d'objectif (évite de rattacher le score à l'objectif
      // courant, arbitraire). Annale per-objectif (FicheView) → objectif courant.
      threadObjectiveId: isThreadAnnale ? null : (currentObjective?.id ?? null),
      activityId: effectiveActivityId,
      objectiveTitle: currentObjective?.title || '',
      statement: rendered?.annale?.label || currentObjective?.title || '',
      subchapter: currentThread?.name || '',
      questionType: 'annale',
      correct, total, isCorrect,
      response: JSON.stringify(rawData ?? { correct, total }),
    }).catch(() => {});
    recordActiveDay();
  }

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
          padding: '12px 22px', borderBottom: '1px solid var(--line)', background: meta.bg,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span style={{ fontSize: 22, lineHeight: 1 }}>{meta.emoji}</span>
            <div style={{ minWidth: 0 }}>
              <div style={{
                fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 500,
                letterSpacing: '-0.01em', color: 'var(--ink-900)', lineHeight: 1.1,
                whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
              }}>
                {moduleType === 'annale' ? annaleProvenance : (currentObjective?.title || meta.label)}
              </div>
              {moduleType === 'annale' && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 4 }}>
                  {annaleSession && (
                    <button
                      onClick={() => setAnnaleIdx((i) => Math.max(0, i - 1))}
                      disabled={annaleIdx === 0}
                      aria-label={t('common.previous')}
                      style={{
                        border: 'none', background: 'transparent', padding: 0, lineHeight: 0,
                        cursor: annaleIdx === 0 ? 'not-allowed' : 'pointer',
                        opacity: annaleIdx === 0 ? 0.35 : 1, color: 'var(--ink-700)',
                        display: 'inline-flex', alignItems: 'center',
                      }}
                    >
                      <LIcon name="chevron-left" size={16} color="currentColor" />
                    </button>
                  )}
                  <span style={{ fontSize: 12, color: 'var(--ink-500)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    {annaleSession
                      ? t('annale.exoCounter', { current: annaleCur?.exo ?? annaleIdx + 1, total: annaleSession.length })
                      : (annaleCur?.exo != null ? `Exercice ${annaleCur.exo}` : '')}
                    {annaleSession
                      ? (annaleCur?.theme ? ` · ${annaleCur.theme}` : '')
                      : (annaleExoDesc ? ` · ${annaleExoDesc}` : '')}
                  </span>
                  {annaleSession && (
                    <button
                      onClick={() => setAnnaleIdx((i) => Math.min(annaleSession.length - 1, i + 1))}
                      disabled={annaleIdx >= annaleSession.length - 1}
                      aria-label={t('common.next')}
                      style={{
                        border: 'none', background: 'transparent', padding: 0, lineHeight: 0,
                        cursor: annaleIdx >= annaleSession.length - 1 ? 'not-allowed' : 'pointer',
                        opacity: annaleIdx >= annaleSession.length - 1 ? 0.35 : 1, color: 'var(--ink-700)',
                        display: 'inline-flex', alignItems: 'center',
                      }}
                    >
                      <LIcon name="chevron-right" size={16} color="currentColor" />
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {/* TTS pour mindmap uniquement */}
            {moduleType === 'mindmap' && rendered?.description && (
              <button
                onClick={speakDescription}
                title={speaking ? t('contentsheet.mindmap.stopTitle') || 'Arrêter' : t('contentsheet.mindmap.listenTitle')}
                style={{
                  border: 'none', background: meta.accent, color: 'white',
                  borderRadius: 999, padding: '6px 14px', cursor: 'pointer',
                  fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600,
                  display: 'inline-flex', alignItems: 'center', gap: 6,
                }}
              >
                {speaking ? `⏸ ${t('common.stop') || 'Stop'}` : t('contentsheet.mindmap.listen')}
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

        {/* Body — annale : padding réduit pour laisser le PDF dominer */}
        <div style={{ flex: 1, overflow: 'auto', padding: moduleType === 'annale' ? '12px 16px' : 24 }}>
          {error && (
            <p style={{ textAlign: 'center', color: '#B00020', padding: 24 }}>❌ {error}</p>
          )}
          {!error && !rendered && (
            <Loader variant="dots" size={32} label={t('common.loading')} />
          )}
          {!error && rendered && (
            <ContentBody moduleType={moduleType} rendered={rendered} fallbackRoot={fallbackRoot} onAnnaleResult={recordAnnaleResult} />
          )}
        </div>
      </aside>
    </>
  );
}

// ── Affichage par type ─────────────────────────────────────────────────
function ContentBody({ moduleType, rendered, fallbackRoot, onAnnaleResult }) {
  const { t } = useTranslation();
  if (moduleType === 'annale') {
    if (!rendered.annale) return <p>{t('contentsheet.notSupported', { type: moduleType })}</p>;
    return (
      <AnnaleView
        annale={rendered.annale}
        activityId={rendered.activityId}
        onResult={onAnnaleResult}
      />
    );
  }
  if (moduleType === 'mindmap') {
    return (
      <MindmapBody
        markdown={rendered.markdown}
        description={rendered.description}
        video={rendered.video || null}
        fallbackRoot={fallbackRoot}
      />
    );
  }
  if (moduleType === 'example') {
    return (
      <ExampleBody
        examples={rendered.examples || []}
        video={rendered.video || null}
      />
    );
  }
  if (moduleType === 'video_course') {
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
      // Auto-seek si segments présents : démarrer au début du segment "course"
      // par défaut (ou highlightSegment fourni).
      const segs = Array.isArray(rendered.segments) ? rendered.segments : null;
      const seekKind = rendered.highlightSegment || 'course';
      const seekTo = segs?.find((s) => s.kind === seekKind)?.startSec || 0;
      return <SaraVideoPlayer src={rendered.videoUrl} seekToSec={seekTo} />;
    }
    return null;
  }
  if (['exam', 'chapter_exam'].includes(moduleType)) {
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

// ── Player vidéo avec auto-seek si segments fournis ────────────────────
function SaraVideoPlayer({ src, seekToSec = 0 }) {
  const ref = React.useRef(null);
  const handleLoaded = React.useCallback(() => {
    if (ref.current && seekToSec > 0) {
      try { ref.current.currentTime = seekToSec; } catch {}
    }
  }, [seekToSec]);
  return (
    <video
      ref={ref}
      controls
      src={src}
      onLoadedMetadata={handleLoaded}
      style={{ width: '100%', maxHeight: '70vh', borderRadius: 'var(--r-md)', background: 'black' }}
      playsInline
    />
  );
}

// ── Bouton "voir cette section en vidéo" affiché sous MindmapBody/ExampleBody
function VideoLinkButton({ video, label }) {
  const [open, setOpen] = useState(false);
  if (!video?.url) return null;
  return (
    <div style={{ marginTop: 16 }}>
      {!open ? (
        <button
          onClick={() => setOpen(true)}
          style={{
            display: 'inline-flex', alignItems: 'center', gap: 8,
            background: 'var(--ink-900)', color: 'white', border: 'none',
            borderRadius: 'var(--r-md)', padding: '10px 16px',
            fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 14,
            cursor: 'pointer',
          }}
        >
          🎬 {label}
        </button>
      ) : (
        <SaraVideoPlayer src={video.url} seekToSec={video.seekToSec || 0} />
      )}
    </div>
  );
}

// ── Mindmap : render mermaid + description ─────────────────────────────
// On accepte les sources LLM en markdown markmap (`#`/`##`/`###`) — le
// converter markdownToMermaidMindmap les traduit en syntaxe Mermaid native.
// Si la source ressemble déjà à du Mermaid (`mindmap\n  root((…))`), elle est
// passée telle quelle.
// Canvas logique du mindmap (paysage) — MÊME composant MindMapCards que les
// vidéos. On le rend à taille fixe puis on le scale pour tenir dans le conteneur
// (parité visuelle exacte avec la vidéo, juste réduite).
const MINDMAP_W = 1280, MINDMAP_H = 760;

function MindmapBody({ markdown, description, video, fallbackRoot = '' }) {
  const boxRef = React.useRef(null);
  const [boxW, setBoxW] = useState(0);
  // Zoom manuel : on scale le canvas logique (fit-to-width × zoom utilisateur).
  const ZOOM_MIN = 0.5, ZOOM_MAX = 3, ZOOM_STEP = 0.2;
  const [zoom, setZoom] = useState(1);
  const clampZoom = (z) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(z * 100) / 100));
  const zoomIn = () => setZoom((z) => clampZoom(z + ZOOM_STEP));
  const zoomOut = () => setZoom((z) => clampZoom(z - ZOOM_STEP));
  const zoomReset = () => setZoom(1);
  const zoomBtn = (disabled) => ({
    width: 34, height: 34, display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
    borderRadius: 'var(--r-md)', background: 'var(--surface)', color: 'var(--ink-900)',
    border: '1px solid var(--line-strong)', cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.45 : 1, fontFamily: 'var(--font-ui)', fontWeight: 700, fontSize: 18,
    lineHeight: 1, padding: 0, boxShadow: '0 1px 3px rgba(0,0,0,0.08)',
  });
  // Largeur du conteneur → fit-scale (canvas logique réduit pour rentrer).
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const update = () => setBoxW(el.clientWidth);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const fit = boxW ? boxW / MINDMAP_W : 0.5;
  const scale = fit * zoom;

  return (
    <div>
      <div ref={boxRef} style={{ position: 'relative', width: '100%', height: 440, borderRadius: 'var(--r-md)', background: '#F0EAD9', border: '1px solid var(--line)', overflow: 'auto' }}>
        <div style={{ width: MINDMAP_W * scale, height: MINDMAP_H * scale, margin: '0 auto', transition: 'all 0.15s ease' }}>
          <div style={{ width: MINDMAP_W, height: MINDMAP_H, transform: `scale(${scale})`, transformOrigin: 'top left' }}>
            {markdown ? (
              <MindMapCards
                markdown={markdown}
                title={fallbackRoot || 'Carte mentale'}
                width={MINDMAP_W}
                height={MINDMAP_H}
                t={Infinity}
              />
            ) : null}
          </div>
        </div>
        <div style={{ position: 'absolute', top: 10, right: 10, display: 'flex', flexDirection: 'column', gap: 6, zIndex: 2 }}>
          <button type="button" onClick={zoomIn} disabled={zoom >= ZOOM_MAX} style={zoomBtn(zoom >= ZOOM_MAX)} title="Zoomer" aria-label="Zoomer">+</button>
          <button type="button" onClick={zoomReset} disabled={zoom === 1} style={{ ...zoomBtn(zoom === 1), fontSize: 13, fontWeight: 600 }} title="Réinitialiser le zoom" aria-label="Réinitialiser le zoom">{Math.round(zoom * 100)}%</button>
          <button type="button" onClick={zoomOut} disabled={zoom <= ZOOM_MIN} style={zoomBtn(zoom <= ZOOM_MIN)} title="Dézoomer" aria-label="Dézoomer">−</button>
        </div>
      </div>
      {description && (
        <div style={{
          marginTop: 18, padding: '16px 20px', background: 'var(--surface)',
          border: '1px solid var(--line)', borderRadius: 'var(--r-md)',
          fontFamily: 'var(--font-ui)', fontSize: 14, lineHeight: 1.6, color: 'var(--ink-700)',
        }}>
          {description}
        </div>
      )}
      <VideoLinkButton video={video} label="Voir cette carte mentale en vidéo" />
    </div>
  );
}

// ── Example : exemples mini-exercices (énoncé + correction en markdown) ──
// Pagination : un exemple à la fois, navigation par flèches + indicateur.
// P21 : correction masquée par défaut, révélée au clic ("Voir la correction").
function ExampleBody({ examples, video }) {
  const [idx, setIdx] = useState(0);
  const [showCorrection, setShowCorrection] = useState(false);
  const safeExamples = Array.isArray(examples) ? examples : [];
  const count = safeExamples.length;

  // Si la liste change OU on change d'exemple, on remet pagination + correction masquée.
  useEffect(() => { setIdx(0); setShowCorrection(false); }, [examples]);
  useEffect(() => { setShowCorrection(false); }, [idx]);

  const current = safeExamples[idx];

  // Markdown rendu : énoncé seul ; correction ajoutée seulement si révélée.
  const merged = React.useMemo(() => {
    if (!current) return '';
    const stmt = current.statement ? `**Énoncé.**\n\n${current.statement}\n\n` : '';
    const corr = showCorrection && current.correction
      ? `**Correction.**\n\n${current.correction}\n`
      : '';
    return stmt + corr;
  }, [current, showCorrection]);

  const [html, setHtml] = useState('');
  useEffect(() => {
    if (!merged) { setHtml(''); return; }
    let cancelled = false;
    (async () => {
      const [{ marked }, DOMPurifyMod, katexMod] = await Promise.all([
        import('marked'),
        import('dompurify'),
        import('katex'),
      ]);
      if (cancelled) return;
      const DOMPurify = DOMPurifyMod.default || DOMPurifyMod;
      const katex = katexMod.default || katexMod;
      const store = [];
      const stash = (h) => { const tok = `@@KMATH${store.length}@@`; store.push(h); return tok; };
      const renderKatex = (tex, display) => {
        try { return katex.renderToString(tex.trim(), { displayMode: display, throwOnError: false, output: 'html' }); }
        catch (_) { return display ? `$$${tex}$$` : `\\(${tex}\\)`; }
      };
      const protectedMd = String(merged)
        .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => stash(renderKatex(t, true)))
        .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => stash(renderKatex(t, true)))
        .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => stash(renderKatex(t, false)));
      const raw = marked.parse(protectedMd, { breaks: true, gfm: true })
        .replace(/@@KMATH(\d+)@@/g, (_, i) => store[Number(i)] ?? '');
      setHtml(DOMPurify.sanitize(raw));
    })();
    return () => { cancelled = true; };
  }, [merged]);

  if (count === 0) {
    return (
      <div style={{ padding: '40px 20px', textAlign: 'center', color: 'var(--ink-500)' }}>
        Aucun exemple disponible.
      </div>
    );
  }

  const navBtn = (disabled) => ({
    display: 'inline-flex', alignItems: 'center', gap: 6,
    padding: '7px 12px', borderRadius: 'var(--r-md)',
    background: 'var(--surface)', color: 'var(--ink-900)',
    border: '1px solid var(--line-strong)',
    cursor: disabled ? 'not-allowed' : 'pointer',
    opacity: disabled ? 0.5 : 1,
    fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13,
  });

  return (
    <div>
      {count > 1 && (
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          gap: 12, marginBottom: 12,
        }}>
          <button onClick={() => setIdx((i) => Math.max(0, i - 1))} disabled={idx === 0} style={navBtn(idx === 0)}>
            <LIcon name="arrow-left" size={14} /> Précédent
          </button>
          <div style={{
            fontFamily: 'var(--font-display)', fontSize: 14, fontWeight: 500,
            color: 'var(--ink-700)',
          }}>
            Exemple {idx + 1} / {count}
          </div>
          <button onClick={() => setIdx((i) => Math.min(count - 1, i + 1))} disabled={idx === count - 1} style={navBtn(idx === count - 1)}>
            Suivant <LIcon name="arrow-right" size={14} />
          </button>
        </div>
      )}
      <div
        className="fiche-md"
        style={{
          padding: '20px 24px',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-md)',
          fontFamily: 'var(--font-ui)', fontSize: 15, lineHeight: 1.6, color: 'var(--ink-900)',
        }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
      {current?.correction && !showCorrection && (
        <div style={{ marginTop: 14, textAlign: 'center' }}>
          <button
            onClick={() => setShowCorrection(true)}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '10px 18px', borderRadius: 999,
              background: 'var(--primary-600)', color: 'white',
              border: 'none', cursor: 'pointer',
              fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600,
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            <LIcon name="eye" size={16} color="currentColor" />
            Voir la correction
          </button>
        </div>
      )}
      <VideoLinkButton video={video} label="Voir ces exemples en vidéo" />
    </div>
  );
}

export default ContentSheet;
