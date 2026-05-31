import React, { useEffect, useMemo, useState } from 'react';
import { Chip, LIcon } from '../lib/components';
import { getSchedule, createSlot, updateSlot, deleteSlot } from '../lib/schedule';
import { fetchCatalog, fetchSubjects, fetchThreads, getCurrentUser } from '../lib/api';
import { getAvailability, setAvailability, DEFAULT_AVAILABILITY } from '../lib/availability';
import { deriveStatus, startTask, completeTask, reopenTask, hasCollision, createChapterTaskChain, SRS_INTERVALS_DAYS, findFreeSlot, isoDate, dayKeyFromDate } from '../lib/tasks';
import { useTranslation, intlLocale } from '../lib/i18n';
import { getStreak, wasActiveToday } from '../lib/coachState';
import { buildCoachContext } from '../lib/coach/context';
import { pickCoachMessage } from '../lib/coach/engine';
import CoachBubble from './CoachBubble';

const STREAK_RISK_HOUR = 17;

// Right-side sheet listing the user's weekly planning + inline editor.
// Data source: GET /api/user/schedule (AnythingLLM, auth Bearer).
// Slots groupés par jour (lun→dim), triés par heure de début.
// Clic sur titre = navigation vers workspace; pencil/trash = edit/delete.

const DAY_ORDER = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

// Renvoie le label localisé d'un jour (clé 'mon'..'sun') via Intl.
// Capitalise la 1ʳᵉ lettre (style FR/EN).
function dayLabel(dayKey, lang) {
  // 2026-01-05 = lundi (reference Monday) → offset par index DAY_ORDER
  const ref = new Date(2026, 0, 5);
  const offset = DAY_ORDER.indexOf(dayKey);
  ref.setDate(ref.getDate() + offset);
  const parts = new Intl.DateTimeFormat(intlLocale(lang), { weekday: 'long' }).format(ref);
  return parts.charAt(0).toUpperCase() + parts.slice(1);
}

const navBtnStyle = {
  width: 32, height: 32, borderRadius: 'var(--r-md)',
  background: 'var(--surface-sunk)', border: '1px solid var(--line)',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  cursor: 'pointer', color: 'var(--ink-700)', fontFamily: 'var(--font-ui)',
};

// Retourne le lundi de la semaine de `date` (jour 1 = lundi en ISO).
function getMondayOf(date) {
  const d = new Date(date);
  const day = d.getDay(); // 0=dim, 1=lun, ..., 6=sam
  const diff = (day === 0 ? -6 : 1 - day);
  d.setDate(d.getDate() + diff);
  d.setHours(0, 0, 0, 0);
  return d;
}

// Pour une clé jour ('mon'..'sun') et un lundi de semaine, renvoie la Date réelle.
function dateForDay(dayKey, weekMonday) {
  const offset = DAY_ORDER.indexOf(dayKey);
  const d = new Date(weekMonday);
  d.setDate(d.getDate() + offset);
  return d;
}

// Format "Lundi 19 mai" (jour de semaine + jour mois + mois). lang = 'fr'|'en'.
function formatDayHeader(dayKey, weekMonday, lang) {
  const date = dateForDay(dayKey, weekMonday);
  const fmt = new Intl.DateTimeFormat(intlLocale(lang), { weekday: 'long', day: 'numeric', month: 'long' });
  const parts = fmt.format(date);
  return parts.charAt(0).toUpperCase() + parts.slice(1);
}

const EMPTY_SLOT = {
  type: 'school',
  subtype: 'school',
  dayOfWeek: 'mon',
  start: '08:00',
  end: '09:00',
  recurrence: 'weekly',
  date: '',
  title: '',
  subject: '',
  note: '',
  workspaceSlug: '',
  threadSlug: '',
  threadLabel: '',
};

// Mapping subtype → couleur / label (style chip planning).
const SUBTYPE_META = {
  school:   { bg: '#E1D5FB', fg: '#2A1A5C', borderColor: '#CFBEF6', icon: '🎓', i18nKey: 'planning.subtype.school' },
  revision: { bg: '#FCEBC2', fg: '#5C3A02', borderColor: '#F8DD9E', icon: '🔁', i18nKey: 'planning.subtype.revision' },
  homework: { bg: '#CFE7FB', fg: '#03345C', borderColor: '#B3D8F6', icon: '📝', i18nKey: 'planning.subtype.homework' },
};

// Mapping status dérivé → couleur (chip d'état).
const STATUS_META = {
  open:    { bg: 'var(--surface-sunk)', fg: 'var(--ink-700)', borderColor: 'var(--line)', i18nKey: 'planning.status.open',    icon: null },
  pending: { bg: '#FCEBC2',              fg: '#5C3A02',         borderColor: '#F8DD9E',     i18nKey: 'planning.status.pending', icon: 'clock' },
  late:    { bg: '#FFE2C7',              fg: '#5B2E07',         borderColor: '#FFD3A8',     i18nKey: 'planning.status.late',    icon: 'clock' },
  done:    { bg: '#D6F5E5',              fg: '#0F4D32',         borderColor: '#BFEED7',     i18nKey: 'planning.status.done',    icon: 'check' },
  fail:    { bg: '#FEE2E2',              fg: '#991B1B',         borderColor: '#FECACA',     i18nKey: 'planning.status.fail',    icon: 'clock-x' },
};

// 'mon'..'sun' depuis une string YYYY-MM-DD (parse local-time).
const DAY_FROM_INDEX = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function dayKeyFromDateStr(yyyymmdd) {
  if (!yyyymmdd) return null;
  const [y, m, d] = yyyymmdd.split('-').map(Number);
  if (!y || !m || !d) return null;
  return DAY_FROM_INDEX[new Date(y, m - 1, d).getDay()];
}

function groupByDay(slots) {
  const buckets = Object.fromEntries(DAY_ORDER.map((d) => [d, []]));
  for (const s of slots || []) {
    if (buckets[s.dayOfWeek]) buckets[s.dayOfWeek].push(s);
  }
  for (const d of DAY_ORDER) {
    buckets[d].sort((a, b) => String(a.start).localeCompare(String(b.start)));
  }
  return buckets;
}

