import { afterEach, expect, it, vi } from "vitest";
import { Route } from "@/routes/api/chat";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
async function chat() {
  const request = new Request("http://localhost:8080/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages: [{ id: "one", role: "user", parts: [{ type: "text", text: "Say hello" }] }],
    }),
  });
  const handlers = Route.options.server?.handlers;
  const handler = handlers && typeof handlers !== "function" ? handlers.POST : undefined;
  if (typeof handler !== "function") throw new Error("Missing chat handler");
  const result = await handler({ request } as Parameters<typeof handler>[0]);
  if (!(result instanceof Response)) throw new Error("Missing response");
  return result;
}
it("streams guest chat from Gemini without Lovable or a Supabase request", async () => {
  vi.stubEnv("GEMINI_API_KEY", "test-only");
  const fetch = vi.fn(
    async (_url: string, _options: RequestInit) =>
      new Response(
        'data: {"candidates":[{"content":{"role":"model","parts":[{"text":"Hello from Nirvana"}]},"finishReason":"STOP"}]}\n\n',
        { headers: { "Content-Type": "text/event-stream" } },
      ),
  );
  vi.stubGlobal("fetch", fetch);
  const result = await chat();
  expect(result.status).toBe(200);
  expect(await result.text()).toContain("Hello from Nirvana");
  expect(String(fetch.mock.calls[0]?.[0])).toContain("generativelanguage.googleapis.com");
});
it("returns a clear setup response without attempting an AI request when the key is absent", async () => {
  vi.stubEnv("GEMINI_API_KEY", "");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect((await chat()).status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
