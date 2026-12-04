import type { FormEvent } from 'react';
import { BuddyBaseLogo } from './branding/BuddyBaseLogo';

interface AuthScreenProps {
  authMode: 'login' | 'register';
  setAuthMode: (mode: 'login' | 'register') => void;
  email: string;
  setEmail: (value: string) => void;
  password: string;
  setPassword: (value: string) => void;
  familyName: string;
  setFamilyName: (value: string) => void;
  displayName: string;
  setDisplayName: (value: string) => void;
  error: string;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
}

const FEATURES = [
  {
    icon: 'shield_person',
    title: 'Kindersicher',
    text: 'Freundschaften brauchen die Bestätigung des Kindes und die Freigabe der Eltern.',
  },
  {
    icon: 'timer',
    title: 'Zeitlimits',
    text: 'Tagesbudget, Zeitfenster und Ruhepausen – serverseitig durchgesetzt.',
  },
  {
    icon: 'headset_mic',
    title: 'Voice & Chat',
    text: 'Sprachräume mit Warteraum, Push-to-Talk und 1:1-Anrufen für echte Freunde.',
  },
  {
    icon: 'visibility',
    title: 'Volle Transparenz',
    text: 'Audit-Log, Geräteverwaltung und DSGVO-konforme Kontolöschung.',
  },
];

const BADGES = ['Keine Werbung', 'Keine Fremden', 'E2E-verschlüsselt', 'Open Source'];

