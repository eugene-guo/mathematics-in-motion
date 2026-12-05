#!/usr/bin/env bash
set -euo pipefail

# Cloud Run deployment script for Mathematics in Motion
# Usage:
#   GCP_PROJECT_ID=my-project GEMINI_API_KEY=... ./scripts/deploy-cloudrun.sh
# Or store GCP_PROJECT_ID and GEMINI_API_KEY in repo root `.env` (gitignored).

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"

if [[ -f "${REPO_ROOT}/.env" ]]; then
  set -a
  # shellcheck disable=SC1091
  source "${REPO_ROOT}/.env"
  set +a
fi

GCP_PROJECT_ID="${GCP_PROJECT_ID:-$(gcloud config get-value project 2>/dev/null || true)}"
SERVICE_NAME="${CLOUD_RUN_SERVICE:-math-in-motion}"
REGION="${CLOUD_RUN_REGION:-asia-southeast1}"

if [[ -z "${GCP_PROJECT_ID}" ]]; then
  echo "Error: GCP_PROJECT_ID is not set (export GCP_PROJECT_ID or add it to .env)." >&2
  exit 1
fi

if [[ -z "${GEMINI_API_KEY:-}" || "${GEMINI_API_KEY}" == "your_api_key_here" ]]; then
  echo "Warning: GEMINI_API_KEY is unset; deploying in Demo fallback mode." >&2
fi

echo "Deploying ${SERVICE_NAME} to Cloud Run (project=${GCP_PROJECT_ID}, region=${REGION})..."

ENV_VARS="NODE_ENV=production"
if [[ -n "${GEMINI_API_KEY:-}" && "${GEMINI_API_KEY}" != "your_api_key_here" ]]; then
  ENV_VARS="${ENV_VARS},GEMINI_API_KEY=${GEMINI_API_KEY}"
fi

gcloud run deploy "${SERVICE_NAME}" \
  --project "${GCP_PROJECT_ID}" \
  --source "${REPO_ROOT}" \
  --region "${REGION}" \
  --platform managed \
  --allow-unauthenticated \
  --port 8080 \
  --memory 1Gi \
  --cpu 1 \
  --timeout 300 \
  --set-env-vars "${ENV_VARS}"

SERVICE_URL="$(gcloud run services describe "${SERVICE_NAME}" --project "${GCP_PROJECT_ID}" --region "${REGION}" --format='value(status.url)')"
echo "Deployed successfully: ${SERVICE_URL}"
echo "Health check:          ${SERVICE_URL}/api/health"
