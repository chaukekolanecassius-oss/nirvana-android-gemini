import { afterEach, describe, expect, it, vi } from "vitest";
import {
  buildNativeSchedule,
  createNativeActionDrainer,
  nativeAnswerReadiness,
  nativeCallsPlugin,
  outsideQuietHours,
  parseNativeAction,
  type NativeCallAction,
  type NativeCallsPlugin,
} from "@/lib/native-calls";
import { getCallData, type CallPreferences } from "@/lib/nirvana-calls";
import type { Task } from "@/lib/nirvana-store";

const preferences = (patch: Partial<CallPreferences> = {}): CallPreferences => ({
  ...getCallData().preferences,
  enabled: true,
  reminders: true,
  checkIns: false,
  quietEnabled: false,
  lastCheckIn: null,
  ...patch,
});
const task = (id: string, due: Date, patch: Partial<Task> = {}): Task => ({
  id,
  title: "Take a break",
  due: due.toISOString(),
  done: false,
  reminded: false,
  createdAt: due.toISOString(),
  ...patch,
});
const now = new Date(2026, 10, 6, 12);
const event = (): NativeCallAction => ({
  eventId: "event-1",
  action: "answer",
  createdAtMillis: now.getTime(),
  call: { id: "call-1", reason: "test", message: "Hello", at: now.toISOString(), name: "Nirvana" },
});
const nativeWindow = window as Window & { Capacitor?: unknown };
afterEach(() => {
  delete nativeWindow.Capacitor;
  vi.restoreAllMocks();
});

describe("native call scheduling", () => {
  it("keeps reminder identity stable across stale snapshots and quiet-hour deferral", () => {
    const due = new Date(2026, 10, 6, 23);
    const p = preferences({ quietEnabled: true, quietStart: "22:00", quietEnd: "08:00" });
    const first = buildNativeSchedule([task("task-1", due)], p, "Nirvana", now)[0]!;
    const second = buildNativeSchedule(
      [task("task-1", due)],
      p,
      "Nirvana",
      new Date(2026, 10, 7, 1),
    )[0]!;
    expect(first.id).toBe(second.id);
    expect(first.at).toBe(due.toISOString());
    expect(new Date(first.atMillis)).toEqual(new Date(2026, 10, 7, 8));
    expect(second.atMillis).toBe(first.atMillis);
  });
  it("uses a new identity after snoozing and filters completed, reminded or invalid tasks", () => {
    const first = buildNativeSchedule([task("task-1", now)], preferences(), "Nirvana", now)[0]!;
    const changed = buildNativeSchedule(
      [task("task-1", new Date(now.getTime() + 600_000))],
      preferences(),
      "Nirvana",
      now,
    )[0]!;
    expect(changed.id).not.toBe(first.id);
    expect(
      buildNativeSchedule(
        [
          task("done", now, { done: true }),
          task("reminded", now, { reminded: true }),
          task("invalid", now, { due: "invalid" }),
        ],
        preferences(),
        "Nirvana",
        now,
      ),
    ).toEqual([]);
    expect(
      buildNativeSchedule([task("task", now)], preferences({ enabled: false }), "Nirvana", now),
    ).toEqual([]);
  });
  it("defers overdue reminders until quiet hours end and treats equal hours as all-day quiet", () => {
    const quiet = preferences({ quietEnabled: true, quietStart: "22:00", quietEnd: "08:00" });
    const at = new Date(2026, 10, 7, 2);
    expect(outsideQuietHours(at.getTime(), quiet)).toBe(new Date(2026, 10, 7, 8).getTime());
    expect(outsideQuietHours(at.getTime(), { ...quiet, quietStart: "08:00" })).toBeNull();
    expect(
      buildNativeSchedule([task("old", now)], { ...quiet, quietStart: "08:00" }, "Nirvana", at),
    ).toEqual([]);
  });
  it("schedules seven local daily check-ins with deterministic IDs and skips completed days", () => {
    const p = preferences({ checkIns: true, checkInTime: "10:00" });
    const calls = buildNativeSchedule([], p, "Nirvana", now);
    expect(calls).toHaveLength(7);
    expect(calls[0]!.id).toBe("check-in:2026-11-06");
    expect(calls[0]!.atMillis).toBeGreaterThan(now.getTime());
    expect(calls[1]!.atMillis).toBe(new Date(2026, 10, 7, 10).getTime());
    expect(
      buildNativeSchedule([], { ...p, lastCheckIn: "2026-11-06" }, "Nirvana", now),
    ).toHaveLength(6);
  });
  it("does not activate the native path on web or without the plugin", () => {
    expect(nativeCallsPlugin()).toBeNull();
    nativeWindow.Capacitor = {
      isNativePlatform: () => false,
      getPlatform: () => "web",
      Plugins: { NirvanaCalls: {} },
    };
    expect(nativeCallsPlugin()).toBeNull();
    nativeWindow.Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {},
    };
    expect(nativeCallsPlugin()).toBeNull();
  });
});

