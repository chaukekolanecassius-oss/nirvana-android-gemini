import { describe, expect, it } from "vitest";
import { gmailConnectInput, gmailReturnUrl } from "@/lib/gmail-oauth";

const nonce = "A".repeat(41) + "_-";

describe("Gmail native return input", () => {
  it("accepts omitted web input and exactly 43 base64url characters", () => {
    expect(gmailConnectInput.parse(undefined)).toBeUndefined();
    expect(gmailConnectInput.parse({})).toEqual({});
    expect(gmailConnectInput.parse({ nativeReturnNonce: nonce })).toEqual({ nativeReturnNonce: nonce });
  });
  it.each([null, [], "nonce", { returnUrl: "https://other.example" },
    { nativeReturnNonce: nonce, extra: true }, { nativeReturnNonce: null },
    { nativeReturnNonce: 123 }, { nativeReturnNonce: "A".repeat(42) },
    { nativeReturnNonce: "A".repeat(44) }, { nativeReturnNonce: "A".repeat(42) + "+" },
    { nativeReturnNonce: "A".repeat(42) + "/" }, { nativeReturnNonce: "A".repeat(42) + "=" },
    { nativeReturnNonce: "A".repeat(43) + "\n" },
  ])("rejects invalid or extra input %j", (input) => {
    expect(() => gmailConnectInput.parse(input)).toThrow();
  });
  it("keeps the fixed same-origin callback with only the encoded nonce query", () => {
    const url = new URL(gmailReturnUrl("https://nirvana.example", nonce));
    expect(url.origin).toBe("https://nirvana.example");
    expect(url.pathname).toBe("/api/oauth/google/return");
    expect(url.search).toBe(`?_nirvana_native_nonce=${encodeURIComponent(nonce)}`);
  });
  it("leaves the web callback unchanged", () => {
    expect(gmailReturnUrl("https://nirvana.example")).toBe("https://nirvana.example/api/oauth/google/return");
  });
});
