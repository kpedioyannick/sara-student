import React, { useEffect, useMemo, useState } from 'react';
import { Eyebrow, LIcon, Loader } from '../lib/components';
import { fetchExerciseHistory, getCurrentUser } from '../lib/api';
import { useTranslation, intlLocale } from '../lib/i18n';

// Page dédiée — historique des exercices faits par l'élève.
// Source : GET /api/v1/user/exercises/list (enrichi matière/chapitre/objectif).
// Filtrage matière → chapitre côté client (liste complète chargée au montage).
// Clic sur une ligne → ouvre la fiche de l'objectif concerné.

// Libellé FR d'un type de question (fallback = valeur brute prettifiée).
function questionTypeLabel(t, type) {
  const key = `history.qtype.${type}`;
  const tr = t(key);
  if (tr !== key) return tr;
  return String(type || '').replace(/[-_]+/g, ' ');
}

// Date "12 mai, 14:30". createdAt peut arriver en ISO string (Prisma DateTime)
// ou en epoch ms (string numérique) selon le chemin → on gère les deux.
function formatDate(val, lang) {
  if (!val) return '';
  let d;
  if (typeof val === 'number') d = new Date(val);
  else if (/^\d+$/.test(String(val))) d = new Date(Number(val));
  else d = new Date(val);
  if (isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat(intlLocale(lang), {
      day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
    }).format(d);
  } catch (_) { return ''; }
}

// Score affichable : annale/multi-items → "correct/total" ; sinon juste/faux.
function scoreInfo(ex) {
  if (ex.total > 1) {
    const pct = Math.round((ex.correct / ex.total) * 100);
    return { label: `${ex.correct}/${ex.total}`, ok: pct >= 50, pct };
  }
  return { label: null, ok: ex.isCorrect === true, pct: ex.isCorrect ? 100 : 0 };
}

