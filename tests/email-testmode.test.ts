import { describe, expect, it } from "vitest";
import { emailSandboxFor } from "@/lib/config";
import { explainSendError } from "@/lib/email/explain";

describe("Resend test mode", () => {
  it("is on only for the shared sender without SMTP", () => {
    expect(emailSandboxFor("Basil <onboarding@resend.dev>", "Me@X.com", false)).toEqual({ allowedTo: "me@x.com" });
    expect(emailSandboxFor("Basil <rsvp@mydomain.com>", "me@x.com", false)).toBeNull();
    expect(emailSandboxFor("Basil <onboarding@resend.dev>", "me@x.com", true)).toBeNull();
    expect(emailSandboxFor("Basil <onboarding@resend.dev>", undefined, false)).toBeNull();
  });
  it("explains a failed send in plain words", () => {
    const err = 'resend 403: {"message":"You can only send testing emails to your own email address (me@x.com). To send emails to other recipients, ple';
    expect(explainSendError(err)).toContain("test mode");
    expect(explainSendError(err)).toContain("me@x.com");
    expect(explainSendError("network: fetch failed")).toContain("safe to retry");
    expect(explainSendError(null)).toBe("the email could not be sent.");
  });
});
