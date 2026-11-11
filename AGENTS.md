## Current user-authorized migration — 11 November 2026

The user selected direct Gemini chat/live voice, Supabase accounts they control and direct Google OAuth/Gmail. These decisions supersede the legacy Lovable gateway requirements below for this migration. Read `GEMINI_SETUP.md` first. Active account modules live in `src/lib/account*`; generated Lovable/Supabase modules are retained as legacy source and are not used by active account flows. Do not change generated headers/files or migration sources. Keep the default Node server with WebSockets for local development. The authorized hosted service is Expo Hosting, with constrained, single-use Gemini voice tokens and authenticated HTTP private tools; Render is no longer part of the setup. Keep guest access, local data, persona, explicit send/hang-up confirmation, native state/nonce/lock-screen protections and the existing signing configuration. Hosted Gemini checks passed; Google OAuth/Gmail and Samsung acceptance remain pending.

<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Nirvana's local abilities live in `src/lib/nirvana-tools.ts`, shared by text chat and voice; their actions remain device-local independently of optional connection accounts, preserving guest access.
- Account identity is provided once by `NirvanaAccount`; provider connections require authenticated server-side encrypted storage and linked per-user clients, never workspace credentials or browser storage, to isolate personal data.
- The connections catalog lives in `src/lib/nirvana-connections.ts`; unconfigured services must display setup-needed rather than simulated connected states.
- Proactive in-app calls are coordinated once by `NirvanaIncomingCalls`, with opt-in device-local preferences, quiet hours, deduplicated reminders and daily check-ins; claim closed-app delivery only for verified native alarm scheduling or a configured push service with durable scheduling.

- Native iOS/Android apps are a Capacitor shell (`capacitor.config.ts`) loading the published web app, since chat, voice and accounts need the server; see NATIVE.md.
- Gmail access for signed-in users runs only server-side (`src/lib/gmail.server.ts`) via per-user encrypted connection keys; the chat endpoint enables email tools only after verifying the bearer token, and Nirvana sends email only through the send_email tool after explicit user confirmation in chat; special-email calls poll only while the app is open.
- The voice call lives once in `VoiceCallProvider` (root), so navigating never hangs up; voice hang-up happens only via the relay's `end_call` tool after the user confirms, emitting `app.nirvana.hangup`.
- Assistant customization (name, personality, style) is device-local in `src/lib/nirvana-persona.ts`, sent as a style-only `persona` string to chat and voice; defaults must stay the original Nirvana.
- Android 2.2 native calls use `NirvanaCallsPlugin`, private receivers/activities, `IncomingCallScheduler` and a durable acknowledged action queue. Preserve opt-in, quiet-hours schedule preparation, stable occurrence IDs, one-shot test independence, bounded 45-second ringing and native deduplication. Re-arm only known reminder epochs and the web-precomputed seven-day check-in plan. Use Android's system-ringtone notification channel, heads-up/full-screen permission checks and single-use Answer capability; never show private web/email content over keyguard or start voice before unlock, focus and microphone permission. Local alarms are not server push, do not work while powered off or force-stopped, and do not make email polling a background feature. Keep gateways and the 2.1 OAuth protections unchanged unless separately authorized. Run incoming-call instrumentation only on a dedicated emulator; record Samsung audio and hosted deployment verification separately. See `ANDROID_HANDOVER.md`.
