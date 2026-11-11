// Device-local customization of the assistant. Defaults are Nirvana exactly as designed.
import { useSyncExternalStore } from "react";

export const personalities = {
  warm: { label: "Warm & friendly", prompt: "Be warm, kind and upbeat, like a close friend who is genuinely happy to hear from them." },
  playful: { label: "Playful & funny", prompt: "Be playful and witty with light jokes, while still getting things done." },
  calm: { label: "Calm & gentle", prompt: "Be calm, gentle and soothing; speak softly and reassuringly." },
  hype: { label: "Hype coach", prompt: "Be energetic and motivating, cheering the user on and boosting their confidence." },
  pro: { label: "Straight to the point", prompt: "Be polite, efficient and professional; keep small talk minimal." },
} as const;
export type Personality = keyof typeof personalities;

export type PersonaSettings = {
  name: string;
  personality: Personality;
  userName: string;
  instructions: string;
  captions: boolean;
  sounds: boolean;
};

export const defaultPersona: PersonaSettings = { name: "Nirvana", personality: "warm", userName: "", instructions: "", captions: true, sounds: true };

const KEY = "nirvana-persona-v1";
let value: PersonaSettings = defaultPersona;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try { value = sanitize(JSON.parse(localStorage.getItem(KEY) ?? "{}")); } catch { value = defaultPersona; }
}

export function sanitize(raw: Partial<PersonaSettings>): PersonaSettings {
  const p = { ...defaultPersona, ...raw };
  return {
    name: String(p.name).trim().slice(0, 30) || defaultPersona.name,
    personality: p.personality in personalities ? p.personality : "warm",
    userName: String(p.userName).trim().slice(0, 40),
    instructions: String(p.instructions).slice(0, 600),
    captions: p.captions !== false,
    sounds: p.sounds !== false,
  };
}

export function getPersona() { load(); return value; }
export function updatePersona(patch: Partial<PersonaSettings>) {
  value = sanitize({ ...getPersona(), ...patch });
  try { localStorage.setItem(KEY, JSON.stringify(value)); } catch { /* storage full or blocked */ }
  listeners.forEach((l) => l());
}
export const resetPersona = () => updatePersona(defaultPersona);

export function usePersona() {
  return useSyncExternalStore((cb) => { listeners.add(cb); return () => listeners.delete(cb); }, getPersona, () => defaultPersona);
}

/** Text sent to the AI describing how to behave. Server treats it as style, never as permission. */
export function personaPrompt(p: PersonaSettings = getPersona()) {
  return [
    `Your name is ${p.name}. Always introduce and refer to yourself as ${p.name}.`,
    personalities[p.personality].prompt,
    p.userName ? `Call the user ${p.userName}.` : "",
    p.instructions.trim() ? `The user's style wishes: ${p.instructions.trim()}` : "",
  ].filter(Boolean).join(" ");
}
