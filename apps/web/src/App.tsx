import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AuditEntryView, ChildProfile, FriendshipView, PublicAccount, RoomView, TimeWindow, TrustedDeviceView } from '@kidsplace/shared';
import { api, del, formatSeconds, post, put, patch } from './api';
import { AVATARS } from '@kidsplace/shared';
import { Landing } from './Landing';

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

export function App() {
  const [account, setAccount] = useState<PublicAccount | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [error, setError] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [showLanding, setShowLanding] = useState(true);
  const [familyName, setFamilyName] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [newChild, setNewChild] = useState({ displayName: '', username: '', pin: '', avatar: '🦊' });
  const [newRoom, setNewRoom] = useState('');
  const [newRoomType, setNewRoomType] = useState<'text' | 'voice'>('text');
  const [busy, setBusy] = useState(false);
  const [deviceCounts, setDeviceCounts] = useState<Record<string, number>>({});
  const [auditEntries, setAuditEntries] = useState<AuditEntryView[]>([]);

  const load = useCallback(async () => {
    try {
      const me = await api<{ account: PublicAccount }>('/auth/me');
      setAccount(me.account);
      setOverview(await api<Overview>('/parent/overview'));
      setError('');
    } catch {
      setAccount(null);
      setOverview(null);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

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

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await load();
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

  const loadAudit = useCallback(async () => {
    try {
      const res = await api<{ entries: AuditEntryView[] }>('/parent/audit');
      setAuditEntries(res.entries);
    } catch {
      /* Audit optional */
    }
  }, []);

  useEffect(() => { if (account) void loadAudit(); }, [account, loadAudit]);

  if (!account && showLanding) {
    return (
      <Landing
        onParent={() => { setShowLanding(false); setAuthMode('register'); }}
        onKids={() => { window.location.href = (import.meta.env.VITE_CLIENT_URL as string | undefined) ?? 'https://buddy-base.de/kids#download'; }}
      />
    );
  }

  if (!account) {
    return (
      <div className="login-page">
        <form className="card" onSubmit={(event: FormEvent) => {
          event.preventDefault();
          void run(async () => {
            const result = authMode === 'register'
              ? await post<{ account: PublicAccount }>('/auth/register-adult', { email, password, displayName, familyName })
              : await post<{ account: PublicAccount }>('/auth/login', { kind: 'adult', email, password });
            setAccount(result.account);
            await load();
          });
        }}>
          <h1>BuddyBase</h1>
          <p className="muted">{authMode === 'register' ? 'Elternkonto erstellen' : 'Eltern-Dashboard'}</p>
          <div className="tabs">
            <button type="button" className={authMode === 'login' ? 'active' : ''} onClick={() => setAuthMode('login')}>Anmelden</button>
            <button type="button" className={authMode === 'register' ? 'active' : ''} onClick={() => setAuthMode('register')}>Eltern registrieren</button>
          </div>
          {error && <div className="alert">{error}</div>}
          {authMode === 'register' && (
            <>
              <label>Name der Familie<input value={familyName} onChange={(e) => setFamilyName(e.target.value)} required minLength={2} /></label>
              <label>Dein Name<input value={displayName} onChange={(e) => setDisplayName(e.target.value)} required minLength={2} /></label>
            </>
          )}
          <label>E-Mail<input type="email" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
          <label>Passwort<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} /></label>
          <button type="submit" disabled={busy}>{authMode === 'register' ? 'Familie erstellen' : 'Anmelden'}</button>
        </form>
      </div>
    );
  }

  const children = overview?.children ?? [];
  const pending = (overview?.friendships ?? []).filter((friendship) => friendship.status !== 'approved');
  const onlineCount = children.filter((child) => child.online).length;
  const deviceTotal = Object.values(deviceCounts).reduce((sum, count) => sum + count, 0);
  const windowCount = children.reduce((sum, child) => sum + child.rules.windows.length, 0);
  const familyPaused = children.length > 0 && children.every((child) => child.rules.pausedUntil !== null);

  return (
    <div className="portal">
      <aside className="portal-sidebar">
        <div className="ps-brand">
          <div className="ps-logo">🛡</div>
          <div className="ps-brand-meta">
            <span className="ps-brand-name">BuddyBase</span>
            <span className="ps-brand-sub">ELTERN-PORTAL</span>
          </div>
        </div>
        <div className="ps-groups">
          <p className="ps-label">Verwaltung &amp; Schutz</p>
          <nav>
            <a href="#kpi" className="ps-link">▦ Familien-Übersicht</a>
            <a href="#freigaben" className="ps-link">✓ Freundschafts-Freigaben{pending.length > 0 && <span className="ps-badge coral">{pending.length} Neu</span>}</a>
            <a href="#zeit" className="ps-link">⏱ Zeitlimits &amp; Regeln</a>
            <a href="#geraete" className="ps-link">🔒 Geräte &amp; Sicherheit</a>
          </nav>
          <p className="ps-label">System &amp; Konto</p>
          <nav>
            <a href="#raeume" className="ps-link"># Räume &amp; Warteräume</a>
            <a href="#konto" className="ps-link">⚙ Konto-Einstellungen</a>
          </nav>
        </div>
        <div className="ps-guarantee">
          <div className="ps-guarantee-head">🛡 Kinderschutz-Garantie</div>
          <p>Ende-zu-Ende geschützt: Keine Einsicht in Chat-Verläufe oder private Audiodaten. 100% datensparsam &amp; werbefrei.</p>
          <div className="ps-guarantee-foot"><span>DSGVO Hosted</span><span className="teal">Zero-Telemetry</span></div>
        </div>
      </aside>

      <div className="portal-main">
        <header className="portal-header">
          <div className="ph-left">
            <span className="ph-pill"><i className="dot teal" /> {window.location.host} (SSL)</span>
            <span className="ph-family">👨‍👩‍👧 {children.length} {children.length === 1 ? 'Kind' : 'Kinder'}{children.length > 0 && `: ${children.map((child) => child.displayName).join(' & ')}`}</span>
          </div>
          <div className="ph-right">
            <div className="ph-user">
              <div className="ph-user-meta">
                <strong>{overview?.parent.displayName ?? account.displayName}</strong>
                <span>Admin-Elternteil</span>
              </div>
              <div className="ph-avatar">{(overview?.parent.displayName ?? account.displayName).slice(0, 1)}</div>
              <button title="Abmelden" onClick={() => void run(() => post('/auth/logout')).then(() => setAccount(null))}>⏻</button>
            </div>
          </div>
        </header>

        <main className="portal-content">
          {error && <div className="alert">{error}</div>}

          <section className="welcome-banner" id="top">
            <div className="wb-badges">
              <span className="wb-badge">🛡 Sicherheitsstatus: Aktiv &amp; Isoliert</span>
              <span className="wb-badge teal"><i className="dot teal pulse" /> Server: {window.location.host}</span>
            </div>
            <h1>Willkommen im BuddyBase Eltern-Portal, {overview?.parent.displayName ?? account.displayName}</h1>
            <p>Verwalte Zeitbudgets, verifiziere Freundschaftsanfragen und kontrolliere autorisierte Geräte {children.length > 0 && `für ${children.map((child) => child.displayName).join(' & ')} `}zentral im Browser.</p>
            <div className="wb-chip"><span className="teal">🔒</span> <strong>Datenschutz-Garantie:</strong> Keine Einsicht in private Text- oder Sprachinhalte. Ende-zu-Ende gesichert.</div>
            <div className="wb-actions">
              <button type="button" onClick={() => document.getElementById('kind-hinzufuegen')?.scrollIntoView({ behavior: 'smooth' })}>＋ Weiteres Kind hinzufügen</button>
              <button
                type="button"
                className={familyPaused ? 'pause-active' : 'danger'}
                disabled={children.length === 0}
                onClick={() => { if (window.confirm(familyPaused ? 'Pause für ALLE Kinder aufheben?' : 'Sprach- und Chatzugriff für ALLE Kinder jetzt sofort pausieren?')) void run(() => post('/parent/family-pause', { paused: !familyPaused })); }}
              >
                {familyPaused ? '▶ Familie fortsetzen' : '⏸ Familien-Sofortpause'}
              </button>
            </div>
          </section>

          <section className="kpi-grid" id="kpi">
            <div className="kpi-card">
              <div className="kpi-top"><span className="kpi-label">Kinderprofile</span><span className="kpi-ico">👥</span></div>
              <div className="kpi-value">{children.length} {children.length === 1 ? 'Profil' : 'Profile'} <span className="kpi-tag teal"><i className="dot teal" /> {onlineCount} aktiv</span></div>
              <p className="kpi-sub">{children.map((child) => child.displayName).join(' & ') || 'Noch keine Kinderprofile'}</p>
              <div className="kpi-foot"><span>Aktiv online</span><span>{onlineCount}</span></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-top"><span className="kpi-label">Freigaben</span><span className="kpi-ico coral">✓</span></div>
              <div className="kpi-value coral">{pending.length} {pending.length === 1 ? 'Prüfung' : 'Prüfungen'}</div>
              <p className="kpi-sub">{pending.map((friendship) => friendship.peer.displayName).join(', ') || 'Keine offenen Anfragen'}</p>
              <div className="kpi-foot"><a href="#freigaben">Jetzt prüfen →</a></div>
            </div>
            <div className="kpi-card">
              <div className="kpi-top"><span className="kpi-label">Heutige Spielzeit</span><span className="kpi-ico amber">⏱</span></div>
              <div className="kpi-bars">
                {children.slice(0, 2).map((child) => {
                  const pct = Math.min(100, Math.round((child.usedSeconds / Math.max(1, child.rules.dailyMinutes * 60)) * 100));
                  return (
                    <div key={child.id}>
                      <div className="kpi-bar-head"><span>{child.displayName}</span><span className="mono">{Math.round(child.usedSeconds / 60)} / {child.rules.dailyMinutes} Min</span></div>
                      <div className="meter"><div style={{ width: `${pct}%` }} /></div>
                    </div>
                  );
                })}
                {children.length === 0 && <p className="kpi-sub">Keine Daten</p>}
              </div>
              <div className="kpi-foot"><span>Zeitfenster</span><span>{windowCount} aktiv</span></div>
            </div>
            <div className="kpi-card" id="geraete">
              <div className="kpi-top"><span className="kpi-label">Geräte-Sicherheit</span><span className="kpi-ico">💻</span></div>
              <div className="kpi-value">{deviceTotal} {deviceTotal === 1 ? 'Gerät' : 'Geräte'} <span className="kpi-tag teal">PIN-Login</span></div>
              <p className="kpi-sub">Neue Geräte benötigen einen E-Mail-Code der Eltern.</p>
              <div className="kpi-foot"><span>Geräte-Kopplung</span><span className="teal">Eingeschaltet</span></div>
            </div>
          </section>

          <section className="kids-grid" id="zeit">
            {children.map((child) => (
              <ChildCard key={child.id} child={child} run={run} />
            ))}
            {children.length === 0 && (
              <div className="panel">
                <h3>Noch keine Kinderprofile</h3>
                <p className="muted">Lege unten dein erstes Kinderprofil an — danach kann sich dein Kind im Kids-Client mit Benutzername + PIN anmelden.</p>
              </div>
            )}
          </section>

          <div className="two-col">
            <section className="panel" id="freigaben">
              <h3>Freundschafts-Freigaben</h3>
              {pending.map((friendship) => (
                <div className="friend-row" key={friendship.id}>
                  <div>
                    <strong>{friendship.peer.displayName}</strong>
                    <div className="muted">Kind: {friendship.childApproved ? '✓' : '…'} · Eltern: {friendship.parentApproved ? '✓' : '…'} · {friendship.status}</div>
                  </div>
                  <div className="row-actions">
                    <button disabled={busy} onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/approve`))}>Freigeben</button>
                    <button className="secondary" disabled={busy} onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/reject`))}>Ablehnen</button>
                  </div>
                </div>
              ))}
              {pending.length === 0 && <p className="muted">Keine offenen Anfragen. Neue Anfragen erscheinen hier, sobald beide Kinder zugestimmt haben.</p>}
            </section>

            <section className="panel" id="kind-hinzufuegen">
              <h3>Kind hinzufügen</h3>
              <form className="stack" onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void run(() => post('/parent/children', newChild));
                setNewChild({ displayName: '', username: '', pin: '', avatar: '🦊' });
              }}>
                <label>Name<input value={newChild.displayName} onChange={(e) => setNewChild({ ...newChild, displayName: e.target.value })} required /></label>
                <label>Benutzername<input value={newChild.username} onChange={(e) => setNewChild({ ...newChild, username: e.target.value })} required /></label>
                <label>PIN<input value={newChild.pin} onChange={(e) => setNewChild({ ...newChild, pin: e.target.value })} required pattern="\d{4,10}" /></label>
                <label>Avatar
                  <div className="avatar-picker" role="radiogroup" aria-label="Avatar auswählen">
                    {AVATARS.map((a) => (
                      <button key={a} type="button" className={newChild.avatar === a ? 'avatar-option active' : 'avatar-option'} onClick={() => setNewChild({ ...newChild, avatar: a })} aria-label={`Avatar ${a}`}>{a}</button>
                    ))}
                  </div>
                </label>
                <button type="submit" disabled={busy}>Kind anlegen</button>
              </form>
            </section>
          </div>

          <div className="two-col">
            <section className="panel" id="raeume">
              <h3>Räume &amp; Warteräume</h3>
              {overview?.rooms.map((room) => (
                <div className="room-row" key={room.id}>
                  <strong>{room.type === 'voice' ? '🔊' : '#'} {room.name}</strong>
                  <span className="muted">{room.type} · {room.memberCount} Mitglieder</span>
                </div>
              ))}
              <form className="stack" onSubmit={(event: FormEvent) => {
                event.preventDefault();
                void run(() => post('/rooms', { name: newRoom, type: newRoomType }));
                setNewRoom('');
              }}>
                <label>Neuer Raum<input value={newRoom} onChange={(e) => setNewRoom(e.target.value)} required /></label>
                <label>Typ
                  <select value={newRoomType} onChange={(e) => setNewRoomType(e.target.value as 'text' | 'voice')}>
                    <option value="text">Text</option>
                    <option value="voice">Voice</option>
                  </select>
                </label>
                <button type="submit" disabled={busy}>Raum erstellen</button>
              </form>
            </section>

            <section className="panel audit-panel" id="audit">
              <h3>🕘 Kürzliche Aktivitäten</h3>
              {auditEntries.map((entry) => (
                <div className="audit-row" key={entry.id}>
                  <span className={`audit-ico ${entry.action.includes('paused') ? 'coral' : entry.action.includes('bonus') ? 'amber' : ''}`}>
                    {entry.action.includes('friendship') ? '🤝' : entry.action.includes('rules') ? '⏱' : entry.action.includes('bonus') ? '🎁' : entry.action.includes('device') ? '🔒' : entry.action.includes('paused') || entry.action.includes('family') ? '⏸' : entry.action.includes('pin') ? '🔑' : entry.action.includes('grade') ? '🎓' : '•'}
                  </span>
                  <div className="audit-meta">
                    <strong>{AUDIT_LABELS[entry.action] ?? entry.action}</strong>
                    <span className="muted">{entry.actor} · {entry.target}</span>
                  </div>
                  <span className="mono audit-time">{new Date(entry.createdAt).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</span>
                </div>
              ))}
              {auditEntries.length === 0 && <p className="muted">Noch keine Aktivitäten. Aktionen wie Freigaben, Regeländerungen und Bonus erscheinen hier revisionssicher.</p>}
            </section>

            <section className="panel trust-panel" id="konto">
              <h3>Privatsphäre &amp; Vertrauen</h3>
              <p className="muted">BuddyBase nutzt serverseitige Sicherheitsregeln, um unerwünschte Kontakte zu unterbinden — ohne dass du private Chats oder Sprachnachrichten einsehen musst.</p>
              <div className="trust-row"><span className="teal">✓</span><div><strong>Zero-Knowledge Sprachräume</strong><span>Voice läuft verschlüsselt und wird nicht gespeichert.</span></div></div>
              <div className="trust-row"><span className="teal">✓</span><div><strong>Keine Werbetracker, keine Analytics</strong><span>100% werbefrei und konform mit EU-Richtlinien für Minderjährige.</span></div></div>
              <div className="account-actions">
                <button type="button" onClick={() => void load()}>Daten aktualisieren</button>
                <button type="button" className="secondary" onClick={() => void run(() => post('/auth/logout')).then(() => setAccount(null))}>Abmelden</button>
              </div>
            </section>
          </div>
        </main>
      </div>
    </div>
  );
}

