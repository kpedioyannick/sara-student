// Reusable UI primitives for the Sara prototype.
// Converti en ES module : exports nommés en bas du fichier, plus de window.{...}.
import React, { useState } from 'react';
import logoMark from '../assets/logo-mark.svg';

// ----- Logo / Wordmark ------------------------------------------------
function Wordmark({ size = 28 }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
      <img src={logoMark} width={size} height={size} alt="" />
      <span style={{
        fontFamily: 'var(--font-display)',
        fontSize: size * 0.85,
        fontWeight: 500,
        letterSpacing: '-0.01em',
        color: 'var(--ink-900)',
        lineHeight: 1,
      }}>
        Sara<span style={{ color: 'var(--brand-green)' }}>.</span>
      </span>
    </div>
  );
}

// ----- Button ---------------------------------------------------------
function Button({ variant = 'primary', size = 'md', children, onClick, leftIcon, rightIcon, disabled }) {
  const sizes = {
    sm: { padding: '7px 14px', fontSize: 13 },
    md: { padding: '10px 20px', fontSize: 14 },
    lg: { padding: '14px 26px', fontSize: 16 },
  };
  const variants = {
    primary:   { background: 'var(--primary-600)', color: 'white', border: '1px solid var(--primary-600)' },
    secondary: { background: 'var(--surface)', color: 'var(--ink-900)', border: '1px solid var(--line-strong)' },
    ghost:     { background: 'transparent', color: 'var(--primary-600)', border: '1px solid transparent' },
  };
  const [hover, setHover] = useState(false);
  const hoverStyles = {
    primary:   { background: 'var(--primary-700)', borderColor: 'var(--primary-700)' },
    secondary: { background: 'var(--surface-sunk)' },
    ghost:     { background: 'var(--primary-50)' },
  };
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'inline-flex', alignItems: 'center', gap: 8,
        borderRadius: 'var(--r-md)',
        fontFamily: 'var(--font-ui)', fontWeight: 600, lineHeight: 1,
        cursor: disabled ? 'not-allowed' : 'pointer',
        transition: 'all 140ms var(--ease-out)',
        opacity: disabled ? 0.5 : 1,
        ...sizes[size], ...variants[variant],
        ...(hover && !disabled ? hoverStyles[variant] : {}),
      }}
    >
      {leftIcon}{children}{rightIcon}
    </button>
  );
}

// ----- Chip -----------------------------------------------------------
function Chip({ tone = 'neutral', children, dot }) {
  const tones = {
    neutral: { background: 'var(--paper-deep)', color: 'var(--ink-700)' },
    outline: { background: 'transparent', color: 'var(--ink-700)', border: '1px solid var(--line-strong)' },
    success: { background: 'var(--success-50)', color: 'var(--success-700)' },
    gold:    { background: 'var(--gold-100)', color: 'var(--gold-700)' },
    primaire:{ background: 'var(--cycle-primaire-50)', color: 'var(--cycle-primaire-ink)' },
    college: { background: 'var(--cycle-college-50)', color: 'var(--cycle-college-ink)' },
    lycee:   { background: 'var(--cycle-lycee-50)', color: 'var(--cycle-lycee-ink)' },
    primary: { background: 'var(--primary-50)', color: 'var(--primary-700)' },
  };
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 6,
      padding: '5px 12px',
      borderRadius: 999,
      fontSize: 12.5, fontWeight: 600,
      fontFamily: 'var(--font-ui)',
      lineHeight: 1,
      whiteSpace: 'nowrap',
      ...tones[tone],
    }}>
      {dot && <span style={{ width: 7, height: 7, borderRadius: 999, background: dot }} />}
      {children}
    </span>
  );
}

// ----- Progress -------------------------------------------------------
function ProgressBar({ value, total, height = 6, showGold = true }) {
  const pct = total ? Math.round((value / total) * 100) : 0;
  const isGold = showGold && pct >= 80;
  return (
    <div style={{
      height, background: 'var(--surface-sunk)',
      borderRadius: 999,
      boxShadow: 'inset 0 1px 2px rgba(26,24,20,0.07)',
      overflow: 'hidden',
    }}>
      <div style={{
        height: '100%', width: `${pct}%`,
        background: isGold ? 'var(--gold-500)' : 'var(--primary-600)',
        borderRadius: 999,
        transition: 'width var(--dur-slow) var(--ease-out)',
      }} />
    </div>
  );
}

