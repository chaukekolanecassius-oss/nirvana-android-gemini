import { execFileSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const stage = path.join(root, ".expo-hosting");
if (path.dirname(stage) !== root || path.basename(stage) !== ".expo-hosting")
  throw new Error("Invalid Expo staging directory");
execFileSync(
  process.execPath,
  [path.join(root, "node_modules/vite/bin/vite.js"), "build", "--mode", "expo"],
  {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  },
);
await rm(stage, { recursive: true, force: true });
const server = path.join(stage, "dist/server");
await mkdir(path.join(server, "_expo"), { recursive: true });
await cp(path.join(root, "dist/client"), path.join(stage, "dist/client"), { recursive: true });
await cp(path.join(root, "app.json"), path.join(stage, "app.json"));
await writeFile(
  path.join(stage, "package.json"),
  JSON.stringify({ name: "nirvana-expo-hosting", private: true, version: "2.2.0" }),
);
await build({
  stdin: {
    contents: `import handler from './dist/server/server.js';
    const handle = request => handler.fetch(request, {}, {});
    export const GET = handle, POST = handle, PUT = handle, PATCH = handle, DELETE = handle, OPTIONS = handle, HEAD = handle;`,
    resolveDir: root,
    sourcefile: "expo-hosting-entry.js",
  },
  outfile: path.join(server, "nirvana.js"),
  bundle: true,
  format: "cjs",
  platform: "neutral",
  mainFields: ["module", "main"],
  conditions: ["workerd", "worker", "browser"],
  external: ["node:*"],
  minify: false,
  sourcemap: false,
  target: "es2022",
});
await writeFile(
  path.join(server, "_expo/routes.json"),
  JSON.stringify({
    version: 1,
    htmlRoutes: [],
    notFoundRoutes: [],
    apiRoutes: [{ file: "nirvana.js", page: "/[...nirvana]", namedRegex: "^/.*$", routeKeys: {} }],
  }),
);
const serverText = await readFile(path.join(server, "nirvana.js"), "utf8");
if (/require\(["'](?:node:)?(?:net|tls|http2)["']\)/.test(serverText))
  throw new Error("Expo bundle contains an unsupported server transport");
console.log(
  "Expo Hosting output prepared at .expo-hosting; deployment credentials are not included.",
);
