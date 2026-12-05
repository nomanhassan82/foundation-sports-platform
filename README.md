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

- **Families.** One account holder per household. They add their spouse,
  kids or other dependants under Profile > Family (`users/{uid}/family`), pay
  for everyone from one wallet, and book any family member into a session or
  season. Children keep only a first name and birth year, and a child who may
  be under 13 needs the account holder's guardian consent.
- **One membership per household.** Joining an organization covers the whole
  family.
- **Organizations.** Anyone can create an admin account on the admin web app
  and register an organization (`registerOrganization`). It starts as
  *pending* with them as its first admin and gets the default 5 ($70) and 10
  ($100) packs. A platform admin approves it under "All organizations"; only
  then can players find and join it.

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
  player reference (`userId:orgId:pack|season:itemId[:memberId]`). Zeffy's
  `payment.completed` webhook calls `zeffyWebhook`, which adds credits for a
  pack or enrols the player in every upcoming class of a training season.
  Amounts that don't match the price are saved as `needs_review` instead of
  being applied.
- **Every booking change sends a push** (`notifyBookingChange`).
- **Sessions are generated nightly** from each session series, three weeks
  ahead (`generateSessions`), in Calgary time.

## Admin web portal

What an org admin can do today (`apps/admin`):

- **Dashboard:** sessions this week, fill rate, pack sales this month,
  active sponsors and payments waiting for review. Click an upcoming session
  to open it.
- **Session detail:** see the roster, add a member (with or without using a
  credit), remove a booking (with or without a refund), change capacity, or
  cancel the session. Cancelling refunds every credit booking and pushes a
  notice to each player (`adminAddToSession`, `adminRemoveBooking`,
  `onSessionCancelled`).
- **Members:** credit balance per player, full ledger history, and manual
  credit adjustments with a reason (`adjustCredits`).
- **Payments:** every Zeffy payment, with a "needs review" filter. Apply the
  right number of credits or dismiss with a note (`resolvePayment`).
- **Sponsors:** add sponsors, upload a banner (Cloud Storage, under 2 MB),
  and place it on home, org page, session card or confirmation slots with
  dates and a kid-safe flag.
- **Session series, Settings, and All organizations** (platform admins:
  approve, suspend, reactivate).

## Run it locally

Requirements: Node 22, pnpm 10, Java 21 (for the Firebase emulators) and the
Firebase CLI (`npm install -g firebase-tools`).

```bash
pnpm install          # installs everything
pnpm test             # business-rule tests
pnpm typecheck
pnpm test:rules       # Firestore security rules against the emulator (needs Java)
cp apps/admin/.env.example apps/admin/.env.local
firebase emulators:start --project demo-fsp   # in one terminal
pnpm --dir apps/admin dev                       # admin web at http://localhost:5173
pnpm --dir apps/mobile start                    # mobile app in Expo Go
```

## Deploy (one-time setup, then automatic)

Every push to `main` deploys the database rules, Cloud Functions and the
admin web app through GitHub Actions (`.github/workflows/deploy.yml`).

1. **Create the Firebase project.** At https://console.firebase.google.com,
   add a project, then upgrade it to the Blaze (pay as you go) plan, which Cloud
   Functions need. In Google Cloud Billing, add a budget alert (for example $10
   a month).
2. **Turn on the services** in the Firebase console:
   - Firestore Database: create it in **northamerica-northeast1 (Montréal)**,
     production mode.
   - Authentication: enable **Email/Password** (admins) and **Phone** (players).
   - Storage: get started, same region.
   - Project settings > Your apps: add a **Web app** and keep its config
     values for step 4.
3. **Run the setup script in Cloud Shell.** Open https://shell.cloud.google.com,
   upload `scripts/setup-gcp.sh`, and run
   `bash setup-gcp.sh YOUR_PROJECT_ID`. It enables the APIs, creates a
   deploy-only service account and the Zeffy webhook secret, and writes a key
   file.
4. **Add the GitHub settings** (repo > Settings > Secrets and variables > Actions):
   - Secret `GCP_SA_KEY`: the whole key file from step 3 (then delete the file).
   - Variables: `FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`,
     `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_STORAGE_BUCKET`,
     `VITE_FIREBASE_APP_ID` (from the web app config; these are not secret).
5. **Deploy:** merge to `main`, or run the Deploy workflow from the Actions tab.
   The admin web app is then live at `https://YOUR_PROJECT_ID.web.app`.
6. **Seed the pilot org:** run the "Seed pilot organization" workflow from the
   Actions tab with the org name and the admin's email. Its log prints a link
   to set the admin password. It also creates the 5 ($70) and 10 ($100) packs.
7. **Connect Zeffy:** set the webhook URL in Zeffy to
   `https://northamerica-northeast1-YOUR_PROJECT_ID.cloudfunctions.net/zeffyWebhook?token=TOKEN`,
   where TOKEN comes from
   `gcloud secrets versions access latest --secret=ZEFFY_WEBHOOK_TOKEN`.
   Add a required "Player reference" question to the pack and season forms.

Never commit API keys, the service account key or the Zeffy token.

## Still to confirm

- The exact JSON shape of Zeffy's webhook. `functions/src/domain/zeffy.ts`
  searches the payload for the player reference; check it against the first
  real test payment.
- Players sign in with email and password for the pilot; phone sign-in can be added later.
