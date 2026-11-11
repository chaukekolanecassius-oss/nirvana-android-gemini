// Server-only Gmail helpers acting as one signed-in Nirvana user.
import { gmailAccessToken, gmailConfigured } from "./gmail-direct.server";

export { GMAIL_SCOPES } from "./gmail-direct.server";

export type EmailSummary = {
  id: string;
  threadId: string;
  from: string;
  subject: string;
  date: string;
  snippet: string;
  unread: boolean;
  important: boolean;
};
export type GmailResult<T> =
  | { connected: false; reconnectRequired?: boolean; setupNeeded?: boolean }
  | ({ connected: true } & T);

async function gmail(userId: string, path: string, init?: RequestInit) {
  const key = await gmailAccessToken(userId);
  if (!key) return { status: "disconnected" as const };
  const headers = new Headers(init?.headers);
  headers.set("Authorization", `Bearer ${key}`);
  const res = await fetch(`https://gmail.googleapis.com${path}`, {
    ...init,
    headers,
    signal: init?.signal || AbortSignal.timeout(15000),
  });
  if (res.status === 401 || res.status === 403) return { status: "reconnect" as const };
  if (!res.ok) {
    throw new Error(`Gmail request failed (${res.status}). Please try again.`);
  }
  return { status: "ok" as const, json: await res.json() };
}

export async function gmailProfile(userId: string): Promise<GmailResult<{ email: string }>> {
  if (!gmailConfigured()) return { connected: false, setupNeeded: true };
  const r = await gmail(userId, "/gmail/v1/users/me/profile");
  if (r.status !== "ok") return { connected: false, reconnectRequired: r.status === "reconnect" };
  return { connected: true, email: String(r.json.emailAddress ?? "") };
}

export async function gmailRecent(
  userId: string,
  query = "in:inbox",
  max = 8,
): Promise<GmailResult<{ emails: EmailSummary[] }>> {
  const list = await gmail(
    userId,
    `/gmail/v1/users/me/messages?maxResults=${Math.min(Math.max(max, 1), 15)}&q=${encodeURIComponent(query)}`,
  );
  if (list.status !== "ok")
    return { connected: false, reconnectRequired: list.status === "reconnect" };
  const ids: string[] = (list.json.messages ?? []).map((m: { id: string }) => m.id);
  const emails: EmailSummary[] = [];
  for (const id of ids) {
    const m = await gmail(
      userId,
      `/gmail/v1/users/me/messages/${id}?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date`,
    );
    if (m.status !== "ok") continue;
    const h = (name: string) =>
      (m.json.payload?.headers ?? []).find(
        (x: { name: string }) => x.name.toLowerCase() === name.toLowerCase(),
      )?.value ?? "";
    emails.push({
      id,
      threadId: String(m.json.threadId ?? ""),
      important: (m.json.labelIds ?? []).includes("IMPORTANT"),
      from: h("From"),
      subject: h("Subject") || "(no subject)",
      date: h("Date"),
      snippet: String(m.json.snippet ?? ""),
      unread: (m.json.labelIds ?? []).includes("UNREAD"),
    });
  }
  return { connected: true, emails };
}

const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
const header = (v: string) => (/^[\x00-\x7F]*$/.test(v) ? v : `=?UTF-8?B?${b64(v)}?=`);

export async function gmailDraft(
  userId: string,
  to: string,
  subject: string,
  body: string,
): Promise<GmailResult<{ draftId: string }>> {
  const raw = rawMessage(to, subject, body);
  const r = await gmail(userId, "/gmail/v1/users/me/drafts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: { raw } }),
  });
  if (r.status !== "ok") return { connected: false, reconnectRequired: r.status === "reconnect" };
  return { connected: true, draftId: String(r.json.id ?? "") };
}

