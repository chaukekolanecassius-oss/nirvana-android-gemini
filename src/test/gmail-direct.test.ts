import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import {
  startGmailAuthorization,
  finishGmailAuthorization,
  completeGmailReceipt,
  gmailAccessToken,
  revokeGmail,
} from "@/lib/gmail-direct.server";
import { gmailProfile } from "@/lib/gmail.server";

const store = vi.hoisted(() => new Map<string, string>());
vi.mock("@/lib/appUserConnections.server", () => ({
  saveConnectionKeyForUser: async (user: string, id: string, value: string) => {
    store.set(`${user}:${id}`, value);
  },
  getConnectionKeyForUser: async (user: string, id: string) => store.get(`${user}:${id}`) || null,
  deleteConnectionForUser: async (user: string, id: string) => {
    store.delete(`${user}:${id}`);
  },
  consumeConnectionKeyForUser: async (user: string, id: string, expected: string) => {
    if (store.get(`${user}:${id}`) !== expected) throw new Error("Already used or mismatched");
    store.delete(`${user}:${id}`);
  },
  replaceConnectionKeyForUser: async (
    user: string,
    id: string,
    expected: string,
    value: string,
  ) => {
    if (store.get(`${user}:${id}`) !== expected) return false;
    store.set(`${user}:${id}`, value);
    return true;
  },
}));
beforeEach(() => {
  store.clear();
  for (const [key, value] of Object.entries({
    GOOGLE_CLIENT_ID: "test-client",
    GOOGLE_CLIENT_SECRET: "test-secret",
    APP_USER_CONNECTION_KEY_SECRET: Buffer.alloc(32, 8).toString("base64"),
    SUPABASE_SERVICE_ROLE_KEY: "test-role",
    SUPABASE_URL: "https://project.supabase.co",
    SUPABASE_PUBLISHABLE_KEY: "test-key",
    APP_ORIGIN: "https://nirvana.example",
  }))
    vi.stubEnv(key, value);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("Direct Gmail OAuth", () => {
  it("uses PKCE and consumes the state and confirmation only once for the initiating user", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        Response.json(
          url.includes("gmail.googleapis.com")
            ? { emailAddress: "alice@example.com" }
            : {
                access_token: "private-access",
                refresh_token: "private-refresh",
                expires_in: 3600,
              },
        ),
      ),
    );
    const nonce = "A".repeat(43);
    const { authorizationUrl } = await startGmailAuthorization(
      "alice",
      "https://nirvana.example",
      nonce,
    );
    const authorization = new URL(authorizationUrl);
    expect(authorization.hostname).toBe("accounts.google.com");
    expect(authorization.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authorization.searchParams.get("redirect_uri")).toBe(
      "https://nirvana.example/api/oauth/google/callback",
    );
    const request = new Request(
      "https://nirvana.example/api/oauth/google/callback?" +
        new URLSearchParams({
          state: authorization.searchParams.get("state")!,
          code: "google-once",
        }),
    );
    const returned = new URL(await finishGmailAuthorization(request));
    expect(returned.searchParams.get("_nirvana_native_nonce")).toBe(nonce);
    expect(returned.href).not.toContain("private-access");
    expect(returned.href).not.toContain("private-refresh");
    const receipt = returned.searchParams.get("code")!;
    await expect(completeGmailReceipt("bob", receipt)).rejects.toThrow();
    expect(await completeGmailReceipt("alice", receipt)).toEqual({ ok: true });
    await expect(completeGmailReceipt("alice", receipt)).rejects.toThrow();
    await expect(finishGmailAuthorization(request)).rejects.toThrow();
  });
  it("rejects expired or tampered state before exchanging any Google code", async () => {
    vi.useFakeTimers();
    const fetch = vi.fn();
    vi.stubGlobal("fetch", fetch);
    const { authorizationUrl } = await startGmailAuthorization("alice", "https://nirvana.example");
    const state = new URL(authorizationUrl).searchParams.get("state")!;
    vi.advanceTimersByTime(11 * 60_000);
    await expect(
      finishGmailAuthorization(
        new Request(
          "https://nirvana.example/api/oauth/google/callback?" +
            new URLSearchParams({ state, code: "test" }),
        ),
      ),
    ).rejects.toThrow();
    await expect(
      finishGmailAuthorization(
        new Request("https://nirvana.example/api/oauth/google/callback?state=invalid&code=test"),
      ),
    ).rejects.toThrow();
    expect(fetch).not.toHaveBeenCalled();
  });
  it("keeps provider API tokens isolated between users and requires reconnection of old gateway keys", async () => {
    for (const user of ["alice", "bob"])
      store.set(
        `${user}:google_mail`,
        JSON.stringify({
          provider: "google",
          refreshToken: `refresh-${user}`,
          accessToken: `access-${user}`,
          expiresAt: Date.now() + 3600_000,
        }),
      );
    const fetch = vi.fn(async (_url: string, options: RequestInit) =>
      Response.json({ emailAddress: new Headers(options.headers).get("authorization") }),
    );
    vi.stubGlobal("fetch", fetch);
    expect(await gmailProfile("alice")).toEqual({ connected: true, email: "Bearer access-alice" });
    expect(await gmailProfile("bob")).toEqual({ connected: true, email: "Bearer access-bob" });
    store.set("old:google_mail", "gateway-token");
    expect(await gmailAccessToken("old")).toBeNull();
    expect(await gmailAccessToken("guest")).toBeNull();
  });
  it("does not restore access when a token refresh races with disconnect", async () => {
    store.set(
      "alice:google_mail",
      JSON.stringify({
        provider: "google",
        refreshToken: "refresh-alice",
        accessToken: "old",
        expiresAt: 0,
      }),
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        store.delete("alice:google_mail");
        return Response.json({ access_token: "new", expires_in: 3600 });
      }),
    );
    expect(await gmailAccessToken("alice")).toBeNull();
    expect(store.has("alice:google_mail")).toBe(false);
  });
  it("revokes Google access and removes only the selected user's connection", async () => {
    store.set(
      "alice:google_mail",
      JSON.stringify({ provider: "google", refreshToken: "refresh-alice" }),
    );
    store.set("bob:google_mail", "bob-credentials");
    const fetch = vi.fn(
      async (_url: string, _options: RequestInit) => new Response("", { status: 200 }),
    );
    vi.stubGlobal("fetch", fetch);
    await revokeGmail("alice");
    expect(store.has("alice:google_mail")).toBe(false);
    expect(store.has("bob:google_mail")).toBe(true);
    expect(fetch.mock.calls[0]?.[0]).toBe("https://oauth2.googleapis.com/revoke");
  });
});
