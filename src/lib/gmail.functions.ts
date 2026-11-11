import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import { requireSupabaseAuth } from "@/lib/account-middleware";
import { gmailConnectInput } from "@/lib/gmail-oauth";

export const startGmailConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { nativeReturnNonce?: string } | undefined) =>
    gmailConnectInput.parse(input),
  )
  .handler(async ({ data, context }) => {
    const { startGmailAuthorization } = await import("./gmail-direct.server");
    const request = getRequest();
    const origin = process.env["APP_ORIGIN"] || new URL(request.url).origin;
    return startGmailAuthorization(context.userId, origin, data?.nativeReturnNonce);
  });

export const completeGmailConnect = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { code: string }) => {
    if (typeof input?.code !== "string" || !input.code || input.code.length > 2000)
      throw new Error("Invalid code");
    return input;
  })
  .handler(async ({ data, context }) => {
    const { completeGmailReceipt } = await import("./gmail-direct.server");
    return completeGmailReceipt(context.userId, data.code);
  });

export const gmailStatus = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { gmailProfile } = await import("@/lib/gmail.server");
    return gmailProfile(context.userId);
  });

export const gmailInbox = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { gmailRecent } = await import("@/lib/gmail.server");
    return gmailRecent(context.userId, "in:inbox", 5);
  });

export const disconnectGmail = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { revokeGmail } = await import("./gmail-direct.server");
    return revokeGmail(context.userId);
  });

/** Unread inbox emails from the last day that match the user's "call me" rules. */
export const gmailSpecialEmails = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((input: { senders: string[]; keywords: string[]; gmailImportant: boolean }) => {
    const list = (v: unknown) =>
      Array.isArray(v)
        ? v
            .filter((s): s is string => typeof s === "string")
            .map((s) => s.slice(0, 120))
            .slice(0, 50)
        : [];
    return {
      senders: list(input?.senders),
      keywords: list(input?.keywords),
      gmailImportant: input?.gmailImportant === true,
    };
  })
  .handler(async ({ data, context }) => {
    const { gmailRecent } = await import("@/lib/gmail.server");
    const { specialReason, senderName } = await import("@/lib/email-watch");
    const r = await gmailRecent(context.userId, "is:unread in:inbox newer_than:1d", 15);
    if (!r.connected) return { connected: false as const, matches: [] };
    const matches = r.emails.flatMap((e) => {
      const why = specialReason(e, data);
      return why ? [{ id: e.id, from: senderName(e.from), subject: e.subject, why }] : [];
    });
    return { connected: true as const, matches };
  });
