import { z } from "zod";

export const gmailConnectInput = z.object({
  nativeReturnNonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/).optional(),
}).strict().optional();

export function gmailReturnUrl(origin: string, nativeReturnNonce?: string) {
  const url = new URL("/api/oauth/google/return", origin);
  if (nativeReturnNonce !== undefined) {
    gmailConnectInput.parse({ nativeReturnNonce });
    url.searchParams.set("_nirvana_native_nonce", nativeReturnNonce);
  }
  return url.toString();
}

export type NirvanaCapacitor = {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
  Plugins?: { NirvanaOAuth?: { prepareGmail: () => Promise<{ nonce: string }> } };
};

// No async boundary on web: window.open must retain the original user gesture.
export function prepareNativeGmailOAuth(capacitor?: NirvanaCapacitor) {
  if (capacitor?.isNativePlatform?.() !== true || capacitor.getPlatform?.() !== "android") return;
  const plugin = capacitor.Plugins?.NirvanaOAuth;
  if (!plugin) throw new Error("Android Gmail connection is unavailable.");
  return plugin.prepareGmail().then(({ nonce }) => {
    const data = gmailConnectInput.parse({ nativeReturnNonce: nonce });
    if (!data?.nativeReturnNonce) throw new Error("Invalid Android Gmail return nonce.");
    return { nativeReturnNonce: data.nativeReturnNonce };
  });
}
