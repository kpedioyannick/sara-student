import React, { useState, useEffect, useRef, useMemo } from 'react';
import { Button, Eyebrow, LIcon, Loader } from '../lib/components';
import { useTranslation } from '../lib/i18n';
import { getSchedule } from '../lib/schedule';
import { getAvailability } from '../lib/availability';
import { hasSrsChainForThread, hasActiveTaskForThread, createChapterTaskChain, SRS_INTERVALS_DAYS } from '../lib/tasks';
import { fetchObjectiveProgress, getCurrentUser, fetchThreadAnnales, isBrevetWorkspace, fetchRelatedObjectives } from '../lib/api';
import { buildCoachContext, deriveObjStatus, isValidated } from '../lib/coach/context';
import { pickCoachMessage } from '../lib/coach/engine';
import { wasMilestoneSeen, markMilestoneSeen } from '../lib/coachState';
import CoachBubble from './CoachBubble';
import { STEP_GROUPS, STEP_I18N } from '../lib/steps';

// STEPS : 3 boutons étapes pédagogiques (regroupent les 4 Bloom backend).
// Aggrégation : un clic « Je comprends » ouvre les exos Mémo + Comp dans la
// même ActivitySheet (via `mode.blooms = [...]`, cf. lib/steps.js).
// `hideMentraine` : sur le workspace Brevet, le step « Je m'entraîne » n'est ni
// affiché ni généré (cf. décision produit) → on le retire de la liste des boutons.
// `hideExamen` : le step « Examen » ouvre les annales paginées (exam_native
// supprimé) → masqué là où aucune annale n'existe (donc visible sur Brevet).
function getStepList(t, { hideMentraine = false, hideExamen = false } = {}) {
  return STEP_GROUPS
    .filter((g) => !(hideMentraine && g.id === 'je-mentraine'))
    .filter((g) => !(hideExamen && g.id === 'examen'))
    .map((g) => ({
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
// `course.extras` contient les IDs des activities course/{mindmap,video_course,example}
// pour brancher les 3 boutons "Contenus" sur ContentSheet.
// Même format que BloomButton (emoji 28 + label display + sub) — hauteur identique.
function getContentButtons(t) {
  return [
    { key: 'example',            label: t('content.example.label'),     emoji: '📚',
      sub: t('content.example.sub'),
      bg: '#FFF4D1', bgHover: '#FFE8A8', fg: '#5C4500', accent: '#D49B00' },
    // Bouton « Carte mentale » désactivé (mis en commentaire 2026-06-03, à la demande).
    // { key: 'mindmap',            label: t('content.mindmap.label'),     emoji: '🧠',
    //   sub: t('content.mindmap.sub'),
    //   bg: '#D6F5E5', bgHover: '#BFEED7', fg: '#0F4D32', accent: '#0E9F6E' },
    { key: 'video_course',       label: t('content.videoCourse.label'), emoji: '🎬',
      sub: t('content.videoCourse.sub'),
      bg: '#FFE2C7', bgHover: '#FFD3A8', fg: '#5B2E07', accent: '#E07A36' },
  ];
}

// Palette par couleur de step — partagée entre BloomButton (cartes in-flow) et
// la barre CTA sticky mobile (boutons compacts).
const STEP_PALETTE = {
  rose:   { bg: '#FFE0E8', fg: '#6A0F33' },
  amber:  { bg: '#FCEBC2', fg: '#5C3A02' },
  sky:    { bg: '#CFE7FB', fg: '#03345C' },
  violet: { bg: '#E1D5FB', fg: '#2A1A5C' },
};

function FicheView({ objectiveIndex, objectives = [], currentClass, currentSubject, currentThread, chapterTitle, course, onBack, onPrev, onNext, onLaunchActivity, onLaunchAnnaleSession, onLaunchContent, onRefetchCourse, onOpenLinkedObjective, refreshSignal, guest = false, onRequireAuth }) {
  const { t } = useTranslation();
  // Mode invité : tout bouton « connecté » déclenche la modal d'auth au lieu de
  // son action. gate(fn) renvoie le handler à brancher selon le mode.
  const gate = (fn) => (guest ? () => onRequireAuth?.() : fn);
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

  // ─── Annales du chapitre (section "S'entraîner sur les annales") ──────────
  const [annales, setAnnales] = useState([]);
  useEffect(() => {
    const tId = currentThread?.id;
    const objId = objective?.id;
    if (!tId) { setAnnales([]); return; }
    let cancel = false;
    fetchThreadAnnales(tId, objId)
      .then((d) => { if (!cancel) setAnnales(Array.isArray(d?.annales) ? d.annales : []); })
      .catch(() => { if (!cancel) setAnnales([]); });
    return () => { cancel = true; };
  }, [currentThread?.id, objective?.id]);

  // ─── Objectifs liés (mapping Brevet ↔ 3e, cf. objective_links) ────────────
  // Tous les liens portent kind="brevet" → l'autre côté arrive dans `brevet`.
  // Sur une fiche Brevet, ce sont les objectifs de 3e à réviser ; sur une fiche
  // 3e, c'est l'objectif Brevet correspondant. Le bloc se masque si vide.
  const [linkedObjs, setLinkedObjs] = useState([]);
  useEffect(() => {
    const objId = objective?.id;
    if (!objId) { setLinkedObjs([]); return; }
    let cancel = false;
    fetchRelatedObjectives(objId)
      .then((d) => {
        if (cancel) return;
        const list = [...(d?.brevet || []), ...(d?.related || [])]
          .filter((o) => o && o.slug && o.workspace?.slug)
          .sort((a, b) => (b.score || 0) - (a.score || 0));
        setLinkedObjs(list);
      })
      .catch(() => { if (!cancel) setLinkedObjs([]); });
    return () => { cancel = true; };
  }, [objective?.id]);

  // Sens du lien (pour le libellé du bloc) : depuis une fiche Brevet on pointe
  // vers la 3e, depuis une fiche 3e on pointe vers le Brevet.
  const onBrevetFiche = isBrevetWorkspace(currentSubject);

  function openLinkedObjective(o) {
    const tKey = o.thread?.subchapterSlug || o.thread?.slug;
    if (!o.workspace?.slug || !tKey || !o.slug) return;
    onOpenLinkedObjective?.(`/s/${o.workspace.slug}/${tKey}/${o.slug}`);
  }

  // Steps affichés : masque « Je m'entraîne » sur Brevet, et « Examen » quand
  // aucune annale n'existe (le step Examen ouvre les annales paginées).
  const STEPS = getStepList(t, {
    hideMentraine: isBrevetWorkspace(currentSubject),
    hideExamen: annales.length === 0,
  });

  // Clic sur un step : « Examen » ouvre les annales du chapitre en sheet paginé
  // (réutilise le mode annaleItems de ContentSheet) ; les autres lancent l'activité.
  function launchStep(s) {
    if (s.id === 'examen' && annales.length > 0) {
      const items = annales.map((a) => ({ activityId: a.activityId, exo: a.exo ?? null, theme: a.theme || null }));
      onLaunchAnnaleSession?.(items, '');
      return;
    }
    onLaunchActivity(s);
  }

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
              Pas de scroll interne : la fiche coule dans le flux de la page
              (un seul scroll). Sur mobile, la barre CTA sticky garde les
              activités accessibles ; les boutons Explore suivent la fiche. */}
          <div style={{
            background: 'var(--surface)',
            border: '1px solid var(--line)',
            borderRadius: 'var(--r-lg)',
            padding: '28px 36px',
            boxShadow: 'var(--shadow-sm)',
          }}>
            <FicheContent content={ficheContent} />
          </div>

          {/* Contenus enrichis : 4 boutons toujours visibles. Si l'activity
              n'existe pas (course.extras[key] absent), onLaunchContent fait
              lazy-create via backend /course/extra/ensure. */}
          <div style={{ marginTop: 12 }}>
            <Eyebrow color="var(--ink-500)">{t('fiche.exploreCourse')}</Eyebrow>
            <div style={{
              display: 'flex', flexWrap: 'wrap', gap: 10, marginTop: 8,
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

          {/* Annales Brevet : plus de cartes individuelles ici — l'accès se fait
              via le step 📝 Examen (ouvre les annales du chapitre en sheet paginé,
              cf. launchStep). L'état `annales` reste utilisé pour afficher/masquer
              ce step (hideExamen). */}

          {/* Bloom activity launchers (in-flow — masqué sur mobile au profit
              de la barre CTA sticky ci-dessous). */}
          <div className="fiche-cta-inflow" style={{ marginTop: 36 }}>
            <Eyebrow color="var(--ink-500)">{t('fiche.launchActivity')}</Eyebrow>
            <div style={{
              display: 'flex', gap: 12, marginTop: 12,
              overflowX: 'auto', paddingBottom: 8,
              scrollSnapType: 'x mandatory', WebkitOverflowScrolling: 'touch',
            }}>
              {STEPS.map((s) => (
                <BloomButton key={s.id} mode={s} onClick={gate(() => launchStep(s))} />
              ))}
            </div>
          </div>

          {/* Objectifs liés (Brevet ↔ 3e) — placés après les activités. Hauteur
              fixe avec scroll interne pour ne pas allonger la page quand la liste
              est longue. Masqué si aucun lien. Chaque ligne ouvre la fiche de
              l'objectif lié (deep-link cross-workspace). */}
          {linkedObjs.length > 0 && (
            <div style={{ marginTop: 36 }}>
              <Eyebrow color="var(--ink-500)">
                {onBrevetFiche ? t('fiche.linked.titleBrevet') : t('fiche.linked.titleThird')}
              </Eyebrow>
              <div style={{
                display: 'flex', flexDirection: 'column', gap: 8, marginTop: 10,
                maxHeight: 280, overflowY: 'auto',
                paddingRight: 4, WebkitOverflowScrolling: 'touch',
              }}>
                {linkedObjs.map((o) => (
                  <LinkedObjectiveRow
                    key={o.id}
                    obj={o}
                    onClick={gate(() => openLinkedObjective(o))}
                  />
                ))}
              </div>
            </div>
          )}

          {/* Espace réservé sous le dernier bloc pour ne pas être caché par la
              barre sticky (mobile uniquement, cf. .fiche-cta-spacer). */}
          <div className="fiche-cta-spacer" aria-hidden="true" />

          {/* Barre CTA sticky — visible sur mobile uniquement. Les 3 étapes
              restent toujours accessibles, quel que soit le scroll de la fiche. */}
          <div className="fiche-cta-sticky" role="group" aria-label={t('fiche.launchActivity')}>
            {STEPS.map((s) => {
              const c = STEP_PALETTE[s.color] || STEP_PALETTE.violet;
              return (
                <button
                  key={s.id}
                  onClick={gate(() => launchStep(s))}
                  style={{
                    flex: 1, minWidth: 0,
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3,
                    background: c.bg, color: c.fg, border: 'none',
                    borderRadius: 'var(--r-md)', padding: '9px 6px',
                    cursor: 'pointer', fontFamily: 'var(--font-ui)',
                    boxShadow: 'var(--shadow-sm)',
                  }}
                >
                  <span style={{ fontSize: 20, lineHeight: 1 }}>{s.emoji}</span>
                  <span style={{
                    fontSize: 11, fontWeight: 700, lineHeight: 1.1, textAlign: 'center',
                    whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
                  }}>
                    {s.label}
                  </span>
                </button>
              );
            })}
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
// Rendu markdown + KaTeX mutualisé dans lib/markdown.js (extension marked
// officielle, plus de surface regex maison). La fiche est stockée en JSON
// { title, sections:[{ kind, title, summary, body }] } où `body` est du markdown.
import { renderMarkdown, renderInlineMarkdown } from '../lib/markdown';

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
          {s.explanation && (
            <p className="fiche-section-explanation">{s.explanation}</p>
          )}
        </section>
      ))}
    </div>
  );
}

// ----- Linked objective row ------------------------------------------
// Ligne cliquable vers un objectif lié (Brevet ↔ 3e). Affiche le titre de
// l'objectif + sa matière/chapitre, avec un chevron. Au clic → deep-link.
function LinkedObjectiveRow({ obj, onClick }) {
  const [hover, setHover] = React.useState(false);
  // Fil d'Ariane « Classe · Matière · Chapitre » : workspace.name colle classe
  // et matière ("3eme — Mathématiques"), on le re-sépare sur le tiret cadratin.
  const wsParts = String(obj.workspace?.name || '').split(/\s*[—–-]\s*/).filter(Boolean);
  const context = [...wsParts, obj.thread?.name].filter(Boolean).join(' · ');
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 12, width: '100%',
        textAlign: 'left', cursor: 'pointer',
        background: hover ? 'var(--primary-50, #F2EDFE)' : 'var(--surface)',
        border: `1px solid ${hover ? 'var(--primary-600)' : 'var(--line)'}`,
        borderRadius: 'var(--r-md)', padding: '12px 14px',
        boxShadow: hover ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        transition: 'all 160ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{
          display: 'block', fontFamily: 'var(--font-display)',
          fontSize: 15, fontWeight: 500, color: 'var(--ink-900)',
          lineHeight: 1.3,
        }}>
          {obj.title}
        </span>
        {context && (
          <span style={{
            display: 'block', fontSize: 12, color: 'var(--ink-500)', marginTop: 2,
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}>
            {context}
          </span>
        )}
      </span>
      <LIcon name="chevron-right" size={18} color="var(--primary-600)" />
    </button>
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
