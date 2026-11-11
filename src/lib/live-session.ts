import { tool, type Tool } from "ai";
import { z } from "zod";
import { buildNirvanaTools } from "./nirvana-tools";

export type LiveSocket = {
  readonly readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onMessage(handler: (data: unknown) => void): void;
  onClose(handler: () => void): void;
  onError(handler: () => void): void;
};
export type LiveConnector = (
  url: string,
  headers: Record<string, string>,
  signal: AbortSignal,
) => Promise<LiveSocket>;
export type LiveExecutionContext = { waitUntil(task: Promise<unknown>): void };

export type LiveControls = {
  emit(event: object): void;
  conversation(): Array<{ role: string; content: string }>;
  requestHangup(): void;
};
export type LivePreparation = (
  event: Record<string, unknown>,
  controls: LiveControls,
  signal: AbortSignal,
) => Promise<{
  address: string;
  setup: Record<string, unknown>;
  tools: Record<string, Tool>;
}>;
type FunctionCall = { id: string; name: string; args?: unknown };
type ServerEvent = {
  setupComplete?: object;
  error?: { message?: string };
  goAway?: object;
  serverContent?: {
    interrupted?: boolean;
    turnComplete?: boolean;
    inputTranscription?: { text?: string };
    outputTranscription?: { text?: string };
    modelTurn?: {
      parts?: Array<{ inlineData?: { data: string; mimeType?: string }; text?: string }>;
    };
  };
  toolCall?: { functionCalls?: FunctionCall[] };
  toolCallCancellation?: { ids?: string[] };
};

