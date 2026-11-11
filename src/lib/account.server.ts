import { createClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";

export function serverAccountConfig() {
  const url = process.env["SUPABASE_URL"] || process.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] || process.env["VITE_SUPABASE_PUBLISHABLE_KEY"];
  if (!url || !key) throw new Error("Accounts aren't configured on the server.");
  return { url, key };
}

export async function verifyAccountToken(token: string) {
  const { url, key } = serverAccountConfig();
  const client = createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) throw new Error("Please sign in again to use your private connections.");
  return data.user.id;
}

let admin: ReturnType<typeof createClient<Database>> | undefined;
export function accountAdmin() {
  const { url } = serverAccountConfig();
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!key) throw new Error("Private connections aren't configured on the server.");
  return (admin ??= createClient<Database>(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  }));
}
