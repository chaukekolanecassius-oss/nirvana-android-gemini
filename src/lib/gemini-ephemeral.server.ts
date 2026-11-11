import { z } from "zod";
import type { Tool } from "ai";
import { geminiConfig } from "./ai.server";
import { verifyAccountToken } from "./account.server";
import { buildEmailTools } from "./email-tools.server";
import { buildLocalLiveTools } from "./live-session";
import { liveSetup } from "./gemini-live.server";

const input = z
  .object({
    context: z.string().max(16000).default(""),
    persona: z.string().max(1200).default(""),
  })
  .strict();
const toolInput = z
  .object({
    name: z.string().max(60),
    id: z.string().min(1).max(200),
    args: z.unknown(),
    conversation: z
      .array(
        z
          .object({
            role: z.enum(["user", "assistant"]),
            content: z.string().max(16000),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

function rejectRequest(request: Request) {
  if (request.method !== "POST") return new Response("POST required", { status: 405 });
  const expected = process.env["APP_ORIGIN"] || new URL(request.url).origin;
  if (request.headers.get("origin") !== expected)
    return new Response("Voice origin rejected", { status: 403 });
  return null;
}
async function identity(request: Request, required: boolean) {
  const auth = request.headers.get("authorization");
  if (!auth && !required) return null;
  if (!auth?.startsWith("Bearer ")) throw new Error("Sign-in required");
  return verifyAccountToken(auth.slice(7));
}
const response = (body: unknown, status = 200) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" },
  });

/** Issue one short-lived, fully constrained Live token; never return the API key. */
export async function createEphemeralSession(request: Request) {
  const rejected = rejectRequest(request);
  if (rejected) return rejected;
  let userId: string | null;
  try {
    userId = await identity(request, false);
  } catch {
    return response({ message: "Please sign in again to use your connections." }, 401);
  }
  const parsed = input.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return response({ message: "Invalid voice setup" }, 400);
  try {
    const config = geminiConfig();
    const tools = {
      ...buildLocalLiveTools({ emit() {}, conversation: () => [], requestHangup() {} }),
      ...buildEmailTools(userId, () => []),
    };
    const setup = await liveSetup(config, tools, parsed.data.context, parsed.data.persona, userId);
    const expireTime = new Date(Date.now() + 10 * 60_000).toISOString();
    const result = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": config.key, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime,
        newSessionExpireTime: new Date(Date.now() + 60_000).toISOString(),
        bidiGenerateContentSetup: setup,
      }),
      signal: AbortSignal.any([request.signal, AbortSignal.timeout(20_000)]),
    });
    const token = (await result.json()) as { name?: unknown };
    if (!result.ok || typeof token.name !== "string" || !/^\S{16,32768}$/.test(token.name))
      throw new Error("Temporary token unavailable");
    return response({ token: token.name, model: setup["model"], setup, expireTime });
  } catch {
    return response(
      { message: "Gemini voice couldn't start. Check model access and API quota." },
      503,
    );
  }
}

/** Private voice tools use the same server-side account isolation and confirmation checks as chat. */
export async function executeEphemeralTool(request: Request) {
  const rejected = rejectRequest(request);
  if (rejected) return rejected;
  let userId: string | null;
  try {
    userId = await identity(request, true);
  } catch {
    return response({ message: "Please sign in again to use your connections." }, 401);
  }
  const parsed = toolInput.safeParse(await request.json().catch(() => null));
  if (!parsed.success || JSON.stringify(parsed.data.args)?.length > 16000)
    return response({ message: "Invalid voice action" }, 400);
  const { name, id, args, conversation } = parsed.data;
  const tools: Record<string, Tool> = buildEmailTools(userId, () => conversation);
  if (!Object.hasOwn(tools, name)) return response({ message: "Unavailable voice action" }, 400);
  try {
    const entry = tools[name];
    if (!entry?.execute) throw new Error("Unavailable action");
    const validated = (entry.inputSchema as z.ZodType).parse(args);
    const result = await entry.execute(validated, {
      toolCallId: id,
      messages: [],
      abortSignal: request.signal,
      context: undefined,
    });
    return response(result);
  } catch {
    return response(
      {
        ok: false,
        summary: "The action could not complete. Do not automatically retry external actions.",
      },
      400,
    );
  }
}
