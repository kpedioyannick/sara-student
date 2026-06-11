import React, { useState, useEffect, useRef } from 'react';
import { LIcon, Wordmark, cycleColor } from '../lib/components';
import { getCurrentUser, getToken } from '../lib/api';
import { getSchedule } from '../lib/schedule';
import { countUpcoming } from '../lib/notifications-local';
import { useTranslation } from '../lib/i18n';

// Libellé programme : utilise la traduction si elle existe, sinon prettifie la
// valeur brute ("brevet-2026" → "Brevet 2026") au lieu d'afficher la clé i18n.
function programLabel(t, program) {
  const key = `topnav.program.${program}`;
  const translated = t(key);
  if (translated !== key) return translated;
  return String(program || '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

// Top navigation bar
function TopNav({ currentClass, currentSubject, onLogo, onChangeClass, onLogout, onOpenPlanning, onOpenNotifications, onOpenHistory, notificationsRefreshKey }) {
  const subjectLabel = currentSubject?.shortName || currentSubject?.name || '';
  return (
    <div style={{
      position: 'sticky', top: 0, zIndex: 50,
      background: 'rgba(250, 247, 240, 0.78)',
      backdropFilter: 'blur(12px)',
      WebkitBackdropFilter: 'blur(12px)',
      borderBottom: '1px solid var(--line)',
    }}>
      <div style={{
        // Full width, padding responsive : 12px sur mobile, 32px sur desktop
        padding: '12px clamp(12px, 3vw, 32px)',
        display: 'flex', alignItems: 'center',
        gap: 'clamp(8px, 1.5vw, 16px)',
        // overflow: hidden évite le débordement horizontal si un enfant est trop large
        overflow: 'hidden',
      }}>
        <div onClick={onLogo} style={{ cursor: 'pointer', flexShrink: 0 }}>
          <Wordmark size={28} />
        </div>

        {currentClass && (
          <>
            <div style={{ width: 1, height: 22, background: 'var(--line-strong)', flexShrink: 0 }} />
            <button onClick={onChangeClass} style={{
              display: 'inline-flex', alignItems: 'center', gap: 8,
              padding: '6px 10px 6px 12px',
              background: 'var(--surface)',
              border: '1px solid var(--line-strong)',
              borderRadius: 999,
              fontFamily: 'var(--font-ui)', fontSize: 13, fontWeight: 600,
              color: 'var(--ink-900)', cursor: 'pointer',
              // Ellipsis sur petit écran si le label est long
              minWidth: 0, maxWidth: '100%',
              overflow: 'hidden', whiteSpace: 'nowrap', textOverflow: 'ellipsis',
              flexShrink: 1,
            }}>
              <span style={{ width: 8, height: 8, borderRadius: 999, background: cycleColor(currentClass.cycleId).solid, flexShrink: 0 }} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {currentClass.label}{subjectLabel ? ` · ${subjectLabel}` : ''}
              </span>
              <LIcon name="chevron-right" size={14} color="var(--ink-500)" style={{ transform: 'rotate(90deg)', flexShrink: 0 }} />
            </button>
          </>
        )}

        <div style={{ flex: 1 }} />

        <span className="sara-topnav-tools">
          <LangSwitch />
          <TopNavIconButtons
            onOpenPlanning={onOpenPlanning}
            onOpenNotifications={onOpenNotifications}
            onOpenHistory={onOpenHistory}
            refreshKey={notificationsRefreshKey}
          />
        </span>

        <span className="sara-topnav-kebab">
          <KebabMenu
            onOpenPlanning={onOpenPlanning}
            onOpenNotifications={onOpenNotifications}
            onOpenHistory={onOpenHistory}
            refreshKey={notificationsRefreshKey}
          />
        </span>

        <UserMenu onLogout={onLogout} currentClass={currentClass} onChangeClass={onChangeClass} />
      </div>
    </div>
  );
}

// ─── Menu kebab (mobile) : regroupe Lang + Notifications + Planning ───────
function KebabMenu({ onOpenPlanning, onOpenNotifications, onOpenHistory, refreshKey }) {
  const { t, lang, setLang } = useTranslation();
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(0);
  const popRef = useRef(null);
  const btnRef = useRef(null);

  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    const tick = () => {
      getSchedule()
        .then((d) => { if (!cancelled) setCount(countUpcoming(d?.slots || [])); })
        .catch(() => {});
    };
    tick();
    const id = setInterval(tick, 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, [refreshKey]);

  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (popRef.current && !popRef.current.contains(e.target)
          && btnRef.current && !btnRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  const row = {
    width: '100%', padding: '10px 12px',
    display: 'flex', alignItems: 'center', gap: 10,
    background: 'transparent', border: 'none', cursor: 'pointer',
    fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 500,
    color: 'var(--ink-900)', textAlign: 'left', borderRadius: 'var(--r-sm)',
  };

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => setOpen((v) => !v)}
        aria-label={t('topnav.more') || 'Menu'}
        aria-expanded={open}
        style={{
          width: 38, height: 38, borderRadius: 999,
          border: '1px solid var(--line)', background: 'var(--surface)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          cursor: 'pointer', flexShrink: 0, position: 'relative',
        }}
      >
        <LIcon name="more-vertical" size={18} color="var(--ink-700)" />
        {count > 0 && (
          <span aria-hidden="true" style={{
            position: 'absolute', top: -2, right: -2,
            minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
            background: '#DC2626', color: 'white',
            fontFamily: 'var(--font-ui)', fontSize: 10, fontWeight: 700, lineHeight: '18px',
            textAlign: 'center', boxShadow: '0 0 0 2px var(--surface)',
          }}>{count > 99 ? '99+' : String(count)}</span>
        )}
      </button>

      {open && (
        <div ref={popRef} style={{
          position: 'absolute', top: 64,
          right: 'clamp(8px, 2vw, 24px)',
          width: 'min(88vw, 260px)',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)',
          zIndex: 200, padding: 8,
        }}>
          <button onClick={() => { setOpen(false); onOpenNotifications?.(); }} style={row}>
            <LIcon name="bell" size={18} color="var(--ink-700)" />
            <span style={{ flex: 1 }}>{t('topnav.notifications')}</span>
            {count > 0 && (
              <span style={{
                minWidth: 20, height: 18, padding: '0 6px', borderRadius: 999,
                background: '#DC2626', color: 'white', fontSize: 10, fontWeight: 700,
                lineHeight: '18px', textAlign: 'center',
              }}>{count > 99 ? '99+' : String(count)}</span>
            )}
          </button>
          <button onClick={() => { setOpen(false); onOpenPlanning?.(); }} style={row}>
            <LIcon name="calendar" size={18} color="var(--ink-700)" />
            <span>{t('topnav.planning')}</span>
          </button>
          {onOpenHistory && (
            <button onClick={() => { setOpen(false); onOpenHistory?.(); }} style={row}>
              <LIcon name="clock" size={18} color="var(--ink-700)" />
              <span>{t('topnav.history')}</span>
            </button>
          )}
          {/* P13 — Sélecteur de langue masqué (lot FR-only). Réactiver avec EN.
          <div style={{ height: 1, background: 'var(--line)', margin: '6px 8px' }} />
          <div style={{ padding: '6px 12px', display: 'flex', gap: 8, alignItems: 'center' }}>
            <span style={{ fontFamily: 'var(--font-ui)', fontSize: 12, color: 'var(--ink-500)', flex: 1 }}>
              {t('topnav.info.lang') || 'Langue'}
            </span>
            {[
              { code: 'fr', flag: '🇫🇷' },
              { code: 'en', flag: '🇺🇸' },
            ].map((o) => (
              <button
                key={o.code}
                onClick={() => setLang(o.code)}
                aria-pressed={lang === o.code}
                style={{
                  width: 34, height: 30, borderRadius: 999,
                  background: lang === o.code ? 'var(--primary-600)' : 'transparent',
                  border: '1px solid var(--line)', cursor: 'pointer',
                  fontSize: 16, padding: 0,
                }}
              >{o.flag}</button>
            ))}
          </div>
          */}
        </div>
      )}
    </>
  );
}

