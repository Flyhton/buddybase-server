# BuddyBase – To-Dos / Backlog

Stand: 04.12.2026

## ⚠️ Deploy-Regel (Website)

Nach **jedem** Upload nach `/var/www/html` muss `deploy/fix-www-permissions.sh` laufen.
`scp` legt Ordner mit restriktivem umask an (`700`) → Apache liefert **403** auf `/assets`
(Logo, Icons, Fonts kaputt). Besser: `deploy/deploy-www.sh` verwenden – das uploadet und
setzt die Rechte in einem Schritt.

## Nächster Sprint: Räume administrieren

**Ausgangslage:** Räume sind inzwischen strikt pro Familie (`rooms.family_id`). Nur Eltern können Räume anlegen (`POST /api/rooms`, adult-only). Kinder sehen ausschließlich Räume ihrer Familie, den Familienraum (`fam_*`), ihre DMs und den globalen Info-Kanal (`sys_info`).

- [ ] **Raum bearbeiten:** Namen ändern (Dashboard + API).
- [ ] **Raum löschen:** mit Sicherheitsabfrage; Mitglieder, Nachrichten und Verlauf mitlöschen (Cascade prüfen).
- [ ] **Raumtyp umschalten:** Text → Voice und Voice → Text.
- [ ] **„Beides" (Text + Voice im selben Raum):** Designentscheidung offen.
  - Aktuell: `rooms.type` ist `text | voice | dm`, also exklusiv.
  - Optionen: (a) neues Feld `features` (chat/voice unabhängig), (b) zwei verknüpfte Räume, (c) `type = 'mixed'`.
  - Muss im Client (Sidebar, Raumansicht, Composer), Server (Policy/Token) und Dashboard berücksichtigt werden.
- [ ] **Keine Einsicht in Chat-Inhalte:** Eltern dürfen Räume verwalten, aber **nicht** Nachrichten lesen. Dashboard zeigt weiterhin keine Chatverläufe; Admin-Endpunkte dürfen keine Message-Inhalte zurückgeben.
- [ ] **Rechte & Scope:** nur eigene Familie; Kinder keine Admin-Aktionen; Fremdzugriff → 403.
- [ ] **Tests:** Raum löschen/umbenennen/Typwechsel, Familien-Isolation, keine Message-Leaks.
- [ ] **Audit-Log:** `room.created`, `room.renamed`, `room.deleted`, `room.type_changed`.

### Offene Designfragen
- Sollen Kinder eigene Räume anlegen dürfen (nur innerhalb der Familie) oder ausschließlich Eltern?
- Beim Löschen: Verlauf endgültig löschen oder archivieren?
- „Beides": ein Raum mit zwei Tabs (Chat + Voice) oder zwei getrennte Einträge?

## Server-Admin-Panel (nur für Server-Betreiber – NICHT für Familien)

- [ ] **Eigenständiger Admin-Bereich** (z. B. `/admin`) mit separaten Betreiber-Konten, nicht Teil der Familien-/Elternkonten.
- [ ] **Zugangsschutz:** eigene Admin-Rolle, 2FA/TOTP, optional IP-Allowlist, Audit-Log für jede Admin-Aktion.
- [ ] **Server-Statistiken:** aktive Familien/Kinder/Sessions, Voice-Teilnehmer, Raumzahl, Nachrichten-/DB-Wachstum, Disk/CPU/RAM, Uptime, Fehlerraten, Mailversand-Status, LiveKit-Status.
- [ ] **Support-Werkzeuge für Familien:** Login entsperren, E-Mail-Verifikation erneut senden, Kopplungscode neu erzeugen, Geräte widerrufen, Familie pausieren/entsperren, Bonuszeit setzen, Konto-Reset/Löschung anstoßen.
- [ ] **Support ohne Chat-Einsicht:** keine Nachrichteninhalte, keine Voice-Mitschnitte, keine Impersonation in Kinder-Chats – nur administrative Metadaten.
- [ ] **Datenschutz:** Statistiken aggregiert/anonymisiert, Support-Aktionen nur mit nachvollziehbarem Grund und Audit-Trail, DSGVO-Löschung sauber abbilden.
- [ ] **Sicherheit:** Admin-Panel getrennt deployen (eigener Port/Subdomain), Rate-Limits und Session-Handling wie beim Hauptlogin.

## Nächster Schritt: SEO, Accessibility, Wartbarkeit

- [ ] OG-/Twitter-Tags + Canonical für Start/Kids/Eltern; `sitemap.xml`, `robots.txt`.
- [ ] Aussagekräftige `alt`-Texte, Fokus-Ringe, Kontrast (WCAG AA) prüfen.
- [ ] Header/Footer der vier HTML-Seiten als Build-Partial (Include) teilen, damit sie nicht auseinanderlaufen.
- [ ] Hero-Bild in höherer Auflösung (Quelle ist 512 px → auf Retina weich).
- [ ] Tap-Targets der dekorativen Mockups (Zeit-Presets, Reaktions-Chips) prüfen.
- [ ] Version auf statischen Seiten automatisch aus dem Release ziehen.

## Später

- [ ] Dashboard-UI-Redesign nach der neuen Spec (Sidebar/Topbar/Suche/Bell/Profil, Modul-Routen).
- [ ] Self-Hosted/Home-Lab Relay-URL pro Familie.
- [ ] Echtes E2EE für Chat (Server speichert nur Ciphertext) und Voice (LiveKit E2EE/Insertable Streams); bis dahin bleiben die öffentlichen Aussagen bei „Transportverschlüsselung".
- [ ] Eltern-PIN-Gate vor Kind-Einstellungen (Lautstärke/Updates).
- [ ] CSP für Website/Dashboard (vorsichtig wegen Inline-Scripts).
