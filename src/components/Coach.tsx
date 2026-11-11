import { type ReactNode } from "react";

export type Mood = "idle" | "listening" | "speaking" | "happy";

export function Orb({ size, className = "", mood = "idle", speechLevel = 0 }: { size: number | string; className?: string; mood?: Mood; speechLevel?: number }) {
  const eye = { width: "6.5cqw", height: mood === "happy" ? "3.5cqw" : "6.5cqw", background: "var(--eye)" };
  const opening = Number.isFinite(speechLevel) ? Math.max(0, Math.min(1, speechLevel)) : 0;
  return (
    <div
      className={`relative aspect-square rounded-full ${className}`}
      data-speech-level={opening}
      style={{ width: size, background: "var(--orb-gradient)", boxShadow: "inset -12px -18px 40px oklch(0.6 0.03 220 / 0.35)", containerType: "inline-size" }}
    >
      {/* specular highlight */}
      <div className="absolute rounded-full blur-md" style={{ top: "10%", left: "18%", width: "30%", height: "18%", background: "oklch(1 0 0 / 0.5)" }} />
      <div className="animate-gaze absolute flex items-center" style={{ top: "36%", left: "32%", gap: "10cqw" }}>
        <span className={`animate-blink ${mood === "happy" ? "rounded-t-full" : "rounded-full"}`} style={eye}>
          <span className="block rounded-full" style={{ width: "35%", height: "35%", margin: "15% 0 0 55%", background: "oklch(1 0 0 / .8)" }} />
        </span>
        <span className="relative grid place-items-center" style={{ width: "9cqw", height: "9cqw", marginTop: "5cqw" }}>
          {opening > 0 ? (
            <span data-mouth="open" className="rounded-full" style={{ width: "7cqw", height: "8cqw", transform: `scale(${(5 + opening * 2) / 7}, ${(1 + opening * 7) / 8})`, background: "var(--eye)" }} />
          ) : (
            <span data-mouth="closed" className="rounded-b-full" style={{ width: mood === "happy" ? "9cqw" : "6cqw", height: mood === "happy" ? "5cqw" : "3.5cqw", borderBottom: "max(1.5px, 1cqw) solid var(--eye)" }} />
          )}
        </span>
        <span className={`animate-blink ${mood === "happy" ? "rounded-t-full" : "rounded-full"}`} style={eye}>
          <span className="block rounded-full" style={{ width: "35%", height: "35%", margin: "15% 0 0 55%", background: "oklch(1 0 0 / .8)" }} />
        </span>
      </div>
      {mood === "happy" && (
        <>
          <span className="absolute rounded-full blur-sm" style={{ top: "50%", left: "24%", width: "10%", height: "6%", background: "oklch(0.8 0.1 10 / .5)" }} />
          <span className="absolute rounded-full blur-sm" style={{ top: "50%", left: "62%", width: "10%", height: "6%", background: "oklch(0.8 0.1 10 / .5)" }} />
        </>
      )}
    </div>
  );
}


export function Phone({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh sm:py-8" style={{ background: "var(--stage-gradient)" }}>
      <div
        className="relative mx-auto flex h-dvh w-full max-w-[440px] flex-col overflow-hidden bg-background sm:h-[calc(100dvh-4rem)] sm:rounded-[40px] sm:shadow-2xl"
        style={{ paddingTop: "env(safe-area-inset-top)", paddingBottom: "env(safe-area-inset-bottom)" }}
      >
        {children}
      </div>
    </div>
  );
}

export const coachScript = [
  "Hey, it's Nirvana! Great to hear your voice. How are you feeling today?",
  "That makes sense. Small wins build big confidence.",
  "Try this: give one genuine compliment to someone today.",
  "Notice something specific — their energy, their style, their kindness.",
  "You've got this. I'm proud of you for practicing!",
];
