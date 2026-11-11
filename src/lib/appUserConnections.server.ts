import { encryptConnectionKey, decryptConnectionKey } from "./connectionKeyCrypto.server";

export async function saveConnectionKeyForUser(
  userId: string,
  connectorId: string,
  connectionAPIKey: string,
) {
  const { accountAdmin } = await import("./account.server");
  const supabaseAdmin = accountAdmin();
  const { error } = await supabaseAdmin
    .from("app_user_connections")
    .upsert(
      {
        user_id: userId,
        connector_id: connectorId,
        connection_key_ciphertext: encryptConnectionKey(connectionAPIKey),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id,connector_id" },
    );
  if (error) throw error;
}

export async function getConnectionKeyForUser(userId: string, connectorId: string) {
  const { accountAdmin } = await import("./account.server");
  const supabaseAdmin = accountAdmin();
  const { data, error } = await supabaseAdmin
    .from("app_user_connections")
    .select("connection_key_ciphertext")
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .maybeSingle();
  if (error) throw error;
  return data ? decryptConnectionKey(data.connection_key_ciphertext) : null;
}

export async function deleteConnectionForUser(userId: string, connectorId: string) {
  const { accountAdmin } = await import("./account.server");
  const supabaseAdmin = accountAdmin();
  const { error } = await supabaseAdmin
    .from("app_user_connections")
    .delete()
    .eq("user_id", userId)
    .eq("connector_id", connectorId);
  if (error) throw error;
}

// Conditional delete consumes exactly one pending OAuth state, even with concurrent returns.
export async function consumeConnectionKeyForUser(
  userId: string,
  connectorId: string,
  expected: string,
) {
  const { accountAdmin } = await import("./account.server");
  const db = accountAdmin();
  const { data, error } = await db
    .from("app_user_connections")
    .select("connection_key_ciphertext")
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .maybeSingle();
  if (error) throw error;
  if (!data || decryptConnectionKey(data.connection_key_ciphertext) !== expected)
    throw new Error("Authorization didn't match or was already used.");
  const result = await db
    .from("app_user_connections")
    .delete()
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .eq("connection_key_ciphertext", data.connection_key_ciphertext)
    .select("user_id");
  if (result.error) throw result.error;
  if (result.data?.length !== 1) throw new Error("Authorization was already used.");
}

export async function replaceConnectionKeyForUser(
  userId: string,
  connectorId: string,
  expected: string,
  replacement: string,
) {
  const { accountAdmin } = await import("./account.server");
  const db = accountAdmin();
  const { data, error } = await db
    .from("app_user_connections")
    .select("connection_key_ciphertext")
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .maybeSingle();
  if (error) throw error;
  if (!data || decryptConnectionKey(data.connection_key_ciphertext) !== expected) return false;
  const result = await db
    .from("app_user_connections")
    .update({
      connection_key_ciphertext: encryptConnectionKey(replacement),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId)
    .eq("connector_id", connectorId)
    .eq("connection_key_ciphertext", data.connection_key_ciphertext)
    .select("user_id");
  if (result.error) throw result.error;
  return result.data?.length === 1;
}
