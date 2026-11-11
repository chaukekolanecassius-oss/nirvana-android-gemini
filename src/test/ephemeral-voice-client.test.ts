import { afterEach, expect, it, vi } from "vitest";
import { createEphemeralVoiceTransport } from "@/lib/ephemeral-voice-client";
import type { VoiceTransport } from "@/lib/voice-transport";

class ProviderSocket {
  static instances: ProviderSocket[] = [];
  readyState = 0;
  bufferedAmount = 0;
  binaryType = "arraybuffer";
  sent: Array<Record<string, unknown>> = [];
  handlers = new Map<string, Array<(event: { data?: unknown }) => void>>();
  constructor(readonly address: string) {
    ProviderSocket.instances.push(this);
  }
  addEventListener(name: string, handler: (event: { data?: unknown }) => void) {
    this.handlers.set(name, [...(this.handlers.get(name) || []), handler]);
  }
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  open() {
    this.readyState = 1;
    this.dispatch("open");
  }
  receive(event: object) {
    this.dispatch("message", { data: new TextEncoder().encode(JSON.stringify(event)).buffer });
  }
  close() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.dispatch("close");
  }
  dispatch(name: string, event: { data?: unknown } = {}) {
    for (const fn of this.handlers.get(name) || []) fn(event);
  }
}
let transport: VoiceTransport | undefined;
afterEach(() => {
  transport?.close();
  transport = undefined;
  ProviderSocket.instances = [];
  vi.unstubAllGlobals();
});

it("connects with a temporary token and applies repeated local and private action IDs once", async () => {
  vi.stubGlobal("WebSocket", ProviderSocket);
  const fetcher = vi.fn(async (url: string, _init?: RequestInit) =>
    Response.json(
      url === "/api/live-session"
        ? {
            token: "authTokens/one-use-token",
            setup: {
              model: "models/gemini-live-test",
              tools: [{ functionDeclarations: [{ name: "add_note" }, { name: "send_email" }] }],
            },
          }
        : { ok: true, summary: "Sent" },
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  const events: Array<Record<string, unknown>> = [];
  transport = createEphemeralVoiceTransport({ Authorization: "Bearer user-session" });
  transport.onmessage = ({ data }) => events.push(JSON.parse(data));
  transport.onopen = () =>
    transport?.send(JSON.stringify({ type: "app.start", context: "Saved context", persona: "" }));
  await vi.waitFor(() => expect(ProviderSocket.instances).toHaveLength(1));
  const provider = ProviderSocket.instances[0]!;
  expect(provider.address).toContain("BidiGenerateContentConstrained");
  expect(new URL(provider.address).searchParams.get("access_token")).toBe(
    "authTokens/one-use-token",
  );
  expect(new URL(provider.address).searchParams.has("key")).toBe(false);
  provider.open();
  await vi.waitFor(() => expect(provider.sent[0]).toHaveProperty("setup"));
  provider.receive({ setupComplete: {} });
  await vi.waitFor(() =>
    expect(events.some((event) => event["type"] === "gateway.session.created")).toBe(true),
  );
  const note = {
    toolCall: { functionCalls: [{ id: "note-1", name: "add_note", args: { text: "Buy milk" } }] },
  };
  provider.receive(note);
  await vi.waitFor(() =>
    expect(events.filter((event) => event["type"] === "app.nirvana.action")).toHaveLength(1),
  );
  provider.receive(note);
  provider.receive({
    serverContent: {
      outputTranscription: { text: "To person@example.com. Subject Hello. Body Meet at 3." },
    },
  });
  provider.receive({ serverContent: { inputTranscription: { text: "Yes, send it" } } });
  const email = {
    toolCall: {
      functionCalls: [
        {
          id: "send-1",
          name: "send_email",
          args: {
            to: "person@example.com",
            subject: "Hello",
            body: "Meet at 3",
            user_confirmed: true,
          },
        },
      ],
    },
  };
  provider.receive(email);
  await vi.waitFor(() =>
    expect(fetcher.mock.calls.filter((call) => call[0] === "/api/live-tool")).toHaveLength(1),
  );
  provider.receive(email);
  await vi.waitFor(() =>
    expect(provider.sent.filter((event) => event["toolResponse"])).toHaveLength(4),
  );
  expect(events.filter((event) => event["type"] === "app.nirvana.action")).toHaveLength(1);
  expect(fetcher.mock.calls.filter((call) => call[0] === "/api/live-tool")).toHaveLength(1);
  const actionRequest = fetcher.mock.calls.find((call) => call[0] === "/api/live-tool")![1]!;
  expect(actionRequest.headers).toHaveProperty("Authorization", "Bearer user-session");
  const body = JSON.parse(String(actionRequest.body));
  expect(body.conversation.at(-1)).toEqual({ role: "user", content: "Yes, send it" });
  expect(body).not.toHaveProperty("userId");
});
