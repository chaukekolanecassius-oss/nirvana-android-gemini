// Capture microphone PCM in the audio thread and resample to Gemini's 16 kHz input.
class NirvanaRecorder extends AudioWorkletProcessor {
  constructor() {
    super();
    this.samples = [];
    this.position = 0;
    this.buffer = [];
  }
  process(inputs) {
    const input = inputs[0]?.[0];
    if (!input) return true;
    this.samples.push(...input);
    const ratio = sampleRate / 16000;
    while (this.position + 1 < this.samples.length) {
      const index = Math.floor(this.position),
        fraction = this.position - index;
      this.buffer.push(this.samples[index] * (1 - fraction) + this.samples[index + 1] * fraction);
      this.position += ratio;
      if (this.buffer.length === 2048) {
        const chunk = new Float32Array(this.buffer);
        this.port.postMessage(chunk, [chunk.buffer]);
        this.buffer = [];
      }
    }
    const consumed = Math.floor(this.position);
    this.samples.splice(0, consumed);
    this.position -= consumed;
    return true;
  }
}
registerProcessor("nirvana-recorder", NirvanaRecorder);
