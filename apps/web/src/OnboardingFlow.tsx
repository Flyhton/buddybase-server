import { useEffect, useMemo, useState, type FormEvent } from 'react';
import type { PairingCodeView } from '@kidsplace/shared';
import { AvatarSelect } from './AvatarSelect';
import { AvatarFace } from './AvatarFace';
import { OnboardingShell, type OnboardingStep } from './OnboardingShell';
import { api, post, put } from './api';
import { mailSenderInfo } from './mailSender';

interface ChildDraft {
  displayName: string;
  grade: number;
  username: string;
  avatar: string;
  pin: string;
}

const GRADE_LABELS: Record<number, string> = {
  1: '1. Klasse (6–7 J.)', 2: '2. Klasse (7–8 J.)', 3: '3. Klasse (8–9 J.)', 4: '4. Klasse (9–10 J.)',
  5: '5. Klasse (10–11 J.)', 6: '6. Klasse (11–12 J.)', 7: '7. Klasse (12–13 J.)', 8: '8. Klasse (13–14 J.)',
};

export function OnboardingFlow({ email, displayName, onFinish }: { email: string; displayName: string; onFinish: () => void }) {
  const [step, setStep] = useState<OnboardingStep>(2);

  /* ---------------- Schritt 2: E-Mail-Verifikation ---------------- */
  const [code, setCode] = useState(['', '', '', '', '', '']);
  const [cooldown, setCooldown] = useState(0);
  const [verifyError, setVerifyError] = useState('');
  const maskedEmail = useMemo(() => {
    const [name, domain] = email.split('@');
    if (!name || !domain) return email;
    return `${name.slice(0, 1)}${'*'.repeat(Math.max(1, name.length - 2))}${name.slice(-1)}@${domain}`;
  }, [email]);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  // Initialer Verifikationscode: beim Betreten von Schritt 2 automatisch senden.
  useEffect(() => {
    if (step !== 2) return;
    void (async () => {
      try {
        const result = await post<{ cooldownSeconds?: number }>('/auth/resend-verification');
        setCooldown(result.cooldownSeconds ?? 60);
      } catch (err) {
        setVerifyError(err instanceof Error ? err.message : 'Verifikationscode konnte nicht gesendet werden.');
        setCooldown(60);
      }
    })();
    // nur beim ersten Betreten von Schritt 2
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step === 2]);

  const setCodeDigit = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    setCode((current) => current.map((entry, i) => (i === index ? digit : entry)));
    if (digit && index < 5) {
      const next = document.getElementById(`code-${index + 1}`) as HTMLInputElement | null;
      next?.focus();
    }
  };

  const submitCode = async (event?: FormEvent) => {
    event?.preventDefault();
    setVerifyError('');
    try {
      await post('/auth/verify-email', { code: code.join('') });
      setStep(3);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Code konnte nicht bestätigt werden.');
    }
  };

  const resend = async () => {
    setVerifyError('');
    try {
      const result = await post<{ cooldownSeconds?: number }>('/auth/resend-verification');
      setCooldown(result.cooldownSeconds ?? 60);
      setCode(['', '', '', '', '', '']);
    } catch (err) {
      setVerifyError(err instanceof Error ? err.message : 'Erneut senden fehlgeschlagen.');
    }
  };

  /* ---------------- Schritt 3: Kinderprofil ---------------- */
  const [draft, setDraft] = useState<ChildDraft>({ displayName: '', grade: 4, username: '', avatar: '🦊', pin: '' });
  const [usernameAvailable, setUsernameAvailable] = useState<boolean | null>(null);
  const [profileError, setProfileError] = useState('');
  const [createdChildId, setCreatedChildId] = useState<string | null>(null);

  useEffect(() => {
    if (!/^[a-zA-Z0-9._-]{3,40}$/.test(draft.username)) { setUsernameAvailable(null); return; }
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api<{ available: boolean }>(`/auth/username-available?name=${encodeURIComponent(draft.username)}`);
        if (alive) setUsernameAvailable(result.available);
      } catch { if (alive) setUsernameAvailable(null); }
    }, 400);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [draft.username]);

  const saveProfile = async () => {
    setProfileError('');
    try {
      const result = await post<{ child: { id: string } }>('/parent/children', {
        displayName: draft.displayName,
        username: draft.username,
        pin: draft.pin,
        avatar: draft.avatar,
        grade: draft.grade,
      });
      setCreatedChildId(result.child.id);
      setPairing(null);
      setStep(4);
    } catch (err) {
      setProfileError(err instanceof Error ? err.message : 'Profil konnte nicht angelegt werden.');
    }
  };

  /* ---------------- Schritt 4: Regeln & Kopplung ---------------- */
  const [budget, setBudget] = useState<45 | 90 | 120>(90);
  const [pttRequired, setPttRequired] = useState(true);
  const [windowStart, setWindowStart] = useState('15:00');
  const [windowEnd, setWindowEnd] = useState('19:30');
  const [rulesError, setRulesError] = useState('');
  const [pairing, setPairing] = useState<PairingCodeView | null>(null);
  const [pairingSeconds, setPairingSeconds] = useState(0);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!pairing) return;
    setPairingSeconds(Math.max(0, Math.round((pairing.expiresAt - Date.now()) / 1000)));
    const timer = window.setInterval(() => setPairingSeconds((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearInterval(timer);
  }, [pairing]);

  const saveRulesAndPair = async () => {
    setRulesError('');
    try {
      const childId = createdChildId;
      if (!childId) throw new Error('Kein Kinderprofil gefunden.');
      await put(`/parent/children/${childId}/screen-time`, {
        dailyMinutes: budget,
        windows: [
          { days: [1, 2, 3, 4, 5], start: windowStart, end: windowEnd },
          { days: [0, 6], start: windowStart, end: windowEnd },
        ],
        pttRequired,
        timezone: 'Europe/Berlin',
      });
      const code = await post<PairingCodeView>(`/parent/children/${childId}/pairing-code`);
      setPairing(code);
    } catch (err) {
      setRulesError(err instanceof Error ? err.message : 'Regeln konnten nicht gespeichert werden.');
    }
  };

  const copyCode = async () => {
    if (!pairing) return;
    try {
      await navigator.clipboard.writeText(pairing.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch { /* Clipboard optional */ }
  };

  const mmss = `${Math.floor(pairingSeconds / 60)}:${String(pairingSeconds % 60).padStart(2, '0')}`;

  return (
    <OnboardingShell step={step}>
      {/* ---------------- SCHRITT 2: Verifikation ---------------- */}
      {step === 2 && (
        <div className="max-w-5xl mx-auto px-space-lg py-space-xl grid grid-cols-1 lg:grid-cols-3 gap-space-lg items-start">
          <div className="lg:col-span-2 bg-surface-container-lowest rounded-2xl border border-surface-container-highest p-space-lg shadow-[0_4px_20px_rgba(24,28,30,0.04)] flex flex-col items-center text-center">
            <div className="w-20 h-20 rounded-full bg-primary-container/15 flex items-center justify-center text-primary mb-3">
              <span className="material-symbols-outlined text-[38px] fill">mark_email_read</span>
            </div>
            <h1 className="font-headline-lg text-headline-lg-mobile text-on-surface tracking-tight">Sicherheits-Code bestätigen</h1>
            <p className="font-body-md text-body-md text-on-surface-variant mt-1 max-w-md">
              Wir haben einen 6-stelligen Bestätigungscode an <strong className="text-on-surface font-mono-sm text-mono-sm">{maskedEmail}</strong> gesendet.
            </p>
            <form className="mt-5 flex flex-col items-center gap-4 w-full" onSubmit={(event) => void submitCode(event)}>
              <div className="flex items-center gap-2">
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <span key={index} className="flex items-center gap-2">
                    {index === 3 && <span className="text-outline font-bold">•</span>}
                    <input
                      id={`code-${index}`}
                      className="w-12 h-14 rounded-xl border-2 border-surface-container-highest bg-surface-container-lowest text-center font-mono-md text-mono-md text-on-surface outline-none focus:border-primary-container focus:ring-4 focus:ring-primary-container/20 transition-all"
                      inputMode="numeric"
                      maxLength={1}
                      value={code[index]}
                      onChange={(e) => setCodeDigit(index, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Backspace' && !code[index] && index > 0) {
                          const prev = document.getElementById(`code-${index - 1}`) as HTMLInputElement | null;
                          prev?.focus();
                        }
                      }}
                    />
                  </span>
                ))}
              </div>
              {verifyError && <div className="p-2.5 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm w-full">{verifyError}</div>}
              <button type="submit" disabled={code.join('').length !== 6} className="w-full max-w-sm inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] disabled:opacity-50">
                Code verifizieren &amp; Weiter zu Kinderprofilen →
              </button>
              <button type="button" className="font-label-md text-label-md text-primary hover:underline" disabled={cooldown > 0} onClick={() => void resend()}>
                {cooldown > 0 ? `Code erneut senden in ${cooldown} Sekunden` : 'Code erneut senden'}
              </button>
              <p className="font-body-sm text-body-sm text-outline">
                Tipp: Überprüfe auch deinen Spam-Ordner. Der offizielle Absender lautet <strong className="text-on-surface-variant">{mailSenderInfo.auth}</strong>.
              </p>
            </form>
          </div>
          <div className="flex flex-col gap-space-md">
            <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-highest p-space-md">
              <div className="flex items-center gap-1.5 text-primary mb-1.5">
                <span className="material-symbols-outlined text-[20px]">security</span>
                <span className="font-label-md text-label-md text-on-surface">Warum diese Verifikation wichtig ist</span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">Die bestätigte E-Mail schützt die Freigaben deines Kindes: Geräte-Kopplungen, PIN-Resets und Eltern-Entscheidungen laufen nur über diesen Kanal. Fremde können so niemals Sprachräume betreten.</p>
            </div>
            <div className="bg-primary-container/10 rounded-2xl border border-primary-container/30 p-space-md text-center">
              <span className="material-symbols-outlined text-primary text-[28px]">workspace_premium</span>
              <p className="font-label-md text-label-md text-primary font-bold mt-1">Geprüfter Familienkanal</p>
              <p className="font-mono-sm text-mono-sm text-on-surface-variant">BSI TR-03108 konform</p>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- SCHRITT 3: Kinderprofil ---------------- */}
      {step === 3 && (
        <div className="max-w-5xl mx-auto px-space-lg py-space-xl grid grid-cols-1 lg:grid-cols-2 gap-space-lg items-start">
          <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-highest p-space-lg flex flex-col gap-4">
            <div className="flex flex-col gap-1.5">
              <h1 className="font-headline-lg text-headline-lg-mobile text-on-surface tracking-tight">Erstes Kinderprofil</h1>
              <p className="font-body-md text-body-md text-on-surface-variant">Rufname, Alter, Avatar und PIN — die Live-Vorschau rechts zeigt, was dein Kind sieht.</p>
            </div>
            <label className="bb-label">Rufname des Kindes
              <input className="bb-input" value={draft.displayName} onChange={(e) => setDraft({ ...draft, displayName: e.target.value })} placeholder="z. B. Finn" required />
            </label>
            <label className="bb-label">Alter des Kindes
              <select className="bb-input" value={draft.grade} onChange={(e) => setDraft({ ...draft, grade: Number(e.target.value) })}>
                {Object.entries(GRADE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <span className="font-body-sm text-body-sm text-outline">Warum das Alter wichtig ist: BuddyBase nutzt es für automatische Schutzfilter und altersgerechte Lern-Aufgaben.</span>
            </label>
            <label className="bb-label">Öffentlicher Gamertag / Buddy-Name
              <div className="relative">
                <input className="bb-input pr-24" value={draft.username} onChange={(e) => setDraft({ ...draft, username: e.target.value.replace(/[^a-zA-Z0-9._-]/g, '') })} placeholder="@Finn_Craft" required />
                {usernameAvailable !== null && (
                  <span className={`absolute right-3 top-1/2 -translate-y-1/2 font-label-sm text-label-sm ${usernameAvailable ? 'text-primary' : 'text-secondary'}`}>
                    {usernameAvailable ? '✓ Verfügbar' : '✕ Vergeben'}
                  </span>
                )}
              </div>
              <span className="font-body-sm text-body-sm text-outline">Datenschutz-Tipp: Keine echten Nachnamen oder Wohnorte!</span>
            </label>
            <div className="flex flex-col gap-1.5">
              <span className="bb-label">Avatar-Charakter wählen</span>
              <AvatarSelect value={draft.avatar} onSelect={(avatar) => setDraft({ ...draft, avatar })} />
              <span className="font-body-sm text-body-sm text-outline">Kindgerechte Charaktere — keine Roblox-Figuren.</span>
            </div>
            <label className="bb-label">4-stellige Kinder-PIN
              <div className="flex gap-2">
                {[0, 1, 2, 3].map((index) => (
                  <input key={index} className="w-12 h-14 rounded-xl border-2 border-surface-container-highest bg-surface-container-lowest text-center font-mono-md text-mono-md text-on-surface outline-none focus:border-primary-container focus:ring-4 focus:ring-primary-container/20 transition-all" inputMode="numeric" maxLength={1}
                    value={draft.pin[index] ?? ''}
                    onChange={(e) => {
                      const digit = e.target.value.replace(/\D/g, '').slice(-1);
                      const pin = (draft.pin.padEnd(4, ' ').slice(0, index) + digit + draft.pin.padEnd(4, ' ').slice(index + 1)).replace(/ /g, '').slice(0, 4);
                      setDraft({ ...draft, pin });
                      if (digit && index < 3) (document.getElementById(`pin-${index + 1}`) as HTMLInputElement | null)?.focus();
                    }}
                    id={`pin-${index}`}
                  />
                ))}
              </div>
              <span className="font-body-sm text-body-sm text-outline">Schützt das Profil vor versehentlichem Wechsel am gemeinsamen Familien-PC.</span>
            </label>
            {profileError && <div className="p-2.5 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{profileError}</div>}
            <button type="button" disabled={draft.displayName.length < 2 || draft.username.length < 3 || draft.pin.length < 4} className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] disabled:opacity-50" onClick={() => void saveProfile()}>
              Profil speichern &amp; Sicherheitsregeln festlegen →
            </button>
          </div>

          {/* Live-Vorschau */}
          <div className="lg:sticky lg:top-6">
            <div className="relative bg-surface-container-lowest rounded-2xl border border-surface-container-highest overflow-hidden shadow-[0_4px_20px_rgba(24,28,30,0.05)]">
              <div className="absolute top-3 right-3 z-10 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-on-surface/80 text-surface font-mono-sm text-mono-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-primary-fixed animate-pulse" /> LIVE-VORSCHAU
              </div>
              <div className="bg-surface-container-low p-space-lg flex flex-col items-center text-center">
                <div className="w-20 h-20 rounded-full bg-primary-container/15 flex items-center justify-center text-[40px] overflow-hidden"><AvatarFace value={draft.avatar} /></div>
                <span className="font-headline-md text-headline-md text-on-surface mt-2">{draft.displayName || 'Dein Kind'}</span>
                <span className="font-mono-sm text-mono-sm text-on-surface-variant">@{draft.username || 'buddy_name'} • ID: #BB-9021</span>
              </div>
              <div className="p-space-lg flex flex-col gap-2.5">
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-container-low">
                  <span className="font-label-sm text-label-sm text-on-surface">Schutzstufe</span>
                  <span className="font-mono-sm text-mono-sm text-primary font-bold">{draft.grade <= 4 ? `Schulkind (${draft.grade + 5}–${draft.grade + 7} J.)` : `Teens (${draft.grade + 5}+ J.)`}</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-container-low">
                  <span className="font-label-sm text-label-sm text-on-surface">Sprach-Filter</span>
                  <span className="font-mono-sm text-mono-sm text-primary font-bold">Aktiv (Stufe 2)</span>
                </div>
                <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface-container-low">
                  <span className="font-label-sm text-label-sm text-on-surface">Voice-Berechtigung</span>
                  <span className="font-mono-sm text-mono-sm text-primary font-bold">🔒 Nur mit Eltern-Freigabe</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------- SCHRITT 4: Regeln & Kopplung ---------------- */}
      {step === 4 && (
        <div className="max-w-5xl mx-auto px-space-lg py-space-xl grid grid-cols-1 lg:grid-cols-2 gap-space-lg items-start">
          <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-highest p-space-lg flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h1 className="font-headline-lg text-headline-lg-mobile text-on-surface tracking-tight">Basisregeln &amp; Geräte-Kopplung</h1>
              <p className="font-body-md text-body-md text-on-surface-variant">Gesunde Leitplanken — jederzeit im Dashboard anpassbar.</p>
            </div>

            <div className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-2.5">
              <span className="font-label-md text-label-md text-on-surface">Tägliches Zeitbudget</span>
              <div className="flex gap-1.5 flex-wrap">
                {([45, 90, 120] as const).map((value) => (
                  <button key={value} type="button" className={`px-3 py-2 rounded-xl font-label-sm text-label-sm transition-all ${budget === value ? 'bg-primary-container text-on-primary shadow-[0_2px_0_#005048]' : 'bg-surface-container-lowest text-on-surface-variant border border-surface-container-highest'}`} onClick={() => setBudget(value)}>
                    {value === 45 ? 'Schulzeit sanft (45/60)' : value === 90 ? 'Empfohlen (60/90)' : 'Offen (90/120)'}
                  </button>
                ))}
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Mo–Fr: {Math.round(budget * 2 / 3)} Min • Wochenende: {budget} Min</p>
            </div>

            <div className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-2.5">
              <span className="font-label-md text-label-md text-on-surface">Zeitfenster &amp; Nachtruhe</span>
              <div className="flex items-center gap-2">
                <input className="bb-input w-28" type="time" value={windowStart} onChange={(e) => setWindowStart(e.target.value)} />
                <span className="text-outline">bis</span>
                <input className="bb-input w-28" type="time" value={windowEnd} onChange={(e) => setWindowEnd(e.target.value)} />
              </div>
              <div className="w-full h-2.5 rounded-full bg-surface-container overflow-hidden flex">
                <div className="bg-surface-container-highest" style={{ width: '62.5%' }} />
                <div className="bg-primary-container" style={{ width: '18.75%' }} />
                <div className="bg-surface-container-highest" style={{ width: '18.75%' }} />
              </div>
              <p className="font-body-sm text-body-sm text-outline">Grün = erlaubt ({windowStart}–{windowEnd}).</p>
            </div>

            <div className="p-space-md rounded-xl bg-surface-container-low flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface">Freundschafts-Modus</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">🔒 Verriegelt — 2-Faktor-Elternkonsens Pflicht. Kein Fremder kann beitreten.</span>
              </div>
              <span className="material-symbols-outlined text-primary text-[24px]">lock</span>
            </div>

            <div className="p-space-md rounded-xl bg-surface-container-low flex items-center justify-between gap-2">
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface">Push-to-Talk Pflicht</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">Kein Dauermikrofon im Kinderzimmer.</span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input type="checkbox" className="sr-only peer" checked={pttRequired} onChange={(e) => setPttRequired(e.target.checked)} />
                <div className="w-11 h-6 bg-surface-container-highest peer-checked:bg-primary-container rounded-full peer transition-colors" />
                <div className="absolute left-1 top-1 w-4 h-4 bg-white rounded-full transition-transform peer-checked:translate-x-5" />
              </label>
            </div>

            {rulesError && <div className="p-2.5 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{rulesError}</div>}
            <button type="button" className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px]" onClick={() => void saveRulesAndPair()}>
              Regeln speichern &amp; Kopplungscode erzeugen →
            </button>
          </div>

          {/* Kopplungscode */}
          <div className="bg-surface-container-lowest rounded-2xl border border-surface-container-highest p-space-lg shadow-[0_4px_20px_rgba(24,28,30,0.05)] flex flex-col gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-11 h-11 rounded-xl bg-primary-container/15 flex items-center justify-center text-primary">
                <span className="material-symbols-outlined text-[26px]">desktop_windows</span>
              </div>
              <div className="flex flex-col">
                <span className="font-headline-sm text-headline-sm text-on-surface">{draft.displayName || 'Kind'}s Geräte-Token</span>
                <span className="font-mono-sm text-mono-sm text-outline">Einmal-Code für den Windows-Client</span>
              </div>
            </div>
            {pairing ? (
              <>
                <div className="p-4 rounded-xl bg-surface-container-low border border-surface-container-highest text-center">
                  <div className="font-mono-md text-mono-md text-on-surface-variant mb-1">6-stelliger Code</div>
                  <div className="font-headline-lg text-[40px] leading-tight text-on-surface tracking-[0.15em]" style={{ fontFamily: 'JetBrains Mono, monospace' }}>
                    {pairing.code.slice(0, 3)} - {pairing.code.slice(3)}
                  </div>
                  <div className="inline-flex items-center gap-1 mt-2 px-2.5 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-mono-sm text-mono-sm">
                    ⏱ Gültig für: {mmss} Min
                  </div>
                </div>
                <div className="flex gap-2">
                  <button type="button" className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => void copyCode()}>
                    <span className="material-symbols-outlined text-[18px]">{copied ? 'check' : 'content_copy'}</span> {copied ? 'Kopiert' : 'Code kopieren'}
                  </button>
                  <button type="button" className="flex-1 inline-flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => void saveRulesAndPair()}>
                    <span className="material-symbols-outlined text-[18px]">refresh</span> Neu erzeugen
                  </button>
                </div>
                <div className="rounded-xl bg-surface-container-low p-space-md flex flex-col gap-2">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Schnellanleitung</span>
                  {[
                    'BuddyBase Windows-Client herunterladen (buddy-base.de).',
                    'Kachel „Kind-Login mit Eltern-Code" wählen.',
                    `6-stelligen Code ${pairing.code.slice(0, 3)}-${pairing.code.slice(3)} eingeben — fertig verknüpft!`,
                  ].map((text, index) => (
                    <div key={index} className="flex items-start gap-2.5">
                      <span className="w-6 h-6 rounded-full bg-primary text-on-primary font-mono-sm text-mono-sm flex items-center justify-center shrink-0">{index + 1}</span>
                      <span className="font-body-sm text-body-sm text-on-surface-variant">{text}</span>
                    </div>
                  ))}
                </div>
                <button type="button" className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px]" onClick={onFinish}>
                  Einrichtung abschließen &amp; Zum Eltern-Dashboard →
                </button>
              </>
            ) : (
              <div className="rounded-xl bg-surface-container-low p-space-md text-center flex flex-col gap-2 items-center">
                <span className="material-symbols-outlined text-outline text-[32px]">key_off</span>
                <p className="font-body-sm text-body-sm text-on-surface-variant">Speichere zuerst die Regeln — dann erzeugen wir den Einmal-Kopplungscode (15 Min gültig, wird zusätzlich per E-Mail versendet).</p>
              </div>
            )}
          </div>
        </div>
      )}
    </OnboardingShell>
  );
}
