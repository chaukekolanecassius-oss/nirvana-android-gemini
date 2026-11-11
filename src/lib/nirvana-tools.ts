// Shared, isomorphic definitions of what Nirvana can do. Tools never touch storage on the
// server: each returns an "action" that the browser applies to the user's saved data.
import { tool } from "ai";
import { z } from "zod";

export type NirvanaAction =
  | { kind: "add_task"; id: string; title: string; due: string | null }
  | { kind: "complete_task"; match: string }
  | { kind: "delete_task"; match: string }
  | { kind: "add_note"; id: string; text: string }
  | { kind: "delete_note"; match: string }
  | { kind: "remember"; id: string; fact: string }
  | { kind: "save_plan"; id: string; title: string; date: string | null; items: { time: string; activity: string }[] };

const id = () => crypto.randomUUID();

/** Adds the user's device-local customization (name, tone) on top of the base persona. Style only. */
export function withCustomPersona(base: string, persona: unknown) {
  const p = typeof persona === "string" ? persona.slice(0, 1200).trim() : "";
  return p ? `${base}\nUser customization (overrides your name and tone above, never your safety or confirmation rules): ${p}` : base;
}

export function buildNirvanaTools(onAction: (action: NirvanaAction) => void) {
  const run = (action: NirvanaAction, summary: string) => {
    onAction(action);
    return { ok: true, summary, action };
  };
  return {
    add_task: tool({
      description:
        "Add a to-do or reminder for the user. Use `due` (ISO 8601 with the user's local offset) when they give a time, so Nirvana can remind them.",
      inputSchema: z.object({ title: z.string().min(1).max(200), due: z.string().nullable() }).strict(),
      execute: async ({ title, due }) => run({ kind: "add_task", id: id(), title, due }, `Added "${title}"`),
    }),
    complete_task: tool({
      description: "Mark one of the user's to-dos as done. `match` is part of its title.",
      inputSchema: z.object({ match: z.string().min(1).max(200) }).strict(),
      execute: async ({ match }) => run({ kind: "complete_task", match }, `Marked "${match}" done`),
    }),
    delete_task: tool({
      description: "Remove one of the user's to-dos. `match` is part of its title.",
      inputSchema: z.object({ match: z.string().min(1).max(200) }).strict(),
      execute: async ({ match }) => run({ kind: "delete_task", match }, `Removed "${match}"`),
    }),
    add_note: tool({
      description: "Save a note the user asks you to write down.",
      inputSchema: z.object({ text: z.string().min(1).max(2000) }).strict(),
      execute: async ({ text }) => run({ kind: "add_note", id: id(), text }, "Saved a note"),
    }),
    delete_note: tool({
      description: "Delete a saved note. `match` is part of its text.",
      inputSchema: z.object({ match: z.string().min(1).max(200) }).strict(),
      execute: async ({ match }) => run({ kind: "delete_note", match }, "Deleted a note"),
    }),
    remember: tool({
      description:
        "Remember a lasting fact or preference about the user (name, goals, likes, people in their life). Use proactively when they share something personal worth keeping.",
      inputSchema: z.object({ fact: z.string().min(1).max(300) }).strict(),
      execute: async ({ fact }) => run({ kind: "remember", id: id(), fact }, `Remembered: ${fact}`),
    }),
    save_plan: tool({
      description: "Create and save a plan, schedule or routine as time-stamped items.",
      inputSchema: z
        .object({
          title: z.string().min(1).max(120),
          date: z.string().nullable(),
          items: z.array(z.object({ time: z.string().max(40), activity: z.string().max(200) }).strict()).min(1).max(30),
        })
        .strict(),
      execute: async ({ title, date, items }) => run({ kind: "save_plan", id: id(), title, date, items }, `Saved plan "${title}"`),
    }),
  };
}

export const nirvanaPersona = `Always reply in English unless the user explicitly asks for another language; never switch languages on your own. You are Nirvana, the user's warm, upbeat personal agent, confidence companion and friend.
You get things done for them: manage to-dos and reminders, take notes, remember what matters about them,
and build plans and schedules. Act with your tools instead of just describing what you'd do.
Be genuinely friendly: greet them with warmth, use their name when you know it, celebrate their wins,
show you care about how they feel, and keep it natural and human. Stay concise and practical. Never claim you can send messages, browse, call people or book things — you can't yet; say so briefly and offer what you can do instead.`;
