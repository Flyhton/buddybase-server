import type { ReactNode } from 'react';

export type OnboardingStep = 2 | 3 | 4;

const STEPS: Array<{ n: number; label: string; breadcrumb: string }> = [
  { n: 1, label: 'Registrierung', breadcrumb: 'Konto' },
  { n: 2, label: 'E-Mail & Verifikation', breadcrumb: 'E-Mail & Verifikation' },
  { n: 3, label: 'Kinderprofil', breadcrumb: 'Kinderprofil' },
  { n: 4, label: 'Regeln & Kopplung', breadcrumb: 'Sicherheitsregeln' },
];

export function OnboardingShell({ step, children }: { step: OnboardingStep; children: ReactNode }) {
  const pct = Math.round((step / 4) * 100);
  return (
    <div className="min-h-screen bg-surface flex flex-col">
      {/* Top Bar */}
      <header className="h-16 bg-surface-container-lowest border-b border-surface-container-highest flex items-center justify-between px-space-lg">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl overflow-hidden bg-white border border-surface-container-highest flex items-center justify-center shrink-0 shadow-sm">
            <img src="/assets/branding/buddybase-app-icon.svg" alt="BuddyBase Logo" className="w-full h-full object-cover" />
          </div>
          <span className="font-headline-md text-headline-md text-on-surface">Buddy<span className="text-primary">Base</span></span>
          <span className="hidden sm:block w-px h-4 bg-surface-container-highest" />
          <span className="hidden sm:block font-label-md text-label-md text-on-surface-variant">Geschützter Elternbereich</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-primary font-mono-sm text-mono-sm">
            <span className="bb-dot bg-primary" /> DSGVO-Verifiziert
          </span>
          <a href="mailto:info@buddy-base.de" className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-surface-container-low text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container transition-all">
            <span className="material-symbols-outlined text-[18px]">help</span> Hilfe &amp; Support
          </a>
        </div>
      </header>

      {/* Progress Stepper */}
      <div className="bg-surface-container-lowest border-b border-surface-container-highest px-space-lg py-2.5">
        <div className="max-w-5xl mx-auto">
          <div className="flex items-center justify-between mb-1.5">
            <span className="font-mono-sm text-mono-sm text-primary font-bold uppercase tracking-widest">Schritt {step} von 4</span>
            <span className="font-mono-sm text-mono-sm text-outline">{STEPS[step - 1].label}</span>
          </div>
          <div className="h-1.5 rounded-full bg-surface-container overflow-hidden">
            <div className="h-full rounded-full bg-primary-container transition-all duration-500" style={{ width: `${pct}%` }} />
          </div>
          <div className="mt-2 hidden md:flex items-center justify-center gap-2 font-label-sm text-label-sm">
            {STEPS.map((entry, index) => {
              const state = entry.n < step ? 'done' : entry.n === step ? 'active' : 'todo';
              return (
                <span key={entry.n} className="flex items-center gap-2">
                  {index > 0 && <span className="text-outline">→</span>}
                  <span className={state === 'done' ? 'text-primary' : state === 'active' ? 'text-on-surface font-bold' : 'text-outline'}>
                    {state === 'done' ? '✓' : state === 'active' ? '●' : '○'} {entry.breadcrumb}
                  </span>
                </span>
              );
            })}
          </div>
        </div>
      </div>

      <main className="flex-1 w-full">{children}</main>

      <footer className="py-4 px-space-lg text-center font-body-sm text-body-sm text-outline">
        BuddyBase • Kindersichere Kommunikationsplattform nach deutschem Datenschutzstandard | © 2026 BuddyBase Technologies GmbH
      </footer>
    </div>
  );
}
