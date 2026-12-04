# BuddyBase – Sicherheits- & E2EE-Audit

**Stand:** 04.12.2026  
**Umfang:** Windows-Desktop-Client (Tauri v2 + React) und Server-Backend (Fastify, PostgreSQL, Redis, LiveKit)  
**Art:** Statische Code-Analyse, Konfigurationsprüfung (VPS, Apache, Docker, LiveKit), Live-Verifikation einzelner Punkte  
**Nicht enthalten:** Penetrationstest, Fuzzing, externe Dependency-/SCA-Prüfung, Lasttests

---

## 1. Zusammenfassung

| Bereich | Bewertung |
|---|---|
| Transport (TLS, DTLS-SRTP) | **Gut** – TLS 1.3, HSTS, Security-Header, SRTP |
| NAT-Traversal (TURN/TURNS) | **Fehlt** – kein TURN konfiguriert |
| E2EE Text-Chat | **Fehlt** – Nachrichten liegen im Klartext in PostgreSQL |
| E2EE Voice | **Fehlt** – LiveKit-SFU kann Medien entschlüsseln |
| Identität & Verifikation | **Fehlt** – keine Identitätsschlüssel, keine Safety Numbers |
| Auth & Sessions | **Solide Basis** – scrypt, Zufallstoken, HttpOnly/Secure, Device-Approval; kein Challenge-Response |
| Windows-Keystore | **Fehlt** (noch keine Schlüssel vorhanden) |
| Server-Härtung | **Teilweise** – Zod, Secrets, lokale DB/Redis, Login-Limit; läuft als root, WS ohne Origin-Prüfung |
| Codesignatur | **Fehlt** – nur Tauri-Updater-Signatur, kein Authenticode |

**Kernaussage:** Die Transport- und Auth-Basis ist brauchbar, aber das Produkt ist derzeit **nicht Ende-zu-Ende-verschlüsselt**. Die UI/das Marketing darf das auch nicht behaupten (siehe Findings).

---

## 2. Ist-Analyse im Detail

### A. Transport & Netzwerk

| Kriterium | Client | Server | Status | Evidenz |
|---|---|---|---|---|
| TLS 1.3 + Zertifikatsprüfung | ✅ | ✅ | Vorhanden | Let's Encrypt, TLS 1.3, TLS 1.1 deaktiviert; kein Cert-Override im Client |
| HSTS / Security-Header | – | ✅ | Vorhanden | `Strict-Transport-Security`, `nosniff`, `X-Frame-Options`, `Referrer-Policy` |
| DTLS-SRTP (Voice) | ✅ | ✅ | Vorhanden | LiveKit, UDP 7882 |
| ICE/STUN | ✅ | ✅ | Vorhanden | LiveKit-eingebaut |
| TURN / TURNS | ❌ | ❌ | **Fehlt** | Keine TURN-Konfiguration, keine zeitlich begrenzten Credentials |
| Authenticode-Codesignatur | ❌ | – | **Fehlt** | Kein `signtool`/Zertifikat im Workflow |

### B. E2EE Text-Chat

| Kriterium | Status | Evidenz |
|---|---|---|
| Schlüsselaustausch / Forward Secrecy | **Fehlt** | Kein X25519/X3DH/Double Ratchet im Code |
| Client-seitige AEAD | **Fehlt** | `messages.body` wird im Klartext gespeichert und ausgeliefert |
| AAD / Nonce-Handling | **Fehlt** | Keine Krypto vorhanden |
| Zero-Trust-Offline-Queue | **Fehlt** | Nachrichten bleiben dauerhaft in PostgreSQL; kein TTL/Limit |
| Server sieht Klartext | **Ja** | Relay und Speicherung im Klartext |

### C. E2EE Echtzeit-Audio

| Kriterium | Status | Evidenz |
|---|---|---|
| Frame-Encryption (SFrame/Insertable Streams) | **Fehlt** | LiveKit-E2EE nicht aktiviert |
| Call-Key-Exchange / Rotation | **Fehlt** | Kein Key-Management im Voice-Code |
| Replay-/Paket-Integrität | **Teilweise** | Nur Transport-Schutz (DTLS-SRTP), keine App-Layer-Counter/AAD |

### D. Identität, Auth & Schlüsselspeicher

| Kriterium | Status | Evidenz |
|---|---|---|
| Identitätsschlüssel (Ed25519/X25519) | **Fehlt** | Keine Public Keys an Accounts |
| Safety Number / QR | **Fehlt** | Nicht vorhanden |
| Challenge-Response-Auth | **Fehlt** | Cookie-Session mit 256-Bit-Token (Redis) |
| Kurzlebige/signierte Tokens, Rotation | **Teilweise** | 7-Tage-Session, Logout/Revocation; keine Rotation |
| Windows Keystore (DPAPI/TPM) | **Fehlt (noch keine Keys)** | Kein Stronghold/Keyring/DPAPI-Plugin |
| Memory Zeroing | **Fehlt** | Keine Key-Handhabung |

