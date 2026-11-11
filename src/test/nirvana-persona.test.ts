import { describe, expect, it } from "vitest";
import { defaultPersona, personaPrompt, sanitize } from "@/lib/nirvana-persona";

describe("persona", () => {
  it("defaults to Nirvana", () => {
    expect(defaultPersona.name).toBe("Nirvana");
    expect(personaPrompt(defaultPersona)).toContain("Your name is Nirvana");
  });
  it("uses a custom name", () => {
    expect(personaPrompt(sanitize({ name: "Zoe" }))).toContain("Your name is Zoe");
  });
  it("falls back to Nirvana when the name is blank", () => {
    expect(sanitize({ name: "   " }).name).toBe("Nirvana");
  });
});
