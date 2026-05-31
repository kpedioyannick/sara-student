import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Button, Eyebrow, LIcon, Loader } from '../lib/components';
import { useTranslation } from '../lib/i18n';
import { getSchedule } from '../lib/schedule';
import { getAvailability } from '../lib/availability';
import { hasSrsChainForThread, hasActiveTaskForThread, createChapterTaskChain, SRS_INTERVALS_DAYS } from '../lib/tasks';
import { fetchObjectiveProgress, getCurrentUser } from '../lib/api';
import { buildCoachContext, deriveObjStatus, isValidated } from '../lib/coach/context';
import { pickCoachMessage } from '../lib/coach/engine';
import { wasMilestoneSeen, markMilestoneSeen } from '../lib/coachState';
import CoachBubble from './CoachBubble';
import { STEP_GROUPS, STEP_I18N } from '../lib/steps';

// STEPS : 3 boutons étapes pédagogiques (regroupent les 4 Bloom backend).
// Aggrégation : un clic « Je comprends » ouvre les exos Mémo + Comp dans la
// même ActivitySheet (via `mode.blooms = [...]`, cf. lib/steps.js).
function getStepList(t) {
  return STEP_GROUPS.map((g) => ({
    id: g.id,
    blooms: g.blooms,
    color: g.color,
    emoji: g.emoji,
    label: t(STEP_I18N[g.id].label),
    sub: t(STEP_I18N[g.id].sub),
    verbAction: t(STEP_I18N[g.id].verbAction),
  }));
}

// Screen 4 — Fiche de révision: markdown content + Bloom activity buttons.
// Données passées par App.jsx via `course` ({objective, fiche, extras}) et
// `objectives` (liste pour la nav précédent/suivant).
//
// `course.extras` contient les IDs des activities course/{mindmap,video,interactive_video}
// pour brancher les 3 boutons "Contenus" sur ContentSheet.
// Même format que BloomButton (emoji 28 + label display + sub) — hauteur identique.
function getContentButtons(t) {
  return [
    { key: 'example',            label: t('content.example.label'),     emoji: '📚',
      sub: t('content.example.sub'),
      bg: '#FFF4D1', bgHover: '#FFE8A8', fg: '#5C4500', accent: '#D49B00' },
    { key: 'mindmap',            label: t('content.mindmap.label'),     emoji: '🧠',
      sub: t('content.mindmap.sub'),
      bg: '#D6F5E5', bgHover: '#BFEED7', fg: '#0F4D32', accent: '#0E9F6E' },
    { key: 'video_course',       label: t('content.videoCourse.label'), emoji: '🎬',
      sub: t('content.videoCourse.sub'),
      bg: '#FFE2C7', bgHover: '#FFD3A8', fg: '#5B2E07', accent: '#E07A36' },
  ];
}

