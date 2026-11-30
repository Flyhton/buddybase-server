import '../src/config.js';
import { mailConfigured, sendMail, mailSenderInfo } from '../src/mail.js';

const to = process.argv[2] ?? process.env.MAIL_TEST_TO ?? mailSenderInfo.from;

if (!mailConfigured()) {
  console.error('SMTP nicht konfiguriert. Setze SMTP_HOST, SMTP_USER, SMTP_PASSWORD und MAIL_FROM.');
  process.exit(2);
}

await sendMail({
  to,
  subject: 'BuddyBase SMTP-Test',
  text: 'Diese Nachricht prüft, ob BuddyBase über das 1blu-SMTP E-Mails versenden kann.',
});

console.log(`SMTP-Testmail an ${to} versendet.`);
