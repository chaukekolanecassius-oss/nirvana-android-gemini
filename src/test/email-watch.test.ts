import { describe, expect, it } from "vitest";
import { parseList, specialReason } from "@/lib/email-watch";
const email = { id: "1", from: "Jane Boss <boss@work.com>", subject: "Hello", snippet: "see you", important: false };
const rules = { senders: [], keywords: [], gmailImportant: false };
describe("Special email calls", () => {
  it("calls for a watched sender address", () => expect(specialReason(email, { ...rules, senders: ["boss@work.com"] })).toBe("from boss@work.com"));
  it("calls for a watched keyword in the subject", () => expect(specialReason({ ...email, subject: "URGENT: invoice" }, { ...rules, keywords: ["urgent"] })).toBe("mentions “urgent”"));
  it("ignores Gmail-important unless enabled", () => { expect(specialReason({ ...email, important: true }, rules)).toBeNull(); expect(specialReason({ ...email, important: true }, { ...rules, gmailImportant: true })).not.toBeNull(); });
  it("stays quiet for ordinary emails", () => expect(specialReason(email, { senders: ["mom"], keywords: ["asap"], gmailImportant: false })).toBeNull());
  it("parses comma lists", () => expect(parseList(" A@x.com, Mom\n,")).toEqual(["a@x.com", "mom"]));
});
