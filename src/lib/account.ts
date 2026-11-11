import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export function accountsConfigured() {
  return Boolean(
    import.meta.env["VITE_SUPABASE_URL"] && import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
  );
}

let client: ReturnType<typeof createClient<Database>> | undefined;
export function accountClient() {
  if (!accountsConfigured())
    throw new Error("Accounts aren't configured yet. You can continue as a guest.");
  return (client ??= createClient<Database>(
    import.meta.env["VITE_SUPABASE_URL"],
    import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"],
    {
      auth: {
        flowType: "pkce",
        detectSessionInUrl: false,
        persistSession: true,
        autoRefreshToken: true,
      },
    },
  ));
}

// Account sessions may persist locally; provider refresh tokens are stored only on the server.
export const supabase = new Proxy({} as ReturnType<typeof accountClient>, {
  get(_, prop) {
    const instance = accountClient();
    return Reflect.get(instance, prop, instance);
  },
});

export async function accountHeaders(): Promise<Record<string, string>> {
  if (!accountsConfigured()) return {};
  const { data } = await accountClient().auth.getSession();
  return data.session ? { Authorization: `Bearer ${data.session.access_token}` } : {};
}

let completing: Promise<boolean> | undefined;
let recoveryReturn = false;
export function completeAccountReturn(): Promise<boolean> {
  if (completing) return completing;
  const url = new URL(window.location.href);
  const code = url.searchParams.get("code");
  if (!["/auth", "/reset-password"].includes(url.pathname) || !code)
    return Promise.resolve(recoveryReturn);
  completing = (async () => {
    const expected = sessionStorage.getItem("nirvana-account-state");
    const state = url.searchParams.get("state");
    sessionStorage.removeItem("nirvana-account-state");
    url.searchParams.delete("code");
    url.searchParams.delete("state");
    window.history.replaceState(null, "", url.pathname + url.search + url.hash);
    if ((expected || state) && (!expected || state !== expected))
      throw new Error("Sign-in return didn't match. Please try again.");
    const { error } = await accountClient().auth.exchangeCodeForSession(code);
    if (error) throw error;
    recoveryReturn = url.pathname === "/reset-password";
    return recoveryReturn;
  })().finally(() => {
    completing = undefined;
  });
  return completing;
}

export async function signInWithGoogle() {
  const state = crypto.randomUUID().replace(/-/g, "");
  sessionStorage.setItem("nirvana-account-state", state);
  const origin = window.location.origin;
  const { data, error } = await accountClient().auth.signInWithOAuth({
    provider: "google",
    options: {
      redirectTo: `${origin}/auth?state=${state}`,
      skipBrowserRedirect: true,
    },
  });
  if (error || !data.url) {
    sessionStorage.removeItem("nirvana-account-state");
    throw error ?? new Error("Google sign-in couldn't start.");
  }
  // Keep the native app's existing exact-origin/state-bound browser handoff.
  const start = new URL("/~oauth/initiate", origin);
  start.search = new URLSearchParams({
    provider: "google",
    redirect_uri: `${origin}/auth`,
    state,
    authorize_url: data.url,
  }).toString();
  window.location.assign(start.href);
}
