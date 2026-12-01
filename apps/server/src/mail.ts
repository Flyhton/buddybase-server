import nodemailer from 'nodemailer';

const smtpHost = process.env.SMTP_HOST ?? process.env.MAIL_HOST ?? '';
const smtpPort = Number(process.env.SMTP_PORT ?? process.env.MAIL_PORT ?? 587);
const smtpUser = process.env.SMTP_USER ?? process.env.MAIL_USER ?? '';
const smtpPassword = process.env.SMTP_PASSWORD ?? process.env.MAIL_PASSWORD ?? '';
const smtpSecure = (process.env.SMTP_SECURE ?? '').toLowerCase() === 'true' || smtpPort === 465;
const mailFrom = process.env.MAIL_FROM ?? 'info@buddy-base.de';
const mailFromName = process.env.MAIL_FROM_NAME ?? 'BuddyBase';
const publicUrl = process.env.PUBLIC_URL ?? 'http://localhost:5173';

/** Alias-Strategie: Absender klar nach Mail-Typ getrennt (alle auf dieselbe Mailbox gealiaset). */
export type MailSenderType = 'auth' | 'noreply' | 'info';
const MAIL_SENDERS: Record<MailSenderType, string> = {
  auth: `auth@${(mailFrom.split('@')[1] ?? 'buddy-base.de')}`,
  noreply: `noreply@${(mailFrom.split('@')[1] ?? 'buddy-base.de')}`,
  info: mailFrom,
};

/** Absender für einen Mail-Typ. Kann per Env überschrieben werden (z. B. MAIL_FROM_AUTH). */
export function senderFor(type: MailSenderType): string {
  if (type === 'auth' && process.env.MAIL_FROM_AUTH) return process.env.MAIL_FROM_AUTH;
  if (type === 'noreply' && process.env.MAIL_FROM_NOREPLY) return process.env.MAIL_FROM_NOREPLY;
  return MAIL_SENDERS[type];
}

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
  /** Alias-Absender: 'auth' für Sicherheits-Codes, 'noreply' für Infos, 'info' für Antworten. */
  senderType?: MailSenderType;
}

/** Seriöses, DSGVO-konformes HTML-Layout für alle Eltern-Mails. */
export function emailLayout(options: { title: string; bodyHtml: string; footerNote?: string }): string {
  const note = options.footerNote ?? 'Antworte nicht auf diese E-Mail. Hilfe: info@buddy-base.de';
  return `<!DOCTYPE html>
<html lang="de"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${options.title}</title></head>
<body style="margin:0;padding:0;background:#f7fafd;font-family:Segoe UI,Arial,Helvetica,sans-serif;color:#181c1e;">
  <div style="max-width:560px;margin:0 auto;padding:24px 16px;">
    <div style="text-align:center;padding:8px 0 16px;">
      <span style="display:inline-block;background:#00b4a2;color:#ffffff;border-radius:12px;padding:10px 14px;font-weight:bold;font-size:18px;">🛡 BuddyBase</span>
      <div style="margin-top:8px;font-size:12px;color:#6c7a77;letter-spacing:0.08em;text-transform:uppercase;">Geschützter Elternbereich</div>
    </div>
    <div style="background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;padding:28px;box-shadow:0 4px 20px rgba(24,28,30,0.05);">
      <h1 style="margin:0 0 12px;font-size:22px;color:#0f172a;">${options.title}</h1>
      <div style="font-size:14px;line-height:1.6;color:#3c4947;">
        ${options.bodyHtml}
      </div>
    </div>
    <div style="padding:16px 4px;font-size:11px;color:#6c7a77;text-align:center;line-height:1.6;">
      <p style="margin:0 0 4px;">${note}</p>
      <p style="margin:0;">BuddyBase • Kindersichere Kommunikationsplattform nach deutschem Datenschutzstandard<br/>© 2026 BuddyBase Technologies GmbH • Hosting: Frankfurt am Main (DE)</p>
    </div>
  </div>
</body></html>`;
}

/** Großer Code-Block für Verifikations-/Kopplungs-Mails. */
export function codeBlockHtml(code: string, label: string): string {
  return `<div style="margin:20px 0;padding:18px;background:#f1f4f7;border:1px solid #e2e8f0;border-radius:12px;text-align:center;">
    <div style="font-size:12px;color:#6c7a77;text-transform:uppercase;letter-spacing:0.08em;margin-bottom:8px;">${label}</div>
    <div style="font-size:30px;font-weight:700;letter-spacing:8px;color:#0f172a;font-family:'JetBrains Mono',monospace;">${code}</div>
  </div>`;
}

export function mailConfigured(): boolean {
  return Boolean(smtpHost && smtpUser && smtpPassword);
}

export async function sendMail(message: MailMessage): Promise<{ skipped: boolean }> {
  if (!mailConfigured()) {
    console.warn(`[BuddyBase] Mail nicht gesendet (SMTP fehlt): ${message.subject}`);
    return { skipped: true };
  }
  const transporter = nodemailer.createTransport({
    host: smtpHost,
    port: smtpPort,
    secure: smtpSecure,
    auth: { user: smtpUser, pass: smtpPassword },
  });
  await transporter.sendMail({
    from: `${mailFromName} <${senderFor(message.senderType ?? 'info')}>`,
    to: message.to,
    subject: message.subject,
    text: message.text,
    html: message.html,
  });
  return { skipped: false };
}

export async function trySendMail(message: MailMessage): Promise<void> {
  try {
    await sendMail(message);
  } catch (error) {
    console.error('[BuddyBase] Mail-Versand fehlgeschlagen:', error);
  }
}

export async function notifyParents(childId: string, subject: string, text: string): Promise<void> {
  const { eq } = await import('drizzle-orm');
  const { db } = await import('./db/client.js');
  const { accounts } = await import('./db/schema.js');
  const children = await db.select().from(accounts).where(eq(accounts.id, childId));
  const parentId = children[0]?.parentAccountId;
  if (!parentId) return;
  const parents = await db.select().from(accounts).where(eq(accounts.id, parentId));
  const recipients = parents.filter((parent) => parent.email).map((parent) => parent.email!);
  await Promise.all(recipients.map((to) => trySendMail({
    to,
    subject,
    senderType: 'noreply',
    text,
    html: emailLayout({
      title: subject.replace(/^BuddyBase:\s*/, ''),
      bodyHtml: `<p>${text.replace(/\n\n/g, '</p><p>').replace(/\n/g, '<br/>')}</p>`,
    }),
  })));
}

export const mailSenderInfo = {
  from: mailFrom,
  fromName: mailFromName,
  publicUrl,
  auth: () => senderFor('auth'),
  noreply: () => senderFor('noreply'),
  info: () => senderFor('info'),
};
