// Keeps one voice call alive across the whole app so moving between pages never hangs up.
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { Phone as PhoneIcon } from "lucide-react";
import type { Mood } from "@/components/Coach";
import { playConnected, startRinging } from "@/lib/ringtone";
import { useLiveVoice, type LiveEvent } from "@/hooks/use-live-voice";
import { contextSnapshot, dispatch } from "@/lib/nirvana-store";
import type { NirvanaAction } from "@/lib/nirvana-tools";
import { isVoiceBusy, setVoiceBusy, setNativeVoiceBusy } from "@/lib/nirvana-calls";
import { getPersona, usePersona } from "@/lib/nirvana-persona";

export type Line = { who: "nirvana" | "you"; text: string; at: string };
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const fmtTime = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function useVoiceCallState() {
  const [secs, setSecs] = useState(0);
  const [mood, setMood] = useState<Mood>("idle");
  const [caption, setCaption] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [ended, setEnded] = useState(false);
  const [hangingUp, setHangingUp] = useState(false);
  const quiet = useRef<ReturnType<typeof setTimeout>>(undefined);
  const ownsVoice = useRef(false);

  const onEvent = (e: LiveEvent) => {
    if (e.type === "session.output_transcript.delta" || e.type === "session.input_transcript.delta") {
      const who = e.type === "session.output_transcript.delta" ? "nirvana" : "you";
      const delta = typeof e["delta"] === "string" ? e["delta"] : "";
      if (!delta) return;
      setLines((l) => {
        const last = l.at(-1);
        return last?.who === who ? [...l.slice(0, -1), { ...last, text: last.text + delta }] : [...l, { who, text: delta.trimStart(), at: clock() }];
      });
      if (who === "nirvana") {
        setMood("speaking");
        setCaption((c) => (c + delta).slice(-140));
        clearTimeout(quiet.current);
        quiet.current = setTimeout(() => { setMood("listening"); setCaption(""); }, 1400);
      } else setCaption("");
    } else if (e.type === "app.delegation.pending") setWorking(true);
    else if (e.type === "app.nirvana.hangup") { setHangingUp(true); setEnded(true); }
    else if (e.type === "app.nirvana.action") {
      const a = e["action"] as NirvanaAction | undefined;
      if (a) { dispatch(String(e["key"]), a); setDone(labelFor(a)); setTimeout(() => setDone(null), 3500); }
    } else if (e.type === "session.commentary.appended" || e.type === "session.output_transcript.delta") setWorking(false);
  };

  const call = useLiveVoice({ onEvent });
  const live = call.status === "connected";
  const ringing = call.status === "connecting";
  const inCall = ringing || live || call.status === "stopping";

  useEffect(() => {
    if (!ringing || !getPersona().sounds) return;
    return startRinging();
  }, [ringing]);
  useEffect(() => {
    if (!live) return;
    if (getPersona().sounds) playConnected();
    setMood("listening");
    const t = setInterval(() => setSecs((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [live]);
  useEffect(() => { if (call.status === "closed") { setMood("idle"); setCaption(""); setWorking(false); setHangingUp(false); } }, [call.status]);
  useEffect(() => {
    if (inCall) { ownsVoice.current = true; setVoiceBusy(true); }
    else if (ownsVoice.current) { ownsVoice.current = false; setVoiceBusy(false); }
    void setNativeVoiceBusy(isVoiceBusy()).catch(() => {});
    const timer = inCall ? setInterval(() => { if (ownsVoice.current) void setNativeVoiceBusy(true).catch(() => {}); }, 20_000) : undefined;
    return () => clearInterval(timer);
  }, [inCall]);
  useEffect(() => () => {
    if (ownsVoice.current) { ownsVoice.current = false; setVoiceBusy(false); void setNativeVoiceBusy(isVoiceBusy()).catch(() => {}); }
  }, []);

  const start = () => { if (isVoiceBusy()) return; ownsVoice.current = true; setVoiceBusy(true); void setNativeVoiceBusy(true).catch(() => {}); setSecs(0); setLines([]); setEnded(false); call.start(contextSnapshot()); };
  const end = () => { setEnded(true); call.stop(); };

  return { call, secs, mood, caption, lines, working, done, ended, hangingUp, live, ringing, inCall, start, end };
}

type VoiceCall = ReturnType<typeof useVoiceCallState>;
// Kept on globalThis so live code reloads reuse one context instead of orphaning the call screen.
const g = globalThis as { __nirvanaVoiceCtx?: React.Context<VoiceCall | null> };
const Ctx = (g.__nirvanaVoiceCtx ??= createContext<VoiceCall | null>(null));

export function VoiceCallProvider({ children }: { children: ReactNode }) {
  const v = useVoiceCallState();
  return (
    <Ctx.Provider value={v}>
      {children}
      <audio ref={v.call.audioRef} className="hidden" />
      <OngoingCallPill />
    </Ctx.Provider>
  );
}

export function useVoiceCall() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useVoiceCall must be used inside VoiceCallProvider");
  return v;
}

/** Green "tap to return to call" pill, like iPhone, shown on every page except the call screen. */
function OngoingCallPill() {
  const v = useVoiceCall();
  const { pathname } = useLocation();
  const persona = usePersona();
  if (!v.inCall || pathname === "/") return null;
  return (
    <Link
      to="/"
      aria-label={`Return to call with ${persona.name}`}
      className="animate-rise fixed left-1/2 top-[max(env(safe-area-inset-top),8px)] z-40 flex -translate-x-1/2 items-center gap-2 rounded-full bg-live px-4 py-2 text-sm font-semibold text-live-foreground shadow-[var(--shadow-soft)]"
    >
      <PhoneIcon className="h-4 w-4 fill-current" />
      <span>{v.ringing ? "Calling…" : v.call.status === "stopping" ? "Ending…" : `${persona.name} · ${fmtTime(v.secs)}`}</span>
      {v.live && <span className="h-2 w-2 animate-pulse rounded-full bg-live-foreground" />}
    </Link>
  );
}

function labelFor(a: NirvanaAction) {
  switch (a.kind) {
    case "add_task": return `Added “${a.title}”`;
    case "complete_task": return "Marked done";
    case "delete_task": return "Removed to-do";
    case "add_note": return "Note saved";
    case "delete_note": return "Note deleted";
    case "remember": return "Remembered";
    case "save_plan": return `Plan “${a.title}” saved`;
  }
}