// ----- Card -----------------------------------------------------------
function Card({ children, onClick, hoverable = true, padding = 22, style = {} }) {
  const [hover, setHover] = useState(false);
  return (
    <div
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        background: 'var(--surface)',
        border: '1px solid var(--line)',
        borderRadius: 'var(--r-lg)',
        padding,
        boxShadow: hoverable && hover ? 'var(--shadow-md)' : 'var(--shadow-sm)',
        transform: hoverable && hover ? 'translateY(-1px)' : 'none',
        transition: 'all 180ms var(--ease-out)',
        cursor: onClick ? 'pointer' : 'default',
        ...style,
      }}
    >
      {children}
    </div>
  );
}

// ----- Eyebrow --------------------------------------------------------
function Eyebrow({ children, color = 'var(--primary-600)' }) {
  return (
    <div style={{
      fontFamily: 'var(--font-ui)',
      fontSize: 11, fontWeight: 700,
      letterSpacing: '0.08em', textTransform: 'uppercase',
      color, lineHeight: 1,
    }}>
      {children}
    </div>
  );
}

// Inline Lucide-style SVG icons (drawn inline so they inherit currentColor cleanly)
const ICONS = {
  'chevron-right': <path d="m9 6 6 6-6 6" />,
  'chevron-left':  <path d="m15 6-6 6 6 6" />,
  'arrow-right':   <><path d="M5 12h14"/><path d="m12 5 7 7-7 7"/></>,
  'arrow-left':    <><path d="M19 12H5"/><path d="m12 19-7-7 7-7"/></>,
  'check':         <path d="M20 6 9 17l-5-5" />,
  'circle':        <circle cx="12" cy="12" r="9" />,
  'circle-check':  <><circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/></>,
  'book-open':     <><path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/></>,
  'search':        <><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></>,
  'settings':      <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></>,
  'bell':          <><path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10 21a2 2 0 0 0 4 0"/></>,
  'sigma':         <path d="M18 7V4H6l6 8-6 8h12v-3" />,
  'feather':       <><path d="M20.24 12.24a6 6 0 0 0-8.49-8.49L5 10.5V19h8.5z"/><path d="M16 8 2 22"/><path d="M17.5 15H9"/></>,
  'landmark':      <><path d="M3 22h18"/><path d="M5 10V8l7-4 7 4v2"/><path d="M5 22V10"/><path d="M19 22V10"/><path d="M9 22v-8"/><path d="M15 22v-8"/></>,
  'atom':          <><circle cx="12" cy="12" r="1"/><path d="M20.2 20.2c2.04-2.03.02-7.36-4.5-11.9-4.54-4.52-9.87-6.54-11.9-4.5-2.04 2.03-.02 7.36 4.5 11.9 4.54 4.52 9.87 6.54 11.9 4.5"/><path d="M15.7 15.7c4.52-4.54 6.54-9.87 4.5-11.9-2.03-2.04-7.36-.02-11.9 4.5-4.52 4.54-6.54 9.87-4.5 11.9 2.03 2.04 7.36.02 11.9-4.5"/></>,
  'leaf':          <><path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19.2 2.96c1.5 9.04-5.3 16.92-9.4 17.04L11 20"/><path d="M2 21c0-3 1.85-5.36 5.08-6"/></>,
  'globe':         <><circle cx="12" cy="12" r="9"/><path d="M2 12h20"/><path d="M12 3a14 14 0 0 1 0 18 14 14 0 0 1 0-18"/></>,
  'sparkles':      <><path d="M9.94 6.6 8.5 3.5 7.06 6.6 4 8l3.06 1.4L8.5 12.5l1.44-3.1L13 8z"/><path d="M19 12l-1 2.5-2.5 1 2.5 1 1 2.5 1-2.5 2.5-1-2.5-1z"/></>,
  'file-text':     <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><path d="M14 2v6h6"/><path d="M8 13h8"/><path d="M8 17h8"/><path d="M8 9h2"/></>,
  'x':             <><path d="M18 6 6 18"/><path d="m6 6 12 12"/></>,
  'maximize-2':    <><polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" y1="3" x2="14" y2="10"/><line x1="3" y1="21" x2="10" y2="14"/></>,
  'minimize-2':    <><polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" y1="10" x2="21" y2="3"/><line x1="3" y1="21" x2="10" y2="14"/></>,
  'menu':          <><path d="M3 6h18"/><path d="M3 12h18"/><path d="M3 18h18"/></>,
  'clock':         <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  'calendar':      <><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M16 2v4"/><path d="M8 2v4"/><path d="M3 10h18"/></>,
  'plus':          <><path d="M5 12h14"/><path d="M12 5v14"/></>,
  'trash':         <><path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><path d="M10 11v6"/><path d="M14 11v6"/></>,
  'edit':          <><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></>,
  'heart':         <><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.29 1.51 4.04 3 5.5l7 7Z"/></>,
  'check-circle':  <><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></>,
  'clock-x':       <><circle cx="12" cy="12" r="9"/><path d="m9 9 6 6"/><path d="m15 9-6 6"/></>,
  'award':         <><circle cx="12" cy="8" r="6"/><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11"/></>,
  'trophy':        <><path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6"/><path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18"/><path d="M4 22h16"/><path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"/><path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"/><path d="M18 2H6v7a6 6 0 0 0 12 0V2Z"/></>,
};

