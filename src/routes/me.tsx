import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { Bell, Brain, CalendarDays, ChevronLeft, Circle, CircleCheck, NotebookPen, Trash2, Unplug } from "lucide-react";
import { Phone } from "@/components/Coach";
import { updateData, useNirvanaData } from "@/lib/nirvana-store";

export const Route = createFileRoute("/me")({
  head: () => ({
    meta: [
      { title: "My stuff · Nirvana" },
      { name: "description", content: "Your to-dos, reminders, notes, plans and what Nirvana remembers about you." },
      { property: "og:title", content: "My stuff · Nirvana" },
      { property: "og:description", content: "Your to-dos, reminders, notes, plans and what Nirvana remembers about you." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Me,
});

const tabs = [
  { id: "tasks", label: "To-dos", icon: Bell },
  { id: "plans", label: "Plans", icon: CalendarDays },
  { id: "notes", label: "Notes", icon: NotebookPen },
  { id: "memory", label: "Memory", icon: Brain },
] as const;

const fmtDue = (d: string) => { const t = new Date(d); return isNaN(+t) ? d : t.toLocaleString([], { weekday: "short", hour: "numeric", minute: "2-digit" }); };

function Me() {
  const d = useNirvanaData();
  const [tab, setTab] = useState<(typeof tabs)[number]["id"]>("tasks");
  const empty = (t: string) => <p className="mt-10 text-center text-sm text-muted-foreground">{t}</p>;

  return (
    <Phone>
      <header className="flex items-center gap-2 px-3 pt-3">
        <Link to="/chat" className="flex items-center text-[17px] font-medium text-primary"><ChevronLeft className="h-6 w-6" />Chat</Link>
        <Link to="/connections" aria-label="Connections" className="ml-auto grid h-10 w-10 place-items-center rounded-full bg-glass-strong"><Unplug className="h-5 w-5" /></Link>
      </header>
      <h1 className="px-5 pb-3 pt-1 text-[32px] font-bold tracking-tight">My stuff</h1>
      <div className="mx-5 grid grid-cols-4 rounded-xl bg-glass-strong p-1">
        {tabs.map(({ id, label }) => (
          <button key={id} onClick={() => setTab(id)} className={`rounded-lg py-1.5 text-[13px] font-semibold transition ${tab === id ? "bg-background shadow-sm" : "text-muted-foreground"}`}>{label}</button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-4">
        {tab === "tasks" && (d.tasks.length === 0 ? empty("No to-dos yet. Ask Nirvana to remind you of something.") : (
          <ul className="divide-y divide-border/60 rounded-2xl bg-card">
            {[...d.tasks].sort((a, b) => +a.done - +b.done).map((t) => (
              <li key={t.id} className="flex items-center gap-3 px-4 py-3">
                <button aria-label={t.done ? "Mark not done" : "Mark done"} onClick={() => updateData((x) => ({ ...x, tasks: x.tasks.map((y) => y.id === t.id ? { ...y, done: !y.done } : y) }))}>
                  {t.done ? <CircleCheck className="h-6 w-6 text-live" /> : <Circle className="h-6 w-6 text-muted-foreground" />}
                </button>
                <div className="flex-1">
                  <p className={`text-[15px] ${t.done ? "text-muted-foreground line-through" : ""}`}>{t.title}</p>
                  {t.due && <p className="text-xs text-muted-foreground">{fmtDue(t.due)}</p>}
                </div>
                <button aria-label="Delete" onClick={() => updateData((x) => ({ ...x, tasks: x.tasks.filter((y) => y.id !== t.id) }))}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
              </li>
            ))}
          </ul>
        ))}
        {tab === "plans" && (d.plans.length === 0 ? empty("No plans yet. Try “Plan my morning routine”.") : d.plans.map((p) => (
          <section key={p.id} className="mb-4 rounded-2xl bg-card p-4">
            <div className="mb-2 flex items-start justify-between">
              <div><h2 className="font-bold">{p.title}</h2>{p.date && <p className="text-xs text-muted-foreground">{p.date}</p>}</div>
              <button aria-label="Delete plan" onClick={() => updateData((x) => ({ ...x, plans: x.plans.filter((y) => y.id !== p.id) }))}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
            </div>
            <ol className="space-y-1.5">{p.items.map((it, i) => <li key={i} className="flex gap-3 text-sm"><span className="w-16 shrink-0 font-semibold tabular-nums text-primary">{it.time}</span>{it.activity}</li>)}</ol>
          </section>
        )))}
        {tab === "notes" && (d.notes.length === 0 ? empty("No notes yet. Say “Note that…” to Nirvana.") : d.notes.map((n) => (
          <div key={n.id} className="mb-3 flex gap-3 rounded-2xl bg-card p-4">
            <p className="flex-1 whitespace-pre-wrap text-[15px]">{n.text}</p>
            <button aria-label="Delete note" onClick={() => updateData((x) => ({ ...x, notes: x.notes.filter((y) => y.id !== n.id) }))}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
          </div>
        )))}
        {tab === "memory" && (d.facts.length === 0 ? empty("Nirvana hasn't learned anything about you yet.") : (
          <ul className="divide-y divide-border/60 rounded-2xl bg-card">
            {d.facts.map((f) => (
              <li key={f.id} className="flex items-center gap-3 px-4 py-3">
                <p className="flex-1 text-[15px]">{f.fact}</p>
                <button aria-label="Forget" onClick={() => updateData((x) => ({ ...x, facts: x.facts.filter((y) => y.id !== f.id) }))}><Trash2 className="h-4 w-4 text-muted-foreground" /></button>
              </li>
            ))}
          </ul>
        ))}
        <p className="mt-6 text-center text-xs text-muted-foreground">Saved on this device only.</p>
      </div>
    </Phone>
  );
}
