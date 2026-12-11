#!/usr/bin/env bash
# Puts a TEST version of Kinshasa Flow 3D on Google Cloud Run and prints its address.
# Run it in Google Cloud Shell, from the repository folder: bash deploy/cloudrun.sh
#
# - Uses the existing Kinshasa routing server (OSRM) of the current app; it changes nothing there.
# - DEMO_TRAFFIC=1: routes get sample traffic so the colours and alerts can be tried at once.
# - One instance at most, none when idle. Recorded traffic is cleared when the service restarts.
set -euo pipefail

PROJECT="${PROJECT:-studio-874039458-d0447}"
REGION="${REGION:-us-central1}"
SERVICE="${SERVICE:-kinshasa-flow-3d-test}"
OSRM_URL="${OSRM_URL:-https://osrm-kinshasa-196367644911.us-central1.run.app}"
SALT="$(openssl rand -hex 24)"

echo "Projet : $PROJECT · Région : $REGION · Service : $SERVICE"
gcloud config set project "$PROJECT" >/dev/null
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

gcloud run deploy "$SERVICE" --source . --region "$REGION" --quiet \
  --allow-unauthenticated --memory 512Mi --cpu 1 --min-instances 0 --max-instances 1 \
  --set-env-vars "OSRM_URL=$OSRM_URL,PROBE_SALT=$SALT,DEMO_TRAFFIC=1"

URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format 'value(status.url)')"
echo
echo "Adresse de test : $URL"
echo "Pour supprimer la version de test : gcloud run services delete $SERVICE --region $REGION"
