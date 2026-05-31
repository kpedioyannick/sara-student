import React, { useState } from 'react';
import { Eyebrow, LIcon } from '../lib/components';
import { login } from '../lib/api';
import { useTranslation } from '../lib/i18n';

// Auth shell — three views: login, register (multi-step), forgot password.
// Used at the top of the app router; once you "sign in" we drop into the main app.

function AuthShell({ initialView = 'login', onAuthenticated }) {
  const { t } = useTranslation();
  const [view, setView] = React.useState(initialView);

  return (
    <div style={{
      minHeight: '100vh',
      background: 'var(--paper)',
      display: 'grid',
      gridTemplateColumns: 'minmax(420px, 1fr) minmax(480px, 1fr)',
      fontFamily: 'var(--font-ui)',
    }}>
      {/* Left panel — brand */}
      <AuthBrandPanel />

      {/* Right panel — form */}
      <div style={{
        display: 'flex', flexDirection: 'column',
        padding: '40px 56px 32px',
        overflowY: 'auto',
      }}>
        <header style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, marginBottom: 'auto' }}>
          <AuthLangSwitch />
          {view === 'login' && (
            <span style={{ fontSize: 14, color: 'var(--ink-500)' }}>
              {t('auth.login.noAccount')}{' '}
              <button
                onClick={() => setView('register')}
                style={authLink}
              >{t('auth.login.createAccount')}</button>
            </span>
          )}
          {view !== 'login' && (
            <span style={{ fontSize: 14, color: 'var(--ink-500)' }}>
              {t('auth.login.haveAccount')}{' '}
              <button onClick={() => setView('login')} style={authLink}>{t('auth.login.submit')}</button>
            </span>
          )}
        </header>

        <main style={{ width: '100%', maxWidth: 440, margin: '0 auto', padding: '40px 0' }}>
          {view === 'login'    && <LoginView    onSubmit={onAuthenticated} onForgot={() => setView('forgot')} onRegister={() => setView('register')} />}
          {view === 'register' && <RegisterView onSubmit={onAuthenticated} onLogin={() => setView('login')} />}
          {view === 'forgot'   && <ForgotView   onBack={() => setView('login')} />}
        </main>

        <footer style={{
          marginTop: 'auto', paddingTop: 32,
          fontSize: 12, color: 'var(--ink-400)',
          display: 'flex', gap: 16,
        }}>
          <a href="/legal/privacy.html" style={{ color: 'inherit', textDecoration: 'none' }}>{t('legal.privacy')}</a>
          <a href="/legal/mentions-legales.html" style={{ color: 'inherit', textDecoration: 'none' }}>{t('legal.mentions')}</a>
          <a href="/legal/cgu.html" style={{ color: 'inherit', textDecoration: 'none' }}>{t('legal.cgu')}</a>
          <span style={{ marginLeft: 'auto' }}>{t('auth.copyright')}</span>
        </footer>
      </div>
    </div>
  );
}

