# Phase 2 local runbook

Phase 2 adds Firebase email/password auth, a FastAPI API, and private project storage. The user can start a draft as a guest, sign in without losing that draft, save it, and reopen it later. Demo samples remain local. Saved records are read-only in this phase. Live analysis starts in Phase 3.

## Run all three services

Use a supported Node version for the frontend and Firebase CLI, Python 3.12, and Java 21 or later for the Firebase CLI 15 release available during this phase. Run each block in its own terminal from the repository root. The Firebase project ID is intentionally prefixed with `demo-` so emulator work is scoped to local services.

```sh
npx firebase-tools@15 emulators:start --project demo-briefready --only auth,firestore
```

```sh
cd backend
uv venv --python 3.12
uv pip install -r requirements-dev.txt
set -a
source .env.example
set +a
.venv/bin/uvicorn app.main:create_app --factory --host 127.0.0.1 --port 8000 --no-access-log
```

```sh
cd frontend
npm ci
cp -n .env.example .env.local
npm run dev
```

Open the URL Vite prints. The API has [local Swagger docs](http://127.0.0.1:8000/docs). The emulators keep data until they stop unless you explicitly use their import/export options. Use test accounts and synthetic data with local emulators. For a hosted deployment, configure the frontend with the Firebase web app values, give FastAPI its own service credentials and set explicit allowed origins. The supplied Render blueprint is a deployment starting point. Leave both emulator host variables unset in hosted environments.

## Run Phase 2 tests

Keep both Firebase emulators running. From `backend/`, load `.env.example` as above and run `.venv/bin/python -m pytest -q`. The backend tests exercise the real emulated Firebase tokens, Firestore Admin persistence and Firestore rules, including guest and cross-account denials. They skip emulator cases if the local emulator environment is unset.

Keep FastAPI running and add `http://127.0.0.1:4173` to its `CORS_ORIGINS` for Playwright. From `frontend/`, use `npx playwright install chromium` if required, then `npm test`. An emulator-configured Vite build runs the browser account tests along with the intake tests. Set `VITE_FIREBASE_AUTH_EMULATOR_URL` in the shell before running Playwright so it selects the account tests:

```sh
set -a
source .env.example
set +a
npm test
```

If port 8000 is busy, select a free API port and set `VITE_API_URL` to the corresponding URL.

## API and ownership

- `GET /health` is a public process check. `GET /api/v1/me` returns the verified Firebase identity.
- `POST /api/v1/projects` saves the title, exact client source text and validated supporting text. The optional `Idempotency-Key` header allows safe retries of the same save. The first save also records the owner profile.
- `GET /api/v1/projects` returns owner-filtered summaries and a cursor. `GET /api/v1/projects/{id}` returns the saved source and attachments. Foreign and unknown project IDs both return 404.
- The FastAPI dependency verifies and checks Firebase ID tokens for revocation and derives the owner UID independently of browser input. API validation errors omit source content. Firestore rules limit direct reads to owners, deny direct writes, and deny access to paths outside the Phase 2 schema. Auth emulator mode is limited to a loopback demo project configuration.

Files include `backend/app/`, `backend/tests/`, `firebase.json`, `firebase/firestore.rules`, `render.yaml`, and the frontend auth, API, project and test modules. The changes are local. There is no configured Git remote or deployment.