function FicheView({ objectiveIndex, objectives = [], currentClass, currentSubject, currentThread, chapterTitle, course, onBack, onPrev, onNext, onLaunchActivity, onLaunchContent, onRefetchCourse, refreshSignal, guest = false, onRequireAuth }) {
  const { t } = useTranslation();
  // Mode invité : tout bouton « connecté » déclenche la modal d'auth au lieu de
  // son action. gate(fn) renvoie le handler à brancher selon le mode.
  const gate = (fn) => (guest ? () => onRequireAuth?.() : fn);
  const STEPS = getStepList(t);
  const CONTENT_BUTTONS = getContentButtons(t);
  const objective = course?.objective || objectives[objectiveIndex] || null;
  const ficheContent = course?.fiche?.content || '';
  const hasFiche = !!ficheContent;
  const total = objectives.length;

  // ─── Coach : progression réelle du chapitre (par objectif) ────────────────
  // Sert (1) à fixer les pastilles "validé", (2) au message next-step inline,
  // (3) à détecter une validation pour célébrer. Re-fetch quand refreshSignal
  // change (= une activité vient de se fermer dans App).
  const [progressByObj, setProgressByObj] = useState({});
  const [celebrateMsg, setCelebrateMsg] = useState(null);
  const prevStatusRef = useRef({});

  useEffect(() => {
    const tId = currentThread?.id;
    if (!tId) { setProgressByObj({}); return; }
    let cancel = false;
    const userId = getCurrentUser()?.id;
    fetchObjectiveProgress(tId, userId)
      .then((d) => {
        if (cancel) return;
        const map = {};
        for (const o of d?.objectives || []) map[o.id] = o;
        setProgressByObj(map);
      })
      .catch(() => { if (!cancel) setProgressByObj({}); });
    return () => { cancel = true; };
  }, [currentThread?.id, refreshSignal]);

  // Message coach inline (next-step selon le statut de l'objectif courant).
  const coachMsg = useMemo(() => {
    if (!objective) return null;
    return pickCoachMessage(
      buildCoachContext({ surface: 'fiche', objective, objectives, progressByObj })
    );
  }, [objective, objectives, progressByObj]);

  // Célébration : déclenchée quand l'objectif courant passe à "validé"
  // (transition réelle, pas au 1ᵉʳ rendu). One-shot via coachState.
  useEffect(() => {
    if (!objective?.id) return;
    const st = deriveObjStatus(progressByObj[objective.id]);
    const prev = prevStatusRef.current[objective.id];
    prevStatusRef.current[objective.id] = st;
    if (st === 'validated' && prev && prev !== 'validated') {
      const allDone = objectives.length > 0 && objectives.every((o) => isValidated(progressByObj[o.id]));
      const msg = pickCoachMessage(
        buildCoachContext({
          surface: 'fiche',
          event: allDone ? 'chapter-complete' : 'objective-validated',
          objective, objectives, progressByObj,
        }),
        { wasSeen: wasMilestoneSeen }
      );
      if (msg) { markMilestoneSeen(msg.seenKey); setCelebrateMsg(msg); }
    }
  }, [progressByObj, objective?.id, objectives]);

  // Auto-dismiss de la célébration.
  useEffect(() => {
    if (!celebrateMsg) return;
    const id = setTimeout(() => setCelebrateMsg(null), 6000);
    return () => clearTimeout(id);
  }, [celebrateMsg]);

  function handleCoachAction(action) {
    if (action === 'next-objective') { onNext?.(); return; }
    if (action && action.startsWith('launch-bloom:')) {
      // `launch-bloom:<stepId>` — l'ID est désormais directement un step
      // (je-comprends / je-mentraine / je-reussis) — plus de mapping nécessaire.
      const stepId = action.split(':')[1];
      const mode = STEPS.find((s) => s.id === stepId);
      if (mode) onLaunchActivity?.(mode);
      return;
    }
    if (action && action.startsWith('launch-content:')) {
      const key = action.split(':')[1];
      onLaunchContent?.(key, course?.extras?.[key] || null);
    }
  }

  // ─── Favori (cœur) : chapitre dans le planning ───────────────────────────
  // Le cœur crée une **chaîne SRS** (J+0, J+1, J+3, J+7, J+21) pour ce chapitre.
  // Anti-doublon : si une chaîne ou une task active existe déjà, no-op + toast.
  // Le cœur ne supprime pas — pour retirer, l'élève ouvre le planning.
  const workspaceSlug = currentSubject?.slug || null;
  const threadKey = currentThread?.subchapterSlug || currentThread?.slug || null;
  const [scheduleSlots, setScheduleSlots] = useState([]);   // tous les slots pour anti-doublon
  const [availability, setAvailability] = useState(null);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [toast, setToast] = useState(null);

  useEffect(() => {
    if (!workspaceSlug || !threadKey) { setScheduleSlots([]); return; }
    let cancel = false;
    Promise.all([getSchedule(), getAvailability()])
      .then(([sched, avail]) => {
        if (cancel) return;
        setScheduleSlots(sched?.slots || []);
        setAvailability(avail);
      })
      .catch(() => { if (!cancel) { setScheduleSlots([]); setAvailability(null); } });
    return () => { cancel = true; };
  }, [workspaceSlug, threadKey]);

  // Auto-dismiss du toast après 5s.
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(id);
  }, [toast]);

  async function handleToggleFavorite() {
    if (!workspaceSlug || !threadKey || favoriteBusy) return;
    // Déjà actif → toast informatif, on ne supprime pas.
    if (isFavorited) {
      setToast(t('fiche.favorite.alreadyPlanned'));
      return;
    }
    setFavoriteBusy(true);
    try {
      const r = await createChapterTaskChain({
        schedule: scheduleSlots,
        availability,
        workspaceSlug,
        threadSlug: threadKey,
        threadLabel: chapterTitle || '',
        subjectName: currentSubject?.name || '',
        origin: 'favorite',
      });
      if (r?.skipped) {
        if (r.reason === 'srs-chain-exists' || r.reason === 'active-task-exists') {
          setToast(t('fiche.favorite.alreadyPlanned'));
        } else if (r.reason === 'no-slot-available' || r.reason?.startsWith('no-slot-for-')) {
          setToast(t('fiche.favorite.noSlot'));
        } else {
          setToast(t('fiche.favorite.errAdd', { err: r.reason || 'unknown' }));
        }
      } else if (r?.created?.length > 0) {
        // Met à jour les slots locaux pour que le cœur passe à "actif" instantanément.
        setScheduleSlots((prev) => [...prev, ...r.created]);
        const intervals = SRS_INTERVALS_DAYS.slice(1).map((d) => `J+${d}`).join(', ');
        setToast(t('fiche.favorite.chainCreated', { count: r.created.length, intervals }));
      }
    } catch (e) {
      window.alert(t('fiche.favorite.errAdd', { err: e.message }));
    }
    setFavoriteBusy(false);
  }

  // isFavorited = une chaîne SRS active OU une task active existe pour ce chapitre.
  const isFavorited =
    !!workspaceSlug && !!threadKey &&
    (hasSrsChainForThread(scheduleSlots, workspaceSlug, threadKey) ||
     hasActiveTaskForThread(scheduleSlots, workspaceSlug, threadKey));

  // Polling de /course tant que la fiche n'est pas générée : le backend lance
  // warmupObjective en background (setImmediate après /course). On poll toutes
  // les 4s pour récupérer la fiche dès que prête. Arrêt automatique quand
  // hasFiche devient true, ou après 60s de timeout (safety).
  const pollAttemptsRef = useRef(0);
  useEffect(() => {
    if (!objective?.id || hasFiche || !onRefetchCourse) return;
    pollAttemptsRef.current = 0;
    const interval = setInterval(() => {
      pollAttemptsRef.current += 1;
      if (pollAttemptsRef.current > 15) {  // 15 × 4s = 60s timeout
        clearInterval(interval);
        return;
      }
      onRefetchCourse();
    }, 4000);
    return () => clearInterval(interval);
  }, [objective?.id, hasFiche, onRefetchCourse]);

  return (
    <div style={{ padding: '24px clamp(12px, 3vw, 50px) 80px' }}>

      {/* BLOC 1 — Top bar compacte : retour + nav objectifs + bouton favori.
          P15 : 4 éléments fusionnés en 1 ligne unique. */}
      <div style={{
        display: 'flex', alignItems: 'center',
        gap: 'clamp(6px, 1.5vw, 10px)',
        marginBottom: 14,
        flexWrap: 'wrap',
      }}>
        <button onClick={gate(onBack)} title={chapterTitle || t('common.back')} style={{
          background: 'var(--surface)', border: '1px solid var(--line-strong)',
          color: 'var(--ink-900)', cursor: 'pointer',
          padding: '7px 12px', borderRadius: 999,
          display: 'inline-flex', alignItems: 'center', gap: 6,
          fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600,
          boxShadow: 'var(--shadow-sm)', flexShrink: 0,
          maxWidth: '40vw', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          <LIcon name="chevron-left" size={14} />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {chapterTitle || t('common.back')}
          </span>
        </button>

        <div style={{
          display: 'inline-flex', alignItems: 'center', gap: 4,
          background: 'var(--surface)', border: '1px solid var(--line-strong)',
          borderRadius: 999, padding: 3,
          boxShadow: 'var(--shadow-sm)', flexShrink: 0,
        }}>
          <button
            onClick={gate(onPrev)}
            disabled={objectiveIndex === 0}
            aria-label={t('fiche.objectivePrev')}
            title={t('fiche.objectivePrev')}
            style={{
              width: 28, height: 28, borderRadius: 999,
              background: 'transparent', border: 'none', color: 'var(--ink-900)',
              cursor: objectiveIndex === 0 ? 'not-allowed' : 'pointer',
              opacity: objectiveIndex === 0 ? 0.4 : 1,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
            }}
          >
            <LIcon name="chevron-left" size={16} />
          </button>
          <span style={{
            fontFamily: 'var(--font-mono)', fontSize: 12, fontWeight: 600,
            color: 'var(--ink-700)', padding: '0 6px', whiteSpace: 'nowrap',
          }}>{objectiveIndex + 1} / {total}</span>
          <button
            onClick={gate(onNext)}
            disabled={objectiveIndex >= total - 1}
            aria-label={t('fiche.objectiveNext')}
            title={t('fiche.objectiveNext')}
            style={{
              width: 28, height: 28, borderRadius: 999,
              background: 'transparent', border: 'none', color: 'var(--ink-900)',
              cursor: objectiveIndex >= total - 1 ? 'not-allowed' : 'pointer',
              opacity: objectiveIndex >= total - 1 ? 0.4 : 1,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: 0,
            }}
          >
            <LIcon name="chevron-right" size={16} />
          </button>
        </div>

        <div style={{ flex: 1 }} />

        {workspaceSlug && threadKey && hasFiche && (
          <button
            onClick={gate(handleToggleFavorite)}
            disabled={favoriteBusy}
            aria-label={isFavorited ? t('fiche.favorite.alreadyPlanned') : t('fiche.favorite.add')}
            title={isFavorited ? t('fiche.favorite.alreadyPlanned') : t('fiche.favorite.add')}
            style={{
              width: 38, height: 38, borderRadius: 999,
              border: `1px solid ${isFavorited ? 'var(--primary-600)' : 'var(--line-strong)'}`,
              background: isFavorited ? 'var(--primary-50, #F2EDFE)' : 'var(--surface)',
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
              cursor: favoriteBusy ? 'wait' : 'pointer', flexShrink: 0,
              boxShadow: 'var(--shadow-sm)',
              transition: 'background 160ms var(--ease-out), border-color 160ms var(--ease-out)',
            }}
          >
            <LIcon
              name="heart"
              size={18}
              color={isFavorited ? 'var(--primary-600)' : 'var(--ink-500)'}
              fill={isFavorited ? 'var(--primary-600)' : 'none'}
              strokeWidth={2}
            />
          </button>
        )}
      </div>

      {/* Progress dots — sous la top-bar, visuellement liés au bloc 1 */}
      <div style={{ display: 'flex', gap: 4, justifyContent: 'center', marginBottom: 22 }}>
        {objectives.map((o, i) => (
          <span key={o.id || i} style={{
            width: 18, height: 4, borderRadius: 999,
            background: i === objectiveIndex
              ? 'var(--primary-600)'
              : (isValidated(progressByObj[o.id]) ? 'var(--gold-500)' : 'var(--ink-200)'),
            transition: 'background 220ms var(--ease-out)',
          }} />
        ))}
      </div>

      {/* Coach inline — next-step selon l'avancement de l'objectif */}
      {hasFiche && coachMsg && (
        <div style={{ marginBottom: 24 }}>
          <CoachBubble msg={coachMsg} onAction={handleCoachAction} />
        </div>
      )}

      {hasFiche ? (
        <>
          {/* BLOC 2 — Titre seul (eyebrow + favori sont remontés dans le bloc 1). */}
          <div style={{ marginBottom: 22 }}>
            <Eyebrow>{t('fiche.label')} · {currentClass?.label || t('fiche.classFallback')}</Eyebrow>
            <h1 style={{
              fontFamily: 'var(--font-display)',
              fontSize: 20, fontWeight: 500, letterSpacing: '-0.02em',
              margin: '8px 0 0', color: 'var(--ink-900)', lineHeight: 1.25,
            }}>{objective.title}</h1>
          </div>

          {/* Markdown content (rendu depuis course.fiche.content).
              Scroll interne : la fiche ne pousse plus les boutons Explore /
              Bloom hors du viewport — l'élève scrolle dans la fiche tandis
              que header + boutons restent visibles. */}
          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--r-lg)',
            padding: '28px 36px',
            boxShadow: 'var(--shadow-sm)',
            maxHeight: 'min(58vh, 640px)',
            overflowY: 'auto',
            overscrollBehavior: 'contain',
          }}>
            <FicheContent content={ficheContent} />
          </div>

          {/* Contenus enrichis : 4 boutons toujours visibles. Si l'activity
              n'existe pas (course.extras[key] absent), onLaunchContent fait
              lazy-create via backend /course/extra/ensure. */}
          <div style={{ marginTop: 12 }}>
            <Eyebrow color="var(--ink-500)">{t('fiche.exploreCourse')}</Eyebrow>
            <div style={{
              display: 'flex', gap: 10, marginTop: 8,
              overflowX: 'auto', paddingBottom: 6,
              scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch',
            }}>
              {CONTENT_BUTTONS.map((b) => {
                const requirementMissing = b.requires && !course?.extras?.[b.requires];
                return (
                  <ContentButton
                    key={b.key}
                    button={b}
                    requirementMissing={requirementMissing}
                    onClick={gate(() => onLaunchContent?.(b.key, course?.extras?.[b.key] || null))}
                  />
                );
              })}
            </div>
          </div>

          {/* Bloom activity launchers */}
          <div style={{ marginTop: 36 }}>
            <Eyebrow color="var(--ink-500)">{t('fiche.launchActivity')}</Eyebrow>
            <div style={{
              display: 'flex', gap: 12, marginTop: 12,
              overflowX: 'auto', paddingBottom: 8,
              scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch',
            }}>
              {STEPS.map((s) => (
                <BloomButton key={s.id} mode={s} onClick={gate(() => onLaunchActivity(s))} />
              ))}
            </div>
          </div>
        </>
      ) : (
        <FichePending />
      )}

      {/* Toast favori (auto-dismiss 4s) */}
      {toast && (
        <div
          role="status"
          onClick={() => setToast(null)}
          style={{
            position: 'fixed', bottom: 24, left: '50%', transform: 'translateX(-50%)',
            background: 'var(--ink-900)', color: 'white',
            padding: '12px 18px', borderRadius: 'var(--r-md)',
            fontFamily: 'var(--font-ui)', fontSize: 13.5, fontWeight: 500,
            boxShadow: 'var(--shadow-lg)', zIndex: 250,
            cursor: 'pointer', maxWidth: 'min(420px, 92vw)',
            display: 'flex', alignItems: 'center', gap: 10,
          }}
        >
          <LIcon name="heart" size={16} color="var(--primary-300, #C8B8F0)" fill="var(--primary-300, #C8B8F0)" />
          <span>{toast}</span>
        </div>
      )}

      {/* Coach — célébration flottante (objectif validé / chapitre bouclé) */}
      {celebrateMsg && (
        <CoachBubble
          msg={celebrateMsg}
          onAction={(a) => { handleCoachAction(a); setCelebrateMsg(null); }}
          onDismiss={() => setCelebrateMsg(null)}
        />
      )}
    </div>
  );
}

