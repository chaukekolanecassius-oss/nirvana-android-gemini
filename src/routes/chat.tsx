import { createFileRoute, Link } from "@tanstack/react-router";
import { useChat } from "@ai-sdk/react";
import { accountHeaders } from "@/lib/account";
import { DefaultChatTransport, type UIMessage } from "ai";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowUp,
  CheckCircle2,
  LayoutGrid,
  Phone as PhoneIcon,
  Square,
  Unplug,
} from "lucide-react";
import { Orb, Phone, type Mood } from "@/components/Coach";
import { contextSnapshot, dispatch } from "@/lib/nirvana-store";
import type { NirvanaAction } from "@/lib/nirvana-tools";
import { personaPrompt, usePersona } from "@/lib/nirvana-persona";

export const Route = createFileRoute("/chat")({
  head: () => ({
    meta: [
      { title: "Chat with Nirvana" },
      {
        name: "description",
        content: "Text Nirvana to add reminders, take notes and plan your day.",
      },
      { property: "og:title", content: "Chat with Nirvana" },
      {
        property: "og:description",
        content: "Text Nirvana to add reminders, take notes and plan your day.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Chat,
});

const chips = [
  "Remind me to drink water at 3pm",
  "Plan my day tomorrow",
  "Remember I love hiking",
  "What's on my list?",
];
const greetingFor = (name: string, user: string): UIMessage => ({
  id: "hello",
  role: "assistant",
  parts: [
    {
      type: "text",
      text: `Hey${user ? ` ${user}` : ""}, it's ${name}! So good to see you 😊 I can keep your to-dos and reminders, take notes, remember things about you, and plan your day. What can I do for you?`,
    },
  ],
});

type ToolPart = {
  type: string;
  toolCallId: string;
  state: string;
  output?: { summary?: string; action?: NirvanaAction };
};

function Chat() {
  const transport = useMemo(
    () =>
      new DefaultChatTransport({
        api: "/api/chat",
        body: () => ({ context: contextSnapshot(), persona: personaPrompt() }),
        headers: accountHeaders,
      }),
    [],
  );
  const persona = usePersona();
  const { messages, sendMessage, status, error, stop } = useChat({
    transport,
    messages: [greetingFor(persona.name, persona.userName)],
  });
  const [text, setText] = useState("");
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";
  const mood: Mood = busy ? "speaking" : "idle";

  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, status]);

  // Carry out the actions Nirvana's tools decided on
  useEffect(() => {
    for (const m of messages)
      for (const p of m.parts as ToolPart[]) {
        if (p.type.startsWith("tool-") && p.state === "output-available" && p.output?.action)
          dispatch(p.toolCallId, p.output.action);
      }
  }, [messages]);

  const send = (t: string) => {
    if (!t.trim() || busy) return;
    void sendMessage({ text: t.trim() });
    setText("");
  };

  return (
    <Phone>
      <header className="flex items-center gap-3 border-b border-border/60 px-4 py-3">
        <Orb size={44} mood={mood} />
        <div className="flex-1">
          <p className="font-extrabold leading-tight">{persona.name}</p>
          <p className="text-xs font-medium text-muted-foreground">
            {busy ? "working on it…" : "Your personal agent"}
          </p>
        </div>
        <Link
          to="/me"
          aria-label="My stuff"
          className="grid h-10 w-10 place-items-center rounded-full bg-card shadow-[var(--shadow-soft)]"
        >
          <LayoutGrid className="h-5 w-5" />
        </Link>
        <Link
          to="/"
          aria-label="Voice call"
          className="grid h-10 w-10 place-items-center rounded-full bg-card shadow-[var(--shadow-soft)]"
        >
          <PhoneIcon className="h-5 w-5" />
        </Link>
        <Link
          to="/connections"
          aria-label="Connections"
          title="Connections"
          className="grid h-10 w-10 place-items-center"
        >
          <Unplug className="h-5 w-5" />
        </Link>
      </header>

      <div className="flex flex-1 flex-col gap-2 overflow-y-auto px-4 py-4">
        {messages.map((m) => (
          <div
            key={m.id}
            className={`animate-rise flex flex-col gap-1.5 ${m.role === "user" ? "max-w-[80%] self-end" : "max-w-[85%]"}`}
          >
            {(m.parts as (ToolPart & { text?: string })[]).map((p, i) => {
              if (p.type === "text" && p.text?.trim())
                return m.role === "user" ? (
                  <p
                    key={i}
                    className="whitespace-pre-wrap rounded-[24px] rounded-br-md bg-primary px-5 py-3 text-[15px] text-primary-foreground"
                  >
                    {p.text}
                  </p>
                ) : (
                  <p
                    key={i}
                    className="whitespace-pre-wrap rounded-[24px] rounded-bl-md bg-card px-5 py-3.5 text-[15px] leading-relaxed"
                  >
                    {p.text}
                  </p>
                );
              if (p.type.startsWith("tool-") && p.state === "output-available" && p.output?.summary)
                return (
                  <Link
                    key={i}
                    to="/me"
                    className="flex items-center gap-2 self-start rounded-full bg-live/15 px-3 py-1.5 text-xs font-semibold text-foreground"
                  >
                    <CheckCircle2 className="h-4 w-4 text-live" />
                    {p.output.summary}
                  </Link>
                );
              return null;
            })}
          </div>
        ))}
        {status === "submitted" && (
          <div className="animate-rise flex w-16 justify-center gap-1 rounded-full bg-card py-4">
            {[0, 1, 2].map((d) => (
              <span
                key={d}
                className="h-2 w-2 animate-bounce rounded-full bg-foreground/70"
                style={{ animationDelay: `${d * 0.15}s` }}
              />
            ))}
          </div>
        )}
        {error && (
          <p
            role="alert"
            className="rounded-2xl bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            Nirvana couldn't reply: {error.message || "please try again."}
          </p>
        )}
        <div ref={end} />
      </div>

      {messages.length === 1 && !busy && (
        <div className="flex gap-2 overflow-x-auto px-4 pb-2">
          {chips.map((c) => (
            <button
              key={c}
              onClick={() => send(c)}
              className="shrink-0 rounded-full border border-border bg-card px-4 py-2 text-sm font-semibold transition active:scale-95"
            >
              {c}
            </button>
          ))}
        </div>
      )}

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(text);
        }}
        className="mx-4 mb-4 flex items-center gap-2 rounded-full bg-card py-2 pl-5 pr-2 shadow-[var(--shadow-soft)]"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={`Ask ${persona.name} to do anything`}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-base outline-none placeholder:text-muted-foreground"
        />
        {busy ? (
          <button
            type="button"
            aria-label="Stop"
            onClick={() => void stop()}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-foreground text-background"
          >
            <Square className="h-4 w-4 fill-current" />
          </button>
        ) : (
          <button
            aria-label="Send"
            disabled={!text.trim()}
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground transition disabled:opacity-30"
          >
            <ArrowUp className="h-5 w-5" />
          </button>
        )}
      </form>
    </Phone>
  );
}
