/** Vom Server injizierter Absender (VITE_MAIL_FROM), Fallback info@buddy-base.de. */
export const mailSenderInfo = {
  from: (import.meta.env.VITE_MAIL_FROM as string | undefined) ?? 'info@buddy-base.de',
};
