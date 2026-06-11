import React, { useEffect, useState } from 'react';
import { Button, Chip, LIcon, ProgressBar } from '../lib/components';
import { fetchObjectiveProgress, getCurrentUser, fetchThreadAnnales } from '../lib/api';
import { groupAnnaleSessions } from '../lib/annales';
import { useTranslation } from '../lib/i18n';
import { firstUnvalidatedIndex, isValidated } from '../lib/coach/context';

// Right-side sheet that slides in to show a chapter's objectives.
// Data fournie par App.jsx via props `thread` (le chapitre) + `objectives`.
// Progression : on lit le `status` par objectif renvoyé par le backend
// (objectivesProgression.js) — aucune règle de validation côté front.
function ChapterSheet({ chapterId, thread, objectives = [], currentClass, isOpen, onClose, onOpenObjective, onLaunchAnnaleSession }) {
  const { t } = useTranslation();
  // Map threadObjectiveId → progression { attempted, correct, successRate, status }.
  const [progressByObj, setProgressByObj] = useState({});
  const attemptedOf = (id) => progressByObj[id]?.attempted || 0;
  // Annales du chapitre, groupées par session (sujet d'examen complet).
  const [annaleSessions, setAnnaleSessions] = useState([]);
  // Sous-vue "choix de la session" (Étape 1 de l'annale complète).
  const [showAnnales, setShowAnnales] = useState(false);

  // Lock body scroll while open
  React.useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handler = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', handler);
    };
  }, [isOpen, onClose]);

  // Charge la progression réelle (exos par objectif) à l'ouverture.
  useEffect(() => {
    if (!isOpen || !thread?.id) return;
    let cancel = false;
    const userId = getCurrentUser()?.id;
    fetchObjectiveProgress(thread.id, userId)
      .then((d) => {
        if (cancel) return;
        const map = {};
        for (const o of d?.objectives || []) map[o.id] = o;
        setProgressByObj(map);
      })
      .catch(() => { if (!cancel) setProgressByObj({}); });
    return () => { cancel = true; };
  }, [isOpen, thread?.id]);

  // Charge les annales du chapitre (toutes compétences) → sessions groupées.
  useEffect(() => {
    if (!isOpen || !thread?.id) { setAnnaleSessions([]); return; }
    let cancel = false;
    fetchThreadAnnales(thread.id)
      .then((d) => { if (!cancel) setAnnaleSessions(groupAnnaleSessions(d?.annales || [])); })
      .catch(() => { if (!cancel) setAnnaleSessions([]); });
    return () => { cancel = true; };
  }, [isOpen, thread?.id]);

  // Referme la sous-vue annales quand le sheet se ferme / change de chapitre.
  useEffect(() => { setShowAnnales(false); }, [isOpen, thread?.id]);

  if (!chapterId && !thread) return null;
  const chapter = thread || { title: '', name: '', summary: '' };
  const total = objectives.length;
  // Statut (validé/…) déterminé par le backend (champ status). Le front ne fait que lire.
  const validated = objectives.filter((o) => isValidated(progressByObj[o.id])).length;
  // % = objectifs validés / total.
  const pct = total ? Math.round((validated / total) * 100) : 0;
  // Prochaine cible : 1ᵉʳ objectif non validé (remplace le "objectif 3" hardcodé).
  const nextIdx = firstUnvalidatedIndex(objectives, progressByObj);

  return (
    <>
      {/* Scrim — very subtle, just enough to focus attention */}
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0,
          background: 'rgba(26, 24, 20, 0.18)',
          opacity: isOpen ? 1 : 0,
          pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'opacity 240ms var(--ease-out)',
          zIndex: 80,
        }}
      />

      {/* Sheet */}
      <aside style={{
        position: 'fixed', top: 0, right: 0, bottom: 0,
        width: 'min(540px, 92vw)',
        background: 'var(--surface)',
        boxShadow: 'var(--shadow-xl)',
        zIndex: 90,
        transform: isOpen ? 'translateX(0)' : 'translateX(100%)',
        transition: 'transform 320ms var(--ease-out)',
        display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
        fontFamily: 'var(--font-ui)',
      }}>
        {/* Header — sticky */}
        <div style={{
          padding: '20px 28px 18px',
          borderBottom: '1px solid var(--line)',
          background: 'var(--surface)',
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
            marginBottom: 14,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Chip tone="primary">{t('chapter.tag.mathematics')}</Chip>
              <Chip tone="college" dot="#2F8A74">{currentClass?.label || t('chapter.tag.fallbackClass')}</Chip>
            </div>
            <button
              onClick={onClose}
              aria-label={t('common.close')}
              style={{
                width: 36, height: 36, borderRadius: 'var(--r-md)',
                background: 'var(--surface-sunk)', border: 'none',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', color: 'var(--ink-700)',
              }}
            >
              <LIcon name="x" size={18} color="var(--ink-700)" />
            </button>
          </div>
          <h2 style={{
            fontFamily: 'var(--font-display)',
            fontSize: 28, fontWeight: 500, letterSpacing: '-0.01em',
            margin: '0 0 6px', color: 'var(--ink-900)', lineHeight: 1.15,
          }}>{chapter.name || chapter.title}</h2>
          <p style={{
            margin: '0 0 18px', fontSize: 14.5,
            color: 'var(--ink-500)', lineHeight: 1.5,
          }}>{chapter.summary || ''}</p>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-700)' }}>{t('chapter.progress')}</span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12.5, fontWeight: 600, color: 'var(--ink-700)', whiteSpace: 'nowrap' }}>
              {validated} / {total} · {pct}&nbsp;%
            </span>
          </div>
          <ProgressBar value={pct} total={100} />
        </div>

        {/* Body — scrollable : soit la sélection de session d'annale, soit les objectifs */}
        <div style={{ flex: 1, overflow: 'auto', padding: '18px 16px 24px' }}>
          {showAnnales ? (
            <AnnaleSessionPicker
              sessions={annaleSessions}
              onBack={() => setShowAnnales(false)}
              onPick={(s) => onLaunchAnnaleSession?.(s.items, s.sessionLabel)}
            />
          ) : (
            <>
              {/* CTA annale complète (chapitre) — seulement si des annales existent */}
              {annaleSessions.length > 0 && (
                <button
                  onClick={() => setShowAnnales(true)}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 12, width: '100%',
                    textAlign: 'left', margin: '0 0 18px', padding: '14px 16px',
                    background: '#FBEFE7', border: '1px solid #F0D5C4',
                    borderRadius: 'var(--r-md)', cursor: 'pointer',
                    fontFamily: 'var(--font-ui)',
                  }}
                >
                  <span style={{ fontSize: 26, lineHeight: 1 }}>📄</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: 'block', fontSize: 15, fontWeight: 700, color: '#7A2E0E' }}>
                      {t('annale.cta.title')}
                    </span>
                    <span style={{ display: 'block', fontSize: 12.5, color: '#9A5B3E', marginTop: 2 }}>
                      {t('annale.cta.sub', { count: annaleSessions.length })}
                    </span>
                  </span>
                  <LIcon name="chevron-right" size={18} color="#C2410C" />
                </button>
              )}

              <div style={{
                fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
                textTransform: 'uppercase', color: 'var(--ink-500)',
                padding: '0 12px 8px',
              }}>
                {t('chapter.objectivesHeader', { total })}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {objectives.map((obj, i) => (
                  <ObjectiveSheetRow
                    key={obj.id}
                    index={i + 1}
                    objective={obj}
                    exosCount={attemptedOf(obj.id)}
                    progress={progressByObj[obj.id]}
                    onOpen={() => onOpenObjective(i)}
                  />
                ))}
              </div>
            </>
          )}
        </div>

        {/* Footer CTA */}
        <div style={{
          padding: '14px 20px',
          borderTop: '1px solid var(--line)',
          background: 'var(--paper)',
          display: 'flex', justifyContent: 'flex-end', alignItems: 'center',
          gap: 12, flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            {nextIdx >= 0 ? (
              <>
                <span style={{ fontSize: 13, color: 'var(--ink-500)' }}>
                  {t('chapter.resumeAt')} <strong style={{ color: 'var(--ink-900)' }}>{nextIdx + 1}</strong>
                </span>
                <Button variant="primary" size="md" onClick={() => onOpenObjective(nextIdx)} rightIcon={<LIcon name="arrow-right" size={16} />}>
                  {t('chapter.resume')}
                </Button>
              </>
            ) : total > 0 ? (
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--gold-700, #7A5A12)' }}>
                {t('coach.celebrate.chapter')}
              </span>
            ) : null}
          </div>
        </div>
      </aside>
    </>
  );
}