// LangSwitch local pour le AuthShell (le LangSwitch du TopNav n'apparaît
// qu'après login). Style aligné sur celui du TopNav.
function AuthLangSwitch() {
  const { lang, setLang } = useTranslation();
  const opts = [
    { code: 'fr', flag: '🇫🇷', label: 'Français' },
    // P13 — EN masqué temporairement (lot FR-only). Réactiver pour multi-langues.
    // { code: 'en', flag: '🇺🇸', label: 'English' },
  ];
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
            type="button"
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

const authLink = {
  background: 'none', border: 'none', padding: 0,
  color: 'var(--primary-600)', fontWeight: 600, fontSize: 14,
  cursor: 'pointer', fontFamily: 'var(--font-ui)',
  textDecoration: 'underline', textUnderlineOffset: 3,
};

// ============================================================
// LEFT BRAND PANEL
// ============================================================
function AuthBrandPanel() {
  const { t } = useTranslation();
  return (
    <div style={{
      background: `
        radial-gradient(1200px 600px at 20% 10%, rgba(232,197,111,0.15), transparent 60%),
        radial-gradient(900px 500px at 90% 90%, rgba(27,58,110,0.18), transparent 55%),
        linear-gradient(180deg, var(--primary-800), var(--primary-900))
      `,
      color: 'white',
      padding: '40px 56px 32px',
      display: 'flex', flexDirection: 'column',
      position: 'relative',
      overflow: 'hidden',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <span style={{
          fontFamily: 'var(--font-display)',
          fontSize: 24, fontWeight: 500, letterSpacing: '-0.01em',
          color: 'white',
        }}>Sara<span style={{ color: 'var(--gold-300)' }}>.</span></span>
      </div>

      <div style={{ marginTop: 'auto', maxWidth: 460 }}>
        <div style={{
          fontSize: 11, fontWeight: 700, letterSpacing: '0.12em',
          textTransform: 'uppercase', color: 'var(--gold-300)',
        }}>
          {t('auth.brand.eyebrow')}
        </div>
        <h1 style={{
          fontFamily: 'var(--font-display)',
          fontSize: 56, fontWeight: 500, letterSpacing: '-0.02em',
          lineHeight: 1.05, margin: '14px 0 18px',
          color: 'white',  // force blanc explicite (override potentiel CSS global)
        }}>
          {t('auth.brand.h1.line1')}<br />
          {t('auth.brand.h1.line2')}<br />
          <em style={{ color: 'var(--gold-300)', fontStyle: 'italic' }}>{t('auth.brand.h1.line3')}</em>
        </h1>
        <p style={{ fontSize: 17, lineHeight: 1.55, color: 'rgba(255,255,255,0.78)', margin: 0 }}>
          {t('auth.brand.tagline')}
        </p>
      </div>

      <div style={{
        marginTop: 36,
        display: 'flex', gap: 28, fontSize: 13,
        color: 'rgba(255,255,255,0.6)',
      }}>
        <Metric value={t('auth.brand.metric1.value')} label={t('auth.brand.metric1.label')} />
        <Metric value={t('auth.brand.metric2.value')} label={t('auth.brand.metric2.label')} />
        <Metric value={t('auth.brand.metric3.value')} label={t('auth.brand.metric3.label')} />
      </div>
    </div>
  );
}

function Metric({ value, label }) {
  return (
    <div>
      <div style={{
        fontFamily: 'var(--font-display)',
        fontSize: 22, fontWeight: 500, color: 'white',
        letterSpacing: '-0.01em',
      }}>{value}</div>
      <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.55)', marginTop: 2 }}>
        {label}
      </div>
    </div>
  );
}

// ============================================================
// LOGIN
// ============================================================
function LoginView({ onSubmit, onForgot }) {
  const { t } = useTranslation();
  const [username, setUsername] = React.useState('');
  const [password, setPassword] = React.useState('');
  const [showPw, setShowPw] = React.useState(false);
  const [error, setError] = React.useState(null);
  const [pending, setPending] = React.useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);
    setPending(true);
    try {
      const user = await login(username.trim(), password);
      onSubmit(user);
    } catch (err) {
      setError(err?.message || t('auth.login.connectionFailed'));
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={handleSubmit}
      style={{ display: 'flex', flexDirection: 'column', gap: 18 }}
    >
      <div>
        <Eyebrow>{t('auth.login.eyebrow')}</Eyebrow>
        <h2 style={authH1}>{t('auth.login.title')}</h2>
        <p style={authSubtitle}>{t('auth.login.subtitle')}</p>
      </div>

      <AuthField label={t('auth.login.id')}>
        <input
          type="text" required autoComplete="username"
          value={username} onChange={(e) => setUsername(e.target.value)}
          placeholder={t('auth.login.idPlaceholder')}
          style={authInput}
        />
      </AuthField>

      <AuthField label={t('auth.login.password')} trailing={
        <button type="button" onClick={onForgot} style={authLinkSmall}>
          {t('auth.login.forgotPw')}
        </button>
      }>
        <div style={{ position: 'relative' }}>
          <input
            type={showPw ? 'text' : 'password'} required autoComplete="current-password"
            value={password} onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            style={{ ...authInput, paddingRight: 44 }}
          />
          <button type="button" onClick={() => setShowPw(!showPw)} style={pwToggle} aria-label={t('auth.login.pwAria')}>
            <EyeIcon open={showPw} />
          </button>
        </div>
      </AuthField>

      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: 'var(--ink-700)' }}>
        <input type="checkbox" defaultChecked style={{ accentColor: 'var(--primary-600)', width: 16, height: 16 }} />
        {t('auth.login.stayConnected')}
      </label>

      {error && (
        <div style={{
          background: '#FEF2F2', color: '#991B1B',
          padding: '10px 12px', borderRadius: 8,
          fontSize: 13.5, border: '1px solid #FECACA',
        }}>{error}</div>
      )}

      <button type="submit" disabled={pending} style={{ ...primaryBtn, opacity: pending ? 0.6 : 1 }}>
        {pending ? t('auth.login.submitting') : <>{t('auth.login.submit')} <LIcon name="arrow-right" size={16} color="white" /></>}
      </button>

      <Divider>{t('auth.login.or')}</Divider>

      <div style={{ display: 'flex', gap: 10 }}>
        <SocialButton provider="google" />
        <SocialButton provider="apple" />
      </div>
    </form>
  );
}