// ----- Fiche markdown rendering --------------------------------------
// On reçoit la fiche brute (markdown stocké en DB) et on la rend via `marked`.
// Le style suit les conventions R_viz : Newsreader pour h1/h2/h3, Manrope
// pour le body, etc. (cf. .fiche-md dans sara-design.css à compléter).
import { marked } from 'marked';
import DOMPurify from 'dompurify';
import katex from 'katex';

// Rend une formule LaTeX en HTML KaTeX (output html-only → DOMPurify n'en strip
// rien). throwOnError:false : une formule cassée retombe en texte au lieu de
// faire planter le rendu.
function renderKatex(tex, displayMode) {
  try {
    return katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'html' });
  } catch (_) {
    return displayMode ? `$$${tex}$$` : `\\(${tex}\\)`;
  }
}

// Le LLM met du LaTeX `\(…\)` (inline) et `$$…$$` / `\[…\]` (display) dans le
// markdown. On EXTRAIT ces formules AVANT `marked` (sinon il interprète les
// `_`, `*`, `\` des formules), on les rend via KaTeX, puis on réinsère le HTML
// aux placeholders APRÈS le markdown. Sanitisation finale (contenu LLM non fiable).
function withMath(md, renderInner) {
  const store = [];
  const stash = (html) => { const tok = `@@KMATH${store.length}@@`; store.push(html); return tok; };
  const protectedMd = String(md)
    .replace(/\$\$([\s\S]+?)\$\$/g, (_, t) => stash(renderKatex(t, true)))
    .replace(/\\\[([\s\S]+?)\\\]/g, (_, t) => stash(renderKatex(t, true)))
    .replace(/\\\(([\s\S]+?)\\\)/g, (_, t) => stash(renderKatex(t, false)));
  const html = renderInner(protectedMd)
    .replace(/@@KMATH(\d+)@@/g, (_, i) => store[Number(i)] ?? '');
  return DOMPurify.sanitize(html);
}

