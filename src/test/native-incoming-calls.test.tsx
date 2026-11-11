import { act, cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NirvanaIncomingCalls } from "@/components/NirvanaIncomingCalls";
import { getCallData, setVoiceBusy, updateCallData } from "@/lib/nirvana-calls";
import { updateData } from "@/lib/nirvana-store";
import type { NativeCallAction } from "@/lib/native-calls";

const mocks = vi.hoisted(() => ({
  start: vi.fn(),
  stop: vi.fn(),
  ring: vi.fn(),
  audioRef: { current: null },
  events: [] as NativeCallAction[],
  ack: vi.fn(),
  replace: vi.fn(),
  present: vi.fn(),
  signal: undefined as (() => void) | undefined,
}));
vi.mock("@/hooks/use-live-voice", () => ({
  useLiveVoice: () => ({
    audioRef: mocks.audioRef,
    start: mocks.start,
    stop: mocks.stop,
    status: "idle",
    error: null,
    muted: false,
    playbackBlocked: false,
  }),
}));
vi.mock("@/lib/ringtone", () => ({ startRinging: mocks.ring }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { auth: { getSession: vi.fn().mockResolvedValue({ data: { session: null } }) } },
}));
vi.mock("@/lib/gmail.functions", () => ({ gmailSpecialEmails: vi.fn() }));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children, ...props }: { to: string; children: React.ReactNode }) => (
    <a href={to} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/Coach", () => ({
  Phone: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  Orb: () => <span />,
}));
const nativeWindow = window as Window & { Capacitor?: unknown };
const makeEvent = (): NativeCallAction => ({
  eventId: "native-answer",
  action: "answer",
  createdAtMillis: Date.now(),
  call: {
    id: "test:native",
    reason: "test",
    message: "A quick hello",
    at: new Date().toISOString(),
    name: "Nirvana",
  },
});

beforeEach(() => {
  vi.clearAllMocks();
  mocks.events = [];
  mocks.signal = undefined;
  mocks.ack.mockImplementation(async ({ eventId }: { eventId: string }) => {
    mocks.events = mocks.events.filter((event) => event.eventId !== eventId);
  });
  mocks.replace.mockResolvedValue(undefined);
  mocks.present.mockResolvedValue(undefined);
  mocks.ring.mockReturnValue(vi.fn());
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
  updateData(() => ({ tasks: [], notes: [], facts: [], plans: [] }));
  updateCallData((d) => ({
    ...d,
    preferences: { ...d.preferences, enabled: false, emailAlerts: false },
    history: [],
  }));
  setVoiceBusy(false);
  nativeWindow.Capacitor = {
    isNativePlatform: () => true,
    getPlatform: () => "android",
    Plugins: {
      NirvanaCalls: {
        getPendingActions: async () => ({ events: mocks.events }),
        ackAction: mocks.ack,
        replaceSchedule: mocks.replace,
        setVoiceBusy: vi.fn().mockResolvedValue(undefined),
        cancelIncomingCall: vi.fn().mockResolvedValue(undefined),
        presentIncomingCall: mocks.present,
        addListener: (_name: string, listener: () => void) => {
          mocks.signal = listener;
          return Promise.resolve({ remove: vi.fn() });
        },
      },
    },
  };
});
afterEach(() => {
  cleanup();
  delete nativeWindow.Capacitor;
  setVoiceBusy(false);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("native incoming-call voice handoff", () => {
  it("schedules native reminders without also running the browser reminder timer", async () => {
    vi.useFakeTimers();
    const due = new Date(Date.now() - 60_000).toISOString();
    updateData((d) => ({
      ...d,
      tasks: [
        {
          id: "due-task",
          title: "A saved reminder",
          due,
          done: false,
          reminded: false,
          createdAt: due,
        },
      ],
    }));
    updateCallData((d) => ({
      ...d,
      preferences: {
        ...d.preferences,
        enabled: true,
        reminders: true,
        checkIns: false,
        quietEnabled: false,
      },
    }));
    render(
      <NirvanaIncomingCalls>
        <div>App ready</div>
      </NirvanaIncomingCalls>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(mocks.replace).toHaveBeenCalledWith(
      expect.objectContaining({
        enabled: true,
        calls: expect.arrayContaining([
          expect.objectContaining({ id: `reminder:due-task:${Date.parse(due)}` }),
        ]),
      }),
    );
    expect(mocks.present).not.toHaveBeenCalled();
    expect(mocks.ring).not.toHaveBeenCalled();
  });
  it("keeps the existing browser reminder ringtone when the native plugin is absent", async () => {
    vi.useFakeTimers();
    delete nativeWindow.Capacitor;
    const due = new Date(Date.now() - 60_000).toISOString();
    updateData((d) => ({
      ...d,
      tasks: [
        {
          id: "web-task",
          title: "A saved reminder",
          due,
          done: false,
          reminded: false,
          createdAt: due,
        },
      ],
    }));
    updateCallData((d) => ({
      ...d,
      preferences: {
        ...d.preferences,
        enabled: true,
        reminders: true,
        checkIns: false,
        quietEnabled: false,
      },
    }));
    render(
      <NirvanaIncomingCalls>
        <div>App ready</div>
      </NirvanaIncomingCalls>,
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });
    expect(mocks.ring).toHaveBeenCalledTimes(1);
    expect(mocks.present).not.toHaveBeenCalled();
  });
  it("starts the incoming voice instance once before ack and does not play WebAudio ringtone", async () => {
    mocks.events = [makeEvent()];
    mocks.start.mockImplementation(() => {
      expect(mocks.ack).not.toHaveBeenCalled();
    });
    render(
      <NirvanaIncomingCalls>
        <div>App ready</div>
      </NirvanaIncomingCalls>,
    );
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(mocks.ack).toHaveBeenCalledWith({ eventId: "native-answer" }));
    await act(async () => {
      mocks.signal?.();
      mocks.signal?.();
    });
    expect(mocks.start).toHaveBeenCalledTimes(1);
    expect(mocks.start.mock.calls[0]![0]).toContain(
      "Begin by saying why you called: A quick hello",
    );
    expect(mocks.ring).not.toHaveBeenCalled();
  });
  it("queues a native answer while hidden, then starts after foreground focus", async () => {
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    mocks.events = [makeEvent()];
    render(
      <NirvanaIncomingCalls>
        <div>App ready</div>
      </NirvanaIncomingCalls>,
    );
    await act(async () => {
      await Promise.resolve();
    });
    expect(mocks.start).not.toHaveBeenCalled();
    expect(mocks.ack).not.toHaveBeenCalled();
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(1));
  });
  it("records an expired answer as missed without starting a microphone session", async () => {
    mocks.events = [{ ...makeEvent(), createdAtMillis: Date.now() - 121_000 }];
    render(
      <NirvanaIncomingCalls>
        <div>App ready</div>
      </NirvanaIncomingCalls>,
    );
    await waitFor(() => expect(mocks.ack).toHaveBeenCalled());
    expect(mocks.start).not.toHaveBeenCalled();
    expect(getCallData().history[0]?.outcome).toBe("missed");
  });
});