// ============================================================
// REGISTER — 3-step wizard
// ============================================================
function RegisterView({ onSubmit }) {
  const { t, lang } = useTranslation();
  const [step, setStep] = React.useState(1);
  const [form, setForm] = React.useState({
    program: null,    // 'fr' | 'us'  (step 1)
    username: '',     // identifiant libre — login ou email (step 2)
    password: '',     // mdp ≥ 6 chars (step 2)
    isParent: false,  // P12 — case "Je suis parent" (step 2)
    parentEmail: '',  // P12 — email recommandé pour recevoir les progrès (step 2)
    klass: null,      // ex 'ce1' (fr) ou '7th' (us) (step 3)
  });
  const set = (patch) => setForm({ ...form, ...patch });
  const TOTAL = 3;
  const [parentModalOpen, setParentModalOpen] = React.useState(false);

  async function doSignup() {
    const userLang = form.program === 'usa' ? 'en' : 'fr';
    const { register } = await import('../lib/api');
    const user = await register({
      username: form.username.trim(),
      password: form.password,
      classe: form.klass,
      lang: userLang,
      program: form.program,
      isParent: form.isParent,
      parentEmail: form.isParent ? form.parentEmail.trim() : '',
    });
    onSubmit(user);
  }

  function handleSignup() {
    if (form.isParent) {
      setParentModalOpen(true);
    } else {
      doSignup();
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div>
        <Eyebrow>{t('auth.register.eyebrow')} {step}/{TOTAL}</Eyebrow>
        <ProgressDots step={step} total={TOTAL} />
      </div>

      {step === 1 && <RegStepProgram form={form} set={set} onNext={() => setStep(2)} />}
      {step === 2 && <RegStepCredentials form={form} set={set} onNext={() => setStep(3)} onBack={() => setStep(1)} />}
      {step === 3 && <RegStepClass form={form} set={set} onSubmit={handleSignup} onBack={() => setStep(2)} />}

      {parentModalOpen && (
        <ParentModeModal
          onConfirm={() => { setParentModalOpen(false); doSignup(); }}
          onCancel={() => setParentModalOpen(false)}
        />
      )}
    </div>
  );
}

// P12 — Modal expliquant au parent que le compte sera partagé avec l'enfant.
function ParentModeModal({ onConfirm, onCancel }) {
  return (
    <div role="dialog" aria-modal="true" onClick={onCancel} style={{
      position: 'fixed', inset: 0, background: 'rgba(26,24,20,0.55)',
      display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 300,
      padding: 20,
    }}>
      <div onClick={(e) => e.stopPropagation()} style={{
        background: 'var(--surface)', borderRadius: 'var(--r-lg)',
        padding: 28, width: 'min(480px, 100%)', boxShadow: 'var(--shadow-xl)',
        fontFamily: 'var(--font-ui)',
      }}>
        <h3 style={{
          margin: '0 0 12px', fontFamily: 'var(--font-display)',
          fontSize: 22, fontWeight: 500, color: 'var(--ink-900)',
        }}>
          👨‍👩‍👧 Compte parent
        </h3>
        <p style={{ margin: '0 0 12px', color: 'var(--ink-700)', lineHeight: 1.55, fontSize: 14 }}>
          Ce compte sera <strong>partagé avec ton enfant</strong>. Tu devras lui transmettre
          les identifiants pour qu'il puisse l'utiliser au quotidien.
        </p>
        <p style={{ margin: '0 0 12px', color: 'var(--ink-700)', lineHeight: 1.55, fontSize: 14 }}>
          Pense à renseigner ton email : tu recevras périodiquement un résumé des
          progrès de ton enfant (fonctionnalité bientôt active).
        </p>
        <p style={{ margin: '0 0 20px', color: 'var(--ink-500)', fontSize: 13 }}>
          Tu pourras suivre ce qu'il fait en te connectant avec les mêmes identifiants.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
          <button onClick={onCancel} style={{
            padding: '10px 18px', background: 'var(--surface-sunk)', color: 'var(--ink-900)',
            border: '1px solid var(--line-strong)', borderRadius: 'var(--r-md)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 500, fontSize: 14,
          }}>
            Modifier
          </button>
          <button onClick={onConfirm} style={{
            padding: '10px 18px', background: 'var(--primary-600)', color: 'white',
            border: 'none', borderRadius: 'var(--r-md)',
            cursor: 'pointer', fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 14,
          }}>
            J'ai compris, créer le compte
          </button>
        </div>
      </div>
    </div>
  );
}

function ProgressDots({ step, total }) {
  return (
    <div style={{ display: 'flex', gap: 4, marginTop: 10 }}>
      {Array.from({ length: total }).map((_, i) => (
        <span key={i} style={{
          flex: 1, height: 4, borderRadius: 999,
          background: i < step ? 'var(--primary-600)' : 'var(--ink-200)',
          transition: 'background 220ms var(--ease-out)',
        }} />
      ))}
    </div>
  );
}

// Classes acceptées par le backend Sara (cf. server/sara.config.json).
// Labels = ce qu'on affiche, value = ce qu'on POST.
const BACKEND_CLASSES = {
  france: [
    { value: 'cp',   label: 'CP' },
    { value: 'ce1',  label: 'CE1' },
    { value: 'ce2',  label: 'CE2' },
    { value: 'cm1',  label: 'CM1' },
    { value: 'cm2',  label: 'CM2' },
    { value: '6eme', label: '6ème' },
    { value: '5eme', label: '5ème' },
    { value: '4eme', label: '4ème' },
    { value: '3eme', label: '3ème' },
    { value: '2nde', label: '2nde' },
  ],
  usa: [
    { value: 'grade6',  label: 'Grade 6' },
    { value: 'grade7',  label: 'Grade 7' },
    { value: 'grade8',  label: 'Grade 8' },
    { value: 'grade9',  label: 'Grade 9' },
    { value: 'grade10', label: 'Grade 10' },
  ],
};

// Step 1 (NEW) : choix du PROGRAMME (FR / US).
function RegStepProgram({ form, set, onNext }) {
  const { t } = useTranslation();
  const PROGRAMS_NEW = [
    { id: 'france', flag: '🇫🇷', label: 'France', sub: 'Programme scolaire français' },
    // P13 — Programme US masqué temporairement (lot FR-only). Réactiver pour multi-programmes.
    // { id: 'usa',    flag: '🇺🇸', label: 'United States', sub: 'US K-12 curriculum' },
  ];
  const valid = !!form.program;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 style={authH1}>{t('auth.register.step2.title')}</h2>
        <p style={authSubtitle}>{t('auth.register.step2.subtitle')}</p>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
        {PROGRAMS_NEW.map((p) => (
          <ProgramCard key={p.id} program={p}
            selected={form.program === p.id}
            onClick={() => set({ program: p.id, klass: null })} />
        ))}
      </div>
      <button type="button" onClick={onNext} disabled={!valid}
        style={{ ...primaryBtn, opacity: valid ? 1 : 0.45, cursor: valid ? 'pointer' : 'not-allowed' }}>
        {t('common.continue')} <LIcon name="arrow-right" size={16} color="white" />
      </button>
    </div>
  );
}

