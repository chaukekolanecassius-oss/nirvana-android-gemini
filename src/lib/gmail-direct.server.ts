import { createHash, randomBytes } from "node:crypto";
import { encryptConnectionKey, decryptConnectionKey } from "./connectionKeyCrypto.server";
import {
  saveConnectionKeyForUser,
  getConnectionKeyForUser,
  deleteConnectionForUser,
  consumeConnectionKeyForUser,
  replaceConnectionKeyForUser,
} from "./appUserConnections.server";
import { gmailReturnUrl } from "./gmail-oauth";

export const GMAIL_SCOPES = [
  "https://www.googleapis.com/auth/gmail.modify",
  "https://www.googleapis.com/auth/gmail.compose",
  "https://www.googleapis.com/auth/gmail.send",
];
type Tokens = { provider: "google"; refreshToken: string; accessToken: string; expiresAt: number };
type Pending = {
  userId: string;
  verifier: string;
  expiresAt: number;
  returnUrl: string;
  redirectUri: string;
};
const nonce = () => randomBytes(32).toString("base64url");

export function gmailConfigured() {
  return Boolean(
    process.env["GOOGLE_CLIENT_ID"] &&
    process.env["GOOGLE_CLIENT_SECRET"] &&
    process.env["APP_USER_CONNECTION_KEY_SECRET"] &&
    process.env["SUPABASE_SERVICE_ROLE_KEY"] &&
    (process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"]) &&
    (process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"]),
  );
}

function googleConfig() {
  if (!gmailConfigured()) throw new Error("Gmail setup isn't complete yet.");
  return { id: process.env["GOOGLE_CLIENT_ID"]!, secret: process.env["GOOGLE_CLIENT_SECRET"]! };
}

async function tokenRequest(fields: Record<string, string>) {
  const config = googleConfig();
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    signal: AbortSignal.timeout(15000),
    body: new URLSearchParams({ client_id: config.id, client_secret: config.secret, ...fields }),
  });
  const body = (await response.json()) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!response.ok) {
    if (body.error === "invalid_grant") return null;
    throw new Error(
      `Google authorization failed (${response.status}). Please try connecting again.`,
    );
  }
  if (!body.access_token) throw new Error("Google didn't return access to Gmail.");
  return body;
}

export async function startGmailAuthorization(
  userId: string,
  origin: string,
  nativeNonce?: string,
) {
  const config = googleConfig();
  const pending: Pending = {
    userId,
    verifier: nonce(),
    expiresAt: Date.now() + 10 * 60_000,
    returnUrl: gmailReturnUrl(origin, nativeNonce),
    redirectUri: `${origin}/api/oauth/google/callback`,
  };
  const state = encryptConnectionKey(JSON.stringify(pending));
  await saveConnectionKeyForUser(userId, "google_mail_oauth", state);
  const authorization = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  authorization.search = new URLSearchParams({
    client_id: config.id,
    redirect_uri: pending.redirectUri,
    response_type: "code",
    scope: GMAIL_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state,
    code_challenge: createHash("sha256").update(pending.verifier).digest("base64url"),
    code_challenge_method: "S256",
  }).toString();
  return { authorizationUrl: authorization.href };
}

