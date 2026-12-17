# Connect Zeffy

How in-app payments are confirmed, and the one-time setup for each environment
(staging and production). Do it once per Google Cloud project.

## How it works

1. The app opens the org's Zeffy form. The form has a required **Player
   reference** question, filled with
   `userId:orgId:pack|season|donation:itemId[:memberId]`.
2. When the player pays, Zeffy calls the `zeffyWebhook` function. The function
   checks the `Zeffy-Signature` header, then **reads the payment back from
   Zeffy's API** with the API key. It never trusts the webhook body for money.
3. If the payment succeeded in CAD and matches exactly:
   - credit pack: the pack's credits go to the account holder for that org;
   - season: the player or family member is enrolled in every upcoming class;
   - donation: recorded, nothing else.
4. Anything else (wrong amount, no reference, unknown player) shows in the
   admin web app under **Payments > Needs review**.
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
   are never re-sent (the 2-minute sync still picks them up).
3. Copy the **signing secret** (starts with `whsec_`).
4. Back in Secret Manager, open `ZEFFY_WEBHOOK_SECRET` > **New version**, paste
   it, and tick **Disable all past versions**.
5. Run the Deploy workflow again so the function picks up the new version.

### 5. Forms

On the credit pack, season and donation forms, add a required question named
**Player reference** (short answer).

The app opens the one Zeffy link saved in the admin **Settings**, so that form
(a Zeffy Shop works well) needs an item for each credit pack and each kids
training season, priced exactly as in the app. Zeffy can't pre-fill an answer
from a link, so the Wallet tab shows the player's reference with a Copy button
and the player pastes it into the Player reference question.

### 6. Test (staging)

Zeffy has no sandbox, so a test is a real charge. Buy a 5-pack ($70) with the
tip set to $0, check that 5 credits appear, then refund it in Zeffy. If the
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
