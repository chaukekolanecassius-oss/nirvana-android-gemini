import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  bindLiveConnection,
  validateLiveUpgrade,
  type LiveSocket,
  type LiveConfig,
} from "@/lib/gemini-live.server";
import { encodePcm16, decodePcm16 } from "@/lib/pcm-audio";
import { emailWasConfirmed } from "@/lib/email-tools.server";
import { accountAuthorizationRedirect } from "@/lib/account-oauth.server";
import { encryptConnectionKey, decryptConnectionKey } from "@/lib/connectionKeyCrypto.server";

class Socket implements LiveSocket {
  readyState = 1;
  sent: Array<{
    type?: string;
    sampleRate?: number;
    setup?: { model: string; tools: Array<{ functionDeclarations: Array<{ name: string }> }> };
    realtimeInput?: { audio: { mimeType: string } };
    toolResponse?: { functionResponses: Array<{ response: { ok: boolean } }> };
  }> = [];
  message: (data: unknown) => void = () => {};
  closed: () => void = () => {};
  error: () => void = () => {};
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close() {
    this.readyState = 3;
  }
  onMessage(fn: typeof this.message) {
    this.message = fn;
  }
  onClose(fn: typeof this.closed) {
    this.closed = fn;
  }
  onError(fn: typeof this.error) {
    this.error = fn;
  }
  receive(event: object) {
    this.message(JSON.stringify(event));
  }
}
const config: LiveConfig = {
  key: "test-only",
  chatModel: "gemini-test",
  liveModel: "gemini-live-test",
  voice: "Kore",
};
async function session() {
  const browser = new Socket(),
    provider = new Socket();
  const jobs: Promise<unknown>[] = [];
  const connect = vi.fn(
    async (_url: string, _headers: Record<string, string>, _signal: AbortSignal) => provider,
  );
  bindLiveConnection(browser, config, { waitUntil: (task) => jobs.push(task) }, connect);
  browser.receive({ type: "app.start", context: "Saved note", persona: "" });
  await Promise.all(jobs);
  provider.receive({ setupComplete: {} });
  return { browser, provider, connect, jobs };
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Gemini voice transport", () => {
  beforeEach(() => vi.useFakeTimers());
  it("sets up direct Gemini audio and withholds Gmail tools for guests", async () => {
    const { browser, provider, connect } = await session();
    expect(connect.mock.calls[0]?.[0]).toContain("generativelanguage.googleapis.com");
    expect(provider.sent[0]?.setup?.model).toBe("models/gemini-live-test");
    const names = provider.sent[0]?.setup?.tools[0]?.functionDeclarations.map(
      (tool: { name: string }) => tool.name,
    );
    expect(names).toContain("add_note");
    expect(names).not.toContain("send_email");
    browser.receive({ type: "session.input_audio.append", audio: "AAAA" });
    expect(provider.sent.at(-1)?.realtimeInput?.audio.mimeType).toBe("audio/pcm;rate=16000");
    provider.receive({
      serverContent: {
        modelTurn: { parts: [{ inlineData: { data: "AAAA", mimeType: "audio/pcm;rate=24000" } }] },
        inputTranscription: { text: "Hello" },
        interrupted: true,
      },
    });
    expect(
      browser.sent.some((e) => e.type === "session.output_audio.delta" && e.sampleRate === 24000),
    ).toBe(true);
    expect(browser.sent.some((e) => e.type === "session.output_audio.clear")).toBe(true);
    browser.receive({ type: "session.close" });
  });
  it("validates tools and applies a repeated call ID once", async () => {
    const { browser, provider, jobs } = await session();
    const call = {
      toolCall: { functionCalls: [{ id: "note-1", name: "add_note", args: { text: "Buy milk" } }] },
    };
    provider.receive(call);
    await Promise.all(jobs);
    provider.receive(call);
    await Promise.all(jobs);
    expect(browser.sent.filter((e) => e.type === "app.nirvana.action")).toHaveLength(1);
    provider.receive({
      toolCall: { functionCalls: [{ id: "bad", name: "add_note", args: { text: "" } }] },
    });
    await Promise.all(jobs);
    expect(provider.sent.at(-1)?.toolResponse?.functionResponses[0]?.response.ok).toBe(false);
    expect(browser.sent.filter((e) => e.type === "app.nirvana.action")).toHaveLength(1);
    browser.receive({ type: "session.close" });
  });
  it("refuses an unconfirmed hang-up and waits for goodbye after confirmation", async () => {
    const { browser, provider, jobs } = await session();
    provider.receive({
      toolCall: { functionCalls: [{ id: "no", name: "end_call", args: { user_confirmed: true } }] },
    });
    await Promise.all(jobs);
    provider.receive({ serverContent: { turnComplete: true } });
    expect(browser.sent.some((e) => e.type === "app.nirvana.hangup")).toBe(false);
    provider.receive({
      serverContent: { outputTranscription: { text: "Are you sure you want me to hang up?" } },
    });
    provider.receive({ serverContent: { inputTranscription: { text: "Yes, go ahead." } } });
    provider.receive({
      toolCall: {
        functionCalls: [{ id: "yes", name: "end_call", args: { user_confirmed: true } }],
      },
    });
    await Promise.all(jobs);
    expect(browser.sent.some((e) => e.type === "app.nirvana.hangup")).toBe(false);
    provider.receive({ serverContent: { turnComplete: true } });
    expect(browser.sent.some((e) => e.type === "app.nirvana.hangup")).toBe(true);
    browser.receive({ type: "session.close" });
  });
  it("ends abandoned connections and rejects a different browser origin", async () => {
    const { browser, provider } = await session();
    vi.advanceTimersByTime(20_000);
    expect(browser.readyState).toBe(3);
    expect(provider.readyState).toBe(3);
    const request = new Request("https://nirvana.example/api/live", {
      headers: { origin: "https://attacker.example", upgrade: "websocket" },
    });
    expect(validateLiveUpgrade(request)?.status).toBe(403);
  });
});