// ─── Bell + Planning buttons (traduits via i18n) ───────────────────────────
// La cloche compte les tâches "à faire" sur la fenêtre J → J+3 (dérivé local
// du planning, pas de backend dédié). Poll 60s.
function TopNavIconButtons({ onOpenPlanning, onOpenNotifications, onOpenHistory, refreshKey }) {
  const { t } = useTranslation();
  const [count, setCount] = useState(0);

  useEffect(() => {
    if (!getToken()) return;
    let cancelled = false;
    const tick = () => {
      getSchedule()
        .then((d) => { if (!cancelled) setCount(countUpcoming(d?.slots || [])); })
        .catch(() => {});
    };
    tick();
    const id = setInterval(tick, 60000);
    return () => { cancelled = true; clearInterval(id); };
  }, [refreshKey]);

  const btn = {
    width: 38, height: 38, borderRadius: 999,
    border: '1px solid var(--line)', background: 'var(--surface)',
    display: 'flex', alignItems: 'center', justifyContent: 'center',
    cursor: 'pointer', flexShrink: 0, position: 'relative',
  };
  const badge = count > 99 ? '99+' : String(count);
  return (
    <>
      <button
        onClick={onOpenNotifications}
        title={count > 0 ? t('topnav.notifications.tooltip', { n: count }) : t('topnav.notifications')}
        aria-label={t('topnav.notifications')}
        style={btn}
      >
        <LIcon name="bell" size={18} color="var(--ink-700)" />
        {count > 0 && (
          <span aria-hidden="true" style={{
            position: 'absolute', top: -2, right: -2,
            minWidth: 18, height: 18, padding: '0 5px', borderRadius: 999,
            background: '#DC2626', color: 'white',
            fontFamily: 'var(--font-ui)', fontSize: 10, fontWeight: 700, lineHeight: '18px',
            textAlign: 'center', boxShadow: '0 0 0 2px var(--surface)',
          }}>{badge}</span>
        )}
      </button>
      <button onClick={onOpenPlanning} title={t('topnav.planning')} aria-label={t('topnav.planning')} style={btn}>
        <LIcon name="calendar" size={18} color="var(--ink-700)" />
      </button>
      {onOpenHistory && (
        <button onClick={onOpenHistory} title={t('topnav.history')} aria-label={t('topnav.history')} style={btn}>
          <LIcon name="clock" size={18} color="var(--ink-700)" />
        </button>
      )}
    </>
  );
}

