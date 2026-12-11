# Phase 6 Project Brief

Open a saved project's **Project brief** view after the analysis clears the contradiction gate. Generate a draft from confirmed analysis. The document follows the twelve Brief sections. Open decisions stay marked “To be confirmed,” and suggested recommendations are excluded from generation. The user can edit the document with Tiptap without changing confirmed requirements in the Specification.

The document header provides Edit, Copy, and Print / Save as PDF. Save appends a version. Cancel discards edits. The Previous versions dialog loads earlier snapshots, previews them, compares their text with the current version, and restores a selected snapshot as a new draft. Restoring from an older analysis preserves that provenance and requires current-analysis generation before approval.

Approval records the current version and its analysis as the baseline. Editing, restoring, returning for clarification, or changing the analysis invalidates active approval. Phase 6 records eligibility for the Dependency Graph and SRS. Those tools arrive in their later phases.

Use **Re-analyse with client updates** to submit new client wording with processing consent. The original request and past Brief versions are preserved. An unresolved contradiction returns to the existing clarification screen. Once the updated analysis finishes cleanly, BriefReady saves a new draft automatically.

## Backend API

The brief ID is its project ID. Owner checks are enforced in Firestore transactions through the API.

- `POST /api/v1/brief/generate` creates or refreshes the current draft from completed analysis. Repeating generation for the same run returns the current draft.
- `GET /api/v1/brief/{brief_id}` reads the current snapshot and approval state.
- `PATCH /api/v1/brief/{brief_id}` saves validated Tiptap JSON with an expected version.
- `POST /api/v1/brief/{brief_id}/approve` and `POST /api/v1/brief/{brief_id}/return` change review state for the expected version.
- `GET /api/v1/brief/{brief_id}/versions` lists prior snapshots, and `GET /api/v1/brief/{brief_id}/versions/{version}` retrieves a document.
- `POST /api/v1/brief/{brief_id}/versions/restore` creates a new draft from the chosen snapshot.
- `POST /api/v1/brief/{brief_id}/refine` queues the client update with processing consent, the observed analysis ID and expected brief version. Supply an idempotency key to retry the same submission safely.

## Local verification

Use the [Phase 2 runbook](phase-2-local.md) to start the Firebase emulators and export the backend environment. Run `.venv/bin/python -m pytest -q` from `backend/`. Then run the browser harness separately using the same emulator environment:

```sh
export CORS_ORIGINS="$CORS_ORIGINS,http://127.0.0.1:4173"
.venv/bin/python -m uvicorn --app-dir tests phase6_harness:factory --factory --host 127.0.0.1 --port 8012
```

From `frontend/`, export the frontend environment from `.env.example`, then run:

```sh
VITE_API_URL=http://127.0.0.1:8012 BRIEFREADY_PHASE4_BROWSER=1 BRIEFREADY_PHASE5_BROWSER=1 BRIEFREADY_PHASE6_BROWSER=1 npm test
```

The harness uses a scripted model with the real API, LangGraph, and Firebase Emulator Suite. The Chromium test captures a sample PDF under `frontend/test-results/`. This is a verification artifact. Hosted inference still needs the [Phase 3 live smoke test](phase-3-analysis.md) and a backend key.