describe("Microphone PCM", () => {
  it("clips and round-trips little-endian audio without corrupting negative samples", () => {
    const result = decodePcm16(encodePcm16(new Float32Array([-2, -0.5, 0, 0.5, 2])));
    expect([...result]).toEqual([-1, -0.5, 0, 0.5, 32767 / 32768]);
  });
  it("rejects an incomplete audio sample", () => expect(() => decodePcm16(btoa("a"))).toThrow());
});

describe("Email send confirmation", () => {
  const email = "To: person@example.com Subject: Hello Body: Meet at 3";
  it("accepts explicit confirmation for the exact email shown", () => {
    expect(
      emailWasConfirmed(
        [
          { role: "assistant", content: email },
          { role: "user", content: "Yes, send it" },
        ],
        "person@example.com",
        "Hello",
        "Meet at 3",
      ),
    ).toBe(true);
  });
  it.each(["no", "yes, don't send it", "wait", "hello", "okay but not yet"])(
    "blocks sending after %s",
    (content) => {
      expect(
        emailWasConfirmed(
          [
            { role: "assistant", content: email },
            { role: "user", content },
          ],
          "person@example.com",
          "Hello",
          "Meet at 3",
        ),
      ).toBe(false);
    },
  );
  it("blocks changing the body or recipient after confirmation", () => {
    const conversation = [
      { role: "assistant", content: email },
      { role: "user", content: "Yes" },
    ];
    expect(emailWasConfirmed(conversation, "other@example.com", "Hello", "Meet at 3")).toBe(false);
    expect(emailWasConfirmed(conversation, "person@example.com", "Hello", "Meet at 4")).toBe(false);
  });
});

describe("Native-compatible account authorization", () => {
  function request(destination?: string) {
    vi.stubEnv("SUPABASE_URL", "https://project.supabase.co");
    vi.stubEnv("SUPABASE_PUBLISHABLE_KEY", "test-key");
    vi.stubEnv("APP_ORIGIN", "https://nirvana.example");
    const state = "a".repeat(32),
      target = new URL(destination || "https://project.supabase.co/auth/v1/authorize");
    target.search = new URLSearchParams({
      provider: "google",
      redirect_to: `https://nirvana.example/auth?state=${state}`,
      code_challenge: "challenge",
    }).toString();
    return new Request(
      "https://nirvana.example/~oauth/initiate?" +
        new URLSearchParams({
          provider: "google",
          state,
          redirect_uri: "https://nirvana.example/auth",
          authorize_url: target.href,
        }),
    );
  }
  it("keeps the Supabase PKCE redirect and native state binding", () =>
    expect(accountAuthorizationRedirect(request())).toContain(
      "project.supabase.co/auth/v1/authorize",
    ));
  it.each(["https://attacker.example/auth/v1/authorize", "https://project.supabase.co/other"])(
    "rejects an untrusted destination %s",
    (url) => expect(() => accountAuthorizationRedirect(request(url))).toThrow(),
  );
});

describe("Provider token encryption", () => {
  it("encrypts tokens and rejects tampering", () => {
    vi.stubEnv("APP_USER_CONNECTION_KEY_SECRET", Buffer.alloc(32, 7).toString("base64"));
    const encrypted = encryptConnectionKey("private-refresh-token");
    expect(encrypted).not.toContain("private-refresh-token");
    expect(decryptConnectionKey(encrypted)).toBe("private-refresh-token");
    const damaged = Buffer.from(encrypted, "base64");
    damaged[damaged.length - 1]! ^= 1;
    expect(() => decryptConnectionKey(damaged.toString("base64"))).toThrow();
  });
  it("requires the correct encryption key length", () => {
    vi.stubEnv("APP_USER_CONNECTION_KEY_SECRET", "invalid");
    expect(() => encryptConnectionKey("token")).toThrow("32 random bytes");
  });
});
