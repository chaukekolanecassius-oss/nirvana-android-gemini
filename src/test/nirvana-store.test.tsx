import { describe, expect, it } from "vitest";
import { applyAction, type NirvanaData } from "@/lib/nirvana-store";

const base: NirvanaData = { tasks: [], notes: [], facts: [], plans: [] };

describe("Nirvana actions", () => {
  it("adds a reminder with its due time", () => {
    const d = applyAction({ kind: "add_task", id: "1", title: "Call mom", due: "2026-11-05T18:00:00+02:00" }, base);
    expect(d.tasks[0]).toMatchObject({ title: "Call mom", due: "2026-11-05T18:00:00+02:00", done: false });
  });
  it("completes a to-do by partial title", () => {
    const d1 = applyAction({ kind: "add_task", id: "1", title: "Buy groceries", due: null }, base);
    expect(applyAction({ kind: "complete_task", match: "grocer" }, d1).tasks[0]?.done).toBe(true);
  });
  it("does not remember the same fact twice", () => {
    const d1 = applyAction({ kind: "remember", id: "1", fact: "Loves hiking" }, base);
    expect(applyAction({ kind: "remember", id: "2", fact: "Loves hiking" }, d1).facts).toHaveLength(1);
  });
});
