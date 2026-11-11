import { describe, expect, it } from "vitest";
import { connectionState, filterServices } from "@/lib/nirvana-connections";
describe("Personal connections", () => {
  it("requires private sign-in before connecting a personal service", () => {
    expect(connectionState(false, true)).toBe("sign-in-needed");
  });
  it("does not treat sign-in as a provider connection", () => {
    expect(connectionState(true, false)).toBe("setup-needed");
  });
  it("finds Gmail in email but not messages", () => {
    expect(filterServices("gmail", "Email").map(s => s.id)).toEqual(["google_mail"]);
    expect(filterServices("gmail", "Messages")).toEqual([]);
  });
});