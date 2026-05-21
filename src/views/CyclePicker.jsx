import React, { useState } from 'react';
import { Eyebrow, cycleColor } from '../lib/components';
import { useTranslation } from '../lib/i18n';

// Screen 1 — Cycle / class picker
// `cycles` est fetché par App.jsx depuis /api/v1/student/catalog et passé en
// prop. Chaque classe.hasContent indique si la BDD a au moins 1 workspace pour
// cette classe ; les classes vides sont gris\xc3\xa9es.
function CyclePicker({ cycles = [], onSelectClass }) {
  const { t } = useTranslation();
  const CYCLES = cycles;

  return (
    <div style={{ padding: '56px clamp(12px, 3vw, 50px) 80px' }}>
      <Eyebrow>{t('cycle.eyebrow')}</Eyebrow>
      <h1 style={{
        fontFamily: 'var(--font-display)',
        fontSize: 56, fontWeight: 500, letterSpacing: '-0.02em',
        lineHeight: 1.05, margin: '14px 0 6px',
        color: 'var(--ink-900)',
      }}>
        {t('cycle.h1.line1')}<br />
        <span style={{ fontStyle: 'italic', color: 'var(--primary-600)' }}>{t('cycle.h1.line2')}</span>
      </h1>
      <p style={{
        fontSize: 18, lineHeight: 1.5,
        color: 'var(--ink-500)',
        maxWidth: 540, margin: '0 0 48px',
      }}>
        {t('cycle.subtitle')}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
        {CYCLES.map((cycle) => {
          const c = cycleColor(cycle.id);
          return (
            <div key={cycle.id}>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 14 }}>
                <span style={{ width: 10, height: 10, borderRadius: 999, background: c.solid }} />
                <h2 style={{
                  fontFamily: 'var(--font-display)',
                  fontSize: 26, fontWeight: 500, color: 'var(--ink-900)',
                  margin: 0, letterSpacing: '-0.01em',
                }}>{cycle.label}</h2>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-500)', marginLeft: 'auto', whiteSpace: 'nowrap' }}>
                  {cycle.classes.length} {t('cycle.classesCount')}
                </span>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
                {cycle.classes.map((cls) => (
                  <ClassTile
                    key={cls.id}
                    cls={cls}
                    cycle={cycle}
                    onSelect={() => onSelectClass({ cycleId: cycle.id, classId: cls.id, classSlug: cls.slug || cls.id, label: cls.label })}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ClassTile({ cls, cycle, onSelect }) {
  const { t } = useTranslation();
  const [hover, setHover] = React.useState(false);
  const c = cycleColor(cycle.id);
  const hasContent = cls.hasContent !== false;
  return (
    <button
      onClick={hasContent ? onSelect : undefined}
      disabled={!hasContent}
      onMouseEnter={() => hasContent && setHover(true)}
      onMouseLeave={() => setHover(false)}
      title={hasContent ? '' : t('cycle.noContent')}
      style={{
        background: !hasContent ? 'var(--paper-deep)' : (hover ? c.bg : 'var(--surface)'),
        border: hover && hasContent ? `1px solid ${c.solid}` : '1px solid var(--line)',
        borderRadius: 'var(--r-lg)',
        padding: '22px 18px',
        cursor: hasContent ? 'pointer' : 'not-allowed',
        opacity: hasContent ? 1 : 0.5,
        textAlign: 'left',
        boxShadow: hover && hasContent ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        transform: hover && hasContent ? 'translateY(-2px)' : 'none',
        transition: 'all 180ms var(--ease-out)',
        display: 'flex', flexDirection: 'column', gap: 6,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <span style={{
        fontFamily: 'var(--font-display)',
        fontSize: 28, fontWeight: 500,
        color: hover ? c.fg : 'var(--ink-900)',
        letterSpacing: '-0.01em', lineHeight: 1,
      }}>
        {cls.label}
      </span>
      <span style={{
        fontSize: 11, fontWeight: 600,
        letterSpacing: '0.06em', textTransform: 'uppercase',
        color: hover ? c.solid : 'var(--ink-400)',
      }}>
        {cycle.label}
      </span>
    </button>
  );
}

export default CyclePicker;
