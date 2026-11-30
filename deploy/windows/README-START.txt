BuddyBase – Einfache Weitergabe
===============================

Es muss NICHTS installiert werden. Es wird nur ein laufender BuddyBase-Server
benötigt (1blu-VPS, http://178.254.25.168).

ERSTER START (Eltern):
1. BuddyBase-WebLauncher.exe starten  ->  Eltern-Dashboard http://178.254.25.168:5173
2. "Eltern registrieren"  ->  E-Mail, Passwort, Name der Familie, dein Name
3. Anschließend im Dashboard "Kinder" -> Kind hinzufügen:
   Kind-Name, Kind-Benutzername, Kind-PIN (4-10 Ziffern) setzen.
   Kein Kinder-Login wird angelegt; du registrierst nur das Kindprofil als Eltern.

KINDER-START:
1. Start-BuddyBase.bat starten  ->  Kinder-Client http://178.254.25.168:5174
   (oder im Browser diese Adresse öffnen)
2. Kind wählt "Kind", gibt Kind-Benutzername + PIN ein.
   Eltern müssen Freundschaftsanfragen unter "Freundschaften" bestätigen.

BuddyBase.exe öffnet das Eltern-Dashboard. Start-BuddyBase.bat öffnet den Kinder-Client.
Kein separater Installer. Es ist kein eigenständiges Offline-.exe; der Server muss laufen.

Die vollständige Windows-Desktop-App mit Auto-Update wird separat als
signiertes Tauri-NSIS-.exe über GitHub Actions erzeugt
(.github/workflows/release-windows.yml + docs/windows-tauri-setup.md).
