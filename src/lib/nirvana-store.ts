import { useSyncExternalStore } from "react";
import type { NirvanaAction } from "./nirvana-tools";

export type Task = { id: string; title: string; due: string | null; done: boolean; reminded?: boolean; createdAt: string };
export type Note = { id: string; text: string; createdAt: string };
export type Fact = { id: string; fact: string };
export type Plan = { id: string; title: string; date: string | null; items: { time: string; activity: string }[]; createdAt: string };
export type NirvanaData = { tasks: Task[]; notes: Note[]; facts: Fact[]; plans: Plan[] };

const KEY = "nirvana-data-v1";
const empty: NirvanaData = { tasks: [], notes: [], facts: [], plans: [] };
let data: NirvanaData = empty;
let loaded = false;
const listeners = new Set<() => void>();

function load() {
  if (loaded || typeof window === "undefined") return;
  loaded = true;
  try {
    data = { ...empty, ...JSON.parse(localStorage.getItem(KEY) ?? "{}") };
  } catch {
    data = empty;
  }
}

function set(next: NirvanaData) {
  data = next;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage full */ }
  listeners.forEach((l) => l());
}

export function getData() { load(); return data; }

export function useNirvanaData() {
  return useSyncExternalStore(
    (l) => { listeners.add(l); return () => listeners.delete(l); },
    getData,
    () => empty,
  );
}

const has = (text: string, match: string) => text.toLowerCase().includes(match.toLowerCase());
const stamp = () => new Date().toISOString();

export function applyAction(a: NirvanaAction, d: NirvanaData = getData()): NirvanaData {
  switch (a.kind) {
    case "add_task": return { ...d, tasks: [...d.tasks, { id: a.id, title: a.title, due: a.due, done: false, createdAt: stamp() }] };
    case "complete_task": {
      const t = d.tasks.find((x) => !x.done && has(x.title, a.match));
      return t ? { ...d, tasks: d.tasks.map((x) => (x === t ? { ...x, done: true } : x)) } : d;
    }
    case "delete_task": {
      const t = d.tasks.find((x) => has(x.title, a.match));
      return t ? { ...d, tasks: d.tasks.filter((x) => x !== t) } : d;
    }
    case "add_note": return { ...d, notes: [{ id: a.id, text: a.text, createdAt: stamp() }, ...d.notes] };
    case "delete_note": {
      const n = d.notes.find((x) => has(x.text, a.match));
      return n ? { ...d, notes: d.notes.filter((x) => x !== n) } : d;
    }
    case "remember": return d.facts.some((f) => f.fact === a.fact) ? d : { ...d, facts: [...d.facts, { id: a.id, fact: a.fact }] };
    case "save_plan": return { ...d, plans: [{ id: a.id, title: a.title, date: a.date, items: a.items, createdAt: stamp() }, ...d.plans] };
  }
}

const applied = new Set<string>();
/** Apply each action once (keyed by a tool call / event id). */
export function dispatch(key: string, a: NirvanaAction) {
  if (applied.has(key)) return;
  applied.add(key);
  set(applyAction(a));
}

export const updateData = (fn: (d: NirvanaData) => NirvanaData) => set(fn(getData()));

/** Compact snapshot sent to Nirvana so it knows the user's current state. */
export function contextSnapshot(d: NirvanaData = getData()) {
  const now = new Date();
  return [
    `Current local time: ${now.toString()}`,
    `About the user: ${d.facts.map((f) => f.fact).join("; ") || "nothing yet"}`,
    `Open to-dos: ${d.tasks.filter((t) => !t.done).map((t) => `${t.title}${t.due ? ` (due ${t.due})` : ""}`).join("; ") || "none"}`,
    `Recent notes: ${d.notes.slice(0, 10).map((n) => n.text).join(" | ") || "none"}`,
    `Saved plans: ${d.plans.slice(0, 5).map((p) => p.title).join("; ") || "none"}`,
  ].join("\n").slice(0, 12000);
}
