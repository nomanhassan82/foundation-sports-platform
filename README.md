# Foundation Sports Platform

A multi-organization sports booking platform. Players join organizations, top
up a family wallet, book drop-in sessions and enrol kids in training seasons.
Org admins run sessions, rosters, wallets and sponsors from a web dashboard.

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
  *pending* with them as its first admin and default $70 and $100 wallet
  top-ups. A platform admin approves it under "All organizations"; only
  then can players find and join it.

- **One dollar wallet per household per organization.** Each top-up,
  booking, season, refund and admin adjustment is a `creditLedger` entry in
  CAD cents (`amountCents`); the balance is their sum. The account holder tops
  it up, and it pays for anyone in the family. It never expires. (Entries from
  before the wallet have a credit `amount` and no `amountCents`; they are not
  counted.)
- **Apps never write money or roster data.** Booking, cancelling, enrolling
  and adjusting wallets all go through Cloud Functions. Firestore rules block
  direct writes to `bookings`, `creditLedger`, `payments`,
  `seasonEnrolments` and `auditLog`.
- **Booking** (`bookSession`) charges the series' drop-in price
  (`dropInPriceCad`). It checks membership, capacity and balance and writes the
  booking (with `paidCents`), the seat count and the ledger entry in one
  transaction.
- **Seasons** (`enrolInSeason`) take the season price from the wallet once and
  book every upcoming class of the season for the chosen family member.
- **Cancelling** (`cancelBooking`) is allowed until the org's window (24h by
  default) and puts what the booking paid back in the wallet. Season classes
  are not refunded automatically; an admin adjusts the wallet.
- **Top-ups go through Zeffy.** The app shows a player reference
  (`userId:orgId:topup:amountInCents`) to paste into the org's Zeffy form.
  Zeffy's signed webhook calls `zeffyWebhook`, which re-reads the payment from
  Zeffy's API and adds the amount to the wallet if it matches. `reconcileZeffyPayments` re-checks the
  last 3 days every 15 minutes. Anything that doesn't match exactly is saved as
  `needs_review` instead of being applied. See [docs/zeffy-setup.md](docs/zeffy-setup.md).
- **Every booking change sends a push** (`notifyBookingChange`).
- **Sessions are generated nightly** from each session series, three weeks
  ahead (`generateSessions`), in Calgary time.

## Admin web portal

What an org admin can do today (`apps/admin`):

- **Dashboard:** sessions this week, fill rate, top-up sales this month,
  active sponsors and payments waiting for review. Click an upcoming session
  to open it.
- **Session detail:** see the roster, add a member (charged to their wallet
  or free), remove a booking (with or without a refund), change capacity, or
  cancel the session. Cancelling refunds every drop-in booking and pushes a
  notice to each player (`adminAddToSession`, `adminRemoveBooking`,
  `onSessionCancelled`).
- **Members:** wallet balance per household, full ledger history, and manual
  wallet adjustments in dollars with a reason (`adjustWallet`).
- **Payments:** every Zeffy payment, with a "needs review" filter. Add it to
  the wallet (the amount paid, or another amount) or dismiss with a note
  (`resolvePayment`).
- **Sponsors:** add sponsors, upload a banner (Cloud Storage, under 2 MB),
  and place it on home, org page, session card or confirmation slots with
  dates and a kid-safe flag.
- **Session series** with a drop-in price per session or a season price,
  **Settings** (Zeffy link and top-up amounts), and **All organizations** (platform admins:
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
pnpm --dir apps/mobile start                    # mobile app in Expo Go (see docs/try-on-phone.md)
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
   deploy-only service account, and writes a key file.
4. **Add the GitHub settings** (repo > Settings > Secrets and variables > Actions):
   - Secret `GCP_SA_KEY`: the whole key file from step 3 (then delete the file).
   - Variables: `FIREBASE_PROJECT_ID`, `VITE_FIREBASE_API_KEY`,
     `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_STORAGE_BUCKET`,
     `VITE_FIREBASE_APP_ID` (from the web app config; these are not secret).
5. **Deploy:** merge to `main`, or run the Deploy workflow from the Actions tab.
   The admin web app is then live at `https://YOUR_PROJECT_ID.web.app`.
6. **Seed the pilot org:** run the "Seed pilot organization" workflow from the
   Actions tab with the org name and the admin's email. Its log prints a link
   to set the admin password. The org starts with $70 and $100 top-ups.
7. **Connect Zeffy:** follow [docs/zeffy-setup.md](docs/zeffy-setup.md). The
   secrets `ZEFFY_API_KEY` and `ZEFFY_WEBHOOK_SECRET` must exist in Secret
   Manager before the first deploy.

Never commit API keys, the service account key or the Zeffy secrets.

## Still to confirm

- The exact JSON shape of a Zeffy payment (amount in cents, where the form
  answers sit). Check it against the first real staging payment; see
  docs/zeffy-setup.md.
- Players sign in with email and password for the pilot; phone sign-in can be added later.