describe("native answer delivery", () => {
  it("waits for foreground, focus, audio mount and a free voice instance, then expires old answers", () => {
    const state = {
      now: now.getTime(),
      visible: true,
      focused: true,
      audioMounted: true,
      busy: false,
    };
    expect(nativeAnswerReadiness(event(), state)).toBe("start");
    for (const patch of [
      { visible: false },
      { focused: false },
      { audioMounted: false },
      { busy: true },
    ])
      expect(nativeAnswerReadiness(event(), { ...state, ...patch })).toBe("wait");
    expect(nativeAnswerReadiness(event(), { ...state, now: state.now + 120_001 })).toBe("expired");
  });
  it("honors a native veto without attempting voice", () => {
    expect(
      nativeAnswerReadiness(
        { ...event(), canStartVoice: false },
        { now: now.getTime(), visible: true, focused: true, audioMounted: true, busy: false },
      ),
    ).toBe("expired");
    expect(parseNativeAction({ ...event(), canStartVoice: "false" })).toBeNull();
  });
  it("invokes a handler once across failed acknowledgement and concurrent drains", async () => {
    const ack = vi
      .fn()
      .mockRejectedValueOnce(new Error("Bridge retry"))
      .mockResolvedValue(undefined);
    const plugin = {
      getPendingActions: vi.fn().mockResolvedValue({ events: [event()] }),
      ackAction: ack,
    } as unknown as NativeCallsPlugin;
    const drain = createNativeActionDrainer();
    const start = vi.fn().mockReturnValue(true);
    await expect(drain(plugin, start)).rejects.toThrow("Bridge retry");
    await Promise.all([drain(plugin, start), drain(plugin, start)]);
    expect(start).toHaveBeenCalledTimes(1);
    expect(ack).toHaveBeenCalledTimes(2);
  });
  it("leaves a not-ready answer unacknowledged until the handler starts it", async () => {
    const ack = vi.fn().mockResolvedValue(undefined);
    const plugin = {
      getPendingActions: vi.fn().mockResolvedValue({ events: [event()] }),
      ackAction: ack,
    } as unknown as NativeCallsPlugin;
    const drain = createNativeActionDrainer();
    await drain(plugin, () => false);
    expect(ack).not.toHaveBeenCalled();
    await drain(plugin, () => {
      expect(ack).not.toHaveBeenCalled();
      return true;
    });
    expect(ack).toHaveBeenCalledWith({ eventId: "event-1" });
  });
  it("rejects malformed native events before history or voice handling", () => {
    expect(parseNativeAction(event())).toEqual(event());
    expect(parseNativeAction({ ...event(), action: "execute" })).toBeNull();
    expect(parseNativeAction({ ...event(), call: { ...event().call, at: "invalid" } })).toBeNull();
    expect(parseNativeAction({ ...event(), createdAtMillis: NaN })).toBeNull();
  });
});
