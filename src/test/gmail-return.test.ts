import { describe, expect, it } from "vitest";
import { Route } from "@/routes/api/oauth/google/return";

describe("Gmail callback remains a safe popup response", () => {
  it("keeps the nonce in the HTTPS request URL without redirecting or replacing it", async () => {
    const nonce = "A".repeat(43);
    const request = new Request(`https://nirvana.example/api/oauth/google/return?_nirvana_native_nonce=${nonce}&success=true&connector_id=google_mail&code=test-code`);
    const handlers = Route.options.server?.handlers;
    const handler = handlers && typeof handlers !== "function" ? handlers.GET : undefined;
    if (typeof handler !== "function") throw new Error("Missing Gmail callback handler");
    const response = await handler({ request } as Parameters<typeof handler>[0]);
    if (!(response instanceof Response)) throw new Error("Expected HTML response");
    expect(response.status).toBe(200);
    expect(response.headers.get("location")).toBeNull();
    expect(new URL(request.url).protocol).toBe("https:");
    expect(new URL(request.url).searchParams.get("_nirvana_native_nonce")).toBe(nonce);
    const html = await response.text();
    expect(html).toContain('window.opener.postMessage(m,window.location.origin)');
    expect(html).toContain('"code":"test-code"');
  });
  it("still escapes callback values instead of allowing script injection", async () => {
    const request = new Request(`https://nirvana.example/api/oauth/google/return?error=${encodeURIComponent('</script><script>evil()</script>')}`);
    const handlers = Route.options.server?.handlers;
    const handler = handlers && typeof handlers !== "function" ? handlers.GET : undefined;
    if (typeof handler !== "function") throw new Error("Missing Gmail callback handler");
    const response = await handler({ request } as Parameters<typeof handler>[0]);
    if (!(response instanceof Response)) throw new Error("Expected HTML response");
    const html = await response.text();
    expect(html).not.toContain('</script><script>evil()');
    expect(html).toContain('\\u003c/script>');
  });
});