// Step 2 (NEW) : IDENTIFIANT + MOT DE PASSE. Pas d'email obligatoire — le
// backend AnythingLLM accepte n'importe quel `username` string.
function RegStepCredentials({ form, set, onNext, onBack }) {
  const { t } = useTranslation();
  const [showPw, setShowPw] = React.useState(false);
  const valid = form.username.trim().length >= 3 && form.password.length >= 6;
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (valid) onNext(); }}
      style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div>
        <h2 style={authH1}>{t('auth.register.step1.title')}</h2>
        <p style={authSubtitle}>{t('auth.register.step1.subtitle')}</p>
      </div>

      <AuthField label={t('auth.login.id')}>
        <input
          type="text" required autoComplete="username"
          value={form.username}
          onChange={(e) => set({ username: e.target.value })}
          placeholder={t('auth.login.idPlaceholder')}
          style={authInput}
        />
      </AuthField>

      <AuthField label={t('auth.register.pw')} hint={t('auth.register.pwHint')}>
        <div style={{ position: 'relative' }}>
          <input type={showPw ? 'text' : 'password'} value={form.password}
            onChange={(e) => set({ password: e.target.value })}
            autoComplete="new-password"
            placeholder="••••••••"
            required minLength={6}
            style={{ ...authInput, paddingRight: 44 }} />
          <button type="button" onClick={() => setShowPw(!showPw)} style={pwToggle} aria-label={t('auth.login.pwAria')}>
            <EyeIcon open={showPw} />
          </button>
        </div>
      </AuthField>

      {/* P12 — rôle parent */}
      <label style={{
        display: 'flex', alignItems: 'flex-start', gap: 10, cursor: 'pointer',
        padding: '10px 12px', borderRadius: 'var(--r-md)',
        background: form.isParent ? 'var(--primary-50, #F2EDFE)' : 'var(--surface-sunk)',
        border: `1px solid ${form.isParent ? 'var(--primary-600)' : 'var(--line)'}`,
        transition: 'all 160ms var(--ease-out)',
      }}>
        <input
          type="checkbox"
          checked={form.isParent}
          onChange={(e) => set({ isParent: e.target.checked })}
          style={{ marginTop: 3, accentColor: 'var(--primary-600)', cursor: 'pointer' }}
        />
        <div style={{ flex: 1 }}>
          <div style={{ fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 14, color: 'var(--ink-900)' }}>
            👨‍👩‍👧 Je suis parent
          </div>
          <div style={{ fontSize: 12, color: 'var(--ink-500)', marginTop: 2, lineHeight: 1.4 }}>
            Coche si c'est toi (le parent) qui inscris ton enfant. Tu partageras le compte avec lui.
          </div>
        </div>
      </label>

      {form.isParent && (
        <AuthField label="Ton email (recommandé)" hint="Pour recevoir les progrès de ton enfant">
          <input
            type="email"
            value={form.parentEmail}
            onChange={(e) => set({ parentEmail: e.target.value })}
            placeholder="parent@exemple.fr"
            autoComplete="email"
            style={authInput}
          />
        </AuthField>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button type="button" onClick={onBack} style={secondaryBtn}>
          <LIcon name="arrow-left" size={16} /> {t('common.back')}
        </button>
        <button type="submit" disabled={!valid}
          style={{ ...primaryBtn, flex: 1, opacity: valid ? 1 : 0.45, cursor: valid ? 'pointer' : 'not-allowed' }}>
          {t('common.continue')} <LIcon name="arrow-right" size={16} color="white" />
        </button>
      </div>

      <p style={{ fontSize: 12, color: 'var(--ink-500)', lineHeight: 1.5, margin: 0 }}>
        {t('auth.register.terms')} <a href="/legal/cgu.html" target="_blank" rel="noopener" style={authLink}>{t('auth.register.termsLink')}</a> · <a href="/legal/privacy.html" target="_blank" rel="noopener" style={authLink}>{t('auth.register.privacyLink')}</a>.
      </p>
    </form>
  );
}