export function buildLocalLiveTools(controls: LiveControls) {
  const conversation = controls.conversation;
  return {
    ...buildNirvanaTools((action) =>
      controls.emit({ type: "app.nirvana.action", key: crypto.randomUUID(), action }),
    ),
    end_call: tool({
      description:
        "End the call ONLY after asking whether to hang up and receiving explicit confirmation in the latest user utterance.",
      inputSchema: z.object({ user_confirmed: z.literal(true) }).strict(),
      execute: async () => {
        const last = conversation().at(-1),
          previous = conversation().at(-2);
        if (
          last?.role !== "user" ||
          !/^(yes|yep|yeah|sure|ok|okay|go ahead|confirm)\b/i.test(last.content.trim()) ||
          /\b(no|not|don't|wait|stop)\b/i.test(last.content) ||
          previous?.role !== "assistant" ||
          !/hang up|end (the|this|our) call|confirm.*(end|stop)/i.test(previous.content)
        ) {
          return {
            ok: false,
            summary: "Ask whether the user wants to hang up, then wait for explicit confirmation.",
          };
        }
        controls.requestHangup();
        return { ok: true, summary: "Say a brief goodbye, then the call will end." };
      },
    }),
  };
}
export function bindLiveSession(
  browser: LiveSocket,
  prepare: LivePreparation,
  execution: LiveExecutionContext,
  connect: LiveConnector,
) {
  let provider: LiveSocket | undefined;
  let starting = false,
    ready = false,
    closed = false,
    requestedHangup = false;
  const abort = new AbortController();
  const startedAt = Date.now();
  let lastPulse = Date.now();
  const conversation: Array<{ role: string; content: string }> = [];
  const calls = new Map<
    string,
    { cancelled: boolean; controller: AbortController; response?: unknown }
  >();
  let tools: Record<string, Tool> = {};
  const deadline = setTimeout(
    () => fail("Gemini voice startup timed out. Try a new call."),
    30_000,
  );
  const heartbeat = setInterval(() => {
    if (Date.now() - lastPulse > 15_000) finish();
  }, 5000);
  const limit = setTimeout(
    () => fail("This call reached its 10-minute limit. Start another call to continue."),
    10 * 60_000,
  );

  function emit(event: object) {
    if (!closed && browser.readyState === 1) {
      try {
        browser.send(JSON.stringify(event));
      } catch {
        finish();
      }
    }
  }
  function send(event: object) {
    if (!closed && provider?.readyState === 1) provider.send(JSON.stringify(event));
  }
  function finish() {
    if (closed) return;
    emit({
      type: "session.closed",
      usage: { seconds: Math.max(0, (Date.now() - startedAt) / 1000) },
    });
    closed = true;
    ready = false;
    clearTimeout(deadline);
    clearInterval(heartbeat);
    clearTimeout(limit);
    abort.abort();
    for (const call of calls.values()) call.controller.abort();
    provider?.close(1000, "Call ended");
    browser.close(1000, "Call ended");
  }
  function fail(message: string) {
    emit({ type: "app.error", error: { message } });
    finish();
  }
  function transcript(role: string, text: string) {
    const last = conversation.at(-1);
    if (last?.role === role) last.content += text;
    else conversation.push({ role, content: text });
    if (conversation.length > 100) conversation.splice(0, conversation.length - 100);
    emit({
      type: role === "user" ? "session.input_transcript.delta" : "session.output_transcript.delta",
      delta: text,
    });
  }

  async function execute(call: FunctionCall) {
    if (!call.id || !call.name || closed) return;
    const previous = calls.get(call.id);
    if (previous) {
      if (previous.response && !previous.cancelled)
        send({ toolResponse: { functionResponses: [previous.response] } });
      return;
    }
    const state: { cancelled: boolean; controller: AbortController; response?: unknown } = {
      cancelled: false,
      controller: new AbortController(),
    };
    calls.set(call.id, state);
    if (calls.size > 500)
      return fail("This call reached its action limit. Start another call to continue.");
    emit({ type: "app.delegation.pending", delegation_id: call.id });
    let result: unknown;
    try {
      const entry = tools[call.name];
      if (!entry?.execute) throw new Error("Unavailable tool");
      const input = (entry.inputSchema as z.ZodType).parse(call.args || {});
      if (state.cancelled || closed) return;
      result = await entry.execute(input, {
        toolCallId: call.id,
        messages: [],
        abortSignal: state.controller.signal,
        context: undefined,
      });
    } catch {
      result = {
        ok: false,
        summary:
          "The action could not complete. Do not claim success or automatically repeat external actions.",
      };
    }
    const response = { id: call.id, name: call.name, response: result };
    state.response = response;
    if (!closed && !state.cancelled) {
      send({ toolResponse: { functionResponses: [response] } });
      emit({ type: "session.commentary.appended" });
    }
  }

  function receiveProvider(data: unknown) {
    if (closed) return;
    try {
      if (typeof data !== "string" || data.length > 2 * 1024 * 1024)
        throw new Error("Invalid voice response");
      const event = JSON.parse(data) as ServerEvent;
      if (event.error)
        return fail("Gemini rejected the voice request. Check model access and API quota.");
      if (event.goAway) return fail("Gemini is ending this session. Start a new call to continue.");
      if (event.setupComplete) {
        ready = true;
        clearTimeout(deadline);
        emit({
          type: "gateway.session.created",
          transport: { type: "pcm", inputSampleRate: 16000, outputSampleRate: 24000 },
        });
      }
      const content = event.serverContent;
      if (content?.interrupted) emit({ type: "session.output_audio.clear" });
      if (content?.inputTranscription?.text) transcript("user", content.inputTranscription.text);
      if (content?.outputTranscription?.text)
        transcript("assistant", content.outputTranscription.text);
      for (const part of content?.modelTurn?.parts || []) {
        if (part.inlineData?.mimeType?.startsWith("audio/pcm"))
          emit({
            type: "session.output_audio.delta",
            delta: part.inlineData.data,
            sampleRate: Number(part.inlineData.mimeType.match(/rate=(\d+)/)?.[1]) || 24000,
          });
      }
      for (const id of event.toolCallCancellation?.ids || []) {
        const call = calls.get(id);
        if (call) {
          call.cancelled = true;
          call.controller.abort();
        }
      }
      for (const call of event.toolCall?.functionCalls || []) execution.waitUntil(execute(call));
      if (content?.turnComplete) {
        emit({ type: "session.turn.complete" });
        if (requestedHangup) {
          requestedHangup = false;
          emit({ type: "app.nirvana.hangup" });
        }
      }
    } catch {
      fail("Gemini sent an invalid voice response.");
    }
  }

  async function start(event: Record<string, unknown>) {
    if (starting || closed) return;
    starting = true;
    const session = await prepare(
      event,
      {
        emit,
        conversation: () => conversation,
        requestHangup: () => {
          requestedHangup = true;
        },
      },
      abort.signal,
    );
    if (closed) return;
    tools = session.tools;
    provider = await connect(session.address, {}, abort.signal);
    if (closed) return provider.close();
    provider.onMessage(receiveProvider);
    provider.onClose(() => {
      if (!closed) fail("Gemini voice disconnected. Start a new call to retry.");
    });
    provider.onError(() => fail("Gemini voice connection failed."));
    send({ setup: session.setup });
  }

  browser.onMessage((data) => {
    if (closed) return;
    try {
      if (typeof data !== "string" || data.length > 256 * 1024) throw new Error("Invalid input");
      const event = JSON.parse(data) as Record<string, unknown>;
      if (event["type"] === "app.start")
        execution.waitUntil(
          start(event).catch(() =>
            fail("Gemini voice couldn't start. Check your server configuration and sign-in."),
          ),
        );
      else if (event["type"] === "session.close") finish();
      else if (event["type"] === "gateway.heartbeat") {
        lastPulse = Date.now();
        emit({ type: "gateway.heartbeat.ack" });
      } else if (ready && event["type"] === "app.ready") {
        send({
          clientContent: {
            turns: [
              {
                role: "user",
                parts: [
                  {
                    text: "Begin the call with a brief greeting. If the context says Incoming Nirvana call, briefly explain the reason you called, then listen.",
                  },
                ],
              },
            ],
            turnComplete: true,
          },
        });
      } else if (ready && event["type"] === "session.input_audio.append") {
        const audio = event["audio"];
        if (
          typeof audio !== "string" ||
          audio.length > 64 * 1024 ||
          !/^[A-Za-z0-9+/]*={0,2}$/.test(audio)
        )
          throw new Error("Invalid audio");
        send({ realtimeInput: { audio: { data: audio, mimeType: "audio/pcm;rate=16000" } } });
      } else if (ready && event["type"] === "session.input_audio.end")
        send({ realtimeInput: { audioStreamEnd: true } });
    } catch {
      fail("Invalid voice input.");
    }
  });
  browser.onClose(finish);
  browser.onError(finish);
}
