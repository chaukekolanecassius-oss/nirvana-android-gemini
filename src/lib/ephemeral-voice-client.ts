import { tool, type Tool } from "ai";
import { z } from "zod";
import {
  bindLiveSession,
  buildLocalLiveTools,
  type LiveSocket,
  type LiveConnector,
} from "./live-session";
import type { VoiceTransport } from "./voice-transport";

const privateNames = new Set([
  "check_email",
  "read_email",
  "send_email",
  "draft_email",
  "manage_email",
]);

const connect: LiveConnector = (address, _headers, signal) =>
  new Promise((resolve, reject) => {
    signal.throwIfAborted();
    const socket = new WebSocket(address);
    socket.binaryType = "arraybuffer";
    const abort = () => {
      socket.close();
      reject(new Error("Voice connection cancelled"));
    };
    signal.addEventListener("abort", abort, { once: true });
    socket.addEventListener("close", () => signal.removeEventListener("abort", abort));
    socket.addEventListener("error", () => reject(new Error("Gemini voice connection failed")));
    socket.addEventListener("open", () => {
      if (signal.aborted) return abort();
      resolve({
        get readyState() {
          return socket.readyState;
        },
        send(data) {
          if (socket.bufferedAmount > 256 * 1024) throw new Error("Voice connection is too slow");
          socket.send(data);
        },
        close(code, reason) {
          socket.close(code, reason);
        },
        onMessage(handler) {
          let queue = Promise.resolve();
          socket.addEventListener("message", (event) => {
            queue = queue
              .then(async () => {
                const data =
                  typeof event.data === "string"
                    ? event.data
                    : event.data instanceof Blob
                      ? await event.data.text()
                      : new TextDecoder().decode(event.data);
                handler(data);
              })
              .catch(() => socket.close(1002, "Invalid voice message"));
          });
        },
        onClose(handler) {
          socket.addEventListener("close", handler);
        },
        onError(handler) {
          socket.addEventListener("error", handler);
        },
      });
    });
  });

/** Reuses the existing live protocol, tools and hang-up protections over a direct temporary-token connection. */
export function createEphemeralVoiceTransport(headers: Record<string, string>): VoiceTransport {
  let state = 0;
  let receive: (data: unknown) => void = () => {};
  let disconnected: () => void = () => {};
  let failed: () => void = () => {};
  const transport: VoiceTransport = {
    get readyState() {
      return state;
    },
    get bufferedAmount() {
      return 0;
    },
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send(data) {
      if (state === 1) receive(data);
    },
    close() {
      if (state === 3) return;
      state = 3;
      disconnected();
      transport.onclose?.();
    },
  };
  const browser: LiveSocket = {
    get readyState() {
      return state;
    },
    send(data) {
      if (state === 1) transport.onmessage?.({ data });
    },
    close() {
      transport.close();
    },
    onMessage(handler) {
      receive = handler;
    },
    onClose(handler) {
      disconnected = handler;
    },
    onError(handler) {
      failed = handler;
    },
  };
  bindLiveSession(
    browser,
    async (event, controls, signal) => {
      const result = await fetch("/api/live-session", {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ context: event["context"] || "", persona: event["persona"] || "" }),
        cache: "no-store",
        signal,
      });
      if (!result.ok) throw new Error("Gemini voice couldn't start");
      const session = (await result.json()) as {
        token: string;
        setup: Record<string, unknown>;
      };
      if (
        typeof session.token !== "string" ||
        !/^\S{16,32768}$/.test(session.token) ||
        !session.setup
      )
        throw new Error("Invalid temporary voice setup");
      const tools: Record<string, Tool> = buildLocalLiveTools(controls);
      const declarations = session.setup["tools"] as Array<{
        functionDeclarations: Array<{ name: string }>;
      }>;
      for (const declaration of declarations?.[0]?.functionDeclarations || []) {
        if (!privateNames.has(declaration.name)) continue;
        tools[declaration.name] = tool({
          inputSchema: z.unknown(),
          execute: async (args, options) => {
            const reply = await fetch("/api/live-tool", {
              method: "POST",
              headers: { ...headers, "Content-Type": "application/json" },
              body: JSON.stringify({
                name: declaration.name,
                id: options.toolCallId,
                args,
                conversation: controls.conversation(),
              }),
              cache: "no-store",
              signal: options.abortSignal ?? null,
            });
            if (!reply.ok) throw new Error("Private voice action failed");
            return reply.json();
          },
        });
      }
      const endpoint = new URL(
        "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained",
      );
      endpoint.searchParams.set("access_token", session.token);
      return { address: endpoint.href, setup: session.setup, tools };
    },
    {
      waitUntil(task) {
        void task.catch(() => {
          failed();
          transport.close();
        });
      },
    },
    connect,
  );
  queueMicrotask(() => {
    if (state !== 0) return;
    state = 1;
    transport.onopen?.();
  });
  return transport;
}
