import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ArrowLeft, BellRing, Mail, Moon, Phone, PhoneIncoming, ShieldCheck } from "lucide-react";
import { Phone as PhoneFrame } from "@/components/Coach";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useIncomingCalls } from "@/components/NirvanaIncomingCalls";
import {
  updateCallData, useCallData, useNativeCallsPlugin,
  type CallPreferences, type NativeCallStatus, type NativeCallsPlugin,
} from "@/lib/nirvana-calls";
export const Route = createFileRoute("/call-settings")({ head: () => ({ meta: [
  { title: "Reminder calls · Nirvana" }, { name: "description", content: "Choose reminder calls, daily check-ins and quiet hours for Nirvana." },
  { property: "og:title", content: "Reminder calls · Nirvana" }, { property: "og:description", content: "Your Nirvana incoming calls, on your terms." },
  { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" },
] }), component: CallSettings });
function CallSettings() {
  const { preferences: p, history } = useCallData(); const { testCall } = useIncomingCalls();
  const native = useNativeCallsPlugin();
  const set = (patch: Partial<CallPreferences>) => updateCallData(d => ({ ...d, preferences: { ...d.preferences, ...patch } }));
  return <PhoneFrame><header className="px-4 pt-3"><Button asChild variant="ghost" className="rounded-full"><Link to="/"><ArrowLeft />Nirvana</Link></Button></header><div className="min-h-0 flex-1 overflow-y-auto px-5 pb-8 pt-4"><h1 className="text-[30px] font-bold">Reminder calls</h1><section className="mt-5 border-y border-border py-4"><div className="flex items-center gap-3"><PhoneIncoming className="h-6 w-6 text-live" /><label htmlFor="calls-enabled" className="flex-1 font-semibold">Let Nirvana call me</label><Switch id="calls-enabled" checked={p.enabled} onCheckedChange={enabled => set({ enabled })} /></div><p className="mt-3 text-sm text-muted-foreground">{native ? "Android can ring for your saved reminders and check-ins while Nirvana is closed. Choose the call permissions below." : "Incoming calls work while Nirvana is open. Sound may need a tap in your browser."}</p></section>
    <section className="py-5"><h2 className="mb-3 text-xs font-semibold uppercase text-muted-foreground">When to call</h2><div className="flex items-center justify-between py-3"><label htmlFor="reminder-calls" className="flex items-center gap-3 text-[15px]"><BellRing className="h-5 w-5" />Due reminders</label><Switch id="reminder-calls" checked={p.reminders} disabled={!p.enabled} onCheckedChange={reminders => set({ reminders })} /></div><div className="flex items-center justify-between py-3"><label htmlFor="daily-checkins" className="text-[15px]">Daily supportive check-in</label><Switch id="daily-checkins" checked={p.checkIns} disabled={!p.enabled} onCheckedChange={checkIns => set({ checkIns })} /></div><label className="flex items-center justify-between gap-4 py-3 text-sm">Check-in time<input type="time" aria-label="Check-in time" disabled={!p.enabled || !p.checkIns} value={p.checkInTime} onChange={e => { if (e.target.value) set({ checkInTime: e.target.value }); }} className="rounded-lg border border-input bg-card p-2" /></label><p className="text-xs text-muted-foreground">At most once a day, using this device’s local time.</p></section>
    <section className="border-t border-border py-5"><div className="flex items-center gap-3"><Mail className="h-5 w-5" /><label htmlFor="email-alerts" className="flex-1 font-semibold">Call me about special emails</label><Switch id="email-alerts" checked={p.emailAlerts} disabled={!p.enabled} onCheckedChange={emailAlerts => set({ emailAlerts })} /></div><p className="mt-2 text-xs text-muted-foreground">Needs Gmail connected. Nirvana checks every 2 minutes while the app is open.</p>
      <label className="mt-4 block text-sm">Important people (emails or names, comma separated)<textarea aria-label="Important senders" rows={2} disabled={!p.enabled || !p.emailAlerts} value={p.watchSenders} onChange={e => set({ watchSenders: e.target.value })} placeholder="boss@work.com, Mom, bank" className="mt-1.5 block w-full rounded-lg border border-input bg-card p-2" /></label>
      <label className="mt-3 block text-sm">Words to watch for<textarea aria-label="Watch keywords" rows={2} disabled={!p.enabled || !p.emailAlerts} value={p.watchKeywords} onChange={e => set({ watchKeywords: e.target.value })} className="mt-1.5 block w-full rounded-lg border border-input bg-card p-2" /></label>
      <div className="mt-3 flex items-center justify-between"><label htmlFor="watch-important" className="text-sm">Also when Gmail marks it important</label><Switch id="watch-important" checked={p.watchImportant} disabled={!p.enabled || !p.emailAlerts} onCheckedChange={watchImportant => set({ watchImportant })} /></div></section>
    <section className="border-t border-border py-5"><div className="flex items-center gap-3"><Moon className="h-5 w-5" /><label htmlFor="quiet-hours" className="flex-1 font-semibold">Quiet hours</label><Switch id="quiet-hours" checked={p.quietEnabled} onCheckedChange={quietEnabled => set({ quietEnabled })} /></div><div className="mt-4 grid grid-cols-2 gap-4">{([{ label: "From", key: "quietStart" }, { label: "Until", key: "quietEnd" }] as const).map(({ label, key }) => <label key={key} className="text-sm">{label}<input type="time" aria-label={`Quiet hours ${label.toLowerCase()}`} value={p[key]} disabled={!p.quietEnabled} onChange={e => { if (e.target.value) set({ [key]: e.target.value }); }} className="mt-1.5 block w-full rounded-lg border border-input bg-card p-2" /></label>)}</div></section>
    {native ? <NativeCallSetup plugin={native} /> : <><section className="border-t border-border py-5"><h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5" />When the app is closed</h2><p className="mt-2 text-sm text-muted-foreground">Background notifications are not set up yet. Connecting the notification service is required; on iPhone, you’ll also need to add Nirvana to your Home Screen.</p><Button disabled variant="outline" className="mt-3 w-full rounded-full">Notification setup needed</Button></section><Button onClick={testCall} className="h-11 w-full rounded-full"><Phone />Test incoming call</Button></>}
    <section className="mt-6"><h2 className="font-semibold">Recent calls</h2>{!history.length ? <p className="mt-3 text-sm text-muted-foreground">No calls yet.</p> : <ul className="mt-2 divide-y divide-border">{history.slice(0, 10).map(c => <li key={c.id} className="flex items-start gap-3 py-3"><PhoneIncoming className="mt-1 h-4 w-4 text-muted-foreground" /><div className="min-w-0 flex-1"><p className={`text-sm font-medium ${c.outcome === "missed" || c.outcome === "declined" ? "text-destructive" : ""}`}>{c.outcome === "missed" || c.outcome === "declined" ? "Missed call" : "Nirvana"} · {c.reason === "reminder" ? "Reminder" : c.reason === "email" ? "Important email" : c.reason === "test" ? "Test call" : "Check-in"}</p><p className="mt-1 text-xs text-muted-foreground">{c.outcome} · {new Date(c.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</p></div></li>)}</ul>}</section>
  </div></PhoneFrame>;
}

function NativeCallSetup({ plugin }: { plugin: NativeCallsPlugin }) {
  const [status, setStatus] = useState<NativeCallStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    let disposed = false;
    const refresh = () => { void plugin.getStatus().then(value => { if (!disposed) setStatus(value); }).catch(() => { if (!disposed) setError("Could not check Android call permissions. Please reopen Nirvana and try again."); }); };
    refresh(); window.addEventListener("focus", refresh); document.addEventListener("visibilitychange", refresh);
    return () => { disposed = true; window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh); };
  }, [plugin]);
  const run = async (action: () => Promise<void>) => {
    if (busy) return;
    setBusy(true); setNotice(""); setError("");
    try { await action(); setStatus(await plugin.getStatus()); }
    catch { setError("Android call setup needs attention. Check the permissions below and try again."); }
    finally { setBusy(false); }
  };
  const test = () => void run(async () => {
    const current = await plugin.getStatus(); setStatus(current);
    if (!current.notificationsGranted || !current.channelEnabled) { setError("Allow call notifications before scheduling a test."); return; }
    if (!current.exactAlarmsAllowed) { setError("Allow alarms and reminders before scheduling a test."); return; }
    await plugin.scheduleTestCall({ delaySeconds: 15 });
    setNotice("Test call scheduled in 15 seconds. Lock your Samsung now, then tap Answer when Nirvana rings.");
  });
  return <section className="border-t border-border py-5"><h2 className="flex items-center gap-2 font-semibold"><ShieldCheck className="h-5 w-5" />Android incoming calls</h2>
    <p className="mt-2 text-sm text-muted-foreground">{status?.systemRingtone === false ? "Calls use the sound chosen in Android notification settings." : "Calls use your phone’s system ringtone unless you choose another sound in Android notification settings."} Answer brings you into Nirvana for two-way voice.</p>
    <div className="mt-4 space-y-3 text-sm">
      <div className="flex items-center justify-between gap-3"><span>Call notifications · {status ? status.notificationsGranted && status.channelEnabled ? "Allowed" : "Needed" : "Checking…"}</span><Button disabled={busy} variant="outline" size="sm" onClick={() => void run(async () => { setStatus(await plugin.requestCallPermissions()); })}>Allow</Button></div>
      <div className="flex items-center justify-between gap-3"><span>Notification channel</span><Button disabled={busy} variant="outline" size="sm" onClick={() => void run(() => plugin.openSettings({ section: "notifications" }))}>Open settings</Button></div>
      <div className="flex items-center justify-between gap-3"><span>Lock-screen call display · {status ? status.fullScreenAllowed ? "Allowed" : "Optional setup" : "Checking…"}</span><Button disabled={busy} variant="outline" size="sm" onClick={() => void run(() => plugin.openSettings({ section: "fullScreen" }))}>Open settings</Button></div>
      <div className="flex items-center justify-between gap-3"><span>Alarms and reminders · {status ? status.exactAlarmsAllowed ? "Allowed" : "Needed" : "Checking…"}</span><Button disabled={busy} variant="outline" size="sm" onClick={() => void run(() => plugin.openSettings({ section: "exactAlarms" }))}>Open settings</Button></div>
    </div>
    <p className="mt-4 text-xs text-muted-foreground">Saved reminders and the next seven daily check-ins are scheduled on this phone. Special email checks still need Nirvana open.</p>
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}{notice && <p role="status" className="mt-3 text-sm">{notice}</p>}
    <Button disabled={busy || !status} onClick={test} className="mt-4 h-11 w-full rounded-full"><Phone />Test call in 15 seconds</Button>
  </section>;
}
