import React from 'react';
import { LIcon } from '../lib/components';
import { useTranslation } from '../lib/i18n';
import logoMark from '../assets/logo-mark.svg';

// Persona Sara. Affiche un message produit par le moteur coach
// (lib/coach/engine.js) : avatar + bulle + CTA optionnel.
//   - surface 'inline'   → carte dans le flux de l'écran
//   - surface 'floating' → toast persona (coin bas-droite, dismissible)
// Le clic CTA remonte via onAction(msg.cta.action) ; l'hôte dispatche.

const TONES = {
  celebrate: { bg: 'var(--gold-100, #FBF0D0)',   fg: 'var(--gold-700, #7A5A12)',    accent: 'var(--gold-500, #E0B23B)' },
  encourage: { bg: 'var(--primary-50, #F2EDFE)', fg: 'var(--primary-700, #3F2A86)', accent: 'var(--primary-600, #5B3FD6)' },
  reassure:  { bg: '#FFF0F4',                     fg: '#6A0F33',                     accent: '#EC4880' },
  nudge:     { bg: '#E6FAF1',                     fg: '#0F4D32',                     accent: '#0E9F6E' },
  remind:    { bg: '#FFF1E7',                     fg: '#5B2E07',                     accent: '#E07A36' },
  info:      { bg: 'var(--surface-sunk)',         fg: 'var(--ink-700)',              accent: 'var(--ink-500)' },
};

function CoachBubble({ msg, onAction, onDismiss }) {
  const { t } = useTranslation();
  if (!msg) return null;
  const tone = TONES[msg.tone] || TONES.info;
  const floating = msg.surface === 'floating';
  const text = t(msg.textKey, msg.vars);

  const card = (
    <div
      role="status"
      style={{
        display: 'flex', alignItems: 'center', gap: 12,
        background: tone.bg,
        border: `1px solid ${tone.accent}33`,
        borderRadius: 'var(--r-lg)',
        padding: '12px 14px',
        boxShadow: floating ? 'var(--shadow-lg)' : 'var(--shadow-sm)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      <span style={{
        width: 34, height: 34, flexShrink: 0, borderRadius: 999,
        background: 'var(--surface)', border: `1px solid ${tone.accent}55`,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      }}>
        <img src={logoMark} width={20} height={20} alt="" />
      </span>

      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{
          fontSize: 10.5, fontWeight: 700, letterSpacing: '0.06em',
          textTransform: 'uppercase', color: tone.accent, lineHeight: 1, marginBottom: 3,
        }}>
          {t('coach.label')}
        </div>
        <div style={{ fontSize: 13.5, lineHeight: 1.4, color: tone.fg }}>{text}</div>
      </div>

      {msg.cta && (
        <button
          onClick={() => onAction?.(msg.cta.action)}
          style={{
            flexShrink: 0,
            display: 'inline-flex', alignItems: 'center', gap: 6,
            padding: '8px 14px', borderRadius: 999,
            background: tone.accent, color: 'white', border: 'none',
            fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600,
            cursor: 'pointer', whiteSpace: 'nowrap',
          }}
        >
          {t(msg.cta.labelKey)}
          <LIcon name="arrow-right" size={14} color="white" />
        </button>
      )}

      {floating && (
        <button
          onClick={onDismiss}
          aria-label={t('common.close')}
          style={{
            flexShrink: 0, border: 'none', background: 'transparent', cursor: 'pointer',
            padding: 4, borderRadius: 999, color: tone.fg, opacity: 0.6,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <LIcon name="x" size={16} color="currentColor" />
        </button>
      )}
    </div>
  );

  if (!floating) return card;
  return (
    <div style={{
      position: 'fixed', bottom: 24, right: 24, zIndex: 240,
      width: 'min(360px, 92vw)',
    }}>
      {card}
    </div>
  );
}

export default CoachBubble;
