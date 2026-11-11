import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, BellRing, ChevronRight, RotateCcw, Trash2, Unplug, User } from "lucide-react";
import { toast } from "sonner";
import { Orb, Phone } from "@/components/Coach";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { personalities, resetPersona, updatePersona, usePersona, type Personality } from "@/lib/nirvana-persona";
import { updateData } from "@/lib/nirvana-store";

export const Route = createFileRoute("/settings")({
  head: () => ({
    meta: [
      { title: "Settings · Make Nirvana yours" },
      { name: "description", content: "Rename your agent, pick its personality, and control captions, sounds and your saved data." },
      { property: "og:title", content: "Settings · Make Nirvana yours" },
      { property: "og:description", content: "Rename your agent, pick its personality, and control captions, sounds and your saved data." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const p = usePersona();
  const [name, setName] = useState(p.name);
  const [userName, setUserName] = useState(p.userName);
  const [instructions, setInstructions] = useState(p.instructions);
  useEffect(() => { setName(p.name); setUserName(p.userName); setInstructions(p.instructions); }, [p.name, p.userName, p.instructions]);

  const save = () => { updatePersona({ name, userName, instructions }); toast.success("Saved"); };
  const dirty = name !== p.name || userName !== p.userName || instructions !== p.instructions;

  return (
    <Phone>
      <header className="px-4 pt-3"><Button asChild variant="ghost" className="rounded-full"><Link to="/"><ArrowLeft />{p.name}</Link></Button></header>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-10 pt-2">
        <h1 className="text-[30px] font-bold">Settings</h1>

        <section className="mt-5 rounded-3xl bg-card p-5 shadow-[var(--shadow-soft)]">
          <div className="flex items-center gap-4">
            <Orb size={56} mood="happy" />
            <div><p className="text-lg font-bold">{p.name}</p><p className="text-sm text-muted-foreground">{personalities[p.personality].label}</p></div>
          </div>
          <label className="mt-5 block text-sm font-semibold" htmlFor="agent-name">Agent's name</label>
          <input id="agent-name" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} className="mt-1.5 w-full rounded-2xl bg-background px-4 py-3 text-base outline-none ring-ring focus:ring-2" />
          <label className="mt-4 block text-sm font-semibold" htmlFor="user-name">What should it call you?</label>
          <input id="user-name" value={userName} maxLength={40} placeholder="Your name or nickname" onChange={(e) => setUserName(e.target.value)} className="mt-1.5 w-full rounded-2xl bg-background px-4 py-3 text-base outline-none ring-ring focus:ring-2" />
          <label className="mt-4 block text-sm font-semibold" htmlFor="style">Anything else about how it talks?</label>
          <textarea id="style" value={instructions} maxLength={600} rows={3} placeholder="e.g. Speak a little Zulu, keep it short, motivate me in the mornings" onChange={(e) => setInstructions(e.target.value)} className="mt-1.5 w-full resize-none rounded-2xl bg-background px-4 py-3 text-base outline-none ring-ring focus:ring-2" />
          <Button onClick={save} disabled={!dirty || !name.trim()} className="mt-4 w-full rounded-full">Save</Button>
        </section>

        <h2 className="mt-7 px-1 text-sm font-semibold uppercase text-muted-foreground">Personality</h2>
        <div className="mt-2 grid gap-2">
          {(Object.keys(personalities) as Personality[]).map((k) => (
            <button key={k} type="button" aria-pressed={p.personality === k} onClick={() => updatePersona({ personality: k })}
              className={`rounded-2xl px-4 py-3 text-left font-semibold transition active:scale-[.98] ${p.personality === k ? "bg-foreground text-background" : "bg-card"}`}>
              {personalities[k].label}
            </button>
          ))}
        </div>

        <h2 className="mt-7 px-1 text-sm font-semibold uppercase text-muted-foreground">Calls</h2>
        <div className="mt-2 divide-y divide-border rounded-2xl bg-card">
          <Row id="captions" label="Show captions during calls" checked={p.captions} onChange={(captions) => updatePersona({ captions })} />
          <Row id="sounds" label="Ringing and connect sounds" checked={p.sounds} onChange={(sounds) => updatePersona({ sounds })} />
          <NavRow to="/call-settings" icon={<BellRing className="h-5 w-5" />} label="Reminder calls & quiet hours" />
        </div>

        <h2 className="mt-7 px-1 text-sm font-semibold uppercase text-muted-foreground">Account & apps</h2>
        <div className="mt-2 divide-y divide-border rounded-2xl bg-card">
          <NavRow to="/connections" icon={<Unplug className="h-5 w-5" />} label="Plugins & connections (Gmail, WhatsApp…)" />
          <NavRow to="/me" icon={<User className="h-5 w-5" />} label="My to-dos, notes & memories" />
        </div>

        <h2 className="mt-7 px-1 text-sm font-semibold uppercase text-muted-foreground">Reset</h2>
        <div className="mt-2 grid gap-2">
          <Button variant="secondary" className="justify-start rounded-2xl" onClick={() => { if (confirm("Go back to the original Nirvana?")) { resetPersona(); toast.success("Back to Nirvana"); } }}><RotateCcw />Restore default Nirvana</Button>
          <Button variant="secondary" className="justify-start rounded-2xl text-destructive" onClick={() => { if (confirm("Delete all to-dos, notes, plans and memories on this device?")) { updateData(() => ({ tasks: [], notes: [], facts: [], plans: [] })); toast.success("Saved data cleared"); } }}><Trash2 />Clear saved data on this device</Button>
        </div>
      </div>
    </Phone>
  );
}

function Row({ id, label, checked, onChange }: { id: string; label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return <div className="flex items-center gap-3 px-4 py-3.5"><label htmlFor={id} className="flex-1 font-medium">{label}</label><Switch id={id} checked={checked} onCheckedChange={onChange} /></div>;
}
function NavRow({ to, icon, label }: { to: "/call-settings" | "/connections" | "/me"; icon: React.ReactNode; label: string }) {
  return <Link to={to} className="flex items-center gap-3 px-4 py-3.5 font-medium">{icon}<span className="flex-1">{label}</span><ChevronRight className="h-4 w-4 text-muted-foreground" /></Link>;
}
