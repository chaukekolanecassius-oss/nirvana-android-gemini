# Nirvana Android replacement

Current migration: see `GEMINI_SETUP.md`. The web code now targets a Node server with Gemini and direct Google Gmail OAuth. Native hosts follow the synced Capacitor URL. The previous Lovable URL remains in the last synced assets until the owner supplies a new HTTPS deployment and runs sync/build. Android unit tests and debug assembly passed with JDK 21; new hosted/device acceptance is still pending. The original 2.2 handover follows.

The active project is `NIRVANA-Android`, imported in full from `nirvana-project-v2.zip`. It replaces the earlier React Native implementation. The ZIP's screens, chat, voice protocol, local tools, personalization and service directory are retained. Android adaptations add bounded native OAuth returns and device-local incoming calls.

## Android architecture

This follows the ZIP's existing Capacitor architecture: an installed Android app displays the complete hosted application in its WebView. The backend remains `https://smiley-coach-sidekick-chat.lovable.app`, as selected for the first device test. The APK requires internet for the interface, chat, voice and provider connections. It is not a bundled offline frontend, and Android does not run the TanStack server routes.

- Application ID: `io.livekit.voiceassistantreactnative` (retained so installation replaces the earlier app).
- Version: `2.2.0`, Android version code `4`.
- Signing: same certificate as the earlier Nirvana APK. Private signing credentials are outside this repository.
- Android launcher and splash: rendered from the ZIP's original Nirvana orb.
- Microphone permission is requested by Capacitor when a call starts.
- Native account authorization uses the system browser, exact HTTPS App Links, one-use state/nonce checks and bounded cleanup. Google/Gmail login still needs a real account test on Samsung.

Local storage in the Android WebView is separate from Chrome and the earlier React Native store; no user data was deleted from those stores. AI and Gmail gateways have not been migrated or replaced. The existing 2.1 native OAuth protections remain in place.

## Native incoming calls in 2.2

- `NirvanaIncomingCalls` synchronizes opted-in reminders and up to seven days of check-ins to `NirvanaCallsPlugin` / `IncomingCallScheduler`. Stable occurrence IDs, native terminal records and acknowledged events prevent repeat calls. Disabling reminders cancels their schedules; a separately requested one-shot test stays scheduled until canceled or delivered and never enables recurring calls.
- Quiet hours are applied when the web schedule is prepared. `IncomingCallBootReceiver` re-arms known dates after reboot, package update, clock/timezone changes or exact-alarm access grant; it does not invent future check-ins. Reopen the app to refresh the seven-day plan and local-time/quiet-hours calculations after travel.
- Android owns the incoming notification and system ringtone through the `nirvana-incoming-system-ringtone-v1` high-importance channel. Users can change its sound or popup behavior in Android settings. On an unlocked phone, Android normally shows a heads-up notification; on a locked phone, an allowed full-screen intent opens the generic native call screen. Reminder subjects and email content are not displayed over the lock screen.
- Permissions/settings include notifications (Android 13+), high-priority channel/popups, full-screen intents (Android 14+) and Alarms & reminders exact access (Android 12+). Exact access is requested only from a settings action. Without it, reminders use inexact alarms and may be late or recorded as missed; the promised 15-second test is refused until exact access is allowed.
- Ringing lasts at most the remaining 45-second call window. Notification timeout and an elapsed-time native timeout bound looping on Android 8+; Android 7 uses a single system alert rather than an unbounded loop. Answer and Decline stop Android ringing before further app work.
- Answer uses an explicit activity intent with a private single-use capability. A durable native event queue survives process loss. Locked Answer shows a neutral privacy curtain while Android requests unlock; canceling unlock cancels that pending answer. Only an unlocked, focused, interactive app with mounted audio may hand the event to web voice. The voice connection still needs internet, a working backend and microphone permission; a connection error is not a successful voice call.

Known local alarms can work after ordinary app closure or background process termination. Android force-stop blocks delivery until the app is opened again. A powered-off phone cannot ring; stale occurrences are not replayed as new calls after reboot. This is local scheduling, not server push or remote call delivery. Important-email monitoring still polls only while the app is open. No new push service or server scheduler is configured.

This document describes the 2.2 implementation, not a deployment or Samsung acceptance result. Record hosted bridge deployment, emulator results and Samsung two-way audio results separately before claiming verification.

## Build and verification

Install the locked dependencies with `npm ci`. Use JDK 21, Android SDK 36 and the included Gradle wrapper. Run `npm test` and `npx tsc --noEmit`. Sync with `npx cap sync android`, then from `android/` run:

```powershell
.\gradlew.bat :app:testReleaseUnitTest :app:assembleRelease --no-daemon
.\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest --no-daemon
```

Use a dedicated emulator for instrumentation. `connectedDebugAndroidTest` targets connected devices: verify with `adb devices` that only the intended emulator is attached before running it; never run incoming-call tests on a user's phone.

```powershell
.\gradlew.bat :app:connectedDebugAndroidTest --no-daemon
```

Native tests cover persistence, stale actions, scheduling cancellation, opt-in, expiry and exact-access fallback. Manual emulator acceptance also needs unlocked heads-up, locked full-screen, secure unlock/cancel privacy, Answer voice handoff and the 45-second stop. To test process loss, schedule through the real test-call UI, press Home, then use `adb -s emulator-5554 shell am kill io.livekit.voiceassistantreactnative`; confirm its PID is gone. Do not use force-stop for that scenario. UI/timer tests alone do not verify two-way microphone audio.

Set `JAVA_HOME` and `ANDROID_HOME` to the installed JDK/SDK. On this Windows Codex environment, Java's local socket directory must be outside virtualized AppData; the verified process-only setting is `JAVA_TOOL_OPTIONS=-Djdk.net.unixdomain.tmpdir="C:/Users/Chauke Cassuis/Documents/Codex"`.

The signing helper reads `NIRVANA_ANDROID_CREDENTIALS` or `~/.nirvana-private/android-signing/credentials.json`. Its format is `{ "android": { "keystore": { "keystorePath": "absolute path", "keystorePassword": "private", "keyAlias": "private", "keyPassword": "private" } } }`. Never put that file, the keystore, server keys or passwords in source control. Release builds fail when signing credentials are missing.

The backend's association JSON is served at `/.well-known/assetlinks.json`. Its certificate fingerprint must match the APK. Changing the backend hostname also requires updating native URL allowlists, manifest App Links and the hosted association.

The Google OAuth callback must return its request state; the Gmail connector must preserve `_nirvana_native_nonce`. Missing, expired, replayed or mismatched returns are rejected. No real email is sent by the tests.
