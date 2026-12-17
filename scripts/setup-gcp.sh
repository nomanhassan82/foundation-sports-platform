#!/usr/bin/env bash
# One-time Google Cloud setup for deploying from GitHub Actions.
# Run it in Google Cloud Shell (https://shell.cloud.google.com), which is
# already signed in to your account:
#
#   bash setup-gcp.sh YOUR_FIREBASE_PROJECT_ID
#
# It enables the needed APIs, creates a "github-deployer" service account with
# only the roles a Firebase deploy needs, creates the Zeffy webhook secret, and
# writes the service account key to ./github-deployer-key.json.
# Paste that file's contents into GitHub as the GCP_SA_KEY secret, then delete it.
set -euo pipefail

PROJECT_ID="${1:?Usage: bash setup-gcp.sh YOUR_FIREBASE_PROJECT_ID}"
SA="github-deployer@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud config set project "$PROJECT_ID"

echo "Enabling APIs (takes a minute)..."
gcloud services enable \
  cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com \
  artifactregistry.googleapis.com eventarc.googleapis.com pubsub.googleapis.com \
  cloudscheduler.googleapis.com secretmanager.googleapis.com firestore.googleapis.com \
  firebaserules.googleapis.com firebasehosting.googleapis.com firebasestorage.googleapis.com \
  iam.googleapis.com cloudresourcemanager.googleapis.com identitytoolkit.googleapis.com

if ! gcloud iam service-accounts describe "$SA" >/dev/null 2>&1; then
  gcloud iam service-accounts create github-deployer --display-name="GitHub Actions deployer"
fi

for ROLE in roles/firebase.admin roles/cloudfunctions.admin roles/run.admin \
  roles/iam.serviceAccountUser roles/artifactregistry.admin roles/cloudbuild.builds.editor \
  roles/cloudscheduler.admin roles/secretmanager.admin roles/serviceusage.serviceUsageConsumer \
  roles/datastore.owner; do
  gcloud projects add-iam-policy-binding "$PROJECT_ID" --member="serviceAccount:${SA}" --role="$ROLE" --condition=None >/dev/null
done
echo "Granted deploy roles to ${SA}"

if ! gcloud secrets describe ZEFFY_WEBHOOK_TOKEN >/dev/null 2>&1; then
  openssl rand -hex 24 | tr -d '\n' | gcloud secrets create ZEFFY_WEBHOOK_TOKEN --replication-policy=automatic --data-file=-
  echo "Created the ZEFFY_WEBHOOK_TOKEN secret."
fi

gcloud iam service-accounts keys create github-deployer-key.json --iam-account="$SA"
echo
echo "Done. Next:"
echo "  1. Open github-deployer-key.json (cat github-deployer-key.json), copy ALL of it."
echo "  2. GitHub repo > Settings > Secrets and variables > Actions > New repository secret"
echo "     Name: GCP_SA_KEY   Value: the JSON you copied"
echo "  3. Delete the file here: rm github-deployer-key.json"
echo "  4. Your Zeffy webhook token (for the webhook URL) can be read with:"
echo "     gcloud secrets versions access latest --secret=ZEFFY_WEBHOOK_TOKEN"