function HistoryView({ onBack, onOpenExercise }) {
  const { t, lang } = useTranslation();
  const [exercises, setExercises] = useState(null); // null = chargement
  const [error, setError] = useState(false);
  const [wsFilter, setWsFilter] = useState('');     // workspaceSlug | ''
  const [thFilter, setThFilter] = useState('');     // threadSlug | ''

  // Charge l'historique au montage.
  useEffect(() => {
    let cancel = false;
    setExercises(null);
    setError(false);
    const user = getCurrentUser();
    fetchExerciseHistory(user?.id)
      .then((d) => { if (!cancel) setExercises(Array.isArray(d?.exercises) ? d.exercises : []); })
      .catch(() => { if (!cancel) { setExercises([]); setError(true); } });
    return () => { cancel = true; };
  }, []);

  // Matières présentes (1ᵉʳ filtre).
  const subjects = useMemo(() => {
    const m = new Map();
    for (const ex of exercises || []) {
      if (ex.workspaceSlug && !m.has(ex.workspaceSlug)) {
        m.set(ex.workspaceSlug, ex.workspaceName || ex.workspaceSlug);
      }
    }
    return [...m.entries()].map(([slug, name]) => ({ slug, name }));
  }, [exercises]);

  // Chapitres présents (filtrés par matière sélectionnée).
  const chapters = useMemo(() => {
    const m = new Map();
    for (const ex of exercises || []) {
      if (wsFilter && ex.workspaceSlug !== wsFilter) continue;
      if (ex.threadSlug && !m.has(ex.threadSlug)) {
        m.set(ex.threadSlug, ex.threadName || ex.threadSlug);
      }
    }
    return [...m.entries()].map(([slug, name]) => ({ slug, name }));
  }, [exercises, wsFilter]);

  // Liste filtrée (déjà triée récent→ancien côté backend).
  const filtered = useMemo(() => {
    return (exercises || []).filter((ex) => {
      if (wsFilter && ex.workspaceSlug !== wsFilter) return false;
      if (thFilter && ex.threadSlug !== thFilter) return false;
      return true;
    });
  }, [exercises, wsFilter, thFilter]);

  const selectStyle = {
    flex: 1, minWidth: 0, height: 40, padding: '0 12px',
    borderRadius: 'var(--r-md)', border: '1px solid var(--line-strong)',
    background: 'var(--surface)', color: 'var(--ink-900)',
    fontFamily: 'var(--font-ui)', fontSize: 13.5, cursor: 'pointer',
    boxShadow: 'var(--shadow-sm)',
  };

  return (
    <div style={{ padding: '24px clamp(12px, 3vw, 50px) 80px', maxWidth: 880, margin: '0 auto' }}>
      {/* Top bar : retour + titre */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
        <button onClick={onBack} title={t('common.back')} aria-label={t('common.back')} style={{
          width: 38, height: 38, borderRadius: 999,
          background: 'var(--surface)', border: '1px solid var(--line-strong)',
          display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', boxShadow: 'var(--shadow-sm)', flexShrink: 0,
        }}>
          <LIcon name="chevron-left" size={16} color="var(--ink-900)" />
        </button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <Eyebrow>{t('history.tag')}</Eyebrow>
          <h1 style={{
            fontFamily: 'var(--font-display)', fontSize: 22, fontWeight: 500,
            letterSpacing: '-0.02em', margin: '4px 0 0', color: 'var(--ink-900)',
          }}>{t('topnav.history')}</h1>
        </div>
        {exercises && (
          <span style={{ fontSize: 13, color: 'var(--ink-500)', flexShrink: 0 }}>
            {t('history.count', { n: filtered.length })}
          </span>
        )}
      </div>

      {/* Filtres matière → chapitre */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
        <select
          value={wsFilter}
          onChange={(e) => { setWsFilter(e.target.value); setThFilter(''); }}
          style={selectStyle}
          aria-label={t('history.filter.subject')}
        >
          <option value="">{t('history.filter.allSubjects')}</option>
          {subjects.map((s) => (
            <option key={s.slug} value={s.slug}>{s.name}</option>
          ))}
        </select>
        <select
          value={thFilter}
          onChange={(e) => setThFilter(e.target.value)}
          style={selectStyle}
          aria-label={t('history.filter.chapter')}
          disabled={chapters.length === 0}
        >
          <option value="">{t('history.filter.allChapters')}</option>
          {chapters.map((c) => (
            <option key={c.slug} value={c.slug}>{c.name}</option>
          ))}
        </select>
      </div>

      {/* Liste */}
      {exercises === null ? (
        <div style={{ padding: '72px 0', display: 'flex', justifyContent: 'center' }}>
          <Loader variant="dots" size={40} color="var(--primary-600)" center={false} />
        </div>
      ) : filtered.length === 0 ? (
        <div style={{
          padding: '64px 24px', textAlign: 'center',
          color: 'var(--ink-500)', fontSize: 14.5, lineHeight: 1.5,
        }}>
          {error ? t('history.error') : t('history.empty')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map((ex) => (
            <HistoryRow
              key={ex.id}
              ex={ex}
              lang={lang}
              t={t}
              onClick={() => onOpenExercise?.(ex)}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function HistoryRow({ ex, lang, t, onClick }) {
  const [hover, setHover] = useState(false);
  const score = scoreInfo(ex);
  // Cliquable seulement si on peut deep-linker vers la fiche de l'objectif.
  const canOpen = !!(ex.workspaceSlug && (ex.threadSubchapterSlug || ex.threadSlug) && ex.objectiveSlug);
  return (
    <button
      onClick={canOpen ? onClick : undefined}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      disabled={!canOpen}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 14, width: '100%',
        textAlign: 'left', cursor: canOpen ? 'pointer' : 'default',
        background: hover && canOpen ? 'var(--primary-50, #F2EDFE)' : 'var(--surface)',
        border: `1px solid ${hover && canOpen ? 'var(--primary-600)' : 'var(--line)'}`,
        borderRadius: 'var(--r-lg)', padding: '14px 16px',
        boxShadow: 'var(--shadow-sm)',
        transition: 'all 150ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      {/* Pastille juste/faux */}
      <span style={{
        flexShrink: 0, marginTop: 2,
        width: 24, height: 24, borderRadius: 999,
        background: score.ok ? 'var(--gold-500, #E0A82E)' : 'var(--surface-sunk)',
        border: score.ok ? 'none' : '1px solid var(--line-strong)',
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <LIcon name={score.ok ? 'check' : 'x'} size={14}
          color={score.ok ? 'white' : 'var(--ink-500)'} strokeWidth={2.5} />
      </span>

      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{
          display: 'block', fontFamily: 'var(--font-display)',
          fontSize: 15, fontWeight: 500, color: 'var(--ink-900)', lineHeight: 1.3,
        }}>
          {ex.objectiveTitle || ex.competence || t('history.untitled')}
        </span>
        <span style={{
          display: 'block', fontSize: 12.5, color: 'var(--ink-500)', marginTop: 3,
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {[ex.workspaceName, ex.threadName].filter(Boolean).join(' · ')}
        </span>
        <span style={{
          display: 'flex', alignItems: 'center', gap: 8, marginTop: 7,
          fontSize: 12, color: 'var(--ink-500)', flexWrap: 'wrap',
        }}>
          <span style={{
            padding: '2px 8px', borderRadius: 999,
            background: 'var(--surface-sunk)', color: 'var(--ink-700)', fontWeight: 600,
          }}>{questionTypeLabel(t, ex.questionType)}</span>
          {score.label && (
            <span style={{ fontWeight: 700, color: score.ok ? 'var(--ink-900)' : 'var(--ink-700)' }}>
              {score.label}
            </span>
          )}
          <span>·</span>
          <span>{formatDate(ex.createdAt, lang)}</span>
        </span>
      </span>

      {canOpen && (
        <LIcon name="chevron-right" size={18} color="var(--primary-600)" style={{ marginTop: 4, flexShrink: 0 }} />
      )}
    </button>
  );
}

export default HistoryView;