// ─── LangSwitch : 2 drapeaux 🇫🇷 🇺🇸 → toggle UI language ──────────────────
function LangSwitch() {
  const { lang, setLang } = useTranslation();
  const opts = [
    { code: 'fr', flag: '🇫🇷', label: 'Français' },
    // P13 — EN masqué temporairement (lot FR-only). Réactiver pour multi-langues.
    // { code: 'en', flag: '🇺🇸', label: 'English' },
  ];
  // 1 seule langue → bouton inutile, on cache.
  if (opts.length < 2) return null;
  return (
    <div style={{
      display: 'flex', gap: 2, padding: 2,
      background: 'var(--surface-sunk)', border: '1px solid var(--line)',
      borderRadius: 999, flexShrink: 0,
    }}>
      {opts.map((o) => {
        const active = lang === o.code;
        return (
          <button
            key={o.code}
            onClick={() => setLang(o.code)}
            title={o.label}
            aria-label={`Passer en ${o.label}`}
            aria-pressed={active}
            style={{
              width: 34, height: 30, borderRadius: 999,
              background: active ? 'var(--primary-600)' : 'transparent',
              border: 'none', cursor: 'pointer',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 16, padding: 0,
              transition: 'background 120ms var(--ease-out)',
            }}
          >
            {o.flag}
          </button>
        );
      })}
    </div>
  );
}

