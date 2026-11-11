import { createFileRoute, Link } from "@tanstack/react-router";
import { useState, type ReactNode } from "react";
import { Captions, LayoutGrid, MessageCircle, MessageSquareText, Mic, MicOff, Phone as PhoneIcon, PhoneOff, Play, X, Settings } from "lucide-react";
import { Orb, Phone } from "@/components/Coach";
import { fmtTime, useVoiceCall } from "@/components/VoiceCallProvider";
import { usePersona } from "@/lib/nirvana-persona";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Call Nirvana · Your personal agent" },
      { name: "description", content: "Talk to Nirvana out loud — it sets reminders, takes notes, remembers you and plans your day." },
      { property: "og:title", content: "Call Nirvana · Your personal agent" },
      { property: "og:description", content: "Talk to Nirvana out loud — it sets reminders, takes notes, remembers you and plans your day." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: VoiceCall,
});

function VoiceCall() {
  const v = useVoiceCall();
  const persona = usePersona();
  const [captions, setCaptions] = useState(persona.captions);
  const [sheet, setSheet] = useState(false);
  const { call, secs, mood, caption, lines, working, done, ended, live, ringing, inCall, start, end } = v;

  const status =
    ringing ? "Calling…" :
    v.hangingUp ? "Saying goodbye…" : call.status === "stopping" ? "Ending…" :
    !live ? (ended && secs ? `Call ended · ${fmtTime(secs)}` : "") :
    call.muted ? "You're muted" : working ? `${persona.name} is on it…` : mood === "speaking" ? `${persona.name} is speaking` : `${persona.name} is listening`;

  return (
    <Phone>
      <div className="relative pt-[6dvh] text-center">
        <Link to="/settings" aria-label="Settings" title="Settings, reminders & plugins" className="absolute left-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-glass-strong backdrop-blur-xl"><Settings className="h-5 w-5" /></Link>
        <Link to="/me" aria-label="My stuff" className="absolute right-4 top-4 grid h-10 w-10 place-items-center rounded-full bg-glass-strong backdrop-blur-xl"><LayoutGrid className="h-5 w-5" /></Link>
        {live && <p className="text-[11px] font-semibold uppercase tracking-[0.28em] text-muted-foreground">On call with</p>}
        <h1 className="mt-1 bg-gradient-to-b from-foreground to-foreground/60 bg-clip-text text-[40px] font-bold leading-tight tracking-tight text-transparent">{persona.name}</h1>
        <p className="mt-0.5 flex items-center justify-center gap-1.5 text-[17px] text-muted-foreground">
          {live && <span className="h-2 w-2 animate-pulse rounded-full bg-live" />}
          {live ? <span className="tabular-nums">{fmtTime(secs)}</span> : status}
        </p>
      </div>

      <div className="relative flex flex-1 flex-col items-center justify-center">
        <div className="absolute aspect-square w-[85%] rounded-full blur-2xl" style={{ background: "var(--orb-glow)" }} />
        {(mood === "speaking" || ringing || working) && (
          <>
            <div className="animate-ripple absolute aspect-square rounded-full border-2 border-ring-soft" style={{ width: "min(60vw, 30dvh)" }} />
            <div className="animate-ripple absolute aspect-square rounded-full border-2 border-ring-soft" style={{ width: "min(60vw, 30dvh)", animationDelay: "1s" }} />
          </>
        )}
        <Orb size="min(54vw, 27dvh)" mood={done ? "happy" : mood} speechLevel={call.speechLevel} className={ended && !inCall ? "opacity-60 grayscale" : "animate-orb"} />
        <div className="absolute bottom-0 min-h-16 w-full px-8 text-center">
          {done && <p className="animate-rise mx-auto mb-2 flex w-fit max-w-xs items-center gap-2 rounded-full border border-live/30 bg-glass-strong py-1.5 pl-1.5 pr-4 text-sm font-medium shadow-lg backdrop-blur-xl"><span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-live text-[12px] text-live-foreground">✓</span><span className="truncate">{done}</span></p>}
          {call.error && <p role="alert" className="mx-auto max-w-xs rounded-2xl bg-destructive/10 px-4 py-2 text-sm text-destructive">{call.error}</p>}
          {call.playbackBlocked && (
            <button onClick={call.resumePlayback} className="mx-auto flex items-center gap-2 rounded-full bg-foreground px-4 py-2 text-sm font-semibold text-background"><Play className="h-4 w-4" />Tap to hear Nirvana</button>
          )}
          {live && captions && caption && <p className="animate-rise mx-auto max-w-xs rounded-2xl bg-glass px-4 py-2 text-sm font-medium backdrop-blur-xl">{caption}</p>}
          {live && !caption && !done && <p className="animate-rise mx-auto mt-3 flex w-fit items-center gap-2 rounded-full bg-glass px-4 py-1.5 text-sm font-medium text-foreground/80 backdrop-blur-xl">{working ? <span className="flex gap-1">{[0,1,2].map(i=><span key={i} className="h-1.5 w-1.5 animate-bounce rounded-full bg-foreground/70" style={{animationDelay:`${i*150}ms`}} />)}</span> : <span className="h-2 w-2 animate-pulse rounded-full bg-live" />}{status}</p>}
        </div>
      </div>

      {!inCall ? (
        <div className="mb-6"><div className="flex justify-center gap-16">
          <IosButton label="Message" asLink><MessageCircle /></IosButton>
          <IosButton label={ended ? "Call again" : "Call"} tone="call" onClick={start}><PhoneIcon className="fill-current" /></IosButton>
        </div>
        </div>
      ) : (
        <div className="mb-8 px-8">
          <div className="grid grid-cols-3 gap-x-6 gap-y-5">
            <IosButton label="mute" on={call.muted} disabled={!live} onClick={() => call.setMuted(!call.muted)}>{call.muted ? <MicOff /> : <Mic />}</IosButton>
            <IosButton label="captions" on={captions} onClick={() => setCaptions(!captions)}><Captions /></IosButton>
            <IosButton label="transcript" onClick={() => setSheet(true)} disabled={!live}><MessageSquareText /></IosButton>
            <span />
            <IosButton label="end" tone="end" onClick={end} disabled={call.status === "stopping"} aria="End call"><PhoneOff /></IosButton>
            <span />
          </div>
        </div>
      )}

      {sheet && (
        <div className="absolute inset-0 z-10 flex flex-col justify-end bg-foreground/30" onClick={() => setSheet(false)}>
          <div className="animate-sheet flex max-h-[75%] flex-col rounded-t-[28px] bg-background p-5" onClick={(e) => e.stopPropagation()}>
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-muted-foreground/40" />
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-lg font-bold">Live transcript</h2>
              <button aria-label="Close" onClick={() => setSheet(false)} className="grid h-8 w-8 place-items-center rounded-full bg-glass-strong"><X className="h-4 w-4" /></button>
            </div>
            <div className="flex flex-col gap-3 overflow-y-auto pb-4">
              {lines.length === 0 && <p className="text-sm text-muted-foreground">Nothing said yet…</p>}
              {lines.map((l, i) => (
                <div key={i} className={`max-w-[85%] ${l.who === "you" ? "self-end text-right" : ""}`}>
                  <p className="mb-1 text-xs font-semibold text-muted-foreground">{l.who === "nirvana" ? persona.name : "You"} · {l.at}</p>
                  <p className={`rounded-2xl px-4 py-2.5 text-left text-sm ${l.who === "you" ? "bg-primary text-primary-foreground" : "bg-card"}`}>{l.text}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </Phone>
  );
}

function IosButton({ children, label, on, onClick, tone, asLink, disabled, aria }: {
  children: ReactNode; label: string; on?: boolean; onClick?: () => void; tone?: "call" | "end"; asLink?: boolean; disabled?: boolean; aria?: string;
}) {
  const circle =
    tone === "call" ? "bg-live text-live-foreground" :
    tone === "end" ? "bg-destructive text-destructive-foreground" :
    on ? "bg-foreground text-background" : "bg-glass-strong text-foreground backdrop-blur-xl";
  const inner = (
    <>
      <span className={`grid h-[68px] w-[68px] place-items-center rounded-full transition duration-150 group-active:scale-90 group-active:brightness-90 [&_svg]:h-7 [&_svg]:w-7 [&_svg]:stroke-[1.75] ${circle}`}>{children}</span>
      {label && <span className="text-[13px] font-medium capitalize text-foreground/80">{label}</span>}
    </>
  );
  const cls = `group flex flex-col items-center gap-1.5 select-none disabled:opacity-40`;
  if (asLink) return <Link to="/chat" aria-label={label} className={cls}>{inner}</Link>;
  return <button type="button" onClick={onClick} aria-label={aria ?? label} aria-pressed={on} disabled={disabled} className={cls}>{inner}</button>;
}