**Auth-Details (Server):**
- Passwörter/PINs: scrypt (N=16384, r=8, p=1, 16-Byte-Salt, timing-safe)
- Session: 256-Bit-Zufallstoken, nur als SHA-256+Pepper in Redis, Cookie `httpOnly`/`secure`/`SameSite=None`
- Login-Rate-Limit: 8 Fehlversuche pro Kennung+IP, 60 pro IP / 15 Min
- Device-Approval (6-stelliger Code, 10 Min, 8 Versuche), Pairing-Code (15 Min, 8 Versuche)
- E-Mail-Verifikation (6-stellig, 10 Min, 8 Versuche)
- Kein Self-Service-Passwort-Reset, keine 2FA für Elternkonten

### E. Server-Härtung & Betrieb

| Kriterium | Status | Evidenz |
|---|---|---|
| Least Privilege | ❌ **Root** | systemd-Unit ohne `User=` |
| Secrets | ✅ | `.env`, nicht im Git; DB-/Redis-/LiveKit-Passwörter rotiert |
| Input-Validierung | ⚠️ Teilweise | HTTP via Zod; WS nur `type/roomId` + `JSON.parse`, Default-Payload-Limit |
| Rate-Limiting | ⚠️ Teilweise | Login + Beta; keine Limits pro Account für Nachrichten/WS/Queue |
| Replay-/Session-Schutz | ⚠️ Teilweise | Session-TTL/Revocation; **WS ohne Origin-Prüfung** (`SameSite=None` → CSWSH-Risiko) |
| Privacy-Logging | ✅ | Fastify-Logger aus, keine Payloads in Logs |
| Retention / Offline-Queue | ❌ Fehlt | Keine TTL, Nachrichten unbegrenzt |
| CSP | ❌ Fehlt | Nur Basis-Header |
| Build/Dependencies | ⚠️ Teilweise | Lockfile + Updater-Signatur; CI-Install nicht frozen, keine SCA |
| Account-Enumeration | ⚠️ | Öffentlicher `username-available`-Check |
| Admin/Support-Panel | ❌ Fehlt | Nur manuelle DB-/SSH-Eingriffe |

---

## 3. Findings nach Schweregrad

### Kritisch
1. **Keine E2EE im Chat** – Server/DB können alle Nachrichten lesen.
2. **Keine E2EE im Voice-Chat** – LiveKit-SFU entschlüsselt die Medien.
3. **WebSocket ohne Origin-Prüfung** bei `SameSite=None` → Cross-Site-WebSocket-Hijacking möglich.
4. **Serverprozess läuft als root**.

### Hoch
5. **Kein TURN/TURNS** – Voice scheitert in restriktiven Netzen; kein Relay-Fallback.
6. **Unbegrenzte Speicherung** von Nachrichten (aktuell Klartext).
7. **Falsche Sicherheitsaussagen**: Client-Einstellungen zeigen „E2EE verschlüsselt“; Download-Seite „Signiert“ und „Microsoft SmartScreen geprüft“ (ohne Authenticode).
8. **Keine Per-Account-Limits** für Nachrichten/WebSocket/Queue (Spam/DoS).
9. **Kein Windows-Keystore** für zukünftige Schlüssel.

### Mittel
10. Session-Tokens werden nicht rotiert; keine Geräte-/Session-Übersicht.
11. Passwort-Hashing scrypt statt Argon2id (akzeptabel, aber nicht Best Practice).
12. Kein Self-Service-Passwort-Reset, keine 2FA für Eltern.
13. Keine CSP; keine Verschlüsselung „at rest“ (DB/Backups).
14. CI installiert ohne `--frozen-lockfile`; keine Dependency-/SCA-Prüfung.
15. Account-Enumeration über öffentlichen Username-Check.
16. Kein Admin-/Support-Panel mit Audit-Trail.

### Niedrig
17. LiveKit läuft im `--dev`-Modus (mit starken Keys, aber nicht Produktionsprofil).
18. Logs enthalten technische Fehlermeldungen; keine strukturierte Rotation/Alerting.

---

## 4. Bereits behoben (letzte Änderungen)

- **LiveKit-Default-Keys** (`devkey/devsecret`) rotiert; PoC mit gefälschtem Token wurde verifiziert und ist jetzt abgelehnt (401).
- LiveKit-Ports 7880/7881 nur noch lokal; öffentlich nur WSS über Apache + UDP 7882.
- LiveKit-Twirp-API über `/twirp` erreichbar (Teilnehmerlisten/Occupancy funktionieren).
- HSTS + `nosniff` + `X-Frame-Options` + `Referrer-Policy` aktiv.
- Login-Rate-Limit + 7-Tage-Sessions.
- PostgreSQL-/Redis-Passwörter rotiert; Redis mit `requirepass`.
- Website-Aussagen zu „E2E/ChaCha20/Betreiber kann nicht mithören“ auf **Transportverschlüsselung** korrigiert.
- Räume strikt pro Familie; Familienname einmalig; Info-Kanal; Kopplungscode im Dashboard.
- Deploy-Rechte-Skript (`deploy/fix-www-permissions.sh`) gegen 403 auf `/assets`.

