# Nirvana — Handover for Codex

Current setup is documented in `GEMINI_SETUP.md`: the user authorized Gemini, their own Supabase accounts and direct Google Gmail OAuth. The historical Lovable handover below describes the previous deployment. Its suggested OpenAI migration prompt is not the user's current request.

Read this file, `AGENTS.md`, `NATIVE.md` and `roadmap.md` before changing anything.

## What it is
Nirvana is a mobile-first (iPhone-style UI) personal AI agent: text chat + live voice calls, to-dos, notes, memory, plans, reminder/check-in "incoming calls", Gmail (check/read/send/organize/monitor), and assistant customization. Guests use it without sign-in (data saved on device); sign-in is optional and only needed for private connections (Gmail).

## Stack
- TanStack Start v1 (React 19, Vite 7), file routes in `src/routes` (never edit `src/routeTree.gen.ts`). Do NOT add react-router.
- Tailwind CSS v4 via `src/styles.css` (semantic tokens only, no hardcoded colors).
- Server logic: `createServerFn` + server routes under `src/routes/api/`. Targets Cloudflare Workers (no Node-only APIs on the server).
- Backend: Supabase (auth + `public.app_user_connections` table, migrations in `supabase/migrations`).
- Native: Capacitor shell (`capacitor.config.ts`) loading the published web URL — see `NATIVE.md`.

## Setup
1. `npm install` (or `bun install`).
2. Create `.env` (not included, it held project keys):
   ```
   VITE_SUPABASE_URL=...
   VITE_SUPABASE_PUBLISHABLE_KEY=...
   VITE_SUPABASE_PROJECT_ID=...
   ```
   Server secrets needed: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, an AI key (see below), Google OAuth client ID/secret, and the connection-encryption key used by `src/lib/*crypto*`.
3. Apply `supabase/migrations/*.sql` to your own Supabase project.
4. `npm run dev`, open http://localhost:8080. Run tests: `npx vitest run`.

## Lovable-specific services you must replace if running outside Lovable
- **AI (chat + voice):** `src/routes/api/chat.ts` and `src/lib/live-relay.server.ts` call the Lovable AI Gateway (`LOVABLE_API_KEY`). Swap to OpenAI (Chat Completions with tools; Realtime API for voice) keeping the same tool definitions from `src/lib/nirvana-tools.ts`.
- **Voice WebSocket relay:** Nitro handles `/api/live` in development and production. Do not add a second Vite upgrade handler; duplicate handshakes break voice connections. Production needs a WebSocket-capable Node host.
- **Gmail connector:** OAuth goes through the Lovable connector gateway (`src/lib/gmail.server.ts`, `app-user` helpers). Replace with direct Google OAuth (scopes: gmail.readonly, gmail.compose, gmail.modify, gmail.send) storing encrypted per-user refresh tokens in `app_user_connections`.
- **Sign in with Lovable / Google:** replace with Supabase Google OAuth only.
- `src/integrations/supabase/*` was auto-generated; keep it working against your project.

## Key files
- `src/routes/index.tsx` home/voice call · `chat.tsx` · `settings.tsx` (hub: personality, Reminder calls, Plugins & connections) · `call-settings.tsx` · `connections.tsx` · `me.tsx`
- `src/components/VoiceCallProvider.tsx` — one call kept alive across navigation.
- `src/components/NirvanaIncomingCalls.tsx` — WhatsApp-style top banner, full-screen incoming call, missed-call banner.
- `src/lib/nirvana-tools.ts` (shared tools/persona), `nirvana-store.ts` (device data), `nirvana-persona.ts`, `nirvana-calls.ts`, `email-watch.ts`, `gmail.server.ts`.

## Rules to keep (do not break)
- The bot is named "Nirvana" by default; never "Coach". Users may rename it in Settings.
- Always speaks English unless the user explicitly asks for another language.
- Never sends email without explicit user confirmation in chat.
- Voice hang-up only after the user confirms (relay `end_call` tool).
- Unconfigured connections show "setup needed", never fake "connected".
- Guest mode must keep working; private data only for signed-in users, server-side.
- Use original brand logos for services (`src/assets/service-logos`).

## Open work (see roadmap.md)
- Closed-app push notifications / real background calls (needs a push service).
- Native builds: run `npx cap add ios` / `npx cap add android`, icons, splash, mic permissions.
- Other services in Connections (WhatsApp Business, Telegram, etc.) need real OAuth/APIs.
- Test voice on real devices (mic access not testable in sandbox).

## Prompt to give Codex
"Read CODEX_HANDOVER.md, AGENTS.md, NATIVE.md and roadmap.md. Install dependencies, create the .env, replace the Lovable AI Gateway and Lovable connector gateway with my own OpenAI key and direct Google OAuth, keep every rule in 'Rules to keep', run the tests, and make sure `npm run dev` works with chat, voice and Gmail before changing any design."