function PlanningSheet({ isOpen, onClose, onSlotClick }) {
  const { t, lang } = useTranslation();
  const [slots, setSlots] = useState(null);
  const [error, setError] = useState(null);
  const [editing, setEditing] = useState(null); // null | EMPTY_SLOT | existing slot
  const [busy, setBusy] = useState(false);
  const [availability, setAvailabilityState] = useState(DEFAULT_AVAILABILITY);
  const [availabilityOpen, setAvailabilityOpen] = useState(false);
  const [planOpen, setPlanOpen] = useState(false);
  // Tick pour forcer le recalcul des statuts dérivés toutes les 60s.
  const [, setNowTick] = useState(0);

  const reload = () => {
    setSlots(null);
    setError(null);
    // Charge planning + availability en parallèle.
    return Promise.all([getSchedule(), getAvailability()])
      .then(([sched, avail]) => {
        setSlots(sched?.slots || []);
        setAvailabilityState(avail || DEFAULT_AVAILABILITY);
        return sched?.slots || [];
      })
      .catch((e) => {
        setSlots([]);
        setError(e?.message || t('planning.errLoading'));
        return [];
      });
  };

  // Tick 60s pour rafraîchir les statuts dérivés (open → late, etc.) sans reload.
  useEffect(() => {
    if (!isOpen) return;
    const id = setInterval(() => setNowTick((n) => n + 1), 60000);
    return () => clearInterval(id);
  }, [isOpen]);

  // Action handler : commencer / terminer / reprendre une task.
  async function handleTransition(slot, action) {
    setBusy(true);
    try {
      if (action === 'start') await startTask(slot.id);
      else if (action === 'complete') await completeTask(slot.id);
      else if (action === 'reopen') await reopenTask(slot.id);
      await reload();
    } catch (e) {
      window.alert(t('planning.errTransition', { err: e.message }));
    }
    setBusy(false);
  }

  useEffect(() => {
    if (!isOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => { if (e.key === 'Escape' && !editing) onClose(); };
    window.addEventListener('keydown', onKey);
    reload();
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener('keydown', onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  async function handleDelete(slot) {
    const label = slot.title || slot.subject || t('planning.deleteConfirmFallback');
    if (!window.confirm(t('planning.deleteConfirm', { label }))) return;
    setBusy(true);
    try {
      await deleteSlot(slot.id);
      await reload();
    } catch (e) {
      window.alert(t('planning.errDelete', { err: e.message }));
    }
    setBusy(false);
  }

  async function handleSave(payload, existingId) {
    setBusy(true);
    try {
      if (existingId) await updateSlot(existingId, payload);
      else await createSlot(payload);
      setEditing(null);
      await reload();
    } catch (e) {
      window.alert(t('planning.errSave', { err: e.message }));
    }
    setBusy(false);
  }

  // Pagination semaine : weekStart = lundi de la semaine affichée.
  const [weekStart, setWeekStart] = useState(() => getMondayOf(new Date()));

  // Filtre les slots à afficher pour cette semaine. Les slots `weekly` et
  // `daily` sont toujours visibles. Les slots `once` ne sont visibles que si
  // leur date tombe dans la semaine courante (weekStart → +6j).
  const slotsForWeek = (slots || []).filter((s) => {
    if (s.recurrence !== 'once') return true;
    if (!s.date) return false;
    const slotDate = new Date(s.date);
    const weekEnd = new Date(weekStart); weekEnd.setDate(weekEnd.getDate() + 7);
    return slotDate >= weekStart && slotDate < weekEnd;
  });
  const byDay = groupByDay(slotsForWeek);
  const total = slotsForWeek.length;

  // ─── Bandeau coach (réutilise le moteur, surface 'home', sans CTA : la grille
  // en dessous porte déjà les actions "Commencer"). Bilan à la demande. ───────
  const todayStats = useMemo(() => {
    const list = slots || [];
    const now = new Date();
    const todayIso = isoDate(now);
    const todayKey = dayKeyFromDate(now);
    let dueCount = 0, lateCount = 0, failCount = 0;
    for (const tk of list) {
      const st = deriveStatus(tk, now);
      if (st === 'late') lateCount++;
      else if (st === 'fail') failCount++;
      const here = (tk.recurrence === 'once' && tk.date === todayIso)
                || (tk.recurrence === 'weekly' && tk.dayOfWeek === todayKey)
                || (tk.recurrence === 'daily');
      if (here && (st === 'open' || st === 'pending' || st === 'late')) dueCount++;
    }
    return { dueCount, lateCount, failCount };
  }, [slots]);
  const streakValue = getStreak();
  const streakAtRisk = streakValue >= 2 && !wasActiveToday() && new Date().getHours() >= STREAK_RISK_HOUR;
  const coachMsg = useMemo(() => {
    const m = pickCoachMessage(buildCoachContext({
      surface: 'home',
      today: { ...todayStats, streakAtRisk, streak: streakValue },
    }));
    return m ? { ...m, cta: null } : null; // bandeau informatif (pas de CTA ici)
  }, [todayStats, streakAtRisk, streakValue]);

  // Label "Semaine du 19 au 25 mai 2026" (ou cross-month "19 mai au 1er juin")
  const weekEnd = (() => { const d = new Date(weekStart); d.setDate(d.getDate() + 6); return d; })();
  const weekLabel = (() => {
    const start = weekStart;
    const sameMonth = start.getMonth() === weekEnd.getMonth();
    const loc = intlLocale(lang);
    const fmtD = new Intl.DateTimeFormat(loc, { day: 'numeric' });
    const fmtDM = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long' });
    const fmtY = new Intl.DateTimeFormat(loc, { year: 'numeric' });
    // 'au' (FR) / 'to' (EN)
    const sep = lang === 'en' ? 'to' : 'au';
    if (sameMonth) {
      return `${fmtD.format(start)} ${sep} ${fmtDM.format(weekEnd)} ${fmtY.format(weekEnd)}`;
    }
    return `${fmtDM.format(start)} ${sep} ${fmtDM.format(weekEnd)} ${fmtY.format(weekEnd)}`;
  })();

  const todayMonday = getMondayOf(new Date());
  const isThisWeek = weekStart.getTime() === todayMonday.getTime();

  function shiftWeek(deltaDays) {
    const d = new Date(weekStart);
    d.setDate(d.getDate() + deltaDays);
    setWeekStart(d);
  }

  return (
    <>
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
        {/* Header */}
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
              <Chip tone="primary">{t('planning.tag')}</Chip>
              {slots !== null && (
                <span style={{ fontSize: 12.5, color: 'var(--ink-500)' }}>
                  {(() => {
                    const slotsLabel = t('planning.slots').split('|')[total > 1 ? 1 : 0];
                    return t('planning.slotsThisWeek', { n: total, label: slotsLabel });
                  })()}
                </span>
              )}
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                onClick={() => setAvailabilityOpen(true)}
                aria-label={t('planning.availability.configure')}
                title={t('planning.availability.configure')}
                style={{
                  width: 36, height: 36, borderRadius: 'var(--r-md)',
                  background: 'var(--surface-sunk)', border: '1px solid var(--line)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: 'pointer', color: 'var(--ink-700)',
                }}
              >
                <LIcon name="clock" size={16} color="var(--ink-700)" />
              </button>
              <button
                onClick={() => setPlanOpen(true)}
                aria-label={t('planning.plan.button')}
                title={t('planning.plan.button')}
                style={{
                  height: 36, borderRadius: 'var(--r-md)', padding: '0 12px',
                  background: 'var(--gold-500)', border: 'none',
                  display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'center',
                  cursor: 'pointer', color: 'var(--ink-900)',
                  fontFamily: 'var(--font-ui)', fontSize: 12.5, fontWeight: 700,
                }}
              >
                📚 {t('planning.plan.short')}
              </button>
              <button
                onClick={() => setEditing({ ...EMPTY_SLOT })}
                aria-label={t('planning.add')}
                title={t('planning.add')}
                style={{
                  width: 36, height: 36, borderRadius: 'var(--r-md)',
                  background: 'var(--primary-600)', border: 'none',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: 'pointer', color: 'white',
                }}
              >
                <LIcon name="plus" size={18} color="white" strokeWidth={2.25} />
              </button>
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
          </div>
          <h2 style={{
            fontFamily: 'var(--font-display)',
            fontSize: 22, fontWeight: 500, letterSpacing: '-0.01em',
            margin: '0 0 10px', color: 'var(--ink-900)', lineHeight: 1.2,
          }}>{t('planning.title')}</h2>

          {/* Navigation semaine */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button onClick={() => shiftWeek(-7)} aria-label={t('planning.prevWeek')} title={t('planning.prevWeek')}
              style={navBtnStyle}>
              <LIcon name="chevron-left" size={16} color="var(--ink-700)" />
            </button>
            <div style={{ flex: 1, textAlign: 'center', fontSize: 13.5, fontWeight: 600, color: 'var(--ink-900)' }}>
              {t('planning.weekOf')} <span style={{ color: 'var(--primary-600)' }}>{weekLabel}</span>
            </div>
            <button onClick={() => shiftWeek(7)} aria-label={t('planning.nextWeek')} title={t('planning.nextWeek')}
              style={navBtnStyle}>
              <LIcon name="chevron-right" size={16} color="var(--ink-700)" />
            </button>
            {!isThisWeek && (
              <button onClick={() => setWeekStart(getMondayOf(new Date()))} title={t('planning.backToThisWeek')}
                style={{ ...navBtnStyle, width: 'auto', padding: '0 10px', fontSize: 12, fontWeight: 600, color: 'var(--primary-600)' }}>
                {t('planning.today')}
              </button>
            )}
          </div>
        </div>

        {/* Body */}
        <div style={{ flex: 1, overflow: 'auto', padding: '18px 16px 24px' }}>
          {slots !== null && coachMsg && (
            <div style={{ padding: '0 4px 16px' }}>
              <CoachBubble msg={coachMsg} />
            </div>
          )}
          {slots === null && (
            <div style={{ padding: 20, color: 'var(--ink-500)', fontSize: 14 }}>
              {t('common.loading')}
            </div>
          )}

          {slots !== null && total === 0 && (
            <div style={{ padding: '24px 20px', color: 'var(--ink-500)', fontSize: 14 }}>
              {error
                ? t('planning.errPrefix', { err: error })
                : t('planning.empty')}
            </div>
          )}

          {(() => null)()}
          {slots !== null && total > 0 && (() => {
            const weekMonday = weekStart;
            return DAY_ORDER.map((day) => {
              const items = byDay[day];
              if (!items.length) return null;
              const slotsLabel = t('planning.slots').split('|')[items.length > 1 ? 1 : 0];
              return (
                <div key={day} style={{ marginBottom: 18 }}>
                  <div style={{
                    fontSize: 11, fontWeight: 700, letterSpacing: '0.08em',
                    textTransform: 'uppercase', color: 'var(--ink-500)',
                    padding: '0 12px 8px',
                    display: 'flex', alignItems: 'baseline', gap: 8,
                  }}>
                    <span>{formatDayHeader(day, weekMonday, lang)}</span>
                    <span style={{ opacity: 0.55, fontWeight: 500 }}>
                      · {items.length} {slotsLabel}
                    </span>
                  </div>
                {/* Bande availability du jour */}
                <AvailabilityBar dayKey={day} availability={availability} t={t} />
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {items.map((slot) => (
                    <SlotRow
                      key={slot.id}
                      slot={slot}
                      busy={busy}
                      onOpen={() => {
                        if (slot.workspaceSlug && onSlotClick) {
                          onSlotClick(slot.workspaceSlug, slot.threadSlug || null);
                        }
                      }}
                      onEdit={() => setEditing({ ...slot })}
                      onDelete={() => handleDelete(slot)}
                      onTransition={(action) => handleTransition(slot, action)}
                    />
                  ))}
                </div>
              </div>
              );
            });
          })()}
        </div>
      </aside>

      {editing && (
        <SlotForm
          slot={editing}
          slots={slots || []}
          busy={busy}
          onCancel={() => setEditing(null)}
          onSave={(payload) => handleSave(payload, editing.id)}
        />
      )}

      {availabilityOpen && (
        <AvailabilityModal
          availability={availability}
          onCancel={() => setAvailabilityOpen(false)}
          onSave={async (next) => {
            try {
              await setAvailability(next);
              setAvailabilityState(next);
              setAvailabilityOpen(false);
            } catch (e) {
              window.alert(t('planning.availability.errSave', { err: e.message }));
            }
          }}
        />
      )}

      {planOpen && (
        <PlanModal
          slots={slots || []}
          availability={availability}
          onCancel={() => setPlanOpen(false)}
          onCreated={async () => {
            setPlanOpen(false);
            await reload();
          }}
        />
      )}
    </>
  );
}

// Bande discrète sous l'entête du jour : "Tu peux travailler entre HH:MM et HH:MM".
function AvailabilityBar({ dayKey, availability, t }) {
  const ranges = availability?.weekly?.[dayKey] || [];
  if (ranges.length === 0) return null;
  const fmt = ranges.map((r) => `${r.start}–${r.end}`).join(' · ');
  return (
    <div style={{
      fontSize: 10.5, color: 'var(--ink-500)',
      padding: '0 12px 6px',
      fontFamily: 'var(--font-mono)',
      letterSpacing: '0.02em',
    }}>
      {t('planning.availability.bar', { ranges: fmt })}
    </div>
  );
}

function SlotRow({ slot, busy, onOpen, onEdit, onDelete, onTransition }) {
  const { t } = useTranslation();
  const [hover, setHover] = useState(false);
  // Status dérivé (open | pending | late | done | fail).
  const status = deriveStatus(slot);
  const statusMeta = STATUS_META[status] || STATUS_META.open;
  // Subtype : source de vérité = slot.subtype, fallback = slot.type.
  const subtype = slot.subtype || slot.type || 'school';
  const subtypeMeta = SUBTYPE_META[subtype] || SUBTYPE_META.school;
  const dot = slot.color || (subtype === 'revision' ? 'var(--gold-500)' : subtype === 'homework' ? '#1684D6' : 'var(--primary-600)');
  // Chaîne SRS : si reviewIndex > 0 → "J+1" / "J+3" / "J+7" / "J+21".
  const srsLabel = (() => {
    if (slot.reviewIndex === undefined || slot.reviewIndex === null) return null;
    const days = [0, 1, 3, 7, 21];
    const d = days[slot.reviewIndex];
    if (d === undefined || d === 0) return null;
    return `J+${d}`;
  })();

  // Boutons de transition selon le status dérivé.
  const transitionButtons = [];
  if (status === 'open' || status === 'late') {
    transitionButtons.push({ action: 'start', label: t('planning.action.start'), tone: 'primary' });
  } else if (status === 'pending') {
    transitionButtons.push({ action: 'complete', label: t('planning.action.complete'), tone: 'success' });
  } else if (status === 'fail') {
    transitionButtons.push({ action: 'reopen', label: t('planning.action.reopen'), tone: 'neutral' });
  }

  return (
    <div
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: 12,
        padding: '10px 12px',
        background: hover ? 'var(--surface-sunk)' : 'transparent',
        borderRadius: 'var(--r-md)',
        transition: 'background 120ms var(--ease-out)',
        opacity: status === 'done' ? 0.7 : 1,
      }}
    >
      <div style={{
        width: 4, alignSelf: 'stretch',
        borderRadius: 4, background: dot,
        flexShrink: 0,
      }} />
      <div
        onClick={onEdit}
        style={{
          flex: 1, minWidth: 0,
          cursor: 'pointer',
        }}
        title={t('planning.editThisSlot')}
      >
        <div style={{
          display: 'flex', alignItems: 'baseline', gap: 8,
          fontSize: 13.5, fontWeight: 600, color: 'var(--ink-900)',
        }}>
          <span style={{ fontFamily: 'var(--font-mono)', fontSize: 12, color: 'var(--ink-500)', fontWeight: 500, whiteSpace: 'nowrap' }}>
            {slot.start}–{slot.end}
          </span>
          <span style={{
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
            textDecoration: status === 'done' ? 'line-through' : 'none',
          }}>
            {slot.title || slot.subject || t('planning.untitled')}
          </span>
        </div>

        {/* Ligne chips : status + subtype + SRS */}
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
          {/* Status */}
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 8px',
            background: statusMeta.bg, color: statusMeta.fg,
            border: `1px solid ${statusMeta.borderColor}`,
            borderRadius: 999,
            fontSize: 10.5, fontWeight: 700, letterSpacing: '0.02em',
          }}>
            {statusMeta.icon && <LIcon name={statusMeta.icon} size={10} color={statusMeta.fg} strokeWidth={2.5} />}
            {t(statusMeta.i18nKey)}
          </span>
          {/* Subtype */}
          <span style={{
            display: 'inline-flex', alignItems: 'center', gap: 4,
            padding: '2px 8px',
            background: subtypeMeta.bg, color: subtypeMeta.fg,
            border: `1px solid ${subtypeMeta.borderColor}`,
            borderRadius: 999,
            fontSize: 10.5, fontWeight: 700, letterSpacing: '0.02em',
          }}>
            <span>{subtypeMeta.icon}</span>
            {t(subtypeMeta.i18nKey)}
          </span>
          {/* Chaîne SRS */}
          {srsLabel && (
            <span style={{
              padding: '2px 8px',
              background: 'var(--gold-50, #FCEBC2)', color: '#5C3A02',
              border: '1px solid #F8DD9E',
              borderRadius: 999,
              fontFamily: 'var(--font-mono)', fontSize: 10, fontWeight: 700,
            }}>{srsLabel}</span>
          )}
        </div>

        {/* Métadonnées : teacher · room */}
        {(slot.teacher || slot.room) && (
          <div style={{
            marginTop: 4, fontSize: 12,
            color: 'var(--ink-500)', lineHeight: 1.4,
            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
          }}>
            {[slot.teacher, slot.room].filter(Boolean).join(' · ')}
          </div>
        )}

        {/* Badge thread cliquable + boutons d'action */}
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          {slot.threadSlug && slot.workspaceSlug && (
            <button
              onClick={(e) => { e.stopPropagation(); onOpen?.(); }}
              title={t('planning.openChapterTitle', { label: slot.threadLabel || '' })}
              style={{
                display: 'inline-flex', alignItems: 'center', gap: 6,
                padding: '4px 10px',
                background: 'var(--primary-50)', color: 'var(--primary-600)',
                border: '1px solid var(--primary-200, #C8B8F0)',
                borderRadius: 999,
                fontFamily: 'var(--font-ui)', fontSize: 11.5, fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              📚 {slot.threadLabel || t('planning.openChapter')}
            </button>
          )}
          {transitionButtons.map((b) => (
            <button
              key={b.action}
              onClick={(e) => { e.stopPropagation(); onTransition?.(b.action); }}
              disabled={busy}
              style={{
                padding: '4px 12px',
                background: b.tone === 'primary' ? 'var(--primary-600)'
                  : b.tone === 'success' ? '#0E9F6E' : 'var(--surface-sunk)',
                color: b.tone === 'neutral' ? 'var(--ink-700)' : 'white',
                border: b.tone === 'neutral' ? '1px solid var(--line-strong)' : 'none',
                borderRadius: 999,
                fontFamily: 'var(--font-ui)', fontSize: 11.5, fontWeight: 700,
                cursor: busy ? 'wait' : 'pointer',
              }}
            >{b.label}</button>
          ))}
        </div>
      </div>
      <div style={{
        display: 'flex', gap: 2,
        opacity: hover ? 1 : 0.35,
        transition: 'opacity 120ms var(--ease-out)',
      }}>
        <IconButton name="edit" label={t('common.edit')} onClick={onEdit} />
        <IconButton name="trash" label={t('common.delete')} onClick={onDelete} danger />
      </div>
    </div>
  );
}

function IconButton({ name, label, onClick, danger = false }) {
  const [hover, setHover] = useState(false);
  return (
    <button
      onClick={(e) => { e.stopPropagation(); onClick(); }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      aria-label={label}
      title={label}
      style={{
        width: 28, height: 28, borderRadius: 'var(--r-sm)',
        background: hover ? (danger ? '#FEE2E2' : 'var(--paper-deep)') : 'transparent',
        border: 'none', cursor: 'pointer',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        color: danger && hover ? '#B91C1C' : 'var(--ink-500)',
        transition: 'background 120ms, color 120ms',
      }}
    >
      <LIcon name={name} size={14} color="currentColor" />
    </button>
  );
}

// ============================================================
// SlotForm — modal overlay au-dessus du sheet pour create/edit
// ============================================================
function SlotForm({ slot, slots, busy, onCancel, onSave }) {
  const { t, lang } = useTranslation();
  const initial = { ...EMPTY_SLOT, ...slot };
  // Migration douce : si pas de subtype, on initialise depuis `type`.
  if (!initial.subtype) initial.subtype = initial.type || 'school';
  const [form, setForm] = useState(initial);
  const [err, setErr] = useState(null);
  const [forceCollision, setForceCollision] = useState(false);
  const isEdit = !!slot.id;

  // Cascade matière → chapitre, filtrée sur la CLASSE de l'élève.
  // Matière = workspaces de sa classe ; Chapitre = threads du workspace choisi.
  const [allWorkspaces, setAllWorkspaces] = useState([]);
  const [threadOptions, setThreadOptions] = useState([]);
  const [loadingWs, setLoadingWs] = useState(false);
  const [loadingThr, setLoadingThr] = useState(false);

  // Classe de l'élève depuis userSettings (source de vérité personnalisation).
  const studentClass = (() => {
    try { return JSON.parse(getCurrentUser()?.userSettings || '{}').classe || null; }
    catch { return null; }
  })();

  // Au mount : charge les workspaces de la classe de l'élève uniquement.
  useEffect(() => {
    let cancel = false;
    async function loadSubjects() {
      if (!studentClass) { setAllWorkspaces([]); return; }
      setLoadingWs(true);
      try {
        const d = await fetchSubjects(studentClass);
        const all = (d.subjects || []).map((s) => ({ slug: s.slug, name: s.name }));
        all.sort((a, b) => a.name.localeCompare(b.name));
        if (!cancel) setAllWorkspaces(all);
      } catch (_) {}
      if (!cancel) setLoadingWs(false);
    }
    loadSubjects();
    return () => { cancel = true; };
  }, [studentClass]);

  // Quand workspaceSlug change : charge les threads
  useEffect(() => {
    let cancel = false;
    if (!form.workspaceSlug) { setThreadOptions([]); return; }
    async function loadThreads() {
      setLoadingThr(true);
      try {
        const dt = await fetchThreads(form.workspaceSlug);
        if (!cancel) {
          const ths = (dt.threads || []).map((t) => ({
            slug: t.subchapterSlug || t.slug,
            name: t.name,
          }));
          setThreadOptions(ths);
        }
      } catch (_) {
        if (!cancel) setThreadOptions([]);
      }
      if (!cancel) setLoadingThr(false);
    }
    loadThreads();
    return () => { cancel = true; };
  }, [form.workspaceSlug]);

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  // Nom de la matière (workspace) sélectionnée → sert de `subject` auto.
  const selectedWorkspaceName = (allWorkspaces.find((w) => w.slug === form.workspaceSlug) || {}).name || '';

  function handleSubmit(e) {
    e.preventDefault();
    setErr(null);
    // Le titre OU la matière liée doit être présent.
    if (!form.title.trim() && !form.workspaceSlug) {
      setErr(t('planning.errTitleOrSubject'));
      return;
    }
    if (form.start >= form.end) {
      setErr(t('planning.errEndAfterStart'));
      return;
    }
    if (form.recurrence === 'once' && !form.date) {
      setErr(t('planning.errDateRequired'));
      return;
    }
    // Mirror `type` depuis `subtype` (backend whitelist: school/revision).
    const type = form.subtype === 'school' ? 'school' : 'revision';
    const subtype = form.subtype || type;

    // Anti-collision : si chevauchement et pas déjà forcé, on demande.
    const candidate = {
      id: slot.id,
      dayOfWeek: form.dayOfWeek,
      start: form.start,
      end: form.end,
      recurrence: form.recurrence,
      date: form.recurrence === 'once' ? form.date : undefined,
    };
    if (!forceCollision && hasCollision(slots || [], candidate)) {
      const proceed = window.confirm(t('planning.errCollision'));
      if (!proceed) return;
      setForceCollision(true);
    }

    const payload = {
      type,
      subtype,
      dayOfWeek: form.dayOfWeek,
      start: form.start,
      end: form.end,
      recurrence: form.recurrence,
      // Titre : saisi, sinon nom du chapitre, sinon nom de la matière.
      title: form.title.trim() || form.threadLabel.trim() || selectedWorkspaceName,
      subject: selectedWorkspaceName,        // auto depuis le workspace
      note: (form.note || '').trim(),         // = Description
      workspaceSlug: form.workspaceSlug.trim() || null,
      threadSlug: form.threadSlug.trim() || null,
      threadLabel: form.threadLabel.trim(),
    };
    if (form.recurrence === 'once') payload.date = form.date;
    onSave(payload);
  }

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(26, 24, 20, 0.45)',
        zIndex: 100,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <form
        onClick={(e) => e.stopPropagation()}
        onSubmit={handleSubmit}
        style={{
          background: 'var(--surface)',
          borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)',
          width: 'min(460px, 100%)',
          maxHeight: '92vh',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{
          padding: '18px 24px', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <h3 style={{
            margin: 0, fontFamily: 'var(--font-display)',
            fontSize: 20, fontWeight: 500, color: 'var(--ink-900)',
          }}>
            {isEdit ? t('planning.editSlot') : t('planning.newSlot')}
          </h3>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('common.close')}
            style={{
              width: 32, height: 32, borderRadius: 'var(--r-sm)',
              background: 'var(--surface-sunk)', border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <LIcon name="x" size={16} color="var(--ink-700)" />
          </button>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Row>
            <Field label={t('planning.field.type')}>
              <select value={form.subtype} onChange={(e) => set({ subtype: e.target.value })} style={input}>
                <option value="school">{t('planning.subtype.school')}</option>
                <option value="revision">{t('planning.subtype.revision')}</option>
                <option value="homework">{t('planning.subtype.homework')}</option>
              </select>
            </Field>
            <Field label={t('planning.field.day')}>
              <select value={form.dayOfWeek} onChange={(e) => set({ dayOfWeek: e.target.value })} style={input}>
                {DAY_ORDER.map((d) => <option key={d} value={d}>{dayLabel(d, lang)}</option>)}
              </select>
            </Field>
          </Row>

          <Row>
            <Field label={t('planning.field.start')}>
              <input type="time" value={form.start} onChange={(e) => set({ start: e.target.value })} style={input} required />
            </Field>
            <Field label={t('planning.field.end')}>
              <input type="time" value={form.end} onChange={(e) => set({ end: e.target.value })} style={input} required />
            </Field>
            <Field label={t('planning.field.recurrence')}>
              <select value={form.recurrence} onChange={(e) => set({ recurrence: e.target.value })} style={input}>
                <option value="weekly">{t('planning.recurrence.weekly')}</option>
                <option value="daily">{t('planning.recurrence.daily')}</option>
                <option value="once">{t('planning.recurrence.once')}</option>
              </select>
            </Field>
          </Row>

          {form.recurrence === 'once' && (
            <Field label={t('planning.field.date')}>
              <input
                type="date"
                value={form.date || ''}
                onChange={(e) => {
                  const v = e.target.value;
                  const d = dayKeyFromDateStr(v);
                  set({ date: v, ...(d ? { dayOfWeek: d } : {}) });
                }}
                style={input}
                required
              />
            </Field>
          )}

          {/* Matière (workspaces de la classe de l'élève) */}
          <Field label={studentClass
            ? t('planning.subjectForClass', { class: studentClass.toUpperCase() })
            : t('planning.subject')}>
            <select
              value={form.workspaceSlug || ''}
              onChange={(e) => set({
                workspaceSlug: e.target.value || null,
                threadSlug: null, threadLabel: '',  // reset chapitre quand matière change
              })}
              style={input}
              disabled={loadingWs}
            >
              <option value="">{t('planning.noneSubject')}</option>
              {allWorkspaces.map((w) => (
                <option key={w.slug} value={w.slug}>{w.name}</option>
              ))}
            </select>
          </Field>

          {/* Chapitre (threads du workspace choisi) */}
          {form.workspaceSlug && (
            <Field label={`${t('planning.chapter')}${loadingThr ? t('planning.chapterLoadingSuffix') : ''}`}>
              <select
                value={form.threadSlug || ''}
                onChange={(e) => {
                  const slug = e.target.value || null;
                  const found = threadOptions.find((opt) => opt.slug === slug);
                  set({ threadSlug: slug, threadLabel: found ? found.name : '' });
                }}
                style={input}
                disabled={loadingThr || threadOptions.length === 0}
              >
                <option value="">{t('planning.noneChapter')}</option>
                {threadOptions.map((opt) => (
                  <option key={opt.slug} value={opt.slug}>{opt.name}</option>
                ))}
              </select>
            </Field>
          )}

          {/* Titre (optionnel : par défaut = nom du chapitre) */}
          <Field label={t('planning.field.titleOptional')}>
            <input type="text" value={form.title} onChange={(e) => set({ title: e.target.value })}
                   placeholder={form.threadLabel || t('planning.placeholder.title')} style={input} />
          </Field>

          {/* Description (= note backend) */}
          <Field label={t('planning.field.description')}>
            <textarea
              value={form.note || ''}
              onChange={(e) => set({ note: e.target.value })}
              placeholder={t('planning.placeholder.description')}
              rows={3}
              style={{ ...input, resize: 'vertical', minHeight: 64, fontFamily: 'var(--font-ui)' }}
            />
          </Field>

          {err && (
            <div style={{
              background: '#FEF2F2', color: '#991B1B',
              padding: '10px 12px', borderRadius: 8,
              fontSize: 13, border: '1px solid #FECACA',
            }}>{err}</div>
          )}
        </div>

        <div style={{
          padding: '14px 24px', borderTop: '1px solid var(--line)',
          background: 'var(--paper)',
          display: 'flex', justifyContent: 'flex-end', gap: 10,
        }}>
          <button type="button" onClick={onCancel} disabled={busy} style={btnSecondary}>
            {t('common.cancel')}
          </button>
          <button type="submit" disabled={busy} style={{ ...btnPrimary, opacity: busy ? 0.6 : 1 }}>
            {busy ? t('common.saving') : (isEdit ? t('common.save') : t('common.create'))}
          </button>
        </div>
      </form>
    </div>
  );
}

function Row({ children }) {
  return <div style={{ display: 'flex', gap: 10 }}>{children}</div>;
}

function Field({ label, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 0 }}>
      <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-700)' }}>{label}</span>
      {children}
    </label>
  );
}

const input = {
  width: '100%',
  padding: '8px 10px',
  fontSize: 14,
  fontFamily: 'var(--font-ui)',
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--r-sm)',
  color: 'var(--ink-900)',
  boxSizing: 'border-box',
};

const btnPrimary = {
  padding: '8px 16px',
  background: 'var(--primary-600)', color: 'white',
  border: 'none', borderRadius: 'var(--r-sm)',
  fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600,
  cursor: 'pointer',
};

const btnSecondary = {
  padding: '8px 16px',
  background: 'var(--surface-sunk)', color: 'var(--ink-700)',
  border: '1px solid var(--line)', borderRadius: 'var(--r-sm)',
  fontFamily: 'var(--font-ui)', fontSize: 14, fontWeight: 600,
  cursor: 'pointer',
};

// ============================================================
// AvailabilityModal — config des plages où l'élève peut travailler
// 1 plage par jour pour MVP (le backend accepte un tableau).
// ============================================================
function AvailabilityModal({ availability, onCancel, onSave }) {
  const { t, lang } = useTranslation();
  // Normalise la config existante : 1 plage [start,end] par jour (1ère si plusieurs).
  const initial = {};
  for (const d of DAY_ORDER) {
    const ranges = availability?.weekly?.[d] || [];
    if (ranges.length > 0) {
      initial[d] = { enabled: true, start: ranges[0].start, end: ranges[0].end };
    } else {
      initial[d] = { enabled: false, start: '17:00', end: '21:00' };
    }
  }
  const [days, setDays] = useState(initial);

  function setDay(key, patch) {
    setDays((d) => ({ ...d, [key]: { ...d[key], ...patch } }));
  }

  function handleSave() {
    const weekly = {};
    for (const d of DAY_ORDER) {
      weekly[d] = days[d].enabled && days[d].start < days[d].end
        ? [{ start: days[d].start, end: days[d].end }]
        : [];
    }
    onSave({ weekly });
  }

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0,
        background: 'rgba(26, 24, 20, 0.45)',
        zIndex: 100,
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20,
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface)',
          borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)',
          width: 'min(480px, 100%)',
          maxHeight: '92vh',
          display: 'flex', flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <div style={{
          padding: '18px 24px', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div>
            <h3 style={{
              margin: 0, fontFamily: 'var(--font-display)',
              fontSize: 20, fontWeight: 500, color: 'var(--ink-900)',
            }}>{t('planning.availability.title')}</h3>
            <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--ink-500)' }}>
              {t('planning.availability.subtitle')}
            </div>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label={t('common.close')}
            style={{
              width: 32, height: 32, borderRadius: 'var(--r-sm)',
              background: 'var(--surface-sunk)', border: 'none',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <LIcon name="x" size={16} color="var(--ink-700)" />
          </button>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 20, display: 'flex', flexDirection: 'column', gap: 10 }}>
          {DAY_ORDER.map((d) => (
            <div key={d} style={{
              display: 'flex', alignItems: 'center', gap: 10,
              padding: '8px 12px',
              background: days[d].enabled ? 'var(--surface-sunk)' : 'transparent',
              border: '1px solid var(--line)',
              borderRadius: 'var(--r-md)',
            }}>
              <label style={{
                display: 'flex', alignItems: 'center', gap: 8,
                minWidth: 120, fontSize: 13, fontWeight: 600, color: 'var(--ink-900)',
                cursor: 'pointer',
              }}>
                <input
                  type="checkbox"
                  checked={days[d].enabled}
                  onChange={(e) => setDay(d, { enabled: e.target.checked })}
                />
                {dayLabel(d, lang)}
              </label>
              <input
                type="time"
                value={days[d].start}
                onChange={(e) => setDay(d, { start: e.target.value })}
                disabled={!days[d].enabled}
                style={{ ...input, width: 100, flex: 'none' }}
              />
              <span style={{ color: 'var(--ink-500)' }}>—</span>
              <input
                type="time"
                value={days[d].end}
                onChange={(e) => setDay(d, { end: e.target.value })}
                disabled={!days[d].enabled}
                style={{ ...input, width: 100, flex: 'none' }}
              />
            </div>
          ))}
        </div>

        <div style={{
          padding: '14px 24px', borderTop: '1px solid var(--line)',
          background: 'var(--paper)',
          display: 'flex', justifyContent: 'flex-end', gap: 10,
        }}>
          <button type="button" onClick={onCancel} style={btnSecondary}>
            {t('common.cancel')}
          </button>
          <button type="button" onClick={handleSave} style={btnPrimary}>
            {t('common.save')}
          </button>
        </div>
      </div>
    </div>
  );
}

