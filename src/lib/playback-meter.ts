// Measures the assistant's scheduled speaker audio, never the microphone or ringtone.
export function createPlaybackMeter(options: {
  context: AudioContext;
  analyser: AnalyserNode;
  audio: HTMLAudioElement;
  hasPlayback: () => boolean;
  onLevel: (level: number) => void;
}) {
  const samples = new Float32Array(options.analyser.fftSize);
  let frame: number | undefined;
  let previousTime = 0,
    level = 0,
    emitted = 0;

  function report(value: number) {
    const next = Math.round(value * 100) / 100;
    if (Math.abs(next - emitted) >= 0.02 || (next === 0 && emitted !== 0)) {
      emitted = next;
      options.onLevel(next);
    }
  }
  function stop() {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    previousTime = 0;
    level = 0;
    report(0);
  }
  function tick(time: number) {
    frame = undefined;
    if (!options.hasPlayback()) return stop();
    const audible =
      options.context.state === "running" &&
      !options.audio.paused &&
      !options.audio.muted &&
      options.audio.volume > 0;
    if (audible) {
      options.analyser.getFloatTimeDomainData(samples);
      const rms = Math.sqrt(
        samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length,
      );
      const target =
        rms <= 0.008 ? 0 : Math.min(1, Math.sqrt((rms - 0.008) * 6)) * options.audio.volume;
      const elapsed = previousTime ? Math.min(100, time - previousTime) : 16;
      level += (target - level) * (1 - Math.exp(-elapsed / (target > level ? 20 : 55)));
      if (level < 0.025) level = 0;
    } else level = 0;
    previousTime = time;
    report(level);
    frame = requestAnimationFrame(tick);
  }
  return {
    start() {
      if (frame === undefined) frame = requestAnimationFrame(tick);
    },
    stop,
  };
}