// Step 3 (NEW) : choix de la CLASSE filtrée selon le programme + submit final.
function RegStepClass({ form, set, onSubmit, onBack }) {
  const { t } = useTranslation();
  const [err, setErr] = React.useState(null);
  const [pending, setPending] = React.useState(false);
  const classes = BACKEND_CLASSES[form.program] || [];
  const valid = !!form.klass;

  async function handleSubmit() {
    setErr(null);
    setPending(true);
    try {
      await onSubmit();
    } catch (e) {
      setErr(e?.message || t('common.error'));
      setPending(false);
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div>
        <Eyebrow color="var(--ink-500)">{t('auth.register.step2.eyebrow')}</Eyebrow>
        <h2 style={authH1}>{t('auth.register.step2.eyebrow')}</h2>
      </div>

      <div style={{
        display: 'grid',
        gridTemplateColumns: `repeat(${Math.min(classes.length, 4)}, 1fr)`,
        gap: 8,
      }}>
        {classes.map((c) => {
          const selected = form.klass === c.value;
          return (
            <button
              type="button"
              key={c.value}
              onClick={() => set({ klass: c.value })}
              style={{
                padding: '14px 8px',
                background: selected ? 'var(--primary-50)' : 'var(--surface)',
                color: selected ? 'var(--primary-700)' : 'var(--ink-900)',
                border: `1.5px solid ${selected ? 'var(--primary-600)' : 'var(--line-strong)'}`,
                borderRadius: 'var(--r-md)',
                fontSize: 14, fontWeight: 600,
                cursor: 'pointer',
                fontFamily: 'var(--font-ui)',
                transition: 'all 140ms var(--ease-out)',
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>

      {err && (
        <div style={{
          background: '#FEF2F2', color: '#991B1B',
          padding: '10px 12px', borderRadius: 8,
          fontSize: 13, border: '1px solid #FECACA',
        }}>{err}</div>
      )}

      <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
        <button type="button" onClick={onBack} style={secondaryBtn} disabled={pending}>
          <LIcon name="arrow-left" size={16} /> {t('common.back')}
        </button>
        <button type="button" onClick={handleSubmit} disabled={!valid || pending}
          style={{ ...primaryBtn, flex: 1, opacity: (valid && !pending) ? 1 : 0.45, cursor: (valid && !pending) ? 'pointer' : 'not-allowed' }}>
          {pending ? t('auth.login.submitting') : t('auth.register.submit')}
          {!pending && <LIcon name="arrow-right" size={16} color="white" />}
        </button>
      </div>
    </div>
  );
}

function ProgramCard({ program, selected, onClick }) {
  const [hover, setHover] = React.useState(false);
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        position: 'relative',
        textAlign: 'left',
        padding: '16px 16px 14px',
        background: selected ? 'var(--primary-50)' : (hover ? 'var(--surface-sunk)' : 'var(--surface)'),
        border: `1.5px solid ${selected ? 'var(--primary-600)' : 'var(--line-strong)'}`,
        borderRadius: 'var(--r-lg)',
        cursor: 'pointer',
        transition: 'all 140ms var(--ease-out)',
        fontFamily: 'var(--font-ui)',
      }}
    >
      <div style={{ fontSize: 28, lineHeight: 1, marginBottom: 8 }}>{program.flag}</div>
      <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, fontWeight: 500, color: 'var(--ink-900)', letterSpacing: '-0.01em' }}>
        {program.label}
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--ink-500)', marginTop: 2 }}>
        {program.sub}
      </div>
      {selected && (
        <div style={{
          position: 'absolute', top: 12, right: 12,
          width: 22, height: 22, borderRadius: 999,
          background: 'var(--primary-600)', color: 'white',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <LIcon name="check" size={12} color="white" strokeWidth={3} />
        </div>
      )}
    </button>
  );
}

// (Ancien RegStep3 "choix de langue" supprimé 2026-05-18 : la langue est
// désormais déduite du programme + modifiable via LangSwitch TopNav.)

// ============================================================
// FORGOT PASSWORD
// ============================================================
function ForgotView({ onBack }) {
  const { t } = useTranslation();
  const [email, setEmail] = React.useState('');
  const [sent, setSent] = React.useState(false);

  if (sent) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        <div style={{
          width: 64, height: 64, borderRadius: 999,
          background: 'var(--success-50)', color: 'var(--success-700)',
          display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>
          <LIcon name="check" size={32} color="var(--success-700)" strokeWidth={2.5} />
        </div>
        <div>
          <h2 style={authH1}>{t('auth.forgot.sent.title')}</h2>
          <p style={authSubtitle}>
            {t('auth.forgot.sent.body', { email })}
          </p>
        </div>
        <button type="button" onClick={onBack} style={primaryBtn}>
          <LIcon name="arrow-left" size={16} color="white" /> {t('auth.forgot.sent.back')}
        </button>
        <button type="button" onClick={() => setSent(false)} style={ghostBtn}>
          {t('auth.forgot.sent.resend')}
        </button>
      </div>
    );
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); setSent(true); }}
      style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <button type="button" onClick={onBack} style={{
        alignSelf: 'flex-start', background: 'none', border: 'none', padding: 0,
        display: 'inline-flex', alignItems: 'center', gap: 4,
        color: 'var(--ink-500)', fontSize: 13, fontWeight: 500,
        cursor: 'pointer', fontFamily: 'var(--font-ui)',
      }}>
        <LIcon name="arrow-left" size={14} /> {t('common.back')}
      </button>
      <div>
        <Eyebrow>{t('auth.forgot.eyebrow')}</Eyebrow>
        <h2 style={authH1}>{t('auth.forgot.titleQ')}</h2>
        <p style={authSubtitle}>
          {t('auth.forgot.subtitleAlt')}
        </p>
      </div>
      <AuthField label={t('auth.register.email')}>
        <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)}
          placeholder={t('auth.register.emailPlaceholder')} style={authInput} />
      </AuthField>
      <button type="submit" style={primaryBtn}>
        {t('auth.forgot.submit')} <LIcon name="arrow-right" size={16} color="white" />
      </button>
    </form>
  );
}

