# BuddyBase Windows-Toolchain & Release-Checkliste

## 1. Voraussetzungen auf Windows

1. **Node.js 24** + Corepack: `corepack enable` (als Administrator; schlägt sonst mit EPERM in `C:\Program Files\nodejs` fehl – dann `corepack pnpm` verwenden).
2. **pnpm 12** über Corepack (`packageManager` im Root).
3. **Rust stable**: https://rustup.rs → `rustup default stable`.
4. **Visual Studio 2022 C++ Build Tools** („Desktop development with C++", MSVC + Windows SDK).
5. **WebView2 Runtime** (auf Windows 11 meist vorhanden; sonst Evergreen Bootstrapper).
6. Projektordner: `cd kidsplace-v2; corepack pnpm install --allow-build=esbuild`.

## 2. Lokaler Tauri-Dev-Modus

```powershell
corepack pnpm --filter @kidsplace/client tauri:dev
```

- Backend + Dashboard laufen getrennt; `.env` `VITE_API_URL` zeigt auf `http://localhost:3001`.
- Falls `PNPM` nicht global ist: `corepack pnpm`.

## 3. Signing-Keys erzeugen (einmalig, geheim halten!)

```powershell
npx @tauri-apps/cli signer generate -w .tauri\kidsplace.key
```

Ausgabe notieren:
- **pubkey** → GitHub Secret `TAURI_SIGNING_PUBLIC_KEY`
- **private key** (Inhalt von `kidsplace.key`) → GitHub Secret `TAURI_SIGNING_PRIVATE_KEY`
- **Passphrase** (falls gesetzt) → GitHub Secret `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`

Niemals `kidsplace.key` ins Repo committen. `.gitignore`-Eintrag `*.key` empfohlen.

## 4. GitHub-Secrets

Im Repo `Settings → Secrets and variables → Actions`:
- `TAURI_SIGNING_PRIVATE_KEY`
- `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`
- `TAURI_SIGNING_PUBLIC_KEY`

Workflow `.github/workflows/release-windows.yml` setzt `GITHUB_OWNER`/`GITHUB_REPO` automatisch und baut `latest.json` mit `windows-x86_64`-Signatur. Update-Endpoint: `https://github.com/<OWNER>/<REPO>/releases/latest/download/latest.json`. Über `UPDATER_ENDPOINT` überschreibbar.

## 5. Release-Auslösung

```powershell
# Version in apps/client/package.json und apps/client/src-tauri/tauri.conf.template.json anheben (z. B. 0.1.0)
git tag v0.1.0
git push origin v0.1.0
```

Workflow baut auf `windows-latest`, erzeugt NSIS-Installer, `.sig` und `latest.json`, veröffentlicht ins Release. Icons werden automatisch generiert (`apps/client/src-tauri/icons/icon.ico`).

## 6. Windows-Update im Client testen

1. `v0.1.0` veröffentlichen.
2. Installierte App starten → automatischer Start-Check.
3. Oder **Einstellungen → Nach Updates prüfen**.
4. `v0.1.1` mit höherer Version veröffentlichen → im `v0.1.0`-Client Update laden, installieren, `relaunch()`.