function LIcon({ name, size = 20, color = 'currentColor', strokeWidth = 1.75, style = {}, fill = 'none' }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={fill}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, ...style }}
    >
      {ICONS[name] || null}
    </svg>
  );
}

// Cycle metadata helpers
function cycleColor(cycleId) {
  return ({
    primaire: { fg: '#6E2F0C', bg: '#FFF1E7', solid: '#E07A36' },
    college:  { fg: '#0F3D32', bg: '#E8F3F0', solid: '#2F8A74' },
    lycee:    { fg: '#1F143F', bg: '#EFEBF7', solid: '#4E3A91' },
  })[cycleId];
}

/**
 * Loader animé réutilisable. 3 variantes :
 *   - dots (défaut) : 3 points qui pulsent en séquence
 *   - spinner       : cercle rotatif
 *   - bar           : barre indéterminée glissante
 *
 * Usage : <Loader label="Génération de l'exercice…" />
 *
 * Le composant injecte ses keyframes CSS au mount (idempotent via id global).
 */
function Loader({ label, variant = 'dots', size = 28, color = 'var(--primary-600)', center = true }) {
  React.useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById('sara-loader-styles')) return;
    const style = document.createElement('style');
    style.id = 'sara-loader-styles';
    style.textContent = `
      @keyframes sara-loader-dot { 0%,80%,100% { transform: scale(0.5); opacity: 0.4; } 40% { transform: scale(1); opacity: 1; } }
      @keyframes sara-loader-spin { to { transform: rotate(360deg); } }
      @keyframes sara-loader-bar { 0% { transform: translateX(-100%); } 100% { transform: translateX(100%); } }
    `;
    document.head.appendChild(style);
  }, []);

  const dotSize = Math.max(6, Math.round(size / 4));
  const dot = (i) => ({
    width: dotSize, height: dotSize, borderRadius: '50%',
    background: color, display: 'inline-block',
    animation: `sara-loader-dot 1.2s ease-in-out ${i * 0.16}s infinite both`,
  });

  const wrap = {
    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12,
    padding: center ? '32px 16px' : 0,
    fontFamily: 'var(--font-ui)', fontSize: 14, color: 'var(--ink-700)',
  };

  let visual = null;
  if (variant === 'spinner') {
    visual = (
      <div style={{
        width: size, height: size, borderRadius: '50%',
        border: `${Math.max(2, size / 10)}px solid var(--line)`,
        borderTopColor: color,
        animation: 'sara-loader-spin 0.8s linear infinite',
      }} aria-hidden="true" />
    );
  } else if (variant === 'bar') {
    visual = (
      <div style={{
        width: Math.max(120, size * 4), height: 4,
        background: 'var(--line)', borderRadius: 2, overflow: 'hidden',
      }} aria-hidden="true">
        <div style={{
          width: '40%', height: '100%', background: color,
          animation: 'sara-loader-bar 1.4s ease-in-out infinite',
        }} />
      </div>
    );
  } else {
    visual = (
      <div style={{ display: 'inline-flex', gap: dotSize / 2 }} aria-hidden="true">
        <span style={dot(0)} />
        <span style={dot(1)} />
        <span style={dot(2)} />
      </div>
    );
  }

  return (
    <div style={wrap} role="status" aria-live="polite">
      {visual}
      {label && <span style={{ opacity: 0.85 }}>{label}</span>}
    </div>
  );
}

export { Wordmark, Button, Chip, ProgressBar, Card, Eyebrow, LIcon, Loader, cycleColor };
