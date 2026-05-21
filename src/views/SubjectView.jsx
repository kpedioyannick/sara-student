import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Card, Chip, Eyebrow, LIcon, ProgressBar } from '../lib/components';
import { fetchThreads, createChapterLLM, fetchObjectiveProgressByWorkspace, getCurrentUser } from '../lib/api';
import { useTranslation } from '../lib/i18n';
import { getSchedule } from '../lib/schedule';
import { deriveStatus, isoDate, dayKeyFromDate } from '../lib/tasks';
import { buildCoachContext } from '../lib/coach/context';
import { pickCoachMessage } from '../lib/coach/engine';
import { getStreak, wasActiveToday, getOpenedActivities } from '../lib/coachState';
import CoachBubble from './CoachBubble';

const STREAK_RISK_HOUR = 17; // à partir de cette heure, on alerte sur la série en danger

// Screen 2 — Subject (matière) view : onglets matières + grille de chapitres.
// Carte "+ Nouveau chapitre" en fin de grille → modal saisie titre → POST
// /api/workspace/:slug/thread/new-llm (reformulation + création + seed objectifs
// async). Auto-refresh toutes les 5s tant qu'un thread est pending|seeded.
function SubjectView({ currentClass, subjects = [], onOpenChapter, onOpenPlanning }) {
  const { t } = useTranslation();
  const [activeSubjectSlug, setActiveSubjectSlug] = useState(subjects[0]?.slug || null);

  // ─── Coach : bandeau "aujourd'hui" (nb de séances à faire ce jour) ────────
  const [todayStats, setTodayStats] = useState({ dueCount: 0, lateCount: 0, failCount: 0 });
  useEffect(() => {
    let cancel = false;
    getSchedule()
      .then((s) => {
        if (cancel) return;
        const slots = s?.slots || [];
        const now = new Date();
        const todayIso = isoDate(now);
        const todayKey = dayKeyFromDate(now);
        let dueCount = 0, lateCount = 0, failCount = 0;
        for (const tk of slots) {
          const st = deriveStatus(tk, now);
          if (st === 'late') lateCount++;
          else if (st === 'fail') failCount++;
          const here = (tk.recurrence === 'once' && tk.date === todayIso)
                    || (tk.recurrence === 'weekly' && tk.dayOfWeek === todayKey)
                    || (tk.recurrence === 'daily');
          if (here && (st === 'open' || st === 'pending' || st === 'late')) dueCount++;
        }
        setTodayStats({ dueCount, lateCount, failCount });
      })
      .catch(() => { if (!cancel) setTodayStats({ dueCount: 0, lateCount: 0, failCount: 0 }); });
    return () => { cancel = true; };
  }, []);

  const [threads, setThreads] = useState([]);
  const [loadingThreads, setLoadingThreads] = useState(false);
  const [creating, setCreating] = useState(false); // boolean for modal open

  useEffect(() => {
    if (!subjects.length) return;
    if (!activeSubjectSlug || !subjects.find((s) => s.slug === activeSubjectSlug)) {
      setActiveSubjectSlug(subjects[0].slug);
    }
  }, [subjects, activeSubjectSlug]);

  const reloadThreads = (slug) => {
    if (!slug) return Promise.resolve();
    return fetchThreads(slug)
      .then((d) => setThreads(d.threads || []))
      .catch(() => setThreads([]));
  };

  useEffect(() => {
    if (!activeSubjectSlug) return;
    setLoadingThreads(true);
    reloadThreads(activeSubjectSlug).finally(() => setLoadingThreads(false));
  }, [activeSubjectSlug]);

  // Polling pendant qu'au moins un thread est en cours de génération.
  const anyPending = threads.some((t) => t.status && t.status !== 'ready');
  const slugRef = useRef(activeSubjectSlug);
  slugRef.current = activeSubjectSlug;
  useEffect(() => {
    if (!anyPending) return;
    const id = setInterval(() => reloadThreads(slugRef.current), 5000);
    return () => clearInterval(id);
  }, [anyPending]);

  const activeSubject = subjects.find((s) => s.slug === activeSubjectSlug);

  // Progression réelle par chapitre (1 requête by-workspace). Map threadId → { total, validated, inProgress }.
  const [chapterProgress, setChapterProgress] = useState({});
  useEffect(() => {
    const wsId = activeSubject?.id;
    if (!wsId) { setChapterProgress({}); return; }
    let cancel = false;
    const userId = getCurrentUser()?.id;
    fetchObjectiveProgressByWorkspace(wsId, userId)
      .then((d) => { if (!cancel) setChapterProgress(d?.progress || {}); })
      .catch(() => { if (!cancel) setChapterProgress({}); });
    return () => { cancel = true; };
  }, [activeSubject?.id]);

  const totalObjectives = threads.reduce((s, t) => s + (t.objectivesTotal || 0), 0);
  const validatedObjectives = threads.reduce((s, t) => s + (chapterProgress[t.id]?.validated || 0), 0);
  const pct = totalObjectives ? Math.round((validatedObjectives / totalObjectives) * 100) : 0;

  // ─── Coach (déclaré APRÈS threads + chapterProgress dont il dépend) ─────────
  // Chapitre le plus avancé (≥50 %) mais pas terminé → cible du nudge C4.
  const almostDone = useMemo(() => {
    let best = null;
    for (const th of threads) {
      const p = chapterProgress[th.id];
      const tot = th.objectivesTotal || p?.total || 0;
      const validated = p?.validated || 0;
      if (!tot || validated === 0 || validated >= tot) continue;
      const ratio = validated / tot;
      if (ratio < 0.5) continue;
      if (!best || ratio > best.ratio) {
        best = { ratio, remaining: tot - validated, name: th.name, slug: th.subchapterSlug || th.slug };
      }
    }
    return best;
  }, [threads, chapterProgress]);

  // Série en danger (D5, version au chargement) : série ≥2 j, rien fait aujourd'hui, le soir.
  const streakValue = getStreak();
  const streakAtRisk = streakValue >= 2 && !wasActiveToday() && new Date().getHours() >= STREAK_RISK_HOUR;
  // Abandon (E4) : exos ouverts jamais terminés.
  const abandonedCount = getOpenedActivities().length;

  const coachMsg = useMemo(
    () => pickCoachMessage(buildCoachContext({
      surface: 'home',
      today: { ...todayStats, almostDone, streakAtRisk, streak: streakValue, abandonedCount },
    })),
    [todayStats, almostDone, streakAtRisk, streakValue, abandonedCount]
  );
  const handleCoachAction = (action) => {
    if (action === 'open-planning') onOpenPlanning?.();
    else if (action === 'open-chapter' && almostDone) onOpenChapter?.(activeSubjectSlug, almostDone.slug);
  };

  async function handleCreate(rawTitle) {
    if (!activeSubjectSlug) return;
    const { thread } = await createChapterLLM(activeSubjectSlug, rawTitle);
    setCreating(false);
    // Refresh la liste pour que la nouvelle carte apparaisse (status=pending)
    await reloadThreads(activeSubjectSlug);
    // Ouvre le sheet du nouveau chapitre (ChapterSheet affichera "génération en cours"
    // tant que les objectifs ne sont pas dispo)
    if (thread?.slug) onOpenChapter(activeSubjectSlug, thread.slug);
  }

  return (
    <div style={{ padding: '40px clamp(12px, 3vw, 50px) 80px' }}>

      {coachMsg && (
        <div style={{ marginBottom: 24 }}>
          <CoachBubble msg={coachMsg} onAction={handleCoachAction} />
        </div>
      )}

      <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginBottom: 28 }}>
        <div>
          <Eyebrow>{currentClass?.label || ''} {activeSubject ? `· ${activeSubject.shortName}` : ''}</Eyebrow>
          <h1 style={{
            fontFamily: 'var(--font-display)',
            fontSize: 44, fontWeight: 500, letterSpacing: '-0.02em',
            margin: '10px 0 0', color: 'var(--ink-900)', lineHeight: 1.1,
          }}>{t('subject.h1')}</h1>
        </div>
        <div style={{ textAlign: 'right' }}>
          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 13, color: 'var(--ink-500)', whiteSpace: 'nowrap' }}>
            {validatedObjectives} / {totalObjectives} {t('subject.objectives')} · {pct}&nbsp;%
          </div>
          <div style={{ width: 220, marginTop: 8 }}>
            <ProgressBar value={validatedObjectives} total={totalObjectives || 1} height={6} />
          </div>
        </div>
      </div>

      {subjects.length > 1 && (
        <div style={{
          display: 'flex', gap: 6, marginBottom: 28,
          padding: 4, background: 'var(--paper-deep)',
          borderRadius: 'var(--r-md)', width: 'fit-content',
          flexWrap: 'wrap', maxWidth: '100%',
        }}>
          {subjects.map((sub) => (
            <button
              key={sub.slug}
              onClick={() => setActiveSubjectSlug(sub.slug)}
              style={{
                padding: '8px 16px',
                borderRadius: 'var(--r-sm)',
                border: 'none',
                background: activeSubjectSlug === sub.slug ? 'var(--surface)' : 'transparent',
                boxShadow: activeSubjectSlug === sub.slug ? 'var(--shadow-sm)' : 'none',
                fontFamily: 'var(--font-ui)',
                fontSize: 13, fontWeight: 600,
                color: activeSubjectSlug === sub.slug ? 'var(--ink-900)' : 'var(--ink-500)',
                cursor: 'pointer',
                display: 'inline-flex', alignItems: 'center', gap: 8,
              }}
            >
              {sub.shortName}
            </button>
          ))}
        </div>
      )}

      <div style={{ marginTop: 32 }}>
        <h2 style={{
          fontFamily: 'var(--font-display)',
          fontSize: 22, fontWeight: 500, letterSpacing: '-0.01em',
          margin: '0 0 16px', color: 'var(--ink-900)',
        }}>{t('subject.allChapters')}</h2>
        {loadingThreads ? (
          <p style={{ color: 'var(--ink-500)' }}>{t('common.loading')}</p>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(280px, 1fr))', gap: 14 }}>
            {threads.map((th) => (
              <ChapterCard
                key={th.id}
                thread={th}
                progress={chapterProgress[th.id]}
                onOpen={() => onOpenChapter(activeSubjectSlug, th.subchapterSlug || th.slug)}
              />
            ))}
            {activeSubjectSlug && (
              <NewChapterCard onClick={() => setCreating(true)} />
            )}
          </div>
        )}
      </div>

      {creating && (
        <NewChapterModal
          subjectLabel={activeSubject?.shortName || activeSubject?.name || t('subject.thisSubjectFallback')}
          onCancel={() => setCreating(false)}
          onCreate={handleCreate}
        />
      )}
    </div>
  );
}

