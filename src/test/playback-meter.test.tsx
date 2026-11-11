import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { createPlaybackMeter } from "@/lib/playback-meter";
import { Orb } from "@/components/Coach";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function fixture() {
  let pending: FrameRequestCallback | undefined,
    time = 0,
    amplitude = 0,
    queued = true;
  const context = { state: "running" };
  const audio = { paused: false, muted: false, volume: 1 };
  const levels: number[] = [];
  const cancel = vi.fn(() => {
    pending = undefined;
  });
  vi.stubGlobal("requestAnimationFrame", (fn: FrameRequestCallback) => {
    pending = fn;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", cancel);
  const meter = createPlaybackMeter({
    context: context as AudioContext,
    audio: audio as HTMLAudioElement,
    analyser: {
      fftSize: 512,
      getFloatTimeDomainData: (data: Float32Array) => data.fill(amplitude),
    } as unknown as AnalyserNode,
    hasPlayback: () => queued,
    onLevel: (level) => levels.push(level),
  });
  return {
    meter,
    levels,
    audio,
    context,
    cancel,
    signal(value: number) {
      amplitude = value;
    },
    finish() {
      queued = false;
    },
    frame(count = 1) {
      for (let i = 0; i < count; i++) {
        const fn = pending;
        pending = undefined;
        time += 16;
        fn?.(time);
      }
    },
  };
}

it("keeps the mouth closed for queued silence and follows the playing waveform's volume", () => {
  const f = fixture();
  const view = render(<Orb size={200} mood="speaking" />);
  f.meter.start();
  f.frame(8);
  expect(f.levels).toEqual([]);
  expect(view.container.querySelector('[data-mouth="closed"]')).not.toBeNull();
  f.signal(0.18);
  f.frame(5);
  const loud = f.levels.at(-1)!;
  expect(loud).toBeGreaterThan(0.8);
  view.rerender(<Orb size={200} speechLevel={loud} />);
  const loudShape =
    view.container.querySelector<HTMLElement>('[data-mouth="open"]')!.style.transform;
  f.signal(0.025);
  f.frame(12);
  const soft = f.levels.at(-1)!;
  expect(soft).toBeGreaterThan(0);
  expect(soft).toBeLessThan(loud);
  view.rerender(<Orb size={200} speechLevel={soft} />);
  expect(
    view.container.querySelector<HTMLElement>('[data-mouth="open"]')!.style.transform,
  ).not.toBe(loudShape);
  f.signal(0);
  f.frame(14);
  expect(f.levels.at(-1)).toBe(0);
  view.rerender(<Orb size={200} speechLevel={0} />);
  expect(view.container.querySelector('[data-mouth="open"]')).toBeNull();
  f.meter.stop();
});

it.each(["paused", "muted", "volume", "suspended"])(
  "closes immediately when playback is %s and resumes with audible audio",
  (reason) => {
    const f = fixture();
    f.signal(0.18);
    f.meter.start();
    f.frame(5);
    expect(f.levels.at(-1)).toBeGreaterThan(0);
    if (reason === "paused") f.audio.paused = true;
    if (reason === "muted") f.audio.muted = true;
    if (reason === "volume") f.audio.volume = 0;
    if (reason === "suspended") f.context.state = "suspended";
    f.frame();
    expect(f.levels.at(-1)).toBe(0);
    f.audio.paused = false;
    f.audio.muted = false;
    f.audio.volume = 1;
    f.context.state = "running";
    f.frame(2);
    expect(f.levels.at(-1)).toBeGreaterThan(0);
    f.meter.stop();
  },
);

it("cancels mouth updates and resets immediately when interrupted, then handles the next utterance", () => {
  const f = fixture();
  f.signal(0.18);
  f.meter.start();
  f.frame(5);
  f.meter.stop();
  expect(f.cancel).toHaveBeenCalled();
  expect(f.levels.at(-1)).toBe(0);
  const count = f.levels.length;
  f.frame(3);
  expect(f.levels).toHaveLength(count);
  f.meter.start();
  f.frame(4);
  expect(f.levels.at(-1)).toBeGreaterThan(0);
  f.finish();
  f.frame();
  expect(f.levels.at(-1)).toBe(0);
});
