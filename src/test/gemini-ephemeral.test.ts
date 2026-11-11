import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createEphemeralSession, executeEphemeralTool } from "@/lib/gemini-ephemeral.server";
import { verifyAccountToken } from "@/lib/account.server";
import { gmailSend } from "@/lib/gmail.server";

vi.mock("@/lib/account.server", () => ({ verifyAccountToken: vi.fn() }));
vi.mock("@/lib/gmail.server", () => ({ gmailSend: vi.fn() }));
const origin = "https://nirvana.example";
function request(path: string, body: unknown, auth?: string, requestOrigin = origin) {
  return new Request(origin + path, {
    method: "POST",
    headers: {
      origin: requestOrigin,
      "Content-Type": "application/json",
      ...(auth ? { authorization: auth } : {}),
    },
    body: JSON.stringify(body),
  });
}
beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", origin);
  vi.stubEnv("GEMINI_API_KEY", "permanent-server-key-test-only");
  vi.mocked(verifyAccountToken).mockResolvedValue("signed-in-user");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("Hosted Gemini token provisioning", () => {
  it("keeps the permanent key on the server and locks a one-use token to the configured setup", async () => {
    const fetcher = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) =>
      Response.json({ name: "opaque.temporary-token-value" }),
    );
    vi.stubGlobal("fetch", fetcher);
    const response = await createEphemeralSession(
      request("/api/live-session", { context: "A saved note" }),
    );
    const text = await response.text();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(text).not.toContain("permanent-server-key");
    const init = fetcher.mock.calls[0]?.[1] as RequestInit;
    const body = JSON.parse(String(init.body));
    expect(body.uses).toBe(1);
    expect(Date.parse(body.newSessionExpireTime) - Date.now()).toBeLessThanOrEqual(60000);
    expect(Date.parse(body.expireTime) - Date.now()).toBeLessThanOrEqual(600000);
    expect(body.bidiGenerateContentSetup.generationConfig.responseModalities).toEqual(["AUDIO"]);
    const names = body.bidiGenerateContentSetup.tools[0].functionDeclarations.map(
      (value: { name: string }) => value.name,
    );
    expect(names).toContain("end_call");
    expect(names).not.toContain("send_email");
  });
  it("rejects a different origin before requesting a token", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(
      (
        await createEphemeralSession(
          request("/api/live-session", {}, undefined, "https://other.example"),
        )
      ).status,
    ).toBe(403);
    expect(fetcher).not.toHaveBeenCalled();
  });
  it("rejects an invalid account token rather than starting an authenticated voice session", async () => {
    vi.mocked(verifyAccountToken).mockRejectedValue(new Error("Expired"));
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    expect(
      (await createEphemeralSession(request("/api/live-session", {}, "Bearer expired"))).status,
    ).toBe(401);
    expect(fetcher).not.toHaveBeenCalled();
  });
});

describe("Private voice actions", () => {
  const send = {
    name: "send_email",
    id: "send-1",
    args: { to: "person@example.com", subject: "Hello", body: "Meet at 3", user_confirmed: true },
    conversation: [
      { role: "assistant", content: "To person@example.com. Subject Hello. Body Meet at 3." },
      { role: "user", content: "Yes, send it" },
    ],
  };
  it("requires sign-in and refuses browser-supplied user identities", async () => {
    expect((await executeEphemeralTool(request("/api/live-tool", send))).status).toBe(401);
    expect(
      (
        await executeEphemeralTool(
          request("/api/live-tool", { ...send, userId: "another-user" }, "Bearer valid"),
        )
      ).status,
    ).toBe(400);
    expect(gmailSend).not.toHaveBeenCalled();
  });
  it("sends for the verified account only after confirmation of the exact email", async () => {
    vi.mocked(gmailSend).mockResolvedValue({ connected: true, id: "email-1" });
    expect(
      (await executeEphemeralTool(request("/api/live-tool", send, "Bearer valid"))).status,
    ).toBe(200);
    expect(gmailSend).toHaveBeenCalledWith(
      "signed-in-user",
      "person@example.com",
      "Hello",
      "Meet at 3",
      undefined,
    );
  });
  it("refuses a changed recipient and explicit cancellation", async () => {
    const changed = await executeEphemeralTool(
      request(
        "/api/live-tool",
        { ...send, args: { ...send.args, to: "other@example.com" } },
        "Bearer valid",
      ),
    );
    expect((await changed.json()).ok).toBe(false);
    const cancelled = await executeEphemeralTool(
      request(
        "/api/live-tool",
        {
          ...send,
          conversation: [...send.conversation.slice(0, 1), { role: "user", content: "No, wait" }],
        },
        "Bearer valid",
      ),
    );
    expect((await cancelled.json()).ok).toBe(false);
    expect(gmailSend).not.toHaveBeenCalled();
  });
  it("does not execute arbitrary local or unknown server tools", async () => {
    expect(
      (
        await executeEphemeralTool(
          request("/api/live-tool", { ...send, name: "delete_note" }, "Bearer valid"),
        )
      ).status,
    ).toBe(400);
    expect(gmailSend).not.toHaveBeenCalled();
  });
});
