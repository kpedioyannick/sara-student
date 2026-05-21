import React, { useEffect, useState } from 'react';
import { Chip, LIcon } from '../lib/components';
import { getSchedule } from '../lib/schedule';
import {
  computeUpcoming, computeEventNotifs,
  getReadIds, markRead, markAllRead,
  getPrevSnapshot, saveSnapshot,
} from '../lib/notifications-local';
import { startTask } from '../lib/tasks';
import { useTranslation } from '../lib/i18n';

// Sheet droite "À faire" : ce que l'élève doit faire de J à J+3.
// Données dérivées localement du planning (aucun endpoint dédié).

const STATUS_COLOR = {
  open:    { bg: 'var(--surface-sunk)', fg: 'var(--ink-700)', border: 'var(--line)' },
  late:    { bg: '#FFE2C7', fg: '#5B2E07', border: '#FFD3A8' },
  pending: { bg: '#FCEBC2', fg: '#5C3A02', border: '#F8DD9E' },
};

function NotificationsSheet({ isOpen, onClose, onOpenWorkspace, onChange }) {
  const { t } = useTranslation();
  const [slots, setSlots] = useState(null);
  const [events, setEvents] = useState([]);
  const [, setTick] = useState(0);

  const reload = () => {
    return getSchedule()
      .then((d) => {
        const list = d?.slots || [];
        setSlots(list);
        // Calcule les événements vs snapshot précédent, puis met à jour le snapshot.
        const now = new Date();
        const prev = getPrevSnapshot();
        setEvents(computeEventNotifs(list, now, prev));
        saveSnapshot(list, now);
        return list;
      })
      .catch(() => { setSlots([]); setEvents([]); });
  };

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    reload();
    const id = setInterval(() => setTick((n) => n + 1), 60000);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const now = new Date();
  const groups = slots ? computeUpcoming(slots, now) : [];
  const totalUpcoming = groups.reduce((s, g) => s + g.items.length, 0);
  const readIds = getReadIds();
  const unreadEvents = events.filter((e) => !readIds.has(e.id));

  async function handleStart(task) {
    try { await startTask(task.id); await reload(); onChange?.(); } catch (_) {}
  }
  function handleOpenChapter(task) {
    if (task.workspaceSlug) {
      onClose();
      onOpenWorkspace?.(task.workspaceSlug, task.threadSlug || null);
    }
  }
  function handleMarkAllEvents() {
    markAllRead(events.map((e) => e.id));
    setTick((n) => n + 1);
    onChange?.();
  }

  return (
    <>
      <div
        onClick={onClose}
        style={{
          position: 'fixed', inset: 0, background: 'rgba(26, 24, 20, 0.18)',
          opacity: isOpen ? 1 : 0, pointerEvents: isOpen ? 'auto' : 'none',
          transition: 'opacity 240ms var(--ease-out)', zIndex: 80,
        }}
      />
      <aside style={{
        position: 'fixed', top: 0, right: 0, bottom: 0,
        width: 'min(480px, 92vw)', background: 'var(--surface)',
        boxShadow: 'var(--shadow-xl)', zIndex: 90,
        transform: isOpen ? 'translateX(0)' : 'translateX(100%)',
        transition: 'transform 320ms var(--ease-out)',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
        fontFamily: 'var(--font-ui)',
      }}>
        {/* Header */}
        <div style={{
          padding: '20px 24px 16px', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Chip tone="primary">{t('notifications.title')}</Chip>
            {slots !== null && totalUpcoming > 0 && (
              <span style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                {t('notifications.count', { n: totalUpcoming })}
              </span>
            )}
          </div>
          <button onClick={onClose} aria-label={t('common.close')}
            style={{ width: 36, height: 36, borderRadius: 'var(--r-md)', background: 'var(--surface-sunk)', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: 'var(--ink-700)' }}>
            <LIcon name="x" size={18} color="var(--ink-700)" />
          </button>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: 'auto', padding: '16px 14px 24px' }}>
          {slots === null && (
            <div style={{ padding: 20, color: 'var(--ink-500)', fontSize: 14 }}>{t('common.loading')}</div>
          )}

          {slots !== null && totalUpcoming === 0 && unreadEvents.length === 0 && (
            <div style={{ padding: '32px 18px', color: 'var(--ink-500)', fontSize: 14, textAlign: 'center', lineHeight: 1.5 }}>
              {t('notifications.empty')}
            </div>
          )}

          {/* Sections À faire J → J+3 */}
          {slots !== null && groups.map((g) => {
            if (g.items.length === 0) return null;
            const isToday = g.dayBucket === 'today';
            return (
              <div key={g.dayBucket} style={{ marginBottom: 18 }}>
                <div style={{
                  fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  color: isToday ? 'var(--primary-600)' : 'var(--ink-500)',
                  padding: '0 10px 8px',
                }}>
                  {t(`notifications.group.${g.dayBucket}`)} · {g.items.length}
                </div>
                <div style={{
                  display: 'flex', flexDirection: 'column', gap: 4,
                  ...(isToday ? { borderLeft: '2px solid var(--primary-600)', paddingLeft: 8 } : {}),
                }}>
                  {g.items.map(({ task, status }) => (
                    <UpcomingRow
                      key={task.id}
                      task={task}
                      status={status}
                      t={t}
                      onStart={() => handleStart(task)}
                      onOpenChapter={() => handleOpenChapter(task)}
                    />
                  ))}
                </div>
              </div>
            );
          })}

          {/* Section Événements */}
          {unreadEvents.length > 0 && (
            <div style={{ marginTop: 8 }}>
              <div style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                padding: '0 10px 8px',
              }}>
                <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: 'var(--ink-500)' }}>
                  {t('notifications.eventsTitle')}
                </span>
                <button onClick={handleMarkAllEvents}
                  style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11.5, fontWeight: 600, color: 'var(--primary-600)' }}>
                  {t('notifications.markAllRead')}
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {unreadEvents.map((e) => (
                  <div key={e.id}
                    onClick={() => { markRead(e.id); setTick((n) => n + 1); if (e.link) handleOpenChapter(e.link); onChange?.(); }}
                    style={{
                      display: 'flex', gap: 10, padding: '10px 12px',
                      background: 'var(--primary-50, #F2EDFE)', borderRadius: 'var(--r-md)',
                      cursor: 'pointer',
                    }}>
                    <LIcon name={e.type === 'task-done' ? 'trophy' : 'clock-x'} size={16}
                      color={e.type === 'task-done' ? '#7A4FCB' : '#DC2626'} strokeWidth={2} />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-900)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{e.title}</div>
                      <div style={{ fontSize: 12, color: 'var(--ink-700)' }}>{e.body}</div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </aside>
    </>
  );
}