// ============================================================
// PlanModal — "Planifier un temps de travail"
// Choix matière + chapitre + 1ère date → chaîne SRS (J+0..J+21).
// ============================================================
function PlanModal({ slots, availability, onCancel, onCreated }) {
  const { t, lang } = useTranslation();
  const [allWorkspaces, setAllWorkspaces] = useState([]);
  const [threadOptions, setThreadOptions] = useState([]);
  const [loadingWs, setLoadingWs] = useState(false);
  const [loadingThr, setLoadingThr] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [form, setForm] = useState({
    workspaceSlug: '', workspaceName: '',
    threadSlug: '', threadLabel: '',
    firstDate: '',
  });
  const set = (patch) => setForm((f) => ({ ...f, ...patch }));

  useEffect(() => {
    let cancel = false;
    async function loadAll() {
      setLoadingWs(true);
      try {
        // P14 — Restreint aux matières de la CLASSE de l'utilisateur (sa
        // classe est la seule pertinente pour planifier ses révisions).
        let userClass = null;
        try { userClass = JSON.parse(getCurrentUser()?.userSettings || '{}').classe || null; } catch (_) {}
        const cat = await fetchCatalog();
        const allClasses = (cat.cycles || []).flatMap((c) => c.classes || []).filter((cl) => cl.hasContent);
        const classes = userClass
          ? allClasses.filter((cl) => cl.slug === userClass)
          : allClasses;
        const lists = await Promise.all(
          classes.map((cl) => fetchSubjects(cl.slug).then((d) => d.subjects || []).catch(() => []))
        );
        const all = lists.flat().map((s) => ({ slug: s.slug, name: s.name }));
        all.sort((a, b) => a.name.localeCompare(b.name));
        if (!cancel) setAllWorkspaces(all);
      } catch (_) {}
      if (!cancel) setLoadingWs(false);
    }
    loadAll();
    return () => { cancel = true; };
  }, []);

  useEffect(() => {
    let cancel = false;
    if (!form.workspaceSlug) { setThreadOptions([]); return; }
    async function loadThreads() {
      setLoadingThr(true);
      try {
        const dt = await fetchThreads(form.workspaceSlug);
        if (!cancel) {
          setThreadOptions((dt.threads || []).map((th) => ({
            slug: th.subchapterSlug || th.slug,
            name: th.name,
          })));
        }
      } catch (_) { if (!cancel) setThreadOptions([]); }
      if (!cancel) setLoadingThr(false);
    }
    loadThreads();
    return () => { cancel = true; };
  }, [form.workspaceSlug]);

  // Preview des 5 dates calculées (simulation findFreeSlot, sans créer).
  const preview = (() => {
    if (!form.threadSlug) return [];
    const base = form.firstDate ? new Date(form.firstDate + 'T00:00:00') : new Date();
    const running = [...(slots || [])];
    const dates = [];
    let t0Date = null;
    for (let i = 0; i < SRS_INTERVALS_DAYS.length; i++) {
      const from = i === 0 ? base : addDaysLocal(t0Date, SRS_INTERVALS_DAYS[i]);
      const slot = findFreeSlot(running, availability, 25, from);
      if (!slot) { dates.push(null); continue; }
      if (i === 0) t0Date = new Date(slot.date + 'T00:00:00');
      dates.push(slot);
      running.push({ recurrence: 'once', date: slot.date, dayOfWeek: slot.dayOfWeek, start: slot.start, end: slot.end });
    }
    return dates;
  })();

  async function handleCreate() {
    setErr(null);
    if (!form.workspaceSlug || !form.threadSlug) {
      setErr(t('planning.plan.errSelect'));
      return;
    }
    setBusy(true);
    try {
      const r = await createChapterTaskChain({
        schedule: slots || [],
        availability,
        workspaceSlug: form.workspaceSlug,
        threadSlug: form.threadSlug,
        threadLabel: form.threadLabel,
        subjectName: form.workspaceName,
        origin: 'srs',
        firstDate: form.firstDate ? new Date(form.firstDate + 'T00:00:00') : undefined,
      });
      if (r?.skipped) {
        if (r.reason === 'srs-chain-exists' || r.reason === 'active-task-exists') {
          setErr(t('planning.plan.errExists'));
        } else {
          setErr(t('planning.plan.errNoSlot'));
        }
        setBusy(false);
        return;
      }
      onCreated?.();
    } catch (e) {
      setErr(e.message);
      setBusy(false);
    }
  }

  return (
    <div
      onClick={onCancel}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(26, 24, 20, 0.45)',
        zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 20, fontFamily: 'var(--font-ui)',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: 'var(--surface)', borderRadius: 'var(--r-lg)',
          boxShadow: 'var(--shadow-xl)', width: 'min(480px, 100%)',
          maxHeight: '92vh', display: 'flex', flexDirection: 'column', overflow: 'hidden',
        }}
      >
        <div style={{
          padding: '18px 24px', borderBottom: '1px solid var(--line)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div>
            <h3 style={{ margin: 0, fontFamily: 'var(--font-display)', fontSize: 20, fontWeight: 500, color: 'var(--ink-900)' }}>
              {t('planning.plan.title')}
            </h3>
            <div style={{ marginTop: 4, fontSize: 12.5, color: 'var(--ink-500)' }}>
              {t('planning.plan.subtitle')}
            </div>
          </div>
          <button type="button" onClick={onCancel} aria-label={t('common.close')}
            style={{ width: 32, height: 32, borderRadius: 'var(--r-sm)', background: 'var(--surface-sunk)', border: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer' }}>
            <LIcon name="x" size={16} color="var(--ink-700)" />
          </button>
        </div>

        <div style={{ flex: 1, overflow: 'auto', padding: 24, display: 'flex', flexDirection: 'column', gap: 14 }}>
          <Field label={t('planning.subject')}>
            <select
              value={form.workspaceSlug}
              onChange={(e) => {
                const ws = allWorkspaces.find((w) => w.slug === e.target.value);
                set({ workspaceSlug: e.target.value, workspaceName: ws?.name || '', threadSlug: '', threadLabel: '' });
              }}
              style={input} disabled={loadingWs}
            >
              <option value="">{t('planning.noneSubject')}</option>
              {allWorkspaces.map((w) => <option key={w.slug} value={w.slug}>{w.name}</option>)}
            </select>
          </Field>

          {form.workspaceSlug && (
            <Field label={`${t('planning.chapter')}${loadingThr ? t('planning.chapterLoadingSuffix') : ''}`}>
              <select
                value={form.threadSlug}
                onChange={(e) => {
                  const th = threadOptions.find((o) => o.slug === e.target.value);
                  set({ threadSlug: e.target.value, threadLabel: th?.name || '' });
                }}
                style={input} disabled={loadingThr || threadOptions.length === 0}
              >
                <option value="">{t('planning.noneChapter')}</option>
                {threadOptions.map((o) => <option key={o.slug} value={o.slug}>{o.name}</option>)}
              </select>
            </Field>
          )}

          <Field label={t('planning.plan.firstDate')}>
            <input type="date" value={form.firstDate} onChange={(e) => set({ firstDate: e.target.value })} style={input} />
          </Field>

          {/* Preview des 5 séances */}
          {form.threadSlug && (
            <div style={{
              background: 'var(--surface-sunk)', borderRadius: 'var(--r-md)',
              padding: '12px 14px', fontSize: 12.5,
            }}>
              <div style={{ fontWeight: 700, color: 'var(--ink-700)', marginBottom: 8 }}>
                {t('planning.plan.previewTitle')}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                {preview.map((slot, i) => (
                  <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center', color: slot ? 'var(--ink-900)' : '#B91C1C' }}>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, fontWeight: 700, minWidth: 36 }}>
                      {i === 0 ? 'J+0' : `J+${SRS_INTERVALS_DAYS[i]}`}
                    </span>
                    {slot ? (
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                        {slot.date} · {slot.start}–{slot.end}
                      </span>
                    ) : (
                      <span style={{ fontSize: 11.5 }}>{t('planning.plan.noSlotForStep')}</span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {err && (
            <div style={{ background: '#FEF2F2', color: '#991B1B', padding: '10px 12px', borderRadius: 8, fontSize: 13, border: '1px solid #FECACA' }}>{err}</div>
          )}
        </div>

        <div style={{
          padding: '14px 24px', borderTop: '1px solid var(--line)', background: 'var(--paper)',
          display: 'flex', justifyContent: 'flex-end', gap: 10,
        }}>
          <button type="button" onClick={onCancel} disabled={busy} style={btnSecondary}>{t('common.cancel')}</button>
          <button type="button" onClick={handleCreate} disabled={busy || !form.threadSlug}
            style={{ ...btnPrimary, opacity: (busy || !form.threadSlug) ? 0.6 : 1 }}>
            {busy ? t('common.creating') : t('planning.plan.create')}
          </button>
        </div>
      </div>
    </div>
  );
}

// Helper local (PlanModal preview) : ajoute n jours à une Date.
function addDaysLocal(d, n) {
  const out = new Date(d);
  out.setDate(out.getDate() + n);
  return out;
}

export default PlanningSheet;
