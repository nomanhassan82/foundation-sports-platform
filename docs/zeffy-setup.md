# Connect Zeffy

How in-app payments are confirmed, and the one-time setup for each environment
(staging and production). Do it once per Google Cloud project.

## How it works

1. In the Wallet tab the player picks a top-up amount, copies their player
   reference (`userId:orgId:topup:amountInCents`, e.g. `...:topup:7000`) and
   the app opens the org's Zeffy form. They pick the matching top-up item and
   paste the reference into the required **Player reference** question.
2. When the player pays, Zeffy calls the `zeffyWebhook` function. The function
   checks the `Zeffy-Signature` header, then **reads the payment back from
   Zeffy's API** with the API key. It never trusts the webhook body for money.
3. If the payment succeeded in CAD and the amount paid equals the top-up in
   the reference, that amount goes into the household's wallet for that org.
   A `donation` reference is recorded, nothing else.
4. Anything else (wrong amount, no reference, unknown player, an old credit
   pack or season item) shows in the admin web app under **Payments > Needs
   review**, where an admin can add it to the wallet with one click.
   Drop-ins and kids training seasons are paid from the wallet in the app, not
   on Zeffy.
5. Every 15 minutes `reconcileZeffyPayments` lists the last 3 days of
   succeeded payments from Zeffy and applies any the webhook missed. A refund
   made in Zeffy is flagged on the payment; credits are not taken back
   automatically.

The API key and webhook secret live only in Google Secret Manager. They are
never in the mobile app, the admin web app, this repo, GitHub settings or chat.

## Setup, per environment

Use the staging key in the staging project and the production key in the
production project. Secret names are the same in both.

### 1. Add the API key

1. Open https://console.cloud.google.com/security/secret-manager and pick the
   project at the top (staging first).
2. **Create secret**. Name: `ZEFFY_API_KEY`. Secret value: paste the Zeffy key
   for this environment. Leave the other options as they are. **Create**.

### 2. Add a placeholder webhook secret

The webhook URL only exists after a deploy, and a deploy needs both secrets.
So first create **Create secret** with name `ZEFFY_WEBHOOK_SECRET` and value
`pending`.

### 3. Deploy

Merge to `main` or run the Deploy workflow. The deploy gives the functions
access to the two secrets.

### 4. Add the webhook in Zeffy

1. Zeffy > **Settings > Integrations > Webhook**. URL:
   `https://northamerica-northeast1-YOUR_PROJECT_ID.cloudfunctions.net/zeffyWebhook`
2. Turn on the payment events (`payment.completed` and `payment.updated` at least).
   Also turn on the **Send notifications** switch in the same dialog. While it is
   off, Zeffy sends nothing, whatever events are ticked, and payments made then
   are never re-sent (the 15-minute sync still picks them up).
3. Copy the **signing secret** (starts with `whsec_`).
4. Back in Secret Manager, open `ZEFFY_WEBHOOK_SECRET` > **New version**, paste
   it, and tick **Disable all past versions**.
5. Run the Deploy workflow again so the function picks up the new version.

### 5. Forms

The app opens the one Zeffy link saved in the admin **Settings**. On that
form (a Zeffy Shop works well):

- add one item per top-up amount listed in **Settings**, priced exactly the
  same, e.g. "Wallet top-up $70" and "Wallet top-up $100";
- add a required, buyer-level question named **Player reference** (short
  answer).

Zeffy can't pre-fill an answer from a link, so the Wallet tab shows the
player's reference with a Copy button and the player pastes it.

### 6. Test (staging)

Zeffy has no sandbox, so a test is a real charge. Top up the smallest amount
with the tip set to $0, check that it appears in the Wallet, then refund it in
Zeffy and remove it under Members. If the
payment lands in Needs review instead, check the function logs
(`zeffyWebhook`, `reconcileZeffyPayments`) and send them for a parser fix.

## Rotating a key

Create a new key in Zeffy, add it as a new version of `ZEFFY_API_KEY`, redeploy,
then revoke the old key in Zeffy (revoking takes effect immediately).

## Still to confirm on the first real payment

- Amounts are read as integer cents. If a $70 payment shows as $0.70, the
  amount field is in dollars: fix `readZeffyPayment` in `functions/src/domain/zeffy.ts`.
- The player reference is found anywhere in the payment object, so the exact
  answers field name doesn't matter.
- One Zeffy account per environment is linked to the pilot org
  (`platformConfig/zeffy`, set by the seed script). A second org with its own
  Zeffy account will need its own key.
