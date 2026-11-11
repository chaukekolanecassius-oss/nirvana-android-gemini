import { useSyncExternalStore } from "react";
import type { Task } from "@/lib/nirvana-store";

export type CallPreferences = { enabled: boolean; reminders: boolean; checkIns: boolean; checkInTime: string; quietEnabled: boolean; quietStart: string; quietEnd: string; lastCheckIn: string | null; emailAlerts: boolean; watchSenders: string; watchKeywords: string; watchImportant: boolean; emailSeen: string[] };
export type IncomingCall = { id: string; reason: "reminder" | "check-in" | "test" | "email"; message: string; taskId?: string; at: string };
export type CallRecord = IncomingCall & { outcome: "answered" | "declined" | "missed" | "snoozed" };
export type CallData = { preferences: CallPreferences; history: CallRecord[] };
const initial: CallData = { preferences: { enabled: false, reminders: true, checkIns: true, checkInTime: "10:00", quietEnabled: true, quietStart: "22:00", quietEnd: "08:00", lastCheckIn: null, emailAlerts: false, watchSenders: "", watchKeywords: "urgent, asap, invoice, payment due", watchImportant: false, emailSeen: [] }, history: [] };
const key = "nirvana-calls-v1";
let snapshot = initial;
let loaded = false;
let voiceBusy = false;
const listeners = new Set<() => void>();
function emit() { listeners.forEach(l => l()); }
export function getCallData() {
  if (!loaded && typeof window !== "undefined") {
    loaded = true;
    try { const saved = JSON.parse(localStorage.getItem(key) ?? "{}"); snapshot = { preferences: { ...initial.preferences, ...saved.preferences }, history: Array.isArray(saved.history) ? saved.history.slice(0, 50) : [] }; } catch { snapshot = initial; }
  }
  return snapshot;
}
export function updateCallData(fn: (d: CallData) => CallData) {
  snapshot = fn(getCallData());
  try { localStorage.setItem(key, JSON.stringify(snapshot)); } catch { /* device storage unavailable */ }
  emit();
}
export function useCallData() { return useSyncExternalStore(l => { listeners.add(l); return () => listeners.delete(l); }, getCallData, () => initial); }
export function setVoiceBusy(value: boolean) { voiceBusy = value; }
export function isVoiceBusy() { return voiceBusy; }
const minutes = (time: string) => { const [h, m] = time.split(":").map(Number); return (h ?? 0) * 60 + (m ?? 0); };
export function isQuietTime(p: CallPreferences, now: Date) {
  if (!p.quietEnabled) return false;
  const start = minutes(p.quietStart), end = minutes(p.quietEnd), current = now.getHours() * 60 + now.getMinutes();
  if (start === end) return true;
  return start < end ? current >= start && current < end : current >= start || current < end;
}
export const localDate = (now: Date) => `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
export function nextProactiveCall(tasks: Task[], p: CallPreferences, now: Date): Omit<IncomingCall, "id" | "at"> | null {
  if (!p.enabled || isQuietTime(p, now)) return null;
  const due = p.reminders ? tasks.filter(t => !t.done && !t.reminded && t.due && Number.isFinite(Date.parse(t.due)) && Date.parse(t.due) <= now.getTime()).sort((a, b) => Date.parse(a.due ?? "") - Date.parse(b.due ?? ""))[0] : undefined;
  if (due) return { reason: "reminder", message: due.title, taskId: due.id };
  if (p.checkIns && p.lastCheckIn !== localDate(now) && now.getHours() * 60 + now.getMinutes() >= minutes(p.checkInTime)) {
    const open = tasks.filter(t => !t.done);
    return { reason: "check-in", message: open.length ? `How are you doing? Let’s check in on ${open[0]?.title}.` : "How are you doing today? I’m here if you want to talk or plan your next step." };
  }
  return null;
}
export function recordCall(call: IncomingCall, outcome: CallRecord["outcome"]) {
  updateCallData(d => ({ ...d, history: [{ ...call, outcome }, ...d.history.filter(c => c.id !== call.id)].slice(0, 50) }));
}
// Android call bridge. Browser calls above retain their original behavior.
export type NativeCall = IncomingCall & { name: string };
export type ScheduledNativeCall = NativeCall & { atMillis: number };
export type NativeCallStatus = {
  notificationsGranted: boolean;
  fullScreenAllowed: boolean;
  exactAlarmsAllowed: boolean;
  channelEnabled: boolean;
  systemRingtone: boolean;
};
export type NativeCallAction = {
  eventId: string;
  call: NativeCall;
  action: "answer" | "decline" | "missed";
  createdAtMillis: number;
  canStartVoice?: boolean;
};
type ListenerHandle = { remove: () => void | Promise<void> };
export type NativeCallsPlugin = {
  getStatus: () => Promise<NativeCallStatus>;
  requestCallPermissions: () => Promise<NativeCallStatus>;
  openSettings: (options: {
    section: "notifications" | "fullScreen" | "exactAlarms";
  }) => Promise<void>;
  presentIncomingCall: (options: { call: NativeCall }) => Promise<void>;
  replaceSchedule: (options: { enabled: boolean; calls: ScheduledNativeCall[] }) => Promise<void>;
  getPendingActions: () => Promise<{ events: unknown[] }>;
  ackAction: (options: { eventId: string }) => Promise<void>;
  cancelIncomingCall: (options: { callId: string }) => Promise<void>;
  setVoiceBusy: (options: { busy: boolean }) => Promise<void>;
  scheduleTestCall: (options: { delaySeconds: number }) => Promise<void>;
  addListener?: (
    name: "callAction",
    listener: () => void,
  ) => Promise<ListenerHandle> | ListenerHandle;
};
type NativeCallsCapacitor = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { NirvanaCalls?: NativeCallsPlugin };
};

export function nativeCallsPlugin(): NativeCallsPlugin | null {
  if (typeof window === "undefined") return null;
  const capacitor = (window as Window & { Capacitor?: NativeCallsCapacitor }).Capacitor;
  if (capacitor?.isNativePlatform?.() !== true || capacitor.getPlatform?.() !== "android")
    return null;
  const plugin = capacitor.Plugins?.NirvanaCalls;
  return plugin &&
    typeof plugin.getPendingActions === "function" &&
    typeof plugin.replaceSchedule === "function"
    ? plugin
    : null;
}

const subscribeToNativeCalls = () => () => {};
const noNativeCallsOnServer = () => null;
export function useNativeCallsPlugin() {
  return useSyncExternalStore(subscribeToNativeCalls, nativeCallsPlugin, noNativeCallsOnServer);
}

export async function setNativeVoiceBusy(busy: boolean) {
  await nativeCallsPlugin()?.setVoiceBusy({ busy });
}

function timeParts(value: string): [number, number] | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return null;
  const hours = Number(match[1]),
    minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? [hours, minutes] : null;
}

/** Keep the original occurrence ID when quiet hours move a call to the next allowed time. */
export function outsideQuietHours(atMillis: number, preferences: CallPreferences): number | null {
  const candidate = new Date(atMillis);
  if (!preferences.quietEnabled || !isQuietTime(preferences, candidate)) return atMillis;
  const end = timeParts(preferences.quietEnd);
  if (!end || preferences.quietStart === preferences.quietEnd) return null;
  for (let day = 0; day < 3; day++) {
    const next = new Date(candidate);
    next.setHours(end[0], end[1], 0, 0);
    if (next.getTime() <= candidate.getTime()) next.setDate(next.getDate() + 1);
    if (!isQuietTime(preferences, next)) return next.getTime();
    candidate.setTime(next.getTime());
  }
  return null;
}

export function buildNativeSchedule(
  tasks: Task[],
  preferences: CallPreferences,
  name: string,
  now = new Date(),
): ScheduledNativeCall[] {
  if (!preferences.enabled) return [];
  const calls: ScheduledNativeCall[] = [];
  const earliest = now.getTime() + 1000;
  if (preferences.reminders)
    for (const task of tasks) {
      const due = task.due ? Date.parse(task.due) : NaN;
      if (task.done || task.reminded || !Number.isFinite(due)) continue;
      const atMillis = outsideQuietHours(Math.max(due, earliest), preferences);
      if (atMillis !== null)
        calls.push({
          id: `reminder:${task.id}:${due}`,
          reason: "reminder",
          taskId: task.id,
          message: task.title,
          at: new Date(due).toISOString(),
          name,
          atMillis,
        });
    }
  const checkIn = timeParts(preferences.checkInTime);
  if (preferences.checkIns && checkIn)
    for (let day = 0; day < 7; day++) {
      const at = new Date(now);
      at.setDate(at.getDate() + day);
      at.setHours(checkIn[0], checkIn[1], 0, 0);
      const date = localDate(at);
      if (preferences.lastCheckIn && date <= preferences.lastCheckIn) continue;
      const atMillis = outsideQuietHours(Math.max(at.getTime(), earliest), preferences);
      if (atMillis === null) continue;
      const open = tasks.find((task) => !task.done);
      calls.push({
        id: `check-in:${date}`,
        reason: "check-in",
        at: at.toISOString(),
        name,
        atMillis,
        message: open
          ? `How are you doing? Let’s check in on ${open.title}.`
          : "How are you doing today? I’m here if you want to talk or plan your next step.",
      });
    }
  return calls.sort((a, b) => a.atMillis - b.atMillis || a.id.localeCompare(b.id)).slice(0, 64);
}

// Serialize updates so a slower, older snapshot cannot overwrite a newer schedule.
let scheduleUpdate = Promise.resolve();
export function syncNativeSchedule(enabled: boolean, calls: ScheduledNativeCall[]) {
  const plugin = nativeCallsPlugin();
  if (!plugin) return Promise.resolve();
  const update = scheduleUpdate
    .catch(() => {})
    .then(() => plugin.replaceSchedule({ enabled, calls }));
  scheduleUpdate = update;
  return update;
}

export function parseNativeAction(raw: unknown): NativeCallAction | null {
  if (!raw || typeof raw !== "object") return null;
  const event = raw as Partial<NativeCallAction>;
  const call = event.call;
  if (
    typeof event.eventId !== "string" ||
    !event.eventId ||
    event.eventId.length > 256 ||
    !["answer", "decline", "missed"].includes(String(event.action)) ||
    typeof event.createdAtMillis !== "number" ||
    !Number.isFinite(event.createdAtMillis) ||
    event.createdAtMillis < 0 ||
    (event.canStartVoice !== undefined && typeof event.canStartVoice !== "boolean") ||
    !call ||
    typeof call !== "object" ||
    typeof call.id !== "string" ||
    !call.id ||
    call.id.length > 256 ||
    !["reminder", "check-in", "test", "email"].includes(call.reason) ||
    typeof call.message !== "string" ||
    call.message.length > 2000 ||
    typeof call.at !== "string" ||
    !Number.isFinite(Date.parse(call.at)) ||
    typeof call.name !== "string" ||
    call.name.length > 100 ||
    (call.taskId !== undefined && typeof call.taskId !== "string")
  )
    return null;
  return event as NativeCallAction;
}

export function nativeAnswerReadiness(
  event: NativeCallAction,
  state: { now: number; visible: boolean; focused: boolean; audioMounted: boolean; busy: boolean },
) {
  if (event.canStartVoice === false) return "expired";
  if (state.now - event.createdAtMillis > 120_000 || event.createdAtMillis - state.now > 60_000)
    return "expired";
  if (!state.visible || !state.focused || !state.audioMounted || state.busy) return "wait";
  return "start";
}

/** A failed ack must never invoke voice a second time on the next foreground drain. */
export function createNativeActionDrainer() {
  const handled = new Set<string>();
  let running = false;
  return async (
    plugin: NativeCallsPlugin,
    handle: (event: NativeCallAction) => boolean | Promise<boolean>,
  ) => {
    if (running) return;
    running = true;
    try {
      const { events } = await plugin.getPendingActions();
      for (const raw of Array.isArray(events) ? events : []) {
        const event = parseNativeAction(raw);
        if (!event) continue;
        if (!handled.has(event.eventId)) {
          if (!(await handle(event))) continue;
          handled.add(event.eventId);
        }
        await plugin.ackAction({ eventId: event.eventId });
      }
    } finally {
      running = false;
    }
  };
}