function ChapterCard({ thread, progress, onOpen }) {
  const { t } = useTranslation();
  const total = thread.objectivesTotal || progress?.total || 0;
  const validated = progress?.validated || 0;
  const pct = total ? Math.round((validated / total) * 100) : 0;
  const status = thread.status || 'ready';
  const isProvisioning = status !== 'ready';

  return (
    <Card onClick={onOpen} padding={22}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12 }}>
        <Eyebrow>{t('subject.chapterTag')}</Eyebrow>
        {status === 'pending' && <StatusBadge label={t('subject.statusGenerating')} pulse />}
        {status === 'ready' && total === 0 && <Chip tone="outline">{t('subject.statusEmpty')}</Chip>}
      </div>
      <h3 style={{
        fontFamily: 'var(--font-display)',
        fontSize: 22, fontWeight: 500, letterSpacing: '-0.01em',
        margin: '8px 0 12px', color: 'var(--ink-900)', lineHeight: 1.2,
      }}>
        {thread.name}
      </h3>
      {isProvisioning && status === 'pending' ? (
        <div style={{ fontSize: 13, color: 'var(--ink-500)', fontStyle: 'italic' }}>
          {t('subject.preparingObjectives')}
        </div>
      ) : (
        <>
          <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 8 }}>
            <span style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
              {validated} / {total} {t('subject.objectives')}
            </span>
            <span style={{
              fontFamily: 'var(--font-mono)', fontSize: 12.5, fontWeight: 600,
              color: pct >= 80 ? 'var(--gold-700)' : 'var(--ink-700)',
              whiteSpace: 'nowrap',
            }}>
              {pct}&nbsp;%
            </span>
          </div>
          <ProgressBar value={validated} total={total || 1} />
        </>
      )}
    </Card>
  );
}