**Noch offen in der UI/Kommunikation:**
- Client-Einstellungen: „E2EE verschlüsselt“ → entfernen/„Transportverschlüsselt“
- Download-Seite: „Signiert“ / „Microsoft SmartScreen geprüft“ → korrigieren

---

## 5. Bestätigte Zielarchitektur (Entscheidungen)

| Thema | Entscheidung |
|---|---|
| E2EE-Umfang Chat | DMs **und** Gruppen-/Familienräume |
| Migration | **Harter Cutover**; alte Clients werden blockiert |
| Bestehender Klartext-Verlauf | **Löschen** beim Cutover |
| Schlüssel-Backup | **Kein Backup** (Geräteverlust = lokaler Verlauf weg) |
| Multi-Device | **Identität pro Gerät** |
| Voice-E2EE | **LiveKit E2EE** (Insertable Streams) |
| Offline-Queue | **7 Tage / 100 Nachrichten** pro Peer |
| Windows-Keystore | **DPAPI** (User-Scope) |
| TURN | **coturn** mit TURNS + zeitlich begrenzten Credentials |
| Codesignatur | **Später**; bis dahin Claims korrigieren |

---

## 6. Nächste Schritte (Plan)

### Phase 0 – Sofort-Härtung (ohne E2EE)
- Falsche Claims entfernen (Client-Pill, Download-Seite)
- WS-Origin-Prüfung; Server als dedizierter User (`User=buddybase`, `ProtectSystem`, `NoNewPrivileges`)
- coturn aufsetzen (Subdomain, Let's Encrypt, 3478/5349, Relay-Range, `use-auth-secret`)
- `/api/voice/ice` mit HMAC-Credentials; Client `rtcConfig.iceServers`
- Retention 7 Tage/100 + Per-Account-Rate-Limits
- CSP, Dependency-Scan, CI `--frozen-lockfile`

### Phase 1 – Identität & Keystore
- Ed25519-Identität + X25519-Prekeys pro Gerät
- DPAPI-Speicherung, Memory Zeroing
- Public-Key-Registrierung, Safety Number/QR, Key-Change-Warnung

### Phase 2 – Chat-E2EE
- X3DH + Double Ratchet (1:1), Sender-Keys (Gruppen)
- ChaCha20-Poly1305 mit AAD (Sender/Gerät/Empfänger/Session/Counter)
- Server nur Ciphertext-Envelope + Queue (7 Tage/100), Löschung nach ACK
- Harter Cutover, `MIN_CLIENT_VERSION`, Klartext löschen

### Phase 3 – Voice-E2EE
- LiveKit E2EE; Room-Key clientseitig pairwise verteilt (Server sieht keinen Key)
- Epoch-/Sender-Rotation, Frame-Counter + Replay-Window

### Phase 4 – Auth-Härtung
- Challenge-Response mit Gerätesignatur + kurzlebige signierte Tokens
- Rotation/Revocation, Input-Limits, Logging-Review

### Phase 5 – Cutover & Tests
- Krypto-Testvektoren, Ratchet-/Replay-/Offline-Tests, Gruppen-/Multi-Device-E2E, Lasttests
- Monitoring, Rollback-Plan (ohne Klartext-Fallback)

---

## 7. Codesignatur – Voraussetzungen (für später)

- **Rechtliche Organisation** erforderlich (Firma/UG/GmbH) – keine Privatpersonen-Zertifikate seit 2023
- **Hardware/Cloud-HSM** (FIPS 140-2 Level 2) oder **Azure Trusted Signing** (Org mit 3+ Jahren Historie)
- Zertifikate: OV (~250–600 €/Jahr), EV (~400–900 €/Jahr), Azure Trusted Signing (~10 $/Monat + Azure)
- Signieren von App + Installer + Updater-Artefakt; Timestamp; Verify mit `signtool verify /pa /v`
- Tauri v2: `bundle.windows.certificateThumbprint` / `signCommand`

---

## 8. Anhang – geprüfte Artefakte (Auszug)

- `apps/server/src/app.ts` (Routen, WS, Auth, Rate-Limit, LiveKit-Token)
- `apps/server/src/auth.ts`, `crypto.ts` (scrypt, Sessions, Cookies)
- `apps/server/src/rooms.ts`, `friendships.ts`, `info.ts`, `onboarding.ts`
- `apps/server/src/voice.ts` (LiveKit-Token, Occupancy, Twirp)
- `apps/client/src/voice.ts`, `VoicePanel.tsx`, `updater.ts`, `App.tsx`
- `apps/client/src-tauri/tauri.conf.template.json`, `Cargo.toml`, Capabilities
- `.github/workflows/release-windows.yml`
- VPS: Apache-Vhost (TLS/Header/Proxy), systemd-Unit, Docker-Compose (LiveKit/DB/Redis), `.env` (ohne Secrets)
- Live-Checks: TLS 1.3/Cipher, HSTS-Header, LiveKit-Token-Verhalten, Redis-Auth, DB-Schema/Migrationen

**Hinweis:** Dieses Dokument enthält bewusst keine Secrets, Tokens oder personenbezogenen Daten.
