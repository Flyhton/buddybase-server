import nodemailer from 'nodemailer';

const smtpHost = process.env.SMTP_HOST ?? process.env.MAIL_HOST ?? '';
const smtpPort = Number(process.env.SMTP_PORT ?? process.env.MAIL_PORT ?? 587);
const smtpUser = process.env.SMTP_USER ?? process.env.MAIL_USER ?? '';
const smtpPassword = process.env.SMTP_PASSWORD ?? process.env.MAIL_PASSWORD ?? '';
const smtpSecure = (process.env.SMTP_SECURE ?? '').toLowerCase() === 'true' || smtpPort === 465;
const mailFrom = process.env.MAIL_FROM ?? 'info@buddy-base.de';
const mailFromName = process.env.MAIL_FROM_NAME ?? 'BuddyBase';
const publicUrl = process.env.PUBLIC_URL ?? 'http://localhost:5173';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html?: string;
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
    from: `${mailFromName} <${mailFrom}>`,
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
  await Promise.all(recipients.map((to) => trySendMail({ to, subject, text })));
}

export const mailSenderInfo = { from: mailFrom, fromName: mailFromName, publicUrl };
