/** Absender für den Verifikations-Screen — entspricht dem Server-Alias 'auth@' (VITE_MAIL_FROM_AUTH überschreibbar). */
export const mailSenderInfo = {
  auth: (import.meta.env.VITE_MAIL_FROM_AUTH as string | undefined) ?? 'auth@buddy-base.de',
};
