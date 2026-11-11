# Nirvana with Gemini

The existing frontend now uses Gemini directly for text chat and live audio, Supabase for optional private accounts, and Google's OAuth/Gmail API for personal email. The web server builds with Nitro for Node.js and supports WebSockets. No Lovable AI or connector gateway is needed by these active features.

## Start with your Gemini key

1. Open `C:\Users\Chauke Cassuis\NIRVANA-Android\.env` locally.
2. Put your Google AI Studio API key after `GEMINI_API_KEY=`. Keep secret keys out of chat and source control.
3. Keep the generated `APP_USER_CONNECTION_KEY_SECRET` unchanged. It encrypts Gmail credentials on the server.
4. Restart `npm run dev` from the project folder. Open http://localhost:8080 and test text chat, a note/reminder, and a voice call.

The default models are `gemini-3.8-flash` and `gemini-3.8-live`; both can be changed in `.env`. Voice needs microphone permission and working speaker playback. Gemini has its own API quotas and billing, independent of Lovable credits. Mocked API tests do not establish access to your models or quota.

## Current local setup — 11 November 2026

Your owned Supabase project is **Nirvana**, in London: https://supabase.com/dashboard/project/jfjbypzjfjwrzsbwudct. The local `.env` now has its public connection settings and existing secret API key. The secret key must remain on one line. Google accepted the configured Gemini key, real chat/tool/Live checks passed, and Supabase accepted both its public key and server secret.

The existing connection-table SQL has already been applied to this project, with row-level security enabled. **Do not run the CREATE TABLE migration again on this project.** Its Auth Site URL is `http://localhost:8080`, with `/auth**` and `/reset-password**` redirects allowed on localhost ports 8080 and 3000. Email sign-in is enabled; Google sign-in remains unconfigured.

Your Nirvana app account was created and its signed-in state was verified in Connections. The Supabase dashboard account and Nirvana app account are separate. Email confirmation and password reset still need an owner test. Google OAuth/Gmail and the hosted Android URL remain to be configured.

## Create the Supabase project you control

1. Open https://supabase.com/dashboard and create a project. Choose a nearby region and set your database password yourself.
2. Copy its project URL and publishable key into `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Put the same values into `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY`.
3. Put the project's existing secret API key (`sb_secret_...`) into `SUPABASE_SERVICE_ROLE_KEY` on the server only. This variable also accepts a legacy service-role key. The modern secret key avoids the scheduled retirement of legacy API keys in early 2027. This value must never have a `VITE_` prefix.
4. In the project's SQL editor, apply the existing `drizzle/migrations/0000_app_user_connections.sql` once. This creates the encrypted connection table and enables row-level security; browsers receive no access policy. The migration source has not been modified.
5. Set the Supabase Auth Site URL and allow the local `/auth**` and `/reset-password**` redirect paths. Add the corresponding paths on your exact production HTTPS origin when deploying. Google sign-in returns include a state query parameter.
6. Enable email sign-in, configure confirmation/reset email delivery, and test creating an account and resetting its password.

Accounts are optional. Guest chat and device-local notes, memory, plans and reminders work without Supabase configuration once Gemini is configured. A new Supabase project does not automatically import previous accounts. Browser/device data belongs to its website origin, so moving domains does not automatically move existing local data.

## Configure Google sign-in and Gmail

1. In https://console.cloud.google.com create/select your own project and enable the Gmail API.
2. Configure the OAuth consent screen. While testing, add the Google accounts that will test Nirvana as test users.
3. Create an OAuth client of type **Web application**. Register these exact redirect URLs:
   - `https://jfjbypzjfjwrzsbwudct.supabase.co/auth/v1/callback` for this project's Supabase Google sign-in.
   - `http://localhost:8080/api/oauth/google/callback` for local Gmail.
   - `https://YOUR_HOST/api/oauth/google/callback` for hosted Gmail.
4. Configure the Google provider in Supabase Auth with that client ID and secret. Put them into the server's `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` as well.
5. Restart the app. Sign in, then open Connections → Gmail and connect the account explicitly. Test inbox reading and a draft first; send an email only after confirming the full recipient, subject and body.

Google sign-in does not itself connect Gmail. Each user's access/refresh tokens are encrypted in their own server-side connection record. Old Lovable connector keys require reconnection. OAuth returns use PKCE, expiring state, one-time confirmation and the Android nonce binding. Disconnect revokes Google access. Public Gmail apps may need Google's scope verification; testing-mode grants can require renewal.

The other services in the directory still show Setup needed until their own integrations are implemented. Important-email checks run while the app is open. Android reminder alarms remain device-local and are not remote push.

## Deploy and rebuild Android

The existing Capacitor Android shell is linked to [Expo EAS](https://expo.dev/accounts/cassius123/projects/nirvana-android). The `android-preview` profile uses a custom native build; no React Native rewrite is required. Its upload archive excludes local environment files and signing credentials. Expo builds a debug APK, which must be signed locally with the existing private certificate before being delivered as an update-compatible APK. The private signing key stays on this computer.

The separate Node backend is prepared for a free Render web service using `render.yaml`. Deploy and verify that backend first, then set the exact public HTTPS origin as `NIRVANA_APP_URL` in the EAS build profile. Free Render services can sleep while idle, so opening the app can take longer after inactivity.

Use Node.js 22.12+ (validated here with Node 24) and an HTTPS host supporting a long-running Node server and WebSockets.

```powershell
npm ci
npm run build
npm start
```

Supply `.env` values through the host's environment configuration. The two `VITE_SUPABASE_*` public values must be present at build time. Set `APP_ORIGIN` to the exact HTTPS origin without a trailing slash. Route WebSocket upgrades for `/api/live` to the Node server. `npm start` uses `PORT` supplied by the host, defaulting to 3000.

After the hosted app works, set `NIRVANA_APP_URL` to that HTTPS origin and run `npm run android:sync`. The synced URL drives Capacitor, Android App Links and the native exact-host allowlist. Build with JDK 21 and Android SDK 36 using the included Gradle wrapper and existing release signing configuration. Serve `public/.well-known/assetlinks.json` from the new host with the certificate fingerprint matching your release APK.

The debug APK built during validation still contains the previous synced Lovable URL. A migrated APK needs the new hosted URL and another sync/build. Real Google authorization, Samsung two-way audio, App Links and incoming-call acceptance still need tests with the configured services and device. No app has been deployed or installed by this migration.

## Checks completed

The frontend was inspected in the browser, including guest chat, Connections setup states and the optional account page. Real Gemini verification passed for a production text response, the note tool, and Live audio plus transcript through both the production and development WebSocket routes. These audio tests used a synthetic greeting and did not record the microphone or play audio. Nitro handles development WebSockets directly; an extra Vite upgrade handler caused duplicate handshakes and has been removed from the active configuration. Initial text requests timed out; later direct and app requests returned successfully.

The web test suite covers direct Gemini streaming, PCM conversion, tool validation/deduplication, hang-up/email confirmation, guest startup, OAuth state/receipt expiry and replay, token encryption, per-user Gmail isolation and refresh/disconnect races. Android unit tests and a debug build validate the configurable host and existing native code. Actual microphone/speaker behavior and Google authorization remain pending.

Primary references: [Gemini models](https://aistudio.google.com/docs/models), [Gemini Live WebSockets](https://aistudio.google.com/docs/live-api/get-started-websocket), [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Google Web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).