function UpcomingRow({ task, status, t, onStart, onOpenChapter }) {
  const [hover, setHover] = useState(false);
  const meta = STATUS_COLOR[status] || STATUS_COLOR.open;
  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 10,
        padding: '10px 12px',
        background: hover ? 'var(--surface-sunk)' : 'transparent',
        borderRadius: 'var(--r-md)', transition: 'background 120ms var(--ease-out)',
      }}
    >
      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, fontWeight: 700, color: 'var(--ink-500)', minWidth: 42, paddingTop: 2 }}>
        {task.start}
      </span>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--ink-900)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {task.title || task.threadLabel || t('planning.untitled')}
        </div>
        <div style={{ marginTop: 5, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <span style={{
            padding: '2px 8px', background: meta.bg, color: meta.fg,
            border: `1px solid ${meta.border}`, borderRadius: 999,
            fontSize: 10.5, fontWeight: 700,
          }}>{t(`planning.status.${status}`)}</span>
          {task.threadSlug && task.workspaceSlug && (
            <button onClick={onOpenChapter}
              style={{
                padding: '2px 8px', background: 'var(--primary-50)', color: 'var(--primary-600)',
                border: '1px solid var(--primary-200, #C8B8F0)', borderRadius: 999,
                fontSize: 10.5, fontWeight: 600, cursor: 'pointer',
              }}>
              📚 {t('notifications.openChapter')}
            </button>
          )}
          {status === 'open' && (
            <button onClick={onStart}
              style={{
                padding: '2px 10px', background: 'var(--primary-600)', color: 'white',
                border: 'none', borderRadius: 999, fontSize: 10.5, fontWeight: 700, cursor: 'pointer',
              }}>
              {t('notifications.start')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export default NotificationsSheet;