function StatusBadge({ label, pulse = false }) {
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      fontSize: 11, fontWeight: 600,
      padding: '3px 8px',
      borderRadius: 999,
      background: 'rgba(232, 137, 41, 0.12)',
      color: '#9a4c0c',
      border: '1px solid rgba(232, 137, 41, 0.3)',
    }}>
      <span style={{
        width: 6, height: 6, borderRadius: 999, background: '#E08929',
        animation: pulse ? 'sara-pulse 1.4s ease-in-out infinite' : 'none',
      }} />
      {label}
      <style>{`
        @keyframes sara-pulse {
          0%, 100% { opacity: 0.4; }
          50% { opacity: 1; }
        }
      `}</style>
    </span>
  );
}

function NewChapterCard({ onClick }) {
  const { t } = useTranslation();
  const [hover, setHover] = useState(false);
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex', flexDirection: 'column',
        alignItems: 'center', justifyContent: 'center',
        gap: 10,
        padding: 22,
        minHeight: 170,
        background: hover ? 'var(--surface-sunk)' : 'transparent',
        border: `2px dashed ${hover ? 'var(--primary-600)' : 'var(--line-strong)'}`,
        borderRadius: 'var(--r-lg)',
        cursor: 'pointer',
        transition: 'all 160ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
        color: hover ? 'var(--primary-600)' : 'var(--ink-500)',
      }}
    >
      <div style={{
        width: 44, height: 44, borderRadius: 999,
        background: hover ? 'var(--primary-600)' : 'var(--surface)',
        border: `1px solid ${hover ? 'var(--primary-600)' : 'var(--line-strong)'}`,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        transition: 'all 160ms var(--ease-out)',
      }}>
        <LIcon name="plus" size={22} color={hover ? 'white' : 'var(--ink-700)'} strokeWidth={2.25} />
      </div>
      <span style={{ fontSize: 14, fontWeight: 600 }}>{t('subject.newChapter')}</span>
    </button>
  );
}