// ============================================================
// SHARED PRIMITIVES
// ============================================================
const authH1 = {
  fontFamily: 'var(--font-display)',
  fontSize: 32, fontWeight: 500, letterSpacing: '-0.02em',
  lineHeight: 1.15, color: 'var(--ink-900)',
  margin: '8px 0 6px',
};
const authSubtitle = {
  margin: 0, fontSize: 15, color: 'var(--ink-500)', lineHeight: 1.5,
};
const authInput = {
  width: '100%', boxSizing: 'border-box',
  padding: '12px 14px',
  background: 'var(--surface)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-ui)', fontSize: 15,
  color: 'var(--ink-900)',
  outline: 'none',
  transition: 'border-color 140ms var(--ease-out), box-shadow 140ms var(--ease-out)',
};
const primaryBtn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  padding: '14px 20px',
  background: 'var(--primary-600)', color: 'white',
  border: 'none', borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 15,
  cursor: 'pointer',
  transition: 'background 140ms var(--ease-out)',
};
const secondaryBtn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  padding: '14px 18px',
  background: 'var(--surface)', color: 'var(--ink-900)',
  border: '1px solid var(--line-strong)',
  borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 14,
  cursor: 'pointer',
};
const ghostBtn = {
  display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 6,
  padding: '10px 16px',
  background: 'transparent', color: 'var(--primary-600)',
  border: 'none', borderRadius: 'var(--r-md)',
  fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 14,
  cursor: 'pointer',
};
const pwToggle = {
  position: 'absolute', right: 8, top: '50%', transform: 'translateY(-50%)',
  width: 32, height: 32, borderRadius: 'var(--r-sm)',
  background: 'transparent', border: 'none',
  display: 'flex', alignItems: 'center', justifyContent: 'center',
  cursor: 'pointer', color: 'var(--ink-500)',
};
const authLinkSmall = {
  background: 'none', border: 'none', padding: 0,
  color: 'var(--primary-600)', fontSize: 12.5, fontWeight: 600,
  cursor: 'pointer', fontFamily: 'var(--font-ui)',
};

