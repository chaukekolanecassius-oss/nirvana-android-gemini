import { accountHeaders } from "./account";
import { personaPrompt } from "./nirvana-persona";
import { encodePcm16, decodePcm16 } from "./pcm-audio";
import type { LiveEvent } from "@/hooks/use-live-voice";
import { createEphemeralVoiceTransport } from "./ephemeral-voice-client";
import type { VoiceTransport } from "./voice-transport";
import { createPlaybackMeter } from "./playback-meter";

export function createLiveVoice(options: {
  url: string;
  audio: HTMLAudioElement;
  context?: string | undefined;
  onEvent: (event: LiveEvent) => void;
}) {
  let state: "idle" | "starting" | "active" | "stopping" | "closed" = "idle";
  let socket: WebSocket | VoiceTransport | undefined, microphone: MediaStream | undefined;
  let context: AudioContext | undefined, recorder: AudioWorkletNode | undefined;
  let analyser: AnalyserNode | undefined;
  let meter: ReturnType<typeof createPlaybackMeter> | undefined;
  let destination: MediaStreamAudioDestinationNode | undefined,
    source: MediaStreamAudioSourceNode | undefined,
    silence: GainNode | undefined;
  let heartbeat: ReturnType<typeof setInterval> | undefined,
    deadline: ReturnType<typeof setTimeout> | undefined,
    goodbye: ReturnType<typeof setTimeout> | undefined;
  let nextTime = 0,
    lastAck = 0,
    muted = false,
    finalized = false;
  const playing = new Set<AudioBufferSourceNode>();

  function send(event: object) {
    if (socket?.readyState !== WebSocket.OPEN) return;
    if (socket.bufferedAmount > 256 * 1024)
      return fail("Voice connection is too slow. Try a new call.");
    socket.send(JSON.stringify(event));
  }
  function clearPlayback() {
    meter?.stop();
    for (const buffer of playing) {
      try {
        buffer.stop();
      } catch {
        /* Already ended. */
      }
    }
    playing.clear();
    nextTime = context?.currentTime || 0;
  }
  function release() {
    if (state === "closed") return;
    state = "closed";
    clearInterval(heartbeat);
    clearTimeout(deadline);
    clearTimeout(goodbye);
    window.removeEventListener("pagehide", stop);
    microphone?.getTracks().forEach((track) => track.stop());
    recorder?.disconnect();
    source?.disconnect();
    silence?.disconnect();
    clearPlayback();
    analyser?.disconnect();
    if (options.audio.srcObject === destination?.stream) {
      options.audio.pause();
      options.audio.srcObject = null;
    }
    void context?.close().catch(() => {});
    socket?.close();
    options.onEvent({ type: "app.closed", finalized });
  }
  function stop() {
    if (state === "closed" || state === "stopping") return;
    state = "stopping";
    clearInterval(heartbeat);
    clearTimeout(deadline);
    microphone?.getTracks().forEach((track) => track.stop());
    clearPlayback();
    options.onEvent({ type: "app.stopping" });
    send({ type: "session.close" });
    deadline = setTimeout(release, 2000);
    if (!socket || socket.readyState !== WebSocket.OPEN) release();
  }
  function fail(message: string) {
    if (state === "closed" || state === "stopping") return;
    options.onEvent({ type: "app.error", error: { message } });
    stop();
  }
  async function resumePlayback() {
    if (state === "closed" || state === "stopping") return;
    try {
      await context?.resume();
      await options.audio.play();
      options.onEvent({ type: "app.playback.resumed" });
    } catch {
      options.onEvent({ type: "app.playback.blocked" });
    }
  }
  function setMuted(value: boolean) {
    if (state !== "starting" && state !== "active") return false;
    muted = value;
    microphone?.getAudioTracks().forEach((track) => {
      track.enabled = !muted;
    });
    if (muted) send({ type: "session.input_audio.end" });
    return true;
  }
  function play(encoded: string, rate: number) {
    if (state !== "active" || !context || !analyser) return;
    if (!Number.isFinite(rate) || rate < 8000 || rate > 48000)
      throw new Error("Invalid audio rate");
    if (nextTime - context.currentTime > 20)
      return fail("Voice playback fell too far behind. Try a new call.");
    const samples = decodePcm16(encoded);
    const buffer = context.createBuffer(1, samples.length, rate);
    buffer.copyToChannel(samples, 0);
    const output = context.createBufferSource();
    output.buffer = buffer;
    output.connect(analyser);
    playing.add(output);
    output.onended = () => {
      playing.delete(output);
      output.disconnect();
      if (!playing.size) meter?.stop();
    };
    nextTime = Math.max(nextTime, context.currentTime + 0.025);
    output.start(nextTime);
    nextTime += buffer.duration;
    meter?.start();
  }
  async function start() {
    if (state !== "idle") return;
    state = "starting";
    window.addEventListener("pagehide", stop);
    try {
      if (!navigator.mediaDevices?.getUserMedia)
        throw new Error("Microphone access requires HTTPS or localhost.");
      context = new AudioContext();
      void context.resume().catch(() => {});
      microphone = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, channelCount: 1 },
      });
      if (state !== "starting") {
        microphone.getTracks().forEach((track) => track.stop());
        return;
      }
      await context.audioWorklet.addModule("/nirvana-recorder.js");
      if (state !== "starting") return;
      destination = context.createMediaStreamDestination();
      options.audio.srcObject = destination.stream;
      analyser = context.createAnalyser();
      analyser.fftSize = 512;
      analyser.connect(destination);
      meter = createPlaybackMeter({
        context,
        analyser,
        audio: options.audio,
        hasPlayback: () => playing.size > 0,
        onLevel: (level) => options.onEvent({ type: "app.playback.level", level }),
      });
      source = context.createMediaStreamSource(microphone);
      recorder = new AudioWorkletNode(context, "nirvana-recorder");
      silence = context.createGain();
      silence.gain.value = 0;
      source.connect(recorder);
      recorder.connect(silence);
      silence.connect(context.destination);
      recorder.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (state === "active" && !muted)
          send({ type: "session.input_audio.append", audio: encodePcm16(data) });
      };
      for (const track of microphone.getAudioTracks()) track.addEventListener("ended", stop);
      await resumePlayback();
      const headers = await accountHeaders();
      if (state !== "starting") return;
      socket =
        import.meta.env["VITE_DIRECT_GEMINI_VOICE"] === "1"
          ? createEphemeralVoiceTransport(headers)
          : new WebSocket(options.url);
      deadline = setTimeout(
        () => fail("Gemini voice didn't start. Check your connection and server setup."),
        35_000,
      );
      socket.onopen = () => {
        if (state !== "starting") return release();
        send({
          type: "app.start",
          context: options.context?.slice(0, 16000) || "",
          persona: personaPrompt(),
          accessToken: headers["Authorization"]?.slice(7),
        });
      };
      socket.onmessage = ({ data }: { data: string }) => {
        if (state === "closed") return;
        try {
          const event = JSON.parse(data) as LiveEvent;
          if (event.type === "gateway.session.created" && state === "starting") {
            state = "active";
            clearTimeout(deadline);
            lastAck = Date.now();
            heartbeat = setInterval(() => {
              if (Date.now() - lastAck > 10_000) fail("Voice connection was lost.");
              else send({ type: "gateway.heartbeat" });
            }, 2000);
            send({ type: "app.ready" });
            options.onEvent({ type: "app.connected" });
          } else if (event.type === "gateway.heartbeat.ack") lastAck = Date.now();
          else if (event.type === "session.output_audio.delta")
            play(String(event["delta"] || ""), Number(event["sampleRate"] || 24000));
          else if (event.type === "session.output_audio.clear") clearPlayback();
          else if (event.type === "app.nirvana.hangup") {
            clearTimeout(goodbye);
            const delay = Math.min(
              10_000,
              Math.max(0, nextTime - (context?.currentTime || 0)) * 1000 + 300,
            );
            goodbye = setTimeout(stop, delay);
          } else if (event.type === "app.error") {
            options.onEvent(event);
            return stop();
          } else if (event.type === "session.closed") {
            finalized = true;
            options.onEvent(event);
            return release();
          }
          options.onEvent(event);
        } catch {
          fail("Invalid voice response.");
        }
      };
      socket.onerror = () => fail("Voice connection failed.");
      socket.onclose = () => {
        if (state !== "stopping" && state !== "closed")
          options.onEvent({
            type: "app.error",
            error: { message: "Voice disconnected. Try a new call." },
          });
        release();
      };
    } catch (error) {
      fail(error instanceof Error ? error.message : "Microphone startup failed.");
    }
  }
  return { start, stop, setMuted, resumePlayback };
}
