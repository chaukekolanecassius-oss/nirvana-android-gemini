// Phone ringback tone (440 Hz + 480 Hz, 2s on / 4s off) made with Web Audio.
export function startRinging(): () => void {
  if (typeof window === "undefined") return () => {};
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  void ctx.resume();
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.connect(ctx.destination);
  const oscs = [440, 480].map((f) => {
    const o = ctx.createOscillator();
    o.frequency.value = f;
    o.connect(gain);
    o.start();
    return o;
  });
  const ring = () => {
    const t = ctx.currentTime;
    gain.gain.cancelScheduledValues(t);
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.12, t + 0.05);
    gain.gain.setValueAtTime(0.12, t + 1.95);
    gain.gain.linearRampToValueAtTime(0, t + 2);
  };
  ring();
  const id = setInterval(ring, 4000);
  let stopped = false;
  return () => {
    if (stopped) return;
    stopped = true;
    clearInterval(id);
    oscs.forEach((o) => o.stop());
    void ctx.close();
  };
}

// Short "connected" chime
export function playConnected() {
  if (typeof window === "undefined") return;
  const ctx = new AudioContext();
  [660, 880].forEach((f, i) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = f;
    o.connect(g).connect(ctx.destination);
    const t = ctx.currentTime + i * 0.12;
    g.gain.setValueAtTime(0.1, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
    o.start(t);
    o.stop(t + 0.3);
  });
  setTimeout(() => void ctx.close(), 800);
}
