# Nirvana native apps (iOS + Android)

For the current user-authorized Gemini migration, use `GEMINI_SETUP.md` and `npm run android:sync` after setting your own hosted `NIRVANA_APP_URL`. The original setup notes below describe the earlier Lovable deployment.

Built with Capacitor. The native shell loads the published Nirvana web app, because
AI chat, live voice and accounts run on the server.

## Setup (macOS for iOS, Android Studio for Android)
1. `bun install`
2. `export NIRVANA_APP_URL=https://<your-published-address>`
3. `npx cap add ios` and `npx cap add android` (first time only)
4. `npx cap sync`
5. `npx cap open ios` / `npx cap open android`, then run on a device.

## Required native permissions
- iOS `Info.plist`: `NSMicrophoneUsageDescription` ("Nirvana uses the microphone for voice calls.").
- Android `AndroidManifest.xml`: `RECORD_AUDIO`, `MODIFY_AUDIO_SETTINGS`, `INTERNET`.

## Not done yet
- Closed-app calls/reminders need push notifications (`@capacitor/push-notifications`, APNs/FCM) and a server scheduler.
- Google sign-in inside the native app may need deep-link redirect setup.
- App icons and splash screens (`@capacitor/assets`).