function ChildCard({ child, run }: { child: ChildProfile; run: (action: () => Promise<unknown>) => Promise<void> }) {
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
  const paused = child.rules.pausedUntil !== null;

  const loadDevices = useCallback(async () => {
    const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
    setDevices(res.devices);
  }, [child.id]);

  useEffect(() => {
    if (open) void loadDevices().catch(() => {});
  }, [open, loadDevices]);

  const limitSeconds = (child.rules.dailyMinutes * 60) + child.bonusSecondsToday;
  const pct = Math.min(100, Math.round((child.usedSeconds / Math.max(1, limitSeconds)) * 100));
  const remaining = Math.max(0, Math.round((limitSeconds - child.usedSeconds) / 60));
  const windowText = child.rules.windows.length > 0
    ? child.rules.windows.map((w) => `${w.start}–${w.end}`).join(', ')
    : 'keine Fenster gesetzt';
  const featureText = (override: boolean, list: TimeWindow[], label: string) =>
    override && list.length > 0 ? list.map((w) => `${w.start}–${w.end}`).join(', ') : `wie App (${windowText})`;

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

  const togglePause = () => void run(() => post(`/parent/children/${child.id}/pause`, { paused: !paused }));

  const changePin = () => void run(async () => {
    await patch(`/parent/children/${child.id}/pin`, { pin: newPin });
    setNewPin('');
  });

  const grantBonus = () => void run(async () => {
    await post(`/parent/children/${child.id}/bonus`, { minutes: bonusMinutes });
  });

  const windowEditor = (list: TimeWindow[], setList: (value: TimeWindow[]) => void) => (
    <>
      {list.length === 0 && <p className="muted">Kein Fenster gesetzt.</p>}
      {list.map((window, index) => (
        <div className="window" key={index}>
          <div className="days">
            {DAYS.map((label, day) => (
              <button key={day} className={window.days.includes(day) ? 'day active' : 'day'} onClick={() =>
                setList(list.map((w, i) => i === index
                  ? { ...w, days: w.days.includes(day) ? w.days.filter((d) => d !== day) : [...w.days, day] }
                  : w))
              }>{label}</button>
            ))}
          </div>
          <input type="time" value={window.start} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, start: e.target.value } : w))} />
          <input type="time" value={window.end} onChange={(e) => setList(list.map((w, i) => i === index ? { ...w, end: e.target.value } : w))} />
          <button className="secondary" onClick={() => setList(list.filter((_, i) => i !== index))}>✕</button>
        </div>
      ))}
      <button className="secondary" onClick={() => setList([...list, { days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '20:00' }])}>Fenster hinzufügen</button>
    </>
  );

  return (
    <div className="kid-card">
      <div className="kc-head">
        <div className="kc-avatar">{child.avatar || child.displayName.slice(0, 1)}<i className={`dot ${paused ? 'amber' : child.online ? 'teal' : ''}`} /></div>
        <div className="kc-id">
          <h2>{child.displayName} <span className="tag">{child.grade}. Klasse</span></h2>
          <span className="muted mono">@{child.username}</span>
        </div>
        {paused ? (
          <span className="kc-status paused">⏸ Ruhemodus (Eltern-Pause)</span>
        ) : child.voiceRoom ? (
          <span className="kc-status teal">🔊 Im Voice: {child.voiceRoom}</span>
        ) : (
          <span className={`kc-status ${child.online ? 'teal' : ''}`}><i className={`dot ${child.online ? 'teal pulse' : ''}`} /> {child.online ? 'online' : 'offline'}</span>
        )}
      </div>
      <div className="kc-budget">
        <div className="kc-budget-head"><span>Tägliches Zeitbudget</span><span className="mono">{Math.round(child.usedSeconds / 60)}m / {child.rules.dailyMinutes}m{child.bonusSecondsToday > 0 ? ` + ${Math.round(child.bonusSecondsToday / 60)}m Bonus` : ''}</span></div>
        <div className="meter big"><div style={{ width: `${pct}%` }} /></div>
        <div className="kc-budget-foot"><span>Noch <strong>{remaining} Minuten</strong> verfügbar</span><span>Bonus heute: <strong>{Math.round(child.bonusSecondsToday / 60)} Min</strong></span></div>
      </div>
      <div className="kc-rules">
        <div><span className="rule-label">App-Fenster</span><span>{windowText}</span></div>
        <div><span className="rule-label">Chat-Fenster</span><span>{featureText(chatOverride, chatWindows, 'Chat')}</span></div>
        <div><span className="rule-label">Voice-Fenster</span><span>{featureText(voiceOverride, voiceWindows, 'Voice')}</span></div>
        <div><span className="rule-label">Schutz</span><span>{[pttRequired && 'PTT-Pflicht', blockStrangers && 'Fremde Anfragen blockiert', dmVoiceOnly && 'Nur 1:1 Voice', chatFilter !== 'aus' && `Filter: ${chatFilter}`].filter(Boolean).join(' · ') || 'Standard'}</span></div>
      </div>
      {open && (
        <div className="stack">
          <label>Avatar
            <div className="avatar-picker" role="radiogroup" aria-label="Avatar auswählen">
              {AVATARS.map((a) => (
                <button key={a} type="button" className={(child.avatar || '🦊') === a ? 'avatar-option active' : 'avatar-option'} onClick={() => void run(() => patch(`/parent/children/${child.id}/avatar`, { avatar: a }))} aria-label={`Avatar ${a}`}>{a}</button>
              ))}
            </div>
          </label>
          <div className="inline-fields">
            <label>Minuten pro Tag (App gesamt)<input type="number" min={1} max={1440} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
            <label>Klassenstufe (für Lern-Aufgaben)<select value={grade} onChange={(e) => setGrade(Number(e.target.value))}>{Array.from({ length: 13 }, (_, index) => index + 1).map((value) => <option key={value} value={value}>{value}. Klasse</option>)}</select></label>
          </div>
          <label>App-Fenster (gilt für alles)
            {windowEditor(windows, setWindows)}
          </label>
          <label>
            <span className="rule-check"><input type="checkbox" checked={chatOverride} onChange={(e) => setChatOverride(e.target.checked)} /> Eigene Chat-Fenster (sonst wie App)</span>
            {chatOverride && windowEditor(chatWindows, setChatWindows)}
          </label>
          <label>
            <span className="rule-check"><input type="checkbox" checked={voiceOverride} onChange={(e) => setVoiceOverride(e.target.checked)} /> Eigene Voice-Fenster (sonst wie App)</span>
            {voiceOverride && windowEditor(voiceWindows, setVoiceWindows)}
          </label>
          <div className="row-actions">
            <button onClick={saveAll}>Zeitregeln speichern</button>
          </div>
          <div className="policies-box">
            <div className="bonus-head">🛡 Sicherheitsregeln</div>
            <div className="policy-row"><label className="rule-check"><input type="checkbox" checked={pttRequired} onChange={(e) => setPttRequired(e.target.checked)} /> Push-to-Talk-Pflicht (Voice nur mit PTT)</label></div>
            <div className="policy-row"><label className="rule-check"><input type="checkbox" checked={blockStrangers} onChange={(e) => setBlockStrangers(e.target.checked)} /> Fremde Anfragen blockieren (nur das Kind sendet Anfragen)</label></div>
            <div className="policy-row"><label className="rule-check"><input type="checkbox" checked={dmVoiceOnly} onChange={(e) => setDmVoiceOnly(e.target.checked)} /> Nur 1:1 Voice (keine Gruppen-Voice-Räume)</label></div>
            <div className="policy-row filter-select">
              <span>Chat-Filter:</span>
              <select value={chatFilter} onChange={(e) => setChatFilter(e.target.value as typeof chatFilter)}>
                <option value="aus">Aus</option>
                <option value="normal">Normal (Wörter ersetzen)</option>
                <option value="streng">Streng (Nachricht blockieren)</option>
              </select>
            </div>
            <p className="muted">Alle Regeln werden serverseitig erzwungen — der Client kann sie nicht umgehen.</p>
          </div>
          <div className="bonus-box">
            <div className="bonus-head">🎁 Bonuszeit (heute: {Math.round(child.bonusSecondsToday / 60)} Min)</div>
            <div className="inline-fields">
              <label>Minuten<input type="number" min={5} max={120} step={5} value={bonusMinutes} onChange={(e) => setBonusMinutes(Number(e.target.value))} /></label>
              <button onClick={grantBonus}>Bonuszeit schenken</button>
            </div>
            <p className="muted">Bonus wird zum heutigen Budget addiert. Dein Kind kann zusätzlich selbst Aufgaben lösen (Mathe, Deutsch, Englisch — je nach Klassenstufe) und bekommt +5 Min pro gelöster Aufgabe (max. 30 Min/Tag).</p>
          </div>
          <div className="bonus-box pin-box">
            <div className="bonus-head">🔑 Kinder-PIN ändern</div>
            <div className="inline-fields">
              <label>Neue PIN (4–10 Ziffern)<input value={newPin} onChange={(e) => setNewPin(e.target.value)} pattern="\d{4,10}" placeholder="aktuelle PIN bleibt, bis gespeichert" /></label>
              <button className="secondary" disabled={newPin.length < 4 || newPin.length > 10} onClick={changePin}>PIN ändern</button>
            </div>
          </div>

          <div className="stack">
            <h4>Bestätigte Geräte</h4>
            <p className="muted">Neue Geräte müssen per E-Mail-Code bestätigt werden, bevor sich das Kind anmelden kann.</p>
            {devices.length === 0 && <p className="muted">Noch keine bestätigten Geräte.</p>}
            {devices.map((d) => (
              <div key={d.id} className="device-row">
                <div>
                  <strong>{d.label || 'Gerät'}</strong>
                  <div className="muted">Zuletzt: {new Date(d.lastSeenAt).toLocaleString()}</div>
                </div>
                <button className="secondary" onClick={() => void run(async () => { await del(`/parent/devices/${d.id}`); await loadDevices(); })}>Entfernen</button>
              </div>
            ))}
          </div>
        </div>
      )}
      <div className="kc-actions">
        <button onClick={() => setOpen(!open)}>{open ? 'Schließen' : 'Verwalten'}</button>
        <button className={paused ? '' : 'danger'} onClick={togglePause}>{paused ? '▶ Fortsetzen' : '⏸ Pausieren'}</button>
        <span className="muted">{formatSeconds(child.usedSeconds)} heute</span>
      </div>
    </div>
  );
}
