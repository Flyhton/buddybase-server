import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { PairingCodeView, AuditEntryView, ChildProfile, FriendshipView, PublicAccount, RoomView, TimeWindow, TrustedDeviceView } from '@kidsplace/shared';
import { api, del, post, put, patch } from './api';
import { AuthScreen } from './AuthScreen';
import { AvatarSelect } from './AvatarSelect';
import { AvatarFace } from './AvatarFace';
import { OnboardingFlow } from './OnboardingFlow';
import { BuddyBaseLogo, BuddyBaseIcon } from './branding/BuddyBaseLogo';

interface Overview {
  parent: PublicAccount;
  children: ChildProfile[];
  friendships: FriendshipView[];
  rooms: RoomView[];
}

const DAYS = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];

const AUDIT_LABELS: Record<string, string> = {
  'friendship.approved': 'Freundschaft freigegeben',
  'friendship.rejected': 'Freundschaft abgelehnt',
  'rules.updated': 'Zeitregeln geändert',
  'grade.updated': 'Klassenstufe geändert',
  'bonus.granted': 'Bonuszeit geschenkt',
  'child.paused': 'Kind pausiert',
  'child.resumed': 'Kind fortgesetzt',
  'family.paused': 'Familien-Sofortpause aktiviert',
  'family.resumed': 'Familien-Sofortpause beendet',
  'child.pin_changed': 'Kinder-PIN geändert',
  'device.revoked': 'Gerät entfernt',
  'child.created': 'Kinderprofil angelegt',
};

const AUDIT_ICONS: Record<string, string> = {
  'friendship.approved': 'how_to_reg',
  'friendship.rejected': 'person_off',
  'rules.updated': 'timelapse',
  'grade.updated': 'school',
  'bonus.granted': 'more_time',
  'child.paused': 'pause_circle',
  'child.resumed': 'play_circle',
  'family.paused': 'pause_circle',
  'family.resumed': 'play_circle',
  'child.pin_changed': 'pin',
  'device.revoked': 'phonelink_lock',
  'child.created': 'person_add',
};

