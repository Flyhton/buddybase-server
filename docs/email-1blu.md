# 1blu E-Mail für BuddyBase

Ziel-Absender: **`info@buddy-base.de`**.

1blu-E-Mail-Service wird per SMTP genutzt. Keine SMTP-Secrets ins Repo; nur `.env.example` mit leeren Feldern. Auf der VPS in `/opt/buddybase/.env` (`chmod 600`) setzen, nicht committen:

```bash
MAIL_FROM=info@buddy-base.de
MAIL_FROM_NAME=BuddyBase
PUBLIC_URL=https://buddy-base.de
SMTP_HOST=smtp.1blu.de
SMTP_PORT=465        # empfohlen SSL/TLS; alternativ 587 mit SSL/TLS
SMTP_SECURE=true     # implicit TLS; bei 587/STARTTLS-Variante nach 1blu-Vorgabe anpassen
SMTP_USER=info@buddy-base.de
SMTP_PASSWORD=<1blu mailbox password>
```

## 1blu-Schritte

1. Domain `buddy-base.de` bei 1blu (DNS).
2. E-Mail-Postfach `info@buddy-base.de` bei 1blu anlegen.
3. SPF/DKIM/DMARC nach 1blu-Vorgaben setzen.
4. SMTP-Daten aus dem 1blu-Mail-Panel übernehmen.
5. Auf der VPS `systemctl restart buddybase-server.service
corepack pnpm --filter @kidsplace/server mail:test info@buddy-base.de`.
6. Registrierung testen; Log `[BuddyBase] Mail nicht gesendet` bedeutet SMTP fehlt.

## Was der Server sendet

- `apps/server/src/mail.ts` (`sendMail`, `trySendMail`, `notifyParents`, `mailConfigured`)
- Registrierung Eltern: Willkommensmail an die E-Mail-Adresse
- `POST /api/friends/request`: Hinweis an Eltern des addressee-Kinds
- Nutzt `nodemailer`; bei fehlendem SMTP wird **nicht blockiert**, nur geloggt

Hinweis: In-App-Chat bleibt BuddyBase-Chat; E-Mail ist für Registrierung/Benachrichtigungen, nicht zum Senden von Kinder-Nachrichten.