function ObjectiveSheetRow({ index, objective, exosCount = 0, progress, onOpen }) {
  const { t } = useTranslation();
  const [hover, setHover] = React.useState(false);
  const done = isValidated(progress);
  const started = exosCount > 0 && !done;
  return (
    <div
      onClick={onOpen}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        // alignItems: 'flex-start' au lieu de 'center' pour que le numéro reste en haut
        // quand l'objectif fait plusieurs lignes
        display: 'flex', alignItems: 'flex-start', gap: 12,
        padding: '10px 12px',
        background: hover ? 'var(--surface-sunk)' : 'transparent',
        borderRadius: 'var(--r-md)',
        cursor: 'pointer',
        transition: 'background 120ms var(--ease-out)',
      }}
    >
      <div style={{
        width: 28, height: 28, flexShrink: 0,
        borderRadius: 999,
        background: done ? 'var(--gold-500)' : (started ? 'var(--primary-600)' : 'var(--paper-deep)'),
        color: (done || started) ? 'white' : 'var(--ink-500)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        fontFamily: 'var(--font-ui)', fontSize: 11, fontWeight: 700,
        marginTop: 1, // léger ajustement vertical avec le texte multi-ligne
      }}>
        {done ? <LIcon name="check" size={14} color="white" strokeWidth={2.5} /> : index}
      </div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 14, fontWeight: 500,
          color: 'var(--ink-900)',
          textDecoration: done ? 'line-through' : 'none',
          textDecorationColor: 'var(--ink-300)',
          // Pas de troncature : on autorise le wrap multi-ligne pour les objectifs longs
          whiteSpace: 'normal',
          wordBreak: 'break-word',
          lineHeight: 1.35,
        }}>
          {objective.title}
        </div>
        {/* Compteur d'exercices : X / requis */}
        <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 8px', borderRadius: 999,
            fontFamily: 'var(--font-mono)', fontSize: 10.5, fontWeight: 700,
            background: done ? '#D6F5E5' : (started ? '#FCEBC2' : 'var(--surface-sunk)'),
            color: done ? '#0F4D32' : (started ? '#5C3A02' : 'var(--ink-500)'),
            border: `1px solid ${done ? '#BFEED7' : (started ? '#F8DD9E' : 'var(--line)')}`,
          }}>
            {exosCount} {t('chapter.exos')}
          </span>
          {done && (
            <span style={{ fontSize: 11, fontWeight: 700, color: '#0F4D32' }}>{t('chapter.objDone')}</span>
          )}
        </div>
        {objective.current && (
          <div style={{ marginTop: 3 }}>
            <Chip tone="primary">{t('chapter.inProgress')}</Chip>
          </div>
        )}
        {!objective.hasFiche && (
          <div style={{ fontSize: 11.5, color: 'var(--ink-400)', fontStyle: 'italic', fontFamily: 'var(--font-display)', marginTop: 2 }}>
            {t('chapter.ficheComing')}
          </div>
        )}
      </div>
      <LIcon name="chevron-right" size={16} color={hover ? 'var(--primary-600)' : 'var(--ink-400)'} />
    </div>
  );
}

