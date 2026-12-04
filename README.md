# Foundation Sports Platform

A multi-organization sports booking platform. Players join organizations, buy
credit packs, book drop-in sessions and enrol kids in training seasons. Org
admins run sessions, rosters, credits and sponsors from a web dashboard.

Pilot: one nonprofit organization in Calgary (badminton and tennis drop-ins;
basketball, badminton and football kids training seasons).

## What's in this repo

| Path | What it is |
| --- | --- |
| `apps/mobile` | Player app: React Native with Expo (iOS and Android) |
| `apps/admin` | Org admin web app: React + Vite, hosted on Firebase Hosting |
| `functions` | Backend: Cloud Functions for Firebase (TypeScript) |
| `packages/shared` | Data model types and business rules used everywhere |
| `firestore.rules` | Who can read and write what |

## How the core rules work

- **Credits are a ledger.** Each purchase, booking, cancellation and admin
  adjustment is a `creditLedger` entry; the balance is their sum per player
  per organization. Credits never expire.
- **Apps never write money or roster data.** Booking, cancelling, buying and
  adjusting credits all go through Cloud Functions. Firestore rules block
  direct writes to `bookings`, `creditLedger`, `payments`,
  `seasonEnrolments` and `auditLog`.
- **Booking** (`bookSession`) checks membership, capacity and balance and
  writes the booking, the seat count and the ledger entry in one transaction.
- **Cancelling** (`cancelBooking`) is allowed until the org's window (24h by
  default) and refunds the credit.
- **Payments go through Zeffy.** The app opens the org's Zeffy form with a
  player reference (`userId:orgId:pack|season:itemId[:kidId]`). Zeffy's
  `payment.completed` webhook calls `zeffyWebhook`, which adds credits for a
  pack or enrols the player in every upcoming class of a training season.
  Amounts that don't match the price are saved as `needs_review` instead of
  being applied.
- **Every booking change sends a push** (`notifyBookingChange`).
- **Sessions are generated nightly** from each session series, three weeks
  ahead (`generateSessions`), in Calgary time.

## Run it locally

Requirements: Node 22, pnpm 10, Java 21 (for the Firebase emulators) and the
Firebase CLI (`npm install -g firebase-tools`).

```bash
pnpm install          # installs everything
pnpm test             # business-rule tests
pnpm typecheck
cp apps/admin/.env.example apps/admin/.env.local
firebase emulators:start --project demo-fsp   # in one terminal
pnpm --dir apps/admin dev                       # admin web at http://localhost:5173
pnpm --dir apps/mobile start                    # mobile app in Expo Go
```

## Set up Firebase (one time)

1. Create a project at https://console.firebase.google.com and upgrade it to
   the Blaze (pay as you go) plan; Cloud Functions need it. Add a budget alert
   (for example $10/month) in Google Cloud Billing.
2. Put the project id in `.firebaserc`.
3. Enable Authentication (Phone for players, Email/Password for admins),
   Firestore (region `northamerica-northeast1`, Montréal) and Storage.
4. Register a Web app and copy its config into `apps/admin/.env.local`;
   register iOS and Android apps for the mobile app later.
5. Set the Zeffy webhook secret, then deploy:

   ```bash
   firebase functions:secrets:set ZEFFY_WEBHOOK_TOKEN   # any long random string
   firebase deploy
   ```
6. In Zeffy, set the webhook URL to
   `https://northamerica-northeast1-<project-id>.cloudfunctions.net/zeffyWebhook?token=<the same secret>`
   and add a required "Player reference" question to the pack and season
   forms.

Never commit API keys or the Zeffy secret. They live in Firebase secrets and
local `.env.local` files, which git ignores.

## Still to confirm

- The exact JSON shape of Zeffy's webhook. `functions/src/domain/zeffy.ts`
  searches the payload for the player reference; check it against the first
  real test payment.
- Phone sign-in on the mobile app (next pull request).
