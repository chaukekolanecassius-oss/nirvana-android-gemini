# Nirvana with Gemini and Expo

Nirvana preserves the existing frontend and Capacitor Android shell. Gemini provides chat and live voice, the owned Supabase project provides optional accounts, and Expo Hosting serves the frontend and backend. Expo EAS builds the Android APK. These active features no longer depend on Lovable credits.

## Current service — 11 November 2026

- Live app: https://nirvana-android.expo.app
- Expo project: https://expo.dev/accounts/cassius123/projects/nirvana-android
- Production deployment: `nirvana-speech-icons-1111`.
- Text model: `gemini-3.5-flash-lite`. Real text passed after `gemini-3.8-flash` returned Google HTTP 503 / high demand.
- Voice model: `gemini-3.8-live`. Real hosted audio and transcripts passed using a synthetic greeting.
- Supabase project: https://supabase.com/dashboard/project/jfjbypzjfjwrzsbwudct, named Nirvana, in London.
- Android cloud build: https://expo.dev/accounts/cassius123/projects/nirvana-android/builds/b71e05b3-93e8-4edd-b32e-df15bbbeefbf — finished successfully.
- Delivered preview: Nirvana-2.2.0-Expo-Preview.apk, signed locally with the existing certificate; SHA-256 5ac0a42c23c83d2f593c97e8a138766d894fc47ea14a71fd38cd8d420b5a83a4.

The user approved storing the existing Gemini key, Supabase server secret and connection-encryption secret in this Expo project's server environment. Permanent keys stay out of browser assets and the APK. Gemini API usage has its own quotas and billing. Hosting and build usage are subject to Expo's plan limits.

## Accounts and local data

The user created a Nirvana account and its signed-in state was verified locally. Supabase's Auth Site URL is now https://nirvana-android.expo.app. Allowed redirects include /auth** and /reset-password** on this production origin and localhost ports 8080 and 3000. Email sign-in is enabled. Confirmation-email delivery, password reset and signing in from the phone still require owner acceptance.

The existing app_user_connections migration has already been applied with row-level security enabled. **Do not run CREATE TABLE again on this project.** Keep migration sources and generated modules intact. Private actions derive the user ID from a verified Supabase bearer token, and each user's provider tokens are encrypted separately.

Accounts remain optional. Guest chat, notes, memory, plans and reminders work locally once Gemini is configured. Local data belongs to its website origin/device: moving from Lovable or localhost does not transfer those notes automatically.

## Local development

Configuration is in C:\Users\Chauke Cassuis\NIRVANA-Android\.env. Never paste its values into chat or source control. Preserve APP_USER_CONNECTION_KEY_SECRET: changing it prevents decrypting existing connection records.

Run npm ci, then npm run dev, and open http://localhost:8080. Default local development and Node production builds retain the server WebSocket adapter at /api/live. For Node production, run npm run build and npm start. Use Node 22.12+; Node 24 was validated here. Node production defaults to port 3000 and accepts the host's PORT.

## Expo Hosting deployment

Expo Hosting's gateway does not support this application's WebSocket upgrades. In Expo mode the server creates a Gemini ephemeral token with one use, a 60-second start window, a 10-minute call limit and the complete server-created setup constraint. The browser connects to Google using only that temporary token. Private voice actions use an authenticated HTTP endpoint and retain exact email-send confirmation. The local WebSocket transport remains available.

Run npm run build:expo. This builds the TanStack frontend, bundles the backend and creates .expo-hosting/dist. Deployment **must run from .expo-hosting, never the repository root**: EAS deploy also includes environment variables from its working directory's .env.

The audited staging helper copies only GEMINI_API_KEY, GEMINI_CHAT_MODEL, GEMINI_LIVE_MODEL, GEMINI_VOICE, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, VITE_SUPABASE_URL, VITE_SUPABASE_PUBLISHABLE_KEY and APP_USER_CONNECTION_KEY_SECRET. It sets APP_ORIGIN to https://nirvana-android.expo.app and NODE_ENV to production. The VITE_SUPABASE values are public; private variables must never receive a VITE_ prefix.

The build recreates staging and removes its staged .env. During this migration, restore approved values and deploy using:

```powershell
node 'C:\Users\Chauke Cassuis\Documents\Codex\2026-11-11\hi-can-you-acess-this-project\work\prepare-expo-production.mjs'
Set-Location .expo-hosting
npx --yes eas-cli@27.7.2 deploy --export-dir dist --prod --non-interactive --no-source-maps
```

Audit browser assets for permanent secrets before each upload. Render is no longer used. The staging folder is ignored by Git and EAS native source uploads.

