# Phase 10 release runbook

## Provision the hosted release

1. In the [Firebase console](https://console.firebase.google.com/), create or select a project, register a web app, enable Email/Password in Authentication, and create the default Firestore database in production mode. Save the web app's project ID, API key and auth domain for Netlify. Deploy this repository's Firestore rules into the selected project.

   ```sh
   firebase login
   firebase projects:list
   firebase deploy --only firestore:rules --project YOUR_FIREBASE_PROJECT_ID
   ```

   Use a separate Firebase project for BriefReady so these rules do not replace those of another application. The backend needs application-default credentials for this project, including access to Firestore and Firebase Authentication. Store the credential JSON as a Render secret file named `firebase-service-account.json`. [Firebase Admin setup](https://firebase.google.com/docs/admin/setup)

2. In the [Netlify dashboard](https://app.netlify.com/), import `Arnav-K99/Briefready` and select `main` for production after the release changes are present there. Repository build settings are in `netlify.toml`. Note the assigned HTTPS site URL. Add its hostname under Firebase Authentication → Settings → Authorized domains. [Import a Git repository](https://docs.netlify.com/manage/projects/add-new-project/)

3. In the [Render dashboard](https://dashboard.render.com/), create a Blueprint from the same repository and branch. The blueprint uses the free web service plan and checks `/health`. Set these environment variables before the first application deploy.

   | Variable | Value |
   | --- | --- |
   | `FIREBASE_PROJECT_ID` | Hosted Firebase project ID |
   | `GOOGLE_APPLICATION_CREDENTIALS` | `/etc/secrets/firebase-service-account.json` |
   | `CORS_ORIGINS` | Exact Netlify HTTPS origin, without a trailing slash |
   | `NVIDIA_API_KEY` | NVIDIA inference credential |

   Leave both Firebase emulator host variables unset on Render. The Blueprint defines the NVIDIA endpoint and model. [Render Blueprints](https://render.com/docs/infrastructure-as-code), [Render secret files](https://render.com/docs/configure-environment-variables#secret-files)

4. Set the following Netlify build variables and deploy. Leave `VITE_FIREBASE_AUTH_EMULATOR_URL` unset. Use the Firebase web app API key here. Keep the NVIDIA key and Firebase Admin credentials in Render. [Netlify environment variables](https://docs.netlify.com/build/environment-variables/get-started/)

   | Variable | Value |
   | --- | --- |
   | `VITE_FIREBASE_PROJECT_ID` | Hosted Firebase project ID |
   | `VITE_FIREBASE_API_KEY` | Firebase web app API key |
   | `VITE_FIREBASE_AUTH_DOMAIN` | Firebase web app auth domain |
   | `VITE_API_URL` | Render HTTPS service URL |

## Hosted acceptance checks

- Confirm the Render `/health` response is `{"status":"ok"}`. Confirm the Netlify root and direct `/sign-in` URL both load from a clean browser profile.
- Follow the README demonstration with a synthetic request. Use a fresh test account for live analysis. Reload the approved project and verify graph and SRS persistence, PDF rendering and version restore.
- Sign out, return to the copied project URL, and sign back in. Verify that a second account receives the same missing-project response as it would for an unknown ID.
- Check browser requests use the HTTPS API origin and that the running app uses hosted Firebase. Treat the hosted workflow as verified only after these checks succeed.

## Evaluate NVIDIA output

The [AI request fixture](../backend/tests/fixtures/ai-evaluation.tsv) covers 20 synthetic requests. Its case IDs, expected gate results and review focus describe the evaluation criteria. A separate deterministic test and the full browser flow cover unresolved and decisive follow-up statements.

```sh
cd backend
set -a
source .env.example
source .env
set +a
BRIEFREADY_TEST_LIVE_NVIDIA=1 .venv/bin/python -m pytest -q tests/test_nvidia_live.py
BRIEFREADY_TEST_LIVE_EVALUATION=1 .venv/bin/python -m pytest -v tests/test_ai_evaluation.py
```

Use `-k CASE_ID` on the second command to limit live calls. The suite checks exact source offsets, expected contradiction gates, and agent progression. Inspect each case's review focus manually for the quality and completeness of the decisions. Verified quotes show traceability. Reviewers still need to check interpretation and missing context. Provider availability, latency and model variation can affect repeated runs.

## Local release results

The Firebase Emulator run passed 49 backend tests and 25 Chromium tests. The integrated walkthrough saved a guest draft, resolved a contradiction, re-analysed a client response, approved a brief, generated a graph and a readable SRS PDF, and restored an earlier brief without losing the later version. The browser tests use scripted AI output. A separate live NVIDIA smoke test completed all four agents on retry after an upstream inference failure on the first attempt. The live privacy-conflict evaluation passed. The market-directory evaluation hit HTTP 429 and remained blocked by provider availability after the bounded retry was added. Eighteen evaluation cases remain unrun. Hosted acceptance depends on access to the production services.
