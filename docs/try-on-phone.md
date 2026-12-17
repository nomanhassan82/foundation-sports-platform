# Try the player app on your phone (free)

This runs the app from your Windows PC in **Expo Go**, a free app from the App
Store or Google Play. You don't need an Apple Developer account, TestFlight or
a paid Expo plan. The app talks to **staging** (`foundation-sports-staging`).

Your PC must stay on with the command running while you use the app.

## One-time setup (about 15 minutes)

1. Install these on the PC, accepting the defaults:
   - Node.js 22 LTS: https://nodejs.org
   - Git for Windows: https://git-scm.com/download/win
2. On the phone, install **Expo Go** from the App Store or Google Play.
3. Open **PowerShell** on the PC and run:

   ```powershell
   npm install -g pnpm
   git clone https://github.com/nomanhassan82/foundation-sports-platform.git
   cd foundation-sports-platform
   pnpm install --filter mobile...
   copy apps\mobile\.env.example apps\mobile\.env
   notepad apps\mobile\.env
   ```

   Git asks you to sign in to GitHub the first time, because the repo is private.

4. Fill in the five values in Notepad and save. They are the same values as the
   admin web app's GitHub variables (`VITE_FIREBASE_*`). You can also find them
   in the Firebase console: **foundation-sports-staging > Project settings >
   Your apps > admin-web > SDK setup and configuration > Config**.

   ```
   EXPO_PUBLIC_FIREBASE_API_KEY=        (apiKey)
   EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN=    (authDomain)
   EXPO_PUBLIC_FIREBASE_PROJECT_ID=foundation-sports-staging
   EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET= (storageBucket)
   EXPO_PUBLIC_FIREBASE_APP_ID=         (appId)
   ```

   These are not secrets (they are in every web page the admin app serves),
   but `.env` is git-ignored anyway.

## Every time

```powershell
cd foundation-sports-platform
git pull
pnpm install --filter mobile...
pnpm --dir apps/mobile start
```

A QR code appears. On an **iPhone**, scan it with the Camera app. On
**Android**, scan it from inside Expo Go. The app opens in Expo Go.

If the phone can't connect (it keeps loading, or shows a network error), stop
with `Ctrl+C` and use a tunnel instead. It works even when the phone is on
mobile data. The first time, answer `Y` when it offers to install `@expo/ngrok`:

```powershell
pnpm --dir apps/mobile start:tunnel
```

Code changes you pull appear on the phone after you shake it and tap
**Reload**.

## In the app

Create an account with your email (sign-in is email and password for the
pilot), finish your profile, join the org on **Organizations**, then open
**Wallet**.

## Later: TestFlight and the stores

TestFlight and the App Store need the Apple Developer Program ($99 USD a year).
Google Play needs a one-time $25 USD developer account. Builds can then be made
in the cloud with EAS Build, whose free plan is enough for a pilot. None of
this is needed to test with Expo Go.
