import { describe, expect, it } from "vitest";
import { isQuietTime, nextProactiveCall, type CallPreferences } from "@/lib/nirvana-calls";
import type { Task } from "@/lib/nirvana-store";
const p: CallPreferences = { enabled: true, reminders: true, checkIns: true, checkInTime: "10:00", quietEnabled: true, quietStart: "22:00", quietEnd: "08:00", lastCheckIn: null, emailAlerts: false, watchSenders: "", watchKeywords: "", watchImportant: false, emailSeen: [] };
const task: Task = { id: "water", title: "Drink water", due: new Date(2026, 10, 5, 9).toISOString(), done: false, createdAt: "" };
describe("Proactive Nirvana calls", () => {
  it("requires opt-in", () => expect(nextProactiveCall([task], { ...p, enabled: false }, new Date(2026, 10, 5, 11))).toBeNull());
  it("rings for due reminders", () => expect(nextProactiveCall([task], p, new Date(2026, 10, 5, 9))).toMatchObject({ reason: "reminder", message: "Drink water", taskId: "water" }));
  it("does not ring twice for a reminded task", () => expect(nextProactiveCall([{ ...task, reminded: true }], { ...p, checkIns: false }, new Date(2026, 10, 5, 11))).toBeNull());
  it("respects overnight quiet hours", () => { expect(isQuietTime(p, new Date(2026, 10, 5, 23))).toBe(true); expect(isQuietTime(p, new Date(2026, 10, 6, 7, 59))).toBe(true); expect(isQuietTime(p, new Date(2026, 10, 6, 8))).toBe(false); });
  it("defers reminders during quiet hours", () => expect(nextProactiveCall([task], p, new Date(2026, 10, 5, 23))).toBeNull());
  it("allows only one check-in per local day", () => expect(nextProactiveCall([], { ...p, lastCheckIn: "2026-11-05" }, new Date(2026, 10, 5, 11))).toBeNull());
  it("does not check in before the chosen time", () => expect(nextProactiveCall([], p, new Date(2026, 10, 5, 9, 59))).toBeNull());
  it("never rings for completed tasks", () => expect(nextProactiveCall([{ ...task, done: true }], { ...p, checkIns: false }, new Date(2026, 10, 5, 11))).toBeNull());
});