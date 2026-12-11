// Turns a provider error string into a sentence a host can act on.
export function explainSendError(error: string | null | undefined): string {
  const e = error ?? "";
  const m = e.match(/only send testing emails to your own email address \(([^)]+)\)/i);
  if (m) return `email is in test mode and can only be delivered to ${m[1]} until a sending domain is verified.`;
  if (/not configured/i.test(e)) return "email is not configured on the server.";
  if (/domain.*not verified|verify.*domain/i.test(e)) return "the sending domain is not verified yet.";
  if (/network|timeout/i.test(e)) return "the email service could not be reached. It is safe to retry.";
  if (/resend 4\d\d/i.test(e)) return "the email service rejected the message.";
  return "the email could not be sent.";
}