// La fiche est stockée en JSON { title, sections:[{ kind, title, summary, body }] }
// où `body` est du markdown. On rend chaque section ; fallback markdown brut si
// `content` n'est pas du JSON parsable (filet de sécurité).
function renderMarkdown(md) {
  if (!md) return '';
  try {
    return withMath(md, (s) => marked.parse(s, { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}

// Variante inline (pas de bloc <p>) pour les champs courts comme `summary`,
// qui contiennent du **gras** et du LaTeX et étaient rendus en texte brut.
function renderInlineMarkdown(md) {
  if (!md) return '';
  try {
    return withMath(md, (s) => marked.parseInline(s, { breaks: true, gfm: true }));
  } catch (_) {
    return String(md).replace(/[<>]/g, '');
  }
}

function FicheContent({ content }) {
  const fiche = React.useMemo(() => {
    if (!content) return null;
    try {
      const obj = JSON.parse(content);
      if (obj && Array.isArray(obj.sections)) return obj;
    } catch (_) { /* contenu legacy markdown → fallback */ }
    return null;
  }, [content]);

  // Fallback : ancien format markdown brut.
  if (!fiche) {
    return (
      <div
        className="fiche-md"
        dangerouslySetInnerHTML={{ __html: renderMarkdown(content) }}
      />
    );
  }

  return (
    <div className="fiche-sections">
      {fiche.sections.map((s, i) => (
        <section key={i} className="fiche-section">
          {s.title && <h2 className="fiche-section-title">{s.title}</h2>}
          {s.summary && (
            <p
              className="fiche-section-summary"
              dangerouslySetInnerHTML={{ __html: renderInlineMarkdown(s.summary) }}
            />
          )}
          {s.body && (
            <div
              className="fiche-md"
              dangerouslySetInnerHTML={{ __html: renderMarkdown(s.body) }}
            />
          )}
        </section>
      ))}
    </div>
  );
}

// ----- Bloom button --------------------------------------------------
function BloomButton({ mode, onClick }) {
  const [hover, setHover] = React.useState(false);
  const styles = {
    rose:   { bg: '#FFE0E8', bgHover: '#FFD0DD', fg: '#6A0F33', accent: '#EC4880' },
    amber:  { bg: '#FCEBC2', bgHover: '#F8DD9E', fg: '#5C3A02', accent: '#E29412' },
    sky:    { bg: '#CFE7FB', bgHover: '#B3D8F6', fg: '#03345C', accent: '#1684D6' },
    violet: { bg: '#E1D5FB', bgHover: '#CFBEF6', fg: '#2A1A5C', accent: '#7A4FCB' },
  }[mode.color];
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: hover ? styles.bgHover : styles.bg,
        color: styles.fg,
        border: 'none',
        borderRadius: 'var(--r-lg)',
        padding: '18px 16px',
        cursor: 'pointer',
        textAlign: 'left',
        display: 'flex', flexDirection: 'column', gap: 4,
        boxShadow: hover ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        transform: hover ? 'translateY(-2px)' : 'none',
        transition: 'all 180ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
        minWidth: 200, flex: '0 0 auto',  // flex item dans scroll horizontal
      }}
    >
      <span style={{ fontSize: 28, lineHeight: 1, marginBottom: 4 }}>{mode.emoji}</span>
      <span style={{
        fontFamily: 'var(--font-display)',
        fontSize: 18, fontWeight: 500, letterSpacing: '-0.01em',
        lineHeight: 1, color: styles.fg,
      }}>
        {mode.label}
      </span>
      <span style={{ fontSize: 12.5, lineHeight: 1.35, opacity: 0.78 }}>
        {mode.sub}
      </span>
    </button>
  );
}

// ----- Empty fiche state ---------------------------------------------
// Affichée pendant la génération asynchrone de la fiche (warmupObjective
// backend). FicheView poll /course toutes les 4s — quand fiche.content arrive,
// ce composant disparaît et la fiche markdown s'affiche.
// Aucun bouton : l'élève NE doit PAS être incité à ouvrir un exercice pendant
// l'attente (sinon il pense avoir demandé un exo alors qu'il voulait la fiche).
function FichePending() {
  const { t } = useTranslation();
  return (
    <div style={{
      background: 'var(--surface)', border: '1px solid var(--line)',
      borderRadius: 'var(--r-lg)', boxShadow: 'var(--shadow-sm)',
      padding: '64px 32px',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 18,
      textAlign: 'center',
    }}>
      <Loader variant="dots" size={40} color="var(--primary-600)" center={false} />
      <div style={{
        fontFamily: 'var(--font-display)', fontStyle: 'italic',
        fontSize: 24, fontWeight: 400, color: 'var(--ink-900)',
        letterSpacing: '-0.01em',
      }}>
        {t('fiche.pending.title')}
      </div>
      <div style={{
        fontSize: 14, color: 'var(--ink-500)', maxWidth: 460, lineHeight: 1.55,
      }}>
        {t('fiche.pending.subtitle')}
      </div>
    </div>
  );
}

// ----- Content button (carte mentale, vidéo, vidéo interactive) -----
// Variante compacte : emoji 22 + label display 14 + sub 11.5. Plus proche de la
// fiche que les BloomButton. Affiché en flex-row scrollable horizontal.
function ContentButton({ button, onClick, requirementMissing = false }) {
  const { t } = useTranslation();
  const [hover, setHover] = React.useState(false);
  const comingSoon = !!button.comingSoon;
  const disabled = comingSoon || requirementMissing;
  const tooltip = comingSoon
    ? t('auth.social.comingSoon')
    : requirementMissing
      ? (button.requiresHint || t('fiche.content.depFallback'))
      : '';
  return (
    <button
      onClick={disabled ? undefined : onClick}
      onMouseEnter={() => !disabled && setHover(true)}
      onMouseLeave={() => setHover(false)}
      disabled={disabled}
      title={tooltip}
      style={{
        background: hover ? button.bgHover : button.bg,
        color: button.fg,
        border: 'none',
        borderRadius: 'var(--r-md)',
        padding: '8px 12px',
        cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.65 : 1,
        textAlign: 'left',
        position: 'relative',
        display: 'inline-flex', alignItems: 'center', gap: 8,
        boxShadow: hover ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        transform: hover ? 'translateY(-2px)' : 'none',
        transition: 'all 180ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
        flex: '0 0 auto',
      }}
    >
      <span style={{ fontSize: 18, lineHeight: 1 }}>{button.emoji}</span>
      <span style={{
        fontFamily: 'var(--font-display)',
        fontSize: 13.5, fontWeight: 500, letterSpacing: '-0.01em',
        lineHeight: 1.1, color: button.fg,
      }}>
        {button.label}
      </span>
      {comingSoon && (
        <span style={{
          position: 'absolute', top: 10, right: 10,
          fontSize: 9, fontWeight: 700, letterSpacing: '0.05em',
          padding: '2px 6px', borderRadius: 4,
          background: button.fg, color: button.bg, textTransform: 'uppercase',
        }}>{t('content.comingSoon')}</span>
      )}
      {requirementMissing && !comingSoon && (
        <span style={{
          position: 'absolute', top: 10, right: 10,
          fontSize: 13, lineHeight: 1, color: button.fg,
        }} aria-label={t('fiche.content.depAria')}>🔒</span>
      )}
    </button>
  );
}

export default FicheView;