export function AuthScreen({
  authMode, setAuthMode, email, setEmail, password, setPassword,
  familyName, setFamilyName, displayName, setDisplayName, error, busy, onSubmit,
}: AuthScreenProps) {
  return (
    <div className="min-h-screen bg-surface text-on-surface flex flex-col">
      <header className="border-b border-surface-container-high/70 bg-surface-container-lowest/80 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
          <BuddyBaseLogo variant="badge" theme="light" size={34} showDomain={false} />
          <nav className="flex items-center gap-2">
            <a
              className="hidden sm:inline-flex px-3 py-2 rounded-lg font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low transition-colors"
              href="https://buddy-base.de"
            >
              Zur Website
            </a>
            <a
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-primary-container/10 text-primary font-label-md text-label-md hover:bg-primary-container/15 transition-colors whitespace-nowrap"
              href="https://buddy-base.de/download"
            >
              <span className="material-symbols-outlined text-[18px]">download</span>
              <span className="hidden sm:inline">Kinder-Client</span>
              <span className="sm:hidden">Client</span>
            </a>
          </nav>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-10 lg:py-16 grid lg:grid-cols-2 gap-10 lg:gap-16 items-center">
        <section className="space-y-6 order-2 lg:order-1">
          <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary-container/10 text-primary font-label-sm text-label-sm">
            <span className="material-symbols-outlined text-[16px]">verified_user</span>
            Eltern-Portal · DSGVO · Server in Deutschland
          </span>
          <h1 className="font-headline-lg text-headline-lg-mobile sm:text-display-lg sm:font-display-lg text-on-surface">
            Sicherer Chat.<br />
            <span className="text-primary-container">Echte Freunde.</span><br />
            Volle Kontrolle.
          </h1>
          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">
            BuddyBase ist der private Voice- &amp; Text-Raum für Kinder im Freundeskreis.
            Keine Fremden, kein Werbetracking – und Eltern entscheiden, wer dabei sein darf.
          </p>

          <div className="grid sm:grid-cols-2 gap-3">
            {FEATURES.map((feature) => (
              <div key={feature.title} className="rounded-2xl bg-surface-container-lowest border border-surface-container-high/70 p-4 shadow-bb-card">
                <div className="flex items-center gap-2 mb-1.5">
                  <span className="w-8 h-8 rounded-lg bg-primary-container/12 text-primary grid place-items-center">
                    <span className="material-symbols-outlined text-[18px]">{feature.icon}</span>
                  </span>
                  <span className="font-label-md text-label-md text-on-surface">{feature.title}</span>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">{feature.text}</p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap gap-2 pt-1">
            {BADGES.map((badge) => (
              <span key={badge} className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-surface-container text-on-surface-variant font-mono-sm text-mono-sm">
                <span className="material-symbols-outlined text-[14px] text-primary">check_circle</span>
                {badge}
              </span>
            ))}
          </div>
        </section>

        <form
          className="w-full bg-surface-container-lowest rounded-3xl border border-surface-container-high/70 shadow-bb-banner p-6 sm:p-8 space-y-4 order-1 lg:order-2"
          onSubmit={onSubmit}
        >
          <div className="space-y-1">
            <h2 className="font-headline-md text-headline-md text-on-surface">
              {authMode === 'register' ? 'Familie erstellen' : 'Eltern-Login'}
            </h2>
            <p className="font-body-sm text-body-sm text-on-surface-variant">
              {authMode === 'register'
                ? 'Lege euer Familienkonto an – kostenlos, werbefrei und ohne Abo.'
                : 'Melde dich an, um Zeitlimits, Freigaben und Geräte zu verwalten.'}
            </p>
          </div>

          <div className="flex bg-surface-container-low rounded-xl p-1 gap-1">
            <button
              type="button"
              className={`flex-1 py-2 rounded-lg font-label-sm text-label-sm transition-all ${authMode === 'login' ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'}`}
              onClick={() => setAuthMode('login')}
            >
              Anmelden
            </button>
            <button
              type="button"
              className={`flex-1 py-2 rounded-lg font-label-sm text-label-sm transition-all ${authMode === 'register' ? 'bg-surface-container-lowest text-on-surface shadow-sm' : 'text-on-surface-variant'}`}
              onClick={() => setAuthMode('register')}
            >
              Eltern registrieren
            </button>
          </div>

          {error && <div className="p-3 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{error}</div>}

          {authMode === 'register' && (
            <>
              <label className="bb-label">Name der Familie<input className="bb-input" value={familyName} onChange={(e) => setFamilyName(e.target.value)} required minLength={2} placeholder="Familie Weber" /></label>
              <p className="font-body-sm text-body-sm text-outline -mt-1">Einmalig festgelegt – später nur über den Support änderbar.</p>
              <label className="bb-label">Dein Name<input className="bb-input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} placeholder="Markus" /></label>
            </>
          )}
          <label className="bb-label">E-Mail<input className="bb-input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" placeholder="eltern@beispiel.de" /></label>
          <label className="bb-label">Passwort<input className="bb-input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={authMode === 'register' ? 'new-password' : 'current-password'} placeholder="Mindestens 8 Zeichen" /></label>

          <button
            type="submit"
            disabled={busy}
            className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#005048] disabled:opacity-50"
          >
            {busy ? 'Einen Moment …' : authMode === 'register' ? 'Familie erstellen' : 'Anmelden'}
          </button>

          <p className="text-center font-body-sm text-body-sm text-on-surface-variant">
            Passwort vergessen? <a className="text-primary font-label-md hover:underline" href="mailto:info@buddy-base.de">info@buddy-base.de</a>
          </p>

          <div className="pt-3 border-t border-surface-container-high/70 text-center font-body-sm text-body-sm text-on-surface-variant">
            {authMode === 'login' ? (
              <>Noch kein Konto? <button type="button" className="text-primary font-label-md hover:underline" onClick={() => setAuthMode('register')}>Familie registrieren</button></>
            ) : (
              <>Schon registriert? <button type="button" className="text-primary font-label-md hover:underline" onClick={() => setAuthMode('login')}>Anmelden</button></>
            )}
          </div>
        </form>
      </main>

      <footer className="border-t border-surface-container-high/70 bg-surface-container-lowest/60">
        <div className="max-w-6xl mx-auto px-5 sm:px-8 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 font-body-sm text-body-sm text-on-surface-variant">
          <span>© 2026 BuddyBase · Made in Germany</span>
          <div className="flex items-center gap-4">
            <a className="hover:text-primary transition-colors" href="https://buddy-base.de/impressum.html">Impressum</a>
            <a className="hover:text-primary transition-colors" href="mailto:info@buddy-base.de">Kontakt</a>
            <a className="hover:text-primary transition-colors" href="https://github.com/Flyhton/buddybase">Open Source</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
