#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ "${1:-}" != "--inside-emulators" ]]; then
  exec "${FIREBASE_CLI:-firebase}" emulators:exec --project demo-briefready \
    --only auth,firestore "$@" 'bash scripts/check-integration.sh --inside-emulators'
fi

: "${FIREBASE_AUTH_EMULATOR_HOST:?Run via Firebase emulators:exec}"
: "${FIRESTORE_EMULATOR_HOST:?Run via Firebase emulators:exec}"

export FIREBASE_PROJECT_ID=demo-briefready
export CORS_ORIGINS=http://127.0.0.1:4173,http://127.0.0.1:5173
export BRIEFREADY_TEST_LIVE_NVIDIA=0 BRIEFREADY_TEST_LIVE_EVALUATION=0
unset NVIDIA_API_KEY GOOGLE_APPLICATION_CREDENTIALS
python_bin="${BRIEFREADY_PYTHON:-$PWD/backend/.venv/bin/python}"

cd backend
"$python_bin" -m pytest -q
"$python_bin" -m uvicorn --app-dir tests phase7_harness:factory --factory \
  --host 127.0.0.1 --port 8012 --no-access-log &
api_pid=$!
trap 'kill "$api_pid" 2>/dev/null || true' EXIT

for ((attempt = 0; attempt < 40; attempt++)); do
  kill -0 "$api_pid"
  if curl -fs http://127.0.0.1:8012/health >/dev/null; then break; fi
  sleep 0.25
done
curl -fs http://127.0.0.1:8012/health >/dev/null

cd ../frontend
export VITE_FIREBASE_PROJECT_ID="$FIREBASE_PROJECT_ID"
export VITE_FIREBASE_API_KEY=demo-briefready-local-key
export VITE_FIREBASE_AUTH_EMULATOR_URL="http://$FIREBASE_AUTH_EMULATOR_HOST"
unset VITE_ROUND_3_FEATURES
export VITE_API_URL=http://127.0.0.1:8012
export VITE_CLIENT_LINKS_ENABLED=false VITE_SHARED_WORKSPACE=false
export BRIEFREADY_PHASE4_BROWSER=1 BRIEFREADY_PHASE5_BROWSER=1 BRIEFREADY_PHASE6_BROWSER=1
export BRIEFREADY_PHASE7_BROWSER=1 BRIEFREADY_PHASE8_BROWSER=1 BRIEFREADY_PHASE9_BROWSER=1
# Browser suites share one Firestore emulator and run transactional workflows.
npm test -- --workers=1
