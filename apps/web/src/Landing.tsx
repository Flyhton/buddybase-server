export function Landing({ onParent, onKids }: { onParent: () => void; onKids: () => void }) {
  return (
    <div className="landing">
      <main>
        <span className="eyebrow">Privater Kinder-Chat</span>
        <h1>BuddyBase</h1>
        <p className="lead">Sicherer Text- und Voice-Chat für Kinder im Freundeskreis. Keine Werbung, keine öffentlichen Fremde, Eltern entscheiden.</p>
        <div className="hero-actions">
          <button onClick={onParent}>Eltern-Dashboard</button>
          <button className="secondary" onClick={onKids}>Kinder-Client</button>
        </div>
        <div className="features">
          <div><strong>Kindersicher</strong><span>Freundschaft braucht Kind-Bestätigung und beide Eltern.</span></div>
          <div><strong>Zeitlimits</strong><span>Tagesbudget, Wochenfenster, Sperren, serverseitige Trennung.</span></div>
          <div><strong>Voice</strong><span>LiveKit-Sprachräume, Warteraum, PTT/VAD, Windows-Client.</span></div>
          <div><strong>Privat</strong><span>Selbst hostbar, offene Lizenz für den Client, keine Werbung.</span></div>
        </div>
      </main>
      <footer>BuddyBase · <a href="mailto:info@buddy-base.de">info@buddy-base.de</a> · alles MIT/Open Source</footer>
    </div>
  );
}