export function App() {
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [familyName, setFamilyName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newChild, setNewChild] = useState({ displayName: '', username: '', pin: '', avatar: '🦊', grade: 4 });
  const [newRoom, setNewRoom] = useState('');
  const [newRoomType, setNewRoomType] = useState<'text' | 'voice'>('text');
  const [busy, setBusy] = useState(false);
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  const [auditEntries, setAuditEntries] = useState<AuditEntryView[]>([]);
  const [search, setSearch] = useState('');
  const [familyNameDraft, setFamilyNameDraft] = useState('');
  const [familyPaused, setFamilyPaused] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  const load = useCallback(async () => {
    try {
      const me = await api<{ account: PublicAccount }>('/auth/me');
      setAccount(me.account);
      const data = await api<Overview>('/parent/overview');
      setOverview(data);
      setFamilyPaused(data.children.length > 0 && data.children.every((child) => child.rules.pausedUntil !== null));
      setError('');
    } catch {
      setAccount(null);
      setOverview(null);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (overview?.parent.familyName) setFamilyNameDraft(overview.parent.familyName);
  }, [overview?.parent.familyName]);

  // Aktuell halten, damit Freigaben der Kinder und neue Räume ohne Reload auftauchen.
  useEffect(() => {
    if (!account) return;
    const timer = window.setInterval(() => { void load(); }, 30_000);
    return () => window.clearInterval(timer);
  }, [account, load]);

  const childIds = overview?.children.map((child) => child.id).join(',') ?? '';
  useEffect(() => {
    if (!childIds) return;
    let alive = true;
    void (async () => {
      for (const child of overview?.children ?? []) {
        try {
          const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
          if (alive) setDeviceCounts((prev) => ({ ...prev, [child.id]: res.devices.length }));
        } catch {
          /* Geräteliste optional */
        }
      }
    })();
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [childIds]);

  const loadAudit = useCallback(async () => {
    try {
      const res = await api<{ entries: AuditEntryView[] }>('/parent/audit');
      setAuditEntries(res.entries);
    } catch {
      /* Audit optional */
    }
  }, []);

  useEffect(() => { if (account) void loadAudit(); }, [account, loadAudit]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await load();
      void loadAudit();
      setError('');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Aktion fehlgeschlagen.';
      const texts: Record<string, string> = {
        REQUESTS_BLOCKED: 'Dieses Kind blockiert Anfragen von Fremden.',
        CHAT_FILTERED: 'Nachricht wurde durch den strengen Chat-Filter blockiert.',
        PTT_REQUIRED: 'Push-to-Talk ist für dieses Kind vorgeschrieben.',
        NOT_YOUR_CHILD: 'Aktion nur für eigene Kinder.',
      };
      setError(texts[message] ?? message);
    } finally {
      setBusy(false);
    }
  };

  if (!account) {
    return (
      <AuthScreen
        authMode={authMode}
        setAuthMode={setAuthMode}
        email={email}
        setEmail={setEmail}
        password={password}
        setPassword={setPassword}
        familyName={familyName}
        setFamilyName={setFamilyName}
        displayName={displayName}
        setDisplayName={setDisplayName}
        error={error}
        busy={busy}
        onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            const result = authMode === 'register'
              ? await post<{ account: PublicAccount }>('/auth/register-adult', { email, password, displayName, familyName })
              : await post<{ account: PublicAccount }>('/auth/login', { kind: 'adult', email, password });
            setAccount(result.account);
            await load();
          });
        }}
      />
    );
  }

  const children = overview?.children ?? [];
  const pending = (overview?.friendships ?? []).filter((friendship) => friendship.status !== 'approved');
  const onlineCount = children.filter((child) => child.online).length;
  const deviceTotal = Object.values(deviceCounts).reduce((sum, count) => sum + count, 0);
  const query = search.trim().toLowerCase();
  const visibleChildren = query ? children.filter((child) => child.displayName.toLowerCase().includes(query) || child.username.toLowerCase().includes(query)) : children;
  const visiblePending = query ? pending.filter((friendship) => friendship.peer.displayName.toLowerCase().includes(query)) : pending;

  const toggleFamilyPause = () => {
    if (!window.confirm(familyPaused ? 'Pause für ALLE Kinder aufheben?' : 'Sprach- und Chatzugriff für ALLE Kinder jetzt sofort pausieren?')) return;
    void run(async () => {
      await post('/parent/family-pause', { paused: !familyPaused });
      setFamilyPaused(!familyPaused);
    });
  };

  const scrollTo = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const onboardingActive = Boolean(account) && !onboardingDismissed && (
    account?.emailVerified === false || (overview !== null && overview.children.length === 0)
  );

  if (account && onboardingActive) {
    return (
      <OnboardingFlow
        email={account.email ?? ''}
        displayName={account.displayName}
        onFinish={() => { setOnboardingDismissed(true); void load(); }}
      />
    );
  }

  return (
    <div className="min-h-screen bg-surface">
      {/* ===== Sidebar ===== */}
      <aside className="fixed left-0 top-0 h-full w-72 bg-surface-container-lowest shadow-bb-sidebar z-50 flex flex-col justify-between">
        <div className="flex flex-col">
          <div className="h-16 px-space-lg flex items-center bg-surface-container-lowest">
            <BuddyBaseLogo variant="badge" theme="light" size={38} />
          </div>
          <div className="px-space-md pt-space-md">
            <p className="px-space-sm pb-space-xs font-label-sm text-label-sm uppercase tracking-wider text-outline">Verwaltung &amp; Schutz</p>
            <nav className="flex flex-col gap-1">
              <a className="flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('kpi')}>
                <span className="material-symbols-outlined text-[20px]">grid_view</span><span>Familien-Übersicht</span>
              </a>
              <a className="flex items-center justify-between px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('freigaben')}>
                <span className="flex items-center gap-2.5"><span className="material-symbols-outlined text-[20px]">how_to_reg</span><span>Freundschafts-Freigaben</span></span>
                {pending.length > 0 && <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm">{pending.length} Neu</span>}
              </a>
              <a className="flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('zeit')}>
                <span className="material-symbols-outlined text-[20px]">timer</span><span>Zeitlimits &amp; Regeln</span>
              </a>
              <a className="flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('geraete')}>
                <span className="material-symbols-outlined text-[20px]">phonelink_lock</span><span>Geräte &amp; Sicherheit</span>
              </a>
            </nav>
          </div>
          <div className="px-space-md pt-space-lg">
            <p className="px-space-sm pb-space-xs font-label-sm text-label-sm uppercase tracking-wider text-outline">System &amp; Konto</p>
            <nav className="flex flex-col gap-1">
              <a className="flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('raeume')}>
                <span className="material-symbols-outlined text-[20px]">forum</span><span>Räume &amp; Warteräume</span>
              </a>
              <a className="flex items-center gap-2.5 px-space-md py-space-sm rounded-xl font-label-md text-label-md text-on-surface-variant hover:bg-surface-container-low hover:text-on-surface transition-all cursor-pointer" onClick={() => scrollTo('audit')}>
                <span className="material-symbols-outlined text-[20px]">verified_user</span><span>Aktivitäten &amp; Konto</span>
              </a>
            </nav>
          </div>
        </div>
        <div className="p-space-md">
          <div className="p-space-md rounded-xl bg-surface-container-low flex flex-col gap-space-xs">
            <div className="flex items-center gap-1.5 text-primary">
              <span className="material-symbols-outlined text-[18px]">verified</span>
              <span className="font-label-md text-label-md">Kinderschutz-Garantie</span>
            </div>
            <p className="font-body-sm text-body-sm text-on-surface-variant leading-relaxed">Ende-zu-Ende geschützt: Keine Einsicht in Chat-Verläufe oder private Audiodaten. 100% datensparsam &amp; werbefrei.</p>
            <div className="pt-space-xs flex items-center justify-between text-outline">
              <span className="font-mono-sm text-mono-sm">DSGVO Hosted</span>
              <span className="font-mono-sm text-mono-sm text-primary">Zero-Telemetry</span>
            </div>
          </div>
        </div>
      </aside>

      <div className="pl-72">
        {/* ===== Header ===== */}
        <header className="fixed top-0 left-72 right-0 h-16 bg-surface-container-lowest/90 backdrop-blur-xl shadow-bb-sidebar z-40 flex items-center justify-between px-space-lg">
          <div className="flex items-center gap-space-md">
            <div className="flex items-center gap-2 bg-surface-container-low px-3 py-1.5 rounded-full border border-surface-container-highest/70">
              <BuddyBaseIcon size={16} className="rounded-sm overflow-hidden" />
              <span className="font-mono-sm text-mono-sm text-on-surface-variant">{window.location.host}</span>
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-primary-container/15 text-primary text-[10px] font-bold">
                <span className="bb-dot bg-primary-container" /> TLS-verschlüsselt
              </span>
            </div>
            {children.length > 0 && (
              <div className="hidden xl:flex items-center gap-2 px-3 py-1 rounded-full bg-surface-container">
                <span className="material-symbols-outlined text-outline text-[18px]">family_restroom</span>
                <span className="font-label-md text-label-md text-on-surface">{overview?.parent.displayName ?? account.displayName}s Familie</span>
                <span className="text-outline text-label-sm font-label-sm">•</span>
                <span className="font-body-sm text-body-sm text-on-surface-variant">{children.length} {children.length === 1 ? 'Kind' : 'Kinder'}: {children.map((child) => child.displayName).join(' & ')}</span>
              </div>
            )}
          </div>
          <div className="flex items-center gap-space-md">
            <div className="hidden md:flex items-center bg-surface-container-low rounded-xl px-3 py-1.5 w-64 gap-2">
              <span className="material-symbols-outlined text-outline text-[18px]">search</span>
              <input className="w-full bg-transparent border-none outline-none font-body-sm text-body-sm text-on-surface placeholder:text-outline" placeholder="Suche, Regeln, Geräte..." type="text" value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            <div className="relative flex items-center">
              <button className="w-9 h-9 rounded-xl bg-surface-container-low flex items-center justify-center text-on-surface-variant hover:bg-surface-container hover:text-on-surface transition-all" type="button" onClick={() => scrollTo('freigaben')}>
                <span className="material-symbols-outlined text-[20px]">notifications</span>
              </button>
              {pending.length > 0 && <span className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm flex items-center justify-center">{pending.length}</span>}
            </div>
            <div className="flex items-center gap-space-sm pl-space-xs">
              <div className="flex flex-col text-right hidden sm:flex">
                <span className="font-label-md text-label-md text-on-surface leading-tight">{overview?.parent.displayName ?? account.displayName}</span>
                <span className="font-mono-sm text-mono-sm text-primary font-bold">Admin-Elternteil</span>
              </div>
              <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center text-on-primary">
                <span className="material-symbols-outlined text-[18px]">person</span>
              </div>
              <button className="w-8 h-8 rounded-lg flex items-center justify-center text-outline hover:bg-surface-container-low hover:text-secondary transition-all" title="Abmelden" type="button" onClick={() => void run(() => post('/auth/logout')).then(() => setAccount(null))}>
                <span className="material-symbols-outlined text-[18px]">logout</span>
              </button>
            </div>
          </div>
        </header>

        <main className="w-full pt-16 px-space-lg bg-surface min-h-screen">
          <div className="flex flex-col w-full pb-space-xl">
            {error && <div className="mt-space-md p-3 rounded-xl bg-error-container text-on-error-container font-label-sm text-label-sm">{error}</div>}

            {/* ===== Welcome & Command Banner ===== */}
            <section className="relative overflow-hidden bg-surface-container-lowest rounded-xl p-space-lg mt-space-lg mb-space-lg shadow-bb-banner">
              <div className="absolute -right-16 -top-20 w-80 h-80 rounded-full bg-primary-container/10 pointer-events-none blur-3xl" />
              <div className="absolute right-64 -bottom-16 w-56 h-56 rounded-full bg-secondary-container/10 pointer-events-none blur-2xl" />
              <div className="relative z-10 flex flex-col xl:flex-row xl:items-center justify-between gap-space-lg">
                <div className="max-w-3xl">
                  <div className="flex flex-wrap items-center gap-space-sm mb-space-xs">
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-primary font-mono-sm text-mono-sm">
                      <span className="material-symbols-outlined text-[16px]">verified</span>
                      Sicherheitsstatus: Aktiv &amp; Isoliert
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-primary/10 text-primary font-label-sm text-label-sm">
                      <span className="w-1.5 h-1.5 rounded-full bg-primary-container animate-pulse" />
                      Server: {window.location.host}
                    </span>
                  </div>
                  <h1 className="font-headline-lg text-headline-lg text-on-surface tracking-tight">
                    Willkommen, {overview?.parent.familyName ?? `Familie ${overview?.parent.displayName ?? account.displayName}`}!
                  </h1>
                  <p className="font-body-md text-body-md text-on-surface-variant mt-space-xs leading-relaxed">
                    Angemeldet als {overview?.parent.displayName ?? account.displayName}. Verwalte Zeitbudgets, verifiziere Freundschaftsanfragen und kontrolliere autorisierte Geräte{children.length > 0 ? ` für ${children.map((child) => child.displayName).join(' & ')}` : ''} zentral im Browser.
                  </p>
                  <div className="mt-space-md inline-flex items-center gap-space-xs px-space-md py-1.5 rounded-xl bg-surface-container-low text-on-surface-variant font-label-md text-label-md">
                    <span className="material-symbols-outlined text-primary text-[18px]">lock</span>
                    <span className="text-on-surface font-bold">Datenschutz-Garantie:</span>
                    <span>Chats werden im Dashboard nicht angezeigt. Übertragung TLS/DTLS-verschlüsselt, Server in Deutschland.</span>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-space-sm">
                  <button className="inline-flex items-center gap-2 px-space-md py-2.5 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all active:scale-[0.98]" type="button" onClick={() => scrollTo('kind-hinzufuegen')}>
                    <span className="material-symbols-outlined text-primary text-[20px]">person_add</span>
                    <span>+ Weiteres Kind hinzufügen</span>
                  </button>
                  <button className={`relative inline-flex items-center gap-2 px-space-md py-2.5 rounded-xl font-label-md text-label-md transition-all active:translate-y-[2px] ${familyPaused ? 'bg-tertiary-container text-on-tertiary-container shadow-[0_3px_0_#5b4300] hover:bg-tertiary-fixed' : 'bg-secondary-container text-on-secondary shadow-[0_3px_0_#8c1712] hover:bg-secondary'}`} type="button" disabled={children.length === 0} onClick={toggleFamilyPause}>
                    <span className="material-symbols-outlined text-[20px]">{familyPaused ? 'play_circle' : 'pause_circle'}</span>
                    <span>{familyPaused ? 'Pause aktiv – Fortsetzen' : 'Familien-Sofortpause'}</span>
                  </button>
                </div>
              </div>
            </section>

            {overview && overview.parent.familyNameConfirmed === false && (
              <section className="mb-space-lg bg-tertiary-fixed/40 border border-tertiary-fixed rounded-2xl p-space-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <strong className="font-headline-sm text-headline-sm text-on-surface">Familienname festlegen</strong>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Einmalig – danach nur noch über den Support änderbar.</p>
                </div>
                <div className="flex items-center gap-2">
                  <input className="bb-input" value={familyNameDraft} onChange={(e) => setFamilyNameDraft(e.target.value)} placeholder="Familie Weber" />
                  <button
                    type="button"
                    disabled={busy || familyNameDraft.trim().length < 2}
                    className="px-4 py-2.5 rounded-xl bg-primary text-on-primary font-label-md text-label-md hover:bg-primary-container transition-all disabled:opacity-50"
                    onClick={() => void run(() => put('/parent/family-name', { familyName: familyNameDraft.trim() }))}
                  >
                    Speichern
                  </button>
                </div>
              </section>
            )}

            {/* ===== Metric KPI Row ===== */}
            <section className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-space-md mb-space-lg" id="kpi">
              <div className="bg-surface-container-lowest p-space-md rounded-xl flex flex-col justify-between shadow-bb-card hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Kinderprofile</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
                    <span className="material-symbols-outlined text-[20px]">diversity_1</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-on-surface">{children.length} {children.length === 1 ? 'Profil' : 'Profile'}</span>
                    <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary">
                      <span className="bb-dot bg-primary-container" /> {onlineCount} aktiv
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">{children.map((child) => `${child.displayName} (${child.grade}.)`).join(' & ') || 'Noch keine Kinderprofile'}</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Ruhemodus</span>
                  <span className="text-on-surface">{children.filter((child) => child.rules.pausedUntil !== null).length}</span>
                </div>
              </div>

              <div className="bg-surface-container-lowest p-space-md rounded-xl flex flex-col justify-between shadow-bb-card hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Freigaben</span>
                  <span className="w-8 h-8 rounded-lg bg-secondary-fixed flex items-center justify-center text-secondary">
                    <span className="material-symbols-outlined text-[20px]">person_check</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-secondary">{pending.length} {pending.length === 1 ? 'Prüfung' : 'Prüfungen'}</span>
                    {pending.length > 0 && <span className="px-2 py-0.5 rounded-full bg-secondary-container text-on-secondary font-label-sm text-label-sm">Neu</span>}
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1 line-clamp-1">{pending.map((friendship) => friendship.peer.displayName).join(' & ') || 'Keine offenen Anfragen'}</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between">
                  <a className="font-label-md text-label-md text-secondary hover:text-on-secondary-fixed-variant flex items-center gap-1 transition-colors cursor-pointer" onClick={() => scrollTo('freigaben')}>
                    <span>Jetzt prüfen</span>
                    <span className="material-symbols-outlined text-[16px]">arrow_forward</span>
                  </a>
                </div>
              </div>

              <div className="bg-surface-container-lowest p-space-md rounded-xl flex flex-col justify-between shadow-bb-card hover:shadow-md transition-shadow">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Heutige Spielzeit</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-tertiary">
                    <span className="material-symbols-outlined text-[20px]">timelapse</span>
                  </span>
                </div>
                <div className="space-y-2">
                  {children.slice(0, 2).map((child) => {
                    const pct = Math.min(100, Math.round((child.usedSeconds / Math.max(1, child.rules.dailyMinutes * 60 + child.bonusSecondsToday)) * 100));
                    return (
                      <div key={child.id}>
                        <div className="flex justify-between font-label-sm text-label-sm mb-1">
                          <span className="text-on-surface">{child.displayName}</span>
                          <span className={`font-mono-sm text-mono-sm font-bold ${pct >= 100 ? 'text-tertiary' : 'text-primary'}`}>{Math.round(child.usedSeconds / 60)} / {child.rules.dailyMinutes} Min</span>
                        </div>
                        <div className="bb-meter h-2"><div className={pct >= 100 ? 'bg-tertiary-container' : 'bg-primary-container'} style={{ width: `${pct}%` }} /></div>
                      </div>
                    );
                  })}
                  {children.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Keine Daten</p>}
                </div>
                <div className="mt-space-xs pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Zeitfenster</span>
                  <span className="text-tertiary font-bold">{children.reduce((sum, child) => sum + child.rules.windows.length, 0)} aktiv</span>
                </div>
              </div>

              <div className="bg-surface-container-lowest p-space-md rounded-xl flex flex-col justify-between shadow-bb-card hover:shadow-md transition-shadow" id="geraete">
                <div className="flex items-center justify-between text-outline mb-space-xs">
                  <span className="font-label-sm text-label-sm uppercase tracking-wider">Geräte-Sicherheit</span>
                  <span className="w-8 h-8 rounded-lg bg-surface-container-low flex items-center justify-center text-primary">
                    <span className="material-symbols-outlined text-[20px]">devices</span>
                  </span>
                </div>
                <div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-headline-md text-headline-md text-on-surface">{deviceTotal} {deviceTotal === 1 ? 'Gerät' : 'Geräte'}</span>
                    <span className="inline-flex items-center gap-1 font-label-sm text-label-sm text-primary">
                      <span className="bb-dot bg-primary-container" /> PIN-Login
                    </span>
                  </div>
                  <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">Neue Geräte benötigen den E-Mail-Code der Eltern.</p>
                </div>
                <div className="mt-space-md pt-space-xs flex items-center justify-between font-mono-sm text-mono-sm text-outline">
                  <span>Geräte-Kopplung</span>
                  <span className="text-primary font-bold">Eingeschaltet</span>
                </div>
              </div>
            </section>

            {/* ===== Kids Profiles Split Grid ===== */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-space-lg mb-space-lg" id="zeit">
              {visibleChildren.map((child) => (
                <ChildCard key={child.id} child={child} run={run} busy={busy} />
              ))}
              {children.length === 0 && (
                <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-card-lg flex flex-col gap-2">
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Noch keine Kinderprofile</h3>
                  <p className="font-body-sm text-body-sm text-on-surface-variant">Lege unten dein erstes Kinderprofil an — danach kann sich dein Kind im Kids-Client mit Benutzername + PIN anmelden.</p>
                </div>
              )}
              {visibleChildren.length === 0 && children.length > 0 && (
                <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-card-lg"><p className="font-body-sm text-body-sm text-on-surface-variant">Keine Treffer für „{search}“.</p></div>
              )}
            </section>

            {/* ===== Freigaben + Kind hinzufügen ===== */}
            <section className="grid grid-cols-1 lg:grid-cols-2 gap-space-lg mb-space-lg">
              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="freigaben">
                <div className="flex items-center gap-1.5 mb-space-md text-primary">
                  <span className="material-symbols-outlined text-[24px]">how_to_reg</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Freundschafts-Freigaben</h3>
                </div>
                {visiblePending.map((friendship) => (
                  <div key={friendship.id} className="p-space-sm rounded-xl bg-surface-container-low flex items-center justify-between gap-space-sm mb-2">
                    <div className="min-w-0">
                      <p className="font-label-md text-label-md text-on-surface">{friendship.peer.displayName}</p>
                      <p className="font-body-sm text-body-sm text-on-surface-variant">
                        {friendship.status === 'pending_child'
                          ? (friendship.childApproved ? 'Kind hat bestätigt' : 'Wartet auf Bestätigung des Kindes')
                          : (friendship.parentApproved ? 'Freigegeben' : 'Wartet auf Freigabe der Eltern')}
                      </p>
                      <p className="font-body-sm text-body-sm text-outline">Kind: {friendship.childApproved ? '✓' : '…'} · Eltern: {friendship.parentApproved ? '✓' : '…'}</p>
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2 shrink-0">
                      {friendship.parentApprovedByMe ? (
                        <span className="px-3 py-2 rounded-xl bg-primary-container/15 text-primary font-label-sm text-label-sm text-center">Von dir freigegeben</span>
                      ) : (
                        <button disabled={busy} className="px-3 py-2 rounded-xl bg-primary text-on-primary font-label-sm text-label-sm shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px]" onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/approve`))}>Freigeben</button>
                      )}
                      <button disabled={busy} className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/reject`))}>Ablehnen</button>
                    </div>
                  </div>
                ))}
                {pending.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Keine offenen Anfragen. Neue Anfragen erscheinen hier, sobald beide Kinder zugestimmt haben.</p>}
              </div>

              <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="kind-hinzufuegen">
                <div className="flex items-center gap-1.5 mb-space-md text-primary">
                  <span className="material-symbols-outlined text-[24px]">person_add</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Kind hinzufügen</h3>
                </div>
                <form className="flex flex-col gap-3" onSubmit={(event: FormEvent) => {
                  event.preventDefault();
                  void run(() => post('/parent/children', newChild));
                  setNewChild({ displayName: '', username: '', pin: '', avatar: '🦊', grade: 4 });
                }}>
                  <label className="bb-label">Name<input className="bb-input" value={newChild.displayName} onChange={(e) => setNewChild({ ...newChild, displayName: e.target.value })} required /></label>
                  <label className="bb-label">Benutzername<input className="bb-input" value={newChild.username} onChange={(e) => setNewChild({ ...newChild, username: e.target.value })} required /></label>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="bb-label">PIN<input className="bb-input" value={newChild.pin} onChange={(e) => setNewChild({ ...newChild, pin: e.target.value })} required pattern="\d{4,10}" /></label>
                    <label className="bb-label">Klassenstufe
                      <select className="bb-input" value={newChild.grade} onChange={(e) => setNewChild({ ...newChild, grade: Number(e.target.value) })}>
                        {Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}. Klasse</option>)}
                      </select>
                    </label>
                  </div>
                  <label className="bb-label">Avatar
                    <AvatarSelect value={newChild.avatar} onSelect={(avatar) => setNewChild({ ...newChild, avatar })} />
                  </label>
                  <button type="submit" disabled={busy} className="w-full inline-flex items-center justify-center gap-2 py-3 rounded-xl bg-primary-container text-on-primary font-label-lg text-label-lg shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#005048] disabled:opacity-50">Kind anlegen</button>
                </form>
              </div>
            </section>

            {/* ===== Räume + Audit ===== */}
            <section className="grid grid-cols-1 lg:grid-cols-12 gap-space-lg mb-space-lg">
              <div className="lg:col-span-7 bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="audit">
                <div className="flex items-center gap-1.5 mb-space-md text-primary">
                  <span className="material-symbols-outlined text-[24px]">history</span>
                  <h3 className="font-headline-sm text-headline-sm text-on-surface">Kürzliche Aktivitäten</h3>
                </div>
                <div className="flex flex-col gap-2">
                  {auditEntries.map((entry) => (
                    <div key={entry.id} className="p-space-sm rounded-xl bg-surface-container-low flex items-start justify-between gap-space-sm">
                      <div className="flex items-start gap-2">
                        <div className="w-8 h-8 rounded-lg bg-surface-container text-primary flex items-center justify-center shrink-0 mt-0.5">
                          <span className="material-symbols-outlined text-[18px]">{AUDIT_ICONS[entry.action] ?? 'circle'}</span>
                        </div>
                        <div>
                          <p className="font-label-md text-label-md text-on-surface">{AUDIT_LABELS[entry.action] ?? entry.action}</p>
                          <p className="font-body-sm text-body-sm text-on-surface-variant">{entry.actor} · {entry.target}</p>
                        </div>
                      </div>
                      <span className="font-mono-sm text-mono-sm text-outline shrink-0">{new Date(entry.createdAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                    </div>
                  ))}
                  {auditEntries.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Noch keine Aktivitäten. Aktionen wie Freigaben, Regeländerungen und Bonus erscheinen hier revisionssicher.</p>}
                </div>
              </div>

              <div className="lg:col-span-5 flex flex-col gap-space-lg">
                <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="raeume">
                  <div className="flex items-center gap-1.5 mb-space-md text-primary">
                    <span className="material-symbols-outlined text-[24px]">forum</span>
                    <h3 className="font-headline-sm text-headline-sm text-on-surface">Räume &amp; Warteräume</h3>
                  </div>
                  {(overview?.rooms ?? []).filter((room) => !room.system).map((room) => (
                    <div key={room.id} className="p-space-sm rounded-xl bg-surface-container-low flex items-center justify-between mb-2">
                      <span className="font-label-md text-label-md text-on-surface">{room.type === 'voice' ? '🔊' : '#'} {room.name}</span>
                      <span className="font-mono-sm text-mono-sm text-outline">{room.type} · {room.memberCount} Mitglieder</span>
                    </div>
                  ))}
                  <form className="flex flex-col gap-2 mt-2" onSubmit={(event: FormEvent) => {
                    event.preventDefault();
                    void run(() => post('/rooms', { name: newRoom, type: newRoomType }));
                    setNewRoom('');
                  }}>
                    <input className="bb-input" placeholder="Neuer Raum" value={newRoom} onChange={(e) => setNewRoom(e.target.value)} required />
                    <div className="flex gap-2">
                      <select className="bb-input flex-1" value={newRoomType} onChange={(e) => setNewRoomType(e.target.value as 'text' | 'voice')}>
                        <option value="text">Text</option>
                        <option value="voice">Voice</option>
                      </select>
                      <button type="submit" disabled={busy} className="px-4 rounded-xl bg-primary-container text-on-primary font-label-sm text-label-sm shadow-[0_3px_0_#005048] hover:bg-primary transition-all active:translate-y-[2px]">Erstellen</button>
                    </div>
                  </form>
                </div>

                <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-audit flex flex-col" id="trust">
                  <div className="flex items-center gap-1.5 mb-space-sm text-primary">
                    <span className="material-symbols-outlined text-[24px]">verified_user</span>
                    <h3 className="font-headline-sm text-headline-sm text-on-surface">Privatsphäre &amp; Vertrauen</h3>
                  </div>
                  <p className="font-body-md text-body-md text-on-surface-variant leading-relaxed mb-space-md">
                    BuddyBase nutzt serverseitige Sicherheitsregeln, um unerwünschte Kontakte physikalisch zu unterbinden – ohne dass du als Elternteil private Chats oder Sprachnachrichten abhören musst.
                  </p>
                  <div className="flex flex-col gap-2 mb-space-md">
                    <div className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">check_circle</span>
                      <div className="flex flex-col">
                        <span className="font-label-md text-label-md text-on-surface">TLS-verschlüsselt Sprachräume</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant">Sprachdaten laufen verschlüsselt und werden nie gespeichert.</span>
                      </div>
                    </div>
                    <div className="flex items-start gap-2">
                      <span className="material-symbols-outlined text-primary text-[20px] shrink-0 mt-0.5">check_circle</span>
                      <div className="flex flex-col">
                        <span className="font-label-md text-label-md text-on-surface">Keine Werbetracker, keine Analytics</span>
                        <span className="font-body-sm text-body-sm text-on-surface-variant">100% werbefrei und konform mit den strengsten EU-Richtlinien für Minderjährige.</span>
                      </div>
                    </div>
                  </div>
                  <div className="p-space-md rounded-xl bg-surface-container-low flex items-center justify-between mt-auto">
                    <div className="flex items-center gap-1.5">
                      <span className="material-symbols-outlined text-primary text-[20px]">assignment_turned_in</span>
                      <span className="font-label-md text-label-md text-on-surface">Konto</span>
                    </div>
                    <button className="font-label-md text-label-md text-secondary hover:text-on-secondary-fixed-variant flex items-center gap-1" type="button" onClick={() => void run(() => post('/auth/logout')).then(() => setAccount(null))}>
                      Abmelden <span className="material-symbols-outlined text-[16px]">logout</span>
                    </button>
                  </div>
                  <div className="mt-space-md rounded-xl border border-error-container bg-error-container/40 p-space-md flex flex-col gap-2">
                    <div className="flex items-center gap-1.5 text-secondary">
                      <span className="material-symbols-outlined text-[20px]">warning</span>
                      <span className="font-label-md text-label-md font-bold">Gefahrenzone</span>
                    </div>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">
                      Konto samt aller Kinderprofile, Regeln, Freundschaften und Nachrichten <strong>endgültig löschen</strong> (DSGVO Art. 17). Kann nicht widerrufen werden.
                    </p>
                    {!deleteOpen ? (
                      <button type="button" className="self-start px-3 py-2 rounded-xl bg-secondary-container text-on-secondary font-label-sm text-label-sm shadow-[0_3px_0_#8c1712] hover:bg-secondary transition-all active:translate-y-[2px]" onClick={() => setDeleteOpen(true)}>
                        Konto löschen …
                      </button>
                    ) : (
                      <div className="flex flex-col gap-2">
                        <input className="bb-input" type="password" placeholder="Master-Passwort bestätigen" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
                        <div className="flex gap-2">
                          <button type="button" className="px-3 py-2 rounded-xl bg-secondary-container text-on-secondary font-label-sm text-label-sm shadow-[0_3px_0_#8c1712] hover:bg-secondary transition-all active:translate-y-[2px] disabled:opacity-50" disabled={deletePassword.length < 8} onClick={() => {
                            if (!window.confirm('WIRKLICH löschen? Alle Kinderprofile, Regeln, Freundschaften und Nachrichten werden endgültig entfernt. Diese Aktion kann nicht widerrufen werden.')) return;
                            void run(async () => {
                              await api('/parent/account', { method: 'DELETE', body: JSON.stringify({ password: deletePassword }) });
                              setAccount(null);
                              setOverview(null);
                            });
                          }}>Endgültig löschen</button>
                          <button type="button" className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => { setDeleteOpen(false); setDeletePassword(''); }}>Abbrechen</button>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}

function ChildCard({ child, run, busy }: { child: ChildProfile; run: (action: () => Promise<unknown>) => Promise<void>; busy: boolean }) {
  const [minutes, setMinutes] = useState(child.rules.dailyMinutes);
  const [windows, setWindows] = useState<TimeWindow[]>(child.rules.windows);
  const [chatWindows, setChatWindows] = useState<TimeWindow[]>(child.rules.chatWindows ?? []);
  const [voiceWindows, setVoiceWindows] = useState<TimeWindow[]>(child.rules.voiceWindows ?? []);
  const [chatOverride, setChatOverride] = useState(Boolean(child.rules.chatWindows?.length));
  const [voiceOverride, setVoiceOverride] = useState(Boolean(child.rules.voiceWindows?.length));
  const [grade, setGrade] = useState(child.grade);
  const [bonusMinutes, setBonusMinutes] = useState(15);
  const [pttRequired, setPttRequired] = useState(child.rules.pttRequired);
  const [blockStrangers, setBlockStrangers] = useState(child.rules.blockStrangers);
  const [dmVoiceOnly, setDmVoiceOnly] = useState(child.rules.dmVoiceOnly);
  const [chatFilter, setChatFilter] = useState(child.rules.chatFilter);
  const [newPin, setNewPin] = useState('');
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<TrustedDeviceView[]>([]);
  const [pairing, setPairing] = useState<PairingCodeView | null>(null);
  const [pairingLeft, setPairingLeft] = useState(0);
  const paused = child.rules.pausedUntil !== null;

  const loadDevices = useCallback(async () => {
    const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
    setDevices(res.devices);
  }, [child.id]);

  const loadPairing = useCallback(async () => {
    const res = await api<PairingCodeView>(`/parent/children/${child.id}/pairing-code`);
    setPairing(res);
    setPairingLeft(Math.max(0, Math.round((res.expiresAt - Date.now()) / 1000)));
  }, [child.id]);

  useEffect(() => {
    if (open) void loadDevices().catch(() => {});
  }, [open, loadDevices]);

  useEffect(() => {
    if (!open) return;
    void loadPairing().catch(() => {});
  }, [open, loadPairing]);

  useEffect(() => {
    if (!open || !pairing) return;
    const timer = window.setInterval(() => {
      const left = Math.max(0, Math.round((pairing.expiresAt - Date.now()) / 1000));
      setPairingLeft(left);
      if (left <= 0) { setPairing(null); void loadPairing().catch(() => {}); }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [open, pairing, loadPairing]);

  const limitSeconds = child.rules.dailyMinutes * 60 + child.bonusSecondsToday;
  const pct = Math.min(100, Math.round((child.usedSeconds / Math.max(1, limitSeconds)) * 100));
  const remaining = Math.max(0, Math.round((limitSeconds - child.usedSeconds) / 60));
  const windowText = child.rules.windows.length > 0 ? child.rules.windows.map((w) => `${w.start}–${w.end}`).join(', ') : 'rund um die Uhr';
  const saveAll = () => void run(async () => {
    await put(`/parent/children/${child.id}/screen-time`, {
      dailyMinutes: minutes,
      windows,
      chatWindows: chatOverride && chatWindows.length > 0 ? chatWindows : null,
      voiceWindows: voiceOverride && voiceWindows.length > 0 ? voiceWindows : null,
      pttRequired,
      blockStrangers,
      dmVoiceOnly,
      chatFilter,
      timezone: child.rules.timezone,
    });
    if (grade !== child.grade) {
      await patch(`/parent/children/${child.id}/grade`, { grade });
    }
  });

  const windowEditor = (list: TimeWindow[], setList: (value: TimeWindow[]) => void) => (
    <div className="flex flex-col gap-2">
      {list.length === 0 && <p className="font-body-sm text-body-sm text-outline">Kein Fenster gesetzt.</p>}
      {list.map((window, index) => (
        <div key={index} className="flex items-center gap-2 flex-wrap bg-surface-container-low rounded-xl p-2">
          <div className="flex gap-1">
            {DAYS.map((label, day) => (
              <button key={day} type="button" className={`w-8 h-8 rounded-lg font-label-sm text-[11px] transition-all ${window.days.includes(day) ? 'bg-primary-container text-on-primary' : 'bg-surface-container-lowest text-on-surface-variant border border-surface-container-highest'}`} onClick={() =>
                setList(list.map((w, i) => i === index
                  ? { ...w, days: w.days.includes(day) ? w.days.filter((d) => d !== day) : [...w.days, day] }
                  : w))
              }>{label}</button>
            ))}
          </div>
          <input className="bb-input w-28" type="time" value={window.start} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, start: e.target.value } : w))} />
          <input className="bb-input w-28" type="time" value={window.end} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, end: e.target.value } : w))} />
          <button type="button" className="w-8 h-8 rounded-lg bg-surface-container-lowest text-on-surface-variant border border-surface-container-highest" onClick={() => setList(list.filter((_, i) => i !== index))}>✕</button>
        </div>
      ))}
      <button type="button" className="self-start px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => setList([...list, { days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '20:00' }])}>+ Fenster</button>
    </div>
  );

  return (
    <div className="bg-surface-container-lowest rounded-xl p-space-lg shadow-bb-card-lg flex flex-col justify-between">
      <div>
        {/* Profile Header */}
        <div className="flex items-start justify-between gap-space-md mb-space-md">
          <div className="flex items-center gap-space-md">
            <div className="relative">
              <div className="w-16 h-16 rounded-2xl bg-primary-container/20 flex items-center justify-center text-[30px] overflow-hidden shadow-inner">
                <AvatarFace value={child.avatar} fallback={child.displayName.slice(0, 1)} />
              </div>
              <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-surface-container-lowest flex items-center justify-center shadow">
                <span className={`w-3 h-3 rounded-full ${paused ? 'bg-tertiary' : child.online ? 'bg-primary-container animate-pulse' : 'bg-surface-container-highest'}`} />
              </span>
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="font-headline-md text-headline-md text-on-surface">{child.displayName}</h2>
                <span className="font-mono-sm text-mono-sm px-2 py-0.5 rounded-full bg-surface-container text-on-surface-variant font-bold">{child.grade}. Klasse</span>
              </div>
              <p className="font-body-sm text-body-sm text-on-surface-variant">Konto: @{child.username}</p>
            </div>
          </div>
          {paused ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-tertiary-fixed text-on-tertiary-fixed font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-tertiary" /> Ruhemodus
            </span>
          ) : child.voiceRoom ? (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-primary-container/15 text-primary font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-primary-container animate-pulse" /> Im Voice: {child.voiceRoom}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-surface-container-low text-on-surface-variant font-label-md text-label-md">
              <span className="w-2.5 h-2.5 rounded-full bg-surface-container-highest" /> {child.online ? 'Online' : 'Offline'}
            </span>
          )}
        </div>

        {/* Session / Status Box */}
        <div className="bg-surface-container-low rounded-xl p-space-md mb-space-md">
          <div className="flex items-center justify-between mb-space-xs font-label-sm text-label-sm">
            <span className="text-on-surface-variant uppercase tracking-wider">{paused ? 'Status & Gerät' : 'Aktuelle Base-Session'}</span>
            <span className={paused || !child.online ? 'text-outline font-mono-sm text-mono-sm' : 'text-primary font-mono-sm text-mono-sm'}>{paused ? 'Ruhemodus aktiv' : child.online ? 'verbunden' : 'zuletzt gesehen'}</span>
          </div>
          <p className="font-body-sm text-body-sm text-on-surface">
            {paused
              ? 'Chat & Voice sind durch die Eltern-Pause gesperrt.'
              : child.voiceRoom
                ? <span>Im Voice-Raum <strong className="font-bold">{child.voiceRoom}</strong> — nur freigegebene Buddies dabei.</span>
                : child.online
                  ? <span>Aktiv — {child.friendCount} bestätigte {child.friendCount === 1 ? 'Buddy' : 'Buddies'}.</span>
                  : <span>Client ist offline. Zeitregeln gelten automatisch beim nächsten Start.</span>}
          </p>
        </div>

        {/* Time Budget Meter */}
        <div className="bg-surface-container-lowest p-space-md rounded-xl shadow-sm mb-space-md border border-surface-container-highest/50">
          <div className="flex items-center justify-between mb-space-xs">
            <span className="font-label-md text-label-md text-on-surface">Tägliches Zeitbudget</span>
            <span className={`font-mono-md text-mono-md font-bold ${pct >= 100 ? 'text-tertiary' : 'text-primary'}`}>{Math.round(child.usedSeconds / 60)}m / {child.rules.dailyMinutes}m{child.bonusSecondsToday > 0 ? ` + ${Math.round(child.bonusSecondsToday / 60)}m Bonus` : ''}</span>
          </div>
          <div className="w-full h-3 rounded-full bg-surface-container overflow-hidden p-0.5">
            <div className={`h-full rounded-full transition-all duration-500 ${pct >= 100 ? 'bg-tertiary' : 'bg-primary-container'}`} style={{ width: `${pct}%` }} />
          </div>
          <div className="flex items-center justify-between mt-2 font-body-sm text-body-sm text-on-surface-variant">
            <span>Noch <strong className="text-on-surface font-mono-sm text-mono-sm">{remaining} Minuten</strong> verfügbar</span>
            <span>Bonus heute: <strong className="text-on-surface font-mono-sm text-mono-sm">{Math.round(child.bonusSecondsToday / 60)} Min</strong></span>
          </div>
        </div>

        {/* Security Rules Chips */}
        <div className="mb-space-md">
          <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline block mb-space-xs">Aktive Sicherheitsregeln</span>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">schedule</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">App-Fenster</span>
                <span className="font-mono-sm text-mono-sm text-primary">{windowText}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">mic</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">PTT-Pflicht</span>
                <span className="font-mono-sm text-mono-sm text-primary">{pttRequired ? 'Aktiv' : 'Aus'}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">person_off</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">Fremde Anfragen</span>
                <span className="font-mono-sm text-mono-sm text-primary">{blockStrangers ? 'Blockiert' : 'Erlaubt'}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">meeting_room</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">Voice</span>
                <span className="font-mono-sm text-mono-sm text-primary">{dmVoiceOnly ? 'Nur 1:1' : 'Räume erlaubt'}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">visibility</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">Chat-Filter</span>
                <span className="font-mono-sm text-mono-sm text-primary">{chatFilter === 'aus' ? 'Aus' : chatFilter === 'normal' ? 'Normal' : 'Streng'}</span>
              </div>
            </div>
            <div className="p-2.5 rounded-lg bg-surface-container-low flex items-center gap-2">
              <span className="material-symbols-outlined text-primary text-[18px]">lock_clock</span>
              <div className="flex flex-col">
                <span className="font-label-sm text-label-sm text-on-surface leading-tight">Chat/Voice-Fenster</span>
                <span className="font-mono-sm text-mono-sm text-primary">{chatOverride || voiceOverride ? 'Eigene' : 'Wie App'}</span>
              </div>
            </div>
          </div>
        </div>

        {open && (
          <div className="flex flex-col gap-3 bg-surface-container-low rounded-xl p-space-md mb-space-md">
            <div className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Regeln anpassen</div>
            <label className="bb-label">Avatar
              <AvatarSelect value={child.avatar} onSelect={(avatar) => void run(() => patch(`/parent/children/${child.id}/avatar`, { avatar }))} />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="bb-label">Minuten pro Tag<input className="bb-input" type="number" min={1} max={1440} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
              <label className="bb-label">Klassenstufe
                <select className="bb-input" value={grade} onChange={(e) => setGrade(Number(e.target.value))}>
                  {Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}. Klasse</option>)}
                </select>
              </label>
            </div>
            <div>
              <span className="bb-label">App-Fenster (gilt für alles)</span>
              {windowEditor(windows, setWindows)}
              <button
                type="button"
                className="mt-2 px-3 py-2 rounded-xl bg-tertiary-fixed/60 text-on-tertiary-fixed font-label-sm text-label-sm hover:bg-tertiary-fixed transition-all"
                onClick={() => setWindows([
                  { days: [1, 2, 3, 4, 5], start: '15:00', end: '19:30' },
                  { days: [6, 0], start: '10:00', end: '12:30' },
                  { days: [6, 0], start: '14:00', end: '20:00' },
                ])}
              >
                Wochenend-Mittagspause einplanen
              </button>
            </div>
            <div>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant mb-1.5">
                <input type="checkbox" checked={chatOverride} onChange={(e) => setChatOverride(e.target.checked)} /> Eigene Chat-Fenster (sonst wie App)
              </label>
              {chatOverride && windowEditor(chatWindows, setChatWindows)}
            </div>
            <div>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant mb-1.5">
                <input type="checkbox" checked={voiceOverride} onChange={(e) => setVoiceOverride(e.target.checked)} /> Eigene Voice-Fenster (sonst wie App)
              </label>
              {voiceOverride && windowEditor(voiceWindows, setVoiceWindows)}
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input type="checkbox" checked={pttRequired} onChange={(e) => setPttRequired(e.target.checked)} /> Push-to-Talk-Pflicht</label>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input type="checkbox" checked={blockStrangers} onChange={(e) => setBlockStrangers(e.target.checked)} /> Fremde Anfragen blockieren</label>
              <label className="flex items-center gap-2 font-label-sm text-label-sm text-on-surface-variant"><input type="checkbox" checked={dmVoiceOnly} onChange={(e) => setDmVoiceOnly(e.target.checked)} /> Nur 1:1 Voice</label>
              <label className="bb-label max-w-xs">Chat-Filter
                <select className="bb-input" value={chatFilter} onChange={(e) => setChatFilter(e.target.value as typeof chatFilter)}>
                  <option value="aus">Aus</option>
                  <option value="normal">Normal (Wörter ersetzen)</option>
                  <option value="streng">Streng (blockieren)</option>
                </select>
              </label>
            </div>
            <button type="button" className="self-start inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-primary text-on-primary font-label-md text-label-md shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#003f38]" onClick={saveAll}>
              Zeitregeln speichern
            </button>

            {/* Bonus + PIN */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-surface-container-highest">
              <div className="flex flex-col gap-2">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Bonuszeit</span>
                <div className="flex gap-2">
                  <input className="bb-input w-24" type="number" min={5} max={120} step={5} value={bonusMinutes} onChange={(e) => setBonusMinutes(Number(e.target.value))} />
                  <button type="button" disabled={busy} className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-tertiary-container text-on-tertiary-container font-label-md text-label-md shadow-[0_3px_0_#5b4300] hover:bg-tertiary-fixed transition-all active:translate-y-[2px]" onClick={() => void run(() => post(`/parent/children/${child.id}/bonus`, { minutes: bonusMinutes }))}>
                    <span className="material-symbols-outlined text-[18px]">more_time</span> Schenken
                  </button>
                </div>
                <p className="font-body-sm text-body-sm text-on-surface-variant">Kind kann selbst Aufgaben lösen (Mathe/Deutsch/Englisch, +5 Min, max. 30 Min/Tag).</p>
              </div>
              <div className="flex flex-col gap-2">
                <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">PIN ändern</span>
                <div className="flex gap-2">
                  <input className="bb-input flex-1" value={newPin} onChange={(e) => setNewPin(e.target.value)} pattern="\d{4,10}" placeholder="Neue PIN (4–10 Ziffern)" />
                  <button type="button" disabled={newPin.length < 4 || newPin.length > 10} className="px-3.5 py-2 rounded-xl bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-high transition-all disabled:opacity-50" onClick={() => void run(async () => { await patch(`/parent/children/${child.id}/pin`, { pin: newPin }); setNewPin(''); })}>
                    Speichern
                  </button>
                </div>
              </div>
            </div>

            {/* Geräte-Kopplung */}
            <div className="flex flex-col gap-2 pt-3 border-t border-surface-container-highest">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-primary">Geräte-Kopplung</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant">
                Dein Kind gibt diesen Code im Client unter „Mit Eltern-Code verbinden“ ein.
              </p>
              <div className="flex items-center gap-3 bg-primary-container/10 border border-primary-container/25 rounded-xl px-4 py-3">
                <span className="font-mono-md text-[26px] font-bold tracking-[0.32em] text-primary">{pairing?.code ?? '······'}</span>
                <span className="font-label-sm text-label-sm text-on-surface-variant">
                  {pairing ? `gültig noch ${Math.floor(pairingLeft / 60)}:${String(pairingLeft % 60).padStart(2, '0')} Min` : 'Code wird geladen …'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="px-3 py-2 rounded-xl bg-surface-container text-on-surface font-label-sm text-label-sm hover:bg-surface-container-high transition-all"
                  onClick={() => void (async () => {
                    const res = await post<PairingCodeView>(`/parent/children/${child.id}/pairing-code`, { notify: false });
                    setPairing(res);
                    setPairingLeft(Math.max(0, Math.round((res.expiresAt - Date.now()) / 1000)));
                  })()}
                >
                  Neuen Code erzeugen
                </button>
                <span className="font-body-sm text-body-sm text-outline">Wird automatisch alle 15 Minuten erneuert · einmalig verwendbar</span>
              </div>
            </div>

            {/* Devices */}
            <div className="flex flex-col gap-2 pt-2 border-t border-surface-container-highest">
              <span className="font-label-sm text-label-sm uppercase tracking-wider text-outline">Bestätigte Geräte</span>
              {devices.length === 0 && <p className="font-body-sm text-body-sm text-on-surface-variant">Noch keine bestätigten Geräte.</p>}
              {devices.map((device) => (
                <div key={device.id} className="flex items-center justify-between gap-2">
                  <div>
                    <p className="font-label-md text-label-md text-on-surface">{device.label || 'Gerät'}</p>
                    <p className="font-body-sm text-body-sm text-on-surface-variant">Zuletzt: {new Date(device.lastSeenAt).toLocaleString()}</p>
                  </div>
                  <button type="button" className="px-3 py-2 rounded-xl bg-surface-container text-on-surface-variant font-label-sm text-label-sm hover:bg-surface-container-high transition-all" onClick={() => void run(async () => { await del(`/parent/devices/${device.id}`); await loadDevices(); })}>Entfernen</button>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Quick Action Buttons Row */}
      <div className="pt-space-md flex flex-wrap items-center gap-2">
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-primary text-on-primary font-label-md text-label-md shadow-[0_3px_0_#003f38] hover:bg-primary-container transition-all active:translate-y-[2px] active:shadow-[0_1px_0_#003f38]" onClick={() => void run(() => post(`/parent/children/${child.id}/bonus`, { minutes: 15 }))}>
          <span className="material-symbols-outlined text-[18px]">more_time</span>
          <span>+15 Min Bonuszeit</span>
        </button>
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => setOpen(true)}>
          <span className="material-symbols-outlined text-[18px]">phonelink_lock</span>
          <span>Gerät koppeln</span>
        </button>
        <button type="button" className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-container-low text-on-surface font-label-md text-label-md hover:bg-surface-container transition-all" onClick={() => setOpen(!open)}>
          <span className="material-symbols-outlined text-[18px]">settings</span>
          <span>{open ? 'Fertig' : 'Regeln anpassen'}</span>
        </button>
        <button type="button" className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl font-label-md text-label-md transition-all ${paused ? 'bg-tertiary-fixed text-on-tertiary-fixed hover:bg-tertiary-fixed-dim' : 'bg-secondary-fixed text-on-secondary-fixed-variant hover:bg-secondary-fixed-dim'}`} onClick={() => void run(() => post(`/parent/children/${child.id}/pause`, { paused: !paused }))}>
          <span className="material-symbols-outlined text-[18px]">{paused ? 'play_circle' : 'pause'}</span>
          <span>{paused ? 'Fortsetzen' : `${child.displayName} pausieren`}</span>
        </button>
      </div>
    </div>
  );
}
