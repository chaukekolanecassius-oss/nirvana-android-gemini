import type { CapacitorConfig } from "@capacitor/cli";

// Nirvana needs its live server (AI chat, voice, accounts), so the native shell
// loads the published web app. Set NIRVANA_APP_URL before `npx cap sync`.
const url = process.env.NIRVANA_APP_URL?.trim();
if (!url)
  throw new Error(
    "Set NIRVANA_APP_URL to your hosted HTTPS origin, then run npm run android:sync.",
  );
const backend = new URL(url);
if (
  backend.protocol !== "https:" ||
  backend.username ||
  backend.password ||
  backend.search ||
  backend.hash ||
  backend.pathname !== "/" ||
  (backend.port && backend.port !== "443")
)
  throw new Error("Nirvana requires an HTTPS origin without a path, query or credentials.");

const config: CapacitorConfig = {
  appId: "io.livekit.voiceassistantreactnative",
  appName: "Nirvana",
  webDir: "native-shell",
  server: { url: backend.origin, cleartext: false },
  ios: { contentInset: "always" },
  android: { allowMixedContent: false },
};

export default config;
