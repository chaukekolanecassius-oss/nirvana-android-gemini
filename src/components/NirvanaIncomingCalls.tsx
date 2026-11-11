import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Clock3, MessageCircle, Mic, MicOff, Phone as PhoneIcon, PhoneMissed, PhoneOff } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Orb, Phone } from "@/components/Coach";
import { usePersona } from "@/lib/nirvana-persona";
import { contextSnapshot, dispatch, getData, updateData, useNirvanaData } from "@/lib/nirvana-store";
import type { NirvanaAction } from "@/lib/nirvana-tools";
import {
  getCallData, isVoiceBusy, isQuietTime, localDate, nextProactiveCall, recordCall,
  setVoiceBusy, updateCallData, useCallData, buildNativeSchedule,
  createNativeActionDrainer, nativeAnswerReadiness, useNativeCallsPlugin,
  setNativeVoiceBusy, syncNativeSchedule,
  type IncomingCall, type CallRecord, type NativeCallAction,
} from "@/lib/nirvana-calls";
import { startRinging } from "@/lib/ringtone";
import { useLiveVoice } from "@/hooks/use-live-voice";
import { supabase } from "@/integrations/supabase/client";
import { gmailSpecialEmails } from "@/lib/gmail.functions";
import { parseList } from "@/lib/email-watch";

const IncomingContext = createContext<{ testCall: () => void }>({ testCall: () => {} });
export const useIncomingCalls = () => useContext(IncomingContext);