## Android build and signing

NIRVANA_APP_URL and the android-preview profile point at https://nirvana-android.expo.app. npm run android:sync completed with this URL, which drives Capacitor, App Links and the native exact-host allowlist.

```powershell
npm run android:sync
npx --yes eas-cli@27.7.2 build --platform android --profile android-preview --non-interactive
```

The custom .eas/build/capacitor-android.yml builds the existing native shell with JDK 21. The source archive was inspected: native inputs are present, local environment files and private signing credentials are excluded. The profile builds a debug APK without uploading the private signing key. This is an internal preview build, not a Play Store release.

Download that artifact, align it, then sign it **locally with the existing release certificate** before delivery. Private credentials stay outside the repository at C:\Users\Chauke Cassuis\.nirvana-private\android-signing\credentials.json, or the location given by NIRVANA_ANDROID_CREDENTIALS. Never print passwords or pass them as literal command arguments. Verify the signature, package, version and hosted URL after signing.

The current preview has completed this process. Its signature, 16 KB alignment, package/version and Expo URL were verified. All 451 archive entries were checked against the configured permanent server secrets; none were present. The signed APK and verification report are in this chat's outputs folder. No Android phone was connected, so installation remains for the owner.

Package: io.livekit.voiceassistantreactnative; version: 2.2.0 (code 4). Expected release certificate SHA-256: AA:62:33:D0:F1:08:5A:51:93:BD:87:F5:B1:C7:C2:A1:BE:66:38:18:F3:21:EF:13:F9:E1:03:9D:6A:F8:BD:C7. This fingerprint is served in .well-known/assetlinks.json. Updating an older install requires a matching certificate and acceptable version code.

## Google sign-in and Gmail still need setup

1. In https://console.cloud.google.com select an owned project and enable the Gmail API.
2. Configure OAuth consent and add test accounts while the app is in testing mode.
3. Create a Web application OAuth client with these exact redirects:
   - https://jfjbypzjfjwrzsbwudct.supabase.co/auth/v1/callback for Supabase Google sign-in.
   - http://localhost:8080/api/oauth/google/callback for local Gmail.
   - https://nirvana-android.expo.app/api/oauth/google/callback for hosted Gmail.
4. Configure Supabase's Google provider and securely add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to server configuration with owner authorization. Rebuild/deploy afterward.
5. Sign in to Nirvana, open Connections → Gmail and explicitly connect it. Test reading and drafting first; send only after confirming the exact recipient, subject and body.

Google sign-in does not itself connect Gmail. OAuth retains PKCE, expiring state, one-time confirmation and Android nonce binding. Disconnect revokes Google access. Testing-mode grants may need renewal; public Gmail apps may need Google's scope verification.

Other catalog services show Setup needed until implemented. Important-email checks run only while the app is open. Native reminder alarms require opt-in and respect quiet hours; they are device-local, not server push, and do not work when the phone is powered off or the app is force-stopped.

## Verification and remaining acceptance

TypeScript, the Expo Hosting build and 101 web tests across 18 files passed. Tests cover token lifetime/setup constraints, account isolation, origin/auth checks, local action deduplication, cancellation, exact email confirmation and playback-driven mouth movement. Earlier local validation passed 35 Android unit tests and a debug build. Real production home, text chat, temporary-token setup, voice audio/transcript and unauthenticated private-tool rejection passed. A note was saved through the production browser interface.

All 27 plugin logos are now bundled under public/service-logos and were verified as loaded on the production Connections page. The original asset metadata is retained untouched. Mouth movement now measures the assistant audio's waveform during playback, rather than looping when transcript text arrives. It follows volume changes and resets on silence, blocked/paused playback, interruption and call end. A real Gemini greeting was played through the actual browser voice client without recording a microphone: 65 distinct speech levels were observed, and transcript-only, pause, interruption and end-of-audio checks passed. Both the main call and answered incoming-call avatars receive the playback level.

These fixes are hosted interface changes. The existing signed Android preview loads the updated Expo site, so its native shell and certificate remain valid without another native build.

Android installation, microphone/speaker behavior, App Links, owner email confirmation/password reset, Google authorization and Samsung incoming-call acceptance remain device/service acceptance work. Synthetic voice validation does not establish microphone capture or speaker playback. Never run incoming-call instrumentation on the user's phone; use a dedicated emulator.

References: [Gemini models](https://aistudio.google.com/docs/models), [Gemini Live](https://aistudio.google.com/docs/live-api/get-started-websocket), [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Google Web OAuth](https://developers.google.com/identity/protocols/oauth2/web-server).