function rawMessage(to: string, subject: string, body: string, extra: string[] = []) {
  const clean = (v: string) => v.replace(/[\r\n]+/g, " ").trim();
  return b64(
    [
      `To: ${clean(to)}`,
      `Subject: ${header(clean(subject))}`,
      ...extra,
      "MIME-Version: 1.0",
      'Content-Type: text/plain; charset="UTF-8"',
      "",
      body,
    ].join("\r\n"),
  )
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function decodePart(data?: string) {
  return data
    ? Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8")
    : "";
}
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
function findText(part: Part | undefined, type: string): string {
  if (!part) return "";
  if (part.mimeType === type && part.body?.data) return decodePart(part.body.data);
  for (const p of part.parts ?? []) {
    const t = findText(p, type);
    if (t) return t;
  }
  return "";
}

export async function gmailReadMessage(
  userId: string,
  id: string,
): Promise<GmailResult<{ email: EmailSummary & { to: string; body: string; messageId: string } }>> {
  const m = await gmail(
    userId,
    `/gmail/v1/users/me/messages/${encodeURIComponent(id)}?format=full`,
  );
  if (m.status !== "ok") return { connected: false, reconnectRequired: m.status === "reconnect" };
  const h = (name: string) =>
    (m.json.payload?.headers ?? []).find(
      (x: { name: string }) => x.name.toLowerCase() === name.toLowerCase(),
    )?.value ?? "";
  let body = findText(m.json.payload, "text/plain");
  if (!body)
    body = findText(m.json.payload, "text/html")
      .replace(/<style[\s\S]*?<\/style>/gi, "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ")
      .replace(/\s+/g, " ");
  const labels: string[] = m.json.labelIds ?? [];
  return {
    connected: true,
    email: {
      id,
      threadId: String(m.json.threadId ?? ""),
      from: h("From"),
      to: h("To"),
      subject: h("Subject") || "(no subject)",
      date: h("Date"),
      snippet: String(m.json.snippet ?? ""),
      unread: labels.includes("UNREAD"),
      important: labels.includes("IMPORTANT"),
      messageId: h("Message-ID"),
      body: body.trim().slice(0, 8000),
    },
  };
}

export async function gmailSend(
  userId: string,
  to: string,
  subject: string,
  body: string,
  replyToId?: string,
): Promise<GmailResult<{ id: string }>> {
  let extra: string[] = [];
  let threadId: string | undefined;
  if (replyToId) {
    const orig = await gmailReadMessage(userId, replyToId);
    if (!orig.connected) return orig;
    threadId = orig.email.threadId;
    if (orig.email.messageId)
      extra = [`In-Reply-To: ${orig.email.messageId}`, `References: ${orig.email.messageId}`];
  }
  const r = await gmail(userId, "/gmail/v1/users/me/messages/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      raw: rawMessage(to, subject, body, extra),
      ...(threadId ? { threadId } : {}),
    }),
  });
  if (r.status !== "ok") return { connected: false, reconnectRequired: r.status === "reconnect" };
  return { connected: true, id: String(r.json.id ?? "") };
}

export async function gmailModify(
  userId: string,
  id: string,
  action: "mark_read" | "mark_unread" | "archive" | "star" | "trash",
): Promise<GmailResult<{ done: true }>> {
  const path =
    action === "trash"
      ? `/gmail/v1/users/me/messages/${encodeURIComponent(id)}/trash`
      : `/gmail/v1/users/me/messages/${encodeURIComponent(id)}/modify`;
  const labels = {
    mark_read: { removeLabelIds: ["UNREAD"] },
    mark_unread: { addLabelIds: ["UNREAD"] },
    archive: { removeLabelIds: ["INBOX"] },
    star: { addLabelIds: ["STARRED"] },
  } as const;
  const r = await gmail(userId, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: action === "trash" ? null : JSON.stringify(labels[action]),
  });
  if (r.status !== "ok") return { connected: false, reconnectRequired: r.status === "reconnect" };
  return { connected: true, done: true };
}