function NewChapterModal({ subjectLabel, onCancel, onCreate }) {
  const { t } = useTranslation();
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setErr(null);
    if (title.trim().length < 2) {
      setErr(t('subject.newChapter.errTitleShort'));
      return;
    }
    setBusy(true);
    try {
      await onCreate(title.trim());
    } catch (e) {
      setErr(e?.message || t('subject.newChapter.errCreate'));
      setBusy(false);
    }
  }

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(26, 24, 20, 0.45)',
        zIndex: 100,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20, fontFamily: 'var(--font-ui)',
      }}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        style={{
          background: 'var(--surface)', borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)',
          width: 'min(460px, 100%)',
          padding: 24, display: 'flex', flexDirection: 'column', gap: 16,
        }}
      >
        <div>
          <Eyebrow>{t('subject.newChapter.eyebrow')}</Eyebrow>
          <h3 style={{
            margin: '8px 0 4px', fontFamily: 'var(--font-display)',
            fontSize: 22, fontWeight: 500, color: 'var(--ink-900)',
          }}>
            {t('subject.newChapter.h3')}
          </h3>
          <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-500)', lineHeight: 1.5 }}>
            {t('subject.newChapter.subtitle', { subject: subjectLabel })}
          </p>
        </div>

        <input
          autoFocus
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={t('subject.newChapter.placeholder')}
          maxLength={120}
          style={{
            width: '100%', padding: '12px 14px', fontSize: 15,
            fontFamily: 'var(--font-ui)',
            background: 'var(--surface)',
            border: '1px solid var(--line-strong)',
            borderRadius: 'var(--r-sm)',
            color: 'var(--ink-900)',
            boxSizing: 'border-box',
          }}
        />

        {err && (
          <div style={{
            background: '#FEF2F2', color: '#991B1B',
            padding: '10px 12px', borderRadius: 8,
            fontSize: 13, border: '1px solid #FECACA',
          }}>{err}</div>
        )}

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
          <button type="button" onClick={onCancel} disabled={busy} style={{
            padding: '9px 16px',
            background: 'var(--surface-sunk)', color: 'var(--ink-700)',
            border: '1px solid var(--line)', borderRadius: 'var(--r-sm)',
            fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600,
            cursor: 'pointer',
          }}>
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={busy} style={{
            padding: '9px 16px',
            background: 'var(--primary-600)', color: 'white',
            border: 'none', borderRadius: 'var(--r-sm)',
            fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600,
            cursor: 'pointer', opacity: busy ? 0.6 : 1,
          }}>
            {busy ? t('common.creating') : t('subject.newChapter.create')}
          </button>
        </div>
      </form>
    </div>
  );
}

export default SubjectView;