export async function finishGmailAuthorization(request: Request) {
  const url = new URL(request.url);
  const state = url.searchParams.get("state") || "";
  if (!state || state.length > 8000) throw new Error("Missing Gmail authorization state.");
  const pending = JSON.parse(decryptConnectionKey(state)) as Pending;
  const origin = process.env["APP_ORIGIN"] || url.origin;
  if (
    pending.expiresAt < Date.now() ||
    pending.redirectUri !== `${origin}/api/oauth/google/callback` ||
    new URL(pending.returnUrl).origin !== origin
  )
    throw new Error("Gmail authorization expired or didn't match.");
  await consumeConnectionKeyForUser(pending.userId, "google_mail_oauth", state);
  const target = new URL(pending.returnUrl);
  target.searchParams.set("connector_id", "google_mail");
  target.searchParams.set("success", "false");
  const code = url.searchParams.get("code");
  if (url.searchParams.has("error") || !code) {
    target.searchParams.set("error", "Google didn't finish connecting. You can try again.");
    return target.href;
  }
  const token = await tokenRequest({
    code,
    code_verifier: pending.verifier,
    redirect_uri: pending.redirectUri,
    grant_type: "authorization_code",
  });
  if (!token?.refresh_token)
    throw new Error("Google didn't grant offline access. Connect again and allow Gmail access.");
  const credentials: Tokens = {
    provider: "google",
    refreshToken: token.refresh_token,
    accessToken: token.access_token!,
    expiresAt: Date.now() + (token.expires_in || 3600) * 1000,
  };
  await saveConnectionKeyForUser(pending.userId, "google_mail", JSON.stringify(credentials));
  const receipt = nonce();
  await saveConnectionKeyForUser(
    pending.userId,
    "google_mail_receipt",
    JSON.stringify({ receipt, expiresAt: Date.now() + 5 * 60_000 }),
  );
  target.searchParams.set("success", "true");
  target.searchParams.set("code", receipt);
  return target.href;
}

export async function completeGmailReceipt(userId: string, receipt: string) {
  const pending = await getConnectionKeyForUser(userId, "google_mail_receipt");
  if (!pending) throw new Error("Gmail connection confirmation expired. Try connecting again.");
  const data = JSON.parse(pending) as { receipt: string; expiresAt: number };
  if (data.receipt !== receipt || data.expiresAt < Date.now())
    throw new Error("Gmail connection confirmation didn't match.");
  await consumeConnectionKeyForUser(userId, "google_mail_receipt", pending);
  const { gmailProfile } = await import("./gmail.server");
  const profile = await gmailProfile(userId);
  if (!profile.connected || !profile.email)
    throw new Error(
      "Google hasn't granted Gmail access. Connect again and allow the requested access.",
    );
  return { ok: true };
}

const refreshing = new Map<string, Promise<string | null>>();
export async function gmailAccessToken(userId: string): Promise<string | null> {
  if (!gmailConfigured()) return null;
  const stored = await getConnectionKeyForUser(userId, "google_mail");
  if (!stored) return null;
  let data: Tokens;
  try {
    data = JSON.parse(stored) as Tokens;
  } catch {
    return null;
  }
  if (data.provider !== "google" || !data.refreshToken) return null;
  if (data.accessToken && data.expiresAt > Date.now() + 60_000) return data.accessToken;
  const active = refreshing.get(userId);
  if (active) return active;
  const task = (async () => {
    const token = await tokenRequest({
      grant_type: "refresh_token",
      refresh_token: data.refreshToken,
    });
    if (!token) return null;
    // A concurrent disconnect/reconnect must not be overwritten by an old refresh.
    const saved = await replaceConnectionKeyForUser(
      userId,
      "google_mail",
      stored,
      JSON.stringify({
        ...data,
        accessToken: token.access_token,
        refreshToken: token.refresh_token || data.refreshToken,
        expiresAt: Date.now() + (token.expires_in || 3600) * 1000,
      }),
    );
    if (!saved) return null;
    return token.access_token!;
  })();
  refreshing.set(userId, task);
  try {
    return await task;
  } finally {
    refreshing.delete(userId);
  }
}

export async function revokeGmail(userId: string) {
  const stored = await getConnectionKeyForUser(userId, "google_mail");
  if (stored) {
    let data: Tokens | undefined;
    try {
      data = JSON.parse(stored) as Tokens;
    } catch {
      /* Old gateway connections need reconnecting. */
    }
    if (data?.provider === "google" && data.refreshToken) {
      const response = await fetch("https://oauth2.googleapis.com/revoke", {
        method: "POST",
        signal: AbortSignal.timeout(15000),
        body: new URLSearchParams({ token: data.refreshToken }),
      });
      if (!response.ok && response.status !== 400)
        throw new Error("Google couldn't revoke access. Please try disconnecting again.");
    }
  }
  await deleteConnectionForUser(userId, "google_mail");
  await deleteConnectionForUser(userId, "google_mail_oauth");
  await deleteConnectionForUser(userId, "google_mail_receipt");
  return { ok: true };
}
