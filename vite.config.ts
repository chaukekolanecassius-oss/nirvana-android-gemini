import { defineConfig, loadEnv } from "vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { nitro } from "nitro/vite";

export default defineConfig(({ mode }) => {
  // Server secrets stay in process.env. Vite exposes only VITE_* to the frontend.
  const local = loadEnv(mode, process.cwd(), "");
  for (const [key, value] of Object.entries(local)) process.env[key] ??= value;
  if (mode === "expo") process.env["VITE_DIRECT_GEMINI_VOICE"] = "1";
  return {
    server: { port: 8080, host: "127.0.0.1", watch: { ignored: ["**/android/**/build/**"] } },
    plugins: [
      tsconfigPaths(),
      tanstackStart({ server: { entry: "server" } }),
      react(),
      tailwindcss(),
      ...(mode === "expo"
        ? []
        : [nitro({ preset: "node-server", features: { websocket: true }, serverDir: "server" })]),
    ],
  };
});
