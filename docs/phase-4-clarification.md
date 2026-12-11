# Phase 4 contradiction-first workflow

Open a saved project, review its source, and start analysis. Starting a live run requires consent to send the saved material to NVIDIA. The workspace shows the stage reported by the backend. When an analysis finds a conflict, it shows its ID and category, opposing quotes and their sources, the affected requirements when available, and a question to ask the client. The normal specification stays blocked.

Enter the client’s answer in the relevant conflict card. The server appends it to the analysis context as a separate source and preserves the original project. It runs extraction and skepticism again. A known conflict remains open when the model omits it, when the latest answer is inconclusive, or when it lacks a confirmed requirement anchored to the decisive quote. Only a clear run moves on to Gap Finder and Recommendation Agent. Phase 4 shows an analysis completion state. The full Specification workspace is Phase 5.

## API changes

- `GET /api/v1/analysis-runs/latest/{project_id}` returns the project’s current analysis or null before one starts.
- `POST /api/v1/contradictions/resolve` accepts `project_id`, `run_id`, `conflict_id`, `answer`, and `allow_external_processing`. It returns 202 and queues re-analysis of the full context.
- `POST /api/v1/analysis-runs/{run_id}/retry` requires external-processing consent and retries a failed run with the same saved context.

The head pointer and child run are written transactionally. Stale answers return 409, idempotent replay returns the same child run, and new runs retain the existing per-account submission limit. The API accepts up to 16 clarifications of up to 4,000 characters per analysis chain. Run and head records are backend-only in Firestore. Phase 3 run IDs remain readable through the existing owner-authenticated run endpoint. Runs created before the head pointer existed do not automatically appear in the latest-run view.

## Local verification

Run the Firebase emulators and backend suite as in the [Phase 3 runbook](phase-3-analysis.md). To exercise the complete browser workflow without a live NVIDIA key, start the test harness from `backend/` after exporting `.env.example`:

```sh
export CORS_ORIGINS="$CORS_ORIGINS,http://127.0.0.1:4173"
.venv/bin/python -m uvicorn --app-dir tests phase4_harness:factory --factory --host 127.0.0.1 --port 8012
```

In `frontend/`, export `.env.example`, then run:

```sh
VITE_API_URL=http://127.0.0.1:8012 BRIEFREADY_PHASE4_BROWSER=1 npm test
```

Run backend integration tests separately from the browser harness so their workers do not compete for the same emulator queue. The browser harness uses Firebase Auth, Firestore, the production API and LangGraph with a scripted model for the synthetic market conflict. The live model smoke test still requires the Phase 3 opt-in and API key. The local guest samples continue to supply input text. The interactive analysis workflow runs on an authenticated saved project.