// ─── UserMenu : popover avec infos user + bouton logout ─────────────────────
function UserMenu({ onLogout, currentClass, onChangeClass }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const popRef = useRef(null);
  const btnRef = useRef(null);
  const user = getCurrentUser();

  const initial = (user?.username || '?').trim().charAt(0).toUpperCase();
  const displayName = user?.username || t('topnav.account');
  let userSettings = {};
  try { userSettings = JSON.parse(user?.userSettings || '{}'); } catch {}

  // Fermer au clic extérieur
  useEffect(() => {
    if (!open) return;
    function handler(e) {
      if (popRef.current && !popRef.current.contains(e.target)
          && btnRef.current && !btnRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [open]);

  return (
    <>
      <button
        ref={btnRef}
        onClick={() => setOpen(v => !v)}
        title={displayName}
        aria-label={t('topnav.account')}
        aria-expanded={open}
        style={{
          width: 38, height: 38, borderRadius: 999,
          background: 'var(--primary-600)', color: 'white',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          fontFamily: 'var(--font-display)', fontWeight: 500, fontSize: 16,
          cursor: 'pointer', border: 'none',
        }}>{initial}</button>

      {open && (
        <div ref={popRef} style={{
          position: 'absolute', top: 64,
          right: 'clamp(8px, 2vw, 24px)',
          width: 'min(92vw, 320px)',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)',
          zIndex: 200,
          padding: 16,
          fontFamily: 'var(--font-ui)',
        }}>
          {/* Header avec avatar + nom */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{
              width: 48, height: 48, borderRadius: 999,
              background: 'var(--primary-600)', color: 'white',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontFamily: 'var(--font-display)', fontWeight: 500, fontSize: 20,
            }}>{initial}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{
                fontFamily: 'var(--font-display)', fontSize: 16, fontWeight: 500,
                color: 'var(--ink-900)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>{displayName}</div>
              {user?.role && (
                <div style={{ fontSize: 11, color: 'var(--ink-500)', marginTop: 2, textTransform: 'capitalize' }}>
                  {user.role === 'default' ? t('topnav.role.student') : user.role}
                </div>
              )}
            </div>
          </div>

          {/* Infos profil */}
          <div style={{
            background: 'var(--paper-deep)', padding: '10px 12px',
            borderRadius: 'var(--r-md)', marginBottom: 14, fontSize: 12.5,
            display: 'grid', gap: 6, color: 'var(--ink-700)',
          }}>
            <InfoRow label={t('topnav.info.class')} value={currentClass?.label || userSettings.classe || '—'} />
            {userSettings.program && (
              <InfoRow label={t('topnav.info.program')} value={programLabel(t, userSettings.program)} />
            )}
            {userSettings.lang && (
              <InfoRow label={t('topnav.info.lang')} value={userSettings.lang === 'fr' ? 'Français' : userSettings.lang.toUpperCase()} />
            )}
          </div>

          {onChangeClass && (
            <button
              onClick={() => { setOpen(false); onChangeClass(); }}
              style={{
                width: '100%', padding: '10px 14px',
                background: 'var(--surface)', color: 'var(--ink-900)',
                border: '1px solid var(--line-strong)', borderRadius: 'var(--r-md)',
                cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13.5,
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
                marginBottom: 8,
              }}>
              <LIcon name="chevron-left" size={14} color="currentColor" />
              {t('topnav.changeClass')}
            </button>
          )}
          <button
            onClick={() => setConfirming(true)}
            style={{
              width: '100%', padding: '10px 14px',
              background: 'var(--surface-sunk)', color: '#B00020',
              border: '1px solid var(--line-strong)', borderRadius: 'var(--r-md)',
              cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13.5,
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
            }}>
            <LIcon name="x" size={16} color="currentColor" />
            {t('topnav.logout')}
          </button>
        </div>
      )}

      {confirming && (
        <LogoutModal
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            setOpen(false);
            onLogout?.();
          }}
        />
      )}
    </>
  );
}

function InfoRow({ label, value }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
      <span style={{ color: 'var(--ink-500)' }}>{label}</span>
      <span style={{ fontWeight: 600, color: 'var(--ink-900)' }}>{value}</span>
    </div>
  );
}

function LogoutModal({ onCancel, onConfirm }) {
  const { t } = useTranslation();
  return (
    <div role="dialog" aria-modal="true" onClick={onCancel} style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300,
    }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        background: 'var(--surface)', borderRadius: 'var(--r-lg)',
        padding: '24px 28px', width: 'min(420px, 92vw)',
        boxShadow: '0 20px 50px rgba(0,0,0,0.25)',
        fontFamily: 'var(--font-ui)',
      }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 18, color: 'var(--ink-900)', fontFamily: 'var(--font-display)', fontWeight: 500 }}>
          {t('logout.title')}
        </h3>
        <p style={{ margin: '0 0 20px', fontSize: 14, color: 'var(--ink-700)', lineHeight: 1.5 }}>
          {t('logout.message')}
        </p>
        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} style={{
            flex: 1, padding: '10px 14px',
            background: 'var(--surface-sunk)', color: 'var(--ink-900)',
            border: '1px solid var(--line-strong)', borderRadius: 'var(--r-md)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 500,
          }}>
            {t('common.cancel')}
          </button>
          <button onClick={onConfirm} style={{
            flex: 1, padding: '10px 14px',
            background: '#B00020', color: 'white',
            border: 'none', borderRadius: 'var(--r-md)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600,
          }}>
            {t('topnav.logout')}
          </button>
        </div>
      </div>
    </div>
  );
}

window.TopNav = TopNav;

export default TopNav;
