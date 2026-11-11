import { defineWebSocketHandler } from "nitro";
import {
  bindLiveConnection,
  getLiveConfig,
  validateLiveUpgrade,
} from "../../../src/lib/gemini-live.server";
import { connectGemini } from "../../../src/lib/live-socket.server";

type Handlers = {
  message?: (data: unknown) => void;
  close?: () => void;
  error?: () => void;
  closed: boolean;
};
const connections = new Map<string, Handlers>();

export default defineWebSocketHandler({
  upgrade(request) {
    return validateLiveUpgrade(request) || undefined;
  },
  open(peer) {
    const handlers: Handlers = { closed: false };
    connections.set(peer.id, handlers);
    try {
      bindLiveConnection(
        {
          get readyState() {
            return handlers.closed ? 3 : 1;
          },
          send(data) {
            peer.send(data);
          },
          close(code, reason) {
            handlers.closed = true;
            peer.close(code, reason);
          },
          onMessage(fn) {
            handlers.message = fn;
          },
          onClose(fn) {
            handlers.close = fn;
          },
          onError(fn) {
            handlers.error = fn;
          },
        },
        getLiveConfig(),
        {
          waitUntil(task) {
            void task.catch(() => peer.close(1011, "Voice action failed"));
          },
        },
        connectGemini,
      );
    } catch {
      peer.send(
        JSON.stringify({
          type: "app.error",
          error: { message: "Gemini voice isn't configured on the server yet." },
        }),
      );
      peer.close(1011, "Voice configuration unavailable");
    }
  },
  message(peer, message) {
    connections.get(peer.id)?.message?.(message.text());
  },
  close(peer) {
    const handlers = connections.get(peer.id);
    if (handlers) {
      handlers.closed = true;
      handlers.close?.();
    }
    connections.delete(peer.id);
  },
  error(peer) {
    connections.get(peer.id)?.error?.();
  },
});
