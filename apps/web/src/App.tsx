import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { ChildProfile, FriendshipView, PublicAccount, RoomView, TimeWindow, TrustedDeviceView } from '@kidsplace/shared';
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

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      await load();
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Aktion fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <div className="layout">
      <header>
        <div>
          <h1>Eltern-Dashboard</h1>
          <p className="muted">{overview?.parent.displayName} · {account.username}</p>
        </div>
        <div className="header-actions">
          <button onClick={() => void load()}>Aktualisieren</button>
          <button onClick={() => void run(() => post('/auth/logout')).then(() => setAccount(null))}>Abmelden</button>
        </div>
      </header>

      {error && <div className="alert">{error}</div>}

      {overview && overview.children.length === 0 && (
        <section className="card setup-guide">
          <h2>Willkommen bei BuddyBase! So startest du</h2>
          <ol className="setup-steps">
            <li><strong>Kind anlegen:</strong> Erstelle unten ein Kinderprofil mit Name, Benutzername, PIN und Avatar.</li>
            <li><strong>Zeitlimits setzen:</strong> Lege tägliche Minuten und erlaubte Zeitfenster fest.</li>
            <li><strong>Kind meldet sich an:</strong> Im Kids-Client mit Benutzername + PIN. Dort kann es seinen Avatar wählen.</li>
            <li><strong>Freunde sicher hinzufügen:</strong> Anfrage stellen → Kind bestätigt → beide Eltern geben frei. Erst dann Chat &amp; Voice.</li>
          </ol>
          <p className="muted">Du siehst hier keine Chat-Inhalte deiner Kinder. Du steuerst nur Regeln und Freigaben.</p>
        </section>
      )}

      <div className="grid">
        <section className="card">
          <h2>Kinderprofile</h2>
          {overview?.children.map((child) => (
            <ChildCard key={child.id} child={child} run={run} />
          ))}
          <form className="stack" onSubmit={(event: FormEvent) => {
            event.preventDefault();
            void run(() => post('/parent/children', newChild));
            setNewChild({ displayName: '', username: '', pin: '', avatar: '🦊' });
          }}>
            <h3>Kind hinzufügen</h3>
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

        <section className="card">
          <h2>Freundschaftsanfragen</h2>
          {overview?.friendships.filter((friendship) => friendship.status !== 'approved').map((friendship) => (
            <div className="friend-row" key={friendship.id}>
              <div>
                <strong>{friendship.peer.displayName}</strong>
                <div className="muted">
                  Kind: {friendship.childApproved ? '✓' : '…'} · Eltern: {friendship.parentApproved ? '✓' : '…'} · {friendship.status}
                </div>
              </div>
              <div className="row-actions">
                <button disabled={busy} onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/approve`))}>Freigeben</button>
                <button disabled={busy} onClick={() => void run(() => post(`/parent/friendships/${friendship.id}/reject`))}>Ablehnen</button>
              </div>
            </div>
          ))}
          {!overview?.friendships.some((friendship) => friendship.status !== 'approved') && <p className="muted">Keine offenen Anfragen.</p>}
        </section>

        <section className="card">
          <h2>Räume & Warteräume</h2>
          {overview?.rooms.map((room) => (
            <div className="room-row" key={room.id}>
              <strong>#{room.name}</strong>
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
      </div>
    </div>
  );
}

function ChildCard({ child, run }: { child: ChildProfile; run: (action: () => Promise<unknown>) => Promise<void> }) {
  const [minutes, setMinutes] = useState(child.rules.dailyMinutes);
  const [windows, setWindows] = useState<TimeWindow[]>(child.rules.windows);
  const [open, setOpen] = useState(false);
  const [devices, setDevices] = useState<TrustedDeviceView[]>([]);

  const loadDevices = useCallback(async () => {
    const res = await api<{ devices: TrustedDeviceView[] }>(`/parent/children/${child.id}/devices`);
    setDevices(res.devices);
  }, [child.id]);

  useEffect(() => {
    if (open) void loadDevices().catch(() => {});
  }, [open, loadDevices]);

  return (
    <div className="child-card">
      <div className="child-head">
        <div className="avatar avatar-emoji">{child.avatar || child.displayName.slice(0, 1)}</div>
        <div>
          <strong>{child.displayName}</strong>
          <div className="muted">@{child.username} · {child.online ? 'online' : 'offline'} · {formatSeconds(child.usedSeconds)} heute</div>
        </div>
        <button onClick={() => setOpen(!open)}>{open ? 'Schließen' : 'Verwalten'}</button>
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
          <label>Minuten pro Tag<input type="number" min={1} max={1440} value={minutes} onChange={(e) => setMinutes(Number(e.target.value))} /></label>
          {windows.map((window, index) => (
            <div className="window" key={index}>
              <div className="days">
                {DAYS.map((label, day) => (
                  <button key={day} className={window.days.includes(day) ? 'day active' : 'day'} onClick={() =>
                    setWindows(windows.map((w, i) => i === index
                      ? { ...w, days: w.days.includes(day) ? w.days.filter((d) => d !== day) : [...w.days, day] }
                      : w))
                  }>{label}</button>
                ))}
              </div>
              <input type="time" value={window.start} onChange={(e) => setWindows(windows.map((w, i) => i === index ? { ...w, start: e.target.value } : w))} />
              <input type="time" value={window.end} onChange={(e) => setWindows(windows.map((w, i) => i === index ? { ...w, end: e.target.value } : w))} />
            </div>
          ))}
          <div className="row-actions">
            <button onClick={() => void run(() => put(`/parent/children/${child.id}/screen-time`, {
              dailyMinutes: minutes, windows, timezone: child.rules.timezone,
            }))}>Speichern</button>
            <button onClick={() => setWindows([...windows, { days: [0, 1, 2, 3, 4, 5, 6], start: '16:00', end: '20:00' }])}>Fenster hinzufügen</button>
          </div>

          <div className="stack" style={{ marginTop: 12 }}>
            <h4>Bestätigte Geräte</h4>
            <p className="muted">Neue Geräte müssen per E-Mail-Code bestätigt werden, bevor sich das Kind anmelden kann.</p>
            {devices.length === 0 && <p className="muted">Noch keine bestätigten Geräte.</p>}
            {devices.map((d) => (
              <div key={d.id} className="row-actions" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <strong>{d.label || 'Gerät'}</strong>
                  <div className="muted">Zuletzt: {new Date(d.lastSeenAt).toLocaleString()}</div>
                </div>
                <button onClick={() => void run(async () => { await del(`/parent/devices/${d.id}`); await loadDevices(); })}>Entfernen</button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