export function NirvanaIncomingCalls({ children }: { children: ReactNode }) {
  const [incoming, setIncoming] = useState<IncomingCall | null>(null);
  const [phase, setPhase] = useState<"ringing" | "answered">("ringing");
  const [seconds, setSeconds] = useState(0);
  const [caption, setCaption] = useState("");
  const [expanded, setExpanded] = useState(false);
  const [nativeError, setNativeError] = useState("");
  const [missed, setMissed] = useState<{ reason: IncomingCall["reason"]; at: Date } | null>(null);
  const persona = usePersona();
  const { tasks } = useNirvanaData();
  const { preferences } = useCallData();
  const native = useNativeCallsPlugin();
  const current = useRef<IncomingCall | null>(null);
  const answered = useRef(new Set<string>());
  const ownsVoice = useRef(false);
  const nativeDrainer = useRef(createNativeActionDrainer());
  const audioStop = useRef<(() => void) | null>(null);
  const voice = useLiveVoice({ onEvent: event => {
    if (event.type === "session.output_transcript.delta" && typeof event["delta"] === "string") setCaption(c => (c + event["delta"]).slice(-220));
    if (event.type === "app.nirvana.action" && event["action"]) dispatch(String(event["key"]), event["action"] as NirvanaAction);
  } });
  const show = (call: IncomingCall) => {
    if (current.current || isVoiceBusy()) return;
    current.current = call;
    setPhase("ringing"); setSeconds(0); setCaption(""); setIncoming(call);
    if (native) void native.presentIncomingCall({ call: { ...call, name: persona.name } }).catch(() => {
      if (current.current?.id === call.id) { current.current = null; setIncoming(null); }
      setNativeError("Android call setup is incomplete. Open Call settings to check permissions.");
    });
  };
  const markHandled = (call: IncomingCall) => {
    if (call.taskId) updateData(d => ({ ...d, tasks: d.tasks.map(task => task.id === call.taskId && task.due && call.id === `reminder:${task.id}:${Date.parse(task.due)}` ? { ...task, reminded: true } : task) }));
    if (call.reason === "check-in") {
      const day = call.id.startsWith("check-in:") ? call.id.slice("check-in:".length) : localDate(new Date(call.at));
      if (/^\d{4}-\d{2}-\d{2}$/.test(day)) updateCallData(d => ({ ...d, preferences: { ...d.preferences, lastCheckIn: !d.preferences.lastCheckIn || day > d.preferences.lastCheckIn ? day : d.preferences.lastCheckIn } }));
    }
  };
  const finish = (outcome: CallRecord["outcome"]) => {
    const call = current.current;
    if (!call) return;
    audioStop.current?.(); audioStop.current = null;
    voice.stop();
    if (ownsVoice.current) { ownsVoice.current = false; setVoiceBusy(false); }
    void setNativeVoiceBusy(isVoiceBusy()).catch(() => {});
    if (native) {
      markHandled(call);
      void native.cancelIncomingCall({ callId: call.id }).catch(() => {});
    }
    if (outcome === "snoozed" && call.taskId) updateData(d => ({ ...d, tasks: d.tasks.map(t => t.id === call.taskId ? { ...t, due: new Date(Date.now() + 10 * 60_000).toISOString(), reminded: false } : t) }));
    // An answered call has already been recorded; ending must not change its outcome.
    if (!answered.current.has(call.id)) recordCall(call, outcome);
    if ((outcome === "missed" || outcome === "declined") && !answered.current.has(call.id)) setMissed({ reason: call.reason, at: new Date() });
    current.current = null; setIncoming(null);
  };
  useEffect(() => { if (!missed) return; const t = setTimeout(() => setMissed(null), 12_000); return () => clearTimeout(t); }, [missed]);
  useEffect(() => {
    if (native) return;
    const check = () => {
      if (document.visibilityState !== "visible" || current.current || isVoiceBusy()) return;
      const now = new Date();
      const next = nextProactiveCall(getData().tasks, getCallData().preferences, now);
      if (!next) return;
      if (next.taskId) updateData(d => ({ ...d, tasks: d.tasks.map(t => t.id === next.taskId ? { ...t, reminded: true } : t) }));
      if (next.reason === "check-in") updateCallData(d => ({ ...d, preferences: { ...d.preferences, lastCheckIn: localDate(now) } }));
      show({ ...next, id: crypto.randomUUID(), at: now.toISOString() });
    };
    const timer = setInterval(check, 1000);
    document.addEventListener("visibilitychange", check);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", check); };
  }, [native]);
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    const sync = () => {
      void syncNativeSchedule(preferences.enabled, buildNativeSchedule(tasks, preferences, persona.name)).then(() => { if (!disposed) setNativeError(""); }).catch(() => {
        if (!disposed) setNativeError("Android call setup is incomplete. Open Call settings to check permissions.");
      });
    };
    sync();
    const timer = setInterval(sync, 30 * 60_000);
    document.addEventListener("visibilitychange", sync);
    window.addEventListener("focus", sync);
    return () => { disposed = true; clearInterval(timer); document.removeEventListener("visibilitychange", sync); window.removeEventListener("focus", sync); };
  }, [native, tasks, preferences, persona.name]);
  // Email watch: while the app is open, check for special unread emails every 2 minutes.
  useEffect(() => {
    let running = false;
    const checkMail = async () => {
      const p = getCallData().preferences;
      if (running || !p.enabled || !p.emailAlerts || document.visibilityState !== "visible" || current.current || isVoiceBusy() || isQuietTime(p, new Date())) return;
      running = true;
      try {
        const { data } = await supabase.auth.getSession();
        if (!data.session) return;
        const res = await gmailSpecialEmails({ data: { senders: parseList(p.watchSenders), keywords: parseList(p.watchKeywords), gmailImportant: p.watchImportant } });
        const seen = new Set(getCallData().preferences.emailSeen);
        const fresh = res.matches.filter(m => !seen.has(m.id));
        if (!fresh.length) return;
        updateCallData(d => ({ ...d, preferences: { ...d.preferences, emailSeen: [...fresh.map(m => m.id), ...d.preferences.emailSeen].slice(0, 200) } }));
        const first = fresh[0]!;
        const more = fresh.length > 1 ? ` (and ${fresh.length - 1} more)` : "";
        show({ id: crypto.randomUUID(), reason: "email", message: `Email from ${first.from}: “${first.subject}” — ${first.why}${more}.`, at: new Date().toISOString() });
      } catch { /* Gmail not connected or offline; try again next round */ }
      finally { running = false; }
    };
    const first = setTimeout(() => void checkMail(), 5000);
    const timer = setInterval(() => void checkMail(), 120_000);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [native, persona.name]);
  useEffect(() => {
    if (native || !incoming || phase !== "ringing") return;
    const stop = startRinging(); audioStop.current = stop;
    const timeout = setTimeout(() => finish("missed"), 30_000);
    return () => { stop(); clearTimeout(timeout); };
  }, [native, incoming, phase]);
  useEffect(() => {
    if (phase !== "answered" || voice.status !== "connected") return;
    const timer = setInterval(() => setSeconds(s => s + 1), 1000);
    return () => clearInterval(timer);
  }, [phase, voice.status]);
  const reasonLabel = !incoming ? "" : incoming.reason === "reminder" ? "Reminder" : incoming.reason === "test" ? "Test call" : incoming.reason === "email" ? "Important email" : "Check-in";
  useEffect(() => { if (!incoming) setExpanded(false); }, [incoming]);
  const answer = () => {
    if (!incoming || answered.current.has(incoming.id) || isVoiceBusy()) return;
    audioStop.current?.(); audioStop.current = null;
    if (native) { markHandled(incoming); void native.cancelIncomingCall({ callId: incoming.id }).catch(() => {}); }
    answered.current.add(incoming.id);
    recordCall(incoming, "answered"); setPhase("answered"); ownsVoice.current = true; setVoiceBusy(true);
    void setNativeVoiceBusy(true).catch(() => {});
    voice.start(`${contextSnapshot()}\nIncoming Nirvana call: ${incoming.reason}. The user just answered your call. Begin by saying why you called: ${incoming.message}.${incoming.reason === "email" ? " Offer to read it to them or help reply; the full email is in their Gmail." : ""} Keep it warm and concise, then listen. Do not pretend to have contacted them outside this app.`);
  };
  const handleNativeAction = (event: NativeCallAction) => {
    if (event.action === "answer") {
      if (answered.current.has(event.call.id) || getCallData().history.some(call => call.id === event.call.id && call.outcome === "answered")) return true;
      const readiness = nativeAnswerReadiness(event, { now: Date.now(), visible: document.visibilityState === "visible", focused: document.hasFocus(), audioMounted: !!voice.audioRef.current, busy: isVoiceBusy() || !!current.current && current.current.id !== event.call.id });
      if (readiness === "wait") return false;
      if (readiness === "expired") {
        markHandled(event.call); recordCall(event.call, "missed"); setMissed({ reason: event.call.reason, at: new Date() });
        return true;
      }
      current.current = event.call;
      setIncoming(event.call); setPhase("answered"); setSeconds(0); setCaption("");
      markHandled(event.call); answered.current.add(event.call.id); recordCall(event.call, "answered");
      ownsVoice.current = true; setVoiceBusy(true); void setNativeVoiceBusy(true).catch(() => {});
      voice.start(`${contextSnapshot()}\nIncoming Nirvana call: ${event.call.reason}. The user just answered your call. Begin by saying why you called: ${event.call.message}.${event.call.reason === "email" ? " Offer to read it to them or help reply; the full email is in their Gmail." : ""} Keep it warm and concise, then listen. Do not pretend to have contacted them outside this app.`);
      return true;
    }
    markHandled(event.call);
    const alreadyAnswered = answered.current.has(event.call.id) || getCallData().history.some(call => call.id === event.call.id && call.outcome === "answered");
    if (!alreadyAnswered) {
      recordCall(event.call, event.action === "decline" ? "declined" : "missed");
      setMissed({ reason: event.call.reason, at: new Date(event.createdAtMillis) });
    }
    if (current.current?.id === event.call.id && !alreadyAnswered) { current.current = null; setIncoming(null); }
    return true;
  };
  const nativeHandler = useRef(handleNativeAction);
  nativeHandler.current = handleNativeAction;
  useEffect(() => {
    if (!native) return;
    let disposed = false;
    let removeListener: (() => void | Promise<void>) | undefined;
    const drain = () => {
      if (disposed || document.visibilityState !== "visible") return;
      void nativeDrainer.current(native, event => disposed ? false : nativeHandler.current(event)).catch(() => {
        if (!disposed) setNativeError("Android call actions will retry when Nirvana is ready.");
      });
    };
    drain();
    const timer = setInterval(drain, 1000);
    document.addEventListener("visibilitychange", drain); window.addEventListener("focus", drain);
    if (native.addListener) void Promise.resolve(native.addListener("callAction", drain)).then(handle => {
      if (disposed) void handle.remove(); else removeListener = () => handle.remove();
    }).catch(() => {});
    return () => { disposed = true; clearInterval(timer); document.removeEventListener("visibilitychange", drain); window.removeEventListener("focus", drain); void removeListener?.(); };
  }, [native]);
  useEffect(() => {
    if (phase !== "answered" || !incoming) return;
    if (voice.status === "closed") {
      if (ownsVoice.current) { ownsVoice.current = false; setVoiceBusy(false); void setNativeVoiceBusy(isVoiceBusy()).catch(() => {}); }
      return;
    }
    const timer = setInterval(() => { if (ownsVoice.current) void setNativeVoiceBusy(true).catch(() => {}); }, 20_000);
    return () => clearInterval(timer);
  }, [phase, incoming, voice.status]);
  useEffect(() => () => {
    if (ownsVoice.current) { ownsVoice.current = false; setVoiceBusy(false); void setNativeVoiceBusy(isVoiceBusy()).catch(() => {}); }
  }, []);
  const testCall = () => show({ id: crypto.randomUUID(), reason: "test", message: "A quick hello from Nirvana. How’s your day going?", at: new Date().toISOString() });
  return <IncomingContext.Provider value={{ testCall }}>{children}<audio ref={voice.audioRef} className="hidden" />
    {nativeError && <div role="status" className="fixed inset-x-4 bottom-4 z-[110] mx-auto max-w-[408px] rounded-2xl bg-card p-3 text-sm shadow-xl"><Link to="/call-settings">{nativeError}</Link><button type="button" aria-label="Dismiss call notice" onClick={() => setNativeError("")} className="ml-2 underline">Dismiss</button></div>}
    {missed && !incoming && <div role="status" className="fixed inset-x-0 top-0 z-[100] mx-auto max-w-[440px] px-2 pt-[max(8px,env(safe-area-inset-top))] sm:pt-10">
      <div className="animate-banner flex items-center gap-3 rounded-[26px] bg-glass-strong p-3 shadow-2xl ring-1 ring-border backdrop-blur-2xl">
        <span className="relative grid h-12 w-12 shrink-0 place-items-center"><Orb size="48px" mood="idle" className="opacity-80" /><span className="absolute -bottom-0.5 -right-0.5 grid h-5 w-5 place-items-center rounded-full bg-destructive text-destructive-foreground ring-2 ring-background"><PhoneMissed className="h-3 w-3" /></span></span>
        <button type="button" onClick={() => setMissed(null)} className="min-w-0 flex-1 text-left"><span className="block truncate text-[16px] font-semibold">{persona.name}</span><span className="block text-[13px] text-destructive">Missed voice call · {missed.at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}</span></button>
        <Link to="/chat" aria-label="Message" onClick={() => setMissed(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-glass text-foreground active:scale-90"><MessageCircle className="h-5 w-5" /></Link>
        <Link to="/" aria-label="Call back" onClick={() => setMissed(null)} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-live text-live-foreground active:scale-90"><PhoneIcon className="h-5 w-5 fill-current" /></Link>
      </div>
    </div>}
    {incoming && phase === "ringing" && !expanded && <div role="alertdialog" aria-labelledby="incoming-name" className="fixed inset-x-0 top-0 z-[100] mx-auto max-w-[440px] px-2 pt-[max(8px,env(safe-area-inset-top))] sm:pt-10">
      <div className="animate-banner rounded-[26px] bg-glass-strong p-3 shadow-2xl ring-1 ring-border backdrop-blur-2xl">
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setExpanded(true)} aria-label="Open call" className="flex min-w-0 flex-1 items-center gap-3 text-left">
            <span className="relative grid h-12 w-12 shrink-0 place-items-center"><span className="absolute -inset-1 animate-pulse rounded-full ring-2 ring-live/60" /><Orb size="48px" mood="happy" /></span>
            <span className="min-w-0"><span id="incoming-name" className="block truncate text-[16px] font-semibold">{persona.name}</span><span className="flex items-center gap-1 text-[13px] text-muted-foreground"><PhoneIcon className="h-3 w-3" />{reasonLabel} · voice call</span></span>
          </button>
          <button type="button" aria-label="Decline incoming call" onClick={() => finish("declined")} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-destructive text-destructive-foreground active:scale-90"><PhoneOff className="h-5 w-5" /></button>
          <button type="button" aria-label="Answer incoming call" onClick={answer} className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-live text-live-foreground active:scale-90"><PhoneIcon className="h-5 w-5 fill-current" /></button>
        </div>
      </div>
    </div>}
    {incoming && (phase === "answered" || expanded) && <div className="fixed inset-0 z-[100]" role="dialog" aria-modal="true" aria-labelledby="incoming-full-name"><Phone>
      <div className="pt-[6dvh] text-center">
        <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-muted-foreground">{phase === "ringing" ? "Incoming call" : "On call with"}</p>
        <h1 id="incoming-full-name" className="mt-1 bg-gradient-to-b from-foreground to-foreground/60 bg-clip-text text-[40px] font-bold leading-tight tracking-tight text-transparent">{persona.name}</h1>
        <p className="mt-0.5 flex items-center justify-center gap-1.5 text-[17px] text-muted-foreground">{phase === "answered" && voice.status === "connected" && <span className="h-2 w-2 animate-pulse rounded-full bg-live" />}<span className="tabular-nums">{phase === "ringing" ? reasonLabel : voice.status === "connected" ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}` : voice.status === "connecting" ? "Connecting…" : "Call unavailable"}</span></p>
      </div>
      <div className="relative flex flex-1 flex-col items-center justify-center">
        <div className="absolute aspect-square w-[85%] rounded-full blur-2xl" style={{ background: "var(--orb-glow)" }} />
        {phase === "ringing" && <><div className="animate-ripple absolute aspect-square rounded-full border-2 border-ring-soft" style={{ width: "min(60vw, 30dvh)" }} /><div className="animate-ripple absolute aspect-square rounded-full border-2 border-ring-soft" style={{ width: "min(60vw, 30dvh)", animationDelay: "1s" }} /></>}
        <Orb size="min(54vw, 27dvh)" mood={phase === "ringing" ? "happy" : "listening"} speechLevel={phase === "answered" ? voice.speechLevel : 0} className="animate-orb" />
        <div className="absolute bottom-0 w-full px-8 text-center">
          {phase === "answered" && caption && <p className="mx-auto max-w-xs rounded-2xl bg-glass px-4 py-2 text-sm font-medium backdrop-blur-xl break-words">{caption}</p>}
          {voice.error && <p role="alert" className="mx-auto mt-2 max-w-xs rounded-2xl bg-destructive/10 px-4 py-2 text-sm text-destructive">{voice.error}</p>}
          {voice.playbackBlocked && <Button variant="secondary" className="mt-2" onClick={voice.resumePlayback}>Tap to hear {persona.name}</Button>}
        </div>
      </div>
      {phase === "ringing" ? <div className="mb-8 px-8"><div className="mb-7 flex justify-around text-[13px] text-foreground/80"><button type="button" className="flex flex-col items-center gap-1.5" onClick={() => finish("snoozed")}><span className="grid h-12 w-12 place-items-center rounded-full bg-glass-strong backdrop-blur-xl"><Clock3 className="h-5 w-5" /></span>{incoming.taskId ? "In 10 min" : "Later"}</button><Link to="/chat" className="flex flex-col items-center gap-1.5" onClick={() => finish("declined")}><span className="grid h-12 w-12 place-items-center rounded-full bg-glass-strong backdrop-blur-xl"><MessageCircle className="h-5 w-5" /></span>Message</Link></div>
        <div className="flex justify-around"><CallBtn label="Decline" tone="end" onClick={() => finish("declined")}><PhoneOff /></CallBtn><CallBtn label="Answer" tone="call" onClick={answer}><PhoneIcon className="fill-current" /></CallBtn></div></div>
      : <div className="mb-8 flex items-start justify-center gap-10 px-6"><CallBtn label={voice.muted ? "unmute" : "mute"} disabled={voice.status !== "connected"} onClick={() => voice.setMuted(!voice.muted)}>{voice.muted ? <MicOff /> : <Mic />}</CallBtn><CallBtn label="end" tone="end" onClick={() => finish("answered")}><PhoneOff /></CallBtn><Link to="/chat" onClick={() => finish("answered")} className="flex flex-col items-center gap-1.5"><span className="grid h-[68px] w-[68px] place-items-center rounded-full bg-glass-strong backdrop-blur-xl [&_svg]:h-7 [&_svg]:w-7"><MessageCircle /></span><span className="text-[13px] font-medium text-foreground/80">message</span></Link></div>}
    </Phone></div>}
  </IncomingContext.Provider>;
}
function CallBtn({ children, label, tone, onClick, disabled }: { children: ReactNode; label: string; tone?: "call" | "end"; onClick: () => void; disabled?: boolean }) {
  const c = tone === "call" ? "bg-live text-live-foreground" : tone === "end" ? "bg-destructive text-destructive-foreground" : "bg-glass-strong text-foreground backdrop-blur-xl";
  return <button type="button" aria-label={label} onClick={onClick} disabled={disabled} className="group flex flex-col items-center gap-1.5 disabled:opacity-40"><span className={`grid h-[68px] w-[68px] place-items-center rounded-full transition group-active:scale-90 [&_svg]:h-7 [&_svg]:w-7 ${c}`}>{children}</span><span className="text-[13px] font-medium capitalize text-foreground/80">{label}</span></button>;
}
