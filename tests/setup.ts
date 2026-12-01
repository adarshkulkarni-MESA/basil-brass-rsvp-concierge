// Test environment: no real services. Live sends go to a FakeMailer; parsing uses the
// rule-based parser unless a test scripts the model.
process.env.RESEND_API_KEY = "test-not-a-real-key";
process.env.EMAIL_FROM = "rsvp@test.local";
process.env.CRON_SECRET = "test-cron-secret";
for (const k of [
  "DATABASE_URL",
  "PORTKEY_API_KEY",
  "ANTHROPIC_API_KEY",
  "GEMINI_API_KEY",
  "LANGFUSE_PUBLIC_KEY",
  "LANGFUSE_SECRET_KEY",
  "OWNER_EMAILS",
]) {
  delete process.env[k];
}