function AuthField({ label, hint, trailing, children }) {
  return (
    <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
        <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--ink-700)' }}>{label}</span>
        {trailing}
      </div>
      {children}
      {hint && <span style={{ fontSize: 12, color: 'var(--ink-400)' }}>{hint}</span>}
    </label>
  );
}

function Divider({ children }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, color: 'var(--ink-400)' }}>
      <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
      <span style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.06em', textTransform: 'uppercase' }}>{children}</span>
      <span style={{ flex: 1, height: 1, background: 'var(--line)' }} />
    </div>
  );
}

function SocialButton({ provider }) {
  const { t } = useTranslation();
  const labels = { google: t('auth.login.googleBtn'), apple: t('auth.login.appleBtn') };
  const ICONS_SOCIAL = {
    google: (
      <svg width="18" height="18" viewBox="0 0 18 18">
        <path d="M17.64 9.205c0-.639-.057-1.252-.164-1.841H9v3.481h4.844a4.14 4.14 0 0 1-1.796 2.716v2.259h2.908c1.702-1.567 2.684-3.875 2.684-6.615z" fill="#4285F4"/>
        <path d="M9 18c2.43 0 4.467-.806 5.956-2.18l-2.908-2.259c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.71H.957v2.332A8.997 8.997 0 0 0 9 18z" fill="#34A853"/>
        <path d="M3.964 10.71A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.71V4.958H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.042l3.007-2.332z" fill="#FBBC05"/>
        <path d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0A8.997 8.997 0 0 0 .957 4.958L3.964 7.29C4.672 5.163 6.656 3.58 9 3.58z" fill="#EA4335"/>
      </svg>
    ),
    apple: (
      <svg width="16" height="18" viewBox="0 0 16 18" fill="#1A1814">
        <path d="M13.06 9.55c-.02-2.13 1.75-3.16 1.83-3.21-1-1.46-2.55-1.66-3.1-1.68-1.32-.13-2.58.78-3.25.78-.68 0-1.7-.76-2.8-.74-1.44.02-2.77.84-3.51 2.12-1.5 2.59-.38 6.42 1.08 8.53.72 1.03 1.58 2.19 2.7 2.15 1.09-.04 1.5-.7 2.81-.7 1.31 0 1.68.7 2.82.68 1.17-.02 1.9-1.05 2.62-2.09.83-1.2 1.17-2.37 1.19-2.43-.03-.01-2.27-.87-2.3-3.45zM10.97 3.39c.6-.73 1-1.74.89-2.74-.86.03-1.9.57-2.52 1.3-.56.64-1.05 1.67-.92 2.65.96.07 1.94-.49 2.55-1.21z"/>
      </svg>
    ),
  };
  const enabled = provider === 'google';
  const onClick = enabled
    ? () => { window.location.href = '/api/auth/google'; }
    : undefined;
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!enabled}
      title={enabled ? '' : t('auth.social.comingSoon')}
      style={{
        flex: 1, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
        padding: '12px 14px',
        background: 'var(--surface)', color: 'var(--ink-900)',
        border: '1px solid var(--line-strong)',
        borderRadius: 'var(--r-md)',
        fontFamily: 'var(--font-ui)', fontWeight: 600, fontSize: 13.5,
        cursor: enabled ? 'pointer' : 'not-allowed',
        opacity: enabled ? 1 : 0.55,
      }}>
      {ICONS_SOCIAL[provider]}
      {labels[provider]}
    </button>
  );
}

function EyeIcon({ open }) {
  return open ? (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/>
      <path d="M10.73 5.08A11 11 0 0 1 12 5c7 0 10 7 10 7a13.4 13.4 0 0 1-1.67 2.68"/>
      <path d="M6.61 6.61A13.5 13.5 0 0 0 2 12s3 7 10 7a9.7 9.7 0 0 0 5.39-1.61"/>
      <path d="m2 2 20 20"/>
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7"/>
      <circle cx="12" cy="12" r="3"/>
    </svg>
  );
}

window.AuthShell = AuthShell;

export default AuthShell;