// Étape 1 de "l'annale complète" : liste des sessions (sujets d'examen) du chapitre.
// Un clic sur une session → onPick(session) → ouvre la session paginée (ContentSheet).
function AnnaleSessionPicker({ sessions = [], onBack, onPick }) {
  const { t } = useTranslation();
  return (
    <div>
      <button
        onClick={onBack}
        style={{
          display: 'inline-flex', alignItems: 'center', gap: 6, marginBottom: 14,
          border: 'none', background: 'transparent', cursor: 'pointer',
          color: 'var(--ink-700)', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13,
          padding: '4px 6px',
        }}
      >
        <LIcon name="arrow-left" size={15} color="currentColor" /> {t('common.back')}
      </button>
      <div style={{
        fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
        textTransform: 'uppercase', color: 'var(--ink-500)', padding: '0 6px 10px',
      }}>
        {t('annale.picker.header')}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {sessions.map((s) => (
          <button
            key={s.session}
            onClick={() => onPick(s)}
            style={{
              display: 'flex', alignItems: 'center', gap: 12, width: '100%', textAlign: 'left',
              padding: '14px 16px', background: 'var(--surface)', border: '1px solid var(--line-strong)',
              borderRadius: 'var(--r-md)', cursor: 'pointer', fontFamily: 'var(--font-ui)',
            }}
          >
            <span style={{ fontSize: 22, lineHeight: 1 }}>📄</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ display: 'block', fontSize: 15, fontWeight: 600, color: 'var(--ink-900)' }}>
                {s.sessionLabel || s.session}
              </span>
              <span style={{ display: 'block', fontSize: 12.5, color: 'var(--ink-500)', marginTop: 2 }}>
                {t('annale.picker.exoCount', { count: s.items.length })}
              </span>
            </span>
            <LIcon name="chevron-right" size={16} color="var(--ink-400)" />
          </button>
        ))}
      </div>
    </div>
  );
}

export default ChapterSheet;
