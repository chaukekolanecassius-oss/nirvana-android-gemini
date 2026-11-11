export function encodePcm16(samples: Float32Array) {
  const bytes = new Uint8Array(samples.length * 2);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < samples.length; i++) {
    const value = Math.max(-1, Math.min(1, samples[i] || 0));
    view.setInt16(i * 2, Math.round(value * (value < 0 ? 32768 : 32767)), true);
  }
  return btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
}

export function decodePcm16(encoded: string) {
  const data = atob(encoded);
  if (data.length % 2) throw new Error("Incomplete PCM sample");
  const bytes = Uint8Array.from(data, (character) => character.charCodeAt(0));
  const view = new DataView(bytes.buffer),
    result = new Float32Array(bytes.length / 2);
  for (let i = 0; i < result.length; i++) result[i] = view.getInt16(i * 2, true) / 32768;
  return result;
}
